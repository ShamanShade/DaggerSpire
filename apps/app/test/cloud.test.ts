import { test } from 'node:test';
import assert from 'node:assert/strict';

// Minimal in-memory stand-in for the artifact `db` + `user` capabilities, enough for cloudApi.
const store = new Map<string, any>();
let me = 'gm-1';
const matches = (d: any, filters: any[]) =>
  filters.every(([f, op, v]) => (op === '==' ? d[f] === v : op === 'array-contains' ? d[f]?.includes(v) : true));
const snap = (path: string) => ({ id: path.split('/').pop(), exists: store.has(path), data: () => (store.has(path) ? structuredClone(store.get(path)) : undefined) });
const query = (coll: string, filters: any[] = [], order?: [string, string], n?: number): any => ({
  where: (f: string, op: string, v: unknown) => query(coll, [...filters, [f, op, v]], order, n),
  orderBy: (f: string, dir = 'asc') => query(coll, filters, [f, dir], n),
  limit: (k: number) => query(coll, filters, order, k),
  doc: (id: string) => db.doc(`${coll}/${id}`),
  get: async () => {
    let docs = [...store.keys()].filter((k) => k.startsWith(coll + '/') && k.split('/').length === coll.split('/').length + 1).map(snap).filter((s) => matches(s.data(), filters));
    if (order) docs.sort((a, b) => (a.data()[order[0]] - b.data()[order[0]]) * (order[1] === 'desc' ? -1 : 1));
    if (n) docs = docs.slice(0, n);
    return { docs, size: docs.length, empty: !docs.length };
  },
  onSnapshot: () => () => {},
});
const db = {
  doc: (path: string) => ({
    get: async () => snap(path),
    set: async (d: any) => void store.set(path, structuredClone(d)),
    update: async (d: any) => {
      if (!store.has(path)) throw { code: 'invalid_argument' };
      store.set(path, { ...store.get(path), ...structuredClone(d) });
    },
    delete: async () => void store.delete(path),
  }),
  collection: (path: string) => query(path),
};
const user = { id: async () => me, profiles: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { name: id.toUpperCase() }])) };
(globalThis as any).claude = { use: async (n: string) => ({ db, user })[n] };

const { cloudApi: api } = await import('../src/lib/cloud.ts');

test('website mode: campaigns, joining, sheets, GM rules, rolls', async () => {
  assert.equal((await api('GET', '/api/me')).user.name, 'GM-1');
  const camp = await api('POST', '/api/campaigns', { name: 'Witherwild' });
  assert.equal(camp.role, 'gm');

  me = 'player-1';
  await assert.rejects(api('GET', `/api/campaigns/${camp.id}`), /not found/i, 'outsiders cannot open it');
  assert.equal((await api('POST', '/api/campaigns/join', { code: camp.joinCode.toLowerCase() })).role, 'player');
  const sheet = await api('POST', '/api/docs', { kind: 'character', campaignId: camp.id, data: { name: 'Lyra', hpMarked: 0 } });
  await assert.rejects(api('PATCH', `/api/campaigns/${camp.id}`, { state: { fear: 9 } }), /Only the GM/);
  const roll = await api('POST', `/api/campaigns/${camp.id}/rolls`, { label: 'Presence', modifier: 2 });
  assert.equal(roll.roll.kind, 'duality');

  me = 'gm-1';
  await api('PUT', `/api/docs/${sheet.id}`, { data: { name: 'Lyra', hpMarked: 2 } });
  await assert.rejects(api('DELETE', `/api/docs/${sheet.id}`), /Not yours/);
  await api('PATCH', `/api/campaigns/${camp.id}`, { state: { fear: 3, notes: 'hi' }, secret: { notes: 'twist' } });

  const gmView = await api('GET', `/api/campaigns/${camp.id}`);
  assert.equal(gmView.campaign.secret.notes, 'twist');
  assert.equal(gmView.campaign.state.fear, 3);
  assert.deepEqual(gmView.members.map((m: any) => m.role), ['gm', 'player']);

  me = 'player-1';
  const pView = await api('GET', `/api/campaigns/${camp.id}`);
  assert.equal(pView.campaign.secret, undefined, 'players never get GM notes');
  assert.equal(pView.docs[0].data.hpMarked, 2);
  assert.equal(pView.rolls.length, 1);
  assert.equal((await api('GET', '/api/campaigns')).length, 1);

  for (let i = 0; i < 55; i++) await api('POST', `/api/campaigns/${camp.id}/rolls`, { expression: 'd6' });
  assert.equal([...store.keys()].filter((k) => k.startsWith('rolls/')).length, 50, 'old rolls are pruned');
});
