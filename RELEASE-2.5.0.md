# Zelo 2.5.0

- Update from inside the app. Zelo installed from GitHub now checks for new releases (at most twice a day, or from Settings → Check for updates) and offers to install them. Each download is checked against the release checksum and Zelo's signing certificate before Android asks you to confirm. Automatic checks can be turned off in Settings. Installs from Google Play never use this and update through the store.
- Share your progress. Open a challenge and tap Share progress (or Share your win once it's complete) to create a story-sized image with your progress and a caption. Send it to Instagram, Snapchat, messaging apps or anything else from Android's share sheet. Notes are never included.
- New permissions: internet access (only for update checks and downloads) and permission to install updates you choose. The privacy policy has been updated.

This is the first version with the in-app updater: install 2.5.0 from this page as usual. Later versions can then be installed from inside the app.

Validation: 36 unit tests, 40 browser flows, 432 Java/JavaScript parity cases, update-policy and reminder/backup regressions, Android assembly and lint. GitHub Actions builds and signs the release APK using the existing signing identity.
