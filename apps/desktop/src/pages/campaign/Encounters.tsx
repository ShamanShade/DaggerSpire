import { useMemo, useState } from 'react';
import { Swords, Plus, Shuffle, Play, Square, Trash2, Copy, Dices, Map as MapIcon, Flame, Timer, Search, Minus, Star, Library } from 'lucide-react';
import {
  BP_ADJUSTMENTS, adversaryAttack, battleBudget, derive, suggestEncounter, tierFor, uid,
  type AdversaryDef, type BpAdjustment, type CampaignRecord, type EncounterData, type EnvironmentDef, type SceneData, type Token,
} from '@daggerspire/core';
import { navigate, useApp } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Empty, IconButton, Input, Modal, PageHeader, Panel, Pips, SearchBox, Select, Tabs, Textarea, cx, useConfirm } from '../../ui/kit.tsx';
import { Md, useAutosave, SaveState } from '../../ui/widgets.tsx';
import { RollCard, useRoller } from '../Dice.tsx';

export function AdversaryBlock({ a, className, compact }: { a: AdversaryDef; className?: string; compact?: boolean }) {
  return (
    <div className={cx('rounded-xl border border-line bg-bg2 p-3 text-sm', className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-display font-semibold">{a.name}</span>
        <Badge>Tier {a.tier}</Badge><Badge tone="fear">{a.type}</Badge>{a.homebrew && <Badge tone="accent">Homebrew</Badge>}
      </div>
      {!compact && <p className="mt-1 text-xs italic text-muted">{a.description}</p>}
      <div className="mt-2 grid grid-cols-4 gap-1 text-center text-xs">
        <div className="rounded bg-panel2 p-1"><div className="text-faint">Difficulty</div><b>{a.difficulty}</b></div>
        <div className="rounded bg-panel2 p-1"><div className="text-faint">Thresholds</div><b>{a.thresholds}</b></div>
        <div className="rounded bg-panel2 p-1"><div className="text-faint">HP</div><b>{a.hp}</b></div>
        <div className="rounded bg-panel2 p-1"><div className="text-faint">Stress</div><b>{a.stress}</b></div>
      </div>
      <div className="mt-2 text-xs"><b>ATK {a.attack.bonus}</b> · {a.attack.name} · {a.attack.range} · {a.attack.damage}{a.experience && <> · <b>Exp:</b> {a.experience}</>}</div>
      {!compact && a.motives && <div className="mt-1 text-xs text-muted"><b>Motives:</b> {a.motives}</div>}
      {!compact && <div className="mt-2 space-y-1">{a.features.map((f) => <Md key={f.name} className="text-xs" text={`**${f.name}${f.kind ? ` — ${f.kind}` : ''}:** ${f.text}`} />)}</div>}
    </div>
  );
}

export default function Encounters() {
  const c = useCampaign();
  const app = useApp();
  const [tab, setTab] = useState<'encounters' | 'adversaries' | 'environments'>('encounters');
  const encounters = c.list('encounter').sort((a, b) => (a.data.status === 'active' ? -1 : 0) - (b.data.status === 'active' ? -1 : 0) || b.updatedAt - a.updatedAt);
  const id = app.route.query.get('id') ?? encounters.find((e) => e.data.status === 'active')?.id;
  const sel = id ? c.get<'encounter'>(id) : undefined;
  const pcs = c.list('character').filter((r) => !r.data.dead);
  const partyTier = Math.max(1, ...pcs.map((p) => tierFor(p.data.level)));
  const create = async (adversaries: AdversaryDef[] = [], name = 'New encounter') => {
    const r = await c.create('encounter', {
      name, partyIds: pcs.map((p) => p.id),
      adversaries: adversaries.map((a, i) => ({ key: uid(), adversaryId: a.id, label: `${a.name}${adversaries.filter((x) => x.id === a.id).length > 1 ? ` ${adversaries.slice(0, i + 1).filter((x) => x.id === a.id).length}` : ''}`, hpMarked: 0, stressMarked: 0, notes: '' })),
    });
    navigate(`/c/${c.key}/encounters?id=${r.id}`);
  };
  return (
    <>
      <PageHeader title="Encounters" icon={<Swords />} subtitle="Build fights with the Battle Point budget, then run them live." actions={
        <>
          <Button icon={<Shuffle className="size-4" />} onClick={() => void create(suggestEncounter(c.content.adversaries.filter((a) => a.tier === partyTier), Math.max(1, pcs.length), partyTier), 'Random encounter')}>Random encounter</Button>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => void create()}>New encounter</Button>
        </>
      } />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ id: 'encounters', label: 'Encounters' }, { id: 'adversaries', label: 'Adversary library' }, { id: 'environments', label: 'Environments' }]} />
      {tab === 'encounters' && (
        <div className="grid gap-5 xl:grid-cols-[260px_1fr]">
          <aside className="space-y-1">
            {encounters.length === 0 && <p className="text-sm text-muted">No encounters yet.</p>}
            {encounters.map((e) => (
              <button key={e.id} onClick={() => navigate(`/c/${c.key}/encounters?id=${e.id}`)} className={cx('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm', e.id === sel?.id ? 'bg-accent/15' : 'hover:bg-panel2')}>
                <span className="truncate">{e.data.name || 'Untitled'}</span>
                <Badge tone={e.data.status === 'active' ? 'danger' : e.data.status === 'done' ? 'neutral' : 'accent'}>{e.data.status}</Badge>
              </button>
            ))}
          </aside>
          {sel ? <EncounterView key={sel.id} rec={sel} partyTier={partyTier} /> : <Empty title="Pick or create an encounter" icon={<Swords className="size-8" />} />}
        </div>
      )}
      {tab === 'adversaries' && <AdversaryLibrary onAdd={sel ? (a) => void c.update(sel, { adversaries: [...sel.data.adversaries, { key: uid(), adversaryId: a.id, label: a.name, hpMarked: 0, stressMarked: 0, notes: '' }] }) : undefined} />}
      {tab === 'environments' && <EnvironmentLibrary />}
    </>
  );
}

