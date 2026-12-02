export type Feature = { name: string; kind?: string; text: string };
/** Where an entry comes from: unset for the core SRD, e.g. "Hope & Fear"; homebrew entries are flagged. */
type Sourced = { source?: string; homebrew?: boolean };

export type ClassDef = Sourced & {
  id: string;
  name: string;
  description: string;
  domains: string[];
  evasion: number;
  hp: number;
  classItems: string[];
  suggestedTraits?: number[];
  suggested: { primary?: string; secondary?: string; armor?: string };
  hopeFeature?: Feature;
  classFeatures: Feature[];
  classFeaturesText?: string;
  subclasses: string[];
  backgroundQuestions: string[];
  connections: string[];
  body: string;
};

export type SubclassDef = Sourced & {
  id: string;
  name: string;
  classId: string;
  description: string;
  spellcastTrait: TraitId | null;
  foundation: Feature[];
  specialization: Feature[];
  mastery: Feature[];
  body: string;
};

export type HeritageDef = Sourced & { id: string; name: string; description: string; features: Feature[]; body: string };
export type DomainDef = Sourced & { id: string; name: string; description: string };
export type AbilityDef = Sourced & { id: string; name: string; level: number; domain: string; type: string; recallCost: number; text: string };
export type WeaponDef = Sourced & {
  id: string;
  name: string;
  tier: number;
  category: 'Primary' | 'Secondary';
  damageType: 'phy' | 'mag';
  trait: string;
  range: string;
  damage: string;
  burden: string;
  feature: Feature | null;
};
export type ArmorDef = Sourced & { id: string; name: string; tier: number; thresholds: [number, number]; score: number; feature: Feature | null };
export type AdversaryDef = Sourced & {
  id: string;
  name: string;
  tier: number;
  type: string;
  description: string;
  motives?: string;
  difficulty: number;
  thresholds: string;
  hp: number;
  stress: number;
  attack: { bonus: string; name: string; range: string; damage: string };
  experience: string | null;
  features: Feature[];
  body: string;
};
export type EnvironmentDef = Sourced & {
  id: string;
  name: string;
  tier: number;
  type: string;
  description: string;
  impulses?: string;
  difficulty?: string;
  potentialAdversaries: string | null;
  features: Feature[];
  body: string;
};
export type ItemDef = Sourced & { id: string; name: string; text: string };
export type BeastformDef = Sourced & { id: string; name: string; tier: number; body: string };
/** Hope & Fear: a change to a character (vampire, werewolf, ...), taken at creation or during a campaign. */
export type TransformationDef = Sourced & { id: string; name: string; description: string; features: Feature[]; questions: string; body: string };

export type Srd = {
  classes: ClassDef[];
  subclasses: SubclassDef[];
  ancestries: HeritageDef[];
  communities: HeritageDef[];
  domains: DomainDef[];
  abilities: AbilityDef[];
  weapons: WeaponDef[];
  armor: ArmorDef[];
  adversaries: AdversaryDef[];
  environments: EnvironmentDef[];
  items: ItemDef[];
  consumables: ItemDef[];
  beastforms: BeastformDef[];
  transformations: TransformationDef[];
};

export const TRAITS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'] as const;
export type TraitId = (typeof TRAITS)[number];

/** A player character. Stored as JSON on the server; ids reference SRD or homebrew entries. */
export type Character = {
  name: string;
  pronouns: string;
  description: string;
  level: number;
  classId: string;
  subclassId: string;
  ancestryId: string;
  /** Mixed ancestry: first feature from ancestryId, second from this one. */
  mixedAncestryId?: string;
  communityId: string;
  /** Hope & Fear transformation, if any. */
  transformationId?: string;
  traits: Record<TraitId, number>;
  primaryWeaponId: string;
  secondaryWeaponId?: string;
  armorId: string;
  experiences: { name: string; bonus: number }[];
  domainCardIds: string[];
  /** Trackers: number of marked slots. */
  hpMarked: number;
  stressMarked: number;
  armorMarked: number;
  hope: number;
  gold: { handfuls: number; bags: number; chests: number };
  inventory: string[];
  background: { question: string; answer: string }[];
  connections: string;
  notes: string;
  /** One entry per level gained (level 2 onward). Missing on characters made before level-up existed. */
  levelUps?: LevelUp[];
  /** Hidden, Restrained, Vulnerable or custom conditions. */
  conditions?: string[];
  /** Crossed-out Hope slots from Avoid Death. */
  scars?: number;
  unconscious?: boolean;
  dead?: boolean;
  /** Domain cards in the loadout (max 5); the rest of your cards are in the vault. */
  loadoutIds?: string[];
  /** Druid: the beastform you're in, if any. */
  beastformId?: string | null;
  /** Beastbound Ranger companion. */
  companion?: import('./play.ts').Companion;
};

export type Advancement =
  | { kind: 'traits'; traits: [TraitId, TraitId] }
  | { kind: 'hp' }
  | { kind: 'stress' }
  | { kind: 'experiences'; names: [string, string] }
  | { kind: 'domainCard'; cardId: string }
  | { kind: 'evasion' }
  | { kind: 'subclass' }
  /** Takes both advancement picks. */
  | { kind: 'proficiency' }
  /** Takes both advancement picks. */
  | { kind: 'multiclass'; classId: string; domain: string; subclassId: string };

export type LevelUp = {
  level: number;
  /** Experience gained from the tier achievement at levels 2, 5 and 8. */
  newExperience?: string;
  /** Two picks, or one pick that costs both (proficiency, multiclass). */
  advancements: Advancement[];
  /** The domain card every level-up grants. */
  domainCardId: string;
};

/** Homebrew uses the same shapes as SRD content, keyed by collection. */
export type HomebrewKind = keyof Srd;
