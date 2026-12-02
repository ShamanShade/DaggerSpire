import { SRD } from './srd.ts';
import { TRAITS, type Character, type Srd, type TraitId } from './types.ts';
import { progression, tierFor } from './levelup.ts';
import { beastformStats, loadout } from './play.ts';

export const TRAIT_ARRAY = [2, 1, 1, 0, 0, -1];
export const START_STRESS = 6;
export const MAX_HOPE = 6;

/** SRD plus homebrew collections. Homebrew with the same id replaces the SRD entry. */
export function withHomebrew(extra: Partial<Srd>): Srd {
  const out = { ...SRD } as Record<string, { id: string }[]>;
  for (const [k, list] of Object.entries(extra) as [string, { id: string }[]][]) {
    const ids = new Set(list.map((x) => x.id));
    out[k] = [...out[k].filter((x) => !ids.has(x.id)), ...list];
  }
  return out as unknown as Srd;
}

const byId = <T extends { id: string }>(list: T[], id?: string) => list.find((x) => x.id === id);

export function lookup(c: Character, data: Srd = SRD) {
  const cls = byId(data.classes, c.classId);
  return {
    cls,
    subclass: byId(data.subclasses, c.subclassId),
    ancestry: byId(data.ancestries, c.ancestryId),
    mixedAncestry: byId(data.ancestries, c.mixedAncestryId),
    community: byId(data.communities, c.communityId),
    transformation: byId(data.transformations, c.transformationId),
    primary: byId(data.weapons, c.primaryWeaponId),
    secondary: byId(data.weapons, c.secondaryWeaponId),
    armor: byId(data.armor, c.armorId),
    cards: c.domainCardIds.map((id) => byId(data.abilities, id)).filter((x) => !!x),
  };
}

/** Flat "+N to X" modifiers printed on equipment features, e.g. "Heavy: -1 to Evasion". */
export function equipmentMods(texts: (string | undefined)[]) {
  const mods: Record<string, number> = {};
  for (const t of texts) {
    for (const [, n, what] of (t ?? '').matchAll(/([+-]\d+) to (Evasion|Armor Score|Agility|Strength|Finesse|Instinct|Presence|Knowledge)\b/g)) {
      const key = what === 'Armor Score' ? 'armorScore' : what.toLowerCase();
      mods[key] = (mods[key] ?? 0) + Number(n);
    }
  }
  return mods;
}

export function derive(c: Character, data: Srd = SRD) {
  const l = lookup(c, data);
  const p = progression(c);
  const mods = equipmentMods([l.armor?.feature?.text, l.primary?.feature?.text, l.secondary?.feature?.text]);
  const hpMax = Math.min(12, (l.cls?.hp ?? 0) + p.hp);
  // Marking your last Hit Point drops you out of Beastform.
  const beastform = c.beastformId && c.hpMarked < hpMax ? byId(data.beastforms, c.beastformId) : undefined;
  const form = beastform ? beastformStats(beastform) : null;
  const traits = Object.fromEntries(
    TRAITS.map((t) => [t, c.traits[t] + p.traitBonus[t] + (mods[t] ?? 0) + (form?.trait?.trait === t ? form.trait.bonus : 0)]),
  ) as Record<TraitId, number>;
  const cards = p.cardIds.map((id) => byId(data.abilities, id)).filter((x) => !!x);
  const split = loadout(c, cards.map((k) => k.id));
  const proficiency = p.proficiency;
  const subclassFeatures = l.subclass ? [...l.subclass.foundation, ...(p.subclassRank >= 1 ? l.subclass.specialization : []), ...(p.subclassRank >= 2 ? l.subclass.mastery : [])] : [];
  const multiclass = p.multiclass && {
    ...p.multiclass,
    cls: byId(data.classes, p.multiclass.classId),
    subclass: byId(data.subclasses, p.multiclass.subclassId),
  };
  return {
    ...l,
    cards,
    loadout: cards.filter((k) => split.loadout.includes(k.id)),
    vault: cards.filter((k) => split.vault.includes(k.id)),
    beastform,
    form,
    experiences: p.experiences,
    subclassRank: p.subclassRank,
    subclassFeatures,
    multiclass,
    traits,
    proficiency,
    evasion: (l.cls?.evasion ?? 0) + p.evasion + (mods.evasion ?? 0) + (form?.evasion ?? 0),
    hpMax,
    stressMax: Math.min(12, START_STRESS + p.stress),
    hopeMax: Math.max(0, MAX_HOPE - (c.scars ?? 0) + (c.companion?.upgrades.filter((u) => u === 'light').length ?? 0)),
    armorScore: Math.max(0, (l.armor?.score ?? 0) + (mods.armorScore ?? 0)),
    thresholds: l.armor ? { major: l.armor.thresholds[0] + c.level, severe: l.armor.thresholds[1] + c.level } : { major: c.level, severe: c.level * 2 },
    tier: tierFor(c.level),
    damage: (w?: { damage: string }) => (w ? `${proficiency}${w.damage.replace(/ (phy|mag)$/, '')}` : ''),
  };
}


