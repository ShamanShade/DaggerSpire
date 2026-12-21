import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLANKS, canRead, canWrite, canMoveToken, redact, canSeeRoll, mergeTokenMove, fogCell, type CampaignRecord, type Viewer, type SceneData } from '../src/index.ts';

const gm: Viewer = { userId: 'g', role: 'gm' };
const co: Viewer = { userId: 'c', role: 'cogm', perms: ['encounters'] };
const p1: Viewer = { userId: 'p1', role: 'player' };
const p2: Viewer = { userId: 'p2', role: 'player' };
const obs: Viewer = { userId: 'o', role: 'observer' };
const stranger: Viewer = { userId: 'x', role: null };

const rec = <K extends CampaignRecord['kind']>(kind: K, over: Partial<CampaignRecord<K>> = {}): CampaignRecord<K> =>
  ({ id: 'r', campaignId: 'c1', kind, ownerId: 'g', visibility: 'gm', sharedWith: [], data: BLANKS[kind](), rev: 1, createdAt: 0, updatedAt: 0, ...over }) as CampaignRecord<K>;

test('GM-only records are invisible to players, observers and strangers', () => {
  const npc = rec('npc', { gm: { secret: 'is the villain' } });
  assert.equal(redact(npc, p1), null);
  assert.equal(redact(npc, obs), null);
  assert.equal(redact(npc, stranger), null);
  assert.deepEqual(redact(npc, gm)?.gm, { secret: 'is the villain' });
  assert.deepEqual(redact(npc, co)?.gm, { secret: 'is the villain' });
});

test('party records strip the gm blob for players', () => {
  const npc = rec('npc', { visibility: 'party', gm: { secret: 'x' } });
  const seen = redact(npc, p1)!;
  assert.ok(seen);
  assert.equal(seen.gm, undefined);
  assert.equal('gm' in seen, false);
  assert.ok(npc.gm, 'input is not mutated');
});

test('private notes stay private even from the GM', () => {
  const note = rec('note', { ownerId: 'p1', visibility: 'private' });
  assert.ok(canRead(note, p1));
  assert.equal(canRead(note, gm), false);
  assert.equal(canRead(note, p2), false);
  assert.equal(canWrite('note', 'p1', gm, note), false);
});

test('shared-with notes reach only the named players and GMs', () => {
  const note = rec('note', { ownerId: 'p1', visibility: 'users', sharedWith: ['p2'] });
  assert.ok(canRead(note, p2));
  assert.ok(canRead(note, gm));
  assert.equal(canRead(note, { userId: 'p3', role: 'player' }), false);
});

test('write permissions follow role, ownership and Co-GM perms', () => {
  assert.ok(canWrite('npc', 'g', gm));
  assert.equal(canWrite('npc', 'p1', p1), false);
  assert.ok(canWrite('character', 'p1', p1));
  assert.equal(canWrite('character', 'p2', p1), false);
  assert.ok(canWrite('encounter', 'g', co));
  assert.equal(canWrite('npc', 'g', co), false);
  assert.equal(canWrite('character', 'o', obs), false);
});

test('quests hide hidden objectives and unrevealed rewards', () => {
  const q = rec('quest', { visibility: 'party' });
  q.data.objectives = [{ id: '1', text: 'Find the map', done: false }, { id: '2', text: 'Betray the duke', done: false, hidden: true }];
  q.data.rewards = [{ id: 'a', text: '50 gold', revealed: true }, { id: 'b', text: 'Cursed blade', revealed: false }];
  const seen = redact(q, p1)!;
  assert.deepEqual(seen.data.objectives.map((o) => o.id), ['1']);
  assert.deepEqual(seen.data.rewards.map((r) => r.id), ['a']);
  assert.equal(redact(q, gm)!.data.objectives.length, 2);
});

