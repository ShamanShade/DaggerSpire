import { SRD } from './srd.ts';
import { tierFor } from './levelup.ts';
import type { BeastformDef, Character, Srd } from './types.ts';
import type { DualityRoll, Rng } from './rules.ts';

const d = (sides: number, rng: Rng) => 1 + Math.floor(rng() * sides);
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

// ---------------------------------------------------------------- Rolls → Hope & Fear (SRD "Hope & Fear", "Action Rolls")

/** What a duality roll does to the table: with Hope (or a crit) the roller gains a Hope; a crit also clears a Stress; with Fear the GM gains a Fear. */
export const rollEffects = (r: DualityRoll) => ({
  hope: r.outcome === 'fear' ? 0 : 1,
  clearStress: r.outcome === 'crit' ? 1 : 0,
  fear: r.outcome === 'fear' ? 1 : 0,
});

/** The roller's sheet after a duality roll. */
export function applyRoll(c: Character, r: DualityRoll, hopeMax: number): Character {
  const e = rollEffects(r);
  return { ...c, hope: clamp(c.hope + e.hope, 0, hopeMax), stressMarked: clamp(c.stressMarked - e.clearStress, 0, 99) };
}

// ---------------------------------------------------------------- Rests & downtime (SRD "Downtime")

export type RestKind = 'short' | 'long';
export const REST_MOVES = {
  short: [
    { id: 'tend', label: 'Tend to Wounds', text: 'Clear 1d4+Tier Hit Points for yourself or an ally.' },
    { id: 'stress', label: 'Clear Stress', text: 'Clear 1d4+Tier Stress.' },
    { id: 'armor', label: 'Repair Armor', text: 'Clear 1d4+Tier Armor Slots.' },
    { id: 'prepare', label: 'Prepare', text: 'Gain a Hope (2 Hope each if you prepare with party members).' },
  ],
  long: [
    { id: 'tend', label: 'Tend to All Wounds', text: 'Clear all Hit Points for yourself or an ally.' },
    { id: 'stress', label: 'Clear All Stress', text: 'Clear all Stress.' },
    { id: 'armor', label: 'Repair All Armor', text: 'Clear all Armor Slots.' },
    { id: 'prepare', label: 'Prepare', text: 'Gain a Hope (2 Hope each if you prepare with party members).' },
    { id: 'project', label: 'Work on a Project', text: 'Advance a long-term project countdown (GM approval).' },
  ],
} as const;
export type RestMoveId = (typeof REST_MOVES)[RestKind][number]['id'];

/** Applies one downtime move to your own sheet. Returns the sheet and what happened, for the log. */
export function applyRestMove(c: Character, kind: RestKind, move: RestMoveId, opts: { withParty?: boolean; hopeMax: number; amount?: number }, rng: Rng = Math.random) {
  // amount: a 1d4+Tier result already rolled at the table (so everyone sees it); otherwise rolled here.
  const amount = kind === 'long' ? Infinity : (opts.amount ?? d(4, rng) + tierFor(c.level));
  const note = kind === 'long' ? 'all' : String(amount);
  let next = { ...c };
  let summary = '';
  if (move === 'tend') (next.hpMarked = Math.max(0, c.hpMarked - amount)), (summary = `cleared ${note} HP`);
  if (move === 'stress') (next.stressMarked = Math.max(0, c.stressMarked - amount)), (summary = `cleared ${note} Stress`);
  if (move === 'armor') (next.armorMarked = Math.max(0, c.armorMarked - amount)), (summary = `repaired ${note} Armor`);
  if (move === 'prepare') (next.hope = clamp(c.hope + (opts.withParty ? 2 : 1), 0, opts.hopeMax)), (summary = `gained ${opts.withParty ? 2 : 1} Hope`);
  if (move === 'project') summary = 'worked on a project';
  if (kind === 'long') next = { ...next, unconscious: false, companion: next.companion && { ...next.companion, away: false, stressMarked: Math.max(0, next.companion.stressMarked - 1) } };
  // Clearing your own Stress clears the same amount on your companion.
  if (move === 'stress' && next.companion) next.companion = { ...next.companion, stressMarked: Math.max(0, next.companion.stressMarked - amount) };
  return { character: next, summary, rolled: kind === 'short' && move !== 'prepare' && move !== 'project' ? amount : null };
}

