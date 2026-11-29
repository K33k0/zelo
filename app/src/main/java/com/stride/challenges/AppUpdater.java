package com.stride.challenges;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.json.JSONObject;

/**
 * Updates GitHub-distributed installs from GitHub Releases. Disabled when a store (Google Play)
 * installed the app: the store owns updates there. Every download is checked against the release
 * SHA256SUMS.txt and against the installed app's signing certificate before Android is asked to
 * install it, and Android itself refuses an update signed by a different key.
 */
final class AppUpdater {

  private AppUpdater() {}

  interface Listener {
    void status(JSONObject status);
  }

  static final String ACTION_INSTALL_STATUS = "com.stride.challenges.UPDATE_INSTALL_STATUS";
  private static final String PREFS = "zelo_updates";
  private static final Object LOCK = new Object();
  private static volatile UpdatePolicy.Release latest;
  private static volatile boolean busy;
  static volatile Listener listener;

  private static SharedPreferences prefs(Context c) {
    return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  static String installer(Context c) {
    try {
      PackageManager pm = c.getPackageManager();
      if (Build.VERSION.SDK_INT >= 30) {
        return pm.getInstallSourceInfo(c.getPackageName()).getInstallingPackageName();
      }
      return pm.getInstallerPackageName(c.getPackageName());
    } catch (Exception e) {
      return null;
    }
  }

  static boolean supported(Context c) {
    return BuildConfig.GITHUB_UPDATES && !UpdatePolicy.storeManaged(installer(c));
  }

  static boolean autoCheck(Context c) {
    return prefs(c).getBoolean("autoCheck", true);
  }

  static void setAutoCheck(Context c, boolean enabled) {
    prefs(c).edit().putBoolean("autoCheck", enabled).apply();
  }

  static void skip(Context c, String version) {
    prefs(c).edit().putString("skipped", version).apply();
  }

  static JSONObject info(Context c) {
    JSONObject o = new JSONObject();
    try {
      o.put("supported", supported(c));
      o.put("store", UpdatePolicy.storeManaged(installer(c)));
      o.put("autoCheck", autoCheck(c));
      o.put("current", BuildConfig.VERSION_NAME);
      o.put("busy", busy);
      long last = prefs(c).getLong("lastCheck", 0);
      if (last > 0) o.put("lastCheck", last);
      UpdatePolicy.Release r = latest;
      if (r != null && UpdatePolicy.isNewer(r.version, BuildConfig.VERSION_NAME)) o.put(
        "available",
        r.toJson()
      );
    } catch (Exception ignored) {}
    return o;
  }

  private static void emit(String state, String message, UpdatePolicy.Release r) {
    Listener l = listener;
    if (l == null) return;
    try {
      JSONObject o = new JSONObject().put("state", state);
      if (message != null) o.put("message", message);
      if (r != null) o.put("release", r.toJson());
      l.status(o);
    } catch (Exception ignored) {}
  }

  /** Called on resume; checks at most every twelve hours, quietly unless an update exists. */
  static void maybeAutoCheck(Context c, java.util.concurrent.Executor io) {
    if (!supported(c) || busy) return;
    long last = prefs(c).getLong("lastCheck", 0);
    if (!UpdatePolicy.shouldAutoCheck(autoCheck(c), last, System.currentTimeMillis())) {
      UpdatePolicy.Release r = latest;
      if (
        r != null && UpdatePolicy.isNewer(r.version, BuildConfig.VERSION_NAME) && !skipped(c, r)
      ) emit("available", null, r);
      return;
    }
    io.execute(() -> check(c.getApplicationContext(), false));
  }

  private static boolean skipped(Context c, UpdatePolicy.Release r) {
    return r.version.equals(prefs(c).getString("skipped", null));
  }

  static void check(Context c, boolean manual) {
    if (!supported(c)) {
      if (manual) emit("unsupported", "Updates for this install come from the store.", null);
      return;
    }
    synchronized (LOCK) {
      if (busy) return;
      busy = true;
    }
    try {
      if (manual) emit("checking", null, null);
      UpdatePolicy.Release r = UpdatePolicy.parseRelease(
        new String(get(UpdatePolicy.LATEST_RELEASE_URL, 1024 * 1024), StandardCharsets.UTF_8)
      );
      prefs(c).edit().putLong("lastCheck", System.currentTimeMillis()).apply();
      if (r == null) throw new IOException("The latest release is missing its APK or checksum.");
      latest = r;
      if (!UpdatePolicy.isNewer(r.version, BuildConfig.VERSION_NAME)) {
        if (manual) emit("current", "Zelo " + BuildConfig.VERSION_NAME + " is up to date.", null);
      } else if (manual || !skipped(c, r)) emit("available", null, r);
    } catch (Exception e) {
      android.util.Log.w("Zelo", "Update check failed", e);
      if (manual) emit(
        "error",
        "Couldn’t reach GitHub. Check your connection and try again.",
        null
      );
    } finally {
      busy = false;
    }
  }

  /** Downloads, verifies and hands the latest release to Android's installer. */
  static void install(Context c) {
    UpdatePolicy.Release r = latest;
    if (!supported(c) || r == null || !UpdatePolicy.isNewer(r.version, BuildConfig.VERSION_NAME)) {
      emit("error", "No update is ready to install. Check for updates first.", null);
      return;
    }
    synchronized (LOCK) {
      if (busy) return;
      busy = true;
    }
    File dir = new File(c.getCacheDir(), "updates");
    File apk = new File(dir, r.apkName);
    try {
      emit("downloading", "Downloading Zelo " + r.version + "…", r);
      String expected = UpdatePolicy.checksumFor(
        new String(get(r.sumsUrl, 64 * 1024), StandardCharsets.UTF_8),
        r.apkName
      );
      if (expected == null) throw new SecurityException("The release has no checksum for its APK.");
      deleteAll(dir);
      if (!dir.mkdirs() && !dir.isDirectory()) throw new IOException("No space for the update.");
      String actual = download(r.apkUrl, apk);
      if (!expected.equals(actual)) throw new SecurityException("Checksum mismatch.");
      if (!sameSigner(c, apk)) throw new SecurityException("The update isn’t signed by Zelo.");
      emit("installing", "Installing Zelo " + r.version + "…", r);
      commit(c, apk);
    } catch (SecurityException e) {
      android.util.Log.w("Zelo", "Update verification failed", e);
      deleteAll(dir);
      emit("error", "The download couldn’t be verified, so it wasn’t installed.", r);
    } catch (Exception e) {
      android.util.Log.w("Zelo", "Update download failed", e);
      deleteAll(dir);
      emit("error", "The update didn’t download. Check your connection and try again.", r);
    } finally {
      busy = false;
    }
  }

  private static HttpURLConnection open(String address) throws IOException {
    HttpURLConnection conn = (HttpURLConnection) new URL(address).openConnection();
    conn.setConnectTimeout(15000);
    conn.setReadTimeout(30000);
    conn.setInstanceFollowRedirects(true);
    conn.setRequestProperty("User-Agent", "Zelo-Android/" + BuildConfig.VERSION_NAME);
    conn.setRequestProperty("Accept", "application/vnd.github+json, application/octet-stream");
    int code = conn.getResponseCode();
    if (code != 200) {
      conn.disconnect();
      throw new IOException("HTTP " + code);
    }
    if (!"https".equals(conn.getURL().getProtocol())) {
      conn.disconnect();
      throw new IOException("Insecure redirect.");
    }
    return conn;
  }

  private static byte[] get(String address, int limit) throws IOException {
    HttpURLConnection conn = open(address);
    try (InputStream in = conn.getInputStream()) {
      java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
      byte[] buf = new byte[8192];
      int n;
      while ((n = in.read(buf)) > 0) {
        if (out.size() + n > limit) throw new IOException("Response too large.");
        out.write(buf, 0, n);
      }
      return out.toByteArray();
    } finally {
      conn.disconnect();
    }
  }

  private static String download(String address, File target) throws Exception {
    HttpURLConnection conn = open(address);
    MessageDigest sha = MessageDigest.getInstance("SHA-256");
    try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(target)) {
      byte[] buf = new byte[64 * 1024];
      long total = 0;
      int n;
      while ((n = in.read(buf)) > 0) {
        total += n;
        if (total > UpdatePolicy.MAX_APK_BYTES) throw new IOException("Update too large.");
        sha.update(buf, 0, n);
        out.write(buf, 0, n);
      }
    } finally {
      conn.disconnect();
    }
    StringBuilder hex = new StringBuilder();
    for (byte b : sha.digest()) hex.append(String.format(java.util.Locale.ROOT, "%02x", b));
    return hex.toString();
  }

