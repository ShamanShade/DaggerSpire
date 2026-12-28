import { useRef, useState } from 'react';
import { Globe2, MapPin, Plus, Link2, Move, X, Flag, BookOpen, Clock } from 'lucide-react';
import { recordTitle, type CampaignRecord, type EventData, type FactionData, type LocationData, type LoreData } from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Empty, Field, Input, PageHeader, Panel, Select, Tabs, cx } from '../../ui/kit.tsx';
import { EntityWorkspace } from '../../ui/EntityWorkspace.tsx';
import { ImagePicker, RecordChip, RecordSelect, RichText, RichView, TagInput, VisibilityBadge } from '../../ui/widgets.tsx';
import { Relationships, RelationshipGraph } from '../../ui/Relations.tsx';

type Tab = 'location' | 'faction' | 'lore' | 'event' | 'map' | 'graph';
const LOC_TYPES: LocationData['type'][] = ['world', 'region', 'kingdom', 'city', 'village', 'dungeon', 'landmark', 'other'];

export default function World() {
  const c = useCampaign();
  const app = useApp();
  const tab = (app.route.query.get('tab') as Tab) ?? 'location';
  const setTab = (t: Tab) => navigate(`/c/${c.key}/world?tab=${t}`);
  return (
    <>
      <PageHeader title="World" icon={<Globe2 />} subtitle="Places, powers, history and how it all connects." />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { id: 'location', label: <span className="flex items-center gap-1.5"><MapPin className="size-3.5" />Locations</span> },
        { id: 'faction', label: <span className="flex items-center gap-1.5"><Flag className="size-3.5" />Factions & cultures</span> },
        { id: 'lore', label: <span className="flex items-center gap-1.5"><BookOpen className="size-3.5" />Lore</span> },
        { id: 'event', label: <span className="flex items-center gap-1.5"><Clock className="size-3.5" />Timeline</span> },
        { id: 'map', label: <span className="flex items-center gap-1.5"><Globe2 className="size-3.5" />World map</span> },
        { id: 'graph', label: <span className="flex items-center gap-1.5"><Link2 className="size-3.5" />Relationships</span> },
      ]} />
      {tab === 'location' && (
        <EntityWorkspace kind="location" groupBy={(r) => r.data.type[0].toUpperCase() + r.data.type.slice(1)} listExtra={(r) => recordTitle(c.get(r.data.parentId) ?? { kind: 'location', data: { name: '' } } as never)} editor={({ rec, data, set, readOnly }) => <LocationEditor id={rec.id} data={data} set={set} readOnly={readOnly} />} />
      )}
      {tab === 'faction' && <EntityWorkspace kind="faction" groupBy={(r) => r.data.type[0].toUpperCase() + r.data.type.slice(1) + 's'} editor={({ rec, data, set, readOnly }) => <FactionEditor id={rec.id} data={data} set={set} readOnly={readOnly} />} />}
      {tab === 'lore' && (
        <EntityWorkspace kind="lore" groupBy={(r) => r.data.category || 'General'} editor={({ rec, data, set, readOnly }) => (
          <div className="space-y-3">
            <Input disabled={readOnly} value={data.title} onChange={(e) => set({ title: e.target.value })} placeholder="Title" className="font-display text-lg" />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Category"><Input disabled={readOnly} value={data.category} onChange={(e) => set({ category: e.target.value })} placeholder="Religion, history, magic…" /></Field>
              <Field label="Tags"><TagInput value={data.tags} onChange={(tags) => set({ tags })} /></Field>
            </div>
            {readOnly ? <RichView html={data.body} /> : <RichText value={data.body} onChange={(body: string) => set({ body } as Partial<LoreData>)} minHeight={260} />}
            <Relationships of={{ kind: 'lore', id: rec.id }} readOnly={readOnly} />
          </div>
        )} />
      )}
      {tab === 'event' && <Timeline />}
      {tab === 'map' && <WorldMap />}
      {tab === 'graph' && <RelationshipGraph />}
    </>
  );
}

