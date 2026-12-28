import { useMemo, useState, type ReactNode } from 'react';
import { Dices, Shield, Heart, Zap, Sun, Swords, Backpack, TrendingUp, Moon, Coffee, Skull, Plus, Trash2, Sparkles, PawPrint } from 'lucide-react';
import {
  TRAITS, derive, activeConditions, STANDARD_CONDITIONS, CONDITION_TEXT, REST_MOVES, applyRestMove, avoidDeath, riskItAll, recallCard, LOADOUT_MAX,
  applyRoll, availableBeastforms, beastformStats, COMPANION_UPGRADES, companionStats, newCompanion, tierFor,
  type CharacterData, type Srd, type RestKind, type RestMoveId, type CompanionUpgrade,
} from '@daggerspire/core';
import { Badge, Button, Field, IconButton, Input, Modal, NumberInput, Panel, Pips, Select, Stat, Tabs, Textarea, cx, useConfirm, useToast } from '../../ui/kit.tsx';
import { ImagePicker, Md } from '../../ui/widgets.tsx';
import { RollCard, useRoller } from '../Dice.tsx';
import { TRAIT_LABEL } from './Creator.tsx';
import { LevelUpDialog } from './LevelUp.tsx';
import type { Roll } from '../../lib/backend.ts';

type Props = {
  ch: CharacterData;
  onChange: (next: CharacterData) => void;
  content: Srd;
  readOnly?: boolean;
  characterId?: string;
  header?: ReactNode;
  history?: ReactNode;
};
type Tab = 'sheet' | 'cards' | 'inventory' | 'story' | 'history';

