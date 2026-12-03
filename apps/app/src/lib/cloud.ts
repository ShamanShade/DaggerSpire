import { rollDice, rollDuality } from '@daggerspire/core';

/**
 * Website mode (EXPO_PUBLIC_API_URL=artifact): the same REST routes as apps/server, backed by the
 * claude.ai artifact's shared database, so everyone who opens the published page shares campaigns live.
 * shortcut: GM-only rules (campaign edits, Fear) and dice are enforced in this client, not by a server;
 * anyone with write access to the page could bypass them. Use apps/server when that matters.
 *
 * Layout: campaigns/<id>, docs/<id>, rolls/<id>; GM-only notes in the GM's private data/users/<uid>/secret-<id>.
 */
type Ns = { db: any; user: any };
let ns: Promise<Ns> | null = null;
const claude = () => (globalThis as any).claude;

export function cloud(): Promise<Ns> {
  return (ns ??= (async () => {
    if (!claude()?.use) throw new Error('Open DaggerSpire from its claude.ai link to use the website version.');
    const [db, user] = await Promise.all([claude().use('db'), claude().use('user')]);
    if (!db || !user) throw new Error('Sign in to claude.ai to use DaggerSpire here.');
    return { db, user };
  })());
}

// Numeric ids keep the app's routes (/campaign/123) and server-mode types unchanged.
const newId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
const code = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const fail = (msg: string): never => {
  throw new Error(msg);
};
const rows = (snap: any) => snap.docs.map((d: any) => d.data());

