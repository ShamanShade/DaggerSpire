import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Trash2, Share2 } from 'lucide-react';
import { KIND_INFO, recordTitle, type CampaignRecord, type Link, type RecordKind } from '@daggerspire/core';
import { useCampaign } from '../lib/campaign.tsx';
import { Button, Field, IconButton, Input, Modal, Select, cx } from './kit.tsx';
import { openRecordLink } from './widgets.tsx';

export const LINKABLE: RecordKind[] = ['npc', 'character', 'faction', 'location', 'event', 'quest', 'lore', 'story'];
const KIND_COLOR: Partial<Record<RecordKind, string>> = { npc: '#d4a446', character: '#5cae74', faction: '#7b4fd6', location: '#3e8ed0', event: '#d9534f', quest: '#e8b23a', lore: '#a99c8a', story: '#c96f3b' };

/** Relationship records touching one record, with a quick way to add more. */
export function Relationships({ of, readOnly }: { of: Link; readOnly?: boolean }) {
  const c = useCampaign();
  const [adding, setAdding] = useState(false);
  const links = c.list('link').filter((l) => (l.data.from.id === of.id || l.data.to.id === of.id));
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted">Relationships</div>
        {!readOnly && c.isGm && <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => setAdding(true)}>Connect</Button>}
      </div>
      {links.length === 0 && <p className="text-sm text-faint">No connections yet.</p>}
      <div className="space-y-1">
        {links.map((l) => {
          const other = l.data.from.id === of.id ? l.data.to : l.data.from;
          const rec = c.get(other.id);
          if (!rec) return null;
          return (
            <div key={l.id} className="flex items-center gap-2 text-sm">
              <span className="text-muted">{l.data.label || 'related to'}</span>
              <button className="text-accent hover:underline" onClick={() => openRecordLink(c.key, rec.kind, rec.id)}>{recordTitle(rec)}</button>
              <span className="text-xs text-faint">{KIND_INFO[rec.kind].label}</span>
              {!readOnly && c.isGm && <IconButton label="Remove" className="ml-auto size-6" onClick={() => void c.remove(l)}><Trash2 className="size-3.5" /></IconButton>}
            </div>
          );
        })}
      </div>
      <LinkDialog open={adding} onClose={() => setAdding(false)} from={of} />
    </div>
  );
}

export function LinkDialog({ open, onClose, from }: { open: boolean; onClose: () => void; from?: Link }) {
  const c = useCampaign();
  const [a, setA] = useState(from?.id ?? '');
  const [b, setB] = useState('');
  const [label, setLabel] = useState('');
  useEffect(() => setA(from?.id ?? ''), [from?.id]);
  const options = LINKABLE.flatMap((k) => c.list(k).map((r) => ({ id: r.id, kind: k, label: `${recordTitle(r)} (${KIND_INFO[k].label})` })));
  const pick = (v: string, set: (s: string) => void) => (
    <Select value={v} onChange={(e) => set(e.target.value)}>
      <option value="">Choose…</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </Select>
  );
  const save = async () => {
    const fa = options.find((o) => o.id === a)!;
    const fb = options.find((o) => o.id === b)!;
    await c.create('link', { from: { kind: fa.kind, id: fa.id }, to: { kind: fb.kind, id: fb.id }, label });
    setB('');
    setLabel('');
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} title="Connect two things" footer={<Button variant="primary" disabled={!a || !b || a === b} onClick={() => void save()}>Connect</Button>}>
      <div className="space-y-3">
        <Field label="From">{pick(a, setA)}</Field>
        <Field label="Relationship" hint="e.g. rival of, member of, sworn to, located in, betrayed"><Input value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="To">{pick(b, setB)}</Field>
      </div>
    </Modal>
  );
}

