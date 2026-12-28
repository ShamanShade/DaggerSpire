import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Autosaver } from '../src/lib/autosave.ts';

test('a save finishing never replaces letters typed since it started', async () => {
  const saved: string[] = [];
  let finish = () => {};
  const a = new Autosaver('Lun');
  a.save = (v) => new Promise<void>((r) => { saved.push(v); finish = r; });
  a.edit('Luna', 1e6);
  const first = a.flush();
  await Promise.resolve();
  a.edit('Luna s', 1e6);
  assert.equal(a.adopt('Luna'), false, 'the echo of our own save is refused while typing');
  finish();
  await first;
  assert.equal(a.adopt('Luna'), false, 'still unsaved');
  const second = a.flush();
  await Promise.resolve();
  finish();
  await second;
  assert.deepEqual(saved, ['Luna', 'Luna s']);
  assert.equal(a.adopt('Luna smiled'), true, 'someone else’s edit is taken once everything is saved');
  await a.flush();
  assert.equal(saved.length, 2, 'an adopted copy is not saved again');
});

test('a failed save is kept and tried again', async () => {
  const a = new Autosaver('');
  const states: string[] = [];
  a.onState = (s) => states.push(s);
  a.save = async () => { throw new Error('offline'); };
  a.edit('x', 1e6);
  await a.flush();
  assert.equal(states.at(-1), 'error');
  let got = '';
  a.save = async (v) => void (got = v);
  await a.flush();
  assert.equal(got, 'x');
});
