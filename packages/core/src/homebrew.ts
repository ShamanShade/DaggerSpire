import { SRD } from './srd.ts';
import { TRAITS, type Feature, type Srd } from './types.ts';

/**
 * Homebrew: entries people write in the same shapes as SRD content. One field list per collection drives
 * both the editor form and `normalize`, which coerces anything loaded (other players' data is untrusted)
 * into a safe, complete entry.
 */
export type HomebrewCollection = Exclude<keyof Srd, never>;
export type Field =
  | { key: string; label: string; type: 'text' | 'multiline'; required?: boolean; placeholder?: string }
  | { key: string; label: string; type: 'number'; min: number; max: number; default: number }
  | { key: string; label: string; type: 'select'; options: string[] | 'domains' | 'classes' | 'traits'; optional?: boolean; default?: string }
  | { key: string; label: string; type: 'features'; min: number; max: number; kinds?: boolean }
  | { key: string; label: string; type: 'feature' }
  | { key: string; label: string; type: 'lines'; placeholder?: string };

const name: Field = { key: 'name', label: 'Name', type: 'text', required: true };
const description: Field = { key: 'description', label: 'Description', type: 'multiline' };
const tier: Field = { key: 'tier', label: 'Tier', type: 'number', min: 1, max: 4, default: 1 };
const RANGES = ['Melee', 'Very Close', 'Close', 'Far', 'Very Far'];