test('scenes drop hidden tokens, fogged tokens, hidden pins and GM drawings for players', () => {
  const s = rec('scene', { visibility: 'party' });
  const d: SceneData = s.data;
  d.grid.size = 100;
  d.fog = { enabled: true, revealed: ['0,0'] };
  d.tokens = [
    { id: 'seen', name: 'A', color: '#f00', x: 50, y: 50, size: 1, hidden: false, locked: false, controlledBy: ['p1'] },
    { id: 'hidden', name: 'B', color: '#f00', x: 50, y: 50, size: 1, hidden: true, locked: false, controlledBy: [] },
    { id: 'fogged', name: 'C', color: '#f00', x: 250, y: 50, size: 1, hidden: false, locked: false, controlledBy: [] },
  ];
  d.pins = [{ id: 'pin', x: 10, y: 10, label: 'Trap', note: '', hidden: true }];
  d.drawings = [{ id: 'g', layer: 'gm', tool: 'pen', points: [], color: '#000', width: 2 }, { id: 'p', layer: 'player', tool: 'pen', points: [], color: '#000', width: 2 }];
  const seen = redact(s, p1)!.data;
  assert.deepEqual(seen.tokens.map((t) => t.id), ['seen']);
  assert.equal(seen.pins.length, 0);
  assert.deepEqual(seen.drawings.map((x) => x.id), ['p']);
  assert.equal(redact(s, gm)!.data.tokens.length, 3);
  assert.equal(fogCell(d, 250, 50), '2,0');
});

test('encounters hide adversary identity and GM notes from players', () => {
  const e = rec('encounter', { visibility: 'party' });
  e.data.notes = 'they flee at half HP';
  e.data.adversaries = [{ key: 'k', adversaryId: 'jagged-knife-bandit', label: 'Bandit', hpMarked: 2, stressMarked: 0, notes: 'secret' }];
  const seen = redact(e, p1)!.data;
  assert.equal(seen.notes, '');
  assert.equal(seen.adversaries[0].adversaryId, '');
  assert.equal(seen.adversaries[0].notes, '');
  assert.equal(seen.adversaries[0].hpMarked, 2);
});

test('token moves respect scene rules and locks', () => {
  const d = BLANKS.scene();
  d.tokens = [{ id: 't', name: 'A', color: '#f00', x: 0, y: 0, size: 1, hidden: false, locked: false, controlledBy: ['p1'] }];
  assert.ok(canMoveToken(d, d.tokens[0], p1));
  assert.equal(canMoveToken(d, d.tokens[0], p2), false);
  assert.equal(mergeTokenMove(d, 't', 70.4, 140, p1).tokens[0].x, 70);
  assert.throws(() => mergeTokenMove({ ...d, tokens: [{ ...d.tokens[0], locked: true }] }, 't', 1, 1, p1));
  assert.throws(() => mergeTokenMove({ ...d, playersCanMove: 'none' }, 't', 1, 1, p1));
  assert.ok(canMoveToken({ ...d, playersCanMove: 'all' }, d.tokens[0], p2));
});

test('roll visibility', () => {
  assert.ok(canSeeRoll({ userId: 'p1', visibility: 'public' }, p2));
  assert.ok(canSeeRoll({ userId: 'p1', visibility: 'private' }, p1));
  assert.ok(canSeeRoll({ userId: 'p1', visibility: 'private' }, gm));
  assert.equal(canSeeRoll({ userId: 'p1', visibility: 'private' }, p2), false);
  assert.equal(canSeeRoll({ userId: 'g', visibility: 'gm' }, p1), false);
  assert.ok(canSeeRoll({ userId: 'g', visibility: 'gm' }, co));
});

test('story chapters stay GM-only until revealed, and plot secrets never reach players', () => {
  const ch = rec('story', { gm: { twist: 'the patron is the lich' } });
  assert.equal(redact(ch, p1), null);
  assert.equal(canWrite('story', 'p1', p1), false);
  const told = redact({ ...ch, visibility: 'party' }, p1)!;
  assert.equal(told.data.act, 'Act 1');
  assert.equal(told.gm, undefined);
});
