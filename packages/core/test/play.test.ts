import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SRD, newCharacter, derive, rollDuality, rollEffects, applyRoll, applyRestMove, restFear, avoidDeath, riskItAll,
  activeConditions, loadout, recallCard, beastformStats, availableBeastforms, companionStats, newCompanion, battleBudget,
} from '../src/index.ts';

const seq = (...xs: number[]) => () => xs.shift()!; // values in [0,1): die = 1 + floor(x * sides)
const die = (n: number, sides: number) => (n - 0.5) / sides; // rng value that rolls exactly n

test('roll effects: Hope, Fear, crit', () => {
  const c = { ...newCharacter(), hope: 2, stressMarked: 3 };
  const crit = rollDuality(0, 0, seq(die(7, 12), die(7, 12)));
  assert.deepEqual(rollEffects(crit), { hope: 1, clearStress: 1, fear: 0 });
  assert.deepEqual(applyRoll(c, crit, 6), { ...c, hope: 3, stressMarked: 2 });
  const fear = rollDuality(0, 0, seq(die(2, 12), die(9, 12)));
  assert.deepEqual(rollEffects(fear), { hope: 0, clearStress: 0, fear: 1 });
  assert.equal(applyRoll({ ...c, hope: 6 }, rollDuality(0, 0, seq(die(9, 12), die(2, 12))), 6).hope, 6, 'Hope caps at max');
});

test('rests: short rolls 1d4+tier, long clears all, Fear for the GM', () => {
  const c = { ...newCharacter(), level: 2, hpMarked: 5, stressMarked: 4, armorMarked: 3, hope: 1 };
  const r = applyRestMove(c, 'short', 'tend', { hopeMax: 6 }, seq(die(1, 4)));
  assert.equal(r.rolled, 3); // 1 + tier 2
  assert.equal(r.character.hpMarked, 2);
  assert.equal(applyRestMove(c, 'long', 'stress', { hopeMax: 6 }).character.stressMarked, 0);
  assert.equal(applyRestMove(c, 'short', 'prepare', { withParty: true, hopeMax: 6 }).character.hope, 3);
  assert.equal(applyRestMove({ ...c, unconscious: true }, 'long', 'armor', { hopeMax: 6 }).character.unconscious, false);
  assert.equal(restFear('short', 4, seq(die(3, 4))), 3);
  assert.equal(restFear('long', 4, seq(die(3, 4))), 7);
});

test('death moves', () => {
  const c = { ...newCharacter(), level: 4, hpMarked: 6, stressMarked: 2 };
  const scarred = avoidDeath(c, seq(die(3, 12)));
  assert.equal(scarred.scar, true);
  assert.equal(scarred.character.unconscious, true);
  assert.equal(derive({ ...scarred.character, classId: 'bard' }).hopeMax, 5, 'a scar crosses out a Hope slot');
  assert.equal(avoidDeath(c, seq(die(9, 12))).scar, false);
  assert.equal(riskItAll(c, seq(die(5, 12), die(9, 12))).outcome, 'death');
  const saved = riskItAll(c, seq(die(5, 12), die(2, 12)), 3);
  assert.deepEqual([saved.character.hpMarked, saved.character.stressMarked], [3, 0], 'split 3 to HP, 2 to Stress');
  assert.equal(riskItAll(c, seq(die(6, 12), die(6, 12))).character.hpMarked, 0);
});

test('Vulnerable when Stress is full', () => {
  assert.deepEqual(activeConditions({ ...newCharacter(), stressMarked: 6, conditions: ['Hidden'] }, 6), ['Hidden', 'Vulnerable']);
});

test('loadout and vault', () => {
  const owned = ['a', 'b', 'c', 'd', 'e', 'f'];
  const c = newCharacter();
  assert.deepEqual(loadout(c, owned), { loadout: ['a', 'b', 'c', 'd', 'e'], vault: ['f'] });
  assert.throws(() => recallCard(c, owned, 'f', 2, false, 6), /loadout is full/);
  const fewer = { ...c, loadoutIds: ['a', 'b', 'c', 'd'] };
  assert.equal(recallCard(fewer, owned, 'f', 2, false, 6).stressMarked, 2);
  assert.equal(recallCard(fewer, owned, 'f', 2, true, 6).stressMarked, 0, 'free during a rest');
});

test('beastforms: every SRD form parses; bonuses apply; last HP drops you out', () => {
  for (const b of SRD.beastforms) {
    const s = beastformStats(b);
    assert.ok((s.trait && s.attack) || /Evolved/.test(b.body), b.name);
  }
  const druid = { ...newCharacter(), classId: 'druid', traits: { agility: 1, strength: 0, finesse: 0, instinct: 2, presence: 1, knowledge: -1 } };
  assert.ok(availableBeastforms(druid).every((b) => b.tier === 1));
  const scout = SRD.beastforms.find((b) => b.name === 'Agile Scout')!;
  const d = derive({ ...druid, beastformId: scout.id });
  assert.equal(d.traits.agility, 2);
  assert.equal(d.evasion, derive(druid).evasion + 2);
  assert.equal(derive({ ...druid, beastformId: scout.id, hpMarked: d.hpMax }).form, null);
});

test('companion upgrades', () => {
  const c = { ...newCharacter(), level: 5 };
  const comp = { ...newCompanion(), upgrades: ['aware', 'vicious', 'vicious', 'resilient'] as any, viciousRange: 1 };
  assert.deepEqual(companionStats(comp, c, 1), { evasion: 12, stressMax: 4, die: 'd8', range: 'Very Close', extraHope: 0, upgradesAllowed: 5 });
  assert.equal(derive({ ...c, classId: 'ranger', companion: { ...comp, upgrades: ['light'] } }).hopeMax, 7);
});

test('battle points', () => {
  const four = (type: string, tier = 1) => ({ type, tier });
  // 4 PCs: budget 14. Two Standards (4) + a Leader (3) + 5 Minions (2 groups) = 9.
  const r = battleBudget(4, 1, [four('Standard'), four('Standard'), four('Leader'), ...Array(5).fill(four('Minion'))]);
  assert.deepEqual([r.budget, r.spent, r.left], [14, 9, 5]);
  assert.deepEqual([battleBudget(4, 1, [four('Horde (5/HP)'), four('Horde')]).spent, battleBudget(4, 1, [four('Horde (5/HP)')]).applied.length], [4, 0]);
  const solos = battleBudget(4, 2, [four('Solo', 2), four('Solo', 1)], ['harder']);
  assert.deepEqual(solos.applied.sort(), ['harder', 'lowerTier', 'manySolos']);
  assert.equal(solos.budget, 14 + 2 - 2 + 1);
  assert.ok(battleBudget(3, 1, [four('Skulk')]).applied.includes('noToughies'));
});
