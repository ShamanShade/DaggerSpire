import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Plus, Trash2, History, EyeOff, Copy, ChevronLeft } from 'lucide-react';
import { KIND_INFO, recordTitle, searchText, type CampaignRecord, type KindData, type RecordKind, type Visibility } from '@daggerspire/core';
import { useApp, navigate } from '../lib/app.tsx';
import { useCampaign } from '../lib/campaign.tsx';
import { Badge, Button, Empty, IconButton, Modal, SearchBox, cx, timeAgo, useConfirm, useToast } from './kit.tsx';
import { RichText, SaveState, VisibilityBadge, VisibilityPicker, useAutosaver } from './widgets.tsx';
import { VersionHistory } from '../pages/characters/useCharacter.tsx';

/** Lower-case a label for running text, but keep acronyms like NPC. */
const lc = (s: string) => s.replace(/\b(?![A-Z]{2,}\b)\w+/g, (w) => w.toLowerCase());

type Editor<K extends RecordKind> = (p: { rec: CampaignRecord<K>; data: KindData[K]; set: (patch: Partial<KindData[K]>) => void; readOnly: boolean }) => ReactNode;

/**
 * List on the left, editor on the right, for any record kind. Handles search, tags, creation, autosave,
 * visibility, GM-only secrets, deletion (to the trash) and version history.
 */
