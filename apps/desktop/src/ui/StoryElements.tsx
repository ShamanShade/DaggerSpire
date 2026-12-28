import { useDeferredValue, useMemo, useState } from 'react';
import { FolderInput, Sparkles, X } from 'lucide-react';
import { ELEMENT_KINDS, findStoryElements, recordTitle, type CampaignRecord, type ElementKind, type RecordKind, type StoryData, type StoryElement } from '@daggerspire/core';
import { useCampaign } from '../lib/campaign.tsx';
import { aiReady, askAi, parseJsonReply } from '../lib/ai.ts';
import { Button, IconButton, Select, useAction } from './kit.tsx';
import { RecordChip, htmlToText } from './widgets.tsx';

const KNOWN: RecordKind[] = ['character', 'npc', 'location', 'faction', 'quest', 'event', 'lore'];
const KINDS = Object.keys(ELEMENT_KINDS) as ElementKind[];
const isKind = (k: unknown): k is ElementKind => KINDS.includes(k as ElementKind);
const groupOf = (r: CampaignRecord): ElementKind => (r.kind === 'character' ? 'npc' : r.kind === 'lore' && (r.data as { category?: string }).category === 'Items' ? 'item' : (r.kind as ElementKind));
const toText = (html: string) => htmlToText(html.replace(/<\/(?:p|h\d|li|blockquote)>|<br\s*\/?>/g, '$&\n'));
const toHtml = (s: string) => `<p>${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</p>`;

/** Live list of who and what a chapter names, by category, with one click to file them as campaign records. */
export function StoryElements({ id, data, set }: { id: string; data: StoryData; set: (p: Partial<StoryData>) => void }) {
  const c = useCampaign();
  const { busy, run } = useAction();
  const ai = useAction();
  const [fromAi, setFromAi] = useState<StoryElement[]>([]);
  const [moved, setMoved] = useState<Record<string, ElementKind>>({});
  const body = useDeferredValue(data.body);
  const records = KNOWN.flatMap((k) => c.list(k) as CampaignRecord[]);
  const titles = records.map((r) => `${r.id}|${recordTitle(r)}`).join('\n');
  const { found, mentioned } = useMemo(() => {
    const known = records.map((r) => ({ name: recordTitle(r), kind: r.kind, id: r.id }));
    const r = findStoryElements(toText(body), known);
    const ids = new Set((r.mentioned as typeof known).map((k) => k.id));
    const taken = new Set(known.map((k) => k.name.toLowerCase()));
    const smart = fromAi.filter((e) => !taken.has(e.name.toLowerCase()));
    const names = new Set(smart.map((e) => e.name.toLowerCase()));
    return { found: [...smart, ...r.found.filter((e) => !names.has(e.name.toLowerCase()))], mentioned: records.filter((x) => ids.has(x.id)) };
  }, [body, titles, fromAi]);
  const ignored = data.ignoredNames ?? [];
  const fresh = found.filter((e) => !ignored.includes(e.name)).map((e) => ({ ...e, kind: moved[e.name] ?? e.kind }));
  const linkedIds = new Set(c.list('link').flatMap((l) => (l.data.from.id === id ? [l.data.to.id] : l.data.to.id === id ? [l.data.from.id] : [])));
  const unlinked = mentioned.filter((r) => !linkedIds.has(r.id));

  const link = (r: CampaignRecord) => c.create('link', { from: { kind: r.kind, id: r.id }, to: { kind: 'story', id }, label: 'in the story' });
  const file = async (e: StoryElement) => {
    const text = toHtml(e.context);
    const rec =
      e.kind === 'npc' || e.kind === 'location' || e.kind === 'faction' || e.kind === 'quest'
        ? await c.create(e.kind, { name: e.name, description: text }, { visibility: 'gm' })
        : e.kind === 'event'
          ? await c.create('event', { title: e.name, body: text }, { visibility: 'gm' })
          : await c.create('lore', { title: e.name, body: text, ...(e.kind === 'item' ? { category: 'Items' } : {}) }, { visibility: 'gm' });
    await link(rec as CampaignRecord);
  };
  const fileAll = () =>
    run(async () => {
      for (const e of fresh) await file(e);
      for (const r of unlinked) await link(r);
    }, 'Filed. New entries are GM-only until you reveal them.');
  const askForMore = () =>
    ai.run(async () => {
      const reply = await askAi(
        `List every named or clearly important person, place, group, quest, event, item and piece of lore in this story chapter. Use only what the text says; invent nothing.\n` +
        `Use the key "elements": [{"name","kind":"${KINDS.join('|')}","context": one short sentence}].\n\nChapter:\n${toText(data.body)}`,
        { json: true },
      );
      const list = parseJsonReply<{ elements?: Partial<StoryElement>[] }>(reply).elements ?? [];
      setFromAi(list.filter((e) => e.name && isKind(e.kind)).map((e) => ({ name: String(e.name), kind: e.kind!, context: String(e.context ?? '') })));
    });

  const count = fresh.length + unlinked.length;
  return (
    <div className="rounded-xl border border-line bg-bg2 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted">In this chapter</div>
        <div className="ml-auto flex gap-1">
          {aiReady() && <Button size="sm" variant="ghost" icon={<Sparkles className="size-3.5" />} busy={ai.busy} onClick={() => void askForMore()}>Find more with AI</Button>}
          {count > 0 && <Button size="sm" variant="primary" icon={<FolderInput className="size-3.5" />} busy={busy} onClick={() => void fileAll()}>File all ({count})</Button>}
        </div>
      </div>
      {fresh.length + mentioned.length === 0 && <p className="text-sm text-faint">People, places and things you name in the chapter are sorted here as you write.</p>}
      <div className="space-y-3">
        {KINDS.map((k) => {
          const have = mentioned.filter((r) => groupOf(r) === k);
          const add = fresh.filter((e) => e.kind === k);
          if (have.length + add.length === 0) return null;
          return (
            <div key={k}>
              <div className="mb-1 text-xs font-semibold text-muted">{ELEMENT_KINDS[k]}</div>
              {have.length > 0 && <div className="mb-1 flex flex-wrap gap-1">{have.map((r) => <RecordChip key={r.id} rec={r} />)}</div>}
              {add.map((e) => (
                <div key={e.name} className="flex flex-wrap items-center gap-2 py-1 text-sm sm:flex-nowrap sm:py-0.5">
                  <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                    <span className="font-medium">{e.name}</span>
                    <div className="truncate text-xs text-faint">{e.context}</div>
                  </div>
                  <Select aria-label={`Category for ${e.name}`} className="flex-1 sm:w-28 sm:flex-none" value={e.kind} onChange={(ev) => setMoved((m) => ({ ...m, [e.name]: ev.target.value as ElementKind }))}>
                    {KINDS.map((x) => <option key={x} value={x}>{ELEMENT_KINDS[x]}</option>)}
                  </Select>
                  <Button size="sm" disabled={busy} onClick={() => void run(() => file(e))}>Add</Button>
                  <IconButton label={`Ignore ${e.name}`} className="size-7" onClick={() => set({ ignoredNames: [...ignored, e.name] })}><X className="size-3.5" /></IconButton>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