export const HOMEBREW_SCHEMA: Record<HomebrewCollection, { label: string; fields: Field[] }> = {
  ancestries: { label: 'Ancestry', fields: [name, description, { key: 'features', label: 'Ancestry features (first and second)', type: 'features', min: 2, max: 2 }] },
  communities: { label: 'Community', fields: [name, description, { key: 'features', label: 'Community feature', type: 'features', min: 1, max: 1 }] },
  classes: {
    label: 'Class',
    fields: [
      name,
      description,
      { key: 'domains.0', label: 'First domain', type: 'select', options: 'domains' },
      { key: 'domains.1', label: 'Second domain', type: 'select', options: 'domains' },
      { key: 'evasion', label: 'Starting Evasion', type: 'number', min: 1, max: 20, default: 10 },
      { key: 'hp', label: 'Starting Hit Points', type: 'number', min: 1, max: 12, default: 6 },
      { key: 'hopeFeature', label: 'Hope feature', type: 'feature' },
      { key: 'classFeatures', label: 'Class features', type: 'features', min: 1, max: 4 },
      { key: 'classItems', label: 'Class items (one per line)', type: 'lines' },
      { key: 'backgroundQuestions', label: 'Background questions (one per line)', type: 'lines' },
      { key: 'connections', label: 'Connection questions (one per line)', type: 'lines' },
    ],
  },
  subclasses: {
    label: 'Subclass',
    fields: [
      name,
      { key: 'classId', label: 'Class', type: 'select', options: 'classes' },
      { key: 'description', label: 'Description', type: 'text', placeholder: 'Play the … if you want to …' },
      { key: 'spellcastTrait', label: 'Spellcast trait', type: 'select', options: 'traits', optional: true },
      { key: 'foundation', label: 'Foundation features', type: 'features', min: 1, max: 3 },
      { key: 'specialization', label: 'Specialization features', type: 'features', min: 0, max: 3 },
      { key: 'mastery', label: 'Mastery features', type: 'features', min: 0, max: 3 },
    ],
  },
  domains: { label: 'Domain', fields: [name, description] },
  abilities: {
    label: 'Domain card',
    fields: [
      name,
      { key: 'domain', label: 'Domain', type: 'select', options: 'domains' },
      { key: 'level', label: 'Level', type: 'number', min: 1, max: 10, default: 1 },
      { key: 'type', label: 'Type', type: 'select', options: ['Ability', 'Spell', 'Grimoire'], default: 'Ability' },
      { key: 'recallCost', label: 'Recall cost', type: 'number', min: 0, max: 10, default: 1 },
      { key: 'text', label: 'Card text', type: 'multiline', required: true },
    ],
  },
  weapons: {
    label: 'Weapon',
    fields: [
      name,
      tier,
      { key: 'category', label: 'Category', type: 'select', options: ['Primary', 'Secondary'], default: 'Primary' },
      { key: 'trait', label: 'Trait', type: 'select', options: TRAITS.map((t) => t[0].toUpperCase() + t.slice(1)), default: 'Strength' },
      { key: 'range', label: 'Range', type: 'select', options: RANGES, default: 'Melee' },
      { key: 'damage', label: 'Damage dice', type: 'text', required: true, placeholder: 'd8+1' },
      { key: 'damageType', label: 'Damage type', type: 'select', options: ['phy', 'mag'], default: 'phy' },
      { key: 'burden', label: 'Burden', type: 'select', options: ['One-Handed', 'Two-Handed'], default: 'One-Handed' },
      { key: 'feature', label: 'Feature (optional)', type: 'feature' },
    ],
  },
  armor: {
    label: 'Armor',
    fields: [
      name,
      tier,
      { key: 'thresholds.0', label: 'Base Major threshold', type: 'number', min: 1, max: 60, default: 6 },
      { key: 'thresholds.1', label: 'Base Severe threshold', type: 'number', min: 2, max: 99, default: 13 },
      { key: 'score', label: 'Base Armor Score', type: 'number', min: 0, max: 12, default: 3 },
      { key: 'feature', label: 'Feature (optional)', type: 'feature' },
    ],
  },
  items: { label: 'Item', fields: [name, { key: 'text', label: 'Text', type: 'multiline', required: true }] },
  consumables: { label: 'Consumable', fields: [name, { key: 'text', label: 'Text', type: 'multiline', required: true }] },
  adversaries: {
    label: 'Adversary',
    fields: [
      name,
      tier,
      { key: 'type', label: 'Type', type: 'select', options: ['Bruiser', 'Horde', 'Leader', 'Minion', 'Ranged', 'Skulk', 'Social', 'Solo', 'Standard', 'Support'], default: 'Standard' },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'motives', label: 'Motives & tactics', type: 'text' },
      { key: 'difficulty', label: 'Difficulty', type: 'number', min: 1, max: 30, default: 12 },
      { key: 'thresholds', label: 'Thresholds', type: 'text', placeholder: '8/15' },
      { key: 'hp', label: 'HP', type: 'number', min: 1, max: 30, default: 5 },
      { key: 'stress', label: 'Stress', type: 'number', min: 0, max: 12, default: 3 },
      { key: 'attack.bonus', label: 'Attack bonus', type: 'text', placeholder: '+2' },
      { key: 'attack.name', label: 'Attack name', type: 'text', placeholder: 'Claws' },
      { key: 'attack.range', label: 'Attack range', type: 'select', options: RANGES, default: 'Melee' },
      { key: 'attack.damage', label: 'Attack damage', type: 'text', placeholder: '1d8+2 phy' },
      { key: 'experience', label: 'Experience', type: 'text', placeholder: 'Keen Senses +2' },
      { key: 'features', label: 'Features', type: 'features', min: 0, max: 8, kinds: true },
    ],
  },
  environments: {
    label: 'Environment',
    fields: [
      name,
      tier,
      { key: 'type', label: 'Type', type: 'select', options: ['Exploration', 'Social', 'Traversal', 'Event'], default: 'Exploration' },
      { key: 'description', label: 'Description', type: 'text' },
      { key: 'impulses', label: 'Impulses', type: 'text' },
      { key: 'difficulty', label: 'Difficulty', type: 'text', placeholder: '12' },
      { key: 'potentialAdversaries', label: 'Potential adversaries', type: 'text' },
      { key: 'features', label: 'Features', type: 'features', min: 0, max: 8, kinds: true },
    ],
  },
  transformations: {
    label: 'Transformation',
    fields: [name, description, { key: 'features', label: 'Features', type: 'features', min: 1, max: 4, kinds: true }, { key: 'questions', label: 'Questions', type: 'multiline' }],
  },
  beastforms: { label: 'Beastform', fields: [name, tier, { key: 'body', label: 'Rules text', type: 'multiline', required: true }] },
};

export const getPath = (o: any, path: string) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
export function setPath<T extends object>(o: T, path: string, value: unknown): T {
  const [k, ...rest] = path.split('.');
  const cur = (o as any)?.[k];
  const base = Array.isArray(cur) ? [...cur] : cur && typeof cur === 'object' ? { ...cur } : /^\d+$/.test(rest[0]) ? [] : {};
  const next = rest.length ? setPath(base, rest.join('.'), value) : value;
  return (Array.isArray(o) ? Object.assign([...o], { [k]: next }) : { ...o, [k]: next }) as T;
}

const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');
const feat = (v: any, kinds?: boolean): Feature | null => {
  const n = str(v?.name, 100).trim();
  const t = str(v?.text).trim();
  if (!n && !t) return null;
  return { name: n || 'Feature', text: t, ...(kinds && str(v?.kind, 20) ? { kind: str(v.kind, 20) } : {}) };
};
const md = (fs: Feature[]) => fs.map((f) => `**_${f.name}${f.kind ? ` - ${f.kind}` : ''}:_** ${f.text}`).join('\n\n');

