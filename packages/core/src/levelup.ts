import { SRD } from './srd.ts';
import { TRAITS, type Advancement, type Character, type LevelUp, type Srd, type TraitId } from './types.ts';

/**
 * Advancement slots per tier, as printed on the Daggerheart character sheet (the SRD text gives the
 * options but not the counts). Options from your tier or below can be taken.
 */
export const ADVANCEMENT_SLOTS: Record<2 | 3 | 4, Partial<Record<Advancement['kind'], number>>> = {
  2: { traits: 3, hp: 2, stress: 2, experiences: 1, domainCard: 1, evasion: 1 },
  3: { traits: 3, hp: 2, stress: 2, experiences: 1, domainCard: 1, evasion: 1, subclass: 1, proficiency: 1, multiclass: 1 },
  4: { traits: 3, hp: 2, stress: 2, experiences: 1, domainCard: 1, evasion: 1, subclass: 1, proficiency: 1, multiclass: 1 },
};
export const ADVANCEMENT_LABELS: Record<Advancement['kind'], string> = {
  traits: '+1 to two unmarked traits',
  hp: '+1 Hit Point slot',
  stress: '+1 Stress slot',
  experiences: '+1 to two Experiences',
  domainCard: 'An additional domain card',
  evasion: '+1 Evasion',
  subclass: 'Upgraded subclass card',
  proficiency: '+1 Proficiency (uses both picks)',
  multiclass: 'Multiclass (uses both picks)',
};
export const DOUBLE_PICKS: Advancement['kind'][] = ['proficiency', 'multiclass'];
export const ACHIEVEMENT_LEVELS = [2, 5, 8];
export const MAX_LEVEL = 10;
export const tierFor = (level: number) => (level <= 1 ? 1 : level <= 4 ? 2 : level <= 7 ? 3 : 4);

const traitsMarkedIn = (ups: LevelUp[], tier: number) =>
  new Set(ups.filter((u) => tierFor(u.level) === tier).flatMap((u) => u.advancements.flatMap((a) => (a.kind === 'traits' ? a.traits : []))));

/** Everything a character's level-ups add up to. */
export function progression(c: Character) {
  const ups = c.levelUps ?? [];
  const traitBonus = Object.fromEntries(TRAITS.map((t) => [t, 0])) as Record<TraitId, number>;
  const experiences = c.experiences.map((e) => ({ ...e }));
  let hp = 0, stress = 0, evasion = 0, proficiency = 1, subclassRank = 0;
  let multiclass: Extract<Advancement, { kind: 'multiclass' }> | null = null;
  const cardIds = [...c.domainCardIds];
  for (const u of ups) {
    if (ACHIEVEMENT_LEVELS.includes(u.level)) {
      proficiency++;
      if (u.newExperience) experiences.push({ name: u.newExperience, bonus: 2 });
    }
    for (const a of u.advancements) {
      if (a.kind === 'traits') a.traits.forEach((t) => traitBonus[t]++);
      else if (a.kind === 'hp') hp++;
      else if (a.kind === 'stress') stress++;
      else if (a.kind === 'evasion') evasion++;
      else if (a.kind === 'proficiency') proficiency++;
      else if (a.kind === 'subclass') subclassRank = Math.min(2, subclassRank + 1);
      else if (a.kind === 'multiclass') multiclass = a;
      else if (a.kind === 'domainCard') cardIds.push(a.cardId);
      else if (a.kind === 'experiences') for (const e of experiences) if (a.names.includes(e.name)) e.bonus++;
    }
    cardIds.push(u.domainCardId);
  }
  return { traitBonus, experiences, hp, stress, evasion, proficiency, subclassRank, multiclass, cardIds };
}

/** How many times an option has been taken in a tier. */
function used(ups: LevelUp[], tier: number, kind: Advancement['kind']) {
  return ups.filter((u) => tierFor(u.level) === tier).flatMap((u) => u.advancements).filter((a) => a.kind === kind).length;
}