/** Fear the GM gains when the party rests: 1d4 on a short rest, 1d4 + PCs on a long rest. */
export const restFear = (kind: RestKind, pcs: number, rng: Rng = Math.random) => d(4, rng) + (kind === 'long' ? pcs : 0);

// ---------------------------------------------------------------- Death moves (SRD "Death")

/** Dice that come out as the given values, for applying a roll made elsewhere (e.g. on the server). */
export const fixedDice = (values: number[], sides: number): Rng => () => ((values.shift() ?? 1) - 0.5) / sides;

/** Avoid Death: drop unconscious, then roll the Hope Die; at or below your level you gain a scar (a crossed-out Hope slot). */
export function avoidDeath(c: Character, rng: Rng = Math.random) {
  const hopeDie = d(12, rng);
  const scar = hopeDie <= c.level;
  const scars = (c.scars ?? 0) + (scar ? 1 : 0);
  return { hopeDie, scar, character: { ...c, unconscious: true, scars, dead: scars >= 6 || c.dead } };
}

/** Risk It All: Hope higher → clear the Hope Die's value (HP first, then Stress, unless split); Fear higher → death; match → clear everything. */
export function riskItAll(c: Character, rng: Rng = Math.random, hpShare?: number) {
  const hope = d(12, rng);
  const fear = d(12, rng);
  if (hope === fear) return { hope, fear, outcome: 'saved-all' as const, character: { ...c, hpMarked: 0, stressMarked: 0 } };
  if (fear > hope) return { hope, fear, outcome: 'death' as const, character: { ...c, dead: true } };
  const toHp = clamp(hpShare ?? hope, 0, hope);
  return { hope, fear, outcome: 'saved' as const, character: { ...c, hpMarked: Math.max(0, c.hpMarked - toHp), stressMarked: Math.max(0, c.stressMarked - (hope - toHp)) } };
}

// ---------------------------------------------------------------- Conditions (SRD "Conditions")

export const STANDARD_CONDITIONS = ['Hidden', 'Restrained', 'Vulnerable'];
export const CONDITION_TEXT: Record<string, string> = {
  Hidden: 'Rolls against you have disadvantage. Ends when you are seen or you attack.',
  Restrained: "You can't move, but can still take actions from where you are.",
  Vulnerable: 'All rolls targeting you have advantage.',
};
/** Your conditions, including Vulnerable while all your Stress is marked. */
export const activeConditions = (c: Character, stressMax: number) => [...new Set([...(c.conditions ?? []), ...(c.stressMarked >= stressMax && stressMax > 0 ? ['Vulnerable'] : [])])];

// ---------------------------------------------------------------- Loadout & vault (SRD "Loadout & Vault")

export const LOADOUT_MAX = 5;
/** Splits owned cards into loadout (max 5) and vault. Without a saved loadout, the first five are loaded. */
export function loadout(c: Character, ownedIds: string[]) {
  const chosen = (c.loadoutIds ?? ownedIds.slice(0, LOADOUT_MAX)).filter((id) => ownedIds.includes(id)).slice(0, LOADOUT_MAX);
  return { loadout: chosen, vault: ownedIds.filter((id) => !chosen.includes(id)) };
}
/** Moves a vault card into the loadout. Free during a rest, otherwise mark Stress equal to its Recall Cost. */
export function recallCard(c: Character, ownedIds: string[], cardId: string, recallCost: number, duringRest: boolean, stressMax: number) {
  const { loadout: now } = loadout(c, ownedIds);
  if (now.length >= LOADOUT_MAX) throw new Error('Your loadout is full: move a card to your vault first.');
  const cost = duringRest ? 0 : recallCost;
  if (c.stressMarked + cost > stressMax) throw new Error(`Recalling this card needs ${cost} Stress, and you don't have that many unmarked.`);
  return { ...c, loadoutIds: [...now, cardId], stressMarked: c.stressMarked + cost };
}

