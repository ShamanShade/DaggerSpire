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

// Campaign frames printed in the SRD (public game content), split into the session-zero sections.
const readme = readFileSync(join(src, 'README.md'), 'utf8').replace(/\r|\uFEFF/g, '');
const SECTION_OF = {
  'THE PITCH': 'pitch', 'TONE & FEEL': 'tone', THEMES: 'themes', TOUCHSTONES: 'touchstones', OVERVIEW: 'background',
  COMMUNITIES: 'heritage', ANCESTRIES: 'heritage', CLASSES: 'heritage', 'PLAYER PRINCIPLES': 'playerPrinciples', 'GM PRINCIPLES': 'gmPrinciples',
  DISTINCTIONS: 'distinctions', 'THE INCITING INCIDENT': 'inciting', 'CAMPAIGN MECHANICS': 'mechanics', 'SESSION ZERO QUESTIONS': 'questions',
};
const frames = [];
for (const m of readme.matchAll(/^### ([^\n]+)\n([\s\S]*?)(?=^### |^## )/gm)) {
  const text = m[2];
  const complexity = text.match(/\*\*COMPLEXITY RATING:\*\*\s*(\d+)/);
  if (!complexity) continue; // not a campaign frame
  const sections = {};
  let current = null;
  for (const line of text.split('\n')) {
    const h5 = line.match(/^##### (.+)$/);
    if (h5) {
      const key = SECTION_OF[h5[1].trim().toUpperCase()];
      if (key) current = key;
      // Sub-headings inside a section (e.g. "Havenites and the Serpent's Sickness") stay in it as headings.
      if (!key && current) sections[current] += `\n\n### ${h5[1].trim()}`;
      if (key && key === 'heritage' && sections.heritage) sections.heritage += `\n\n### ${cap(h5[1])}`;
      if (key === 'heritage' && !sections.heritage) sections.heritage = `### ${cap(h5[1])}`;
      continue;
    }
    if (current) sections[current] = ((sections[current] ?? '') + '\n' + line.replace(/^###### (.+)$/, '#### $1'));
  }
  // Drop the italic notes addressed to the GM ("Read this section to your players…"), quote marks, and whole-line italics.
  const NOTE = /^_(Read this|If your group|Keep the following|Use this information|You can use the prompt|The following mechanics|Ask any)[^\n]*_$/gm;
  const clean = (t) => (t ?? '').replace(/^> ?/gm, '').replace(NOTE, '').replace(/^_([^_\n]+)_$/gm, '$1').replace(/\n{3,}/g, '\n\n').trim();
  const questions = (sections.questions ?? '').split('\n').map((l) => l.replace(/^>\s*/, '').replace(/^_|_$/g, '').trim()).filter((l) => l.endsWith('?'));
  delete sections.questions;
  for (const k of Object.keys(sections)) sections[k] = clean(sections[k]);
  const name = m[1].trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  frames.push({ id: id(name), name, tagline: (text.match(/^_([^_\n]+)_$/m)?.[1] ?? '').trim(), complexity: Number(complexity[1]), sections, questions });
}
if (!frames.length || !frames[0].sections.pitch || frames[0].questions.length < 3) throw new Error('campaign frames not found in README');
function cap(s) { return s.trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase()); }

if (process.argv[3]) {
  const { addHopeAndFear } = await import('./hope-and-fear.mjs');
  console.log('Hope & Fear:', JSON.stringify(addHopeAndFear(data, process.argv[3], id)));
}
for (const s of data.subclasses) if (!data.classes.some((c) => c.id === s.classId)) throw new Error(`subclass without class: ${s.name}`);
for (const w of data.weapons) if (!/^\d*d\d+([+-]\d+)? (phy|mag)/.test(w.damage)) throw new Error(`weapon damage ${w.name}: ${w.damage}`);
const leftover = JSON.stringify(data).match(/@\w+[.[][^"]{0,60}/);
if (leftover) throw new Error(`unresolved Foundry text: ${leftover[0]}`);

writeFileSync(
  out,
  `// GENERATED by scripts/build-srd.mjs — do not edit.\n` +
    `// Includes materials from the Daggerheart System Reference Document 1.0 and 2.0, © Critical Role, LLC,\n` +
    `// under the Darrington Press Community Gaming License (DPCGL). https://www.daggerheart.com/\n` +
    `import type { Srd } from './types.ts';\n\nexport const SRD: Srd = ${JSON.stringify(data)};\n\n` +
    `/** Campaign frames printed in the SRD, split into session-zero sections. */\n` +
    `export const FRAMES: { id: string; name: string; tagline: string; complexity: number; sections: Record<string, string>; questions: string[] }[] = ${JSON.stringify(frames)};\n`,
);
console.log(Object.entries(data).map(([k, v]) => `${k}: ${v.length}`).join(', '));
