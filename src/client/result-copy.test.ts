/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resultSummary } from './result-copy.ts';

await test('shared results omit the solution and include a post link only when known', () => {
  const result = {
    date: '2026-12-06',
    rarityScore: 78.6,
    streak: 2,
    pathKey: '0,0;0,1',
  };
  const text = 'UNTRODDEN — 2026-12-06\nRarity score: 79/100\nStreak: 2 days';
  assert.equal(resultSummary(result), text);
  assert.equal(
    resultSummary(result, 't3_abc'),
    text + '\nhttps://www.reddit.com/comments/abc'
  );
  assert.equal(resultSummary(result, 't1_abc'), text);
  assert.equal(
    resultSummary({ ...result, elapsedMs: 75_000, hinted: true }),
    text + '\nTime: 01:15\nHint used'
  );
});
