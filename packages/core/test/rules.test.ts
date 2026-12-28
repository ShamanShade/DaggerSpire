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

test('level-up: achievements, advancements, limits and multiclass', async () => {
  const { applyLevelUp, validateLevelUp, advancementChoices } = await import('../src/index.ts');
  const grace = (lvl: number) => SRD.abilities.filter((a) => a.domain === 'grace' && a.level <= lvl);
  let c: any = bard();
  const fresh = (lvl: number) => grace(lvl).find((a) => !derive(c).cards.some((k) => k.id === a.id))!.id;

  // Level 2: achievement (+1 proficiency, new Experience) plus traits and HP.
  c = applyLevelUp(c, { level: 2, newExperience: 'Royal Etiquette', advancements: [{ kind: 'traits', traits: ['agility', 'strength'] }, { kind: 'hp' }], domainCardId: fresh(2) });
  let d = derive(c);
  assert.equal(c.level, 2);
  assert.equal(d.proficiency, 2);
  assert.equal(d.hpMax, 6);
  assert.equal(d.traits.agility, 1);
  assert.equal(d.cards.length, 3);
  assert.equal(d.experiences.length, 3);
  assert.equal(d.damage(d.primary), '2d8');
  assert.deepEqual(d.thresholds, { major: 7, severe: 13 });

  // Same traits can't be raised again in tier 2; tier-3-only options aren't offered yet.
  const again = validateLevelUp(c, { level: 3, advancements: [{ kind: 'traits', traits: ['agility', 'finesse'] }, { kind: 'stress' }], domainCardId: fresh(3) });
  assert.ok(again.some((e) => e.includes('already raised')));
  assert.equal(advancementChoices(c).open.proficiency, undefined);
  assert.ok(validateLevelUp(c, { level: 3, advancements: [{ kind: 'evasion' }], domainCardId: fresh(3) }).some((e) => e.includes('two advancements')));

  c = applyLevelUp(c, { level: 3, advancements: [{ kind: 'experiences', names: ['Silver Tongue', 'Royal Etiquette'] }, { kind: 'evasion' }], domainCardId: fresh(3) });
  c = applyLevelUp(c, { level: 4, advancements: [{ kind: 'stress' }, { kind: 'stress' }], domainCardId: fresh(4) });
  assert.ok(validateLevelUp(c, { level: 5, newExperience: 'X', advancements: [{ kind: 'stress' }, { kind: 'hp' }], domainCardId: fresh(5) }).length === 0, 'tier 2 HP slot left, tier 3 stress open');

  // Level 5: tier 3 opens multiclass (uses both picks); afterwards it and this tier's subclass upgrade are crossed out.
  c = applyLevelUp(c, { level: 5, newExperience: 'Duelist', advancements: [{ kind: 'multiclass', classId: 'warrior', domain: 'blade', subclassId: 'call-of-the-brave' }], domainCardId: fresh(5) });
  d = derive(c);
  assert.equal(d.proficiency, 3);
  assert.equal(d.multiclass?.cls?.name, 'Warrior');
  assert.equal(d.experiences.find((e) => e.name === 'Silver Tongue')!.bonus, 3);
  assert.equal(d.evasion, 12);
  assert.equal(d.stressMax, 8);
  const ch = advancementChoices(c);
  assert.equal(ch.open.multiclass, undefined);
  assert.equal(ch.open.subclass, undefined);
  assert.equal(ch.markedTraits.size, 0, 'marked traits clear at level 5');
  // Multiclass domain cards: at or below half your level.
  const blade4 = SRD.abilities.find((a) => a.domain === 'blade' && a.level === 4)!.id;
  const blade3 = SRD.abilities.find((a) => a.domain === 'blade' && a.level === 3)!.id;
  assert.ok(validateLevelUp(c, { level: 6, advancements: [{ kind: 'domainCard', cardId: blade4 }, { kind: 'hp' }], domainCardId: fresh(6) }).some((e) => e.includes('Additional domain card')));
  assert.deepEqual(validateLevelUp(c, { level: 6, advancements: [{ kind: 'domainCard', cardId: blade3 }, { kind: 'hp' }], domainCardId: fresh(6) }), []);
});

test('homebrew: a full custom class builds, and junk input is made safe', async () => {
  const { buildContent, normalize } = await import('../src/index.ts');
  const data = buildContent([
    { id: 1, collection: 'domains', entry: { name: 'Storm', description: 'Lightning and wind.' } },
    { id: 2, collection: 'classes', entry: { name: 'Tempest', domains: ['hb-1', 'arcana'], evasion: 11, hp: 6, classFeatures: [{ name: 'Gale', text: 'Push foes.' }] } },
    { id: 3, collection: 'subclasses', entry: { name: 'Eye of the Storm', classId: 'hb-2', spellcastTrait: 'instinct', foundation: [{ name: 'Calm', text: 'Stay calm.' }] } },
    { id: 4, collection: 'abilities', entry: { name: 'Zap', domain: 'hb-1', level: 1, type: 'Spell', recallCost: 0, text: 'Zap a foe.' } },
    { id: 5, collection: 'weapons', entry: { name: 'Storm Staff', tier: 1, category: 'Primary', trait: 'Instinct', range: 'Far', damage: 'd8+2', damageType: 'mag', burden: 'Two-Handed' } },
    { id: 6, collection: 'ancestries', entry: { name: 'Stormborn', features: [{ name: 'Static', text: 'Zzz.' }] } },
  ]);
  const cls = data.classes.find((c) => c.id === 'hb-2')!;
  assert.deepEqual(cls.subclasses, ['hb-3']);
  assert.equal(data.ancestries.find((a) => a.id === 'hb-6')!.features.length, 2, 'missing second feature is padded');
  assert.equal(data.weapons.find((w) => w.id === 'hb-5')!.damage, 'd8+2 mag');

  const zap = data.abilities.find((a) => a.id === 'hb-4')!;
  const runeWard = data.abilities.find((a) => a.id === 'rune-ward')!;
  const c = { ...bard(), classId: 'hb-2', subclassId: 'hb-3', ancestryId: 'hb-6', primaryWeaponId: 'hb-5', secondaryWeaponId: undefined, domainCardIds: [zap.id, runeWard.id] };
  assert.ok(isComplete(validateCreation(c, data)), JSON.stringify(validateCreation(c, data)));
  const d = derive(c, data);
  assert.equal(d.evasion, 12);
  assert.equal(d.damage(d.primary), '1d8+2');

  // Untrusted input: wrong types, huge strings, unknown options.
  const junk = normalize('adversaries', { name: 42, hp: 'lots', tier: 99, type: '<script>', features: 'nope', attack: null, difficulty: -5 }, 'hb-x');
  assert.equal(junk.name, 'Unnamed adversary');
  assert.equal(junk.tier, 4);
  assert.equal(junk.hp, 5);
  assert.equal(junk.type, 'Standard');
  assert.equal(junk.difficulty, 1);
  assert.deepEqual(junk.features, []);
  assert.equal(junk.attack.damage, '1d6 phy');
  assert.equal(normalize('items', { name: 'x'.repeat(5000), text: 1 }, 'i').name.length, 100);
});

test('rules text has no unresolved Foundry lookups', () => {
  assert.equal(JSON.stringify(SRD).match(/@\w+[.[].{0,60}/)?.[0], undefined);
});
