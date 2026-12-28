import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFormula, rollFormula, rollAction, rollDamage, describeAction, fixedDice, makeBundle, parseBundle, rekeyBundle, BLANKS, type CampaignRecord } from '../src/index.ts';

const seq = (...vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

test('formula parsing', () => {
  assert.ok(parseFormula('2d6+1d4+3'));
  assert.ok(parseFormula('d20 - 1'));
  assert.ok(parseFormula('4d6kh3'));
  assert.equal(parseFormula('2d6++3'), null);
  assert.equal(parseFormula('2d6 3'), null);
  assert.equal(parseFormula('hello'), null);
  assert.equal(parseFormula('1000d6'), null);
  assert.equal(parseFormula(''), null);
});

test('formula totals', () => {
  const r = rollFormula('2d6+1d4+3', fixedDice([4, 5, 2], 6))!;
  // fixedDice is per-sides; use a constant rng instead for mixed dice:
  const max = rollFormula('2d6+1d4+3', () => 0.999)!;
  assert.equal(max.total, 12 + 4 + 3);
  const min = rollFormula('2d6-1d4-3', () => 0)!;
  assert.equal(min.total, 2 - 1 - 3);
  assert.ok(r.total >= 6);
  const kh = rollFormula('4d6kh3', seq(0, 0.99, 0.5, 0.2))!;
  assert.deepEqual(kh.terms[0].kept.length, 3);
  assert.equal(kh.total, 6 + 4 + 2);
});

test('action rolls: hope, fear, crit, difficulty and reactions', () => {
  const hope = rollAction({ modifier: 2, difficulty: 12 }, fixedDice([9, 3], 12));
  assert.equal(hope.outcome, 'hope');
  assert.equal(hope.total, 14);
  assert.equal(hope.success, true);
  assert.deepEqual(hope.effects, { hope: 1, clearStress: 0, fear: 0 });
  assert.equal(describeAction(hope), '14 with Hope — success vs 12');

  const fear = rollAction({ modifier: 0, difficulty: 20 }, fixedDice([3, 9], 12));
  assert.equal(fear.outcome, 'fear');
  assert.equal(fear.success, false);
  assert.equal(fear.effects.fear, 1);

  const crit = rollAction({ modifier: -5, difficulty: 30 }, fixedDice([2, 2], 12));
  assert.equal(crit.outcome, 'crit');
  assert.equal(crit.success, true, 'critical success always succeeds');
  assert.deepEqual(crit.effects, { hope: 1, clearStress: 1, fear: 0 });

  const reaction = rollAction({ reaction: true }, fixedDice([3, 9], 12));
  assert.deepEqual(reaction.effects, { hope: 0, clearStress: 0, fear: 0 });
});

test('advantage adds a d6, disadvantage subtracts one', () => {
  const adv = rollAction({ advantage: 1 }, seq(0.5, 0.1, 0.99));
  assert.equal(adv.advantage, 6);
  const dis = rollAction({ advantage: -1 }, seq(0.5, 0.1, 0.99));
  assert.equal(dis.advantage, -6);
});

test('critical damage adds the maximum of the dice', () => {
  const r = rollDamage('2d8+3', true, () => 0)!;
  assert.equal(r.total, 2 + 3 + 16);
  assert.equal(rollDamage('2d8+3', false, () => 0)!.total, 5);
});

test('export bundles round-trip, re-key, and can be player-safe', () => {
  const rec = (id: string, visibility: CampaignRecord['visibility'], data: object): CampaignRecord =>
    ({ id, campaignId: 'c', kind: 'npc', ownerId: 'g', visibility, sharedWith: [], data: { ...BLANKS.npc(), ...data }, gm: { secret: 's' }, rev: 3, createdAt: 1, updatedAt: 1 }) as CampaignRecord;
  const a = rec('a', 'party', { name: 'Ally', factionId: 'b' });
  const b = rec('b', 'gm', { name: 'Villain' });
  const full = makeBundle('campaign', [a, b], { campaign: { id: 'c', name: 'C', description: '', setting: '', houseRules: '', settings: {}, state: {}, gmState: { plan: 'x' } } });
  const parsed = parseBundle(JSON.stringify(full));
  assert.equal(parsed.records.length, 2);
  const safe = makeBundle('campaign', [a, b], { campaign: full.campaign, playerViewer: { userId: 'p', role: 'player' } });
  assert.equal(safe.records.length, 1);
  assert.equal(safe.records[0].gm, undefined);
  assert.equal(safe.campaign?.gmState, undefined);
  let n = 0;
  const re = rekeyBundle(parsed, () => `new${n++}`, 'me', 'camp2');
  assert.notEqual(re.records[0].id, 'a');
  assert.equal((re.records[0].data as { factionId: string }).factionId, re.records[1].id, 'references follow the new ids');
  assert.equal(re.records[0].campaignId, 'camp2');
  // Homebrew ids (hb-<record id>), ds:// links and campaign state follow the new ids too.
  const boss = { ...rec('h', 'gm', {}), kind: 'homebrew', data: { ...BLANKS.homebrew(), collection: 'adversaries', entry: { name: 'Boss' } } } as CampaignRecord;
  const guard = rec('g', 'gm', { adversaryId: 'hb-h', description: '<a href="ds://npc/a">Ally</a> <a href="ds://npc/gone">x</a>' });
  const linked = rekeyBundle({ ...full, campaign: { ...full.campaign!, state: { activeSceneId: 'b' } }, records: [guard, boss, a, b] }, () => `new${n++}`, 'me', 'camp2');
  const [g2, h2, a2, b2] = linked.records;
  assert.equal((g2.data as { adversaryId: string }).adversaryId, `hb-${h2.id}`);
  assert.equal((g2.data as { description: string }).description, `<a href="ds://npc/${a2.id}">Ally</a> <a href="ds://npc/gone">x</a>`);
  assert.deepEqual([linked.campaign!.id, linked.campaign!.state.activeSceneId], ['camp2', b2.id]);
  assert.throws(() => parseBundle('{"format":"other"}'));
  assert.throws(() => parseBundle('not json'));
  assert.throws(() => parseBundle(JSON.stringify({ ...full, version: 99 })));
});
