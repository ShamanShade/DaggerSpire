import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, type WebSocket } from 'ws';
import { rollDice, rollDuality } from '@daggerspire/core';

const MAX_BODY = 512 * 1024;
const DOC_KINDS = new Set(['character', 'homebrew', 'session0']);
const rng = () => randomInt(0, 2 ** 32) / 2 ** 32; // server-side dice so players can't fake rolls

type User = { id: number; email: string; name: string };
type Row = Record<string, unknown>;
class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function createApp(dbPath = ':memory:') {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS campaigns (id INTEGER PRIMARY KEY, name TEXT NOT NULL, gm_id INTEGER NOT NULL REFERENCES users(id), join_code TEXT UNIQUE NOT NULL,
      state TEXT NOT NULL DEFAULT '{"fear":0,"notes":""}', secret TEXT NOT NULL DEFAULT '{}', created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS members (campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL, PRIMARY KEY (campaign_id, user_id));
    CREATE TABLE IF NOT EXISTS docs (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id INTEGER REFERENCES campaigns(id) ON DELETE SET NULL, data TEXT NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS rolls (id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, user_id INTEGER NOT NULL,
      who TEXT NOT NULL, label TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL);
  `);

  // ---------- helpers ----------
  const q = (sql: string, ...args: unknown[]) => db.prepare(sql).all(...(args as never[])) as Row[];
  const one = (sql: string, ...args: unknown[]) => db.prepare(sql).get(...(args as never[])) as Row | undefined;
  const run = (sql: string, ...args: unknown[]) => db.prepare(sql).run(...(args as never[]));
  const sha = (s: string) => createHash('sha256').update(s).digest('hex');
  const hashPw = (pw: string, salt: string) => scryptSync(pw, salt, 64).toString('hex');
  const str = (v: unknown, name: string, max = 200) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) throw new HttpError(400, `${name} is required (max ${max} chars).`);
    return v.trim();
  };
  const obj = (v: unknown, name: string) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, `${name} must be an object.`);
    return v as Row;
  };
  const newSession = (userId: number) => {
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO sessions VALUES (?, ?, ?)', sha(token), userId, Date.now());
    return token;
  };
  const userFor = (token?: string) =>
    token ? (one('SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', sha(token)) as User | undefined) : undefined;
  const role = (campaignId: number, userId: number) => one('SELECT role FROM members WHERE campaign_id = ? AND user_id = ?', campaignId, userId)?.role as string | undefined;
  const docOut = (r: Row) => ({ id: r.id, kind: r.kind, ownerId: r.owner_id, campaignId: r.campaign_id, data: JSON.parse(r.data as string), updated: r.updated });
  const campaignOut = (r: Row, isGm: boolean) => ({
    id: r.id,
    name: r.name,
    gmId: r.gm_id,
    joinCode: r.join_code,
    state: JSON.parse(r.state as string),
    ...(isGm ? { secret: JSON.parse(r.secret as string) } : {}),
  });
  const rollOut = (r: Row) => ({ id: r.id, userId: r.user_id, who: r.who, label: r.label, roll: JSON.parse(r.data as string), created: r.created });
  const members = (id: number) => q('SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ?', id);
  const joinCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('');

  // shortcut: in-memory login throttle, resets on restart; move to the DB if the server runs as several processes.
  const failures = new Map<string, { n: number; until: number }>();
  // shortcut: in-memory AI quota per user, resets on restart.
  const aiUse = new Map<number, number[]>();
  const AI_PER_HOUR = 30;

  // ---------- realtime ----------
  type Sub = { ws: WebSocket; userId: number; campaignId: number };
  const subs = new Set<Sub>();
  const broadcast = (campaignId: number, make: (s: Sub) => unknown) => {
    for (const s of subs) if (s.campaignId === campaignId && s.ws.readyState === 1) s.ws.send(JSON.stringify(make(s)));
  };
  const pushCampaign = (campaignId: number) => {
    const c = one('SELECT * FROM campaigns WHERE id = ?', campaignId)!;
    broadcast(campaignId, (s) => ({ type: 'campaign', campaign: campaignOut(c, s.userId === c.gm_id) }));
  };

  // ---------- routes ----------
  async function handle(method: string, path: string, user: User | undefined, body: Row) {
    const need = () => {
      if (!user) throw new HttpError(401, 'Sign in required.');
      return user;
    };
    let m: RegExpMatchArray | null;

    if (method === 'GET' && path === '/api/health') return { ok: true };

    if (method === 'POST' && (path === '/api/register' || path === '/api/login')) {
      const email = str(body.email, 'email', 254).toLowerCase();
      const password = str(body.password, 'password', 200);
      if (path === '/api/register') {
        if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters.');
        if (one('SELECT 1 FROM users WHERE email = ?', email)) throw new HttpError(409, 'That email is already registered.');
        const salt = randomBytes(16).toString('hex');
        const id = Number(run('INSERT INTO users (email, name, salt, hash) VALUES (?, ?, ?, ?)', email, str(body.name, 'name', 80), salt, hashPw(password, salt)).lastInsertRowid);
        return { token: newSession(id), user: { id, email, name: body.name } };
      }
      const f = failures.get(email);
      if (f && f.n >= 10 && f.until > Date.now()) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
      const u = one('SELECT * FROM users WHERE email = ?', email);
      if (!u || !timingSafeEqual(Buffer.from(hashPw(password, u.salt as string), 'hex'), Buffer.from(u.hash as string, 'hex'))) {
        failures.set(email, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 15 * 60_000 });
        throw new HttpError(401, 'Wrong email or password.');
      }
      failures.delete(email);
      return { token: newSession(u.id as number), user: { id: u.id, email: u.email, name: u.name } };
    }

    if (method === 'GET' && path === '/api/me') return { user: need() };

    // Campaigns
    if (method === 'GET' && path === '/api/campaigns') {
      const u = need();
      return q('SELECT c.*, m.role FROM campaigns c JOIN members m ON m.campaign_id = c.id WHERE m.user_id = ? ORDER BY c.created DESC', u.id).map((r) => ({
        ...campaignOut(r, r.role === 'gm'),
        role: r.role,
      }));
    }
    if (method === 'POST' && path === '/api/campaigns') {
      const u = need();
      const id = Number(run('INSERT INTO campaigns (name, gm_id, join_code, created) VALUES (?, ?, ?, ?)', str(body.name, 'name', 100), u.id, joinCode(), Date.now()).lastInsertRowid);
      run("INSERT INTO members VALUES (?, ?, 'gm')", id, u.id);
      return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', id)!, true);
    }
    if (method === 'POST' && path === '/api/campaigns/join') {
      const u = need();
      const c = one('SELECT * FROM campaigns WHERE join_code = ?', str(body.code, 'code', 12).toUpperCase());
      if (!c) throw new HttpError(404, 'No campaign with that code.');
      run("INSERT OR IGNORE INTO members VALUES (?, ?, 'player')", c.id, u.id);
      broadcast(c.id as number, () => ({ type: 'members', members: members(c.id as number) }));
      return campaignOut(c, c.gm_id === u.id);
    }

    if ((m = path.match(/^\/api\/campaigns\/(\d+)(\/rolls)?$/))) {
      const u = need();
      const id = Number(m[1]);
      const r = role(id, u.id);
      if (!r) throw new HttpError(404, 'Campaign not found.');
      if (method === 'GET' && !m[2]) {
        return {
          campaign: { ...campaignOut(one('SELECT * FROM campaigns WHERE id = ?', id)!, r === 'gm'), role: r },
          members: members(id),
          docs: q('SELECT * FROM docs WHERE campaign_id = ? ORDER BY id', id).map(docOut),
          rolls: q('SELECT * FROM rolls WHERE campaign_id = ? ORDER BY id DESC LIMIT 50', id).map(rollOut),
        };
      }
      if (method === 'PATCH' && !m[2]) {
        if (r !== 'gm') throw new HttpError(403, 'Only the GM can change the campaign.');
        if (body.name !== undefined) run('UPDATE campaigns SET name = ? WHERE id = ?', str(body.name, 'name', 100), id);
        if (body.state !== undefined) run('UPDATE campaigns SET state = ? WHERE id = ?', JSON.stringify(obj(body.state, 'state')), id);
        if (body.secret !== undefined) run('UPDATE campaigns SET secret = ? WHERE id = ?', JSON.stringify(obj(body.secret, 'secret')), id);
        pushCampaign(id);
        return campaignOut(one('SELECT * FROM campaigns WHERE id = ?', id)!, true);
      }
      if (method === 'DELETE' && !m[2]) {
        if (r !== 'gm') throw new HttpError(403, 'Only the GM can delete the campaign.');
        run('DELETE FROM campaigns WHERE id = ?', id);
        broadcast(id, () => ({ type: 'deleted' }));
        return { ok: true };
      }
      if (method === 'DELETE' && m[2]) {
        if (r !== 'gm') throw new HttpError(403, 'Only the GM can clear the rolls.');
        run('DELETE FROM rolls WHERE campaign_id = ?', id);
        broadcast(id, () => ({ type: 'rollsCleared' }));
        return { ok: true };
      }
      if (method === 'POST' && m[2]) {
        const mod = Number(body.modifier ?? 0);
        const adv = Number(body.advantage ?? 0);
        if (!Number.isInteger(mod) || Math.abs(mod) > 50 || ![-1, 0, 1].includes(adv)) throw new HttpError(400, 'Bad modifier or advantage.');
        const roll = body.expression ? rollDice(String(body.expression), rng) : rollDuality(mod, adv as -1 | 0 | 1, rng);
        if (!roll) throw new HttpError(400, 'Dice must look like 2d6+3.');
        const label = typeof body.label === 'string' ? body.label.slice(0, 100) : '';
        const who = typeof body.who === 'string' && body.who.trim() ? body.who.slice(0, 80) : u.name;
        const rid = Number(run('INSERT INTO rolls (campaign_id, user_id, who, label, data, created) VALUES (?, ?, ?, ?, ?, ?)', id, u.id, who, label, JSON.stringify(roll), Date.now()).lastInsertRowid);
        const out = rollOut(one('SELECT * FROM rolls WHERE id = ?', rid)!);
        broadcast(id, () => ({ type: 'roll', roll: out }));
        // An action roll with Fear gives the GM a Fear (players can't edit the campaign, so the server does it).
        if (body.action === true && roll.kind === 'duality' && roll.outcome === 'fear') {
          const st = JSON.parse(one('SELECT state FROM campaigns WHERE id = ?', id)!.state as string);
          run('UPDATE campaigns SET state = ? WHERE id = ?', JSON.stringify({ ...st, fear: Math.min(12, (Number(st.fear) || 0) + 1) }), id);
          pushCampaign(id);
        }
        return out;
      }
    }

    // AI helper: needs ANTHROPIC_API_KEY on this server; the key never leaves it.
    if (method === 'POST' && path === '/api/ai') {
      const u = need();
      const gemini = process.env.GEMINI_API_KEY;
      const anthropic = process.env.ANTHROPIC_API_KEY;
      if (!gemini && !anthropic) throw new HttpError(501, 'The AI helper is not set up on this server (add a Google Gemini or Anthropic API key).');
      const prompt = str(body.prompt, 'prompt', 20000);
      const now = Date.now();
      const recent = (aiUse.get(u.id) ?? []).filter((t) => now - t < 3600_000);
      if (recent.length >= AI_PER_HOUR) throw new HttpError(429, `AI helper limit reached (${AI_PER_HOUR} per hour). Try again later.`);
      aiUse.set(u.id, [...recent, now]);
      if (gemini) {
        const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash';
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-goog-api-key': gemini },
          body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] }),
        });
        const out = (await res.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; error?: { message?: string } };
        if (!res.ok) throw new HttpError(502, `AI request failed: ${out.error?.message ?? res.status}`);
        return { text: (out.candidates?.[0]?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('') };
      }
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': anthropic!, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 2000, messages: [{ role: 'user', content: prompt }] }),
      });
      const out = (await res.json().catch(() => ({}))) as { content?: { type: string; text?: string }[]; error?: { message?: string } };
      if (!res.ok) throw new HttpError(502, `AI request failed: ${out.error?.message ?? res.status}`);
      return { text: (out.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('') };
    }

    // Docs (characters, homebrew)
    if (path === '/api/docs' && method === 'GET') {
      const u = need();
      return q('SELECT * FROM docs WHERE owner_id = ? ORDER BY updated DESC', u.id).map(docOut);
    }
    const checkCampaign = (u: User, campaignId: unknown) => {
      if (campaignId == null) return null;
      if (!role(Number(campaignId), u.id)) throw new HttpError(403, 'You are not in that campaign.');
      return Number(campaignId);
    };
    if (path === '/api/docs' && method === 'POST') {
      const u = need();
      if (!DOC_KINDS.has(body.kind as string)) throw new HttpError(400, 'kind must be character, homebrew or session0.');
      const campaignId = checkCampaign(u, body.campaignId);
      const id = Number(run('INSERT INTO docs (kind, owner_id, campaign_id, data, updated) VALUES (?, ?, ?, ?, ?)', body.kind, u.id, campaignId, JSON.stringify(obj(body.data, 'data')), Date.now()).lastInsertRowid);
      const doc = docOut(one('SELECT * FROM docs WHERE id = ?', id)!);
      if (campaignId) broadcast(campaignId, () => ({ type: 'doc', doc }));
      return doc;
    }
    if ((m = path.match(/^\/api\/docs\/(\d+)$/))) {
      const u = need();
      const d = one('SELECT * FROM docs WHERE id = ?', Number(m[1]));
      const r = d?.campaign_id ? role(d.campaign_id as number, u.id) : undefined;
      if (!d || (d.owner_id !== u.id && !r)) throw new HttpError(404, 'Not found.');
      if (method === 'GET') return docOut(d);
      if (method === 'PUT') {
        // GMs may edit sheets in their campaign (e.g. mark damage); players only their own.
        if (d.owner_id !== u.id && r !== 'gm') throw new HttpError(403, 'Not your sheet.');
        const campaignId = 'campaignId' in body && d.owner_id === u.id ? checkCampaign(u, body.campaignId) : (d.campaign_id as number | null);
        // shortcut: last write wins per doc; add version numbers if two people editing one sheet at once becomes a problem.
        run('UPDATE docs SET data = ?, campaign_id = ?, updated = ? WHERE id = ?', JSON.stringify(obj(body.data ?? JSON.parse(d.data as string), 'data')), campaignId, Date.now(), d.id);
        const doc = docOut(one('SELECT * FROM docs WHERE id = ?', d.id)!);
        if (campaignId) broadcast(campaignId, () => ({ type: 'doc', doc }));
        if (d.campaign_id && d.campaign_id !== campaignId) broadcast(d.campaign_id as number, () => ({ type: 'docRemoved', id: d.id }));
        return doc;
      }
      if (method === 'DELETE') {
        if (d.owner_id !== u.id) throw new HttpError(403, 'Not yours.');
        run('DELETE FROM docs WHERE id = ?', d.id);
        if (d.campaign_id) broadcast(d.campaign_id as number, () => ({ type: 'docRemoved', id: d.id }));
        return { ok: true };
      }
    }
    throw new HttpError(404, 'No such route.');
  }

  // ---------- http plumbing ----------
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Access-Control-Allow-Origin', '*'); // token auth in headers, no cookies, so open CORS is safe
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.writeHead(204).end();
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > MAX_BODY) throw new HttpError(413, 'Request too large.');
      }
      let body: Row = {};
      if (raw) {
        try {
          body = obj(JSON.parse(raw), 'body');
        } catch {
          throw new HttpError(400, 'Body must be a JSON object.');
        }
      }
      const token = req.headers.authorization?.replace(/^Bearer /, '');
      const url = new URL(req.url ?? '/', 'http://x');
      const out = await handle(req.method ?? 'GET', url.pathname, userFor(token), body);
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(out));
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: status === 500 ? 'Server error.' : (e as Error).message }));
    }
  });

  // Client connects to /ws, then sends {"token": "...", "campaignId": 1} as its first message.
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws) => {
    const timer = setTimeout(() => ws.close(4001, 'auth timeout'), 10_000);
    ws.once('message', (msg) => {
      clearTimeout(timer);
      try {
        const { token, campaignId } = JSON.parse(String(msg));
        const u = userFor(token);
        if (!u || !role(Number(campaignId), u.id)) return ws.close(4003, 'forbidden');
        const sub = { ws, userId: u.id, campaignId: Number(campaignId) };
        subs.add(sub);
        ws.on('close', () => subs.delete(sub));
        ws.send(JSON.stringify({ type: 'ready' }));
      } catch {
        ws.close(4000, 'bad hello');
      }
    });
  });

  return { server, db };
}