function EncounterView({ rec, partyTier }: { rec: CampaignRecord<'encounter'>; partyTier: number }) {
  const c = useCampaign();
  const ask = useConfirm();
  const { roll } = useRoller();
  const [d, setD] = useState<EncounterData>(rec.data);
  const [adding, setAdding] = useState(false);
  const [last, setLast] = useState<any>(null);
  const state = useAutosave(d, (data) => c.save({ ...rec, data }), 400);
  const set = (patch: Partial<EncounterData>) => setD((x) => ({ ...x, ...patch }));
  const log = (text: string) => set({ log: [...d.log, { at: Date.now(), text }].slice(-200) });
  const advOf = (id: string) => c.content.adversaries.find((a) => a.id === id);
  const party = c.list('character').filter((p) => d.partyIds.includes(p.id));
  const bp = battleBudget(Math.max(1, party.length), partyTier, d.adversaries.map((a) => advOf(a.adversaryId)).filter((a): a is AdversaryDef => !!a), d.bp);
  const env = c.content.environments.find((e) => e.id === d.environmentId);
  const spotlight = c.campaign.state.spotlight;
  const start = async () => {
    set({ status: 'active', log: [...d.log, { at: Date.now(), text: 'Encounter started.' }] });
    await c.setState({ activeEncounterId: rec.id, spotlight: null });
    if (rec.visibility === 'gm' && (await ask({ title: 'Show this encounter to players?', body: 'They will see who is on the field and how hurt they look, but not stats, names of hidden foes, or your notes.', confirm: 'Show it' })))
      await c.save({ ...rec, data: { ...d, status: 'active' }, visibility: 'party' });
  };
  const end = async () => {
    set({ status: 'done', log: [...d.log, { at: Date.now(), text: 'Encounter ended.' }] });
    await c.setState({ activeEncounterId: null, spotlight: null });
  };
  const attack = async (key: string) => {
    const e = d.adversaries.find((x) => x.key === key)!;
    const a = advOf(e.adversaryId);
    if (!a) return;
    const atk = adversaryAttack(a);
    const r = await roll({ type: 'formula', formula: atk.toHit, label: `${e.label} — ${a.attack.name}${atk.bonusNote ? ` (${atk.bonusNote})` : ''}`, who: e.label, visibility: 'gm' });
    if (r) setLast(r);
  };
  const damage = async (key: string) => {
    const e = d.adversaries.find((x) => x.key === key)!;
    const a = advOf(e.adversaryId);
    if (!a) return;
    const atk = adversaryAttack(a);
    if (atk.damage) {
      const r = await roll({ type: 'formula', formula: atk.damage, label: `${e.label} damage`, who: e.label, visibility: 'public' });
      if (r) setLast(r);
    } else if (atk.flatDamage != null) log(`${e.label} deals ${atk.flatDamage} damage.`);
  };
  const toScene = async () => {
    let scene = d.sceneId ? c.get<'scene'>(d.sceneId) : undefined;
    if (!scene) scene = await c.create('scene', { name: d.name || 'Encounter', encounterId: rec.id });
    const sd = scene.data as SceneData;
    const size = sd.grid.size || 70;
    const existing = new Set(sd.tokens.map((t) => t.adversaryKey ?? t.characterId));
    const tokens: Token[] = [
      ...party.filter((p) => !existing.has(p.id)).map((p, i) => ({ id: uid(), name: p.data.name, image: p.data.tokenImage ?? p.data.portrait, color: '#5cae74', x: size * (1.5 + i), y: size * 1.5, size: 1, hidden: false, locked: false, characterId: p.id, controlledBy: [p.ownerId] })),
      ...d.adversaries.filter((a) => !existing.has(a.key)).map((a, i) => ({ id: uid(), name: a.label, color: '#d9534f', x: size * (1.5 + i), y: size * 5.5, size: 1, hidden: true, locked: false, adversaryKey: a.key, controlledBy: [] })),
    ];
    await c.save({ ...scene, data: { ...sd, tokens: [...sd.tokens, ...tokens] } });
    set({ sceneId: scene.id });
    // Going live is the GM's call: the tabletop's “Show to players” button reveals the scene.
    navigate(`/c/${c.key}/tabletop?id=${scene.id}`);
  };
  const upd = (key: string, patch: Partial<EncounterData['adversaries'][number]>) => set({ adversaries: d.adversaries.map((a) => (a.key === key ? { ...a, ...patch } : a)) });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-panel p-4">
        <Input value={d.name} onChange={(e) => set({ name: e.target.value })} className="w-64 font-display text-lg" />
        <Select value={d.difficulty} onChange={(e) => set({ difficulty: e.target.value as EncounterData['difficulty'] })} className="w-36">{['easy', 'standard', 'hard', 'deadly'].map((x) => <option key={x}>{x}</option>)}</Select>
        <div className={cx('rounded-lg px-3 py-1 text-sm font-semibold', bp.left < 0 ? 'bg-danger/15 text-danger' : bp.left === 0 ? 'bg-ok/15 text-ok' : 'bg-accent/15 text-accent')} title="Battle Points: 3 × PCs + 2, adjusted">
          Battle Points {bp.spent}/{bp.budget}
        </div>
        <SaveState state={state} />
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          <Button icon={<MapIcon className="size-4" />} onClick={() => void toScene()}>{d.sceneId ? 'Update scene' : 'Put on tabletop'}</Button>
          {d.status !== 'active' ? <Button variant="primary" icon={<Play className="size-4" />} onClick={() => void start()}>Start</Button> : <Button variant="danger" icon={<Square className="size-4" />} onClick={() => void end()}>End</Button>}
          <IconButton label="Delete encounter" onClick={async () => (await ask({ title: 'Delete this encounter?', danger: true })) && (await c.remove(rec), navigate(`/c/${c.key}/encounters`))}><Trash2 className="size-4" /></IconButton>
        </div>
      </div>
      <div className="flex flex-wrap gap-1 text-xs">
        {(Object.keys(BP_ADJUSTMENTS) as BpAdjustment[]).map((k) => {
          const adj = BP_ADJUSTMENTS[k];
          const on = bp.applied.includes(k);
          return <button key={k} disabled={adj.auto} onClick={() => set({ bp: on ? (d.bp ?? []).filter((x) => x !== k) : [...(d.bp ?? []), k] })} className={cx('rounded-full border px-2 py-0.5', on ? 'border-accent bg-accent/15' : 'border-line text-muted', adj.auto && 'cursor-default')}>{adj.label} ({adj.bp > 0 ? '+' : ''}{adj.bp}){adj.auto ? ' · auto' : ''}</button>;
        })}
      </div>

      <div className="grid gap-4 2xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <Panel title="Party & spotlight" actions={<Button size="sm" variant={spotlight === 'gm' ? 'fear' : 'ghost'} onClick={() => void c.setState({ spotlight: 'gm' })}>GM spotlight</Button>}>
            <div className="grid gap-2 md:grid-cols-2">
              {c.list('character').map((p) => {
                const dd = derive(p.data, c.content);
                const inIt = d.partyIds.includes(p.id);
                return (
                  <div key={p.id} className={cx('rounded-xl border p-3', spotlight === p.id ? 'border-hope shadow-[0_0_16px_-4px_var(--hope)]' : 'border-line', !inIt && 'opacity-40')}>
                    <div className="flex items-center gap-2">
                      <input type="checkbox" checked={inIt} onChange={(e) => set({ partyIds: e.target.checked ? [...d.partyIds, p.id] : d.partyIds.filter((x) => x !== p.id) })} />
                      <b className="flex-1 truncate">{p.data.name}</b>
                      <span className="text-xs text-muted">Evasion {dd.evasion}</span>
                      <IconButton label="Give the spotlight" className={spotlight === p.id ? 'text-hope' : ''} onClick={() => void c.setState({ spotlight: p.id })}><Star className="size-4" /></IconButton>
                    </div>
                    <div className="mt-1 space-y-1">
                      <Pips total={dd.hpMax} marked={p.data.hpMarked} tone="danger" label="HP" onChange={(n) => void c.update(p, { hpMarked: n })} />
                      <Pips total={dd.stressMax} marked={p.data.stressMarked} tone="fear" label="Stress" onChange={(n) => void c.update(p, { stressMarked: n })} />
                    </div>
                  </div>
                );
              })}
              {c.list('character').length === 0 && <p className="text-sm text-muted">No characters in this campaign yet.</p>}
            </div>
          </Panel>
          <Panel title={`Adversaries (${d.adversaries.length})`} actions={<Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Add</Button>}>
            <div className="grid gap-3 lg:grid-cols-2">
              {d.adversaries.map((e) => {
                const a = advOf(e.adversaryId);
                if (!a) return <div key={e.key} className="text-sm text-danger">Unknown adversary {e.adversaryId}</div>;
                const down = e.hpMarked >= a.hp;
                return (
                  <div key={e.key} className={cx('rounded-xl border bg-bg2 p-3', down ? 'border-line opacity-50' : 'border-fear/40')}>
                    <div className="flex items-center gap-2">
                      <Input value={e.label} onChange={(ev) => upd(e.key, { label: ev.target.value })} className="h-8 flex-1 font-semibold" />
                      <IconButton label="Duplicate" onClick={() => set({ adversaries: [...d.adversaries, { ...e, key: uid(), label: `${e.label} (2)`, hpMarked: 0, stressMarked: 0 }] })}><Copy className="size-4" /></IconButton>
                      <IconButton label="Remove" onClick={() => set({ adversaries: d.adversaries.filter((x) => x.key !== e.key) })}><Trash2 className="size-4" /></IconButton>
                    </div>
                    <div className="mt-1 text-xs text-muted">T{a.tier} {a.type} · Difficulty {a.difficulty} · Thresholds {a.thresholds}</div>
                    <div className="mt-2 space-y-1">
                      <div className="flex items-center gap-2 text-xs"><span className="w-12 text-muted">HP</span><Pips total={a.hp} marked={e.hpMarked} tone="danger" label="HP" onChange={(n) => (upd(e.key, { hpMarked: n }), n >= a.hp && log(`${e.label} is defeated.`))} /></div>
                      <div className="flex items-center gap-2 text-xs"><span className="w-12 text-muted">Stress</span><Pips total={a.stress} marked={e.stressMarked} tone="fear" label="Stress" onChange={(n) => upd(e.key, { stressMarked: n })} /></div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <Button size="sm" icon={<Dices className="size-3.5" />} onClick={() => void attack(e.key)}>Attack {a.attack.bonus}</Button>
                      <Button size="sm" variant="ghost" onClick={() => void damage(e.key)}>{a.attack.damage}</Button>
                      {['Hidden', 'Restrained', 'Vulnerable'].map((k) => {
                        const on = e.conditions?.includes(k);
                        return <button key={k} onClick={() => upd(e.key, { conditions: on ? e.conditions!.filter((x) => x !== k) : [...(e.conditions ?? []), k] })} className={cx('rounded-full border px-2 py-0.5 text-[11px]', on ? 'border-danger bg-danger/15 text-danger' : 'border-line text-muted')}>{k}</button>;
                      })}
                    </div>
                    <details className="mt-2"><summary className="cursor-pointer text-xs text-muted">Features & notes</summary>
                      <div className="mt-1 space-y-1">{a.features.map((f) => <Md key={f.name} className="text-xs" text={`**${f.name}:** ${f.text}`} />)}</div>
                      <Textarea className="mt-2 min-h-12 text-xs" value={e.notes} onChange={(ev) => upd(e.key, { notes: ev.target.value })} placeholder="Notes (GM only)" />
                    </details>
                  </div>
                );
              })}
            </div>
            {d.adversaries.length === 0 && <p className="text-sm text-muted">Add adversaries from the library, or roll a random encounter.</p>}
          </Panel>
        </div>
        <div className="space-y-4">
          {last && <RollCard r={last} fresh />}
          <Panel title={<span className="flex items-center gap-2"><Flame className="size-4" /> Environment</span>}>
            <Select value={d.environmentId ?? ''} onChange={(e) => set({ environmentId: e.target.value || null })}>
              <option value="">None</option>
              {[1, 2, 3, 4].map((t) => <optgroup key={t} label={`Tier ${t}`}>{c.content.environments.filter((e) => e.tier === t).map((e) => <option key={e.id} value={e.id}>{e.name} ({e.type})</option>)}</optgroup>)}
            </Select>
            {env && <EnvironmentBlock e={env} className="mt-3" />}
          </Panel>
          <Panel title={<span className="flex items-center gap-2"><Timer className="size-4" /> Countdowns</span>} actions={<Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => set({ countdowns: [...d.countdowns, { key: uid(), name: 'Countdown', value: 6, max: 6 }] })}>Add</Button>}>
            {d.countdowns.length === 0 && <p className="text-sm text-muted">Track rituals, reinforcements and collapsing ceilings. Names starting with “(GM)” stay hidden from players.</p>}
            {d.countdowns.map((k) => (
              <div key={k.key} className="mb-2 flex items-center gap-2">
                <Input value={k.name} onChange={(e) => set({ countdowns: d.countdowns.map((x) => (x.key === k.key ? { ...x, name: e.target.value } : x)) })} className="h-8 flex-1" />
                <IconButton label="Tick down" onClick={() => set({ countdowns: d.countdowns.map((x) => (x.key === k.key ? { ...x, value: Math.max(0, x.value - 1) } : x)) })}><Minus className="size-4" /></IconButton>
                <span className={cx('w-12 text-center font-display text-lg', k.value === 0 && 'text-danger')}>{k.value}/{k.max}</span>
                <IconButton label="Tick up" onClick={() => set({ countdowns: d.countdowns.map((x) => (x.key === k.key ? { ...x, value: Math.min(x.max, x.value + 1) } : x)) })}><Plus className="size-4" /></IconButton>
                <IconButton label="Remove" onClick={() => set({ countdowns: d.countdowns.filter((x) => x.key !== k.key) })}><Trash2 className="size-4" /></IconButton>
              </div>
            ))}
          </Panel>
          <Panel title="GM notes"><Textarea value={d.notes} onChange={(e) => set({ notes: e.target.value })} className="min-h-24" /></Panel>
          <Panel title="Encounter log" bodyClass="max-h-64 overflow-y-auto">
            <form className="mb-2" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget.elements.namedItem('t') as HTMLInputElement; if (f.value.trim()) (log(f.value.trim()), (f.value = '')); }}><Input name="t" placeholder="Add to the log… (start with (GM) to hide)" /></form>
            {[...d.log].reverse().map((l, i) => <div key={i} className="border-b border-line/40 py-1 text-xs"><span className="text-faint">{new Date(l.at).toLocaleTimeString()}</span> {l.text}</div>)}
          </Panel>
        </div>
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} wide="xl" title="Add adversaries">
        <AdversaryLibrary onAdd={(a) => set({ adversaries: [...d.adversaries, { key: uid(), adversaryId: a.id, label: a.name, hpMarked: 0, stressMarked: 0, notes: '' }] })} defaultTier={partyTier} />
      </Modal>
    </div>
  );
}

