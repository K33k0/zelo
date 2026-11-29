package com.stride.challenges;

import org.json.JSONArray;
import org.json.JSONObject;

/** Pure update rules shared by the Android updater and the native tests. No Android APIs here. */
public final class UpdatePolicy {

  private UpdatePolicy() {}

  public static final String REPOSITORY = "K33k0/zelo";
  public static final String LATEST_RELEASE_URL =
    "https://api.github.com/repos/" + REPOSITORY + "/releases/latest";
  public static final long CHECK_INTERVAL_MS = 12L * 60 * 60 * 1000;
  public static final long MAX_APK_BYTES = 100L * 1024 * 1024;

  /** Installers that deliver their own updates. Zelo never self-updates when one installed it. */
  private static final java.util.Set<String> STORE_INSTALLERS = new java.util.HashSet<>(
    java.util.Arrays.asList("com.android.vending", "com.google.android.feedback")
  );

  public static boolean storeManaged(String installerPackage) {
    return installerPackage != null && STORE_INSTALLERS.contains(installerPackage);
  }

  /** Parses "v2.4.1" or "2.4.1" into {2, 4, 1}. Returns null for anything else. */
  public static int[] parseVersion(String text) {
    if (text == null) return null;
    String v = text.trim();
    if (v.startsWith("v") || v.startsWith("V")) v = v.substring(1);
    if (!v.matches("\\d{1,6}(\\.\\d{1,6}){0,3}")) return null;
    String[] parts = v.split("\\.");
    int[] out = new int[parts.length];
    for (int i = 0; i < parts.length; i++) out[i] = Integer.parseInt(parts[i]);
    return out;
  }

  /** True only when both versions parse and candidate is strictly newer than current. */
  public static boolean isNewer(String candidate, String current) {
    int[] a = parseVersion(candidate),
      b = parseVersion(current);
    if (a == null || b == null) return false;
    for (int i = 0; i < Math.max(a.length, b.length); i++) {
      int x = i < a.length ? a[i] : 0,
        y = i < b.length ? b[i] : 0;
      if (x != y) return x > y;
    }
    return false;
  }

  public static boolean shouldAutoCheck(boolean enabled, long lastCheck, long now) {
    return enabled && (lastCheck <= 0 || now < lastCheck || now - lastCheck >= CHECK_INTERVAL_MS);
  }

  /** Finds the hash for one file in a SHA256SUMS.txt body ("<hex>  <name>" per line). */
  public static String checksumFor(String sums, String fileName) {
    if (sums == null || fileName == null) return null;
    for (String line : sums.split("\\r?\\n")) {
      String[] parts = line.trim().split("\\s+\\*?", 2);
      if (
        parts.length == 2 && parts[1].trim().equals(fileName) && parts[0].matches("[0-9a-fA-F]{64}")
      ) return parts[0].toLowerCase(java.util.Locale.ROOT);
    }
    return null;
  }

  public static final class Release {

    public String version, notes, page, apkName, apkUrl, sumsUrl;
    public long apkSize;

    public JSONObject toJson() throws org.json.JSONException {
      return new JSONObject().put("version", version).put("notes", notes).put("page", page);
    }
  }

  /**
   * Reads a GitHub "latest release" response. Returns null unless it is a published, non-draft,
   * non-prerelease version with the expected APK and checksum assets served from GitHub.
   */
  public static Release parseRelease(String body) {
    try {
      JSONObject json = new JSONObject(body);
      if (json.optBoolean("draft") || json.optBoolean("prerelease")) return null;
      String tag = json.optString("tag_name");
      if (parseVersion(tag) == null || !tag.startsWith("v")) return null;
      Release r = new Release();
      r.version = tag.substring(1);
      r.apkName = "zelo-" + r.version + ".apk";
      String notes = json.optString("body", "");
      r.notes = notes.length() > 4000 ? notes.substring(0, 4000) : notes;
      r.page = "https://github.com/" + REPOSITORY + "/releases/tag/" + tag;
      JSONArray assets = json.optJSONArray("assets");
      if (assets == null) return null;
      for (int i = 0; i < assets.length(); i++) {
        JSONObject a = assets.getJSONObject(i);
        String name = a.optString("name"),
          url = a.optString("browser_download_url");
        if (!trustedDownload(url, tag, name)) continue;
        if (name.equals(r.apkName)) {
          r.apkUrl = url;
          r.apkSize = a.optLong("size", -1);
        } else if (name.equals("SHA256SUMS.txt")) r.sumsUrl = url;
      }
      if (r.apkUrl == null || r.sumsUrl == null) return null;
      if (r.apkSize <= 0 || r.apkSize > MAX_APK_BYTES) return null;
      return r;
    } catch (Exception e) {
      return null;
    }
  }

  static boolean trustedDownload(String url, String tag, String name) {
    return (
      url != null &&
      url.equals("https://github.com/" + REPOSITORY + "/releases/download/" + tag + "/" + name)
    );
  }
}
