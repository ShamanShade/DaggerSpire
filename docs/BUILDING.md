# Building the desktop app and installers

## The easy way: GitHub Actions

`.github/workflows/release.yml` builds every installer on GitHub's own machines:

1. Push the repository to GitHub.
2. Go to **Actions → Release installers → Run workflow** (or push a tag such as `v2.0.0`).
3. When it finishes (about 15–25 minutes), open **Releases**: a draft release holds
   - `DaggerSpire_2.0.0_x64-setup.exe` and `DaggerSpire_2.0.0_x64_en-US.msi` (Windows 10/11)
   - `DaggerSpire_2.0.0_universal.dmg` (macOS 11+, Apple Silicon and Intel)
   - `.deb` and `.AppImage` (Linux)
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
```
