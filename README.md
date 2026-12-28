# DaggerSpire

A campaign manager and virtual tabletop for **Daggerheart-compatible** play, for Windows and macOS (Linux builds too), plus Android phones/tablets and iPhone/iPad.
Create characters, build worlds, prepare adventures and run live sessions with your table, on one computer or
online with friends on theirs.

DaggerSpire is an independent product. It is not affiliated with, endorsed or sponsored by Critical Role or Darrington Press.
See [License notes](#license-notes).

## What's in it

| Area | Highlights |
|---|---|
| **Accounts** | Sign up, sign in, remember me, email verification, password reset, optional two-factor (authenticator app), active-session list with remote sign-out, profile picture and bio, account deletion. |
| **Campaigns** | Create, describe, cover art, campaign frames, house rules, archive, duplicate, export/import, backups and restore, guarded deletion. Roles: Game Master, Co-GM (with per-permission switches), Player, Observer. Invite by code, `daggerspire://join/CODE` link or directly by account. |
| **Characters** | Guided creator with rule checks at every step (class/subclass, ancestry incl. mixed, community, Hope & Fear transformations, traits, equipment, background, Experiences, domain cards). Interactive sheet: rolls from traits and weapons, automatic Hope/Stress/Fear, damage thresholds and armor, HP/Stress/Hope/Armor trackers, conditions, short/long rests, death moves, loadout & vault with recall costs, Druid beastforms, Ranger companion, level-up to 10 with tier achievements and multiclassing, inventory and gold, story, version history, export. |
| **GM tools** | GM screen, encounter builder with Battle Point budget and random encounters, live encounter tracker (adversary HP/Stress, attacks, conditions, environment, countdowns, spotlight, log), full SRD adversary and environment libraries, NPC database with templates, quests with stages and hidden objectives/rewards, session planner → live session (timer, notes, dice) → summary. |
| **Virtual tabletop** | Scenes with map upload, pan/zoom, square/hex grid (size, offset, colour), tokens (art, size, lock, hide, ownership), drawing (pen, shapes, text) on player or GM-only layers, pins, measuring with Daggerheart range bands, fog of war brush, push a scene live to players. Real-time for everyone connected. |
| **Dice** | Hope & Fear duality rolls with animated, distinct dice, advantage/disadvantage, Difficulty, reaction rolls, crits, any formula (`2d8+1d6+3`, `4d6kh3`), critical damage. Public, private (you + GMs) and secret GM rolls; GMs can lock roll visibility. Shared campaign dice feed. Online rolls happen on the server so nobody can fake them. |
| **World** | Locations (nested), factions/religions/cultures, lore, timeline, interactive world map with markers and routes, relationship graph across NPCs, characters, factions, places, events and quests. |
| **Story** | Acts and chapters, revealed to players one at a time. As you write, the people, places, factions, quests, events, items and lore you name are sorted under the chapter; file them into the campaign with one click (optionally with AI for things without a name). |
| **Journal & handouts** | Rich-text notes (headings, lists, images, links to any record), folders, tags, search, autosave, version history. Personal, character, GM and campaign journals; private notes stay private even from GMs. Handouts: images, PDFs (with preview), text; share with everyone or chosen players; download permission. |
| **Homebrew** | Editor for every content type (classes, subclasses, ancestries, communities, domains, domain cards, weapons, armor, items, consumables, adversaries, environments, beastforms, transformations), with validation and live preview. Personal library and per-campaign collections the GM can switch on and off. Always labelled as homebrew. Import/export. |
| **Rules reference** | Searchable SRD content plus quick-reference panels, bookmarks and recently viewed; usable beside the tabletop. |
| **Social** | Friends, online status, direct and group messages, campaign chat, notification centre with per-type settings, optional voice/video chat (peer-to-peer WebRTC) with push-to-talk. |
| **AI assistant** (optional) | NPCs, quests, locations, plot hooks, encounter ideas, session outlines, lore summaries, dialogue, session summaries. Uses your own key (Anthropic, Google Gemini, or any OpenAI-compatible endpoint incl. local models). Nothing is saved until the GM approves it, and saved drafts start GM-only. |
| **Data safety** | Local data in SQLite with automatic snapshots every 15 minutes when anything changed, manual backups, full restore, campaign backups, per-record version history and a trash for everything you delete. Server: daily backups plus before archive/restore/delete and at session start/end. Portable, documented export format. |
| **Administration** | Server admin console (separate from GM powers): users, suspensions, reports, health and storage, audit log, maintenance announcements. |
| **Look** | Dark fantasy and light parchment themes, custom accent colour, reduced-motion option, role-aware collapsible navigation, "view as player" preview for GMs. |

## Download and install

Installers are built by GitHub Actions on Windows and macOS machines (see [docs/BUILDING.md](docs/BUILDING.md)):
open the repository's **Releases** page and download:

- **Windows 10/11:** `DaggerSpire_2.0.0_x64-setup.exe` (or the `.msi`).
  Unsigned builds show a SmartScreen warning: **More info → Run anyway**.
- **macOS 11+ (Apple Silicon and Intel):** `DaggerSpire_2.0.0_universal.dmg`, then drag DaggerSpire to Applications.
- **Android 7+:** `DaggerSpire_2.0.0_android.apk`, opened on the phone.
- **iPhone/iPad (iOS 14+):** through TestFlight once the Apple secrets are set up ([docs/BUILDING.md](docs/BUILDING.md#iphone-and-ipad)).
  Unsigned builds: the first time, right-click the app → **Open** → **Open**.
- **Linux:** `.AppImage` or `.deb`.

On first launch choose **Play on this computer** (offline, you are the GM) or **Sign in to a server** (play with others).
You can do both: local and online campaigns sit side by side.

## Playing online: host a server for your group

The server is one small Node.js process with a SQLite database. Players' apps connect to its address.
Use `https://` whenever the server is reachable from the internet.

### On your Windows PC (easiest)

Download and double-click [`apps/server/windows/DaggerSpire-Server-Setup.cmd`](apps/server/windows/DaggerSpire-Server-Setup.cmd).
It installs Node.js, downloads DaggerSpire, runs the server in the background (and at every sign-in), and gives it a
permanent `https://…ts.net` address with **Tailscale Funnel** (free account). It ends by showing the address and
copying it to your clipboard. Give that address to your players. Run the file again any time to update; your data stays in
`%LOCALAPPDATA%\DaggerSpire\data`.

**Upgrading from DaggerSpire 1.x:** the new server imports your existing accounts (same passwords), characters, homebrew
and campaigns automatically the first time it starts. The old tables are kept in the database file as `v1_*`.

### With Docker (any VPS or home server)

```bash
docker build -t daggerspire-server .
docker run -d --name daggerspire -p 8787:8787 -v daggerspire-data:/data --restart unless-stopped daggerspire-server
```

Put it behind a reverse proxy with HTTPS (Caddy is one line: `your.domain { reverse_proxy localhost:8787 }`).
WebSockets must be passed through (Caddy and most proxies do this by default).

### Fly.io

```bash
fly launch --no-deploy --name my-daggerspire   # uses the Dockerfile
fly volumes create data --size 1
# in fly.toml: [mounts] source = "data", destination = "/data"; [http_service] internal_port = 8787
fly deploy
```

### On your local network only

```bash
npm ci
npm run server            # listens on port 8787
```

Players on the same Wi-Fi enter `http://<your-computer's-IP>:8787`. Allow Node.js through your firewall when asked.

**The first account created on a new server becomes its administrator.** Create yours before sharing the address.
Configuration (email, admins, limits) is in [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Your data and backups

See [docs/BACKUP_AND_RESTORE.md](docs/BACKUP_AND_RESTORE.md). In short: local data lives in your app-data folder
(Settings → Application shows the exact path), is snapshotted automatically, and can be restored from Settings →
Application. Campaigns can be exported to `.dspire` files ([format](docs/EXPORT_FORMAT.md)) at any time, either complete or
player-safe (every GM-only record, secret, hidden token and secret roll removed).

## How it works

```
packages/core   Rules engine and SRD data shared by app and server: character rules, level-up, dice, encounters,
                campaign record types, the permission/redaction gate for GM-only content, export format.
apps/server     Node.js HTTP + WebSocket server, SQLite (built into Node), versioned migrations. Accounts, campaigns,
                records with version history, dice, files, friends, messages, notifications, backups, admin.
apps/desktop    Tauri 2 desktop app: React + TypeScript + Tailwind interface; Rust side holds the local SQLite store,
                file storage, automatic snapshots, file dialogs, deep links and network access to servers.
```

- **One permission gate.** Every piece of campaign content is a record with an owner, a visibility (GM only, whole table,
  only me, chosen players) and a separate GM-only blob. `redact()` in `packages/core/src/records.ts` decides what each
  person may see. The server applies it to every response, every live event (built per recipient), every export, and every
  file download, so GM-only content never reaches a player's app at all. The desktop app uses the same function for
  "view as player". Permission checks always happen on the server; the interface only hides buttons.
- **Offline first.** Local campaigns live entirely on your computer. Online campaigns are cached locally as you use them, so
  they stay readable without a connection; edits made offline wait in a local outbox and are sent when the server is back.
  If the server refuses a queued edit (for example your role changed), you're told.
- **Real-time.** Clients subscribe over one WebSocket; the server pushes records, rolls, presence and announcements to
  members of each campaign, redacted per person. Voice/video uses peer-to-peer WebRTC with the server relaying only setup.

Database tables (server): users, sessions, email codes, campaigns, members (with Co-GM permissions), invites, direct invites,
records, record versions, rolls, friends, conversations, conversation members, messages, notifications, files, backups,
reports, announcements, audit log. Campaign content types (records): characters, NPCs, quests, locations, factions, lore,
timeline events, notes, handouts, sessions, encounters, scenes (maps, tokens, fog), homebrew, relationships. The full API
is in [docs/API.md](docs/API.md).

## Development

Needs Node.js 22.18+ and, for the desktop app, Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/).

```bash
npm ci
npm test               # rules, server (incl. two-player live sync), desktop data layer
npm run test:rust      # the Rust local store
npm run typecheck
npm run server         # API on http://localhost:8787
npm run app            # desktop app with hot reload (Tauri)
npm run dev            # just the interface in a browser at http://localhost:1420 (stores data in the browser)
```

Building installers: [docs/BUILDING.md](docs/BUILDING.md).

To refresh the SRD data: core content comes from [seansbox/daggerheart-srd](https://github.com/seansbox/daggerheart-srd); the
Hope & Fear content that SRD 2.0 made public comes from the structured data of
[Foundryborne Daggerheart](https://github.com/Foundryborne/daggerheart), taking only entries it marks as SRD content (no images
or other assets).

```bash
git clone --depth 1 https://github.com/seansbox/daggerheart-srd /tmp/srd-src
git clone --depth 1 https://github.com/Foundryborne/daggerheart /tmp/fb
npm run srd -- /tmp/srd-src /tmp/fb
```

## Known limits

- Fog of war hides tokens, pins and GM drawings from players' apps; the map image itself is sent whole (as in most virtual
  tabletops), so don't put secrets in the picture.
- Voice/video is a peer-to-peer mesh suited to tables of about six. Very strict networks need a TURN relay
  (Settings → Audio & voice).
- Concurrent edits to the same record are last-write-wins; every earlier version stays in its history and can be restored.
- Unsigned installers show the usual Windows/macOS warnings until signing secrets are added (docs/BUILDING.md).
- Updates: Settings → Application → Check for updates finds new releases and opens the download.

## License notes

This product includes materials from the Daggerheart System Reference Document 1.0 and 2.0, © Critical Role, LLC, under the
terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found at https://www.daggerheart.com/.
There are minor modifications to format and structure.

Daggerheart and all related marks are trademarks of Critical Role, LLC and used with permission. This product is not
affiliated with, endorsed, or sponsored by Critical Role or Darrington Press.

DaggerSpire's own code is under the MIT license (see `LICENSE`). Its name, logo and artwork are original.
