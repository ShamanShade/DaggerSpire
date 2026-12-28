import { useEffect, useMemo, useRef, useState } from 'react';
import { Stage, Layer, Image as KImage, Shape, Group, Circle, Text, Line, Rect, Ellipse } from 'react-konva';
import type Konva from 'konva';
import {
  MousePointer2, Hand, Pencil, Square, Circle as CircleIcon, Type, MapPin, CloudFog, Eraser, Plus, Settings2, Eye, EyeOff, Copy, Trash2, Radio, Lock, Unlock, Ruler, Layers, Users, ImagePlus,
} from 'lucide-react';
import { canMoveToken, cellKey, uid, recordTitle, type CampaignRecord, type Drawing, type Pin, type SceneData, type Token } from '@daggerspire/core';
import { useApp, navigate } from '../../lib/app.tsx';
import { useCampaign } from '../../lib/campaign.tsx';
import { Badge, Button, Empty, Field, IconButton, Input, Modal, NumberInput, Select, Tabs, Textarea, Toggle, cx, useConfirm, useToast } from '../../ui/kit.tsx';
import { ImagePicker, VisibilityBadge } from '../../ui/widgets.tsx';
import { DiceFeed, useRoller } from '../Dice.tsx';
import { VoicePanel } from '../../lib/voice.tsx';

type Tool = 'select' | 'pan' | 'pen' | 'rect' | 'circle' | 'text' | 'pin' | 'reveal' | 'hide' | 'ruler';

function useImageEl(url?: string) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) return setImg(null);
    const i = new window.Image();
    i.onload = () => setImg(i);
    i.src = url;
  }, [url]);
  return img;
}

export default function Tabletop() {
  const c = useCampaign();
  const app = useApp();
  const scenes = c.list('scene').sort((a, b) => recordTitle(a).localeCompare(recordTitle(b)));
  const qid = app.route.query.get('id');
  const active = c.campaign.state.activeSceneId;
  const sceneId = qid ?? (c.isGm ? active ?? scenes[0]?.id : active && c.get(active) ? active : scenes[0]?.id);
  const scene = sceneId ? c.get<'scene'>(sceneId) : undefined;
  const [panel, setPanel] = useState<'scenes' | 'dice' | 'voice'>(c.isGm ? 'scenes' : 'dice');
  const create = async () => {
    const r = await c.create('scene', { name: `Scene ${scenes.length + 1}` });
    navigate(`/c/${c.key}/tabletop?id=${r.id}`);
  };
  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative min-h-0 min-w-0 flex-1">
        {scene ? <Board key={scene.id} rec={scene} /> : (
          <div className="flex h-full items-center justify-center p-10">
            <Empty title={c.isGm ? 'No scenes yet' : 'Nothing on the table yet'} action={c.isGm && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => void create()}>Create a scene</Button>}>
              {c.isGm ? 'Scenes hold a map, tokens, drawings and fog of war. Prepare them ahead and reveal them when the party arrives.' : 'Your GM will show a scene here when the time comes.'}
            </Empty>
          </div>
        )}
      </div>
      <aside className="flex max-h-[40%] w-full shrink-0 flex-col border-t border-line bg-bg2 md:max-h-none md:w-80 md:border-l md:border-t-0">
        <Tabs className="px-2" value={panel} onChange={setPanel} tabs={[{ id: 'scenes', label: 'Scenes' }, { id: 'dice', label: 'Dice' }, { id: 'voice', label: 'Voice', hidden: c.origin !== 'remote' }]} />
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {panel === 'scenes' && (
            <div className="space-y-1">
              {c.isGm && <Button className="mb-2 w-full" icon={<Plus className="size-4" />} onClick={() => void create()}>New scene</Button>}
              {scenes.map((s) => (
                <div key={s.id} className={cx('group flex items-center gap-2 rounded-lg px-2 py-1.5', s.id === sceneId ? 'bg-accent/15' : 'hover:bg-panel2')}>
                  <button className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => navigate(`/c/${c.key}/tabletop?id=${s.id}`)}>{s.data.name || 'Untitled'}</button>
                  {s.id === active && <Badge tone="ok"><Radio className="size-3" />Live</Badge>}
                  <VisibilityBadge v={s.visibility} />
                  {c.isGm && (
                    <IconButton label="Duplicate" className="size-6 opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100" onClick={async () => { const r = await c.create('scene', { ...structuredClone(s.data), name: `${s.data.name} (copy)` }); navigate(`/c/${c.key}/tabletop?id=${r.id}`); }}><Copy className="size-3.5" /></IconButton>
                  )}
                </div>
              ))}
            </div>
          )}
          {panel === 'dice' && <TableDice />}
          {panel === 'voice' && <VoicePanel />}
        </div>
      </aside>
    </div>
  );
}