/** Force-directed graph of every relationship the viewer can see. Drag nodes; click to open. */
export function RelationshipGraph({ height = 560, kinds }: { height?: number; kinds?: RecordKind[] }) {
  const c = useCampaign();
  const links = c.list('link');
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<RecordKind | 'all'>('all');
  const nodes = useMemo(() => {
    const ids = new Set(links.flatMap((l) => [l.data.from.id, l.data.to.id]));
    return [...ids].map((id) => c.get(id)).filter((r): r is CampaignRecord => !!r && (!kinds || kinds.includes(r.kind)));
  }, [links, c]);
  const pos = useRef(new Map<string, { x: number; y: number; vx: number; vy: number }>());
  const [, tick] = useState(0);
  const [drag, setDrag] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const W = window.innerWidth < 640 ? 420 : 1000; // phones: fewer units across keeps the names readable
  const H = height;
  useEffect(() => {
    for (const n of nodes) if (!pos.current.has(n.id)) pos.current.set(n.id, { x: W / 2 + (Math.random() - 0.5) * 400, y: H / 2 + (Math.random() - 0.5) * 300, vx: 0, vy: 0 });
    let frames = 0;
    let raf = 0;
    const step = () => {
      const P = pos.current;
      const list = nodes.map((n) => [n.id, P.get(n.id)!] as const);
      for (const [, a] of list) {
        for (const [, b] of list) {
          if (a === b) continue;
          const dx = a.x - b.x, dy = a.y - b.y;
          const d2 = Math.max(100, dx * dx + dy * dy);
          a.vx += (dx / d2) * 900;
          a.vy += (dy / d2) * 900;
        }
        a.vx += (W / 2 - a.x) * 0.002;
        a.vy += (H / 2 - a.y) * 0.002;
      }
      for (const l of links) {
        const a = P.get(l.data.from.id), b = P.get(l.data.to.id);
        if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.sqrt(dx * dx + dy * dy) || 1;
        const f = (d - 160) * 0.01;
        a.vx += (dx / d) * f; a.vy += (dy / d) * f;
        b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
      }
      for (const [id, p] of list) {
        if (id === drag) continue;
        p.vx *= 0.82; p.vy *= 0.82;
        p.x = Math.max(40, Math.min(W - 40, p.x + p.vx));
        p.y = Math.max(30, Math.min(H - 30, p.y + p.vy));
      }
      tick((t) => t + 1);
      if (++frames < 220 || drag) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [nodes.length, links.length, drag]);
  const toSvg = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const visible = (r: CampaignRecord) => filter === 'all' || r.kind === filter;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {(['all', ...LINKABLE] as const).map((k) => (
          <button key={k} onClick={() => setFilter(k)} className={cx('flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs', filter === k ? 'border-accent bg-accent/15' : 'border-line text-muted')}>
            {k !== 'all' && <span className="size-2 rounded-full" style={{ background: KIND_COLOR[k] }} />}
            {k === 'all' ? 'Everything' : KIND_INFO[k].plural}
          </button>
        ))}
        {c.isGm && <Button size="sm" className="ml-auto" icon={<Share2 className="size-3.5" />} onClick={() => setAdding(true)}>Connect</Button>}
      </div>
      {nodes.length === 0 ? (
        <div className="flex items-center justify-center rounded-xl border border-dashed border-line text-sm text-muted" style={{ height: 240 }}>Connect NPCs, characters, factions, places and events to see how your world fits together.</div>
      ) : (
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="w-full rounded-xl border border-line bg-bg2" style={{ height }} onPointerMove={(e) => { if (!drag) return; const p = pos.current.get(drag)!; Object.assign(p, toSvg(e), { vx: 0, vy: 0 }); tick((t) => t + 1); }} onPointerUp={() => setDrag(null)}>
          {links.map((l) => {
            const a = pos.current.get(l.data.from.id), b = pos.current.get(l.data.to.id);
            const ra = c.get(l.data.from.id), rb = c.get(l.data.to.id);
            if (!a || !b || !ra || !rb) return null;
            const dim = !visible(ra) && !visible(rb);
            return (
              <g key={l.id} opacity={dim ? 0.15 : 0.9}>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--border)" strokeWidth={2} />
                {l.data.label && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" fontSize={11} fill="var(--muted)">{l.data.label}</text>}
              </g>
            );
          })}
          {nodes.map((n) => {
            const p = pos.current.get(n.id);
            if (!p) return null;
            return (
              <g key={n.id} transform={`translate(${p.x},${p.y})`} opacity={visible(n) ? 1 : 0.2} className="cursor-pointer" onPointerDown={(e) => { (e.target as Element).setPointerCapture?.(e.pointerId); setDrag(n.id); }} onDoubleClick={() => openRecordLink(c.key, n.kind, n.id)}>
                <circle className="touch-none" r={16} fill={KIND_COLOR[n.kind] ?? '#888'} stroke="var(--bg)" strokeWidth={3} />
                <text y={32} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--text)">{recordTitle(n)}</text>
              </g>
            );
          })}
        </svg>
      )}
      <p className="mt-2 text-xs text-faint">Drag to arrange. Double-click to open.</p>
      <LinkDialog open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
