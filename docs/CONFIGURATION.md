# Server configuration

All settings are environment variables. None are required. To keep them in a file, copy
`apps/server/.env.example` to `.env` and start the server with `node --env-file=.env apps/server/src/index.ts`.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `8787` | Port to listen on. |
| `HOST` | all interfaces | `127.0.0.1` keeps the server private to this machine (e.g. behind a tunnel or reverse proxy). |
| `DATA_DIR` | `./data` | Folder for the database, uploaded files and backups. Keep it on persistent storage. |
| `DB_PATH` | `$DATA_DIR/daggerspire.db` | Database file, if it should live somewhere else. |
| `SMTP_URL` | (none) | Outgoing mail, e.g. `smtps://user:password@smtp.example.com:465`. Without it, verification and reset codes are printed to the server log and shown in the admin log. |
| `MAIL_FROM` | `DaggerSpire <no-reply@localhost>` | Sender address for mail. |
| `REQUIRE_EMAIL_VERIFICATION` | `false` | `true` blocks sign-in until the account's email is verified. Only turn on with `SMTP_URL` set. |
| `ADMIN_EMAILS` | (none) | Comma-separated emails that become administrators when they register. The first account on a new server is always an administrator. |
| `RATE_LIMIT_PER_MIN` | `600` | Requests per minute per IP address. Sign-in, registration and reset are separately limited to 20 per minute. |
| `USER_QUOTA_MB` | `1024` | Upload storage per account. |

Limits that are fixed: uploads up to 25 MB (PNG, JPEG, GIF, WebP, PDF, plain text, Markdown, checked by content), JSON
requests up to 4 MB, sessions last 30 days with "remember me" and 24 hours without.

## Security notes

- Passwords are hashed with scrypt and a per-account salt. Session tokens are random 256-bit values stored only as SHA-256
  hashes. Two-factor sign-in uses standard 6-digit TOTP codes.
- All permission checks happen on the server. GM-only content is removed per recipient before any response, live event,
  export or file download.
- Use HTTPS for any server reachable from the internet (Tailscale Funnel, Caddy, or your host's TLS).
- The server keeps an audit log of sign-ins, account changes, admin actions and campaign deletions/restores.