function TableDice() {
  const { roll, rolls, fresh } = useRoller();
  const c = useCampaign();
  const mine = c.list('character').find((r) => r.ownerId === c.me.id);
  const [f, setF] = useState('');
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1">
        <Button variant="primary" size="sm" onClick={() => void roll({ type: 'action', label: 'Action roll', characterId: mine?.id })}>Hope & Fear</Button>
        <Button size="sm" onClick={() => void roll({ type: 'formula', formula: '1d20', label: 'd20' })}>d20</Button>
      </div>
      <form className="flex gap-1" onSubmit={(e) => (e.preventDefault(), f && void roll({ type: 'formula', formula: f }))}><Input value={f} onChange={(e) => setF(e.target.value)} placeholder="2d8+3" /><Button type="submit" size="md">Roll</Button></form>
      <DiceFeed rolls={rolls} fresh={fresh} compact max={30} />
    </div>
  );
}

// ------------------------------------------------------------------ the board

function Board({ rec }: { rec: CampaignRecord<'scene'> }) {
  const c = useCampaign();
  const app = useApp();
  const toast = useToast();
  const ask = useConfirm();
  const s = rec.data;
  const gm = c.isGm && c.can('tabletop');
  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState('#e8b23a');
  const [brush, setBrush] = useState(1);
  const [gmLayer, setGmLayer] = useState(false);
  const [view, setView] = useState({ x: 40, y: 40, scale: 0.6 });
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [ruler, setRuler] = useState<number[] | null>(null);
  const [editToken, setEditToken] = useState<Token | null>(null);
  const [editPin, setEditPin] = useState<Pin | null>(null);
  const [settings, setSettings] = useState(false);
  const [addToken, setAddToken] = useState(false);
  const [local, setLocal] = useState<SceneData>(s);
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<Konva.Stage>(null);
  const painting = useRef(false);
  const bg = useImageEl(app.fileUrl(c.origin, s.background));
  useEffect(() => setLocal(s), [rec.rev, rec.updatedAt]);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);
  // Fit the map on first open.
  useEffect(() => {
    if (!size.w) return;
    const scale = Math.min(size.w / s.width, size.h / s.height) * 0.95;
    setView({ scale, x: (size.w - s.width * scale) / 2, y: (size.h - s.height * scale) / 2 });
  }, [rec.id, size.w > 0]);
  // Take the map's real size when a background is set.
  useEffect(() => {
    if (gm && bg && (bg.naturalWidth !== s.width || bg.naturalHeight !== s.height)) void save({ ...local, width: bg.naturalWidth, height: bg.naturalHeight });
  }, [bg]);

  const save = async (next: SceneData) => {
    setLocal(next);
    await c.save({ ...rec, data: next });
  };
  const point = () => {
    const p = stage.current!.getPointerPosition()!;
    return { x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale };
  };
  const grid = local.grid;
  const cell = Math.max(8, grid.size);
  const snap = (v: number, off: number) => (grid.type === 'none' ? v : Math.floor((v - off) / cell) * cell + cell / 2 + off);
  const revealed = useMemo(() => new Set(local.fog.revealed), [local.fog.revealed]);

  const paintFog = (reveal: boolean) => {
    const p = point();
    const cx0 = Math.floor((p.x - grid.offsetX) / cell), cy0 = Math.floor((p.y - grid.offsetY) / cell);
    const set = new Set(local.fog.revealed);
    let changed = false;
    for (let y = cy0 - brush + 1; y <= cy0 + brush - 1; y++)
      for (let x = cx0 - brush + 1; x <= cx0 + brush - 1; x++) {
        const k = cellKey(x, y);
        if (reveal && !set.has(k)) (set.add(k), (changed = true));
        if (!reveal && set.has(k)) (set.delete(k), (changed = true));
      }
    if (changed) setLocal((l) => ({ ...l, fog: { ...l.fog, revealed: [...set] } }));
  };

  const onDown = (e: Konva.KonvaEventObject<PointerEvent>) => {
    if (e.evt.button === 1 || !e.evt.isPrimary || tool === 'pan') return;
    const onEmpty = e.target === stage.current || e.target.name() === 'bg';
    const p = point();
    if ((tool === 'reveal' || tool === 'hide') && gm) {
      painting.current = true;
      paintFog(tool === 'reveal');
    } else if (tool === 'pen' || tool === 'rect' || tool === 'circle') {
      if (!gm && !local.playersCanDraw) return toast('Your GM has turned drawing off for this scene.', 'error');
      setDraft({ id: uid(), layer: gm && gmLayer ? 'gm' : 'player', tool, points: [p.x, p.y, p.x, p.y], color, width: 4 });
    } else if (tool === 'ruler') setRuler([p.x, p.y, p.x, p.y]);
    else if (tool === 'text' && onEmpty) {
      const text = prompt('Text to place:');
      if (text) void commitDrawing({ id: uid(), layer: gm && gmLayer ? 'gm' : 'player', tool: 'text', points: [p.x, p.y], color, width: 20, text });
    } else if (tool === 'pin' && gm) {
      const pin: Pin = { id: uid(), x: p.x, y: p.y, label: 'Pin', note: '', hidden: gmLayer };
      void save({ ...local, pins: [...local.pins, pin] });
      setEditPin(pin);
    }
  };
  const onMove = () => {
    if (painting.current) return paintFog(tool === 'reveal');
    const p = point();
    if (draft) setDraft({ ...draft, points: draft.tool === 'pen' ? [...draft.points, p.x, p.y] : [draft.points[0], draft.points[1], p.x, p.y] });
    if (ruler) setRuler([ruler[0], ruler[1], p.x, p.y]);
  };
  const onUp = () => {
    if (painting.current) {
      painting.current = false;
      void save(local);
    }
    if (draft) {
      void commitDrawing(draft);
      setDraft(null);
    }
    if (ruler) setTimeout(() => setRuler(null), 1500);
  };
  const commitDrawing = async (d: Drawing) => {
    if (gm) return save({ ...local, drawings: [...local.drawings, d] });
    await c.backend.addDrawing(rec, d);
  };
  const onWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const old = view.scale;
    const p = stage.current!.getPointerPosition()!;
    const scale = Math.max(0.1, Math.min(4, old * (e.evt.deltaY > 0 ? 0.9 : 1.1)));
    setView({ scale, x: p.x - ((p.x - view.x) / old) * scale, y: p.y - ((p.y - view.y) / old) * scale });
  };
  // Two fingers zoom and move the map, whatever tool is picked; anything the first finger began is dropped.
  const pinch = useRef<{ d: number; x: number; y: number } | null>(null);
  const onTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length < 2) return;
    const [a, b] = [e.touches[0], e.touches[1]];
    const box = wrap.current!.getBoundingClientRect();
    const now = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, x: (a.clientX + b.clientX) / 2 - box.left, y: (a.clientY + b.clientY) / 2 - box.top };
    const last = pinch.current;
    pinch.current = now;
    if (!last) {
      stage.current?.stopDrag();
      stage.current?.find((n: Konva.Node) => n.isDragging()).forEach((n) => n.stopDrag());
      setDraft(null);
      setRuler(null);
      if (painting.current) {
        painting.current = false;
        setLocal(s);
      }
      return;
    }
    setView((v) => {
      const scale = Math.max(0.1, Math.min(4, (v.scale * now.d) / last.d));
      return { scale, x: now.x - ((last.x - v.x) / v.scale) * scale, y: now.y - ((last.y - v.y) / v.scale) * scale };
    });
  };
  const moveToken = async (t: Token, x: number, y: number) => {
    const nx = snap(x, grid.offsetX), ny = snap(y, grid.offsetY);
    setLocal((l) => ({ ...l, tokens: l.tokens.map((k) => (k.id === t.id ? { ...k, x: nx, y: ny } : k)) }));
    try {
      if (gm) await save({ ...local, tokens: local.tokens.map((k) => (k.id === t.id ? { ...k, x: nx, y: ny } : k)) });
      else await c.backend.moveToken(rec, t.id, nx, ny);
    } catch (e) {
      toast((e as Error).message, 'error');
      setLocal(s);
    }
  };
  const dist = ruler ? Math.hypot(ruler[2] - ruler[0], ruler[3] - ruler[1]) / cell : 0;
  const tools: [Tool, React.ReactNode, string, boolean][] = [
    ['select', <MousePointer2 />, 'Select & move', true],
    ['pan', <Hand />, 'Pan (or drag with the middle mouse button)', true],
    ['ruler', <Ruler />, 'Measure', true],
    ['pen', <Pencil />, 'Draw', gm || local.playersCanDraw],
    ['rect', <Square />, 'Rectangle', gm || local.playersCanDraw],
    ['circle', <CircleIcon />, 'Circle', gm || local.playersCanDraw],
    ['text', <Type />, 'Text', gm || local.playersCanDraw],
    ['pin', <MapPin />, 'Pin', gm],
    ['reveal', <CloudFog />, 'Reveal fog', gm && local.fog.enabled],
    ['hide', <Eraser />, 'Hide (add fog)', gm && local.fog.enabled],
  ];
  const live = c.campaign.state.activeSceneId === rec.id;
  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-bg2 px-3 py-1.5">
        <span className="mr-2 font-display">{local.name || 'Untitled scene'}</span>
        {tools.filter((t) => t[3]).map(([id, icon, label]) => (
          <IconButton key={id} label={label} onClick={() => setTool(id)} className={cx('[&_svg]:size-4', tool === id && 'bg-accent/20 text-accent')}>{icon}</IconButton>
        ))}
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="ml-1 size-7 cursor-pointer rounded border border-line bg-transparent" title="Colour" />
        {(tool === 'reveal' || tool === 'hide') && <Select value={String(brush)} onChange={(e) => setBrush(Number(e.target.value))} className="w-24">{[1, 2, 3, 5].map((b) => <option key={b} value={b}>Brush {b}</option>)}</Select>}
        {gm && <Button size="sm" variant={gmLayer ? 'fear' : 'ghost'} icon={<Layers className="size-3.5" />} onClick={() => setGmLayer(!gmLayer)} title="New drawings and pins go on the GM-only layer">{gmLayer ? 'GM layer' : 'Player layer'}</Button>}
        <div className="ml-auto flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0">
          {gm && <Button size="sm" icon={<Users className="size-3.5" />} onClick={() => setAddToken(true)}>Add token</Button>}
          {gm && local.fog.enabled && <Button size="sm" variant="ghost" onClick={async () => (await ask({ title: 'Reveal the whole map?' })) && save({ ...local, fog: { ...local.fog, revealed: allCells(local) } })}>Reveal all</Button>}
          {gm && <Button size="sm" variant="ghost" onClick={async () => (await ask({ title: 'Clear all player drawings?' })) && save({ ...local, drawings: local.drawings.filter((d) => d.layer === 'gm') })}>Clear drawings</Button>}
          {gm && (
            <Button size="sm" variant={rec.visibility === 'gm' ? 'subtle' : 'ghost'} icon={rec.visibility === 'gm' ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} onClick={() => void c.save({ ...rec, data: local, visibility: rec.visibility === 'gm' ? 'party' : 'gm' })}>
              {rec.visibility === 'gm' ? 'Hidden from players' : 'Visible to players'}
            </Button>
          )}
          {gm && <Button size="sm" variant={live ? 'primary' : 'subtle'} icon={<Radio className="size-3.5" />} onClick={async () => {
            if (rec.visibility === 'gm') await c.save({ ...rec, data: local, visibility: 'party' });
            await c.setState({ activeSceneId: live ? null : rec.id });
            toast(live ? 'Scene no longer pushed to players.' : 'Players now see this scene.', 'ok');
          }}>{live ? 'Live for players' : 'Show to players'}</Button>}
          {gm && <IconButton label="Scene settings" onClick={() => setSettings(true)}><Settings2 className="size-4" /></IconButton>}
        </div>
      </div>
      <div ref={wrap} onTouchMove={onTouchMove} onTouchEnd={() => (pinch.current = null)} onTouchCancel={() => (pinch.current = null)} className={cx('relative min-h-0 flex-1 touch-none bg-[#0b0a0e]', tool === 'pan' ? 'cursor-grab' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair')}>
        <Stage
          ref={stage}
          width={size.w}
          height={size.h}
          x={view.x}
          y={view.y}
          scaleX={view.scale}
          scaleY={view.scale}
          draggable={tool === 'pan'}
          onDragEnd={(e) => e.target === stage.current && setView((v) => ({ ...v, x: e.target.x(), y: e.target.y() }))}
          onWheel={onWheel}
          // Pointer events so drawing, pins and fog work with fingers and pens as well as a mouse.
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
        >
          <Layer listening={tool !== 'pan'}>
            <Rect name="bg" x={0} y={0} width={local.width} height={local.height} fill="#2a2530" />
            {bg && <KImage name="bg" image={bg} width={local.width} height={local.height} />}
            {grid.type !== 'none' && (
              <Shape
                listening={false}
                sceneFunc={(ctx, shape) => {
                  ctx.beginPath();
                  if (grid.type === 'square') {
                    for (let x = grid.offsetX % cell; x <= local.width; x += cell) (ctx.moveTo(x, 0), ctx.lineTo(x, local.height));
                    for (let y = grid.offsetY % cell; y <= local.height; y += cell) (ctx.moveTo(0, y), ctx.lineTo(local.width, y));
                  } else {
                    const r = cell / Math.sqrt(3);
                    const w = cell, h = r * 2;
                    for (let row = -1; row * h * 0.75 < local.height + h; row++)
                      for (let col = -1; col * w < local.width + w; col++) {
                        const cx2 = col * w + (row % 2 ? w / 2 : 0) + grid.offsetX, cy2 = row * h * 0.75 + grid.offsetY;
                        for (let i = 0; i <= 6; i++) {
                          const a = (Math.PI / 3) * i + Math.PI / 6;
                          const px = cx2 + r * Math.cos(a), py = cy2 + r * Math.sin(a);
                          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
                        }
                      }
                  }
                  ctx.strokeShape(shape);
                }}
                stroke={grid.color}
                strokeWidth={1}
                opacity={grid.opacity}
              />
            )}
            {local.drawings.map((d) => <DrawingShape key={d.id} d={d} gmView={gm} />)}
            {draft && <DrawingShape d={draft} gmView />}
          </Layer>
          <Layer listening={tool === 'select'}>
            {local.pins.map((p) => (
              <Group key={p.id} x={p.x} y={p.y} opacity={p.hidden ? 0.55 : 1} onDblClick={() => gm && setEditPin(p)} onDblTap={() => gm && setEditPin(p)} draggable={gm && tool === 'select'} onDragEnd={(e) => void save({ ...local, pins: local.pins.map((x) => (x.id === p.id ? { ...x, x: e.target.x(), y: e.target.y() } : x)) })}>
                <Circle radius={10} fill={p.hidden ? '#7b4fd6' : '#e8b23a'} stroke="#000" strokeWidth={2} />
                <Text text={p.label} y={14} x={-60} width={120} align="center" fontSize={14} fontStyle="bold" fill="#fff" shadowColor="#000" shadowBlur={4} />
              </Group>
            ))}
            {local.tokens.map((t) => {
              const movable = tool === 'select' && canMoveToken(local, t, c.viewer);
              return <TokenShape key={t.id} t={t} cell={cell} draggable={movable} gm={gm} onMove={(x, y) => void moveToken(t, x, y)} onEdit={() => gm && setEditToken(t)} />;
            })}
          </Layer>
          {local.fog.enabled && (
            <Layer listening={false}>
              <Shape
                sceneFunc={(ctx, shape) => {
                  ctx.beginPath();
                  const cols = Math.ceil(local.width / cell) + 1, rows = Math.ceil(local.height / cell) + 1;
                  for (let y = -1; y < rows; y++) for (let x = -1; x < cols; x++) if (!revealed.has(cellKey(x, y))) ctx.rect(x * cell + grid.offsetX, y * cell + grid.offsetY, cell + 0.5, cell + 0.5);
                  ctx.fillShape(shape);
                }}
                fill="#050407"
                opacity={gm ? 0.55 : 1}
              />
            </Layer>
          )}
          {ruler && (
            <Layer listening={false}>
              <Line points={ruler} stroke="#e8b23a" strokeWidth={3 / view.scale} dash={[10, 6]} />
              <Text x={ruler[2] + 10} y={ruler[3] + 10} text={`${dist.toFixed(1)} squares · ${rangeName(dist)}`} fontSize={16 / view.scale} fill="#fff" shadowColor="#000" shadowBlur={6} />
            </Layer>
          )}
        </Stage>
        <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-xs text-white">
          <button onClick={() => setView((v) => ({ ...v, scale: Math.max(0.1, v.scale * 0.85) }))}>−</button>
          <span className="w-12 text-center">{Math.round(view.scale * 100)}%</span>
          <button onClick={() => setView((v) => ({ ...v, scale: Math.min(4, v.scale * 1.15) }))}>+</button>
          {!gm && local.fog.enabled && <span className="ml-2 text-white/70">Fog of war is on</span>}
        </div>
      </div>
      {settings && <SceneSettings rec={rec} data={local} onClose={() => setSettings(false)} onSave={(d) => void save(d)} />}
      {editToken && <TokenEditor t={editToken} onClose={() => setEditToken(null)} onSave={(t) => void save({ ...local, tokens: local.tokens.map((k) => (k.id === t.id ? t : k)) })} onDelete={() => void save({ ...local, tokens: local.tokens.filter((k) => k.id !== editToken.id) })} />}
      {editPin && (
        <Modal open onClose={() => setEditPin(null)} title="Pin" footer={<><Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => (void save({ ...local, pins: local.pins.filter((p) => p.id !== editPin.id) }), setEditPin(null))}>Delete</Button><Button variant="primary" onClick={() => (void save({ ...local, pins: local.pins.map((p) => (p.id === editPin.id ? editPin : p)) }), setEditPin(null))}>Save</Button></>}>
          <div className="space-y-3">
            <Field label="Label"><Input value={editPin.label} onChange={(e) => setEditPin({ ...editPin, label: e.target.value })} /></Field>
            <Field label="Note"><Textarea value={editPin.note} onChange={(e) => setEditPin({ ...editPin, note: e.target.value })} /></Field>
            <Toggle checked={editPin.hidden} onChange={(hidden) => setEditPin({ ...editPin, hidden })} label="GM only" />
          </div>
        </Modal>
      )}
      {addToken && <AddTokens onClose={() => setAddToken(false)} onAdd={(ts) => void save({ ...local, tokens: [...local.tokens, ...ts.map((t, i) => ({ ...t, x: (-view.x + size.w / 2) / view.scale + i * cell, y: (-view.y + size.h / 2) / view.scale }))] })} />}
    </div>
  );
}