/** What the next level-up may take: open slots per option (tier or below), with crossed-out rules applied. */
export function advancementChoices(c: Character) {
  const ups = c.levelUps ?? [];
  const level = c.level + 1;
  const tier = tierFor(level);
  const multiclassed = ups.some((u) => u.advancements.some((a) => a.kind === 'multiclass'));
  const subclassThisTier = used(ups, tier, 'subclass') > 0;
  const rank = progression(c).subclassRank;
  const open: Partial<Record<Advancement['kind'], number>> = {};
  for (const t of [2, 3, 4] as const) {
    if (t > tier) continue;
    for (const [kind, slots] of Object.entries(ADVANCEMENT_SLOTS[t]) as [Advancement['kind'], number][]) {
      const left = slots - used(ups, t, kind);
      if (left > 0) open[kind] = (open[kind] ?? 0) + left;
    }
  }
  // Multiclassing crosses out every other multiclass option and this tier's upgraded subclass; taking the upgraded subclass crosses out this tier's multiclass.
  if (multiclassed) delete open.multiclass;
  if (subclassThisTier) delete open.multiclass;
  if (ups.some((u) => tierFor(u.level) === tier && u.advancements.some((a) => a.kind === 'multiclass'))) delete open.subclass;
  if (rank >= 2) delete open.subclass;
  return { level, tier, achievement: ACHIEVEMENT_LEVELS.includes(level), open, markedTraits: traitsMarkedIn(ups, tier) };
}

/** Errors for a proposed level-up; empty means it can be applied. */
export function validateLevelUp(c: Character, u: LevelUp, data: Srd = SRD): string[] {
  const errors: string[] = [];
  if (c.level >= MAX_LEVEL) return ['Already at level 10.'];
  const ch = advancementChoices(c);
  if (u.level !== ch.level) errors.push(`This level-up must be for level ${ch.level}.`);
  if (ch.achievement && !u.newExperience?.trim()) errors.push('Name your new Experience (tier achievement).');

  const picks = u.advancements;
  const cost = picks.reduce((n, a) => n + (DOUBLE_PICKS.includes(a.kind) ? 2 : 1), 0);
  if (cost !== 2) errors.push('Choose two advancements (proficiency and multiclass use both).');
  for (const kind of new Set(picks.map((a) => a.kind))) {
    if (picks.filter((a) => a.kind === kind).length > (ch.open[kind] ?? 0)) errors.push(`No open slots left for: ${ADVANCEMENT_LABELS[kind]}.`);
  }

  const p = progression(c);
  const cls = data.classes.find((x) => x.id === c.classId);
  const owned = new Set(p.cardIds);
  const card = (id: string) => data.abilities.find((a) => a.id === id);
  const multi = picks.find((a) => a.kind === 'multiclass') ?? p.multiclass;

  for (const a of picks) {
    if (a.kind === 'traits') {
      if (a.traits[0] === a.traits[1] || !a.traits.every((t) => TRAITS.includes(t))) errors.push('Pick two different traits.');
      if (a.traits.some((t) => ch.markedTraits.has(t))) errors.push('Those traits were already raised this tier.');
    }
    if (a.kind === 'experiences') {
      const names = p.experiences.map((e) => e.name);
      if (a.names[0] === a.names[1] || !a.names.every((n) => names.includes(n))) errors.push('Pick two different Experiences you have.');
    }
    if (a.kind === 'domainCard') {
      const k = card(a.cardId);
      const fromClass = k && cls?.domains.includes(k.domain) && k.level <= u.level;
      const fromMulti = k && multi && k.domain === multi.domain && k.level <= Math.floor(u.level / 2);
      if (!k || owned.has(a.cardId) || !(fromClass || fromMulti)) errors.push('Additional domain card must be new, from your domains, at or below your level.');
    }
    if (a.kind === 'multiclass') {
      const other = data.classes.find((x) => x.id === a.classId);
      const sub = data.subclasses.find((x) => x.id === a.subclassId);
      if (!other || other.id === c.classId) errors.push('Choose a different class to multiclass into.');
      else {
        if (!other.domains.includes(a.domain)) errors.push("Choose one of that class's domains.");
        if (!sub || sub.classId !== other.id) errors.push("Choose a subclass foundation from that class.");
      }
    }
  }
  const k = card(u.domainCardId);
  if (!k || owned.has(u.domainCardId) || picks.some((a) => a.kind === 'domainCard' && a.cardId === u.domainCardId) || !cls?.domains.includes(k.domain) || k.level > u.level)
    errors.push("Choose a new domain card at or below your level from your class's domains.");
  return errors;
}

/** Returns the character after a validated level-up (throws if invalid). */
export function applyLevelUp(c: Character, u: LevelUp, data: Srd = SRD): Character {
  const errors = validateLevelUp(c, u, data);
  if (errors.length) throw new Error(errors.join(' '));
  return { ...c, level: u.level, levelUps: [...(c.levelUps ?? []), u] };
}
