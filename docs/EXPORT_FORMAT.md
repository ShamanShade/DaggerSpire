# The `.dspire` export format

Every export (a campaign, a character, a homebrew collection, a session) is one UTF-8 JSON file with the same envelope,
so any of them can be imported on any DaggerSpire install, on a computer or a server. The format is defined in
`packages/core/src/exchange.ts`.

```jsonc
{
  "format": "daggerspire-export",      // always this
  "version": 1,                        // format version; newer apps read older files
  "scope": "campaign",                 // campaign | character | homebrew | session | records
  "exportedAt": "2026-12-11T15:00:00.000Z",
  "app": "DaggerSpire desktop",
  "playerSafe": false,                 // true: GM-only content was removed
  "campaign": {                        // only for scope "campaign"
    "id": "…", "name": "…", "description": "…", "setting": "…", "coverFileId": "…",
    "houseRules": "<p>…</p>",          // HTML
    "settings": { "partyInventory": true, "playerRollVisibility": "public", "homebrewDisabled": [] },
    "state":   { "fear": 3, "activeSceneId": "…", "partyItems": [] },
    "gmState": { "screenNotes": "…" }   // absent in player-safe exports
  },
  "records": [ /* CampaignRecord, see below */ ],
  "rolls": [ /* dice history (public only in player-safe exports) */ ],
  "files": [ { "id": "…", "name": "map.png", "mime": "image/png", "data": "<base64>" } ]
}
```

## Records

```jsonc
{
  "id": "uuid",
  "campaignId": "uuid or null",
  "kind": "character | npc | quest | location | faction | lore | event | note | handout | session | encounter | scene | homebrew | link",
  "ownerId": "…",
  "visibility": "gm | party | private | users",
  "sharedWith": ["user id", "…"],   // for visibility "users"
  "data": { },                       // the content; shape per kind in packages/core/src/records.ts (KindData)
  "gm": { "secrets": "<p>…</p>" },  // GM-only fields; absent in player-safe exports
  "rev": 3, "createdAt": 0, "updatedAt": 0
}
```

Rich text fields are HTML. Links between records inside rich text look like `ds://npc/<id>`. Files referenced by id
(portraits, maps, handouts, token art) are included in `files`.

## Importing

Imports never overwrite anything: every record (and the campaign) gets a new id, and ids referenced inside record data are
rewritten to match. Files keep their ids. Files that fail a content check are skipped. An import made with a newer format
version than the app supports is refused with a message to update.