// ---------------------------------------------------------------- Beastform (Druid class feature)

/** Numbers printed on a beastform entry. "Evolved" forms (Legendary/Mythic Beast) upgrade another form and have none. */
export function beastformStats(b: BeastformDef) {
  const trait = b.body.match(/\*\*Trait Bonus:\*\*\s*(\w+)\s*([+-]\d+)/);
  const evasion = b.body.match(/\*\*Evasion Bonus:\*\*\s*Evasion\s*([+-]\d+)/);
  // "Melee Agility d4 phy" (most forms) or "Strength Melee d12+10 phy" (Mythic Hybrid).
  const R = '(Melee|Very Close|Close|Far|Very Far)';
  const a1 = b.body.match(new RegExp(`\\*\\*Attack:\\*\\*\\s*${R}\\s+(\\w+)\\s+(d\\d+(?:[+-]\\d+)?)\\s+(phy|mag)`));
  const a2 = b.body.match(new RegExp(`\\*\\*Attack:\\*\\*\\s*(\\w+)\\s+${R}\\s+(d\\d+(?:[+-]\\d+)?)\\s+(phy|mag)`));
  const attack = a1 ?? (a2 && [a2[0], a2[2], a2[1], a2[3], a2[4]]);
  const examples = b.body.match(/^\*\*_Tier \d+_\*\*\s*_\(([^)]*)\)_/m)?.[1] ?? '';
  return {
    trait: trait ? { trait: trait[1].toLowerCase(), bonus: Number(trait[2]) } : null,
    evasion: evasion ? Number(evasion[1]) : 0,
    attack: attack ? { range: attack[1], trait: attack[2].toLowerCase(), die: attack[3], type: attack[4] } : null,
    advantages: b.body.match(/\*\*Advantages:\*\*\s*(.+)/)?.[1] ?? '',
    examples,
  };
}
/** Beastforms this character can take: tier at or below their tier. */
export const availableBeastforms = (c: Character, data: Srd = SRD) => data.beastforms.filter((b) => b.tier <= tierFor(c.level));

// ---------------------------------------------------------------- Ranger companion (Beastbound)

export const COMPANION_UPGRADES = {
  intelligent: { label: 'Intelligent', text: '+1 to a Companion Experience.', repeat: true },
  light: { label: 'Light in the Dark', text: 'An additional Hope slot for your character.', repeat: false },
  comfort: { label: 'Creature Comfort', text: 'Once per rest: gain a Hope, or you both clear a Stress.', repeat: false },
  armored: { label: 'Armored', text: 'Mark one of your Armor Slots instead of their Stress.', repeat: false },
  vicious: { label: 'Vicious', text: 'Damage die or range one step larger.', repeat: true },
  resilient: { label: 'Resilient', text: 'An additional Stress slot.', repeat: true },
  bonded: { label: 'Bonded', text: 'When you mark your last HP, roll their unmarked Stress in d6s; any 6 helps you up.', repeat: false },
  aware: { label: 'Aware', text: '+2 to their Evasion.', repeat: true },
} as const;
export type CompanionUpgrade = keyof typeof COMPANION_UPGRADES;
export type Companion = {
  name: string;
  kind: string;
  experiences: { name: string; bonus: number }[];
  attackName: string;
  damageType: 'phy' | 'mag';
  stressMarked: number;
  upgrades: CompanionUpgrade[];
  /** Vicious picks spent on range instead of damage die. */
  viciousRange?: number;
  /** Out of the scene after marking their last Stress, until the next long rest. */
  away?: boolean;
};
export const COMPANION_BASE_STRESS = 3; // shortcut: SRD text doesn't print the starting Stress; 3 matches the companion sheet.
const DIE_STEPS = ['d6', 'd8', 'd10', 'd12'];
const RANGE_STEPS = ['Melee', 'Very Close', 'Close', 'Far', 'Very Far'];

