# SPX GYM OS: Flutter (Android) source. UNTESTED.

**This code has never been compiled, analysed or run.** Flutter and the Android SDK are not available on the machine that built it. Expect compile errors and small fixes on first build. The working, tested product is the PWA in `../public`. This app talks to the SAME backend and the same REST routes (`../server.js`), so no server change is needed.

## Build (on a computer with Flutter 3.22+ and Android Studio)
```
cd flutter_app
flutter create . --platforms=android      # creates the android/ folder around this lib/
flutter pub get
flutter analyze                           # fix what it reports
flutter run --dart-define=API_BASE=https://YOUR-DOMAIN
```
`API_BASE` has no default on purpose: the gym owner's server address is "to be added by the gym owner". Android emulator reaching a PC: `http://10.0.2.2:8080`.

## What is in it (same features as the PWA)
Login; owner/staff dashboard with Today/Yesterday/Week/Month; members list, details (with Monthly fee), add/edit (owner-only fee field), renew, pause/resume; payments (record, pending, receipts); attendance (manual, correction with empty check-out); reports (CSV/PDF download links); voice assistant (speech to text, Hindi female voice out, Yes/No confirm); language toggle English / Hinglish (no Devanagari on screen); member home with consent, QR check-in and background geofence check-in.

## Before Play Store
Read `../docs/PLAY_STORE_CHECKLIST.md`. Add the location permissions from `android_notes/AndroidManifest_additions.xml`.
Not done: offline queue for check-in events (a failed send is dropped), report downloads open in the phone browser (needs the same login there), Super Admin screens (use the web page), push notifications (needs Firebase and the owner's project), tests, app icon, signing.

## App icon
Files: assets/icon/icon.png and icon_foreground.png (obsidian black, navy disc, bold lime barbell). To apply, add the flutter_launcher_icons package and run `dart run flutter_launcher_icons` with image_path assets/icon/icon.png, adaptive_icon_background "#0A0B0D", adaptive_icon_foreground assets/icon/icon_foreground.png. NOT run or tested here.

## Two apps (flavors) - UNTESTED
Same code, two entry points: lib/main_owner.dart (owner + staff, "SPX GYM Owner") and lib/main_member.dart (members only, "SPX GYM Member"). Each sends its app name to the server; the server refuses a login of the wrong kind. Super Admin has no Flutter app (use the web /admin/ page).
Run: flutter run -t lib/main_owner.dart   |   flutter run -t lib/main_member.dart
Build: flutter build apk -t lib/main_owner.dart --flavor owner   (needs productFlavors owner/member with applicationId in/gym/owner and in/gym/member, in android/app/build.gradle - not written, untested)
Icons: assets/icon/owner and assets/icon/member (use flutter_launcher_icons per flavor).
No real APK can be built on the build machine (no Flutter, no Android SDK).
