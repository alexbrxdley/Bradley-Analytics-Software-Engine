# The Bradley Analytics app

What people get from the App Store and Google Play. Its screens are in `docs/ba-app/`: only the app opens them (a browser
that goes there, or to the old `/app`, lands on the website's home page). So **publishing the website updates the app**,
with no new review. A new version only has to go through the stores when something in this folder changes.

- **iPhone:** Actions > **iPhone app** > Run workflow. It builds on GitHub's Mac and goes to App Store Connect > TestFlight.
- **Android:** Actions > **Android app** > Run workflow. Download the file from that run's page: `app-release.aab` goes to
  Google Play, `try-it-on-your-phone.apk` installs straight on an Android phone.
- **A new version number:** change `version` in `native.json`. (The build number goes up by itself.)

What's here: `native.json` (version, permissions), `native/` (icons, the widgets, Android's small video window), `tools/`
(puts them into the project), `www/` (the offline screen), `capacitor.config.json`.

Team logos and player photos are off in the app: `docs/assets/in-store-app.js`, one line, no new build.
Notifications while the app is closed need APNS_KEY_P8 and APNS_KEY_ID (iPhone), FCM_SERVICE_ACCOUNT and
GOOGLE_SERVICES_JSON (Android) as repository secrets. Which alerts exist: `docs/assets/alert-rules.js`, `worker/src/native.js`.