export function newCharacter(): Character {
  return {
    name: '',
    pronouns: '',
    description: '',
    level: 1,
    classId: '',
    subclassId: '',
    ancestryId: '',
    communityId: '',
    traits: { agility: 0, strength: 0, finesse: 0, instinct: 0, presence: 0, knowledge: 0 },
    primaryWeaponId: '',
    armorId: '',
    experiences: [
      { name: '', bonus: 2 },
      { name: '', bonus: 2 },
    ],
    domainCardIds: [],
    hpMarked: 0,
    stressMarked: 0,
    armorMarked: 0,
    hope: 2,
    gold: { handfuls: 1, bags: 0, chests: 0 },
    inventory: ['Torch', '50 feet of rope', 'Basic supplies'],
    background: [],
    connections: '',
    notes: '',
  };
}

/** Character-creation errors per builder step; empty arrays mean the step is complete. */
export function validateCreation(c: Character, data: Srd = SRD) {
  const l = lookup(c, data);
  const errors = { class: [] as string[], heritage: [] as string[], traits: [] as string[], equipment: [] as string[], experiences: [] as string[], domains: [] as string[], identity: [] as string[] };

  if (!l.cls) errors.class.push('Choose a class.');
  if (!l.subclass || l.subclass.classId !== c.classId) errors.class.push('Choose a subclass for your class.');
  if (!l.ancestry) errors.heritage.push('Choose an ancestry.');
  if (c.mixedAncestryId && !l.mixedAncestry) errors.heritage.push('Unknown second ancestry.');
  if (!l.community) errors.heritage.push('Choose a community.');
  if (c.transformationId && !l.transformation) errors.heritage.push('Unknown transformation.');

  const sorted = TRAITS.map((t) => c.traits[t]).sort((a, b) => b - a);
  if (sorted.join() !== TRAIT_ARRAY.join()) errors.traits.push('Assign +2, +1, +1, +0, +0, -1 to your six traits.');

  const { primary, secondary, armor } = l;
  if (!primary || primary.category !== 'Primary' || primary.tier !== 1) errors.equipment.push('Choose a Tier 1 primary weapon.');
  if (primary?.burden === 'Two-Handed' && c.secondaryWeaponId) errors.equipment.push('A two-handed weapon cannot be paired with a secondary weapon.');
  if (c.secondaryWeaponId && (!secondary || secondary.category !== 'Secondary' || secondary.tier !== 1)) errors.equipment.push('Secondary weapon must be a Tier 1 secondary.');
  if (!armor || armor.tier !== 1) errors.equipment.push('Choose Tier 1 armor.');

  if (c.experiences.length !== 2 || c.experiences.some((e) => !e.name.trim() || e.bonus !== 2)) errors.experiences.push('Name two Experiences at +2.');

  const cards = l.cards;
  if (cards.length !== 2 || c.domainCardIds.length !== 2 || new Set(c.domainCardIds).size !== 2) errors.domains.push('Choose two different domain cards.');
  if (cards.some((card) => card.level !== 1 || !l.cls?.domains.includes(card.domain))) errors.domains.push("Domain cards must be level 1 from your class's domains.");

  if (!c.name.trim()) errors.identity.push('Give your character a name.');
  return errors;
}

