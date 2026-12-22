import type { Rng } from './rules.ts';
import { BP_COST, battleBudget, bpType } from './play.ts';
import type { AdversaryDef } from './types.ts';

/** Terrain palette: one character per cell in `CampaignMap.tiles`. '?' means unknown (fogged, in the players' copy). */
export const TERRAIN: Record<string, { label: string; color: string }> = {
  '.': { label: 'Floor', color: '#3a3346' },
  '#': { label: 'Wall', color: '#15121c' },
  g: { label: 'Grass', color: '#4f7a3a' },
  f: { label: 'Forest', color: '#24502b' },
  w: { label: 'Water', color: '#2c5d8f' },
  m: { label: 'Mountain', color: '#6e6457' },
  r: { label: 'Road', color: '#7b5a3a' },
  s: { label: 'Sand', color: '#d8c27f' },
  b: { label: 'Building', color: '#8a4b3a' },
  d: { label: 'Door', color: '#b8862e' },
  l: { label: 'Lava', color: '#c1441e' },
  '?': { label: 'Unknown', color: '#0c0a10' },
};

export type MapPin = { key: string; x: number; y: number; label: string; note: string; hidden: boolean };
export type CampaignMap = {
  key: string;
  name: string;
  cols: number;
  rows: number;
  /** cols×rows terrain characters, row by row. */
  tiles: string;
  /** cols×rows of '1' (fogged) or '0' (visible). */
  fog: string;
  pins: MapPin[];
  /** Shown to players (as their fogged copy). */
  shown: boolean;
};

export const MAP_MIN = 6;
export const MAP_MAX = 40;
const clampSize = (n: number) => Math.max(MAP_MIN, Math.min(MAP_MAX, Math.round(n) || MAP_MIN));

export function newMap(name: string, cols: number, rows: number, fill = 'g'): CampaignMap {
  cols = clampSize(cols);
  rows = clampSize(rows);
  return { key: Math.random().toString(36).slice(2, 10), name, cols, rows, tiles: fill.repeat(cols * rows), fog: '0'.repeat(cols * rows), pins: [], shown: false };
}

const setAt = (s: string, i: number, ch: string) => s.slice(0, i) + ch + s.slice(i + 1);
export const paint = (m: CampaignMap, x: number, y: number, ch: string): CampaignMap => ({ ...m, tiles: setAt(m.tiles, y * m.cols + x, ch) });
export const setFog = (m: CampaignMap, x: number, y: number, fogged: boolean, radius = 0): CampaignMap => {
  let fog = m.fog;
  for (let j = y - radius; j <= y + radius; j++)
    for (let i = x - radius; i <= x + radius; i++) if (i >= 0 && j >= 0 && i < m.cols && j < m.rows) fog = setAt(fog, j * m.cols + i, fogged ? '1' : '0');
  return { ...m, fog };
};

/** What players receive: fogged cells become '?', and hidden or fogged pins are dropped. Never send the GM's copy to players. */
export function playerView(m: CampaignMap): CampaignMap {
  let tiles = '';
  for (let i = 0; i < m.tiles.length; i++) tiles += m.fog[i] === '1' ? '?' : m.tiles[i];
  return { ...m, tiles, fog: '0'.repeat(m.fog.length), pins: m.pins.filter((p) => !p.hidden && m.fog[p.y * m.cols + p.x] !== '1') };
}

/** Value noise for the wilderness generator: smooth random field in [0,1). */
function noiseField(cols: number, rows: number, scale: number, rng: Rng) {
  const gw = Math.ceil(cols / scale) + 2;
  const gh = Math.ceil(rows / scale) + 2;
  const grid = Array.from({ length: gw * gh }, rng);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const fx = x / scale, fy = y / scale;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = smooth(fx - x0), ty = smooth(fy - y0);
    const g = (i: number, j: number) => grid[j * gw + i];
    const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * tx;
    const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * tx;
    return a + (b - a) * ty;
  };
}

