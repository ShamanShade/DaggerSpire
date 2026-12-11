import { useEffect, useMemo, useRef, useState } from 'react';
import { Dices, Trash2, Eye, EyeOff, Lock, Sparkles } from 'lucide-react';
import { ROLL_VISIBILITY_LABELS, describeAction, rollAction, rollDamage, rollFormula, uid, type RollVisibility } from '@daggerspire/core';
import { useMaybeCampaign } from '../lib/campaign.tsx';
import { useApp } from '../lib/app.tsx';
import type { Roll, RollRequest } from '../lib/backend.ts';
import { Badge, Button, Field, Input, PageHeader, Panel, Select, cx, timeAgo, useConfirm } from '../ui/kit.tsx';

// ------------------------------------------------------------------ sound (synthesised, no audio files)

let audio: AudioContext | null = null;
export function diceSound(volume: number) {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (let i = 0; i < 7; i++) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'triangle';
      o.frequency.value = 180 + Math.random() * 500;
      g.gain.setValueAtTime(0, t + i * 0.06);
      g.gain.linearRampToValueAtTime(volume * 0.12, t + i * 0.06 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 0.07);
      o.connect(g).connect(audio.destination);
      o.start(t + i * 0.06);
      o.stop(t + i * 0.06 + 0.08);
    }
  } catch {
    /* no audio device */
  }
}

// ------------------------------------------------------------------ dice visuals

/** A d12 face (pentagon) for Hope and Fear; other dice are rounded squares. */
export function Die({ value, kind, size = 56, animate, dim }: { value: number | string; kind: 'hope' | 'fear' | 'plain' | 'adv' | 'dis'; size?: number; animate?: boolean; dim?: boolean }) {
  const fill = { hope: 'var(--hope)', fear: 'var(--fear)', plain: 'var(--panel-2)', adv: 'var(--ok)', dis: 'var(--danger)' }[kind];
  const ink = kind === 'hope' ? '#1d1300' : kind === 'plain' ? 'var(--text)' : '#fff';
  const d12 = kind === 'hope' || kind === 'fear';
  return (
    <div className={cx('relative inline-flex items-center justify-center', animate && 'die-roll', dim && 'opacity-40')} style={{ width: size, height: size }} title={kind === 'hope' ? 'Hope die' : kind === 'fear' ? 'Fear die' : undefined}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full drop-shadow-lg">
        {d12 ? (
          <>
            <polygon points="50,4 95,37 78,92 22,92 5,37" fill={fill} stroke="rgb(0 0 0 / .35)" strokeWidth="3" />
            <polygon points="50,22 76,41 66,74 34,74 24,41" fill="rgb(255 255 255 / .14)" />
          </>
        ) : (
          <rect x="8" y="8" width="84" height="84" rx="18" fill={fill} stroke="var(--border)" strokeWidth="3" />
        )}
      </svg>
      <span className="relative font-display font-bold" style={{ color: ink, fontSize: size * 0.36 }}>{value}</span>
    </div>
  );
}

