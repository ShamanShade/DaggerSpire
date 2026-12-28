/**
 * Finds the people, places, groups and things named in a story and guesses which category each belongs to.
 * shortcut: goes by capital letters and nearby words, so unnamed things ("the old smith") are missed; the AI button covers those.
 */
export const ELEMENT_KINDS = { npc: 'People', location: 'Places', faction: 'Factions', quest: 'Quests', event: 'Events', item: 'Items', lore: 'Lore' } as const;
export type ElementKind = keyof typeof ELEMENT_KINDS;
export type StoryElement = { name: string; kind: ElementKind; /** The first sentence naming it. */ context: string };
export type KnownElement = { name: string; kind: string };

const words = (s: string) => new Set(s.split(/\s+/));
const TITLES = words('King Queen Prince Princess Lord Lady Sir Dame Duke Duchess Baron Baroness Count Countess Emperor Empress Captain Commander General Sergeant Father Mother Brother Sister Master Mistress Doctor Dr Mr Mrs Ms Professor Elder Chief Bishop Saint Uncle Aunt Grandmother Grandfather Old');
const HEADS: Record<Exclude<ElementKind, 'npc' | 'lore'>, Set<string>> = {
  location: words('Kingdom Realm Empire City Town Village Hamlet Forest Woods Wood Grove River Lake Sea Ocean Bay Harbor Harbour Port Island Isle Isles Mountain Mountains Mount Peak Hill Hills Valley Vale Desert Plains Swamp Marsh Cave Cavern Caverns Castle Keep Fort Fortress Tower Palace Citadel Temple Shrine Cathedral Abbey Monastery Inn Tavern Market Square Street Road Bridge Gate Gates Dungeon Ruins Crypt Tomb Mine Mines Library Academy Manor Hall Wastes Cliffs Falls Pass'),
  faction: words('Guild Order Brotherhood Sisterhood Clan Tribe Church Cult Coven Council Army Legion Company Guard Guards Knights Circle Syndicate Alliance League House Court Watch Rebellion Covenant'),
  quest: words('Quest Mission Hunt Trial Trials'),
  event: words('War Battle Siege Festival Feast Massacre Plague Coronation Tournament Ceremony Treaty Uprising'),
  item: words('Sword Blade Dagger Axe Bow Spear Shield Staff Wand Amulet Ring Crown Orb Tome Book Scroll Map Key Gem Stone Crystal Necklace Pendant Armor Cloak Chalice Horn Mask Potion Relic'),
};
/** Capitalised only because they start a sentence, or never names by themselves. */
const COMMON = words(
  'A An The I I’m I’ll I’ve I’d He She It It’s They We You His Her Hers Its Their Our Your My Me Him Them Us This That These Those There Here Who What When Where Why How Which While ' +
  'And But Or Nor So Yet If Then Than As At By For From In Into Of Off On Onto Out Over To Under Up With Without Within Through Toward Towards Upon Until Till Since After Before Behind Beneath Beside Between Beyond Above Below Across Against Along Among Around Inside Outside Near During Despite Because Although Though Once Unless ' +
  'No Not Yes Now Never Always Often Soon Later Finally Suddenly Meanwhile Eventually Instead Perhaps Maybe Still Just Only Even Also Again Today Tonight Tomorrow Yesterday One Two Three Four Five Six Seven Eight Nine Ten First Second Third Last Next Another Other Each Every Everyone Everything Someone Something Nobody Nothing All Any Some Many Most Few Both Either Neither ' +
  'Is Are Was Were Be Been Has Have Had Do Does Did Can Could Will Would Shall Should May Might Must Let Go Come Look Listen Wait Stop Run Help Please Thank Thanks Hello Welcome Goodbye Oh Ah Well Okay ' +
  'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April June July August September October November December ' +
  'GM DM NPC NPCs PC PCs HP Chapter Act Scene Part Session Party Players Player',
);
const SPEAKS = '(?:said|says|asked|asks|replied|replies|whispered|whispers|shouted|shouts|answered|muttered|laughed|laughs|smiled|smiles|nodded|nods|sighed|cried|told|tells|walked|walks|ran|runs|looked|looks|turned|turns|stood|stands|knelt|drew|grabbed|grinned|frowned|died|wants|wanted|knew|knows|thought|thinks|felt|feels|gave|gives|took|takes)';
const ACTS = '(?:sends|sent|goes|went|finds|found|meets|met|attacks|attacked|offers|offered|explains|explained|has|had|is|was|works|worked|lives|lived)';
const NAME = /\p{Lu}[\p{L}\p{M}’-]*(?:[ \t]+(?:(?:of|de|la|du|von|van)[ \t]+)?(?:the[ \t]+(?=\p{Lu}))?\p{Lu}[\p{L}\p{M}’-]*)*/gu;