/** Lakes, grassland, forest and mountains, with a road winding across. */
export function generateWilderness(name: string, cols: number, rows: number, rng: Rng = Math.random): CampaignMap {
  const m = newMap(name, cols, rows);
  const height = noiseField(m.cols, m.rows, 6, rng);
  const wood = noiseField(m.cols, m.rows, 4, rng);
  let tiles = '';
  for (let y = 0; y < m.rows; y++)
    for (let x = 0; x < m.cols; x++) {
      const h = height(x, y);
      tiles += h < 0.2 ? 'w' : h < 0.25 ? 's' : h > 0.78 ? 'm' : wood(x, y) > 0.6 ? 'f' : 'g';
    }
  // A road from the left edge to the right, drifting up and down, bridging water.
  let y = Math.floor(rng() * m.rows);
  for (let x = 0; x < m.cols; x++) {
    const i = y * m.cols + x;
    if (tiles[i] !== 'm') tiles = setAt(tiles, i, 'r');
    const step = rng();
    y = Math.max(0, Math.min(m.rows - 1, y + (step < 0.25 ? -1 : step > 0.75 ? 1 : 0)));
  }
  return { ...m, tiles };
}

/** Rooms joined by corridors in a sea of wall; every room is reachable. */
export function generateDungeon(name: string, cols: number, rows: number, rng: Rng = Math.random): CampaignMap {
  const m = newMap(name, cols, rows, '#');
  let tiles = m.tiles;
  const rooms: { x: number; y: number; w: number; h: number }[] = [];
  const target = Math.max(3, Math.floor((m.cols * m.rows) / 60));
  for (let tries = 0; tries < 200 && rooms.length < target; tries++) {
    const w = 3 + Math.floor(rng() * 5), h = 3 + Math.floor(rng() * 4);
    const x = 1 + Math.floor(rng() * Math.max(1, m.cols - w - 2)), y = 1 + Math.floor(rng() * Math.max(1, m.rows - h - 2));
    if (x + w >= m.cols - 1 || y + h >= m.rows - 1) continue;
    if (rooms.some((r) => x <= r.x + r.w && x + w >= r.x && y <= r.y + r.h && y + h >= r.y)) continue; // keep a wall between rooms
    rooms.push({ x, y, w, h });
  }
  for (const r of rooms) for (let j = r.y; j < r.y + r.h; j++) for (let i = r.x; i < r.x + r.w; i++) tiles = setAt(tiles, j * m.cols + i, '.');
  // Corridors: each room to the next, L-shaped, so the chain connects them all.
  const center = (r: (typeof rooms)[number]) => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) });
  for (let k = 1; k < rooms.length; k++) {
    const a = center(rooms[k - 1]), b = center(rooms[k]);
    for (let i = Math.min(a.x, b.x); i <= Math.max(a.x, b.x); i++) tiles = setAt(tiles, a.y * m.cols + i, tiles[a.y * m.cols + i] === '#' ? '.' : tiles[a.y * m.cols + i]);
    for (let j = Math.min(a.y, b.y); j <= Math.max(a.y, b.y); j++) tiles = setAt(tiles, j * m.cols + b.x, tiles[j * m.cols + b.x] === '#' ? '.' : tiles[j * m.cols + b.x]);
  }
  const pins: MapPin[] = rooms.map((r, i) => ({ key: `room${i + 1}`, x: center(r).x, y: center(r).y, label: String(i + 1), note: `Room ${i + 1}`, hidden: true }));
  return { ...m, tiles, pins, fog: '1'.repeat(m.cols * m.rows) };
}

// ---------------------------------------------------------------- Encounter auto-builder

/**
 * Picks adversaries of the party's tier to fill the Battle Point budget: usually one big threat
 * (Leader, Bruiser or Solo), then Standards and friends, topped up with a Minion group.
 */
export function suggestEncounter(all: AdversaryDef[], pcs: number, partyTier: number, rng: Rng = Math.random): AdversaryDef[] {
  const pool = all.filter((a) => a.tier === partyTier && BP_COST[bpType(a.type)] !== undefined);
  const pick = (types: string[]) => {
    const list = pool.filter((a) => types.includes(bpType(a.type)));
    return list.length ? list[Math.floor(rng() * list.length)] : null;
  };
  const chosen: AdversaryDef[] = [];
  const left = () => battleBudget(pcs, partyTier, chosen).left;
  const big = pick(rng() < 0.5 ? ['Leader', 'Bruiser'] : ['Solo', 'Leader', 'Bruiser']);
  if (big && BP_COST[big.type] <= left()) chosen.push(big);
  for (let guard = 0; guard < 30 && left() >= 2; guard++) {
    const a = pick(['Standard', 'Skulk', 'Ranged', 'Horde', 'Support', 'Social']);
    if (!a || BP_COST[bpType(a.type)] > left()) break;
    chosen.push(a);
  }
  const minion = pick(['Minion']);
  if (minion && left() >= 1) for (let i = 0; i < pcs; i++) chosen.push(minion); // one group as large as the party costs 1
  return chosen;
}
