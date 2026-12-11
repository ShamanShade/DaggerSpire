import { Scroll, Plus, Trash2, EyeOff, Eye, GripVertical } from 'lucide-react';
import { uid, type QuestData } from '@daggerspire/core';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Field, IconButton, Input, PageHeader, Select, cx } from '../../ui/kit.tsx';
import { EntityWorkspace } from '../../ui/EntityWorkspace.tsx';
import { RecordSelect, RichText, RichView } from '../../ui/widgets.tsx';
import { Relationships } from '../../ui/Relations.tsx';

const TYPES = { main: 'Main quest', side: 'Side quest', personal: 'Personal quest', party: 'Party quest' };
const STATUS = { available: 'Available', active: 'Active', complete: 'Complete', failed: 'Failed', archived: 'Archived' };

export default function Quests() {
  const c = useCampaign();
  return (
    <>
      <PageHeader title="Quests" icon={<Scroll />} subtitle={c.isGm ? 'Hidden objectives and unrevealed rewards stay with the GMs.' : 'Your quest journal.'} />
      <EntityWorkspace
        kind="quest"
        groupBy={(r) => STATUS[r.data.status]}
        listExtra={(r) => `${TYPES[r.data.type]} · ${r.data.objectives.filter((o) => o.done).length}/${r.data.objectives.length} objectives`}
        editor={({ rec, data, set, readOnly }) => <QuestEditor data={data} set={set} readOnly={readOnly} id={rec.id} />}
      />
    </>
  );
}

function QuestEditor({ data, set, readOnly, id }: { data: QuestData; set: (p: Partial<QuestData>) => void; readOnly: boolean; id: string }) {
  const c = useCampaign();
  const stages = data.stages.length ? data.stages : ['Stage 1'];
  const players = c.list('character');
  const progress = data.objectives.filter((o) => !o.optional);
  const pct = progress.length ? (progress.filter((o) => o.done).length / progress.length) * 100 : 0;
  const markObjective = (oid: string, done: boolean) => set({ objectives: data.objectives.map((o) => (o.id === oid ? { ...o, done } : o)) });
  return (
    <div className="space-y-4">
      <Field label="Quest"><Input disabled={readOnly} value={data.name} onChange={(e) => set({ name: e.target.value })} className="font-display text-lg" /></Field>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Type"><Select disabled={readOnly} value={data.type} onChange={(e) => set({ type: e.target.value as QuestData['type'] })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Status"><Select disabled={readOnly} value={data.status} onChange={(e) => set({ status: e.target.value as QuestData['status'] })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Given by"><RecordSelect kind="npc" value={data.giverNpcId} onChange={(giverNpcId) => set({ giverNpcId })} /></Field>
        <Field label="Where"><RecordSelect kind="location" value={data.locationId} onChange={(locationId) => set({ locationId })} /></Field>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-line"><div className="h-full bg-gradient-to-r from-accent to-hope transition-all" style={{ width: `${pct}%` }} /></div>
      <Field label="Description">{readOnly ? <RichView html={data.description} /> : <RichText value={data.description} onChange={(description) => set({ description })} minHeight={100} />}</Field>
      {(data.type === 'personal' || data.type === 'party') && (
        <Field label="Assigned to">
          <div className="flex flex-wrap gap-1">
            {players.map((p) => {
              const on = data.assignedTo.includes(p.id);
              return <button key={p.id} disabled={readOnly} onClick={() => set({ assignedTo: on ? data.assignedTo.filter((x) => x !== p.id) : [...data.assignedTo, p.id] })} className={cx('rounded-full border px-2.5 py-0.5 text-xs', on ? 'border-accent bg-accent/15' : 'border-line text-muted')}>{p.data.name || 'Unnamed'}</button>;
            })}
          </div>
        </Field>
      )}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted">Objectives</div>
          {!readOnly && <Button size="sm" variant="ghost" onClick={() => set({ stages: [...stages, `Stage ${stages.length + 1}`] })}>Add stage</Button>}
        </div>
        {stages.map((stage, si) => (
          <div key={si} className="mb-3 rounded-xl border border-line bg-bg2 p-3">
            {readOnly ? <div className="mb-1 font-display text-sm">{stage}</div> : <Input value={stage} onChange={(e) => set({ stages: stages.map((s, j) => (j === si ? e.target.value : s)) })} className="mb-2 h-8 font-display" />}
            {data.objectives.filter((o) => (o.stage ?? 0) === si).map((o) => (
              <div key={o.id} className="flex items-center gap-2 py-1">
                <GripVertical className="size-3.5 text-faint" />
                <input type="checkbox" checked={o.done} disabled={readOnly && !c.isGm} onChange={(e) => markObjective(o.id, e.target.checked)} />
                {readOnly ? <span className={cx('flex-1 text-sm', o.done && 'line-through text-muted')}>{o.text}</span> : <Input value={o.text} onChange={(e) => set({ objectives: data.objectives.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })} className="h-8 flex-1" />}
                {o.optional && <Badge>Optional</Badge>}
                {o.hidden && <Badge tone="gm"><EyeOff className="size-3" />Hidden</Badge>}
                {!readOnly && (
                  <>
                    <button className="text-xs text-muted hover:text-ink" onClick={() => set({ objectives: data.objectives.map((x) => (x.id === o.id ? { ...x, optional: !x.optional } : x)) })}>{o.optional ? 'Required' : 'Optional'}</button>
                    {c.isGm && <IconButton label={o.hidden ? 'Reveal to players' : 'Hide from players'} className="size-7" onClick={() => set({ objectives: data.objectives.map((x) => (x.id === o.id ? { ...x, hidden: !x.hidden } : x)) })}>{o.hidden ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}</IconButton>}
                    <IconButton label="Remove" className="size-7" onClick={() => set({ objectives: data.objectives.filter((x) => x.id !== o.id) })}><Trash2 className="size-3.5" /></IconButton>
                  </>
                )}
              </div>
            ))}
            {!readOnly && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => set({ stages, objectives: [...data.objectives, { id: uid(), text: '', done: false, stage: si }] })}>Objective</Button>}
          </div>
        ))}
      </div>
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Rewards</div>
        {data.rewards.map((r) => (
          <div key={r.id} className="flex items-center gap-2 py-1">
            {readOnly ? <span className="flex-1 text-sm">{r.text}</span> : <Input value={r.text} onChange={(e) => set({ rewards: data.rewards.map((x) => (x.id === r.id ? { ...x, text: e.target.value } : x)) })} className="h-8 flex-1" />}
            {c.isGm && !readOnly && <Button size="sm" variant={r.revealed ? 'subtle' : 'ghost'} icon={r.revealed ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />} onClick={() => set({ rewards: data.rewards.map((x) => (x.id === r.id ? { ...x, revealed: !x.revealed } : x)) })}>{r.revealed ? 'Revealed' : 'Hidden'}</Button>}
            {!readOnly && <IconButton label="Remove" className="size-7" onClick={() => set({ rewards: data.rewards.filter((x) => x.id !== r.id) })}><Trash2 className="size-3.5" /></IconButton>}
          </div>
        ))}
        {!readOnly && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => set({ rewards: [...data.rewards, { id: uid(), text: '', revealed: false }] })}>Reward</Button>}
        {readOnly && data.rewards.length === 0 && <p className="text-sm text-faint">Rewards appear when the GM reveals them.</p>}
      </div>
      <Relationships of={{ kind: 'quest', id }} readOnly={readOnly} />
    </div>
  );
}
