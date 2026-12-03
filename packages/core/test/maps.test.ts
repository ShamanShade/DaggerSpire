import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SRD, generateDungeon, generateWilderness, newMap, paint, playerView, setFog, suggestEncounter, battleBudget, TERRAIN } from '../src/index.ts';

const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

test('players never get fogged tiles or hidden pins', () => {
  let m = newMap('Keep', 8, 6);
  m = paint(m, 2, 2, 'b');
  m = { ...m, pins: [{ key: 'a', x: 2, y: 2, label: 'Vault', note: 'gold', hidden: false }, { key: 'b', x: 0, y: 0, label: 'Trap', note: '', hidden: true }] };
  m = setFog(m, 2, 2, true);
  const v = playerView(m);
  assert.equal(v.tiles[2 * 8 + 2], '?');
  assert.equal(v.pins.length, 0, 'fogged pin and hidden pin both dropped');
  assert.ok(!v.fog.includes('1'));
  const revealed = playerView(setFog(m, 2, 2, false, 1));
  assert.equal(revealed.tiles[2 * 8 + 2], 'b');
  assert.deepEqual(revealed.pins.map((p) => p.label), ['Vault']);
});

test('generators: valid tiles, every dungeon room reachable', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const w = generateWilderness('W', 30, 20, seeded(seed));
    assert.equal(w.tiles.length, 600);
    assert.ok([...w.tiles].every((c) => c in TERRAIN));
    const d = generateDungeon('D', 30, 20, seeded(seed));
    assert.ok(d.pins.length >= 3, `seed ${seed}: ${d.pins.length} rooms`);
    // flood fill from room 1 over floor reaches every room
    const seen = new Set<number>();
    const stack = [d.pins[0].y * d.cols + d.pins[0].x];
    while (stack.length) {
      const i = stack.pop()!;
      if (seen.has(i) || d.tiles[i] === '#') continue;
      seen.add(i);
      const x = i % d.cols;
      if (x > 0) stack.push(i - 1);
      if (x < d.cols - 1) stack.push(i + 1);
      if (i >= d.cols) stack.push(i - d.cols);
      if (i < d.tiles.length - d.cols) stack.push(i + d.cols);
    }
    for (const p of d.pins) assert.ok(seen.has(p.y * d.cols + p.x), `seed ${seed}: room ${p.label} unreachable`);
    assert.ok(!d.fog.includes('0'), 'dungeons start fully fogged');
  }
});

test('auto-built encounters fit the budget and the tier', () => {
  for (let seed = 1; seed <= 40; seed++) {
    for (const [pcs, tier] of [[3, 1], [4, 2], [5, 3], [4, 4]]) {
      const enc = suggestEncounter(SRD.adversaries, pcs, tier, seeded(seed));
      assert.ok(enc.length > 0, `seed ${seed}`);
      assert.ok(enc.every((a) => a.tier === tier));
      assert.ok(battleBudget(pcs, tier, enc).left >= 0, `seed ${seed}: over budget`);
    }
  }
});
