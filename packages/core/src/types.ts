export type Feature = { name: string; kind?: string; text: string };

export type ClassDef = {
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

export type SubclassDef = {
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

export type HeritageDef = { id: string; name: string; description: string; features: Feature[]; body: string };
export type DomainDef = { id: string; name: string; description: string };
export type AbilityDef = { id: string; name: string; level: number; domain: string; type: string; recallCost: number; text: string };
export type WeaponDef = {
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
export type ArmorDef = { id: string; name: string; tier: number; thresholds: [number, number]; score: number; feature: Feature | null };
export type AdversaryDef = {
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
export type EnvironmentDef = {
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
export type ItemDef = { id: string; name: string; text: string };
export type BeastformDef = { id: string; name: string; tier: number; body: string };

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