export const newCompanion = (): Companion => ({ name: '', kind: '', experiences: [{ name: '', bonus: 2 }, { name: '', bonus: 2 }], attackName: 'Bite', damageType: 'phy', stressMarked: 0, upgrades: [] });

export function companionStats(comp: Companion, c: Character, subclassRank: number) {
  const count = (u: CompanionUpgrade) => comp.upgrades.filter((x) => x === u).length;
  const vicious = count('vicious');
  const toRange = Math.min(comp.viciousRange ?? 0, vicious);
  return {
    evasion: 10 + 2 * count('aware'),
    stressMax: COMPANION_BASE_STRESS + count('resilient'),
    die: DIE_STEPS[Math.min(DIE_STEPS.length - 1, vicious - toRange)],
    range: RANGE_STEPS[Math.min(RANGE_STEPS.length - 1, toRange)],
    extraHope: count('light'),
    // One upgrade per level gained, +1 at Expert Training (specialization), +2 more at Advanced Training (mastery).
    upgradesAllowed: c.level - 1 + (subclassRank >= 1 ? 1 : 0) + (subclassRank >= 2 ? 2 : 0),
  };
}

// ---------------------------------------------------------------- Battle Points (encounter budget)

/** Battle Point cost per adversary type; Minions cost 1 per group as large as the party. */
export const BP_COST: Record<string, number> = { Minion: 1, Social: 1, Support: 1, Horde: 2, Ranged: 2, Skulk: 2, Standard: 2, Leader: 3, Bruiser: 4, Solo: 5 };
/** The SRD prints Hordes as "Horde (5/HP)"; they all cost the same. */
export const bpType = (type: string) => type.split(' ')[0];
export const BP_ADJUSTMENTS = {
  easier: { label: 'Easier or shorter fight', bp: -1, auto: false },
  moreDamage: { label: 'Adversaries deal +1d4 (or +2) damage', bp: -2, auto: false },
  harder: { label: 'More dangerous or longer fight', bp: 2, auto: false },
  manySolos: { label: '2 or more Solo adversaries', bp: -2, auto: true },
  lowerTier: { label: 'An adversary from a lower tier', bp: 1, auto: true },
  noToughies: { label: 'No Bruisers, Hordes, Leaders or Solos', bp: 1, auto: true },
} as const;
export type BpAdjustment = keyof typeof BP_ADJUSTMENTS;

export function battleBudget(pcs: number, partyTier: number, adversaries: { type: string; tier: number }[], chosen: BpAdjustment[] = []) {
  const count = (t: string) => adversaries.filter((a) => bpType(a.type) === t).length;
  const spent = Object.entries(BP_COST).reduce((sum, [type, cost]) => sum + (type === 'Minion' ? Math.ceil(count(type) / Math.max(1, pcs)) : cost * count(type)), 0);
  const auto: BpAdjustment[] = [];
  if (count('Solo') >= 2) auto.push('manySolos');
  if (adversaries.some((a) => a.tier < partyTier)) auto.push('lowerTier');
  if (adversaries.length && !['Bruiser', 'Horde', 'Leader', 'Solo'].some((t) => count(t))) auto.push('noToughies');
  const applied = [...new Set([...chosen.filter((k) => !BP_ADJUSTMENTS[k].auto), ...auto])];
  const budget = 3 * pcs + 2 + applied.reduce((s, k) => s + BP_ADJUSTMENTS[k].bp, 0);
  return { budget, spent, left: budget - spent, applied };
}

/** How much Fear a scene of this weight usually spends (SRD Fear guidance). */
export const SCENE_FEAR = [
  { label: 'Incidental', fear: '0-1' },
  { label: 'Minor', fear: '1-3' },
  { label: 'Standard', fear: '2-4' },
  { label: 'Major', fear: '4-8' },
  { label: 'Climactic', fear: '6-12' },
];
export const FEAR_SPENDS = ['Interrupt the players to make a move', 'Make an additional GM move', "Use an adversary's Fear Feature", "Use an environment's Fear Feature", "Add an adversary's Experience to a roll"];
