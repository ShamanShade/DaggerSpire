// Upgrading a DaggerSpire 1.x server database: accounts keep their passwords, and characters, homebrew and
// campaigns come across.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { scryptSync } from 'node:crypto';
import { createApp } from '../src/app.ts';

test('a 1.x database is imported on first start', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ds-v1-'));
  const path = join(dir, 'daggerspire.db');
  const old = new DatabaseSync(path);
  // Schema exactly as DaggerSpire 1.x created it.
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL);
    CREATE TABLE campaigns (id INTEGER PRIMARY KEY, name TEXT NOT NULL, gm_id INTEGER NOT NULL REFERENCES users(id), join_code TEXT UNIQUE NOT NULL,
      state TEXT NOT NULL DEFAULT '{"fear":0,"notes":""}', secret TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
    CREATE TABLE members (campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (campaign_id, user_id));
    CREATE TABLE docs (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE rolls (id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id INTEGER NOT NULL, who TEXT NOT NULL, label TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL);
  `);
  const salt = 'abcd1234abcd1234abcd1234abcd1234';
  const hash = scryptSync('old password!', salt, 64).toString('hex');
  old.prepare('INSERT INTO users VALUES (1, ?, ?, ?, ?)').run('gm@old.dev', 'Old GM', salt, hash);
  old.prepare('INSERT INTO users VALUES (2, ?, ?, ?, ?)').run('pc@old.dev', 'Old Player', salt, hash);
  old.prepare("INSERT INTO campaigns VALUES (1, 'Old Campaign', 1, 'ABCDEF', ?, ?, 1)").run('{"fear":5,"notes":"Meet at the inn"}', '{"notes":"The duke is a lich"}');
  old.prepare("INSERT INTO members VALUES (1, 1, 'gm'), (1, 2, 'player')").run();
  old.prepare("INSERT INTO docs VALUES (1, 'character', 2, 1, ?, 1)").run(JSON.stringify({ name: 'Old Hero', level: 3, classId: 'bard' }));
  old.prepare("INSERT INTO docs VALUES (2, 'homebrew', 1, NULL, ?, 1)").run(JSON.stringify({ collection: 'items', entry: { name: 'Old Relic', text: 'Glows.' } }));
  old.close();

  process.env.RATE_LIMIT_PER_MIN = '100000';
  const app = createApp({ dbPath: path, dataDir: dir });
  await new Promise<void>((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  const post = (p: string, body: unknown, token?: string) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) }).then((r) => r.json());
  const get = (p: string, token: string) => fetch(base + p, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.json());
  try {
    const gm = await post('/api/auth/login', { email: 'gm@old.dev', password: 'old password!' });
    assert.ok(gm.token, 'old password still works');
    assert.equal(gm.user.isAdmin, true);
    const pc = await post('/api/auth/login', { email: 'pc@old.dev', password: 'old password!' });
    const [camp] = await get('/api/campaigns', gm.token);
    assert.equal(camp.name, 'Old Campaign');
    assert.equal(camp.state.fear, 5);
    const chars = await get(`/api/campaigns/${camp.id}/records?kind=character`, pc.token);
    assert.equal(chars[0].data.name, 'Old Hero');
    const notes = await get(`/api/campaigns/${camp.id}/records?kind=note`, pc.token);
    assert.ok(JSON.stringify(notes).includes('Meet at the inn'));
    assert.ok(!JSON.stringify(notes).includes('lich'), 'old GM notes stay GM-only');
    const lib = await get('/api/library?kind=homebrew', gm.token);
    assert.equal(lib[0].data.entry.name, 'Old Relic');
  } finally {
    app.close();
  }
  // Second start doesn't import twice.
  const again = createApp({ dbPath: path, dataDir: dir });
  const n = (again.db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n;
  assert.equal(n, 2);
  again.close();
});