  @SuppressWarnings("deprecation")
  private static java.util.Set<String> signers(PackageInfo info) throws Exception {
    java.util.Set<String> out = new java.util.HashSet<>();
    android.content.pm.Signature[] sigs;
    if (Build.VERSION.SDK_INT >= 28) {
      if (info.signingInfo == null) return out;
      sigs = info.signingInfo.hasMultipleSigners()
        ? info.signingInfo.getApkContentsSigners()
        : info.signingInfo.getSigningCertificateHistory();
    } else sigs = info.signatures;
    if (sigs == null) return out;
    MessageDigest sha = MessageDigest.getInstance("SHA-256");
    for (android.content.pm.Signature s : sigs) {
      StringBuilder hex = new StringBuilder();
      for (byte b : sha.digest(s.toByteArray()))
        hex.append(String.format(java.util.Locale.ROOT, "%02x", b));
      out.add(hex.toString());
    }
    return out;
  }

  @SuppressWarnings("deprecation")
  private static boolean sameSigner(Context c, File apk) {
    try {
      PackageManager pm = c.getPackageManager();
      int flag =
        Build.VERSION.SDK_INT >= 28
          ? PackageManager.GET_SIGNING_CERTIFICATES
          : PackageManager.GET_SIGNATURES;
      PackageInfo candidate = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flag);
      PackageInfo installed = pm.getPackageInfo(c.getPackageName(), flag);
      if (candidate == null || !c.getPackageName().equals(candidate.packageName)) return false;
      java.util.Set<String> a = signers(candidate),
        b = signers(installed);
      return !a.isEmpty() && !java.util.Collections.disjoint(a, b);
    } catch (Exception e) {
      return false;
    }
  }

  private static void commit(Context c, File apk) throws IOException {
    PackageInstaller installer = c.getPackageManager().getPackageInstaller();
    PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
      PackageInstaller.SessionParams.MODE_FULL_INSTALL
    );
    params.setAppPackageName(c.getPackageName());
    params.setSize(apk.length());
    int id = installer.createSession(params);
    try (PackageInstaller.Session session = installer.openSession(id)) {
      try (
        InputStream in = new FileInputStream(apk);
        OutputStream out = session.openWrite("zelo.apk", 0, apk.length())
      ) {
        byte[] buf = new byte[64 * 1024];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        session.fsync(out);
      }
      Intent intent = new Intent(ACTION_INSTALL_STATUS)
        .setPackage(c.getPackageName())
        .setClass(c, InstallStatusReceiver.class);
      int flags =
        PendingIntent.FLAG_UPDATE_CURRENT |
        (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
      session.commit(PendingIntent.getBroadcast(c, id, intent, flags).getIntentSender());
    } catch (IOException | RuntimeException e) {
      installer.abandonSession(id);
      throw e;
    }
  }

  private static void deleteAll(File dir) {
    File[] files = dir.listFiles();
    if (files != null) for (File f : files) f.delete();
  }

  /** Receives PackageInstaller results; asks the user to confirm and reports failures. */
  public static final class InstallStatusReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
      int status = intent.getIntExtra(
        PackageInstaller.EXTRA_STATUS,
        PackageInstaller.STATUS_FAILURE
      );
      if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
        Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
        if (confirm != null) {
          confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          try {
            context.startActivity(confirm);
          } catch (Exception e) {
            emit(
              "error",
              "Android didn’t open the install prompt. Try again from Settings.",
              latest
            );
          }
        }
        return;
      }
      if (status == PackageInstaller.STATUS_SUCCESS) return; // The app restarts on the new version.
      deleteAll(new File(context.getCacheDir(), "updates"));
      emit(
        status == PackageInstaller.STATUS_FAILURE_ABORTED ? "cancelled" : "error",
        status == PackageInstaller.STATUS_FAILURE_ABORTED
          ? "Update cancelled. Your progress is unchanged."
          : "Android couldn’t install the update. Your progress is unchanged.",
        latest
      );
    }
  }
}
