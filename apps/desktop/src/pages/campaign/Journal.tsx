import { NotebookPen } from 'lucide-react';
import { type NoteData } from '@daggerspire/core';
import { useApp } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { Field, Input, PageHeader, Select, Tabs } from '../../ui/kit.tsx';
import { EntityWorkspace } from '../../ui/EntityWorkspace.tsx';
import { RecordChip, RichText, RichView, TagInput } from '../../ui/widgets.tsx';
import { navigate } from '../../lib/app.tsx';

const SCOPES: Record<NoteData['scope'], string> = {
  personal: 'Personal', character: 'Character journal', gm: 'GM journal', campaign: 'Campaign journal', session: 'Session notes',
  npc: 'NPC notes', location: 'Location notes', quest: 'Quest notes', lore: 'Lore',
};

export default function Journal() {
  const c = useCampaign();
  const app = useApp();
  const scope = app.route.query.get('scope') ?? 'all';
  const setScope = (s: string) => navigate(`/c/${c.key}/journal?scope=${s}`);
  return (
    <>
      <PageHeader title="Journal" icon={<NotebookPen />} subtitle="Private notes stay private (even from GMs) unless you share them." />
      <Tabs className="mb-4" value={scope} onChange={setScope} tabs={[
        { id: 'all', label: 'All' }, { id: 'mine', label: 'Mine' }, { id: 'shared', label: 'Shared with the table' }, { id: 'gm', label: 'GM journal', hidden: !c.isGm },
      ]} />
      <EntityWorkspace
        kind="note"
        filter={(r) => scope === 'all' || (scope === 'mine' ? r.ownerId === c.me.id : scope === 'shared' ? r.visibility === 'party' : r.data.scope === 'gm')}
        newData={() => ({ scope: (scope === 'gm' ? 'gm' : c.isGm ? 'campaign' : 'personal') as NoteData['scope'] })}
        newVisibility={scope === 'gm' ? 'gm' : scope === 'shared' ? 'party' : 'private'}
        playersCanCreate
        groupBy={(r) => r.data.folder || SCOPES[r.data.scope]}
        listExtra={(r) => `${SCOPES[r.data.scope]}${r.ownerId !== c.me.id ? ` · ${c.members.find((m) => m.id === r.ownerId)?.name ?? ''}` : ''}`}
        secretsLabel="GM-only addendum"
        editor={({ data, set, readOnly }) => (
          <div className="space-y-3">
            <Input disabled={readOnly} value={data.title} onChange={(e) => set({ title: e.target.value })} placeholder="Title" className="font-display text-lg" />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Kind"><Select disabled={readOnly} value={data.scope} onChange={(e) => set({ scope: e.target.value as NoteData['scope'] })}>{Object.entries(SCOPES).filter(([k]) => c.isGm || k !== 'gm').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="Folder"><Input disabled={readOnly} value={data.folder} onChange={(e) => set({ folder: e.target.value })} placeholder="e.g. Act 1" /></Field>
              <Field label="Tags"><TagInput value={data.tags} onChange={(tags) => set({ tags })} /></Field>
            </div>
            {data.attachedTo && <div className="text-xs text-muted">About <RecordChip rec={c.get(data.attachedTo.id)} /></div>}
            {readOnly ? <RichView html={data.body} /> : <RichText value={data.body} onChange={(body) => set({ body })} minHeight={320} placeholder="Write… (Ctrl-click a link to follow it)" />}
          </div>
        )}
      />
    </>
  );
}