export const isComplete = (errors: Record<string, string[]>) => Object.values(errors).every((e) => e.length === 0);

// ---------- Dice ----------

export type Rng = () => number; // [0,1)
const die = (sides: number, rng: Rng) => 1 + Math.floor(rng() * sides);

export type DualityRoll = {
  kind: 'duality';
  hope: number;
  fear: number;
  /** +d6 for advantage, -d6 for disadvantage, 0 for none. */
  advantage: number;
  modifier: number;
  total: number;
  outcome: 'crit' | 'hope' | 'fear';
};

export function rollDuality(modifier = 0, advantage: -1 | 0 | 1 = 0, rng: Rng = Math.random): DualityRoll {
  const hope = die(12, rng);
  const fear = die(12, rng);
  const adv = advantage === 0 ? 0 : advantage * die(6, rng);
  return {
    kind: 'duality',
    hope,
    fear,
    advantage: adv,
    modifier,
    total: hope + fear + adv + modifier,
    outcome: hope === fear ? 'crit' : hope > fear ? 'hope' : 'fear',
  };
}

export type DiceRoll = { kind: 'dice'; expression: string; rolls: number[]; modifier: number; total: number };

/** Rolls expressions like "2d6+3", "d8", "1d12-1". Returns null for invalid input. */
export function rollDice(expression: string, rng: Rng = Math.random): DiceRoll | null {
  const m = expression.replace(/\s/g, '').match(/^(\d*)d(\d+)([+-]\d+)?$/i);
  if (!m) return null;
  const count = Number(m[1] || 1);
  const sides = Number(m[2]);
  if (count < 1 || count > 100 || sides < 2 || sides > 1000) return null;
  const rolls = Array.from({ length: count }, () => die(sides, rng));
  const modifier = Number(m[3] ?? 0);
  return { kind: 'dice', expression, rolls, modifier, total: rolls.reduce((a, b) => a + b, 0) + modifier };
}

/** Dice for an adversary's standard attack, from SRD text like "+3" and "1d12+2 phy". */
export function adversaryAttack(a: { attack: { bonus: string; damage: string } }) {
  const bonus = a.attack.bonus.trim();
  const flatBonus = /^[+-]?\d+$/.test(bonus);
  const damage = a.attack.damage.replace(/\s*(phy|mag)(\/(phy|mag))?$/i, '').trim();
  return {
    /** d20 + attack bonus; odd bonuses like "+2d4" are rolled separately and noted. */
    toHit: flatBonus ? `1d20${Number(bonus) >= 0 ? '+' : ''}${Number(bonus)}` : '1d20',
    bonusNote: flatBonus ? '' : bonus,
    /** Dice expression, or null when the damage is a flat number. */
    damage: /^\d*d\d+([+-]\d+)?$/i.test(damage) ? damage : null,
    flatDamage: /^\d+$/.test(damage) ? Number(damage) : null,
  };
}

/** Encounter kept in campaign state: everything the GM runs on the field. */
export type Encounter = {
  adversaries: { key: string; adversaryId: string; label: string; hpMarked: number; stressMarked: number; notes: string; conditions?: string[] }[];
  environmentId: string | null;
  countdowns: { key: string; name: string; value: number; max: number }[];
  /** Battle Point adjustments the GM chose (the automatic ones are worked out). */
  bp?: import('./play.ts').BpAdjustment[];
};
export const emptyEncounter = (): Encounter => ({ adversaries: [], environmentId: null, countdowns: [] });