const rangeName = (squares: number) => (squares <= 1 ? 'Melee' : squares <= 3 ? 'Very Close' : squares <= 6 ? 'Close' : squares <= 12 ? 'Far' : 'Very Far');
const allCells = (s: SceneData) => {
  const cell = Math.max(8, s.grid.size);
  const out: string[] = [];
  for (let y = -1; y <= Math.ceil(s.height / cell); y++) for (let x = -1; x <= Math.ceil(s.width / cell); x++) out.push(cellKey(x, y));
  return out;
};

function DrawingShape({ d, gmView }: { d: Drawing; gmView: boolean }) {
  const op = d.layer === 'gm' && gmView ? 0.6 : 1;
  const [x1, y1, x2, y2] = d.points;
  if (d.tool === 'pen') return <Line points={d.points} stroke={d.color} strokeWidth={d.width} lineCap="round" lineJoin="round" tension={0.3} opacity={op} listening={false} />;
  if (d.tool === 'rect') return <Rect x={Math.min(x1, x2)} y={Math.min(y1, y2)} width={Math.abs(x2 - x1)} height={Math.abs(y2 - y1)} stroke={d.color} strokeWidth={d.width} opacity={op} listening={false} />;
  if (d.tool === 'circle') return <Ellipse x={(x1 + x2) / 2} y={(y1 + y2) / 2} radiusX={Math.abs(x2 - x1) / 2} radiusY={Math.abs(y2 - y1) / 2} stroke={d.color} strokeWidth={d.width} opacity={op} listening={false} />;
  return <Text x={x1} y={y1} text={d.text ?? ''} fontSize={d.width} fill={d.color} fontStyle="bold" shadowColor="#000" shadowBlur={4} opacity={op} listening={false} />;
}

