import assert from 'node:assert/strict';
import { test } from 'node:test';

import { smartQuotes, usesCurlyQuotes } from './typography.ts';

test('double quotes open and close', () => {
  assert.equal(smartQuotes('"Go," Zelda said. "Now."'), '“Go,” Zelda said. “Now.”');
});

test('apostrophes and single quotes', () => {
  assert.equal(smartQuotes("Epona's ribs. It's fine."), 'Epona’s ribs. It’s fine.');
  assert.equal(smartQuotes("I can hear 'em. Back in '98."), 'I can hear ’em. Back in ’98.');
  assert.equal(smartQuotes("She said 'never' twice."), 'She said ‘never’ twice.');
});

test('detects curly style', () => {
  assert.equal(usesCurlyQuotes(['plain "text"']), false);
  assert.equal(usesCurlyQuotes(['Link’s']), true);
});