export function RollCard({ r, fresh, compact }: { r: Roll; fresh?: boolean; compact?: boolean }) {
  const roll = r.roll;
  const vis = r.visibility !== 'public' && (
    <Badge tone={r.visibility === 'gm' ? 'gm' : 'neutral'}>{r.visibility === 'gm' ? <><EyeOff className="size-3" /> Secret</> : <><Lock className="size-3" /> Private</>}</Badge>
  );
  const size = compact ? 34 : 52;
  return (
    <div className={cx('rounded-xl border bg-panel2 p-3', fresh ? 'pop border-accent/60' : 'border-line', roll.outcome === 'crit' && 'shadow-[0_0_24px_-4px_var(--accent)]')}>
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="truncate"><b className="text-ink">{r.who}</b> <span className="text-muted">{r.label}</span></span>
        <span className="flex shrink-0 items-center gap-1 text-faint">{vis}{timeAgo(r.created)}</span>
      </div>
      {roll.kind === 'duality' ? (
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <Die value={roll.hope} kind="hope" size={size} animate={fresh} />
            <Die value={roll.fear} kind="fear" size={size} animate={fresh} />
            {roll.advantage !== 0 && <Die value={Math.abs(roll.advantage)} kind={roll.advantage > 0 ? 'adv' : 'dis'} size={size * 0.7} animate={fresh} />}
          </div>
          <div className="min-w-0">
            <div className={cx('font-display font-bold', compact ? 'text-lg' : 'text-2xl', roll.outcome === 'crit' ? 'text-accent' : roll.outcome === 'hope' ? 'text-hope' : 'text-fear')}>
              {roll.outcome === 'crit' ? <span className="inline-flex items-center gap-1"><Sparkles className="size-5" /> Critical!</span> : roll.total}
            </div>
            <div className="text-xs text-muted">
              {roll.summary ?? describeAction(roll)}
              {roll.modifier ? ` · mod ${roll.modifier > 0 ? '+' : ''}${roll.modifier}` : ''}
              {roll.advantage ? ` · ${roll.advantage > 0 ? 'advantage' : 'disadvantage'} ${roll.advantage > 0 ? '+' : ''}${roll.advantage}` : ''}
            </div>
            {!compact && roll.effects && (roll.effects.hope || roll.effects.fear || roll.effects.clearStress) ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {roll.effects.hope > 0 && <Badge tone="hope">+{roll.effects.hope} Hope</Badge>}
                {roll.effects.clearStress > 0 && <Badge tone="ok">Clear {roll.effects.clearStress} Stress</Badge>}
                {roll.effects.fear > 0 && <Badge tone="fear">GM gains {roll.effects.fear} Fear</Badge>}
              </div>
            ) : null}
            {roll.reaction && <div className="text-[11px] text-faint">Reaction roll: no Hope or Fear.</div>}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <div className="flex flex-wrap items-center gap-1">
            {roll.terms.flatMap((t: any, i: number) =>
              t.rolls.length
                ? t.rolls.map((v: number, j: number) => <Die key={`${i}-${j}`} value={v} kind="plain" size={compact ? 26 : 36} animate={fresh} dim={!t.kept.includes(v)} />)
                : [<span key={i} className="text-sm text-muted">{t.label}</span>],
            )}
          </div>
          <div>
            <div className={cx('font-display font-bold text-accent', compact ? 'text-lg' : 'text-2xl')}>{roll.total}</div>
            <div className="text-xs text-muted">{roll.formula}{roll.critical ? ` · critical +${roll.critBonus}` : ''}</div>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ rolling hook

/** Rolls in the current campaign (shared feed, server dice) or, outside one, just for you. */
export function useRoller() {
  const c = useMaybeCampaign();
  const app = useApp();
  const [solo, setSolo] = useState<Roll[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const roll = async (req: RollRequest) => {
    if (app.settings.diceSound) diceSound(app.settings.volume);
    let r: Roll | undefined;
    if (c) r = await c.roll(req);
    else {
      const roll =
        req.type === 'action'
          ? (() => { const a = rollAction({ modifier: req.modifier, advantage: req.advantage, label: req.label, reaction: req.reaction, difficulty: req.difficulty ?? undefined }); return { ...a, summary: describeAction(a) }; })()
          : req.type === 'damage' ? rollDamage(req.formula ?? '', !!req.critical) : rollFormula(req.formula ?? '');
      if (!roll) throw new Error('Dice must look like 2d6+3.');
      r = { id: uid(), campaignId: '', userId: 'me', who: req.who ?? (app.connection?.user.name || app.profile.name || 'You'), label: req.label ?? '', visibility: 'private', roll, created: Date.now() };
      setSolo((s) => [r!, ...s].slice(0, 50));
    }
    if (r) setFresh(r.id);
    return r;
  };
  return { roll, rolls: c ? c.rolls : solo, fresh, inCampaign: !!c };
}

// ------------------------------------------------------------------ page

export default function DicePage() {
  const c = useMaybeCampaign();
  const { roll, rolls, fresh } = useRoller();
  const ask = useConfirm();
  const [modifier, setModifier] = useState(0);
  const [advantage, setAdvantage] = useState<-1 | 0 | 1>(0);
  const [difficulty, setDifficulty] = useState('');
  const [label, setLabel] = useState('');
  const [reaction, setReaction] = useState(false);
  const [formula, setFormula] = useState('2d6');
  const [crit, setCrit] = useState(false);
  const myChars = c ? c.list('character').filter((r) => r.ownerId === c.me.id || c.isGm) : [];
  const [characterId, setCharacterId] = useState('');
  const defaultVis = (c?.campaign.settings.playerRollVisibility ?? 'public') as RollVisibility;
  const [visibility, setVisibility] = useState<RollVisibility>(c?.isGm ? 'public' : defaultVis);
  const locked = !!c && !c.isGm && !!c.campaign.settings.lockRollVisibility;
  const [filter, setFilter] = useState<'all' | 'mine'>('all');
  const feed = useMemo(() => rolls.filter((r) => filter === 'all' || r.userId === c?.me.id), [rolls, filter]);
  const common = { label: label || undefined, visibility, characterId: characterId || undefined };
  return (
    <>
      <PageHeader title="Dice Roller" icon={<Dices />} subtitle={c ? 'Rolls go to the shared campaign feed. Hope and Fear update automatically.' : 'Rolls here are just for you. Open a campaign to roll for the table.'} />
      <div className="grid gap-5 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-2">
          <Panel title="Duality roll (Hope & Fear)">
            <div className="space-y-3">
              {c && myChars.length > 0 && (
                <Field label="Rolling as">
                  <Select value={characterId} onChange={(e) => setCharacterId(e.target.value)}>
                    <option value="">{c.me.name} (no character)</option>
                    {myChars.map((ch) => <option key={ch.id} value={ch.id}>{ch.data.name || 'Unnamed character'}</option>)}
                  </Select>
                </Field>
              )}
              <div className="grid grid-cols-2 gap-3">
                <Field label="Modifier"><Input type="number" value={modifier} onChange={(e) => setModifier(Number(e.target.value) || 0)} /></Field>
                <Field label="Difficulty (optional)"><Input type="number" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} placeholder="—" /></Field>
              </div>
              <div className="flex gap-1">
                {([[-1, 'Disadvantage'], [0, 'Normal'], [1, 'Advantage']] as const).map(([v, l]) => (
                  <button key={v} onClick={() => setAdvantage(v)} className={cx('flex-1 rounded-lg border py-1.5 text-xs', advantage === v ? 'border-accent bg-accent/15 text-ink' : 'border-line text-muted')}>{l}</button>
                ))}
              </div>
              <Field label="Label"><Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Agility — leap the chasm" /></Field>
              <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={reaction} onChange={(e) => setReaction(e.target.checked)} /> Reaction roll (no Hope or Fear)</label>
              <Button variant="primary" size="lg" className="w-full" icon={<Dices className="size-5" />} onClick={() => void roll({ type: 'action', modifier, advantage, reaction, difficulty: difficulty === '' ? null : Number(difficulty), ...common })}>
                Roll Hope & Fear
              </Button>
            </div>
          </Panel>
          <Panel title="Other dice">
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1">
                {['1d4', '1d6', '1d8', '1d10', '1d12', '1d20', '2d6', '1d100'].map((f) => (
                  <Button key={f} size="sm" onClick={() => void roll({ type: 'formula', formula: f, ...common })}>{f.replace(/^1/, '')}</Button>
                ))}
              </div>
              <div className="flex gap-2">
                <Input value={formula} onChange={(e) => setFormula(e.target.value)} placeholder="2d8+1d6+3, 4d6kh3" />
                <Button onClick={() => void roll({ type: crit ? 'damage' : 'formula', formula, critical: crit, ...common })}>Roll</Button>
              </div>
              <label className="flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={crit} onChange={(e) => setCrit(e.target.checked)} /> Critical damage (adds the dice's maximum)</label>
            </div>
          </Panel>
          {c && (
            <Panel title="Who sees it">
              <div className="flex flex-wrap gap-1">
                {(Object.keys(ROLL_VISIBILITY_LABELS) as RollVisibility[]).filter((v) => c.isGm || v !== 'gm').map((v) => (
                  <button key={v} disabled={locked} onClick={() => setVisibility(v)} className={cx('inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs disabled:opacity-50', visibility === v ? 'border-accent bg-accent/15' : 'border-line text-muted')}>
                    {v === 'public' ? <Eye className="size-3" /> : v === 'gm' ? <EyeOff className="size-3" /> : <Lock className="size-3" />} {ROLL_VISIBILITY_LABELS[v]}
                  </button>
                ))}
              </div>
              {locked && <p className="mt-2 text-xs text-faint">Your GM has set roll visibility for this campaign.</p>}
            </Panel>
          )}
        </div>
        <div className="lg:col-span-3">
          <Panel
            title={c ? 'Campaign dice feed' : 'Your rolls'}
            actions={
              <>
                {c && (
                  <Select value={filter} onChange={(e) => setFilter(e.target.value as 'all')} className="w-32">
                    <option value="all">Everyone</option>
                    <option value="mine">Just me</option>
                  </Select>
                )}
                {c?.isGm && rolls.length > 0 && (
                  <Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} onClick={async () => (await ask({ title: 'Clear the dice log?', body: 'Removes every roll in this campaign for everyone.', danger: true, confirm: 'Clear' })) && c.backend.clearRolls(c.campaign.id)}>
                    Clear
                  </Button>
                )}
              </>
            }
          >
            <DiceFeed rolls={feed} fresh={fresh} />
          </Panel>
        </div>
      </div>
    </>
  );
}

export function DiceFeed({ rolls, fresh, compact, max = 100 }: { rolls: Roll[]; fresh?: string | null; compact?: boolean; max?: number }) {
  const c = useMaybeCampaign();
  const top = useRef<string | null>(null);
  const live = c?.lastRoll?.id;
  useEffect(() => {
    top.current = rolls[0]?.id ?? null;
  }, [rolls]);
  if (!rolls.length) return <p className="py-8 text-center text-sm text-muted">No rolls yet.</p>;
  return (
    <div className="space-y-2">
      {rolls.slice(0, max).map((r) => <RollCard key={r.id} r={r} fresh={r.id === fresh || r.id === live} compact={compact} />)}
    </div>
  );
}
