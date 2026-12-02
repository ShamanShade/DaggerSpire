// Converts the Daggerheart SRD markdown (github.com/seansbox/daggerheart-srd) into src/srd.ts, and, given a
// Foundryborne checkout, adds the Hope & Fear content that SRD 2.0 made public (see hope-and-fear.mjs).
// Usage: node packages/core/scripts/build-srd.mjs [path-to-srd-checkout] [path-to-foundryborne-checkout]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = process.argv[2] ?? '/tmp/srd-src';
const out = join(dirname(fileURLToPath(import.meta.url)), '../src/srd.ts');

const files = (dir) =>
  readdirSync(join(src, dir))
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => readFileSync(join(src, dir, f), 'utf8').replace(/\r|\uFEFF/g, ''));

const id = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const title = (md) => {
  const t = md.match(/^# (.+)$/m)[1].trim();
  return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : t;
};
const body = (md) => md.replace(/^# .+\n+/, '').trim();
const field = (md, key) => md.match(new RegExp(`\\*\\*${key}:?\\*\\*:? ?-?:? *([^|\\n]+)`))?.[1].trim();
const num = (s) => (s == null ? undefined : Number(s.match(/-?\d+/)?.[0]));
const section = (md, heading) => {
  const m = md.match(new RegExp(`^###? ${heading}\\n([\\s\\S]*?)(?=^##? |^### |(?![\\s\\S]))`, 'm'));
  return m?.[1].trim();
};
const strip = (s) => s.replace(/\*\*|_/g, '').trim();
// "**_Name - Kind:_** text" or "**_Name:_** text"
const features = (md = '') =>
  [...md.matchAll(/^\*\*_(.+?):_\*\* ?([\s\S]*?)(?=^\*\*_|^#|(?![\s\S]))/gm)].map(([, head, text]) => {
    const [name, kind] = head.split(/ - (?=Passive|Action|Reaction|Evolution)/);
    return { name: name.trim(), ...(kind ? { kind } : {}), text: text.trim() };
  });
const bullets = (md = '') => [...md.matchAll(/^- (.+)$/gm)].map((m) => m[1].trim());

const classes = files('classes').map((md) => {
  const name = title(md);
  return {
    id: id(name),
    name,
    description: md.split('\n---')[0].replace(/^# .+\n+/, '').trim(),
    domains: [...field(md, 'DOMAINS -').matchAll(/\[(\w+)\]/g)].map((m) => id(m[1])),
    evasion: num(field(md, 'STARTING EVASION -')),
    hp: num(field(md, 'STARTING HIT POINTS -')),
    classItems: field(md, 'CLASS ITEMS -').split(/ or /i).map((s) => s.trim()),
    suggestedTraits: field(md, 'SUGGESTED TRAITS -')?.split(',').map((s) => Number(s.trim())),
    suggested: {
      primary: field(md, 'SUGGESTED PRIMARY -'),
      secondary: field(md, 'SUGGESTED SECONDARY -'),
      armor: field(md, 'SUGGESTED ARMOR -'),
    },
    hopeFeature: features(section(md, 'HOPE FEATURE'))[0],
    classFeatures: features(section(md, 'CLASS FEATURES?')),
    classFeaturesText: section(md, 'CLASS FEATURES?'),
    subclasses: [...section(md, 'SUBCLASSES').matchAll(/\[([^\]]+)\]/g)].map((m) => id(m[1])),
    backgroundQuestions: bullets(section(md, 'BACKGROUND QUESTIONS')),
    connections: bullets(section(md, 'CONNECTIONS')),
    body: body(md),
  };
});

const classOfSub = Object.fromEntries(classes.flatMap((c) => c.subclasses.map((s) => [s, c.id])));
const subclasses = files('subclasses').map((md) => {
  const name = title(md);
  const trait = section(md, 'SPELLCAST TRAIT');
  return {
    id: id(name),
    name,
    classId: classOfSub[id(name)],
    description: body(md).split('\n')[0],
    spellcastTrait: trait ? id(trait) : null,
    foundation: features(section(md, 'FOUNDATION FEATURES?')),
    specialization: features(section(md, 'SPECIALIZATION FEATURES?')),
    mastery: features(section(md, 'MASTERY FEATURES?')),
    body: body(md),
  };
});

const heritage = (dir) =>
  files(dir).map((md) => {
    const name = title(md);
    const feats = features(section(md, '(?:ANCESTRY|COMMUNITY) FEATURES?'));
    return { id: id(name), name, description: body(md).split(/\n###/)[0].trim(), features: feats, body: body(md) };
  });

const domains = files('domains').map((md) => {
  const name = title(md);
  return { id: id(name), name, description: body(md).split('\n###')[0].trim() };
});

const abilities = files('abilities').map((md) => {
  const name = title(md);
  const m = md.match(/\*\*_Level (\d+)_\*\* _(\w+) (\w+)\._ \*\*_Recall Cost_\*\* _(\d+)\._/);
  return {
    id: id(name),
    name,
    level: Number(m[1]),
    domain: id(m[2]),
    type: m[3],
    recallCost: Number(m[4]),
    text: md.split(m[0])[1].trim(),
  };
});

const tierLine = (md) => md.match(/^\*\*_Tier (\d+)_?\*\*_? ?(.*)$/m);
const weapons = files('weapons').map((md) => {
  const name = title(md);
  const t = tierLine(md);
  return {
    id: id(name),
    name,
    tier: Number(t[1]),
    category: /Secondary/.test(t[2]) ? 'Secondary' : 'Primary',
    damageType: /Magic/.test(t[2]) ? 'mag' : 'phy',
    trait: field(md, 'Trait'),
    range: field(md, 'Range'),
    damage: field(md, 'Damage'),
    burden: field(md, 'Burden'),
    feature: features(section(md, 'FEATURE'))[0] ?? null,
  };
});

const armor = files('armor').map((md) => {
  const name = title(md);
  const [major, severe] = field(md, 'Base Thresholds').split('/').map((s) => Number(s.trim()));
  return {
    id: id(name),
    name,
    tier: Number(tierLine(md)[1]),
    thresholds: [major, severe],
    score: num(field(md, 'Base Score')),
    feature: features(section(md, 'FEATURE'))[0] ?? null,
  };
});

const adversaries = files('adversaries').map((md) => {
  const name = title(md);
  const head = md.match(/^\*\*_Tier (\d+) ([^._]+?)\.?_\*\* ?_?(.*?)_?$/m);
  const stats = md.match(/\*\*Difficulty:\*\* (\d+) \| \*\*Thresholds:\*\* ([^|]+) \| \*\*HP:\*\* (\d+) \| \*\*Stress:\*\* (\d+)/);
  const atk = md.match(/\*\*ATK:\*\* ([^|]+) \| \*\*([^:]+):\*\* ([^|]+) \| (.+)/);
  return {
    id: id(name),
    name,
    tier: Number(head[1]),
    type: head[2].trim(),
    description: head[3].trim(),
    motives: field(md, 'Motives & Tactics'),
    difficulty: Number(stats[1]),
    thresholds: stats[2].trim(),
    hp: Number(stats[3]),
    stress: Number(stats[4]),
    attack: { bonus: atk[1].trim(), name: atk[2].trim(), range: atk[3].trim(), damage: atk[4].trim() },
    experience: field(md, 'Experience') ?? null,
    features: features(section(md, 'FEATURES')),
    body: body(md),
  };
});

const environments = files('environments').map((md) => {
  const name = title(md);
  const head = md.match(/^\*\*_Tier (\d+) ([^._]+?)\.?_\*\* ?_?(.*?)_?$/m);
  return {
    id: id(name),
    name,
    tier: Number(head[1]),
    type: head[2].trim(),
    description: head[3].trim(),
    impulses: field(md, 'Impulses'),
    difficulty: field(md, 'Difficulty'),
    potentialAdversaries: field(md, 'Potential Adversaries') ?? null,
    features: features(section(md, 'FEATURES')),
    body: body(md),
  };
});

const simple = (dir) =>
  files(dir).map((md) => {
    const name = title(md);
    return { id: id(name), name, text: body(md).replace(/^\*\*_\w+_\*\*\n+/, '').trim() };
  });

const beastforms = files('beastforms').map((md) => {
  const name = title(md);
  return { id: id(name), name, tier: Number(tierLine(md)[1]), body: body(md) };
});

const data = {
  classes,
  subclasses,
  ancestries: heritage('ancestries'),
  communities: heritage('communities'),
  domains,
  abilities,
  weapons,
  armor,
  adversaries,
  environments,
  items: simple('items'),
  consumables: simple('consumables'),
  beastforms,
  transformations: [],
};

// Fail loudly if the source format drifted.
for (const c of classes) if (!c.evasion || !c.hp || c.domains.length !== 2 || c.subclasses.length !== 2) throw new Error(`class ${c.name}`);
for (const s of subclasses) if (!s.classId || !s.foundation.length) throw new Error(`subclass ${s.name}`);
for (const a of data.ancestries) if (a.features.length !== 2) throw new Error(`ancestry ${a.name}`);
for (const w of weapons) if (!w.trait || !w.range || !w.damage || !w.burden) throw new Error(`weapon ${w.name}`);

if (process.argv[3]) {
  const { addHopeAndFear } = await import('./hope-and-fear.mjs');
  console.log('Hope & Fear:', JSON.stringify(addHopeAndFear(data, process.argv[3], id)));
}
for (const s of data.subclasses) if (!data.classes.some((c) => c.id === s.classId)) throw new Error(`subclass without class: ${s.name}`);
for (const w of data.weapons) if (!/^\d*d\d+([+-]\d+)? (phy|mag)/.test(w.damage)) throw new Error(`weapon damage ${w.name}: ${w.damage}`);

writeFileSync(
  out,
  `// GENERATED by scripts/build-srd.mjs — do not edit.\n` +
    `// Includes materials from the Daggerheart System Reference Document 1.0 and 2.0, © Critical Role, LLC,\n` +
    `// under the Darrington Press Community Gaming License (DPCGL). https://www.daggerheart.com/\n` +
    `import type { Srd } from './types.ts';\n\nexport const SRD: Srd = ${JSON.stringify(data)};\n`,
);
console.log(Object.entries(data).map(([k, v]) => `${k}: ${v.length}`).join(', '));