function LocationEditor({ id, data, set, readOnly }: { id: string; data: LocationData; set: (p: Partial<LocationData>) => void; readOnly: boolean }) {
  const c = useCampaign();
  const children = c.list('location').filter((l) => l.data.parentId === id);
  const npcs = c.list('npc').filter((n) => n.data.locationId === id);
  const quests = c.list('quest').filter((q) => q.data.locationId === id);
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <ImagePicker value={data.image} onChange={(image) => set({ image })} label={data.type === 'world' || data.type === 'region' ? 'Map image' : 'Image'} className="h-32 w-48" />
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input disabled={readOnly} value={data.name} onChange={(e) => set({ name: e.target.value })} className="font-display text-lg" /></Field>
          <Field label="Type"><Select disabled={readOnly} value={data.type} onChange={(e) => set({ type: e.target.value as LocationData['type'] })}>{LOC_TYPES.map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Inside"><RecordSelect kind="location" value={data.parentId} onChange={(parentId) => set({ parentId: parentId === id ? undefined : parentId })} placeholder="(top level)" /></Field>
          <Field label="Tags" className="sm:col-span-2"><TagInput value={data.tags} onChange={(tags) => set({ tags })} /></Field>
        </div>
      </div>
      {readOnly ? <RichView html={data.description} /> : <RichText value={data.description} onChange={(description) => set({ description })} minHeight={140} placeholder="What it's like, who lives there, what's at stake…" />}
      {(children.length > 0 || npcs.length > 0 || quests.length > 0) && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div><div className="mb-1 text-xs font-semibold uppercase text-muted">Places within</div><div className="flex flex-wrap gap-1">{children.map((r) => <RecordChip key={r.id} rec={r} />)}</div></div>
          <div><div className="mb-1 text-xs font-semibold uppercase text-muted">NPCs here</div><div className="flex flex-wrap gap-1">{npcs.map((r) => <RecordChip key={r.id} rec={r} />)}</div></div>
          <div><div className="mb-1 text-xs font-semibold uppercase text-muted">Quests here</div><div className="flex flex-wrap gap-1">{quests.map((r) => <RecordChip key={r.id} rec={r} />)}</div></div>
        </div>
      )}
      <Relationships of={{ kind: 'location', id }} readOnly={readOnly} />
    </div>
  );
}

function FactionEditor({ id, data, set, readOnly }: { id: string; data: FactionData; set: (p: Partial<FactionData>) => void; readOnly: boolean }) {
  const c = useCampaign();
  const members = c.list('npc').filter((n) => n.data.factionId === id);
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <ImagePicker value={data.image} onChange={(image) => set({ image })} label="Emblem" className="size-28" />
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <Field label="Name" className="sm:col-span-2"><Input disabled={readOnly} value={data.name} onChange={(e) => set({ name: e.target.value })} className="font-display text-lg" /></Field>
          <Field label="Type"><Select disabled={readOnly} value={data.type} onChange={(e) => set({ type: e.target.value as FactionData['type'] })}>{['faction', 'organization', 'religion', 'culture', 'guild'].map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="Tags"><TagInput value={data.tags} onChange={(tags) => set({ tags })} /></Field>
        </div>
      </div>
      <Field label="Goals"><Input disabled={readOnly} value={data.goals} onChange={(e) => set({ goals: e.target.value })} /></Field>
      {readOnly ? <RichView html={data.description} /> : <RichText value={data.description} onChange={(description) => set({ description })} minHeight={140} />}
      {members.length > 0 && <div><div className="mb-1 text-xs font-semibold uppercase text-muted">Members</div><div className="flex flex-wrap gap-1">{members.map((r) => <RecordChip key={r.id} rec={r} />)}</div></div>}
      <Relationships of={{ kind: 'faction', id }} readOnly={readOnly} />
    </div>
  );
}