function TokenShape({ t, cell, draggable, gm, onMove, onEdit }: { t: Token; cell: number; draggable: boolean; gm: boolean; onMove: (x: number, y: number) => void; onEdit: () => void }) {
  const app = useApp();
  const c = useCampaign();
  const img = useImageEl(app.fileUrl(c.origin, t.image));
  const r = (cell * t.size) / 2 - 2;
  const enc = c.campaign.state.activeEncounterId ? c.get<'encounter'>(c.campaign.state.activeEncounterId) : undefined;
  const adv = t.adversaryKey ? enc?.data.adversaries.find((a) => a.key === t.adversaryKey) : undefined;
  const ch = t.characterId ? c.get<'character'>(t.characterId) : undefined;
  const spot = c.campaign.state.spotlight && (c.campaign.state.spotlight === t.characterId);
  return (
    <Group x={t.x} y={t.y} draggable={draggable} onDragEnd={(e) => onMove(e.target.x(), e.target.y())} onDblClick={onEdit} onDblTap={onEdit} opacity={t.hidden ? 0.45 : 1}>
      {spot && <Circle radius={r + 7} stroke="#e8b23a" strokeWidth={4} shadowColor="#e8b23a" shadowBlur={16} />}
      <Circle radius={r} fill={t.color} stroke={t.locked ? '#888' : '#fff'} strokeWidth={3} shadowColor="#000" shadowBlur={8} />
      {img && (
        <Group clipFunc={(ctx) => ctx.arc(0, 0, r - 2, 0, Math.PI * 2)}>
          <KImage image={img} x={-r} y={-r} width={r * 2} height={r * 2} />
        </Group>
      )}
      {!img && <Text text={(t.label || t.name).slice(0, 2).toUpperCase()} x={-r} y={-r * 0.4} width={r * 2} align="center" fontSize={r * 0.8} fontStyle="bold" fill="#fff" />}
      <Text text={t.name} x={-cell} y={r + 4} width={cell * 2} align="center" fontSize={13} fontStyle="bold" fill="#fff" shadowColor="#000" shadowBlur={4} />
      {(adv || ch) && gm && (
        <Rect x={-r} y={-r - 8} width={r * 2 * Math.max(0, 1 - (adv ? adv.hpMarked : ch!.data.hpMarked) / Math.max(1, adv ? (c.content.adversaries.find((a) => a.id === adv.adversaryId)?.hp ?? 1) : 6))} height={4} fill="#d9534f" />
      )}
      {t.hidden && <Text text="hidden" x={-r} y={-r - 20} width={r * 2} align="center" fontSize={10} fill="#c9b4ff" />}
    </Group>
  );
}

