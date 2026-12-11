# Backups and restoring

Campaigns can run for years, so DaggerSpire keeps several independent layers of protection.

## On your computer (local campaigns, your library, cached online campaigns)

- **Where:** the app-data folder shown in **Settings → Application** (Windows: `%APPDATA%\com.shamanshade.daggerspire`,
  macOS: `~/Library/Application Support/com.shamanshade.daggerspire`). `daggerspire.sqlite` is the database,
  `files/` holds uploads, `backups/` holds backups.
- **Automatic:** a complete copy of the database (`backups/db-<time>-automatic.sqlite`) when the app starts and every
  15 minutes while anything changed. The 20 newest automatic copies are kept.
- **Manual:** **Settings → Application → Back up now**. Kept until you delete them.
- **Restore everything:** **Settings → Application**, pick a backup, **Restore**. A safety copy of the current state is
  made first (`before-restore`), so a restore can itself be undone.
- **Per campaign:** Campaign → Overview → **Backups & export → Back up now** saves a campaign file in `backups/`; restoring
  one rolls only that campaign back (again with a safety copy first).
- **Deleting a campaign** asks you to type its name and takes a full backup first.
- **Record history and trash:** every change keeps the previous version (last 100 per record); open **History** on any
  record to restore one. Deleted records go to the campaign trash (Overview → Backups & export) or the library trash
  (Settings → Application) and can be restored.

To move to a new computer: install DaggerSpire, close it, and copy the whole app-data folder across; or export each
campaign to a `.dspire` file and import it on the new machine.

## On a server (online campaigns)

- **Where:** `$DATA_DIR` (Windows setup: `%LOCALAPPDATA%\DaggerSpire\data`; Docker: the `/data` volume).
  `daggerspire.db`, `files/` and `backups/<campaign id>/*.dspire`.
- **Automatic:** each campaign is backed up once a day if it changed, when a session starts and ends, and before it is
  archived, restored or deleted. The 30 newest automatic backups per campaign are kept; others until deleted.
- **Manual / restore:** GMs use Campaign → Overview → **Backups & export**. Restores take a safety backup first.
- **Whole-server backup:** stop the server (or use `sqlite3 daggerspire.db ".backup copy.db"` while it runs) and copy the
  data folder. Restoring is copying it back.

## Exports

Any campaign can be exported at any time to a portable `.dspire` file ([format](EXPORT_FORMAT.md)): **full** (GMs) or
**player-safe** (anyone; GM-only content removed). Characters, sessions and homebrew collections export the same way.
Keep exports somewhere other than the computer that runs the campaign.
