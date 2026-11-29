import com.stride.challenges.UpdatePolicy;
import org.json.*;

public class UpdatePolicyTest {

  public static void main(String[] args) throws Exception {
    require(UpdatePolicy.isNewer("v2.4.2", "2.4.1"), "patch bump is newer");
    require(UpdatePolicy.isNewer("2.10.0", "2.9.9"), "numeric, not lexical, comparison");
    require(UpdatePolicy.isNewer("3", "2.9"), "short versions compare by component");
    require(!UpdatePolicy.isNewer("2.4.1", "2.4.1"), "same version is not newer");
    require(!UpdatePolicy.isNewer("2.4.0", "2.4.1"), "older is not newer");
    require(!UpdatePolicy.isNewer("v2.5.0-beta", "2.4.1"), "pre-release tags are ignored");
    require(!UpdatePolicy.isNewer(null, "2.4.1"), "missing tag is ignored");

    require(
      UpdatePolicy.storeManaged("com.android.vending"),
      "Play Store installs never self-update"
    );
    require(!UpdatePolicy.storeManaged(null), "adb/unknown installs can update");
    require(
      !UpdatePolicy.storeManaged("com.google.android.packageinstaller"),
      "sideloads can update"
    );
    require(
      !UpdatePolicy.storeManaged("com.stride.challenges"),
      "self-updated installs keep updating"
    );

    long h = 60L * 60 * 1000;
    require(UpdatePolicy.shouldAutoCheck(true, 0, 1000), "first launch checks");
    require(!UpdatePolicy.shouldAutoCheck(true, 10 * h, 11 * h), "checks at most twice a day");
    require(UpdatePolicy.shouldAutoCheck(true, 10 * h, 22 * h), "checks again after twelve hours");
    require(
      UpdatePolicy.shouldAutoCheck(true, 22 * h, 10 * h),
      "a backwards clock does not block checks"
    );
    require(!UpdatePolicy.shouldAutoCheck(false, 0, 1000), "automatic checks can be turned off");

    String hash = "a".repeat(64);
    require(
      hash.equals(
        UpdatePolicy.checksumFor(hash.toUpperCase() + "  zelo-2.4.2.apk\n", "zelo-2.4.2.apk")
      ),
      "checksum is found and normalised"
    );
    require(
      UpdatePolicy.checksumFor(hash + "  other.apk\n", "zelo-2.4.2.apk") == null,
      "wrong file has no checksum"
    );
    require(
      UpdatePolicy.checksumFor("short  zelo-2.4.2.apk", "zelo-2.4.2.apk") == null,
      "malformed hash rejected"
    );

    UpdatePolicy.Release r = UpdatePolicy.parseRelease(release("v2.4.2", false, true).toString());
    require(r != null && r.version.equals("2.4.2"), "valid release parses");
    require(r.apkName.equals("zelo-2.4.2.apk") && r.apkSize == 5_000_000, "APK asset found");
    require(
      r.page.equals("https://github.com/K33k0/zelo/releases/tag/v2.4.2"),
      "release page link"
    );
    require(
      UpdatePolicy.parseRelease(release("v2.4.2", true, true).toString()) == null,
      "prereleases are ignored"
    );
    require(
      UpdatePolicy.parseRelease(release("v2.4.2", false, false).toString()) == null,
      "release without checksum ignored"
    );
    JSONObject foreign = release("v2.4.2", false, true);
    foreign
      .getJSONArray("assets")
      .getJSONObject(0)
      .put("browser_download_url", "https://evil.example/zelo-2.4.2.apk");
    require(
      UpdatePolicy.parseRelease(foreign.toString()) == null,
      "downloads must come from the Zelo repository"
    );
    require(UpdatePolicy.parseRelease("not json") == null, "garbage is ignored");

    System.out.println("Update policy tests passed.");
  }

  static JSONObject release(String tag, boolean prerelease, boolean sums) throws JSONException {
    String base = "https://github.com/K33k0/zelo/releases/download/" + tag + "/";
    JSONArray assets = new JSONArray().put(
      new JSONObject()
        .put("name", "zelo-" + tag.substring(1) + ".apk")
        .put("size", 5_000_000)
        .put("browser_download_url", base + "zelo-" + tag.substring(1) + ".apk")
    );
    if (sums) assets.put(
      new JSONObject()
        .put("name", "SHA256SUMS.txt")
        .put("size", 90)
        .put("browser_download_url", base + "SHA256SUMS.txt")
    );
    return new JSONObject()
      .put("tag_name", tag)
      .put("prerelease", prerelease)
      .put("draft", false)
      .put("body", "Notes")
      .put("assets", assets);
  }

  static void require(boolean ok, String message) {
    if (!ok) throw new AssertionError(message);
  }
}
