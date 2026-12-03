import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRAMES, fromFrame, sessionZeroForPlayers, tableSafety } from '../src/index.ts';

test('session zero from the Witherwild frame keeps GM-only sections out of the player copy', () => {
  const s = fromFrame(FRAMES[0].id);
  assert.equal(s.name, 'The Witherwild');
  assert.ok(s.sections.pitch && s.sections.inciting && s.questions.length === 4);
  const p = sessionZeroForPlayers(s);
  assert.ok(p.sections.pitch);
  assert.equal(p.sections.inciting, undefined);
  assert.equal(p.sections.gmPrinciples, undefined);
  const shared = sessionZeroForPlayers({ ...s, shown: { inciting: true, pitch: false } });
  assert.ok(shared.sections.inciting);
  assert.equal(shared.sections.pitch, undefined);
});

test('table lines and veils merge without duplicates or names', () => {
  const s = { ...fromFrame(FRAMES[0].id), lines: ['Harm to children'], veils: [] };
  const t = tableSafety(s, [{ answers: {}, concept: '', ready: true, lines: [' Harm to children', 'Spiders'], veils: ['Torture'] }]);
  assert.deepEqual(t, { lines: ['Harm to children', 'Spiders'], veils: ['Torture'] });
});
