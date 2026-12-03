import { rollDice, rollDuality } from '@daggerspire/core';

/**
 * Solo mode: the same REST routes as apps/server, stored in this browser's localStorage.
 * Used when EXPO_PUBLIC_API_URL=local (e.g. the hosted web build that can't reach a server).
 * shortcut: one browser = one user, no live multiplayer; use the real server for a shared table.
 */
const KEY = 'daggerspire.local';
type Db = { user: { id: number; email: string; name: string }; nextId: number; campaigns: any[]; docs: any[]; rolls: any[] };
let mem: Db | null = null;

function load(): Db {
  if (mem) return mem;
  try {
    mem = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {}
  return (mem ??= { user: { id: 1, email: 'you@this.browser', name: 'Adventurer' }, nextId: 1, campaigns: [], docs: [], rolls: [] });
}
function save(db: Db) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {} // storage blocked or full: keep working in memory for this visit
}
const fail = (msg: string): never => {
  throw new Error(msg);
};

export async function localApi(method: string, path: string, body: any = {}): Promise<any> {
  const db = load();
  const now = Date.now();
  const id = () => ++db.nextId;
  const out = (() => {
    let m: RegExpMatchArray | null;
    if (path === '/api/me') return { user: db.user };
    if (path === '/api/register' || path === '/api/login') {
      if (body.name) db.user.name = String(body.name).slice(0, 80);
      return { token: 'local', user: db.user };
    }
    if (path === '/api/campaigns' && method === 'GET') return db.campaigns.map((c) => ({ ...c, role: 'gm' }));
    if (path === '/api/campaigns' && method === 'POST') {
      const c = { id: id(), name: String(body.name ?? '').trim() || fail('name is required.'), gmId: db.user.id, joinCode: 'SOLO', state: { fear: 0, notes: '' }, secret: {} };
      db.campaigns.push(c);
      return c;
    }
    if (path === '/api/campaigns/join') fail('Joining a friend’s campaign needs the online server. Solo mode keeps everything in this browser.');
    if ((m = path.match(/^\/api\/campaigns\/(\d+)(\/rolls)?$/))) {
      const c = db.campaigns.find((x) => x.id === Number(m![1])) ?? fail('Campaign not found.');
      if (m[2] && method === 'DELETE') {
        db.rolls = db.rolls.filter((r) => r.campaignId !== c.id);
        return { ok: true };
      }
      if (m[2]) {
        const roll = body.expression ? rollDice(String(body.expression)) : rollDuality(Number(body.modifier) || 0, body.advantage ?? 0);
        if (!roll) fail('Dice must look like 2d6+3.');
        const r = { id: id(), campaignId: c.id, userId: db.user.id, who: body.who || db.user.name, label: body.label ?? '', roll, created: now };
        db.rolls.unshift(r);
        if (body.action === true && roll!.kind === 'duality' && roll!.outcome === 'fear') c.state = { ...c.state, fear: Math.min(12, (Number(c.state.fear) || 0) + 1) };
        db.rolls = db.rolls.slice(0, 200);
        return r;
      }
      if (method === 'GET')
        return {
          campaign: { ...c, role: 'gm' },
          members: [{ id: db.user.id, name: db.user.name, role: 'gm' }],
          docs: db.docs.filter((d) => d.campaignId === c.id),
          rolls: db.rolls.filter((r) => r.campaignId === c.id).slice(0, 50),
        };
      if (method === 'PATCH') {
        for (const k of ['name', 'state', 'secret']) if (body[k] !== undefined) c[k] = body[k];
        return c;
      }
      if (method === 'DELETE') {
        db.campaigns = db.campaigns.filter((x) => x !== c);
        return { ok: true };
      }
    }
    if (path === '/api/ai') fail('The AI helper needs the online server or the claude.ai link; solo mode works offline.');
    if (path === '/api/docs' && method === 'GET') return [...db.docs].sort((a, b) => b.updated - a.updated);
    if (path === '/api/docs' && method === 'POST') {
      const d = { id: id(), kind: body.kind, ownerId: db.user.id, campaignId: body.campaignId ?? null, data: body.data, updated: now };
      db.docs.push(d);
      return d;
    }
    if ((m = path.match(/^\/api\/docs\/(\d+)$/))) {
      const d = db.docs.find((x) => x.id === Number(m![1])) ?? fail('Not found.');
      if (method === 'GET') return d;
      if (method === 'PUT') {
        if (body.data) d.data = body.data;
        if ('campaignId' in body) d.campaignId = body.campaignId;
        d.updated = now;
        return d;
      }
      if (method === 'DELETE') {
        db.docs = db.docs.filter((x) => x !== d);
        return { ok: true };
      }
    }
    return fail('No such route.');
  })();
  save(db);
  return JSON.parse(JSON.stringify(out)); // callers must not mutate the stored copy
}
