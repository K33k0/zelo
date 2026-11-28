# Zelo 2.4.1

- Round remaining-effort amounts up to whole numbers for units such as reps and pages, so finishing the number shown keeps you on plan (for example 215 reps instead of 214.69). Fixes #6.
- Keep one decimal place for naturally fractional units: km, miles, hours, kg, lb and litres.
- Apply the same rounding on Today, challenge detail, Insights weekly review, catch-up previews, the home-screen widget and reminders.

Validation: 36 unit tests, 36 browser flows, 432 Java/JavaScript parity cases, reminder/backup regressions. GitHub Actions builds and signs the release APK using the existing signing identity.
