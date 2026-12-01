import assert from 'node:assert/strict';
import { test } from 'node:test';

import { scan } from './scan.ts';

test('flags em dashes and double hyphens', () => {
  assert.deepEqual(scan(['He waited—then left.'], []), ['The new text uses an em dash.']);
  assert.deepEqual(scan(['He waited -- then left.', 'Fine.'], []), ['New paragraph 1 uses an em dash.']);
  assert.deepEqual(scan(['A well-made coat - nothing more.'], []), []);
});

test('flags banned words on word boundaries, any case', () => {
  assert.deepEqual(scan(['She felt a Tapestry of grief.'], ['tapestry']), ['The new text uses the banned word "tapestry".']);
  assert.deepEqual(scan(['Tapestries hung there.'], ['tapestry']), []);
  assert.deepEqual(scan(['It was quiet.'], ['  ', 'delve']), []);
  assert.deepEqual(scan(['A sigh of relief.'], ['sigh of relief']), ['The new text uses the banned word "sigh of relief".']);
});
