# Building the app and installers (desktop and phones)

## The easy way: GitHub Actions

`.github/workflows/release.yml` builds every installer on GitHub's own machines:

1. Push the repository to GitHub.
2. Go to **Actions → Release installers → Run workflow** (or push a tag such as `v2.0.0`).
3. When it finishes (about 15–25 minutes), open **Releases**: a draft release holds
   - `DaggerSpire_2.0.0_x64-setup.exe` and `DaggerSpire_2.0.0_x64_en-US.msi` (Windows 10/11)
   - `DaggerSpire_2.0.0_universal.dmg` (macOS 11+, Apple Silicon and Intel)
   - `.deb` and `.AppImage` (Linux)
   - `DaggerSpire_2.0.0_android.apk` (Android 7+ phones and tablets)
   - iPhone/iPad builds go to TestFlight instead (see below)
4. Check it and press **Publish**. The app's "Check for updates" button finds published releases.

`.github/workflows/ci.yml` runs every test, the type check, an interface build and the Rust tests on each push.

## Building on your own computer

You need Node.js 22.18+, Rust (`rustup`), and the platform tools from the
[Tauri prerequisites](https://tauri.app/start/prerequisites/).

### Windows

Install the Microsoft C++ Build Tools ("Desktop development with C++") and WebView2 (built into Windows 10/11). Then:

```powershell
npm ci
npm run bundle
```

Installers appear in `apps\desktop\src-tauri\target\release\bundle\nsis\` (`.exe`) and `...\bundle\msi\` (`.msi`).

### macOS

Install Xcode Command Line Tools (`xcode-select --install`). Then:

```bash
npm ci
npm run bundle                                   # for this Mac's processor
# or a universal build for Apple Silicon and Intel:
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm --workspace @daggerspire/desktop run tauri build -- --target universal-apple-darwin
```

The `.dmg` is in `apps/desktop/src-tauri/target/<target>/release/bundle/dmg/`.

### Linux

```bash
sudo apt install libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev build-essential
npm ci
npm run bundle
```

## Phones and tablets (Android, iPhone, iPad)

The same app runs on phones: the menu slides in from the ☰ button, list pages open one record at a time, and the
tabletop works with fingers (draw, move tokens, pan; zoom with the − / + buttons). Phones keep their own local
campaigns and can join your server like the desktop app does. Exports and imports use the phone's own file picker.

### Android

The release workflow builds `DaggerSpire_<version>_android.apk`. Send the file to the phone, open it, and allow
"install unknown apps" for the app you opened it with.

Android refuses to update an app unless every version is signed with the same key, so make one key once and keep it safe:

```bash
keytool -genkeypair -keystore daggerspire.jks -alias daggerspire -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 daggerspire.jks   # macOS: base64 -i daggerspire.jks
```

Add repository secrets `ANDROID_KEYSTORE` (that base64 text), `ANDROID_KEY_ALIAS` (`daggerspire`) and
`ANDROID_KEY_PASSWORD`. Without them the workflow signs with a throwaway key: the APK installs, but the next version
can only be installed after uninstalling the old one (local campaigns on the phone are lost unless exported first).

To build yourself: install Android Studio (SDK + NDK), Java 17 and the Rust Android targets, then

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
cd apps/desktop
npx tauri android dev            # runs on a plugged-in phone or emulator
npx tauri android build --apk    # release APK in src-tauri/gen/android/app/build/outputs/apk/
```

The Android project lives in `apps/desktop/src-tauri/gen/android` (committed; microphone/camera permissions and
release signing are set there). For Google Play, build an `.aab` with `--aab` instead of `--apk`.

### iPhone and iPad

Apple only lets you install apps it has signed, which needs a paid Apple Developer account ($99/year). With one:

1. In App Store Connect, create an app with bundle ID `com.shamanshade.daggerspire`.
2. Create an App Store Connect API key (Users and Access → Integrations, role "App Manager") and download the `.p8`.
3. Add repository secrets `APPLE_DEVELOPMENT_TEAM` (your Team ID), `APPLE_API_ISSUER`, `APPLE_API_KEY` (the key ID)
   and `APPLE_API_KEY_P8` (the full text of the .p8 file).
4. Run "Release installers": the iOS job builds and uploads to TestFlight. Invite yourself and your players in
   TestFlight; they install the TestFlight app and then DaggerSpire.

Without the secrets the iOS job is skipped. On a Mac with Xcode you can also run it on your own iPhone for free
(the install expires after 7 days): `cd apps/desktop && npx tauri ios init && npx tauri ios dev --open`, then pick your
phone and your personal team in Xcode.

## Auto-update (desktop)

Installed Windows, macOS and Linux apps check GitHub for a newer release each time they start and offer
"Update and restart". They read `latest.json` from the newest **published** (not draft, not pre-release) release,
so an update reaches players when you click Publish on the draft that "Release installers" makes.
Bump `version` in `apps/desktop/src-tauri/tauri.conf.json` before each release, or nothing will look newer.

Updates are signed. The release workflow needs two repository secrets:
`TAURI_SIGNING_PRIVATE_KEY` (the contents of the `.key` file) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
The matching public key is in `tauri.conf.json` → `plugins.updater.pubkey`. Keep a backup of the private key and
password: if they are lost, installed copies can't accept updates and players must reinstall once.
To replace the key: `npx tauri signer generate -w daggerspire-updater.key`, put the new `.pub` contents in the config,
update both secrets. Phones don't auto-update this way: they get new versions from a fresh APK or TestFlight.

## Code signing (optional)

Unsigned apps work but show warnings (SmartScreen on Windows; "unidentified developer" on macOS, where the first launch
needs right-click → Open). To sign:

- **macOS:** with an Apple Developer account, add these repository secrets and the release workflow signs and notarizes:
  `APPLE_CERTIFICATE` (base64 of your .p12), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`,
  `APPLE_PASSWORD` (an app-specific password) and `APPLE_TEAM_ID`.
- **Windows:** follow [Tauri's Windows signing guide](https://tauri.app/distribute/sign/windows/) and add the certificate
  thumbprint to `bundle.windows` in `apps/desktop/src-tauri/tauri.conf.json`.

## Project layout for the desktop app

```
apps/desktop/
  src/                React interface (pages/, ui/, lib/)
    lib/native.ts     calls into Rust (with a browser fallback for `npm run dev`)
    lib/backend.ts    LocalBackend (this computer) and RemoteBackend (a server), one interface
  src-tauri/
    src/store.rs      local SQLite store, files, snapshots (with tests)
    src/lib.rs        Tauri commands, plugins, automatic backups, deep links
    tauri.conf.json   window, security policy, bundle settings
    capabilities/     what the interface may call
    gen/android/      Android Studio project (generated by `tauri android init`, then edited for permissions/signing)
    Info.ios.plist    iPhone/iPad permissions merged into the generated Xcode project
```