function TokenEditor({ t: initial, onClose, onSave, onDelete }: { t: Token; onClose: () => void; onSave: (t: Token) => void; onDelete: () => void }) {
  const c = useCampaign();
  const [t, setT] = useState(initial);
  return (
    <Modal open onClose={onClose} title="Token" footer={<><Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => (onDelete(), onClose())}>Remove</Button><Button variant="primary" onClick={() => (onSave(t), onClose())}>Save</Button></>}>
      <div className="flex gap-4">
        <ImagePicker value={t.image} onChange={(image) => setT({ ...t, image })} label="Token art" round className="size-24" />
        <div className="grid flex-1 gap-3">
          <Field label="Name"><Input value={t.name} onChange={(e) => setT({ ...t, name: e.target.value })} /></Field>
          <div className="flex gap-3">
            <Field label="Size (squares)"><NumberInput value={t.size} min={1} max={6} onChange={(size) => setT({ ...t, size })} /></Field>
            <Field label="Colour"><input type="color" value={t.color} onChange={(e) => setT({ ...t, color: e.target.value })} className="h-9 w-16 rounded border border-line bg-transparent" /></Field>
          </div>
        </div>
      </div>
      <div className="mt-4 grid gap-3">
        <Field label="Linked character">
          <Select value={t.characterId ?? ''} onChange={(e) => { const ch = c.get<'character'>(e.target.value); setT({ ...t, characterId: e.target.value || undefined, controlledBy: ch ? [ch.ownerId] : t.controlledBy }); }}>
            <option value="">None</option>
            {c.list('character').map((p) => <option key={p.id} value={p.id}>{p.data.name}</option>)}
          </Select>
        </Field>
        <Field label="Players who can move it">
          <div className="flex flex-wrap gap-1">
            {c.members.filter((m) => m.role === 'player').map((m) => {
              const on = t.controlledBy.includes(m.id);
              return <button key={m.id} onClick={() => setT({ ...t, controlledBy: on ? t.controlledBy.filter((x) => x !== m.id) : [...t.controlledBy, m.id] })} className={cx('rounded-full border px-2 py-0.5 text-xs', on ? 'border-accent bg-accent/15' : 'border-line text-muted')}>{m.name}</button>;
            })}
            {c.members.filter((m) => m.role === 'player').length === 0 && <span className="text-xs text-faint">No players yet.</span>}
          </div>
        </Field>
        <Toggle checked={t.hidden} onChange={(hidden) => setT({ ...t, hidden })} label={<span className="flex items-center gap-1"><EyeOff className="size-3.5" />Hidden from players</span>} />
        <Toggle checked={t.locked} onChange={(locked) => setT({ ...t, locked })} label={<span className="flex items-center gap-1">{t.locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}Locked in place</span>} />
      </div>
    </Modal>
  );
}