export async function cloudApi(method: string, path: string, body: any = {}): Promise<any> {
  const { db, user } = await cloud();
  const me: string = (await user.id()) ?? fail('Sign in to claude.ai to use DaggerSpire here.');
  const nameOf = async (ids: string[]) => {
    const ps = await user.profiles(ids);
    return (id: string) => ps?.[id]?.name || 'Adventurer';
  };
  const getCampaign = async (id: number) => {
    const c = (await db.doc(`campaigns/${id}`).get()).data() ?? fail('Campaign not found.');
    if (!c.members.includes(me)) fail('Campaign not found.');
    return c;
  };
  const withRole = async (c: any) => ({
    ...c,
    role: c.gmId === me ? 'gm' : 'player',
    ...(c.gmId === me ? { secret: (await db.doc(`data/users/${me}/secret-${c.id}`).get()).data() ?? {} } : {}),
  });
  let m: RegExpMatchArray | null;

  if (path === '/api/me' || path === '/api/login' || path === '/api/register') {
    const user0 = { id: me, email: '', name: (await nameOf([me]))(me) };
    return path === '/api/me' ? { user: user0 } : { token: 'artifact', user: user0 };
  }

  if (path === '/api/campaigns' && method === 'GET') {
    const snap = await db.collection('campaigns').where('members', 'array-contains', me).get();
    return Promise.all(rows(snap).map(withRole));
  }
  if (path === '/api/campaigns' && method === 'POST') {
    const name = String(body.name ?? '').trim().slice(0, 100) || fail('name is required.');
    const c = { id: newId(), name, gmId: me, joinCode: code(), members: [me], state: { fear: 0, notes: '' } };
    await db.doc(`campaigns/${c.id}`).set(c);
    return withRole(c);
  }
  if (path === '/api/campaigns/join') {
    const snap = await db.collection('campaigns').where('joinCode', '==', String(body.code ?? '').trim().toUpperCase()).limit(1).get();
    const c = rows(snap)[0] ?? fail('No campaign with that code.');
    if (!c.members.includes(me)) await db.doc(`campaigns/${c.id}`).update({ members: [...c.members, me] });
    return withRole({ ...c, members: [...new Set([...c.members, me])] });
  }

  if ((m = path.match(/^\/api\/campaigns\/(\d+)(\/rolls)?$/))) {
    const c = await getCampaign(Number(m[1]));
    const isGm = c.gmId === me;
    if (m[2] && method === 'DELETE') {
      if (!isGm) fail('Only the GM can clear the rolls.');
      const all = await db.collection('rolls').where('campaignId', '==', c.id).get();
      for (const d of all.docs) await db.doc(`rolls/${d.id}`).delete();
      return { ok: true };
    }
    if (m[2]) {
      const roll = body.expression ? rollDice(String(body.expression)) : rollDuality(Number(body.modifier) || 0, body.advantage ?? 0);
      if (!roll) fail('Dice must look like 2d6+3.');
      const r = { id: newId(), campaignId: c.id, userId: me, who: String(body.who || (await nameOf([me]))(me)).slice(0, 80), label: String(body.label ?? '').slice(0, 100), roll, created: Date.now() };
      await db.doc(`rolls/${r.id}`).set(r);
      if (body.action === true && roll!.kind === 'duality' && roll!.outcome === 'fear') {
        const fresh = (await db.doc(`campaigns/${c.id}`).get()).data() ?? c;
        await db.doc(`campaigns/${c.id}`).set({ ...fresh, state: { ...fresh.state, fear: Math.min(12, (Number(fresh.state?.fear) || 0) + 1) } });
      }
      // Keep the newest 50 per campaign so the store doesn't grow without bound.
      const old = await db.collection('rolls').where('campaignId', '==', c.id).orderBy('created', 'desc').get();
      for (const d of old.docs.slice(50)) await db.doc(`rolls/${d.id}`).delete();
      return r;
    }
    if (method === 'GET') {
      const [docs, rolls, names] = await Promise.all([
        db.collection('docs').where('campaignId', '==', c.id).get(),
        db.collection('rolls').where('campaignId', '==', c.id).orderBy('created', 'desc').limit(50).get(),
        nameOf(c.members),
      ]);
      return {
        campaign: await withRole(c),
        members: c.members.map((id: string) => ({ id, name: names(id), role: id === c.gmId ? 'gm' : 'player' })),
        docs: rows(docs).sort((a: any, b: any) => a.id - b.id),
        rolls: rows(rolls),
      };
    }
    if (!isGm) fail('Only the GM can change the campaign.');
    if (method === 'PATCH') {
      const patch: any = {};
      if (body.name !== undefined) patch.name = String(body.name).slice(0, 100);
      if (body.state !== undefined) patch.state = body.state;
      if (Object.keys(patch).length) await db.doc(`campaigns/${c.id}`).set({ ...c, ...patch }); // set, not update: state must replace, not merge
      if (body.secret !== undefined) await db.doc(`data/users/${me}/secret-${c.id}`).set(body.secret);
      return withRole({ ...c, ...patch });
    }
    if (method === 'DELETE') {
      await db.doc(`campaigns/${c.id}`).delete();
      return { ok: true };
    }
  }

  if (path === '/api/ai') {
    // Uses Claude on the viewer's own claude.ai account; the first use asks them to allow it.
    const sample = await claude().use('sample');
    if (!sample) fail('The AI helper is not available here.');
    try {
      const { text } = await sample(String(body.prompt ?? '').slice(0, 20000), { cache: false });
      return { text };
    } catch (e: any) {
      fail(e?.code === 'not_granted' ? 'Claude access was not allowed for this page.' : e?.code === 'rate_limited' ? 'Too many AI requests right now. Try again later.' : `AI request failed (${e?.code ?? 'error'}).`);
    }
  }
  if (path === '/api/docs' && method === 'GET') {
    return rows(await db.collection('docs').where('ownerId', '==', me).get()).sort((a: any, b: any) => b.updated - a.updated);
  }
  if (path === '/api/docs' && method === 'POST') {
    if (body.campaignId != null) await getCampaign(Number(body.campaignId));
    const d = { id: newId(), kind: body.kind, ownerId: me, campaignId: body.campaignId ?? null, data: body.data, updated: Date.now() };
    await db.doc(`docs/${d.id}`).set(d);
    return d;
  }
  if ((m = path.match(/^\/api\/docs\/(\d+)$/))) {
    const d = (await db.doc(`docs/${m[1]}`).get()).data() ?? fail('Not found.');
    const c = d.campaignId != null ? await getCampaign(d.campaignId).catch(() => null) : null;
    if (d.ownerId !== me && !c) fail('Not found.');
    if (method === 'GET') return d;
    if (method === 'PUT') {
      if (d.ownerId !== me && c?.gmId !== me) fail('Not your sheet.');
      const next = { ...d, updated: Date.now() };
      if (body.data) next.data = body.data;
      if ('campaignId' in body && d.ownerId === me) {
        if (body.campaignId != null) await getCampaign(Number(body.campaignId));
        next.campaignId = body.campaignId;
      }
      await db.doc(`docs/${d.id}`).set(next);
      return next;
    }
    if (method === 'DELETE') {
      if (d.ownerId !== me) fail('Not yours.');
      await db.doc(`docs/${d.id}`).delete();
      return { ok: true };
    }
  }
  return fail('No such route.');
}

/** Calls onChange whenever anything in the campaign changes. Returns unsubscribe. */
export function watchCampaign(id: number, onChange: () => void, onLive: (live: boolean) => void) {
  let stops: (() => void)[] = [];
  let stopped = false;
  cloud().then(({ db }) => {
    if (stopped) return;
    const fire = () => (onLive(true), onChange());
    const lost = () => onLive(false);
    stops = [
      db.doc(`campaigns/${id}`).onSnapshot(fire, lost),
      db.collection('docs').where('campaignId', '==', id).onSnapshot(fire, lost),
      db.collection('rolls').where('campaignId', '==', id).orderBy('created', 'desc').limit(50).onSnapshot(fire, lost),
    ];
  }, () => onLive(false));
  return () => {
    stopped = true;
    stops.forEach((s) => s());
  };
}
