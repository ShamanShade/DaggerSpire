import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewer } from '../src/lib/update.ts';

test('isNewer compares release versions', () => {
  assert.equal(isNewer('2.0.2', '2.0.1'), true);
  assert.equal(isNewer('v2.1.0', '2.0.9'), true);
  assert.equal(isNewer('2.0.10', '2.0.9'), true);
  assert.equal(isNewer('2.0.1', '2.0.1'), false);
  assert.equal(isNewer('2.0.0', '2.0.1'), false);
  assert.equal(isNewer('2.1', '2.0.5'), true);
});
