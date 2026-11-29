# Zelo 2.5.1

- Fixed the challenge filter on the Activity screen. Picking a challenge from the dropdown used to flash the screen and jump back to All challenges. Your choice now stays put, including when you switch away from the app and come back.

Validation: 36 unit tests, Android release assembly, and a check on a real device that the filter keeps the chosen challenge. GitHub Actions builds and signs the release APK using the existing signing identity. If you have 2.5.0, you can install this update from inside the app.
