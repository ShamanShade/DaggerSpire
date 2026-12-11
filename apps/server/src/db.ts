import { DatabaseSync } from 'node:sqlite';

export type Row = Record<string, unknown>;

/**
 * Schema migrations, applied in order and recorded in `schema_migrations`. Never edit a shipped migration:
 * add a new one. Each runs in a transaction.
 */
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'initial',
    sql: `
    CREATE TABLE users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0, avatar_file TEXT, bio TEXT NOT NULL DEFAULT '', prefs TEXT NOT NULL DEFAULT '{}',
      is_admin INTEGER NOT NULL DEFAULT 0, banned INTEGER NOT NULL DEFAULT 0, totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0,
      created INTEGER NOT NULL, last_seen INTEGER
    );
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, last_used INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE email_codes (
      code_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE campaigns (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', setting TEXT NOT NULL DEFAULT '',
      cover_file TEXT, visibility TEXT NOT NULL DEFAULT 'invite', house_rules TEXT NOT NULL DEFAULT '',
      settings TEXT NOT NULL DEFAULT '{}', state TEXT NOT NULL DEFAULT '{}', gm_state TEXT NOT NULL DEFAULT '{}',
      archived INTEGER NOT NULL DEFAULT 0, owner_id TEXT NOT NULL REFERENCES users(id), created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE members (
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('gm','cogm','player','observer')), perms TEXT NOT NULL DEFAULT '[]', joined INTEGER NOT NULL,
      PRIMARY KEY (campaign_id, user_id)
    );
    CREATE TABLE invites (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, code TEXT UNIQUE NOT NULL,
      role TEXT NOT NULL DEFAULT 'player', created_by TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER, max_uses INTEGER, uses INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE direct_invites (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'player', status TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL,
      UNIQUE (campaign_id, user_id)
    );
    CREATE TABLE records (
      id TEXT PRIMARY KEY, campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE, kind TEXT NOT NULL,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, visibility TEXT NOT NULL, shared_with TEXT NOT NULL DEFAULT '[]',
      data TEXT NOT NULL, gm TEXT, rev INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL, updated INTEGER NOT NULL, deleted INTEGER
    );
    CREATE INDEX records_campaign ON records (campaign_id, kind);
    CREATE INDEX records_owner ON records (owner_id, kind);
    CREATE TABLE record_versions (
      id INTEGER PRIMARY KEY, record_id TEXT NOT NULL REFERENCES records(id) ON DELETE CASCADE, rev INTEGER NOT NULL,
      data TEXT NOT NULL, gm TEXT, visibility TEXT NOT NULL, user_id TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX record_versions_record ON record_versions (record_id, rev);
    CREATE TABLE rolls (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
      who TEXT NOT NULL, label TEXT NOT NULL, visibility TEXT NOT NULL DEFAULT 'public', data TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX rolls_campaign ON rolls (campaign_id, created);
    CREATE TABLE friends (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, friend_id)
    );
    CREATE TABLE conversations (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('dm','group','campaign')), name TEXT NOT NULL DEFAULT '',
      campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE, created INTEGER NOT NULL, updated INTEGER NOT NULL
    );
    CREATE TABLE conversation_members (
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      last_read INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (conversation_id, user_id)
    );
    CREATE TABLE messages (
      id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, user_id TEXT NOT NULL,
      body TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX messages_conversation ON messages (conversation_id, created);
    CREATE TABLE notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL, title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '', link TEXT, read INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
    );
    CREATE INDEX notifications_user ON notifications (user_id, created);
    CREATE TABLE files (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE,
      name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, gm_only INTEGER NOT NULL DEFAULT 0,
      public INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
    );
    CREATE TABLE backups (
      id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, created_by TEXT, reason TEXT NOT NULL, size INTEGER NOT NULL, created INTEGER NOT NULL
    );
    CREATE TABLE reports (
      id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, target_user_id TEXT, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
      resolution TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL
    );
    CREATE TABLE announcements (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY, user_id TEXT, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
    `,
  },
];

const V1_TABLES = ['users', 'sessions', 'campaigns', 'members', 'docs', 'rolls'];

export function openDb(path: string) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  // A database from DaggerSpire 1.x has no schema_migrations table: set its tables aside so they can be imported below.
  const has = (t: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!has('schema_migrations') && has('users')) {
    db.exec('PRAGMA foreign_keys = OFF; BEGIN');
    for (const t of V1_TABLES) if (has(t)) db.exec(`ALTER TABLE ${t} RENAME TO v1_${t}`);
    db.exec('COMMIT; PRAGMA foreign_keys = ON');
  }
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied INTEGER NOT NULL)');
  const done = new Set((db.prepare('SELECT id FROM schema_migrations').all() as Row[]).map((r) => r.id as number));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations VALUES (?, ?, ?)').run(m.id, m.name, Date.now());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  if (has('v1_users') && !db.prepare('SELECT 1 FROM schema_migrations WHERE id = 1001').get()) importV1(db);
  const q = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...(args as never[])) as Row[];
  const one = (sql: string, ...args: unknown[]) => db.prepare(sql).get(...(args as never[])) as Row | undefined;
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...(args as never[]));
  const tx = <T>(fn: () => T): T => {
    db.exec('BEGIN');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  return { db, q, one, run, tx };
}
export type Db = ReturnType<typeof openDb>;