export function EntityWorkspace<K extends RecordKind>({
  kind, filter, newData, editor, listExtra, sidebarTop, emptyText, groupBy, secretsLabel = 'GM-only secrets', newVisibility, playersCanCreate, sort,
}: {
  kind: K;
  filter?: (r: CampaignRecord<K>) => boolean;
  newData?: () => Partial<KindData[K]>;
  editor: Editor<K>;
  listExtra?: (r: CampaignRecord<K>) => ReactNode;
  sidebarTop?: ReactNode;
  emptyText?: string;
  groupBy?: (r: CampaignRecord<K>) => string;
  secretsLabel?: string;
  newVisibility?: Visibility;
  playersCanCreate?: boolean;
  /** Custom list order; groups then follow the order of their first item instead of A–Z. */
  sort?: (a: CampaignRecord<K>, b: CampaignRecord<K>) => number;
}) {
  const c = useCampaign();
  const app = useApp();
  const ask = useConfirm();
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const all = c.list(kind).filter((r) => !filter || filter(r));
  const tags = useMemo(() => [...new Set(all.flatMap((r) => ((r.data as { tags?: string[] }).tags ?? [])))].sort(), [all]);
  const shown = all
    .filter((r) => !q || searchText(r).includes(q.toLowerCase()) || recordTitle(r).toLowerCase().includes(q.toLowerCase()))
    .filter((r) => !tag || ((r.data as { tags?: string[] }).tags ?? []).includes(tag))
    .sort(sort ?? ((a, b) => recordTitle(a).localeCompare(recordTitle(b))));
  const selectedId = app.route.query.get('id');
  const selected = selectedId ? c.get<K>(selectedId) : undefined;
  const canCreate = (c.isGm && c.can(KIND_INFO[kind].perm)) || ((playersCanCreate ?? KIND_INFO[kind].playersCreate) && c.campaign.role === 'player') || (c.isGm && !c.playerPreview);
  const select = (id: string | null) => {
    const qs = new URLSearchParams(app.route.query);
    if (id) qs.set('id', id);
    else qs.delete('id');
    navigate(`${app.route.path}?${qs}`);
  };
  const create = async () => {
    const vis = newVisibility ?? (c.isGm ? KIND_INFO[kind].defaultVisibility : kind === 'note' ? 'private' : 'party');
    const r = await c.create(kind, (newData?.() ?? {}) as Partial<KindData[K]>, { visibility: vis });
    select(r.id);
  };
  const groups = groupBy ? (sort ? [...new Set(shown.map(groupBy))] : [...new Set(shown.map(groupBy))].sort()) : [''];
  return (
    <div className="grid gap-5 md:h-[calc(100dvh-11rem)] md:min-h-[480px] md:grid-cols-[300px_1fr]">
      <aside className={cx('min-h-0 flex-col rounded-xl border border-line bg-panel md:flex', selectedId ? 'hidden' : 'flex')}>
        <div className="space-y-2 border-b border-line p-3">
          {sidebarTop}
          <div className="flex gap-2">
            <SearchBox value={q} onChange={setQ} className="flex-1" />
            {canCreate && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => void create()} aria-label={`New ${KIND_INFO[kind].label}`} />}
          </div>
          {tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {tags.map((t) => <button key={t} onClick={() => setTag(tag === t ? null : t)} className={cx('rounded-full px-2 py-0.5 text-[11px]', tag === t ? 'bg-accent text-accent-ink' : 'bg-panel2 text-muted')}>{t}</button>)}
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-1.5">
          {shown.length === 0 && <p className="p-4 text-center text-sm text-muted">{emptyText ?? `No ${KIND_INFO[kind].plural.toLowerCase()} yet.`}</p>}
          {groups.map((g) => (
            <div key={g}>
              {g && <div className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-faint">{g}</div>}
              {shown.filter((r) => !groupBy || groupBy(r) === g).map((r) => (
                <button key={r.id} onClick={() => select(r.id)} className={cx('flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left', r.id === selectedId ? 'bg-accent/15' : 'hover:bg-panel2')}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{recordTitle(r)}</div>
                    {listExtra && <div className="truncate text-xs text-muted">{listExtra(r)}</div>}
                  </div>
                  <VisibilityBadge v={r.visibility} />
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>
      {/* Phones show the list or the open record, with a way back to the list. */}
      <section className={cx('min-h-0 overflow-y-auto rounded-xl border border-line bg-panel md:block', selectedId ? 'block' : 'hidden')}>
        {selectedId && (
          <button onClick={() => select(null)} className="flex items-center gap-1 px-3 pb-1 pt-3 text-sm text-muted md:hidden">
            <ChevronLeft className="size-4" /> All {KIND_INFO[kind].plural}
          </button>
        )}
        {selected ? (
          <RecordEditor key={selected.id} rec={selected} editor={editor} secretsLabel={secretsLabel} onDeleted={() => select(null)} onDuplicate={async () => {
            const r = await c.create(kind, structuredClone(selected.data), { visibility: selected.visibility, gm: selected.gm && structuredClone(selected.gm) });
            select(r.id);
          }} ask={ask} />
        ) : (
          <div className="flex h-full items-center justify-center p-10">
            <Empty title={`${KIND_INFO[kind].plural}`} action={canCreate && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => void create()}>New {lc(KIND_INFO[kind].label)}</Button>}>
              Pick one on the left{canCreate ? ' or create a new one' : ''}.
            </Empty>
          </div>
        )}
      </section>
    </div>
  );
}

/** The parts of a record its editor changes; `rev` and dates stay out so saving never looks like another edit. */
const contentOf = <K extends RecordKind>({ data, gm, visibility, sharedWith }: CampaignRecord<K>) => ({ data, gm, visibility, sharedWith });

function RecordEditor<K extends RecordKind>({ rec, editor, secretsLabel, onDeleted, onDuplicate, ask }: { rec: CampaignRecord<K>; editor: Editor<K>; secretsLabel: string; onDeleted: () => void; onDuplicate: () => void; ask: ReturnType<typeof useConfirm> }) {
  const c = useCampaign();
  const toast = useToast();
  const readOnly = !c.canEdit(rec);
  const [draft, setDraft] = useState(rec);
  const [history, setHistory] = useState(false);
  const deleted = useRef(false);
  const [state, saver] = useAutosaver(contentOf(draft), async (content) => {
    if (readOnly || deleted.current) return;
    await c.save({ ...rec, ...content });
  });
  // Someone else's edits replace the draft only when we have nothing unsaved. Live events can arrive late, so older ones are skipped.
  const seen = useRef(rec.rev);
  useEffect(() => {
    if (rec.rev < seen.current) return;
    seen.current = rec.rev;
    if (saver.adopt(contentOf(rec))) setDraft(rec);
  }, [rec, state]);
  const set = (patch: Partial<KindData[K]>) => setDraft((d) => ({ ...d, data: { ...d.data, ...patch } }));
  const secrets = String((draft.gm as { secrets?: string } | undefined)?.secrets ?? '');
  return (
    <div className="p-3 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge>{KIND_INFO[rec.kind].label}</Badge>
          <span className="text-xs text-faint">edited {timeAgo(rec.updatedAt)}</span>
          {!readOnly && <SaveState state={state} />}
          {readOnly && <Badge>Read only</Badge>}
        </div>
        {!readOnly && (
          <div className="flex items-center gap-1">
            <IconButton label="Duplicate" onClick={onDuplicate}><Copy className="size-4" /></IconButton>
            <IconButton label="History" onClick={() => setHistory(true)}><History className="size-4" /></IconButton>
            <IconButton label="Delete" onClick={async () => {
              if (!(await ask({ title: `Delete “${recordTitle(rec)}”?`, body: 'It goes to the campaign trash (Overview → Backups & export) and can be restored.', danger: true, confirm: 'Delete' }))) return;
              deleted.current = true; // a waiting autosave would bring it back
              await c.remove(rec);
              toast('Moved to the trash.');
              onDeleted();
            }}><Trash2 className="size-4" /></IconButton>
          </div>
        )}
      </div>
      {!readOnly && (
        <div className="mb-4">
          <VisibilityPicker value={draft.visibility} allowGm={c.isGm} onChange={(visibility) => setDraft((d) => ({ ...d, visibility }))} sharedWith={draft.sharedWith} onShared={(sharedWith) => setDraft((d) => ({ ...d, sharedWith }))} />
        </div>
      )}
      {editor({ rec: draft, data: draft.data, set, readOnly })}
      {c.isGm && !c.playerPreview && (
        <div className="mt-6 rounded-xl border border-fear/30 bg-fear/5 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-fear"><EyeOff className="size-4" /> {secretsLabel}</div>
          <p className="mb-2 text-xs text-muted">Only GMs ever receive this. It's removed before anything reaches players, their exports or their API responses.</p>
          <RichText value={secrets} onChange={(html) => setDraft((d) => ({ ...d, gm: { ...(d.gm ?? {}), secrets: html } }))} minHeight={90} placeholder="Hidden motives, twists, true identities…" />
        </div>
      )}
      <Modal open={history} onClose={() => setHistory(false)} wide title="Version history">
        <VersionHistory backend={c.backend} id={rec.id} onRestored={(r) => (setDraft(r as CampaignRecord<K>), setHistory(false))} />
      </Modal>
    </div>
  );
}
