// Adds the Daggerheart: Hope & Fear content that the SRD 2.0 made Public Game Content, read from the
// structured data of the Foundryborne Daggerheart system (github.com/Foundryborne/daggerheart), which
// marks each entry's source book and whether it is SRD content. Only entries marked
// source "Daggerheart: Hope & Fear" and srd: true are taken; no images or other assets.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SOURCE = 'Daggerheart: Hope & Fear';
const TRAITS = ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const RANGE = { melee: 'Melee', veryClose: 'Very Close', close: 'Close', far: 'Far', veryFar: 'Very Far', self: 'Self' };
const BURDEN = { oneHanded: 'One-Handed', twoHanded: 'Two-Handed' };

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : f.endsWith('.json') ? [p] : [];
  });
}

/** Foundry rich text (HTML with enrichers) to the markdown the app renders. */
export function toMd(html = '', selfName = 'it') {
  return (html ?? '')
    .replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/\[\[\/fr\]\]/g, '') // a "roll Fear" button in Foundry
    .replace(/@\w+\[@name\](\{[^}]*\})?/g, selfName)
    .replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, '$1')
    .replace(/@\w+\[([^\]|]*)[^\]]*\]/g, '$1')
    .replace(/\[\[\/\w+\s+([^\]]*?)\]\](\{([^}]*)\})?/g, (_, roll, __, label) => label || roll.replace(/\s.*$/, ''))
    .replace(/<\s*(strong|b)\s*>([\s\S]*?)<\/\s*\1\s*>/gi, '**$2**')
    .replace(/<\s*(em|i)\s*>([\s\S]*?)<\/\s*\1\s*>/gi, '_$2_')
    .replace(/<li[^>]*>\s*(<p[^>]*>)?/gi, '\n- ')
    .replace(/<\/p>\s*<\/li>|<\/li>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>|<\/h\d>|<\/ul>|<\/ol>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\u2212/g, '-') // typographic minus, so "-1 to Evasion" is recognised by equipmentMods
    .replace(/\*\*\s*\*\*/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function addHopeAndFear(data, foundryDir, slug) {
  const packs = join(foundryDir, 'src/packs');
  const lang = JSON.parse(readFileSync(join(foundryDir, 'lang/en.json'), 'utf8')).DAGGERHEART;
  const docs = walk(packs).map((f) => JSON.parse(readFileSync(f, 'utf8'))).filter((d) => d && d._id);
  const byId = new Map(docs.map((d) => [d._id, d]));
  const ref = (uuid) => byId.get(String(uuid ?? '').split('.').pop());
  const hf = docs.filter((d) => d.system?.attribution?.source === SOURCE && d.system?.attribution?.srd === true);
  const ofType = (t) => hf.filter((d) => d.type === t).sort((a, b) => a.name.localeCompare(b.name));
  const feature = (d, owner) => d && { name: d.name, ...(d.system?.featureForm ? { kind: cap(d.system.featureForm) } : {}), text: toMd(d.system?.description, owner) };
  const features = (list, owner) => (list ?? []).map((x) => feature(ref(typeof x === 'string' ? x : x.item), owner)).filter(Boolean);
  const md = (fs) => fs.map((f) => `**_${f.name}${f.kind ? ` - ${f.kind}` : ''}:_** ${f.text}`).join('\n\n');
  const RANGES = ['melee', 'veryClose', 'close', 'far', 'veryFar'];
  // Feature text can look values up from the item itself (e.g. Versatile's alternate trait/range/damage).
  const lookup = (item, path, opts) => {
    let v = path.split('.').reduce((o, k) => o?.[k], { item: item.system }); // Foundry's @item means the item's system data
    if (v && typeof v === 'object' && 'dice' in v) return `${dice({ ...v, multiplier: 'flat', flatMultiplier: 1 }).replace(/^1d/, 'd')} ${dmgType(v.type)}`;
    const adj = Number(opts.match(/adjustment:(-?\d+)/)?.[1] ?? 0);
    if (/type:range/.test(opts)) v = RANGE[RANGES[Math.min(RANGES.length - 1, RANGES.indexOf(v) + adj)]] ?? v;
    return typeof v === 'string' ? cap(v) : String(v ?? '');
  };
  const itemFeature = (item, table) => {
    const list = Object.keys(item.system.itemFeatures ?? {}).map((k) => table[k]).filter(Boolean);
    if (!list.length) return null;
    const text = list
      .map((x) => x.description)
      .filter(Boolean)
      .join(' ')
      .replace(/@Resolve\[([^\]|]*)[^\]]*\](?:\{([^}]*)\})?/g, (_, expr, label) => {
        const value = expr.replace(/@item\.itemFeatures\.(\w+)\.config\.value/, (__, k) => item.system.itemFeatures[k]?.config?.value ?? '@item.tier').replace('@item.tier', item.system.tier);
        const sum = value.split('+').reduce((n, x) => n + Number(x), 0);
        return Number.isNaN(sum) ? label : `${sum >= 0 ? '+' : ''}${sum}`;
      })
      .replace(/@Lookup\[@(item\.[\w.]+)([^\]]*)\](\{[^}]*\})?/g, (_, path, opts) => lookup(item, path, opts))
      .replace(/\u2212/g, '-');
    return { name: list.map((x) => x.name).join(', '), text };
  };
  const dice = (v) => {
    if (!v) return '';
    if (v.multiplier === 'flat' && v.flatMultiplier === 0) return String(v.bonus ?? 0); // zero dice = flat damage
    const n = v.multiplier === 'flat' ? v.flatMultiplier ?? 1 : '';
    const base = v.dice ? `${n === 1 && v.multiplier === 'flat' ? '1' : n}${v.dice}` : '';
    return base ? `${base}${v.bonus ? `${v.bonus > 0 ? '+' : ''}${v.bonus}` : ''}` : String(v.bonus ?? 0);
  };
  const dmgType = (types) => (types ?? []).map((t) => (t === 'magical' ? 'mag' : 'phy')).join('/') || 'phy';
  const src = { source: 'Hope & Fear' };

  // Entries keep the SRD's id style (slug of the name); a clash with an existing entry gets "-hf".
  const added = {};
  const add = (col, entry) => {
    if (data[col].some((x) => x.id === entry.id)) entry.id += '-hf';
    data[col].push(entry);
    added[col] = (added[col] ?? 0) + 1;
  };

  // Dread and any other new domains.
  for (const id of new Set(ofType('domainCard').map((c) => c.system.domain))) {
    if (!data.domains.some((d) => d.id === id)) add('domains', { id, name: lang.GENERAL?.Domain?.[id]?.label ?? cap(id), description: lang.GENERAL?.Domain?.[id]?.description ?? '', ...src });
  }
  for (const c of ofType('domainCard'))
    add('abilities', { id: slug(c.name), name: c.name, level: c.system.level, domain: c.system.domain, type: cap(c.system.type ?? 'ability'), recallCost: c.system.recallCost ?? 0, text: toMd(c.system.description), ...src });

  const classIds = new Map();
  for (const c of ofType('class')) {
    const s = c.system;
    const fs = (s.features ?? []).map((f) => ({ type: f.type, f: feature(ref(f.item), c.name) })).filter((x) => x.f);
    const classFeatures = fs.filter((x) => x.type !== 'hope').map((x) => x.f);
    const entry = {
      id: slug(c.name),
      name: c.name,
      description: toMd(s.description),
      domains: s.domains,
      evasion: s.evasion,
      hp: s.hitPoints,
      classItems: (s.inventory?.choiceB ?? []).map((u) => ref(u)?.name).filter(Boolean),
      suggestedTraits: s.characterGuide?.suggestedTraits ? TRAITS.map((t) => s.characterGuide.suggestedTraits[t] ?? 0) : undefined,
      suggested: {
        primary: ref(s.characterGuide?.suggestedPrimaryWeapon)?.name,
        secondary: ref(s.characterGuide?.suggestedSecondaryWeapon)?.name,
        armor: ref(s.characterGuide?.suggestedArmor)?.name,
      },
      hopeFeature: fs.find((x) => x.type === 'hope')?.f,
      classFeatures,
      classFeaturesText: md(classFeatures),
      subclasses: [],
      backgroundQuestions: s.backgroundQuestions ?? [],
      connections: s.connections ?? [],
      ...src,
    };
    entry.body = [entry.description, entry.hopeFeature && md([{ ...entry.hopeFeature, name: `Hope feature: ${entry.hopeFeature.name}` }]), entry.classFeaturesText].filter(Boolean).join('\n\n');
    add('classes', entry);
    classIds.set(c._id, entry.id);
  }

  for (const c of ofType('subclass')) {
    const s = c.system;
    const by = (t) => features(s.features?.filter((f) => f.type === t), c.name);
    const classId = classIds.get(String(s.linkedClass ?? '').split('.').pop()) ?? data.classes.find((k) => k.id === slug(ref(s.linkedClass)?.name ?? ''))?.id;
    const entry = { id: slug(c.name), name: c.name, classId, description: toMd(s.description), spellcastTrait: s.spellcastingTrait || null, foundation: by('foundation'), specialization: by('specialization'), mastery: by('mastery'), ...src };
    entry.body = [entry.description, '### Foundation', md(entry.foundation), '### Specialization', md(entry.specialization), '### Mastery', md(entry.mastery)].join('\n\n');
    add('subclasses', entry);
    data.classes.find((k) => k.id === classId)?.subclasses.push(entry.id);
  }

  for (const [type, col] of [['ancestry', 'ancestries'], ['community', 'communities']])
    for (const c of ofType(type)) {
      const fs = features(c.system.features, c.name);
      const description = toMd(c.system.description);
      add(col, { id: slug(c.name), name: c.name, description, features: fs, body: [description, md(fs)].join('\n\n'), ...src });
    }

  data.transformations ??= [];
  for (const c of ofType('transformation')) {
    const fs = features(c.system.features, c.name);
    const description = toMd(c.system.description);
    const questions = toMd(c.system.questions);
    add('transformations', { id: slug(c.name), name: c.name, description, features: fs, questions, body: [description, md(fs), questions && `### Questions\n\n${questions}`].filter(Boolean).join('\n\n'), ...src });
  }

  for (const c of ofType('weapon')) {
    const a = c.system.attack;
    const type = dmgType(a?.damage?.main?.type);
    add('weapons', {
      id: slug(c.name),
      name: c.name,
      tier: c.system.tier,
      category: c.system.secondary ? 'Secondary' : 'Primary',
      damageType: type.startsWith('mag') ? 'mag' : 'phy',
      trait: cap(a?.roll?.trait ?? 'strength'),
      range: RANGE[a?.range] ?? cap(a?.range ?? 'melee'),
      damage: `${dice({ ...a?.damage?.main?.value, multiplier: 'flat', flatMultiplier: 1 }).replace(/^1d/, 'd')} ${type}`,
      burden: BURDEN[c.system.burden] ?? 'One-Handed',
      feature: itemFeature(c, lang.CONFIG.WeaponFeature),
      ...src,
    });
  }
  for (const c of ofType('armor'))
    add('armor', {
      id: slug(c.name),
      name: c.name,
      tier: c.system.tier,
      thresholds: [c.system.baseThresholds.major, c.system.baseThresholds.severe],
      score: c.system.armor?.max ?? 0,
      feature: itemFeature(c, lang.CONFIG.ArmorFeature),
      ...src,
    });
  for (const [type, col] of [['loot', 'items'], ['consumable', 'consumables']]) for (const c of ofType(type)) add(col, { id: slug(c.name), name: c.name, text: toMd(c.system.description), ...src });

  for (const c of ofType('adversary')) {
    const s = c.system;
    const a = s.attack ?? {};
    const fs = (c.items ?? []).filter((i) => i.type === 'feature').map((i) => feature(i, c.name));
    const horde = { '@system.typeData.hordeDamage': `**${s.typeData?.hordeDamage}**`, '@system.attackDamageType': a.damage?.main?.type?.includes('magical') ? 'magic' : 'physical' };
    for (const f of fs) f.text = f.text.replace(/@system\.[\w.]+/g, (path) => horde[path] ?? path);
    const description = toMd(s.description);
    const exp = Object.values(s.experiences ?? {}).map((e) => `${e.name} ${e.value >= 0 ? '+' : ''}${e.value}`).join(', ');
    const th = s.damageThresholds ?? {};
    add('adversaries', {
      id: slug(c.name),
      name: c.name,
      tier: s.tier,
      type: cap(s.type),
      description,
      motives: s.motivesAndTactics,
      difficulty: s.difficulty,
      thresholds: th.major ? `${th.major}/${th.severe}` : 'None',
      hp: s.resources?.hitPoints?.max ?? 1,
      stress: s.resources?.stress?.max ?? 0,
      attack: {
        bonus: `${(a.roll?.bonus ?? 0) >= 0 ? '+' : ''}${a.roll?.bonus ?? 0}`,
        name: a.name ?? 'Attack',
        range: RANGE[a.range] ?? cap(a.range ?? 'melee'),
        damage: `${dice(a.damage?.main?.value)} ${dmgType(a.damage?.main?.type)}`,
      },
      experience: exp || null,
      features: fs,
      body: [description, md(fs)].join('\n\n'),
      ...src,
    });
  }

  for (const c of ofType('environment')) {
    const s = c.system;
    const fs = (c.items ?? []).filter((i) => i.type === 'feature').map((i) => feature(i, 'environment'));
    const potential = Object.values(s.potentialAdversaries ?? {})
      .map((g) => `${g.label} (${(g.adversaries ?? []).map((u) => ref(u)?.name).filter(Boolean).join(', ')})`)
      .join(', ');
    const description = toMd(s.description);
    add('environments', {
      id: slug(c.name),
      name: c.name,
      tier: s.tier,
      type: cap(s.type),
      description,
      impulses: s.impulses,
      difficulty: String(s.difficulty ?? ''),
      potentialAdversaries: potential || null,
      features: fs,
      body: [description, md(fs)].join('\n\n'),
      ...src,
    });
  }
  return added;
}
