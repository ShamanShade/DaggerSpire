import { useState } from 'react';
import { Skull, Plus, Trash2, Swords } from 'lucide-react';
import { type NpcData } from '@daggerspire/core';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Field, IconButton, Input, PageHeader, Select, Tabs, Textarea, Toggle } from '../../ui/kit.tsx';
import { EntityWorkspace } from '../../ui/EntityWorkspace.tsx';
import { ImagePicker, RecordChip, RecordSelect, RichText, TagInput } from '../../ui/widgets.tsx';
import { Relationships, RelationshipGraph } from '../../ui/Relations.tsx';
import { AdversaryBlock } from './Encounters.tsx';

export default function Npcs() {
  const c = useCampaign();
  const [tab, setTab] = useState<'list' | 'graph'>('list');
  const templates = c.list('npc').filter((n) => n.data.template);
  return (
    <>
      <PageHeader title="NPCs" icon={<Skull />} subtitle={c.isGm ? 'Everyone your players meet. Secrets stay GM-only.' : 'People you have met.'} />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ id: 'list', label: 'Database' }, { id: 'graph', label: 'Relationship graph' }]} />
      {tab === 'graph' ? (
        <RelationshipGraph kinds={['npc', 'character', 'faction', 'location']} />
      ) : (
        <EntityWorkspace
          kind="npc"
          groupBy={(r) => (r.data.template ? 'Templates' : r.data.occupation ? 'People' : 'People')}
          listExtra={(r) => [r.data.occupation, c.get(r.data.factionId)?.data && (c.get<'faction'>(r.data.factionId)!.data.name)].filter(Boolean).join(' · ')}
          sidebarTop={c.isGm && templates.length > 0 && (
            <Select value="" onChange={async (e) => {
              const t = templates.find((x) => x.id === e.target.value);
              if (t) await c.create('npc', { ...structuredClone(t.data), name: `${t.data.name} (new)`, template: false });
            }}>
              <option value="">New from template…</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.data.name}</option>)}
            </Select>
          )}
          editor={({ rec, data, set, readOnly }) => <NpcEditor data={data} set={set} readOnly={readOnly} id={rec.id} />}
        />
      )}
    </>
  );
}

function NpcEditor({ data, set, readOnly, id }: { data: NpcData; set: (p: Partial<NpcData>) => void; readOnly: boolean; id: string }) {
  const c = useCampaign();
  const quests = c.list('quest').filter((q) => q.data.giverNpcId === id);
  const adversary = data.adversaryId ? c.content.adversaries.find((a) => a.id === data.adversaryId) : undefined;
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <ImagePicker value={data.portrait} onChange={(portrait) => set({ portrait })} label="Portrait" className="size-32" />
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input disabled={readOnly} value={data.name} onChange={(e) => set({ name: e.target.value })} className="font-display text-lg" /></Field>
          <Field label="Occupation"><Input disabled={readOnly} value={data.occupation} onChange={(e) => set({ occupation: e.target.value })} /></Field>
          <Field label="Faction"><RecordSelect kind="faction" value={data.factionId} onChange={(factionId) => set({ factionId })} /></Field>
          <Field label="Location"><RecordSelect kind="location" value={data.locationId} onChange={(locationId) => set({ locationId })} /></Field>
          <Field label="Tags"><TagInput value={data.tags} onChange={(tags) => set({ tags })} /></Field>
        </div>
      </div>
      <Field label="Description">{readOnly ? <p className="text-sm">{data.description}</p> : <RichText value={data.description} onChange={(description) => set({ description })} minHeight={100} />}</Field>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Personality"><Textarea disabled={readOnly} value={data.personality} onChange={(e) => set({ personality: e.target.value })} /></Field>
        <Field label="Background"><Textarea disabled={readOnly} value={data.background} onChange={(e) => set({ background: e.target.value })} /></Field>
      </div>
      <Field label="Dialogue notes" hint="Voice, catchphrases, what they say when asked about…"><Textarea disabled={readOnly} value={data.dialogue} onChange={(e) => set({ dialogue: e.target.value })} /></Field>
      <div>
        <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Custom fields</div>
        {data.custom.map((f, i) => (
          <div key={i} className="mb-2 flex gap-2">
            <Input disabled={readOnly} className="w-40" value={f.label} placeholder="Label" onChange={(e) => set({ custom: data.custom.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
            <Input disabled={readOnly} value={f.value} placeholder="Value" onChange={(e) => set({ custom: data.custom.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
            {!readOnly && <IconButton label="Remove field" onClick={() => set({ custom: data.custom.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></IconButton>}
          </div>
        ))}
        {!readOnly && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => set({ custom: [...data.custom, { label: '', value: '' }] })}>Add field</Button>}
      </div>
      {c.isGm && (
        <div className="rounded-xl border border-line bg-bg2 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Swords className="size-4" /> Encounter stats</div>
          <Select value={data.adversaryId ?? ''} onChange={(e) => set({ adversaryId: e.target.value || undefined })}>
            <option value="">No stat block</option>
            {c.content.adversaries.map((a) => <option key={a.id} value={a.id}>T{a.tier} {a.name} ({a.type})</option>)}
          </Select>
          {adversary && <AdversaryBlock a={adversary} className="mt-3" />}
          <div className="mt-3"><Toggle checked={!!data.template} onChange={(template) => set({ template })} label="Use as a template" hint="Templates appear in 'New from template'." /></div>
        </div>
      )}
      {quests.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted">Quests they give</div>
          <div className="flex flex-wrap gap-1">{quests.map((q) => <RecordChip key={q.id} rec={q} />)}</div>
        </div>
      )}
      <Relationships of={{ kind: 'npc', id }} readOnly={readOnly} />
      {data.factionId && <div className="text-xs text-muted">Member of <RecordChip rec={c.get(data.factionId)} /></div>}
      {data.template && <Badge tone="accent">Template</Badge>}
    </div>
  );
}
