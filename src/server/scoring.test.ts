import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextStreak, rarityScore } from './scoring.ts';

await test('rarity counts other solvers on different paths and rounds to whole percentages', () => {
  assert.equal(rarityScore(1, 1), 100);
  assert.equal(rarityScore(10, 10), 0);
  assert.equal(rarityScore(1, 10), 100);
  assert.equal(rarityScore(2, 4), 67);
  assert.equal(rarityScore(3, 4), 33);
});

await test('a streak continues across the UTC year boundary and resets after a missed date', () => {
  assert.deepEqual(nextStreak('2027-01-01', { date: '2026-12-31', count: 7 }), {
    date: '2027-01-01',
    count: 8,
  });
  assert.deepEqual(nextStreak('2027-01-02', { date: '2026-12-31', count: 7 }), {
    date: '2027-01-02',
    count: 1,
  });
});

await test('relocking a replacement trail on the same UTC day preserves the streak', () => {
  const streak = { date: '2027-01-01', count: 8 };
  assert.deepEqual(nextStreak(streak.date, streak), streak);
});