function AddTokens({ onClose, onAdd }: { onClose: () => void; onAdd: (t: Token[]) => void }) {
  const c = useCampaign();
  const enc = c.campaign.state.activeEncounterId ? c.get<'encounter'>(c.campaign.state.activeEncounterId) : undefined;
  const [name, setName] = useState('');
  const mk = (p: Partial<Token>): Token => ({ id: uid(), name: 'Token', color: '#d9534f', x: 0, y: 0, size: 1, hidden: false, locked: false, controlledBy: [], ...p });
  return (
    <Modal open onClose={onClose} title="Add tokens">
      <div className="space-y-4">
        <div>
          <div className="mb-1 text-xs font-semibold uppercase text-muted">Characters</div>
          <div className="flex flex-wrap gap-1">
            {c.list('character').map((p) => <Button key={p.id} size="sm" onClick={() => (onAdd([mk({ name: p.data.name, image: p.data.tokenImage ?? p.data.portrait, color: '#5cae74', characterId: p.id, controlledBy: [p.ownerId] })]), onClose())}>{p.data.name}</Button>)}
          </div>
        </div>
        {enc && (
          <div>
            <div className="mb-1 text-xs font-semibold uppercase text-muted">From the active encounter</div>
            <div className="flex flex-wrap gap-1">
              {enc.data.adversaries.map((a) => <Button key={a.key} size="sm" onClick={() => onAdd([mk({ name: a.label, adversaryKey: a.key, hidden: true })])}>{a.label}</Button>)}
              <Button size="sm" variant="primary" onClick={() => (onAdd(enc.data.adversaries.map((a) => mk({ name: a.label, adversaryKey: a.key, hidden: true }))), onClose())}>All (hidden)</Button>
            </div>
          </div>
        )}
        <form className="flex gap-2" onSubmit={(e) => (e.preventDefault(), name && (onAdd([mk({ name })]), onClose()))}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Custom token name" />
          <Button type="submit" icon={<ImagePlus className="size-4" />}>Add</Button>
        </form>
      </div>
    </Modal>
  );
}

