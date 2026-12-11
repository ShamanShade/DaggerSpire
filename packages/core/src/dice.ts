import { rollDuality, type DualityRoll, type Rng } from './rules.ts';
import { rollEffects } from './play.ts';

/** One term of a formula: NdS (optionally keep-highest/lowest) or a flat number. */
export type Term = { sign: 1 | -1; count: number; sides: number; keep?: { mode: 'h' | 'l'; n: number } } | { sign: 1 | -1; flat: number };
export type FormulaRoll = {
  kind: 'formula';
  formula: string;
  terms: { label: string; rolls: number[]; kept: number[]; value: number }[];
  total: number;
};

const die = (sides: number, rng: Rng) => 1 + Math.floor(rng() * sides);

/** Parses "2d6+1d4+3", "d20-1", "4d6kh3", "2d12kl1". Returns null when invalid. */
export function parseFormula(formula: string): Term[] | null {
  const s = formula.trim().replace(/\s*([+-])\s*/g, '$1').toLowerCase();
  if (!s || s.length > 80 || /\s/.test(s)) return null;
  const re = /([+-]?)(?:(\d*)d(\d+)(?:k([hl])(\d+))?|(\d+))/gy;
  const terms: Term[] = [];
  let m: RegExpExecArray | null;
  let pos = 0;
  while (pos < s.length && (m = re.exec(s))) {
    if (m.index !== pos || !m[0]) return null;
    if (terms.length && !m[1]) return null; // terms after the first need a sign
    pos = re.lastIndex;
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) terms.push({ sign, flat: Number(m[6]) });
    else {
      const count = Number(m[2] || 1);
      const sides = Number(m[3]);
      if (count < 1 || count > 100 || sides < 2 || sides > 1000) return null;
      const keep = m[4] ? { mode: m[4] as 'h' | 'l', n: Math.min(count, Math.max(1, Number(m[5]))) } : undefined;
      terms.push({ sign, count, sides, keep });
    }
  }
  if (pos !== s.length || terms.length === 0 || terms.length > 20) return null;
  return terms;
}

export function rollFormula(formula: string, rng: Rng = Math.random): FormulaRoll | null {
  const terms = parseFormula(formula);
  if (!terms) return null;
  const out: FormulaRoll['terms'] = [];
  for (const t of terms) {
    if ('flat' in t) {
      out.push({ label: `${t.sign < 0 ? '-' : '+'}${t.flat}`, rolls: [], kept: [], value: t.sign * t.flat });
      continue;
    }
    const rolls = Array.from({ length: t.count }, () => die(t.sides, rng));
    let kept = rolls;
    if (t.keep) {
      const sorted = [...rolls].sort((a, b) => (t.keep!.mode === 'h' ? b - a : a - b));
      kept = sorted.slice(0, t.keep.n);
    }
    const sum = kept.reduce((a, b) => a + b, 0);
    out.push({ label: `${t.sign < 0 ? '-' : '+'}${t.count}d${t.sides}${t.keep ? `k${t.keep.mode}${t.keep.n}` : ''}`, rolls, kept, value: t.sign * sum });
  }
  return { kind: 'formula', formula, terms: out, total: out.reduce((a, t) => a + t.value, 0) };
}

/**
 * A Daggerheart action or reaction roll. Reaction rolls don't generate Hope or Fear (SRD "Reaction Rolls").
 * `difficulty` turns the total into success or failure; a critical success always succeeds.
 */
export type ActionRoll = DualityRoll & {
  label: string;
  reaction: boolean;
  difficulty?: number;
  success?: boolean;
  effects: { hope: number; clearStress: number; fear: number };
};

export function rollAction(opts: { modifier?: number; advantage?: -1 | 0 | 1; label?: string; reaction?: boolean; difficulty?: number }, rng: Rng = Math.random): ActionRoll {
  const r = rollDuality(opts.modifier ?? 0, opts.advantage ?? 0, rng);
  const reaction = !!opts.reaction;
  const effects = reaction ? { hope: 0, clearStress: 0, fear: 0 } : rollEffects(r);
  const success = opts.difficulty == null ? undefined : r.outcome === 'crit' || r.total >= opts.difficulty;
  return { ...r, label: opts.label ?? (reaction ? 'Reaction roll' : 'Action roll'), reaction, difficulty: opts.difficulty, success, effects };
}

/** Human summary like "17 with Hope" / "Critical Success!" for the dice feed. */
export function describeAction(r: ActionRoll) {
  const head = r.outcome === 'crit' ? 'Critical Success!' : `${r.total} with ${r.outcome === 'hope' ? 'Hope' : 'Fear'}`;
  const vs = r.difficulty == null ? '' : r.success ? ` — success vs ${r.difficulty}` : ` — failure vs ${r.difficulty}`;
  return head + vs;
}

/** Critical damage: the maximum of the dice is added to the rolled damage (SRD "Critical Damage"). */
export function rollDamage(formula: string, critical: boolean, rng: Rng = Math.random): (FormulaRoll & { critical: boolean; critBonus: number }) | null {
  const r = rollFormula(formula, rng);
  const terms = parseFormula(formula);
  if (!r || !terms) return null;
  const critBonus = critical ? terms.reduce((s, t) => s + ('flat' in t ? 0 : t.sign * (t.keep?.n ?? t.count) * t.sides), 0) : 0;
  return { ...r, total: r.total + critBonus, critical, critBonus };
}
