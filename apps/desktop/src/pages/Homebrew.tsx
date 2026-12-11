import { useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, Upload, Download, Trash2, Copy, Eye, ChevronLeft } from 'lucide-react';
import {
  HOMEBREW_SCHEMA, getPath, makeBundle, normalize, parseBundle, rekeyBundle, setPath, uid, SRD,
  type CampaignRecord, type HomebrewCollection, type HomebrewData, type Field as HbField,
} from '@daggerspire/core';
import { useApp, navigate } from '../lib/app.tsx';
import { useMaybeCampaign } from '../lib/campaign.tsx';
import type { Backend, Origin } from '../lib/backend.ts';
import { openTextFileDialog, saveFileDialog } from '../lib/native.ts';
import { Badge, Button, Empty, Field, IconButton, Input, Modal, NumberInput, PageHeader, Panel, SearchBox, Select, Textarea, Toggle, cx, useAction, useConfirm, useToast } from '../ui/kit.tsx';
import { Md, SaveState, useAutosave } from '../ui/widgets.tsx';
import { AdversaryBlock, EnvironmentBlock } from './campaign/Encounters.tsx';

type Item = { rec: CampaignRecord<'homebrew'>; origin: Origin; backend: Backend; where: string };
const COLLECTIONS = Object.keys(HOMEBREW_SCHEMA) as HomebrewCollection[];