function Timeline() {
  const c = useCampaign();
  const events = c.list('event').sort((a, b) => a.data.order - b.data.order || a.data.date.localeCompare(b.data.date));
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <>
        <Button className="mb-3" onClick={() => setEditing(false)}>Back to timeline</Button>
        <EntityWorkspace kind="event" listExtra={(r) => `${r.data.era ?? ''} ${r.data.date}`} newData={() => ({ order: (events.at(-1)?.data.order ?? 0) + 10 })} editor={({ rec, data, set, readOnly }) => (
          <div className="space-y-3">
            <Input disabled={readOnly} value={data.title} onChange={(e) => set({ title: e.target.value })} placeholder="What happened" className="font-display text-lg" />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Era"><Input disabled={readOnly} value={data.era ?? ''} onChange={(e) => set({ era: e.target.value })} /></Field>
              <Field label="Date"><Input disabled={readOnly} value={data.date} onChange={(e) => set({ date: e.target.value })} placeholder="Year 312, Third Moon" /></Field>
              <Field label="Order" hint="Lower comes first."><Input type="number" disabled={readOnly} value={data.order} onChange={(e) => set({ order: Number(e.target.value) })} /></Field>
            </div>
            {readOnly ? <RichView html={data.body} /> : <RichText value={data.body} onChange={(body: string) => set({ body } as Partial<EventData>)} />}
            <Relationships of={{ kind: 'event', id: rec.id }} readOnly={readOnly} />
          </div>
        )} />
      </>
    );
  }
  return (
    <Panel title="Timeline" actions={c.isGm && <Button size="sm" variant="primary" icon={<Plus className="size-3.5" />} onClick={() => setEditing(true)}>Edit events</Button>}>
      {events.length === 0 ? <Empty title="No history yet">{c.isGm ? 'Add historical events to build your timeline.' : 'Nothing revealed yet.'}</Empty> : (
        <ol className="relative ml-3 border-l-2 border-accent/40">
          {events.map((e) => (
            <li key={e.id} className="mb-6 ml-6">
              <span className="absolute -left-[9px] mt-1.5 size-4 rounded-full border-2 border-bg bg-accent" />
              <div className="flex items-center gap-2 text-xs text-muted">{e.data.era && <Badge>{e.data.era}</Badge>}{e.data.date}<VisibilityBadge v={e.visibility} /></div>
              <div className="font-display text-lg">{e.data.title}</div>
              <RichView html={e.data.body} className="text-sm" />
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

/** World/region maps: location records with an image; places on them are child locations with x,y; routes are relationships. */
function WorldMap() {
  const c = useCampaign();
  const app = useApp();
  const maps = c.list('location').filter((l) => l.data.image && (l.data.type === 'world' || l.data.type === 'region' || l.data.type === 'kingdom'));
  const [mapId, setMapId] = useState(maps[0]?.id ?? '');
  const map = c.get<'location'>(mapId) ?? maps[0];
  const [mode, setMode] = useState<'view' | 'add' | 'move' | 'connect'>('view');
  const [pick, setPick] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const url = map ? app.fileUrl(c.origin, map.data.image) : undefined;
  if (!map) {
    return <Empty title="No world map yet" icon={<Globe2 className="size-8" />}>Create a location of type <b>world</b> or <b>region</b> on the Locations tab and give it a map image. It will appear here, ready for markers.</Empty>;
  }
  const places = c.list('location').filter((l) => l.data.mapId === map.id && l.data.x != null);
  const routes = c.list('link').filter((l) => places.some((p) => p.id === l.data.from.id) && places.some((p) => p.id === l.data.to.id));
  const at = (e: React.MouseEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 };
  };
  const onMapClick = async (e: React.MouseEvent) => {
    if (mode === 'add') {
      const p = at(e);
      const l = await c.create('location', { name: 'New place', type: 'city', parentId: map.id, mapId: map.id, x: p.x, y: p.y });
      setSelected(l.id);
      setMode('view');
    } else if (mode === 'move' && selected) {
      const p = at(e);
      const l = c.get<'location'>(selected);
      if (l) await c.update(l, { x: p.x, y: p.y });
    }
  };
  const clickMarker = async (id: string) => {
    if (mode === 'connect') {
      if (!pick) return setPick(id);
      if (pick !== id) await c.create('link', { from: { kind: 'location', id: pick }, to: { kind: 'location', id }, label: 'route' });
      setPick(null);
      return;
    }
    setSelected(id);
  };
  const sel = selected ? c.get<'location'>(selected) : undefined;
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <div>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Select value={map.id} onChange={(e) => setMapId(e.target.value)} className="w-64">{maps.map((m) => <option key={m.id} value={m.id}>{m.data.name}</option>)}</Select>
          {c.isGm && (
            <>
              <Button size="sm" variant={mode === 'add' ? 'primary' : 'subtle'} icon={<Plus className="size-3.5" />} onClick={() => setMode(mode === 'add' ? 'view' : 'add')}>Add marker</Button>
              <Button size="sm" variant={mode === 'move' ? 'primary' : 'subtle'} icon={<Move className="size-3.5" />} disabled={!selected} onClick={() => setMode(mode === 'move' ? 'view' : 'move')}>Move selected</Button>
              <Button size="sm" variant={mode === 'connect' ? 'primary' : 'subtle'} icon={<Link2 className="size-3.5" />} onClick={() => (setMode(mode === 'connect' ? 'view' : 'connect'), setPick(null))}>Connect places</Button>
            </>
          )}
          {mode !== 'view' && <span className="text-xs text-accent">{mode === 'add' ? 'Click the map to place a marker.' : mode === 'move' ? 'Click where it should go.' : pick ? 'Now click the second place.' : 'Click the first place.'}</span>}
        </div>
        <div ref={box} onClick={onMapClick} className={cx('relative overflow-hidden rounded-xl border border-line bg-bg2', mode !== 'view' && 'cursor-crosshair')}>
          {url ? <img src={url} alt="" className="block w-full select-none" draggable={false} /> : <div className="aspect-video" />}
          <svg className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none">
            {routes.map((r) => {
              const a = places.find((p) => p.id === r.data.from.id)!, b = places.find((p) => p.id === r.data.to.id)!;
              return <line key={r.id} x1={a.data.x} y1={a.data.y} x2={b.data.x} y2={b.data.y} stroke="var(--accent)" strokeWidth={0.4} strokeDasharray="1 0.8" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2.5 }} />;
            })}
          </svg>
          {places.map((p) => (
            <button key={p.id} onClick={(e) => (e.stopPropagation(), void clickMarker(p.id))} className="group absolute -translate-x-1/2 -translate-y-full" style={{ left: `${p.data.x}%`, top: `${p.data.y}%` }}>
              <MapPin className={cx('size-7 drop-shadow-lg', p.id === selected || p.id === pick ? 'fill-accent text-bg' : p.visibility === 'gm' ? 'fill-fear/80 text-bg' : 'fill-hope text-bg')} />
              <span className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2 whitespace-nowrap rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold text-white">{p.data.name}</span>
            </button>
          ))}
        </div>
      </div>
      <Panel title={sel ? sel.data.name : 'Map details'} actions={sel && <Button size="sm" variant="ghost" icon={<X className="size-3.5" />} onClick={() => setSelected(null)} />}>
        {sel ? <PlaceDetails rec={sel} /> : (
          <div className="space-y-3 text-sm">
            <RichView html={map.data.description} />
            <div className="text-xs text-muted">{places.length} places · {routes.length} routes. Markers in purple are GM-only.</div>
          </div>
        )}
      </Panel>
    </div>
  );
}

function PlaceDetails({ rec }: { rec: CampaignRecord<'location'> }) {
  const c = useCampaign();
  const npcs = c.list('npc').filter((n) => n.data.locationId === rec.id);
  const quests = c.list('quest').filter((q) => q.data.locationId === rec.id);
  const editable = c.canEdit(rec);
  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2"><Badge>{rec.data.type}</Badge><VisibilityBadge v={rec.visibility} /></div>
      {editable && <Input value={rec.data.name} onChange={(e) => void c.update(rec, { name: e.target.value })} />}
      {editable && <Select value={rec.visibility} onChange={(e) => void c.save({ ...rec, visibility: e.target.value as 'gm' })}><option value="gm">GM only</option><option value="party">Revealed to players</option></Select>}
      <RichView html={rec.data.description} />
      {npcs.length > 0 && <div><div className="text-xs font-semibold uppercase text-muted">NPCs</div><div className="flex flex-wrap gap-1">{npcs.map((n) => <RecordChip key={n.id} rec={n} />)}</div></div>}
      {quests.length > 0 && <div><div className="text-xs font-semibold uppercase text-muted">Quests</div><div className="flex flex-wrap gap-1">{quests.map((n) => <RecordChip key={n.id} rec={n} />)}</div></div>}
      <Relationships of={{ kind: 'location', id: rec.id }} />
      <Button size="sm" onClick={() => navigate(`/c/${c.key}/world?tab=location&id=${rec.id}`)}>Open full page</Button>
    </div>
  );
}