/** A safe, complete entry from untrusted homebrew input. Throws only if the collection is unknown. */
export function normalize(collection: HomebrewCollection, raw: any, id: string, data: Srd = SRD): any {
  const schema = HOMEBREW_SCHEMA[collection];
  if (!schema) throw new Error(`Unknown homebrew collection: ${collection}`);
  let e: any = { id, homebrew: true };
  for (const f of schema.fields) {
    const v = getPath(raw, f.key);
    let out: unknown;
    if (f.type === 'text' || f.type === 'multiline') out = str(v, f.type === 'text' ? 300 : 4000);
    else if (f.type === 'number') out = Math.min(f.max, Math.max(f.min, Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Number(v)) : f.default));
    else if (f.type === 'select') {
      const opts = f.options === 'domains' ? data.domains.map((d) => d.id) : f.options === 'classes' ? data.classes.map((c) => c.id) : f.options === 'traits' ? [...TRAITS] : f.options;
      out = opts.includes(v as string) ? v : f.optional ? null : (f.default ?? opts[0]);
    } else if (f.type === 'features') out = (Array.isArray(v) ? v : []).slice(0, f.max).map((x) => feat(x, f.kinds)).filter(Boolean);
    else if (f.type === 'feature') out = feat(v);
    else if (f.type === 'lines') out = (Array.isArray(v) ? v : str(v).split('\n')).map((x) => str(x, 300).trim()).filter(Boolean).slice(0, 20);
    e = setPath(e, f.key, out);
  }
  e.name = str(e.name, 100).trim() || `Unnamed ${schema.label.toLowerCase()}`;

  // Fields the SRD shapes carry that the form doesn't ask for directly.
  if (collection === 'transformations') e.body = [e.description, md(e.features), e.questions && `### Questions\n\n${e.questions}`].filter(Boolean).join('\n\n');
  if (collection === 'ancestries' || collection === 'communities') {
    while (e.features.length < (collection === 'ancestries' ? 2 : 1)) e.features.push({ name: 'Feature', text: '' });
    e.body = [e.description, md(e.features)].filter(Boolean).join('\n\n');
  }
  if (collection === 'classes') {
    e.classFeaturesText = md(e.classFeatures);
    e.suggested = {};
    e.subclasses = [];
    e.body = [e.description, e.hopeFeature && md([{ ...e.hopeFeature, name: `Hope feature: ${e.hopeFeature.name}` }]), e.classFeaturesText].filter(Boolean).join('\n\n');
  }
  if (collection === 'subclasses') {
    if (!e.foundation.length) e.foundation.push({ name: 'Foundation', text: '' });
    e.body = [e.description, '### Foundation', md(e.foundation), e.specialization.length && '### Specialization', md(e.specialization), e.mastery.length && '### Mastery', md(e.mastery)]
      .filter(Boolean)
      .join('\n\n');
  }
  if (collection === 'weapons') e.damage = `${str(e.damage, 30).trim() || 'd6'} ${e.damageType}`;
  if (collection === 'adversaries') {
    e.attack.bonus ||= '+0';
    e.attack.name ||= 'Attack';
    e.attack.damage ||= '1d6 phy';
    e.thresholds ||= '—';
    e.experience ||= null;
    e.body = [e.description, md(e.features)].filter(Boolean).join('\n\n');
  }
  if (collection === 'environments') {
    e.potentialAdversaries ||= null;
    e.body = [e.description, md(e.features)].filter(Boolean).join('\n\n');
  }
  return e;
}

/** SRD plus homebrew entries (each `{collection, entry}` as stored), cleaned and cross-linked. */
export function buildContent(homebrew: { id: number | string; collection: string; entry: unknown }[], base: Srd = SRD): Srd {
  // Domains and classes first: other collections' selects validate against them.
  const order: HomebrewCollection[] = ['domains', 'classes', 'subclasses', 'ancestries', 'communities', 'abilities', 'weapons', 'armor', 'items', 'consumables', 'adversaries', 'environments', 'beastforms', 'transformations'];
  let data: Srd = { ...base };
  for (const col of order) {
    const extra = homebrew.filter((h) => h.collection === col).map((h) => normalize(col, h.entry, `hb-${h.id}`, data));
    if (extra.length) data = { ...data, [col]: [...(data[col] as unknown[]), ...extra] };
  }
  // Homebrew subclasses join their class's subclass list (SRD classes included).
  const subs = data.subclasses.filter((s: any) => s.homebrew);
  if (subs.length) data = { ...data, classes: data.classes.map((c) => ({ ...c, subclasses: [...c.subclasses, ...subs.filter((s) => s.classId === c.id).map((s) => s.id)] })) };
  return data;
}
