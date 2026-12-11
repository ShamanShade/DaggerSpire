// The desktop app's offline data layer, run against the same browser-store fallback the dev build uses
// (the Rust store has its own tests in src-tauri). Covers campaigns, records, rolls → Hope/Fear, export/import,
// campaign backups and restore.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };

const { LocalBackend } = await import('../src/lib/backend.ts');
const { normalizeServerUrl, wsUrl } = await import('../src/lib/net.ts');
const { parseJsonReply } = await import('../src/lib/ai.ts');
const { newCharacter, BLANKS, parseBundle } = await import('@daggerspire/core');

const me = { id: 'local-me', name: 'Ash' };
const b = new LocalBackend(me);

test('server addresses are normalised', () => {
  assert.equal(normalizeServerUrl('localhost:8787'), 'http://localhost:8787');
  assert.equal(normalizeServerUrl('192.168.1.20:8787/'), 'http://192.168.1.20:8787');
  assert.equal(normalizeServerUrl('table.example.com'), 'https://table.example.com');
  assert.equal(normalizeServerUrl('https://table.example.com/api'), 'https://table.example.com');
  assert.equal(wsUrl('https://table.example.com'), 'wss://table.example.com/ws');
});

test('AI replies with JSON wrapped in prose still parse', () => {
  assert.deepEqual(parseJsonReply('Sure! {"name":"Mara","occupation":"innkeeper"} Hope that helps'), { name: 'Mara', occupation: 'innkeeper' });
  assert.throws(() => parseJsonReply('no json here'));
});

test('local campaign: records, versions, trash, rolls and Fear', async () => {
  const c = await b.createCampaign({ name: 'Offline Test' });
  assert.equal(c.role, 'gm');
  const events: string[] = [];
  const off = b.subscribe(c.id, (e) => events.push(e.type));
  const npc = await b.saveRecord({ id: 'npc-1', campaignId: c.id, kind: 'npc', ownerId: me.id, visibility: 'gm', sharedWith: [], data: { ...BLANKS.npc(), name: 'Duke' }, gm: { secrets: 'lich' }, rev: 0, createdAt: 0, updatedAt: 0 });
  const npc2 = await b.saveRecord({ ...npc, data: { ...npc.data, name: 'Duke Vesh' } });
  assert.equal(npc2.rev, 2);
  assert.equal((await b.versions('npc-1')).length, 1);
  assert.equal((await b.restoreVersion('npc-1', 1)).data.name, 'Duke');
  await b.deleteRecord(npc2);
  assert.equal((await b.listRecords(c.id, 'npc')).length, 0);
  assert.equal((await b.trash(c.id)).length, 1);
  await b.undelete('npc-1');
  assert.equal((await b.listRecords(c.id, 'npc')).length, 1);

  const ch = await b.saveRecord({ id: 'ch-1', campaignId: c.id, kind: 'character', ownerId: me.id, visibility: 'party', sharedWith: [], data: { ...newCharacter(), name: 'Brannock', classId: 'guardian', subclassId: 'stalwart', hope: 2 }, rev: 0, createdAt: 0, updatedAt: 0 });
  let fear = 0, hope = 2;
  for (let i = 0; i < 40; i++) {
    const r = await b.roll(c.id, { type: 'action', modifier: 1, characterId: ch.id, label: 'Strength' });
    assert.equal(r.who, 'Brannock');
    if (r.roll.outcome === 'fear') fear++;
    else hope++;
  }
  const after = (await b.getCampaign(c.id)).campaign;
  const sheet = (await b.listRecords(c.id, 'character'))[0];
  assert.equal(after.state.fear, Math.min(12, fear), 'each roll with Fear gives the GM a Fear (max 12)');
  assert.equal(sheet.data.hope, Math.min(6, hope), 'rolls with Hope add Hope up to the maximum');
  assert.equal((await b.listRolls(c.id)).length, 40);
  assert.ok(events.includes('record') && events.includes('roll') && events.includes('campaign'));
  off();
});

test('export, player-safe export, import and duplicate', async () => {
  const [c] = await b.listCampaigns();
  const full = await b.exportCampaign(c.id, false);
  assert.ok(JSON.stringify(full).includes('lich'));
  const safe = await b.exportCampaign(c.id, true);
  assert.ok(!JSON.stringify(safe).includes('Duke'), 'GM-only NPC left out of the player-safe export');
  const imported = await b.importCampaign(parseBundle(JSON.stringify(full)));
  assert.notEqual(imported.id, c.id);
  const recs = await b.listRecords(imported.id);
  assert.equal(recs.length, 2);
  assert.ok(recs.every((r) => r.campaignId === imported.id && r.id !== 'npc-1' && r.id !== 'ch-1'));
  const dup = await b.duplicateCampaign(c.id);
  assert.match(dup.name, /copy/);
});

test('campaign backup and restore', async () => {
  const c = await b.createCampaign({ name: 'Backup Test' });
  await b.saveRecord({ id: 'q-1', campaignId: c.id, kind: 'quest', ownerId: me.id, visibility: 'gm', sharedWith: [], data: { ...BLANKS.quest(), name: 'Find the relic' }, rev: 0, createdAt: 0, updatedAt: 0 });
  await b.createCampaignBackup(c.id);
  const [backup] = await b.campaignBackups(c.id);
  assert.ok(backup);
  await b.saveRecord({ id: 'q-2', campaignId: c.id, kind: 'quest', ownerId: me.id, visibility: 'gm', sharedWith: [], data: { ...BLANKS.quest(), name: 'Later' }, rev: 0, createdAt: 0, updatedAt: 0 });
  await b.restoreCampaignBackup(c.id, backup.id);
  const names = (await b.listRecords(c.id, 'quest')).map((r) => r.data.name);
  assert.deepEqual(names, ['Find the relic']);
  assert.ok((await b.campaignBackups(c.id)).some((x) => x.reason === 'before-restore'), 'a safety backup is kept');
  await assert.rejects(() => b.deleteCampaign(c.id, 'wrong name'));
  await b.deleteCampaign(c.id, 'Backup Test');
  assert.ok(!(await b.listCampaigns()).some((x) => x.id === c.id));
});
