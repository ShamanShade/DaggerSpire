import { FRAMES } from './srd.ts';

/**
 * Session zero: the campaign frame (SRD "Campaign Frames") plus safety tools and table expectations,
 * built by the GM and published to players, who answer the questions and add their own lines & veils.
 */
export const S0_SECTIONS = [
  { key: 'pitch', label: 'Pitch', players: true, help: 'Read this to your players to introduce the campaign.' },
  { key: 'tone', label: 'Tone & feel', players: true, help: 'e.g. adventurous, dark, hopeful, whimsical, epic.' },
  { key: 'themes', label: 'Themes', players: true, help: 'e.g. found family, cost of power, nature vs. progress.' },
  { key: 'touchstones', label: 'Touchstones', players: true, help: 'Books, films, shows or games with a similar feel.' },
  { key: 'background', label: 'Background', players: true, help: 'What the world looks like as the campaign begins.' },
  { key: 'heritage', label: 'Communities, ancestries & classes', players: true, help: 'How each fits this setting; anything not available.' },
  { key: 'playerPrinciples', label: 'Player principles', players: true, help: 'What players should lean into.' },
  { key: 'gmPrinciples', label: 'GM principles', players: false, help: 'Guidance for you as GM.' },
  { key: 'distinctions', label: 'Distinctions', players: true, help: "What makes this setting unlike others." },
  { key: 'inciting', label: 'Inciting incident', players: false, help: 'How the campaign kicks off.' },
  { key: 'mechanics', label: 'Special mechanics', players: false, help: 'Rules unique to this campaign.' },
  { key: 'expectations', label: 'Table expectations', players: true, help: 'Schedule and session length, attendance, PvP, character death, phones, food.' },
] as const;
export type S0Key = (typeof S0_SECTIONS)[number]['key'];

export const SAFETY_TOOLS = ['X-card', 'Lines & veils', 'Open door', 'Stars & wishes', 'Check-ins', 'Script change'] as const;

export type SessionZero = {
  name: string;
  tagline: string;
  /** Campaign frame complexity: 1 = core rules, higher = more new mechanics. */
  complexity: number;
  sections: Partial<Record<S0Key, string>>;
  /** Which sections players can read; unset uses the section's default. */
  shown: Partial<Record<S0Key, boolean>>;
  questions: string[];
  /** Lines: never in the game. Veils: happen off-screen. */
  lines: string[];
  veils: string[];
  tools: string[];
  published: boolean;
};

/** A player's own answers, saved in their 'session0' doc in the campaign. */
export type SessionZeroAnswers = { answers: Record<string, string>; lines: string[]; veils: string[]; concept: string; ready: boolean };

export const blankSessionZero = (name = ''): SessionZero => ({ name, tagline: '', complexity: 1, sections: {}, shown: {}, questions: [], lines: [], veils: [], tools: ['X-card', 'Lines & veils'], published: false });

export const isShown = (s: SessionZero, key: S0Key) => s.shown[key] ?? S0_SECTIONS.find((x) => x.key === key)!.players;

/** What players receive: only the sections marked for players. GM-only sections never leave the GM's copy. */
export function sessionZeroForPlayers(s: SessionZero): SessionZero {
  const sections: SessionZero['sections'] = {};
  for (const { key } of S0_SECTIONS) if (isShown(s, key) && s.sections[key]) sections[key] = s.sections[key];
  return { ...s, sections, shown: {} };
}

/** Start from one of the SRD's campaign frames. */
export function fromFrame(id: string): SessionZero {
  const f = FRAMES.find((x) => x.id === id);
  if (!f) throw new Error(`Unknown campaign frame: ${id}`);
  return { ...blankSessionZero(f.name), tagline: f.tagline, complexity: f.complexity, sections: { ...f.sections }, questions: [...f.questions] };
}

/** Lines & veils from the GM plus every player's answers, merged without names. */
export function tableSafety(s: SessionZero, answers: SessionZeroAnswers[]) {
  const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];
  return { lines: uniq([...s.lines, ...answers.flatMap((a) => a.lines ?? [])]), veils: uniq([...s.veils, ...answers.flatMap((a) => a.veils ?? [])]) };
}