/**
 * One-time import of a DaggerSpire 1.x database: accounts (same password hashing, so sign-ins keep working),
 * characters and homebrew (into each person's library or their campaign), campaigns with their members,
 * Fear, and table/GM notes. The old tables stay in the file as v1_* in case anything needs checking.
 */
function importV1(db: DatabaseSync) {
  const all = (sql: string) => db.prepare(sql).all() as Row[];
  const ins = (sql: string, ...a: unknown[]) => db.prepare(sql).run(...(a as never[]));
  const parse = (s: unknown, d: unknown = {}) => {
    try { return JSON.parse(String(s)); } catch { return d; }
  };
  const now = Date.now();
  const uid = new Map<number, string>();
  const cid = new Map<number, string>();
  db.exec('BEGIN');
  try {
    let first = true;
    for (const u of all('SELECT * FROM v1_users ORDER BY id')) {
      const id = crypto.randomUUID();
      uid.set(u.id as number, id);
      ins('INSERT INTO users (id, email, name, salt, hash, verified, is_admin, created) VALUES (?, ?, ?, ?, ?, 1, ?, ?)', id, u.email, u.name, u.salt, u.hash, first ? 1 : 0, now);
      first = false;
    }
    for (const c of all('SELECT * FROM v1_campaigns')) {
      const owner = uid.get(c.gm_id as number);
      if (!owner) continue;
      const id = crypto.randomUUID();
      cid.set(c.id as number, id);
      const state = parse(c.state) as Row;
      const secret = parse(c.secret) as Row;
      ins("INSERT INTO campaigns (id, name, state, gm_state, owner_id, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)", id, c.name, JSON.stringify({ fear: Number(state.fear) || 0 }), JSON.stringify({ v1: secret }), owner, (c.created as number) || now, now);
      const conv = crypto.randomUUID();
      ins("INSERT INTO conversations (id, kind, name, campaign_id, created, updated) VALUES (?, 'campaign', ?, ?, ?, ?)", conv, c.name, id, now, now);
      for (const m of all(`SELECT * FROM v1_members WHERE campaign_id = ${Number(c.id)}`)) {
        const u = uid.get(m.user_id as number);
        if (!u) continue;
        ins('INSERT OR IGNORE INTO members (campaign_id, user_id, role, perms, joined) VALUES (?, ?, ?, ?, ?)', id, u, m.role === 'gm' ? 'gm' : 'player', '[]', now);
        ins('INSERT OR IGNORE INTO conversation_members (conversation_id, user_id) VALUES (?, ?)', conv, u);
      }
      const note = (title: string, body: unknown, visibility: string) => body && ins(
        "INSERT INTO records (id, campaign_id, kind, owner_id, visibility, data, created, updated) VALUES (?, ?, 'note', ?, ?, ?, ?, ?)",
        crypto.randomUUID(), id, owner, visibility, JSON.stringify({ title, scope: visibility === 'gm' ? 'gm' : 'campaign', folder: 'Imported from 1.x', body: `<p>${String(body).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</p>`, tags: [] }), now, now,
      );
      note('Table notes (1.x)', state.notes, 'party');
      note('GM notes (1.x)', secret.notes, 'gm');
    }
    for (const d of all('SELECT * FROM v1_docs')) {
      const owner = uid.get(d.owner_id as number);
      if (!owner) continue;
      const campaign = d.campaign_id == null ? null : cid.get(d.campaign_id as number) ?? null;
      const data = parse(d.data) as Row;
      if (d.kind === 'character') {
        ins('INSERT INTO records (id, campaign_id, kind, owner_id, visibility, data, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', crypto.randomUUID(), campaign, 'character', owner, campaign ? 'party' : 'private', JSON.stringify(data), now, (d.updated as number) || now);
      } else if (d.kind === 'homebrew' && data.collection) {
        ins('INSERT INTO records (id, campaign_id, kind, owner_id, visibility, data, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', crypto.randomUUID(), campaign, 'homebrew', owner, campaign ? 'party' : 'private',
          JSON.stringify({ collection: data.collection, entry: data.entry ?? data, enabled: true, collectionName: 'Imported from 1.x' }), now, now);
      } else if (d.kind === 'session0' && campaign) {
        ins("INSERT INTO records (id, campaign_id, kind, owner_id, visibility, data, created, updated) VALUES (?, ?, 'lore', ?, 'gm', ?, ?, ?)", crypto.randomUUID(), campaign, owner,
          JSON.stringify({ title: `Session zero: ${data.name ?? ''}`, category: 'Session zero', body: `<pre>${JSON.stringify(data, null, 1).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`, tags: ['imported'] }), now, now);
      }
    }
    ins("INSERT INTO schema_migrations VALUES (1001, 'import-v1', ?)", now);
    db.exec('COMMIT');
    console.log(`Imported DaggerSpire 1.x data: ${uid.size} accounts, ${cid.size} campaigns.`);
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
