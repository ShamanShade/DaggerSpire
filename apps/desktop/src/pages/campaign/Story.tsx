import { useState } from 'react';
import { BookMarked, PenLine } from 'lucide-react';
import type { CampaignRecord, StoryData } from '@daggerspire/core';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Empty, Field, Input, PageHeader, Panel, Select } from '../../ui/kit.tsx';
import { EntityWorkspace } from '../../ui/EntityWorkspace.tsx';
import { RichText, RichView, TagInput, VisibilityBadge } from '../../ui/widgets.tsx';
import { StoryElements } from '../../ui/StoryElements.tsx';
import { Relationships } from '../../ui/Relations.tsx';

const STATUS: Record<StoryData['status'], string> = { planned: 'Planned', playing: 'Being played', done: 'Told' };
// Acts appear in the order of their earliest chapter, so "Act 10" never sorts before "Act 2".
const byOrder = (a: CampaignRecord<'story'>, b: CampaignRecord<'story'>) => a.data.order - b.data.order || a.data.title.localeCompare(b.data.title);

export default function Story() {
  const c = useCampaign();
  const [editing, setEditing] = useState(false);
  const chapters = c.list('story').sort(byOrder);
  if (editing) {
    const last = chapters.at(-1)?.data;
    return (
      <>
        <PageHeader title="Story" icon={<BookMarked />} subtitle="Chapters start GM-only. Reveal each one to the party when it's been played." />
        <Button className="mb-3" onClick={() => setEditing(false)}>Back to the story</Button>
        <EntityWorkspace
          kind="story"
          sort={byOrder}
          groupBy={(r) => r.data.act || 'No act'}
          listExtra={(r) => STATUS[r.data.status]}
          newData={() => ({ act: last?.act ?? 'Act 1', order: (last?.order ?? 0) + 10 })}
          secretsLabel="GM-only plot secrets"
          editor={({ rec, data, set, readOnly }) => (
            <div className="space-y-3">
              <Input disabled={readOnly} value={data.title} onChange={(e) => set({ title: e.target.value })} placeholder="Chapter title" className="font-display text-lg" />
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="Act"><Input disabled={readOnly} value={data.act} onChange={(e) => set({ act: e.target.value })} placeholder="Act 1" /></Field>
                <Field label="Order" hint="Lower comes first."><Input type="number" disabled={readOnly} value={data.order} onChange={(e) => set({ order: Number(e.target.value) })} /></Field>
                <Field label="Status"><Select disabled={readOnly} value={data.status} onChange={(e) => set({ status: e.target.value as StoryData['status'] })}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                <Field label="Tags"><TagInput value={data.tags} onChange={(tags) => set({ tags })} /></Field>
              </div>
              <Field label="Summary"><Input disabled={readOnly} value={data.summary} onChange={(e) => set({ summary: e.target.value })} placeholder="One line: what this chapter is about" /></Field>
              {readOnly ? <RichView html={data.body} /> : <RichText value={data.body} onChange={(body: string) => set({ body })} minHeight={260} placeholder="The story of this chapter: scenes, beats, what the party should feel…" />}
              {!readOnly && c.isGm && <StoryElements id={rec.id} data={data} set={set} />}
              <Relationships of={{ kind: 'story', id: rec.id }} readOnly={readOnly} />
            </div>
          )}
        />
      </>
    );
  }
  const acts = [...new Set(chapters.map((r) => r.data.act || 'No act'))];
  return (
    <>
      <PageHeader title="Story" icon={<BookMarked />} subtitle={c.isGm ? 'Your campaign, act by act. Players only see chapters you reveal.' : 'The tale so far.'} />
      <Panel title="The story" actions={c.isGm && <Button size="sm" variant="primary" icon={<PenLine className="size-3.5" />} onClick={() => setEditing(true)}>Edit chapters</Button>}>
        {chapters.length === 0 ? <Empty title="No story yet" icon={<BookMarked className="size-8" />}>{c.isGm ? 'Write your campaign as acts and chapters. Link NPCs, quests and places to each chapter.' : 'Nothing has been told yet.'}</Empty> : (
          <div className="space-y-6">
            {acts.map((act) => (
              <section key={act}>
                <h2 className="mb-3 font-display text-xl text-accent">{act}</h2>
                <ol className="relative ml-3 border-l-2 border-accent/40">
                  {chapters.filter((r) => (r.data.act || 'No act') === act).map((r) => (
                    <li key={r.id} className="mb-6 ml-6">
                      <span className="absolute -left-[9px] mt-1.5 size-4 rounded-full border-2 border-bg bg-accent" />
                      <div className="flex items-center gap-2 text-xs text-muted"><Badge>{STATUS[r.data.status]}</Badge><VisibilityBadge v={r.visibility} /></div>
                      <div className="font-display text-lg">{r.data.title || 'Untitled chapter'}</div>
                      {r.data.summary && <p className="text-sm italic text-muted">{r.data.summary}</p>}
                      <RichView html={r.data.body} className="text-sm" />
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}
