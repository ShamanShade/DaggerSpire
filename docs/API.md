# DaggerSpire server API

JSON over HTTPS. Send `Authorization: Bearer <token>` (from register/login) on every request except the ones marked
"no sign-in". Errors are `{"error": "readable message"}` with a 4xx/5xx status; some carry extra fields
(`needsTotp`, `needsVerification`, `current` on a 409). CORS is open because authentication uses headers, not cookies.

Everything a non-GM receives has passed through `redact()` (packages/core/src/records.ts): GM-only records are absent,
`gm` blobs are stripped, hidden quest objectives/unrevealed rewards are removed, scenes lose hidden/fogged tokens and
pins and GM-layer drawings, and encounters lose adversary identities and GM notes.

| Method | Path | Notes |
|---|---|---|
| `GET` | `/api/health` | Server status and version (no sign-in). |
| `GET` | `/api/announcements` | Active maintenance announcements (no sign-in). |
| `POST` | `/api/auth/register` | `{email, password, name, remember?, device?}` → `{token, expires, user}`. First account becomes admin. |
| `POST` | `/api/auth/login` | `{email, password, totp?, remember?, device?}` → `{token, expires, user}`. 401 with `needsTotp` when a code is required. |
| `POST` | `/api/auth/logout` | End this session. |
| `GET` | `/api/auth/sessions` | Your active sessions. |
| `DELETE` | `/api/auth/sessions/:id` | Sign out another session. |
| `POST` | `/api/auth/verify` | `{code}` from the verification email. |
| `POST` | `/api/auth/resend-verification` | Send a new verification code. |
| `POST` | `/api/auth/forgot` | `{email}` → emails a reset code (same reply whether or not the account exists). |
| `POST` | `/api/auth/reset` | `{code, password}`; signs out all sessions. |
| `POST` | `/api/auth/password` | `{current, next}`; signs out other sessions. |
| `POST` | `/api/auth/2fa/setup` | → `{secret, otpauth}`. |
| `POST` | `/api/auth/2fa/enable` | `{code}`. |
| `POST` | `/api/auth/2fa/disable` | `{password}`. |
| `GET` | `/api/me` | GET: your account and notification types. PATCH: `{name?, bio?, avatarFileId?, prefs?}`. DELETE: `{password}` deletes the account. |
| `PATCH` | `/api/me` | ″ |
| `DELETE` | `/api/me` | ″ |
| `GET` | `/api/me/dashboard` | Campaigns, characters, invitations, recent sessions, activity, homebrew, friends, unread count. |
| `GET` | `/api/users/search` | `?q=` name or exact email. |
| `GET` | `/api/users/:id` | Public profile. |
| `GET` | `/api/friends` | Friends, incoming and outgoing requests. |
| `POST` | `/api/friends/request` | `{email}` or `{userId}`. |
| `POST` | `/api/friends/:id/accept` | Accept a request. |
| `DELETE` | `/api/friends/:id` | Remove a friend or decline. |
| `GET` | `/api/conversations` | GET: your conversations. POST `{userIds, name?}`: DM (one person) or group; friends and campaign-mates only. |
| `POST` | `/api/conversations` | ″ |
| `GET` | `/api/conversations/:id/messages` | GET `?before=`: last 100. POST `{body}`. |
| `POST` | `/api/conversations/:id/messages` | ″ |
| `POST` | `/api/conversations/:id/read` | Mark read. |
| `GET` | `/api/notifications` | GET: last 100. DELETE: clear read ones. |
| `POST` | `/api/notifications/read` | `{ids?}` (all when omitted). |
| `DELETE` | `/api/notifications` | ″ |
| `GET` | `/api/campaigns` | GET: yours. POST `{name, description?, setting?, visibility?, houseRules?}`. |
| `POST` | `/api/campaigns` | ″ |
| `GET` | `/api/campaigns/discover` | Friends' campaigns marked 'friends can join'. |
| `POST` | `/api/campaigns/:id/request-join` | Join a friend's open campaign. |
| `GET` | `/api/campaigns/:id` | GET: campaign, members, online, chat id. PATCH (settings permission): details, settings, archived. DELETE `{confirmName}` (GM; backs up first). |
| `PATCH` | `/api/campaigns/:id` | ″ |
| `PATCH` | `/api/campaigns/:id/state` | GMs: `{state?, gmState?}` (Fear, active scene/encounter, spotlight, party stash…). |
| `POST` | `/api/campaigns/:id/announce` | GMs: `{text, session?}` → live toast + notifications. |
| `DELETE` | `/api/campaigns/:id` | ″ |
| `POST` | `/api/campaigns/:id/duplicate` | GM: copy the campaign. |
| `GET` | `/api/campaigns/:id/export` | `?playerSafe=true|false` → `.dspire` bundle (non-GMs always get player-safe). |
| `POST` | `/api/campaigns/import` | `{bundle}` → new campaign you GM. |
| `GET` | `/api/campaigns/:id/backups` | GM. GET: list. POST: back up now. |
| `POST` | `/api/campaigns/:id/backups` | ″ |
| `GET` | `/api/campaigns/:id/backups/:bid` | GM: download a backup. |
| `POST` | `/api/campaigns/:id/backups/:bid/restore` | GM: restore (safety backup first). |
| `PATCH` | `/api/campaigns/:id/members/:uid` | PATCH (GM): `{role?, perms?, transferOwnership?}`. DELETE: remove (members permission) or leave (yourself). |
| `DELETE` | `/api/campaigns/:id/members/:uid` | ″ |
| `GET` | `/api/campaigns/:id/invites` | Members permission. GET: codes and direct invites. POST `{role?, expiresDays?, maxUses?}` → code + `daggerspire://join/CODE` link. |
| `POST` | `/api/campaigns/:id/invites` | ″ |
| `DELETE` | `/api/campaigns/:id/invites/:iid` | Revoke a code. |
| `POST` | `/api/join` | `{code}` (code or link). |
| `POST` | `/api/campaigns/:id/invite-user` | `{email|userId, role?}`. |
| `GET` | `/api/invitations` | Your pending direct invitations. |
| `POST` | `/api/invitations/:id/:answer` | `accept` or `decline`. |
| `GET` | `/api/campaigns/:id/records` | GET `?kind=&since=`: records you may see, redacted. POST `{kind, data, gm?, visibility?, sharedWith?, id?}`. |
| `POST` | `/api/campaigns/:id/records` | ″ |
| `GET` | `/api/library` | Your records outside campaigns (characters, homebrew, notes). GET `?kind=`, POST. |
| `POST` | `/api/library` | ″ |
| `GET` | `/api/records/:id` | GET (redacted). PUT `{data?, gm?, visibility?, sharedWith?, campaignId?, baseRev?, force?}` (409 on a stale `baseRev`). DELETE `{confirm:true}` → trash. |
| `PUT` | `/api/records/:id` | ″ |
| `DELETE` | `/api/records/:id` | ″ |
| `GET` | `/api/records/:id/versions` | Version history (editors only). |
| `POST` | `/api/records/:id/restore` | `{rev}`. |
| `GET` | `/api/campaigns/:id/trash` | Deleted records you may restore. |
| `POST` | `/api/records/:id/undelete` | Restore from the trash. |
| `POST` | `/api/records/:id/move-token` | `{tokenId, x, y}`; checks scene rules, locks and ownership. |
| `POST` | `/api/records/:id/drawings` | `{drawing}` or `{clearMine:true}` when players may draw. |
| `GET` | `/api/campaigns/:id/rolls` | GET: last 200 you may see. POST `{type: action|formula|damage, …, visibility, characterId?, apply?}`; rolled on the server; action rolls update Hope/Stress and Fear. DELETE (GMs): clear. |
| `POST` | `/api/campaigns/:id/rolls` | ″ |
| `DELETE` | `/api/campaigns/:id/rolls` | ″ |
| `POST` | `/api/files` | POST raw bytes with `Content-Type`, `X-Filename`, optional `X-Campaign-Id`, `X-Gm-Only`. GET `/api/files/:id` streams the file if you may see it. |
| `GET` | `/api/campaigns/:id/files` | Campaign files you may see. |
| `DELETE` | `/api/files/:id` | DELETE `{confirm:true}` (owner or campaign GM). |
| `POST` | `/api/reports` | `{userId?, reason}` to the server admins. |
| `GET` | `/api/admin/users` | Admins: `?q=` search. |
| `PATCH` | `/api/admin/users/:id` | Admins: `{banned?, isAdmin?, verified?}`. |
| `GET` | `/api/admin/reports` | Admins: reports. |
| `PATCH` | `/api/admin/reports/:id` | Admins: `{status, resolution}`. |
| `GET` | `/api/admin/health` | Admins: version, uptime, counts, storage, mail mode. |
| `GET` | `/api/admin/logs` | Admins: audit log. |
| `POST` | `/api/admin/announcements` | Admins: `{title, body}` broadcast. |
| `DELETE` | `/api/admin/announcements/:id` | Admins: retire. |

