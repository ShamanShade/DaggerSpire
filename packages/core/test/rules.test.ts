import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SRD, derive, equipmentMods, isComplete, newCharacter, rollDice, rollDuality, validateCreation, withHomebrew } from '../src/index.ts';

const bard = () => ({
  ...newCharacter(),
  name: 'Lyra',
  classId: 'bard',
  subclassId: 'troubadour',
  ancestryId: 'elf',
  communityId: 'highborne',
  traits: { agility: 0, strength: -1, finesse: 1, instinct: 0, presence: 2, knowledge: 1 },
  primaryWeaponId: 'rapier',
  secondaryWeaponId: 'small-dagger',
  armorId: 'gambeson-armor',
  experiences: [
    { name: 'Silver Tongue', bonus: 2 },
    { name: 'Storyteller', bonus: 2 },
  ],
  domainCardIds: SRD.abilities.filter((a) => a.level === 1 && a.domain === 'grace').slice(0, 2).map((a) => a.id),
});

test('a valid level 1 bard passes creation and derives stats', () => {
  const c = bard();
  assert.ok(isComplete(validateCreation(c)), JSON.stringify(validateCreation(c)));
  const d = derive(c);
  assert.equal(d.hpMax, 5);
  assert.equal(d.evasion, 11); // 10 + Gambeson "Flexible: +1 to Evasion"
  assert.deepEqual(d.thresholds, { major: 6, severe: 12 }); // gambeson 5/11 + level 1
  assert.equal(d.damage(d.primary), '1d8');
});

test('creation rules catch bad choices', () => {
  const c = { ...bard(), traits: { ...bard().traits, agility: 2 }, primaryWeaponId: 'greatsword', domainCardIds: ['rune-ward'] };
  const e = validateCreation(c);
  assert.equal(e.traits.length, 1);
  assert.ok(e.equipment.some((m) => m.includes('two-handed')));
  assert.ok(e.domains.length > 0);
});

test('equipment modifiers parse', () => {
  assert.deepEqual(equipmentMods(['-1 to Evasion; +1 to Armor Score', undefined, '-1 to Finesse']), { evasion: -1, armorScore: 1, finesse: -1 });
});

test('dice', () => {
  const seq = [0.5, 0.5, 0.99];
  const r = rollDuality(1, 1, () => seq.shift()!);
  assert.equal(r.outcome, 'crit');
  assert.equal(r.total, 7 + 7 + 6 + 1);
  assert.equal(rollDice('2d6+3', () => 0)!.total, 5);
  assert.equal(rollDice('nope'), null);
  assert.equal(rollDice('1000d6'), null);
});

test('homebrew replaces by id and appends', () => {
  const hb = { ...SRD.ancestries[0], name: 'Better Clank' };
  const data = withHomebrew({ ancestries: [hb, { ...hb, id: 'new-one' }] });
  assert.equal(data.ancestries.length, SRD.ancestries.length + 1);
  assert.equal(data.ancestries.find((a) => a.id === hb.id)!.name, 'Better Clank');
});

test('adversary attack dice', async () => {
  const { adversaryAttack } = await import('../src/index.ts');
  assert.deepEqual(adversaryAttack({ attack: { bonus: '+3', damage: '1d12+2 phy' } }), { toHit: '1d20+3', bonusNote: '', damage: '1d12+2', flatDamage: null });
  assert.deepEqual(adversaryAttack({ attack: { bonus: '-1', damage: '4 phy' } }), { toHit: '1d20-1', bonusNote: '', damage: null, flatDamage: 4 });
  assert.deepEqual(adversaryAttack({ attack: { bonus: '+2d4', damage: '1d8+4 phy/mag' } }), { toHit: '1d20', bonusNote: '+2d4', damage: '1d8+4', flatDamage: null });
  // every SRD adversary yields a rollable attack and some damage
  for (const a of SRD.adversaries) {
    const r = adversaryAttack(a);
    assert.ok(rollDice(r.toHit), a.name);
    assert.ok(r.damage ? rollDice(r.damage) : r.flatDamage !== null, `${a.name}: ${a.attack.damage}`);
  }
});