function SceneSettings({ rec, data, onClose, onSave }: { rec: CampaignRecord<'scene'>; data: SceneData; onClose: () => void; onSave: (d: SceneData) => void }) {
  const c = useCampaign();
  const ask = useConfirm();
  const [d, setD] = useState(data);
  const g = d.grid;
  const setGrid = (p: Partial<SceneData['grid']>) => setD({ ...d, grid: { ...g, ...p } });
  return (
    <Modal open onClose={onClose} wide title="Scene settings" footer={<>
      <Button variant="ghost" icon={<Trash2 className="size-4" />} onClick={async () => { if (await ask({ title: 'Delete this scene?', danger: true, body: 'It moves to the campaign trash.' })) { await c.remove(rec); onClose(); navigate(`/c/${c.key}/tabletop`); } }}>Delete scene</Button>
      <Button variant="primary" onClick={() => (onSave(d), onClose())}>Save</Button>
    </>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Name"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
          <Field label="Folder"><Input value={d.folder} onChange={(e) => setD({ ...d, folder: e.target.value })} placeholder="Act 1" /></Field>
          <Field label="Map image" hint="The scene takes the image's size."><ImagePicker value={d.background} onChange={(background) => setD({ ...d, background })} label="Upload map" className="h-36 w-full" /></Field>
          <div className="flex gap-3">
            <Field label="Width (px)"><NumberInput className="w-28" value={d.width} min={200} max={20000} onChange={(width) => setD({ ...d, width })} /></Field>
            <Field label="Height (px)"><NumberInput className="w-28" value={d.height} min={200} max={20000} onChange={(height) => setD({ ...d, height })} /></Field>
          </div>
        </div>
        <div className="space-y-3">
          <Field label="Grid"><Select value={g.type} onChange={(e) => setGrid({ type: e.target.value as SceneData['grid']['type'] })}><option value="square">Square</option><option value="hex">Hexagonal</option><option value="none">No grid</option></Select></Field>
          <div className="flex flex-wrap gap-3">
            <Field label="Cell size"><NumberInput value={g.size} min={10} max={400} onChange={(size) => setGrid({ size })} /></Field>
            <Field label="Offset X"><NumberInput value={g.offsetX} min={-400} max={400} onChange={(offsetX) => setGrid({ offsetX })} /></Field>
            <Field label="Offset Y"><NumberInput value={g.offsetY} min={-400} max={400} onChange={(offsetY) => setGrid({ offsetY })} /></Field>
          </div>
          <div className="flex gap-3">
            <Field label="Line colour"><input type="color" value={g.color} onChange={(e) => setGrid({ color: e.target.value })} className="h-9 w-16 rounded border border-line bg-transparent" /></Field>
            <Field label={`Opacity ${Math.round(g.opacity * 100)}%`}><input type="range" min={0} max={1} step={0.05} value={g.opacity} onChange={(e) => setGrid({ opacity: Number(e.target.value) })} /></Field>
          </div>
          <Toggle checked={d.fog.enabled} onChange={(enabled) => setD({ ...d, fog: { ...d.fog, enabled } })} label="Fog of war" hint="Players only see revealed squares; hidden tokens and pins under fog are never sent to them." />
          <Field label="Players can move"><Select value={d.playersCanMove} onChange={(e) => setD({ ...d, playersCanMove: e.target.value as SceneData['playersCanMove'] })}><option value="own">Only their own tokens</option><option value="all">Any visible, unlocked token</option><option value="none">Nothing</option></Select></Field>
          <Toggle checked={d.playersCanDraw} onChange={(playersCanDraw) => setD({ ...d, playersCanDraw })} label="Players can draw" />
        </div>
      </div>
    </Modal>
  );
}