## Realtime (WebSocket)

Connect to `wss://<server>/ws` and send `{"type":"hello","token":"…"}` first (within 10 s). The server replies
`{"type":"ready","userId"}`.

Client → server:

| Message | Meaning |
|---|---|
| `{"type":"subscribe","campaignId"}` | Receive live events for a campaign you belong to. Reply: `subscribed` with who's online. |
| `{"type":"unsubscribe","campaignId"}` | Stop. |
| `{"type":"voice","campaignId","join":true\|false}` | Join or leave the campaign's voice/video room. |
| `{"type":"rtc","campaignId","to","payload"}` | WebRTC offer/answer/ICE for a peer in the same room (relayed as-is). |
| `{"type":"typing","campaignId"}` | Typing indicator. |
| `{"type":"ping","t"}` | Keep-alive; reply `pong`. |

Server → client (campaign events are built separately for each recipient, so redaction applies):

| Message | Meaning |
|---|---|
| `record` `{record}` | A record you may see was created or changed. |
| `recordGone` `{id, kind}` | A record was deleted or is no longer visible to you. |
| `roll` `{roll}` | A roll you may see. `rollsCleared` when a GM clears the log. |
| `campaign` `{campaign}` | Campaign details/state changed (no `gmState` for non-GMs). |
| `members`, `presence` | Membership and who's online. |
| `announcement` | GM announcement. `maintenance` for server-wide notices. |
| `notification`, `message` | Your notifications and messages. |
| `voice`, `rtc` | Voice room changes and relayed signalling. |
| `removed`, `campaignDeleted` | You left / were removed, or the campaign was deleted. |