const titleless = (n: string) => {
  const w = n.replace(/^The /, '').split(' ');
  while (w.length > 1 && TITLES.has(w[0])) w.shift();
  return w.join(' ');
};
/** Whether `short` is just another way to say `long`: "Mara" for "Queen Mara Vale", "Wisteria" for "Kingdom of Wisteria". */
const shortFor = (short: string, long: string, longKind: string) => {
  const s = titleless(short), l = titleless(long);
  if (s === l) return true;
  if (longKind === 'npc' || longKind === 'character') return l.split(/ of /)[0].split(' ').includes(s);
  return longKind === 'location' && l.split(/ of (?:the )?/)[1] === s;
};

function headKind(name: string): ElementKind | null {
  const main = name.split(' of ')[0].split(' ');
  if (TITLES.has(main[0]) || TITLES.has(main.at(-1)!)) return 'npc';
  for (const w of [main.at(-1)!, main[0]]) for (const [kind, set] of Object.entries(HEADS)) if (set.has(w)) return kind as ElementKind;
  return null;
}

export function findStoryElements(text: string, known: KnownElement[] = []): { found: StoryElement[]; mentioned: KnownElement[] } {
  const src = text.replace(/['‘]/g, '’');
  const sentences = src.split(/\n+|(?<=[.!?…]["”’)]*)(?<!\b(?:Mr|Mrs|Ms|Dr|St)\.)\s+/).map((s) => s.trim()).filter(Boolean);
  type Seen = { count: number; sure: boolean; the: boolean; person: number; place: number; context: string };
  const seen = new Map<string, Seen>();
  for (const s of sentences) {
    for (const m of s.matchAll(NAME)) {
      let parts = m[0].split(/\s+/);
      let start = m.index;
      const drop = () => (start += parts[0].length + 1, parts.shift());
      let the = false;
      while (parts.length && (COMMON.has(parts[0]) || /^(of|the|de|la|du|von|van)$/.test(parts[0]))) the = /^the$/i.test(drop()!);
      const owns = /’s?$/.test(parts.at(-1) ?? '');
      const name = parts.join(' ').replace(/’s?$/, '').replace(/[-’]+$/, '');
      if (name.length < 2 || (name === name.toUpperCase() && name.length > 1) || COMMON.has(name) || TITLES.has(name)) continue;
      if (Object.values(HEADS).some((h) => h.has(name))) continue;
      const before = s.slice(0, start);
      const after = s.slice(m.index + m[0].length);
      const opens = !/[\p{L}\p{N},;]\s*$/u.test(before);
      const e = seen.get(name) ?? { count: 0, sure: false, the: false, person: 0, place: 0, context: s };
      e.count++;
      e.the ||= the || /\bthe $/i.test(before);
      if (new RegExp(`^,?\\s+(?:\\w+ly\\s+)?(?:${SPEAKS}|${ACTS})\\b`).test(after) || new RegExp(`\\b${SPEAKS}\\s+$`).test(before)) e.person += 2;
      if (owns) e.person++;
      if (/\b(?:in|into|near|at|toward|towards|through|outside|inside|reach|reached|entered|left|leave)\s+(?:the\s+)?$/i.test(before)) e.place += 2;
      if (/\b(?:gates?|walls?|streets?|city|town|village|people|outskirts|ruins|kingdom|land)\s+of\s+(?:the\s+)?$/i.test(before)) e.place += 2;
      if (/\b(?:to|from)\s+(?:the\s+)?$/i.test(before)) e.place++;
      e.sure ||= !opens || the || parts.length > 1 || e.person > 0;
      seen.set(name, e);
    }
  }
  const isWord = (n: string) => !n.includes(' ') && new RegExp(`(?<![\\p{L}’-])${n.toLowerCase()}(?![\\p{L}’-])`, 'u').test(src);
  let list = [...seen].filter(([n, e]) => (e.sure || e.count > 1) && !(isWord(n) && !e.person)).map(([name, e]) => ({
    name, ...e, kind: headKind(name) ?? (e.place > e.person ? 'location' : e.the && !e.person ? 'lore' : 'npc') as ElementKind,
  }));
  // "Mara" and "Queen Mara" are one person: keep the longest name.
  list = list.filter((a) => !list.some((b) => b.name.length > a.name.length && shortFor(a.name, b.name, b.kind)));

  const has = (n: string) => new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/['‘]/g, '’').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(src);
  const same = (e: { name: string; kind: string }, k: KnownElement) => {
    const n = k.name.replace(/['‘]/g, '’');
    return shortFor(e.name, n, k.kind) || shortFor(n, e.name, e.kind);
  };
  const mentioned = known.filter((k) => k.name.trim().length > 1 && (has(k.name.trim()) || [...seen.keys()].some((name) => shortFor(name, k.name.replace(/['‘]/g, '’'), k.kind))));
  return {
    found: list.filter((e) => !mentioned.some((k) => same(e, k))).map(({ name, kind, context }) => ({ name, kind, context })),
    mentioned,
  };
}