export default function Homebrew() {
  const app = useApp();
  const c = useMaybeCampaign();
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [q, setQ] = useState('');
  const [newOpen, setNewOpen] = useState(app.route.query.get('new') ? (app.route.query.get('new') as HomebrewCollection) : null);
  const selId = app.route.query.get('id');
  const { run } = useAction();
  const load = async () => {
    const out: Item[] = [];
    if (c) for (const r of c.list('homebrew')) out.push({ rec: r, origin: c.origin, backend: c.backend, where: 'This campaign' });
    for (const r of await app.local.listRecords(null, 'homebrew')) out.push({ rec: r as CampaignRecord<'homebrew'>, origin: 'local', backend: app.local, where: 'My library (this computer)' });
    if (app.remote) for (const r of await app.remote.listRecords(null, 'homebrew').catch(() => [])) if (!r.campaignId) out.push({ rec: r as CampaignRecord<'homebrew'>, origin: 'remote', backend: app.remote, where: 'My library (server)' });
    setItems(out);
  };
  useEffect(() => void load(), [app.remote, c?.list('homebrew').length]);
  const sel = items.find((i) => i.rec.id === selId);
  const select = (id: string | null) => navigate(`${app.route.path}${id ? `?id=${id}` : ''}`);
  const create = async (collection: HomebrewCollection, where: string) => {
    const base = { collection, entry: { name: `New ${HOMEBREW_SCHEMA[collection].label.toLowerCase()}` }, enabled: true, collectionName: 'My homebrew' } satisfies HomebrewData;
    let rec: CampaignRecord;
    if (where === 'campaign' && c) rec = await c.create('homebrew', base, { visibility: 'party' });
    else {
      const b = app.backend(where as Origin);
      rec = await b.saveRecord({ id: uid(), campaignId: null, kind: 'homebrew', ownerId: b.me.id, visibility: 'private', sharedWith: [], data: base, rev: 0, createdAt: Date.now(), updatedAt: Date.now() }, { isNew: true });
    }
    await load();
    setNewOpen(null);
    select(rec.id);
  };
  const importFile = () =>
    run(async () => {
      const f = await openTextFileDialog();
      if (!f) return;
      const b = parseBundle(f.text);
      const recs = b.records.filter((r) => r.kind === 'homebrew');
      if (!recs.length) throw new Error('No homebrew in that file.');
      const target = c && c.can('content') ? c.backend : app.local;
      const keyed = rekeyBundle({ ...b, records: recs }, uid, target.me.id, c && target === c.backend ? c.campaign.id : null);
      for (const r of keyed.records) await target.saveRecord({ ...r, rev: 0, visibility: c && target === c.backend ? 'party' : 'private' }, { isNew: true });
      await (c ? c.reload() : Promise.resolve());
      await load();
      toast(`Imported ${keyed.records.length} homebrew entr${keyed.records.length === 1 ? 'y' : 'ies'}.`, 'ok');
    });
  const exportCollection = (name: string) => {
    const recs = items.filter((i) => (i.rec.data.collectionName || 'My homebrew') === name).map((i) => i.rec);
    return saveFileDialog(`${name.replace(/[^\w -]/g, '')}.dspire`, JSON.stringify(makeBundle('homebrew', recs.map((r) => ({ ...r, campaignId: null })), { app: 'DaggerSpire desktop' })));
  };
  const shown = items.filter((i) => String(i.rec.data.entry.name ?? '').toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(shown.map((i) => i.where))];
  const collectionNames = [...new Set(items.map((i) => i.rec.data.collectionName || 'My homebrew'))];
  return (
    <>
      <PageHeader title="Homebrew Library" icon={<FlaskConical />} subtitle="Your own classes, ancestries, cards, gear, adversaries and more. Always marked as homebrew, never as official content." actions={
        <>
          <Button icon={<Upload className="size-4" />} onClick={importFile}>Import</Button>
          <Select value="" onChange={(e) => e.target.value && void exportCollection(e.target.value)} className="w-full sm:w-48"><option value="">Export a collection…</option>{collectionNames.map((n) => <option key={n}>{n}</option>)}</Select>
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setNewOpen('items')}>New homebrew</Button>
        </>
      } />
      <div className="grid h-[calc(100dvh-11rem)] min-h-[480px] gap-5 md:grid-cols-[300px_1fr]">
        <aside className={cx('min-h-0 flex-col rounded-xl border border-line bg-panel md:flex', sel ? 'hidden' : 'flex')}>
          <div className="border-b border-line p-3"><SearchBox value={q} onChange={setQ} /></div>
          <div className="flex-1 overflow-y-auto p-1.5">
            {shown.length === 0 && <p className="p-4 text-center text-sm text-muted">No homebrew yet.</p>}
            {groups.map((g) => (
              <div key={g}>
                <div className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-widest text-faint">{g}</div>
                {shown.filter((i) => i.where === g).map((i) => (
                  <button key={i.rec.id} onClick={() => select(i.rec.id)} className={cx('flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left', i.rec.id === selId ? 'bg-accent/15' : 'hover:bg-panel2')}>
                    <span className={cx('truncate text-sm', i.rec.data.enabled === false && 'text-faint line-through')}>{String(i.rec.data.entry.name ?? 'Unnamed')}</span>
                    <Badge>{HOMEBREW_SCHEMA[i.rec.data.collection as HomebrewCollection]?.label}</Badge>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </aside>
        <section className={cx('min-h-0 overflow-y-auto rounded-xl border border-line bg-panel md:block', sel ? 'block' : 'hidden')}>
          {sel && <button onClick={() => select(null)} className="flex items-center gap-1 px-4 pt-3 text-sm text-muted md:hidden"><ChevronLeft className="size-4" /> All homebrew</button>}
          {sel ? <Editor key={sel.rec.id} item={sel} onChanged={load} onDeleted={() => (select(null), void load())} /> : (
            <div className="flex h-full items-center justify-center p-10"><Empty title="Make something new" icon={<FlaskConical className="size-8" />} action={<Button variant="primary" onClick={() => setNewOpen('items')}>New homebrew</Button>}>Homebrew in your library can be copied into any campaign. In a campaign, GMs can switch whole collections on or off in campaign settings.</Empty></div>
          )}
        </section>
      </div>
      {newOpen && <NewDialog initial={newOpen} onClose={() => setNewOpen(null)} onCreate={(col, where) => void create(col, where)} />}
    </>
  );
}

function NewDialog({ initial, onClose, onCreate }: { initial: HomebrewCollection; onClose: () => void; onCreate: (c: HomebrewCollection, where: string) => void }) {
  const app = useApp();
  const c = useMaybeCampaign();
  const [col, setCol] = useState<HomebrewCollection>(COLLECTIONS.includes(initial) ? initial : 'items');
  const [where, setWhere] = useState(c?.can('content') ? 'campaign' : 'local');
  return (
    <Modal open onClose={onClose} title="New homebrew" footer={<Button variant="primary" onClick={() => onCreate(col, where)}>Create</Button>}>
      <div className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {COLLECTIONS.map((k) => <button key={k} onClick={() => setCol(k)} className={cx('rounded-lg border px-2 py-2 text-sm', col === k ? 'border-accent bg-accent/15' : 'border-line text-muted hover:text-ink')}>{HOMEBREW_SCHEMA[k].label}</button>)}
        </div>
        <Field label="Save to">
          <Select value={where} onChange={(e) => setWhere(e.target.value)}>
            {c?.can('content') && <option value="campaign">This campaign</option>}
            <option value="local">My library on this computer</option>
            {app.remote && <option value="remote">My library on the server</option>}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

function Editor({ item, onChanged, onDeleted }: { item: Item; onChanged: () => void; onDeleted: () => void }) {
  const app = useApp();
  const c = useMaybeCampaign();
  const ask = useConfirm();
  const toast = useToast();
  const [d, setD] = useState<HomebrewData>(item.rec.data);
  const [rev, setRev] = useState(item.rec.rev);
  const editable = c && item.where === 'This campaign' ? c.canEdit(item.rec) : item.rec.ownerId === item.backend.me.id;
  const state = useAutosave(d, async (data) => {
    if (!editable) return;
    const saved = await item.backend.saveRecord({ ...item.rec, rev, data }, { isNew: false });
    setRev(saved.rev);
    onChanged();
  });
  const schema = HOMEBREW_SCHEMA[d.collection as HomebrewCollection];
  const data = c?.content ?? SRD;
  const preview = useMemo(() => {
    try {
      return { entry: normalize(d.collection as HomebrewCollection, d.entry, `hb-${item.rec.id}`, data), error: '' };
    } catch (e) {
      return { entry: null, error: (e as Error).message };
    }
  }, [d]);
  const problems = schema.fields.filter((f) => 'required' in f && f.required && !String(getPath(d.entry, f.key) ?? '').trim()).map((f) => `${f.label} is required.`);
  const setField = (key: string, v: unknown) => setD((x) => ({ ...x, entry: setPath(x.entry, key, v) }));
  const copyTo = async (target: 'campaign' | Origin) => {
    const rec: CampaignRecord = { ...item.rec, id: uid(), rev: 0, data: structuredClone(d) };
    if (target === 'campaign' && c) await c.create('homebrew', rec.data as HomebrewData, { visibility: 'party' });
    else {
      const b = app.backend(target as Origin);
      await b.saveRecord({ ...rec, campaignId: null, ownerId: b.me.id, visibility: 'private' }, { isNew: true });
    }
    toast('Copied.', 'ok');
    onChanged();
  };
  return (
    <div className="grid gap-5 p-5 xl:grid-cols-2">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">Homebrew · {schema.label}</Badge>
          <Badge>{item.where}</Badge>
          {editable && <SaveState state={state} />}
          <div className="ml-auto flex gap-1">
            {c && item.where !== 'This campaign' && c.can('content') && <Button size="sm" icon={<Copy className="size-3.5" />} onClick={() => void copyTo('campaign')}>Add to campaign</Button>}
            {item.where === 'This campaign' && <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => void copyTo('local')}>Save to my library</Button>}
            <IconButton label="Export" onClick={() => void saveFileDialog(`${String(d.entry.name ?? 'homebrew')}.dspire`, JSON.stringify(makeBundle('homebrew', [{ ...item.rec, data: d, campaignId: null }])))}><Download className="size-4" /></IconButton>
            {editable && <IconButton label="Delete" onClick={async () => { if (await ask({ title: 'Delete this homebrew?', danger: true, body: 'Characters using it will show it as missing.' })) { await item.backend.deleteRecord(item.rec); onDeleted(); } }}><Trash2 className="size-4" /></IconButton>}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Collection" hint="Group entries; GMs toggle collections per campaign."><Input disabled={!editable} value={d.collectionName} onChange={(e) => setD({ ...d, collectionName: e.target.value })} /></Field>
          <div className="pt-5"><Toggle checked={d.enabled !== false} onChange={(enabled) => setD({ ...d, enabled })} label="Enabled" /></div>
        </div>
        {schema.fields.map((f) => <HbInput key={f.key} f={f} value={getPath(d.entry, f.key)} onChange={(v) => setField(f.key, v)} disabled={!editable} data={data} />)}
        {problems.length > 0 && <div className="rounded-lg bg-danger/10 p-3 text-sm text-danger">{problems.map((p) => <div key={p}>{p}</div>)}</div>}
      </div>
      <div>
        <div className="sticky top-0 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-muted"><Eye className="size-4" /> Preview (as the rules will use it)</div>
          {preview.error && <p className="text-sm text-danger">{preview.error}</p>}
          {preview.entry && <Preview collection={d.collection as HomebrewCollection} e={preview.entry} />}
        </div>
      </div>
    </div>
  );
}

function HbInput({ f, value, onChange, disabled, data }: { f: HbField; value: any; onChange: (v: unknown) => void; disabled: boolean; data: typeof SRD }) {
  if (f.type === 'text') return <Field label={f.label}><Input disabled={disabled} value={value ?? ''} placeholder={f.placeholder} onChange={(e) => onChange(e.target.value)} /></Field>;
  if (f.type === 'multiline') return <Field label={f.label} hint="Supports **bold** and _italic_."><Textarea disabled={disabled} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className="min-h-28" /></Field>;
  if (f.type === 'number') return <Field label={`${f.label} (${f.min}–${f.max})`}><NumberInput value={value ?? f.default} min={f.min} max={f.max} onChange={onChange} /></Field>;
  if (f.type === 'select') {
    const opts = f.options === 'domains' ? data.domains.map((d) => [d.id, d.name]) : f.options === 'classes' ? data.classes.map((c) => [c.id, c.name]) : f.options === 'traits' ? ['agility', 'strength', 'finesse', 'instinct', 'presence', 'knowledge'].map((t) => [t, t]) : f.options.map((o) => [o, o]);
    return <Field label={f.label}><Select disabled={disabled} value={value ?? f.default ?? ''} onChange={(e) => onChange(e.target.value || null)}>{f.optional && <option value="">None</option>}{!f.default && !f.optional && <option value="">Choose…</option>}{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>;
  }
  if (f.type === 'lines') return <Field label={f.label}><Textarea disabled={disabled} value={Array.isArray(value) ? value.join('\n') : value ?? ''} onChange={(e) => onChange(e.target.value.split('\n'))} /></Field>;
  if (f.type === 'feature') {
    const v = value ?? {};
    return <Field label={f.label}><div className="space-y-2 rounded-lg border border-line p-2"><Input disabled={disabled} placeholder="Feature name" value={v.name ?? ''} onChange={(e) => onChange({ ...v, name: e.target.value })} /><Textarea disabled={disabled} placeholder="What it does" value={v.text ?? ''} onChange={(e) => onChange({ ...v, text: e.target.value })} /></div></Field>;
  }
  const ff = f as Extract<HbField, { type: 'features' }>;
  const list: { name: string; text: string; kind?: string }[] = Array.isArray(value) ? value : [];
  return (
    <Field label={`${f.label} (${ff.min}–${ff.max})`}>
      <div className="space-y-2">
        {list.map((x, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-line p-2">
            <div className="flex gap-2">
              <Input disabled={disabled} placeholder="Name" value={x.name ?? ''} onChange={(e) => onChange(list.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
              {ff.kinds && <Select disabled={disabled} className="w-36" value={x.kind ?? ''} onChange={(e) => onChange(list.map((y, j) => (j === i ? { ...y, kind: e.target.value } : y)))}><option value="">Kind</option>{['Passive', 'Action', 'Reaction', 'Fear'].map((k) => <option key={k}>{k}</option>)}</Select>}
              {!disabled && <IconButton label="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}><Trash2 className="size-4" /></IconButton>}
            </div>
            <Textarea disabled={disabled} placeholder="Text" value={x.text ?? ''} onChange={(e) => onChange(list.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} className="min-h-16" />
          </div>
        ))}
        {!disabled && list.length < ff.max && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => onChange([...list, { name: '', text: '' }])}>Add feature</Button>}
      </div>
    </Field>
  );
}

function Preview({ collection, e }: { collection: HomebrewCollection; e: any }) {
  if (collection === 'adversaries') return <AdversaryBlock a={e} />;
  if (collection === 'environments') return <EnvironmentBlock e={e} />;
  return (
    <Panel>
      <div className="mb-2 flex items-center gap-2"><span className="font-display text-xl">{e.name}</span><Badge tone="accent">Homebrew</Badge></div>
      {collection === 'weapons' && <div className="mb-2 flex flex-wrap gap-1"><Badge>Tier {e.tier}</Badge><Badge>{e.category}</Badge><Badge>{e.trait}</Badge><Badge>{e.range}</Badge><Badge>{e.damage}</Badge><Badge>{e.burden}</Badge></div>}
      {collection === 'armor' && <div className="mb-2 flex flex-wrap gap-1"><Badge>Tier {e.tier}</Badge><Badge>Thresholds {e.thresholds.join('/')}</Badge><Badge>Score {e.score}</Badge></div>}
      {collection === 'abilities' && <div className="mb-2 flex flex-wrap gap-1"><Badge>{e.domain}</Badge><Badge>Level {e.level}</Badge><Badge>{e.type}</Badge><Badge>Recall {e.recallCost}</Badge></div>}
      {collection === 'classes' && <div className="mb-2 flex flex-wrap gap-1">{e.domains.map((d: string) => <Badge key={d}>{d}</Badge>)}<Badge>Evasion {e.evasion}</Badge><Badge>HP {e.hp}</Badge></div>}
      <Md text={e.body ?? e.text ?? e.description ?? ''} />
      {e.feature && <Md text={`**${e.feature.name}:** ${e.feature.text}`} />}
    </Panel>
  );
}