export function EnvironmentBlock({ e, className }: { e: EnvironmentDef; className?: string }) {
  return (
    <div className={cx('rounded-xl border border-line bg-bg2 p-3 text-sm', className)}>
      <div className="flex flex-wrap items-center gap-1.5"><span className="font-display font-semibold">{e.name}</span><Badge>Tier {e.tier}</Badge><Badge>{e.type}</Badge>{e.difficulty && <Badge tone="fear">Difficulty {e.difficulty}</Badge>}</div>
      <p className="mt-1 text-xs italic text-muted">{e.description}</p>
      {e.impulses && <div className="mt-1 text-xs"><b>Impulses:</b> {e.impulses}</div>}
      {e.potentialAdversaries && <div className="mt-1 text-xs"><b>Potential adversaries:</b> {e.potentialAdversaries}</div>}
      <div className="mt-2 space-y-1">{e.features.map((f) => <Md key={f.name} className="text-xs" text={`**${f.name}${f.kind ? ` — ${f.kind}` : ''}:** ${f.text}`} />)}</div>
    </div>
  );
}

export function AdversaryLibrary({ onAdd, defaultTier }: { onAdd?: (a: AdversaryDef) => void; defaultTier?: number }) {
  const c = useCampaign();
  const [q, setQ] = useState('');
  const [tier, setTier] = useState<number | 0>(defaultTier ?? 0);
  const [type, setType] = useState('');
  const types = useMemo(() => [...new Set(c.content.adversaries.map((a) => a.type))].sort(), [c.content]);
  const list = c.content.adversaries.filter((a) => (!tier || a.tier === tier) && (!type || a.type === type) && (a.name + a.description).toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchBox value={q} onChange={setQ} className="w-64" />
        <Select value={String(tier)} onChange={(e) => setTier(Number(e.target.value))} className="w-32"><option value="0">All tiers</option>{[1, 2, 3, 4].map((t) => <option key={t} value={t}>Tier {t}</option>)}</Select>
        <Select value={type} onChange={(e) => setType(e.target.value)} className="w-36"><option value="">All roles</option>{types.map((t) => <option key={t}>{t}</option>)}</Select>
        <Button variant="ghost" icon={<Library className="size-4" />} onClick={() => navigate(`/c/${c.key}/homebrew?new=adversaries`)}>Create custom adversary</Button>
        <span className="ml-auto self-center text-xs text-muted">{list.length} adversaries</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {list.slice(0, 120).map((a) => (
          <div key={a.id} className="relative">
            <AdversaryBlock a={a} />
            {onAdd && <Button size="sm" variant="primary" className="absolute right-3 top-3" icon={<Plus className="size-3.5" />} onClick={() => onAdd(a)}>Add</Button>}
          </div>
        ))}
      </div>
      {list.length === 0 && <Empty title="No matches" icon={<Search className="size-8" />} />}
    </div>
  );
}

function EnvironmentLibrary() {
  const c = useCampaign();
  const [q, setQ] = useState('');
  const [tier, setTier] = useState(0);
  const list = c.content.environments.filter((e) => (!tier || e.tier === tier) && (e.name + e.description).toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <div className="mb-3 flex gap-2">
        <SearchBox value={q} onChange={setQ} className="w-64" />
        <Select value={String(tier)} onChange={(e) => setTier(Number(e.target.value))} className="w-32"><option value="0">All tiers</option>{[1, 2, 3, 4].map((t) => <option key={t} value={t}>Tier {t}</option>)}</Select>
        <Button variant="ghost" icon={<Library className="size-4" />} onClick={() => navigate(`/c/${c.key}/homebrew?new=environments`)}>Create custom environment</Button>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">{list.map((e) => <EnvironmentBlock key={e.id} e={e} />)}</div>
    </div>
  );
}