export function CharacterSheet({ ch, onChange, content, readOnly, characterId, header, history }: Props) {
  const d = useMemo(() => derive(ch, content), [ch, content]);
  const { roll, inCampaign } = useRoller();
  const toast = useToast();
  const ask = useConfirm();
  const [tab, setTab] = useState<Tab>('sheet');
  const [lastRoll, setLastRoll] = useState<Roll | null>(null);
  const [advantage, setAdvantage] = useState<-1 | 0 | 1>(0);
  const [useExp, setUseExp] = useState<string[]>([]);
  const [rest, setRest] = useState<RestKind | null>(null);
  const [levelUp, setLevelUp] = useState(false);
  const [damage, setDamage] = useState('');
  const set = (patch: Partial<CharacterData>) => !readOnly && onChange({ ...ch, ...patch });
  const conditions = activeConditions(ch, d.stressMax);
  const dying = ch.hpMarked >= d.hpMax && d.hpMax > 0 && !ch.dead;

  const doRoll = async (label: string, modifier: number, extra: { reaction?: boolean } = {}) => {
    const expBonus = d.experiences.filter((e) => useExp.includes(e.name)).reduce((s, e) => s + e.bonus, 0);
    if (useExp.length > ch.hope) return toast(`Using ${useExp.length} Experience${useExp.length > 1 ? 's' : ''} costs ${useExp.length} Hope.`, 'error');
    const r = await roll({ type: 'action', label: label + (useExp.length ? ` + ${useExp.join(', ')}` : ''), modifier: modifier + expBonus, advantage, characterId, ...extra });
    if (!r) return;
    setLastRoll(r);
    let next = useExp.length ? { ...ch, hope: ch.hope - useExp.length } : ch;
    // In a campaign the backend applies Hope/Stress to the sheet; outside one we do it here.
    if (!inCampaign && !extra.reaction) next = applyRoll(next, r.roll, d.hopeMax);
    if (next !== ch) onChange(next);
    setUseExp([]);
    setAdvantage(0);
  };
  const damageRoll = async (label: string, formula: string) => {
    const crit = lastRoll?.roll?.outcome === 'crit';
    const r = await roll({ type: 'damage', label: `${label} damage${crit ? ' (critical)' : ''}`, formula, critical: crit, characterId });
    if (r) setLastRoll(r);
  };
  const takeDamage = (amount: number, useArmor: boolean) => {
    let severity = amount >= d.thresholds.severe ? 3 : amount >= d.thresholds.major ? 2 : amount > 0 ? 1 : 0;
    let armorMarked = ch.armorMarked;
    if (useArmor && severity > 0 && armorMarked < d.armorScore) {
      severity--;
      armorMarked++;
    }
    set({ hpMarked: Math.min(d.hpMax, ch.hpMarked + severity), armorMarked });
    toast(`${amount} damage → mark ${severity} Hit Point${severity === 1 ? '' : 's'}${useArmor && armorMarked > ch.armorMarked ? ' (1 Armor Slot used)' : ''}.`);
    setDamage('');
  };

  const weapon = (w: typeof d.primary, slot: string) =>
    w && (
      <div className="rounded-xl border border-line bg-bg2 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold">{w.name} <span className="text-xs font-normal text-muted">{slot}</span></div>
            <div className="text-xs text-muted">{TRAIT_LABEL(w.trait)} · {w.range} · {d.damage(w)} {w.damageType} · {w.burden}</div>
          </div>
          <div className="flex gap-1">
            <Button size="sm" icon={<Dices className="size-3.5" />} disabled={readOnly} onClick={() => void doRoll(`${w.name} attack`, d.traits[w.trait.toLowerCase() as keyof typeof d.traits] ?? 0)}>Attack</Button>
            <Button size="sm" variant="ghost" disabled={readOnly} onClick={() => void damageRoll(w.name, d.damage(w))}>Damage</Button>
          </div>
        </div>
        {w.feature && <Md className="mt-1 text-xs" text={`**${w.feature.name}:** ${w.feature.text}`} />}
      </div>
    );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start gap-5 rounded-2xl border border-line bg-panel p-5 shadow-[var(--shadow)]">
        <ImagePicker value={ch.portrait} onChange={(id) => set({ portrait: id })} label="Portrait" className="size-28" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold break-words sm:text-3xl">{ch.name || 'Unnamed'}</h1>
            {ch.pronouns && <span className="text-muted">({ch.pronouns})</span>}
            {ch.dead && <Badge tone="danger">Dead</Badge>}
            {ch.unconscious && <Badge tone="danger">Unconscious</Badge>}
          </div>
          <div className="mt-1 text-muted">
            Level {ch.level} {d.cls?.name} · {d.subclass?.name}{d.subclassRank ? ` (${['Foundation', 'Specialization', 'Mastery'][d.subclassRank]})` : ''} · Tier {d.tier}
          </div>
          <div className="text-sm text-faint">
            {[d.ancestry?.name, d.mixedAncestry && `/${d.mixedAncestry.name}`, d.community?.name, d.transformation?.name].filter(Boolean).join(' · ')}
            {d.multiclass && ` · Multiclass ${d.multiclass.cls?.name}`}
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {conditions.map((k) => <Badge key={k} tone="danger">{k}</Badge>)}
            {d.beastform && <Badge tone="ok"><PawPrint className="size-3" /> {d.beastform.name}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!readOnly && ch.level < 10 && <Button variant="primary" icon={<TrendingUp className="size-4" />} onClick={() => setLevelUp(true)}>Level up</Button>}
          {!readOnly && <Button icon={<Coffee className="size-4" />} onClick={() => setRest('short')}>Short rest</Button>}
          {!readOnly && <Button icon={<Moon className="size-4" />} onClick={() => setRest('long')}>Long rest</Button>}
          {header}
        </div>
      </div>

      {dying && !readOnly && (
        <Panel title={<span className="flex items-center gap-2 text-danger"><Skull className="size-4" /> You marked your last Hit Point: choose a death move</span>}>
          <div className="grid gap-3 md:grid-cols-3">
            <DeathMove title="Blaze of Glory" text="Take one final action; it critically succeeds. Then you cross through the veil of death." onClick={async () => (await ask({ title: 'Blaze of Glory?', body: 'Your character will die after this action.', danger: true })) && set({ dead: true })} />
            <DeathMove title="Avoid Death" text="Drop unconscious; roll your Hope Die. At or below your level you gain a scar." onClick={() => { const r = avoidDeath(ch); set(r.character); toast(`Hope Die ${r.hopeDie}${r.scar ? ': you gain a scar.' : ': no scar.'}`); }} />
            <DeathMove title="Risk It All" text="Roll Duality. Hope higher: clear HP/Stress equal to it. Fear higher: you die. Matching: clear everything." onClick={() => { const r = riskItAll(ch); set(r.character); toast(r.outcome === 'death' ? `Hope ${r.hope}, Fear ${r.fear}: your character dies.` : `Hope ${r.hope}, Fear ${r.fear}: you're back up!`, r.outcome === 'death' ? 'error' : 'ok'); }} />
          </div>
        </Panel>
      )}

      <Tabs value={tab} onChange={setTab} tabs={[
        { id: 'sheet', label: 'Sheet' }, { id: 'cards', label: 'Cards & features' }, { id: 'inventory', label: 'Inventory' }, { id: 'story', label: 'Story' }, { id: 'history', label: 'History', hidden: !history },
      ]} />

      {tab === 'sheet' && (
        <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {TRAITS.map((t) => (
                <button key={t} disabled={readOnly} onClick={() => void doRoll(TRAIT_LABEL(t), d.traits[t])} className="group rounded-xl border border-line bg-bg2 p-2 text-center transition hover:border-accent disabled:hover:border-line">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-muted">{t}</div>
                  <div className="font-display text-3xl font-bold group-hover:text-accent">{d.traits[t] >= 0 ? '+' : ''}{d.traits[t]}</div>
                  <div className="text-[10px] text-faint group-hover:text-accent">roll</div>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">Next roll:</span>
              {([[-1, 'Disadvantage'], [0, 'Normal'], [1, 'Advantage']] as const).map(([v, l]) => (
                <button key={v} onClick={() => setAdvantage(v)} className={cx('rounded-full border px-2.5 py-0.5', advantage === v ? 'border-accent bg-accent/15' : 'border-line text-muted')}>{l}</button>
              ))}
              {d.experiences.filter((e) => e.name).map((e) => (
                <button key={e.name} onClick={() => setUseExp(useExp.includes(e.name) ? useExp.filter((x) => x !== e.name) : [...useExp, e.name])} className={cx('rounded-full border px-2.5 py-0.5', useExp.includes(e.name) ? 'border-hope bg-hope/15 text-hope' : 'border-line text-muted')} title="Spend a Hope to add this Experience">
                  {e.name} +{e.bonus}
                </button>
              ))}
              {d.cls?.domains.length ? null : null}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Evasion" value={d.evasion} />
              <Stat label="Armor" value={d.armorScore} sub={d.armor?.name} />
              <Stat label="Proficiency" value={d.proficiency} />
              <Stat label="Thresholds" value={<span className="text-xl">{d.thresholds.major} / {d.thresholds.severe}</span>} sub="Major / Severe" />
            </div>
            <Panel title="Trackers">
              <div className="space-y-3">
                <Tracker icon={<Heart className="size-4 text-danger" />} label="Hit Points" marked={ch.hpMarked} total={d.hpMax} tone="danger" onChange={(n) => set({ hpMarked: n, ...(n < d.hpMax ? { unconscious: ch.unconscious && n >= d.hpMax } : {}) })} readOnly={readOnly} />
                <Tracker icon={<Zap className="size-4 text-fear" />} label="Stress" marked={ch.stressMarked} total={d.stressMax} tone="fear" onChange={(n) => set({ stressMarked: n })} readOnly={readOnly} />
                <Tracker icon={<Sun className="size-4 text-hope" />} label="Hope" marked={ch.hope} total={d.hopeMax} tone="hope" onChange={(n) => set({ hope: n })} readOnly={readOnly} crossed={ch.scars ?? 0} />
                <Tracker icon={<Shield className="size-4 text-accent" />} label="Armor Slots" marked={ch.armorMarked} total={d.armorScore} tone="accent" onChange={(n) => set({ armorMarked: n })} readOnly={readOnly} />
              </div>
              {!readOnly && (
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <span className="text-sm text-muted">Take damage:</span>
                  <Input type="number" className="w-24" value={damage} onChange={(e) => setDamage(e.target.value)} placeholder="amount" />
                  <Button size="sm" disabled={!damage} onClick={() => takeDamage(Number(damage), false)}>Apply</Button>
                  <Button size="sm" variant="ghost" disabled={!damage || ch.armorMarked >= d.armorScore} onClick={() => takeDamage(Number(damage), true)}>Apply, mark Armor</Button>
                  <span className="text-xs text-faint">Below {d.thresholds.major}: 1 HP · {d.thresholds.major}+: 2 HP · {d.thresholds.severe}+: 3 HP</span>
                </div>
              )}
            </Panel>
            <Panel title={<span className="flex items-center gap-2"><Swords className="size-4" /> Active weapons</span>}>
              <div className="space-y-2">
                {weapon(d.primary, 'Primary')}
                {weapon(d.secondary, 'Secondary')}
                {d.form?.attack && (
                  <div className="rounded-xl border border-ok/40 bg-bg2 p-3">
                    <div className="flex items-center justify-between">
                      <div><b>{d.beastform?.name} attack</b><div className="text-xs text-muted">{TRAIT_LABEL(d.form.attack.trait)} · {d.form.attack.range} · {d.proficiency}{d.form.attack.die} {d.form.attack.type}</div></div>
                      <div className="flex gap-1">
                        <Button size="sm" onClick={() => void doRoll('Beastform attack', d.traits[d.form!.attack!.trait as keyof typeof d.traits] ?? 0)}>Attack</Button>
                        <Button size="sm" variant="ghost" onClick={() => void damageRoll('Beastform', `${d.proficiency}${d.form!.attack!.die}`)}>Damage</Button>
                      </div>
                    </div>
                  </div>
                )}
                {!d.primary && !d.secondary && <p className="text-sm text-muted">No weapons equipped.</p>}
              </div>
            </Panel>
            <Panel title="Experiences">
              <div className="flex flex-wrap gap-2">{d.experiences.map((e, i) => <Badge key={i} tone="accent" className="text-xs">{e.name || 'Unnamed'} +{e.bonus}</Badge>)}</div>
            </Panel>
          </div>
          <div className="space-y-4">
            {lastRoll && <RollCard r={lastRoll} fresh />}
            <Panel title="Conditions">
              <div className="space-y-2">
                {STANDARD_CONDITIONS.map((k) => {
                  const on = conditions.includes(k);
                  const auto = k === 'Vulnerable' && ch.stressMarked >= d.stressMax;
                  return (
                    <label key={k} className="flex items-start gap-2 text-sm">
                      <input type="checkbox" disabled={readOnly || auto} checked={on} onChange={(e) => set({ conditions: e.target.checked ? [...(ch.conditions ?? []), k] : (ch.conditions ?? []).filter((x) => x !== k) })} className="mt-1" />
                      <span><b>{k}</b>{auto && ' (all Stress marked)'} <span className="block text-xs text-muted">{CONDITION_TEXT[k]}</span></span>
                    </label>
                  );
                })}
                {(ch.conditions ?? []).filter((k) => !STANDARD_CONDITIONS.includes(k)).map((k) => (
                  <div key={k} className="flex items-center justify-between text-sm"><span>{k}</span>{!readOnly && <IconButton label="Remove" onClick={() => set({ conditions: ch.conditions!.filter((x) => x !== k) })}><Trash2 className="size-3.5" /></IconButton>}</div>
                ))}
                {!readOnly && <AddLine placeholder="Custom condition…" onAdd={(t) => set({ conditions: [...(ch.conditions ?? []), t] })} />}
              </div>
            </Panel>
            {d.cls?.hopeFeature && (
              <Panel title={<span className="flex items-center gap-2"><Sun className="size-4 text-hope" /> Hope feature</span>}>
                <Md text={`**${d.cls.hopeFeature.name}:** ${d.cls.hopeFeature.text}`} />
              </Panel>
            )}
            {ch.classId === 'druid' && <BeastformPanel ch={ch} set={set} content={content} readOnly={readOnly} />}
            {(ch.subclassId === 'beastbound' || ch.companion) && <CompanionPanel ch={ch} set={set} subclassRank={d.subclassRank} readOnly={readOnly} />}
          </div>
        </div>
      )}

      {tab === 'cards' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title={`Loadout (${d.loadout.length}/${LOADOUT_MAX})`}>
            <div className="space-y-2">
              {d.loadout.map((k) => (
                <Card key={k.id} k={k} action={!readOnly && <Button size="sm" variant="ghost" onClick={() => set({ loadoutIds: d.loadout.filter((x) => x.id !== k.id).map((x) => x.id) })}>To vault</Button>} />
              ))}
            </div>
          </Panel>
          <Panel title={`Vault (${d.vault.length})`}>
            <div className="space-y-2">
              {d.vault.length === 0 && <p className="text-sm text-muted">Cards beyond five go to your vault.</p>}
              {d.vault.map((k) => (
                <Card key={k.id} k={k} action={!readOnly && (
                  <div className="flex gap-1">
                    <Button size="sm" title="During a rest: free" onClick={() => { try { set(recallCard(ch, d.cards.map((x) => x.id), k.id, k.recallCost, true, d.stressMax)); } catch (e) { toast((e as Error).message, 'error'); } }}>Swap (rest)</Button>
                    <Button size="sm" variant="ghost" title={`Mark ${k.recallCost} Stress`} onClick={() => { try { set(recallCard(ch, d.cards.map((x) => x.id), k.id, k.recallCost, false, d.stressMax)); } catch (e) { toast((e as Error).message, 'error'); } }}>Recall ({k.recallCost} Stress)</Button>
                  </div>
                )} />
              ))}
            </div>
          </Panel>
          <Panel title="Class features">
            <div className="space-y-2">
              {d.cls?.classFeatures.map((f) => <Md key={f.name} text={`**${f.name}:** ${f.text}`} />)}
              {d.multiclass?.cls?.classFeatures.map((f) => <Md key={f.name} text={`**${f.name}** _(multiclass)_: ${f.text}`} />)}
            </div>
          </Panel>
          <Panel title={`${d.subclass?.name ?? 'Subclass'} features`}>
            <div className="space-y-2">
              {d.subclassFeatures.map((f) => <Md key={f.name} text={`**${f.name}:** ${f.text}`} />)}
              {d.multiclass?.subclass?.foundation.map((f) => <Md key={f.name} text={`**${f.name}** _(multiclass foundation)_: ${f.text}`} />)}
            </div>
          </Panel>
          <Panel title="Heritage">
            <div className="space-y-2">
              {(d.mixedAncestry ? [d.ancestry?.features[0], d.mixedAncestry.features[1]] : d.ancestry?.features ?? []).filter(Boolean).map((f) => <Md key={f!.name} text={`**${f!.name}:** ${f!.text}`} />)}
              {d.community?.features.map((f) => <Md key={f.name} text={`**${f.name}** _(${d.community!.name})_: ${f.text}`} />)}
              {d.transformation?.features.map((f) => <Md key={f.name} text={`**${f.name}** _(${d.transformation!.name})_: ${f.text}`} />)}
            </div>
          </Panel>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title={<span className="flex items-center gap-2"><Backpack className="size-4" /> Inventory</span>}>
            <div className="space-y-1">
              {ch.inventory.map((item, i) => (
                <div key={i} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-panel2">
                  <span className="flex-1 text-sm">{item}</span>
                  {!readOnly && <IconButton label="Remove" onClick={() => set({ inventory: ch.inventory.filter((_, j) => j !== i) })}><Trash2 className="size-3.5" /></IconButton>}
                </div>
              ))}
              {!readOnly && <AddLine placeholder="Add an item…" onAdd={(t) => set({ inventory: [...ch.inventory, t] })} suggestions={[...content.items, ...content.consumables].map((x) => x.name)} />}
            </div>
          </Panel>
          <Panel title="Gold">
            <div className="grid grid-cols-3 gap-3">
              {(['handfuls', 'bags', 'chests'] as const).map((k) => (
                <Field key={k} label={k}>
                  <NumberInput value={ch.gold[k]} min={0} max={k === 'chests' ? 99 : 9} onChange={(n) => set({ gold: { ...ch.gold, [k]: n } })} />
                </Field>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">10 handfuls make a bag; 10 bags make a chest.</p>
          </Panel>
          <Panel title="Equipment" className="lg:col-span-2">
            <EquipmentEditor ch={ch} set={set} content={content} readOnly={readOnly} />
          </Panel>
        </div>
      )}

      {tab === 'story' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Description"><Textarea disabled={readOnly} value={ch.description} onChange={(e) => set({ description: e.target.value })} /></Panel>
          <Panel title="Personality"><Textarea disabled={readOnly} value={ch.personality ?? ''} onChange={(e) => set({ personality: e.target.value })} /></Panel>
          <Panel title="Motivations"><Textarea disabled={readOnly} value={ch.motivations ?? ''} onChange={(e) => set({ motivations: e.target.value })} /></Panel>
          <Panel title="History"><Textarea disabled={readOnly} value={ch.history ?? ''} onChange={(e) => set({ history: e.target.value })} /></Panel>
          <Panel title="Connections"><Textarea disabled={readOnly} value={ch.connections} onChange={(e) => set({ connections: e.target.value })} /></Panel>
          <Panel title="Notes (visible to the table)"><Textarea disabled={readOnly} className="min-h-32" value={ch.notes} onChange={(e) => set({ notes: e.target.value })} /></Panel>
          <Panel title="Background" className="lg:col-span-2">
            <div className="space-y-3">
              {ch.background.map((b, i) => (
                <Field key={i} label={b.question}><Textarea disabled={readOnly} value={b.answer} onChange={(e) => set({ background: ch.background.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)) })} /></Field>
              ))}
              {!ch.background.length && <p className="text-sm text-muted">No background answers.</p>}
            </div>
          </Panel>
        </div>
      )}

      {tab === 'history' && history}

      <RestDialog kind={rest} onClose={() => setRest(null)} ch={ch} hopeMax={d.hopeMax} onDone={(next, log) => (set({ ...next }), toast(log, 'ok'))} />
      {levelUp && <LevelUpDialog ch={ch} content={content} onClose={() => setLevelUp(false)} onApply={(next) => (set(next), setLevelUp(false), toast(`${ch.name} reached level ${next.level}!`, 'ok'))} />}
    </div>
  );
}

function Tracker({ icon, label, marked, total, tone, onChange, readOnly, crossed }: { icon: ReactNode; label: string; marked: number; total: number; tone: 'danger' | 'fear' | 'hope' | 'accent'; onChange: (n: number) => void; readOnly?: boolean; crossed?: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex w-32 items-center gap-2 text-sm">{icon}{label}</div>
      <Pips total={total} marked={marked} tone={tone} onChange={readOnly ? undefined : onChange} label={label} crossed={crossed} />
      <span className="ml-auto text-sm tabular-nums text-muted">{marked}/{total}</span>
    </div>
  );
}

const DeathMove = ({ title, text, onClick }: { title: string; text: string; onClick: () => void }) => (
  <button onClick={onClick} className="rounded-xl border border-danger/40 bg-danger/5 p-3 text-left hover:bg-danger/10">
    <div className="font-display font-semibold text-danger">{title}</div>
    <div className="text-xs text-muted">{text}</div>
  </button>
);

function Card({ k, action }: { k: { id: string; name: string; domain: string; type: string; level: number; recallCost: number; text: string }; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-line bg-bg2 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-display font-semibold">{k.name}</span>
        <span className="flex gap-1"><Badge tone="accent">{k.domain}</Badge><Badge>Lv {k.level}</Badge><Badge>{k.type}</Badge></span>
      </div>
      <Md className="mt-1 text-xs" text={k.text} />
      {action && <div className="mt-2 flex justify-end">{action}</div>}
    </div>
  );
}

function AddLine({ placeholder, onAdd, suggestions }: { placeholder: string; onAdd: (t: string) => void; suggestions?: string[] }) {
  const [t, setT] = useState('');
  const id = useMemo(() => `dl-${Math.random().toString(36).slice(2)}`, []);
  return (
    <form className="flex gap-2 pt-1" onSubmit={(e) => (e.preventDefault(), t.trim() && (onAdd(t.trim()), setT('')))}>
      <Input value={t} onChange={(e) => setT(e.target.value)} placeholder={placeholder} list={suggestions ? id : undefined} />
      {suggestions && <datalist id={id}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>}
      <Button type="submit" size="md" icon={<Plus className="size-4" />}>Add</Button>
    </form>
  );
}

function EquipmentEditor({ ch, set, content, readOnly }: { ch: CharacterData; set: (p: Partial<CharacterData>) => void; content: Srd; readOnly?: boolean }) {
  const tier = tierFor(ch.level);
  const ok = (t: number) => t <= tier;
  return (
    <div className="grid gap-3 md:grid-cols-3">
      <Field label="Primary weapon">
        <Select disabled={readOnly} value={ch.primaryWeaponId} onChange={(e) => set({ primaryWeaponId: e.target.value })}>
          {content.weapons.filter((w) => w.category === 'Primary' && ok(w.tier)).map((w) => <option key={w.id} value={w.id}>T{w.tier} {w.name} ({w.damage})</option>)}
        </Select>
      </Field>
      <Field label="Secondary weapon">
        <Select disabled={readOnly} value={ch.secondaryWeaponId ?? ''} onChange={(e) => set({ secondaryWeaponId: e.target.value || undefined })}>
          <option value="">None</option>
          {content.weapons.filter((w) => w.category === 'Secondary' && ok(w.tier)).map((w) => <option key={w.id} value={w.id}>T{w.tier} {w.name} ({w.damage})</option>)}
        </Select>
      </Field>
      <Field label="Armor">
        <Select disabled={readOnly} value={ch.armorId} onChange={(e) => set({ armorId: e.target.value, armorMarked: 0 })}>
          {content.armor.filter((a) => ok(a.tier)).map((a) => <option key={a.id} value={a.id}>T{a.tier} {a.name} ({a.thresholds.join('/')}, {a.score})</option>)}
        </Select>
      </Field>
      <p className="text-xs text-muted md:col-span-3">Showing equipment up to your tier ({tier}). Changing armor clears its marked slots.</p>
    </div>
  );
}

function RestDialog({ kind, onClose, ch, hopeMax, onDone }: { kind: RestKind | null; onClose: () => void; ch: CharacterData; hopeMax: number; onDone: (next: CharacterData, log: string) => void }) {
  const [picks, setPicks] = useState<RestMoveId[]>([]);
  const [withParty, setWithParty] = useState(false);
  if (!kind) return null;
  const moves = REST_MOVES[kind];
  const apply = () => {
    let next = ch;
    const parts: string[] = [];
    for (const m of picks) {
      const r = applyRestMove(next, kind, m, { withParty, hopeMax });
      next = r.character;
      parts.push(r.summary + (r.rolled ? ` (rolled ${r.rolled})` : ''));
    }
    onDone(next, `${kind === 'short' ? 'Short' : 'Long'} rest: ${parts.join('; ')}.`);
    setPicks([]);
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={kind === 'short' ? 'Short rest (about an hour)' : 'Long rest (several hours)'} footer={<Button variant="primary" disabled={picks.length !== 2} onClick={apply}>Rest</Button>}>
      <p className="mb-3 text-sm text-muted">Choose two downtime moves (you may pick the same one twice). Your GM gains Fear when the party rests.</p>
      <div className="space-y-2">
        {moves.map((m) => {
          const n = picks.filter((p) => p === m.id).length;
          return (
            <div key={m.id} className={cx('flex items-center gap-3 rounded-xl border p-3', n ? 'border-accent bg-accent/10' : 'border-line')}>
              <div className="flex-1"><div className="font-semibold">{m.label}</div><div className="text-xs text-muted">{m.text}</div></div>
              <Button size="sm" disabled={picks.length >= 2} onClick={() => setPicks([...picks, m.id])}>+</Button>
              <Button size="sm" variant="ghost" disabled={!n} onClick={() => setPicks(picks.filter((_, i) => i !== picks.lastIndexOf(m.id)))}>−</Button>
              <span className="w-4 text-center">{n}</span>
            </div>
          );
        })}
      </div>
      {picks.includes('prepare') && <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={withParty} onChange={(e) => setWithParty(e.target.checked)} /> Preparing with party members (2 Hope each)</label>}
    </Modal>
  );
}

function BeastformPanel({ ch, set, content, readOnly }: { ch: CharacterData; set: (p: Partial<CharacterData>) => void; content: Srd; readOnly?: boolean }) {
  const forms = availableBeastforms(ch, content);
  const current = forms.find((f) => f.id === ch.beastformId);
  const stats = current && beastformStats(current);
  return (
    <Panel title={<span className="flex items-center gap-2"><PawPrint className="size-4" /> Beastform</span>}>
      <Select disabled={readOnly} value={ch.beastformId ?? ''} onChange={(e) => set({ beastformId: e.target.value || null, ...(e.target.value && !ch.beastformId ? { stressMarked: ch.stressMarked + 1 } : {}) })}>
        <option value="">Not transformed</option>
        {forms.map((f) => <option key={f.id} value={f.id}>T{f.tier} {f.name}</option>)}
      </Select>
      <p className="mt-2 text-xs text-muted">Transforming marks a Stress. Marking your last Hit Point drops you out of Beastform.</p>
      {stats && <div className="mt-2 text-xs"><div>{stats.examples}</div>{stats.advantages && <div className="text-muted">Advantage on: {stats.advantages}</div>}</div>}
    </Panel>
  );
}

function CompanionPanel({ ch, set, subclassRank, readOnly }: { ch: CharacterData; set: (p: Partial<CharacterData>) => void; subclassRank: number; readOnly?: boolean }) {
  const comp = ch.companion ?? newCompanion();
  const s = companionStats(comp, ch, subclassRank);
  const upd = (p: Partial<typeof comp>) => set({ companion: { ...comp, ...p } });
  return (
    <Panel title={<span className="flex items-center gap-2"><Sparkles className="size-4" /> Companion</span>}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Name"><Input disabled={readOnly} value={comp.name} onChange={(e) => upd({ name: e.target.value })} /></Field>
        <Field label="Animal"><Input disabled={readOnly} value={comp.kind} onChange={(e) => upd({ kind: e.target.value })} /></Field>
      </div>
      <div className="mt-2 flex gap-2 text-xs"><Badge>Evasion {s.evasion}</Badge><Badge>{s.die} {comp.damageType}</Badge><Badge>{s.range}</Badge></div>
      <div className="mt-2"><Pips total={s.stressMax} marked={comp.stressMarked} tone="fear" label="Companion Stress" onChange={readOnly ? undefined : (n) => upd({ stressMarked: n })} /></div>
      <div className="mt-3 text-xs text-muted">Upgrades ({comp.upgrades.length}/{s.upgradesAllowed})</div>
      <div className="mt-1 flex flex-wrap gap-1">
        {(Object.keys(COMPANION_UPGRADES) as CompanionUpgrade[]).map((u) => {
          const n = comp.upgrades.filter((x) => x === u).length;
          const can = !readOnly && comp.upgrades.length < s.upgradesAllowed && (COMPANION_UPGRADES[u].repeat || n === 0);
          return (
            <button key={u} title={COMPANION_UPGRADES[u].text} disabled={!can && !n} onClick={() => upd({ upgrades: can ? [...comp.upgrades, u] : comp.upgrades.filter((_, i) => i !== comp.upgrades.lastIndexOf(u)) })} className={cx('rounded-full border px-2 py-0.5 text-[11px] disabled:opacity-40', n ? 'border-accent bg-accent/15' : 'border-line text-muted')}>
              {COMPANION_UPGRADES[u].label}{n > 1 ? ` ×${n}` : ''}
            </button>
          );
        })}
      </div>
    </Panel>
  );
}
