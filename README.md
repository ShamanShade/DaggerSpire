# DaggerSpire

**Website:** https://shamanshade.github.io/DaggerSpire/ (solo mode: saved in your browser)

A Daggerheart campaign, character, homebrew and live-play app for iOS, Android and the web, with a server so the GM and players share one table in real time.

## What works now (phase 1)

- **Accounts**: sign up and sign in; tokens are stored in the device keychain (SecureStore) or browser storage on the web.
- **Campaigns**: create one as GM, players join with a 6-letter code, live updates over WebSocket.
- **Character builder**: the SRD creation steps: class & subclass, heritage (incl. mixed ancestry), traits, Tier 1 equipment, background questions, Experiences, domain cards, name & connections, with rule checks at each step.
- **Character sheet**: Evasion, armor, thresholds and proficiency calculated from your gear; tap-to-mark HP, Stress, Armor and Hope; trait, attack and damage rolls; features and domain cards; inventory and gold; notes. GMs can mark damage on sheets in their campaign.
- **Live table**: party overview, Fear tracker (GM), shared duality and dice rolls (rolled on the server so nobody can fake them), table notes and GM-only notes.
- **Encounters (GM)**: put SRD adversaries on the field with HP/Stress tracking and attack/damage rolls, set an environment with its features, run countdowns; players see the field live without GM-only stats.
- **Compendium**: every SRD class, subclass, ancestry, community, domain card, weapon, armor, item, consumable, adversary, environment and beastform, searchable and filterable by tier.

## Roadmap

1. Session log
2. Level-up (tier options, proficiency, new domain cards, multiclassing) and beastforms / companions
3. Homebrew editor (classes, subclasses, ancestries, communities, domain cards, gear, adversaries) shared into campaigns; the server and the `withHomebrew()` rules helper are already in place
4. App store builds with EAS, server hosting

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

To refresh the SRD data from [seansbox/daggerheart-srd](https://github.com/seansbox/daggerheart-srd):

```bash
git clone --depth 1 https://github.com/seansbox/daggerheart-srd /tmp/srd-src
npm run srd -- /tmp/srd-src
```

## License notes

This product includes materials from the Daggerheart System Reference Document 1.0, © Critical Role, LLC, under the terms of the Darrington Press Community Gaming (DPCGL) License. More information can be found at https://www.daggerheart.com/. There are minor modifications to format and structure.

Daggerheart and all related marks are trademarks of Critical Role, LLC and used with permission. This product is not affiliated with, endorsed, or sponsored by Critical Role or Darrington Press.
