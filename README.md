# DaggerSpire

**Website:** https://shamanshade.github.io/DaggerSpire/

A Daggerheart campaign, character, homebrew and live-play app for iOS, Android and the web, with a server so the GM and players share one table in real time.

## What works now (phase 1)

- **Accounts**: sign up and sign in; tokens are stored in the device keychain (SecureStore) or browser storage on the web.
- **Campaigns**: create one as GM, players join with a 6-letter code, live updates over WebSocket.
- **Character builder**: the SRD creation steps: class & subclass, heritage (incl. mixed ancestry), traits, Tier 1 equipment, background questions, Experiences, domain cards, name & connections, with rule checks at each step.
- **Character sheet**: Evasion, armor, thresholds and proficiency calculated from your gear; tap-to-mark HP, Stress, Armor and Hope; trait, attack and damage rolls; features and domain cards; inventory and gold; notes. GMs can mark damage on sheets in their campaign.
- **Live table**: party overview, Fear tracker (GM), shared duality and dice rolls (rolled on the server so nobody can fake them), table notes and GM-only notes.
- **Encounters (GM)**: put SRD adversaries on the field with HP/Stress tracking and attack/damage rolls, set an environment with its features, run countdowns; players see the field live without GM-only stats.
- **Level-up**: levels 2–10 with tier achievements, advancement slots per tier (traits, HP, Stress, Experiences, Evasion, domain cards, subclass upgrades, Proficiency, multiclassing) and a new domain card each level.
- **Homebrew**: editor for ancestries, communities, classes, subclasses, domains, domain cards, weapons, armor, items, consumables, adversaries, environments and beastforms; share entries into a campaign so the table can use them.
- **Session log**: GM-written recaps per session, readable by the whole table.
- **Hope & Fear expansion** (SRD 2.0): Assassin, Brawler, Warlock and Witch with their 8 subclasses, the Dread domain, 6 ancestries, 6 communities, 6 transformations (taken at creation or mid-campaign), 135 adversaries, 28 environments and 263 weapons, armor, loot and consumables.
- **Advanced player tools**: smart rolls (results update Hope/Stress, Fear goes to the GM; spend Hope on Experiences, Help an Ally, Tag Team, critical damage), short/long rest downtime moves, conditions, death moves with scars, domain card loadout/vault with recall costs, Druid beastforms, Beastbound Ranger companion.
- **Advanced GM tools**: Battle Point budget in the encounter builder, adversary conditions, Fear spending with scene guidance, spotlight tracker, calling rests (GM Fear by the rules, long-term countdowns), campaign wiki with GM-only entries you reveal as handouts.
- **Campaign maker**: map builder (paint terrain, drag to draw, pins, fog of war you reveal live; one-tap wilderness and dungeon generators; players only receive the revealed part), AI helper (NPCs, locations, factions, plot hooks, session plans, encounters from the right-tier adversaries, loot, names; save results to the wiki), auto-built encounters that fill the Battle Point budget. Roll log shows the last 3 and the GM can clear it.
- **Session 0 maker**: start blank or from the SRD's Witherwild campaign frame; pitch, tone, themes, touchstones, background, principles, inciting incident and table expectations, each marked players-see or GM-only; session zero questions (plus class connection questions for the party); safety tools and lines & veils. Publish to players, who answer the questions, add their own lines & veils (shown merged, no names) and mark themselves ready. AI can draft the blank sections.
- **Compendium**: every SRD class, subclass, ancestry, community, domain card, weapon, armor, item, consumable, adversary, environment and beastform, searchable and filterable by tier.

## Roadmap

1. App store builds with EAS

## Hosting the server (accounts + live play on the website)

**AI helper:** on the claude.ai link it uses Claude on the viewer's own account. On your own server it needs a Google Gemini key in `GEMINI_API_KEY` (free from aistudio.google.com/apikey; `GEMINI_MODEL` overrides the default `gemini-3.5-flash`) or an Anthropic key in `ANTHROPIC_API_KEY` (`ANTHROPIC_MODEL` overrides the model). Gemini is used when both are set. The Windows setup asks for either key, optional. Solo mode has no AI.

**On your Windows PC:** download and double-click [`apps/server/windows/DaggerSpire-Server-Setup.cmd`](apps/server/windows/DaggerSpire-Server-Setup.cmd). It installs Node.js, runs the server in the background (and at every sign-in), and gives it a permanent https address with Tailscale Funnel (free account). It ends by showing that address: set it as the repo variable `API_URL` and re-run "Deploy website". Run the file again any time to update; data stays in `%LOCALAPPDATA%\DaggerSpire\data`.

**On a cloud host:**

The server is one small Node process with a SQLite file. `Dockerfile` builds it for any container host; keep `/data` on a persistent volume.

Fly.io example:

```bash
fly launch --no-deploy --name daggerspire-api   # uses the Dockerfile
fly volumes create data --size 1
# in fly.toml: [mounts] source = "data", destination = "/data"; internal_port = 8787
fly deploy
```

Then set the repo variable `API_URL` (Settings → Secrets and variables → Actions → Variables) to the server's https address and re-run the "Deploy website" workflow. The website then has sign-up, sign-in and live campaigns.

## Layout

```
packages/core   SRD data (generated), types, character rules, dice: shared by app and server
apps/server     Node HTTP + WebSocket server, SQLite (built into Node), no framework
apps/app        Expo (React Native) app: iOS, Android and web from one codebase, Expo Router
```

## Running it

Needs Node 22.18 or newer.

```bash
npm install
npm test             # rules + server tests
npm run server       # API on http://localhost:8787 (DB_PATH, PORT env vars)
npm run web          # web app; or `npm run app` and scan the QR code with Expo Go
```

Every push to `main` publishes the solo website to GitHub Pages (`.github/workflows/pages.yml`).

To build the claude.ai website: `npm --workspace @daggerspire/app run build:site`, then publish `apps/app/dist`. By default it is built for a claude.ai artifact (declare its `db` and `user` capabilities): campaigns, sheets and rolls live in the artifact's shared database, so everyone the page is shared with plays live. `SITE_MODE=local` builds a solo version that saves to the browser instead. In website mode GM-only rules and dice run in the page itself, so use the server for a table where that matters.

On a phone, the app talks to port 8787 on the computer running Expo. To point it somewhere else set `EXPO_PUBLIC_API_URL`.

To refresh the SRD data: core content comes from [seansbox/daggerheart-srd](https://github.com/seansbox/daggerheart-srd); the Hope & Fear content that SRD 2.0 made public comes from the structured data of [Foundryborne Daggerheart](https://github.com/Foundryborne/daggerheart), taking only entries it marks as SRD content from Hope & Fear (no images or other assets).

```bash
git clone --depth 1 https://github.com/seansbox/daggerheart-srd /tmp/srd-src
git clone --depth 1 https://github.com/Foundryborne/daggerheart /tmp/fb
npm run srd -- /tmp/srd-src /tmp/fb
```

## License notes

This product includes materials from the Daggerheart System Reference Document 1.0 and 2.0, © Critical Role, LLC, under the terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found at https://www.daggerheart.com/. There are minor modifications to format and structure.

Daggerheart and all related marks are trademarks of Critical Role, LLC and used with permission. This product is not affiliated with, endorsed, or sponsored by Critical Role or Darrington Press.
