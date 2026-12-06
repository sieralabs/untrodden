import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countPaths,
  generate,
  pathKey,
  validatePath,
} from '../shared/puzzle.ts';
import type { Puzzle } from '../shared/types.ts';

const start = { row: 0, col: 0 };
const right = { row: 0, col: 1 };
const down = { row: 1, col: 0 };
const summit = { row: 1, col: 1 };
const puzzle: Puzzle = {
  date: '2026-12-06',
  grid: [
    [1, 2, 7],
    [2, 3, 7],
  ],
  start,
  summit,
  target: 6,
};

await test('daily puzzles are deterministic, vary by date, and have a solution', () => {
  const dates = ['2026-12-06', '2026-12-07', '2027-01-01', '2028-02-29'];
  const grids = new Set<string>();
  for (const date of dates) {
    const daily = generate(date);
    assert.deepEqual(daily, generate(date));
    assert.equal(daily.date, date);
    assert.equal(daily.grid.length, 5);
    for (const row of daily.grid) {
      assert.equal(row.length, 5);
      assert.ok(
        row.every(
          (value) => Number.isInteger(value) && value >= 1 && value <= 9
        )
      );
    }
    assert.ok(countPaths(daily) > 0, date);
    grids.add(JSON.stringify(daily.grid));
  }
  assert.equal(grids.size, dates.length);
});

await test('countPaths counts ordered trails and can return zero', () => {
  assert.equal(countPaths(puzzle), 2);
  assert.equal(countPaths({ ...puzzle, target: 20 }), 1);
  assert.equal(countPaths({ ...puzzle, target: 10 }), 0);
  const detour: Puzzle = {
    ...puzzle,
    grid: [
      [1, 1, 1],
      [1, 1, 1],
    ],
    start: right,
    target: 4,
  };
  assert.equal(countPaths(detour), 2);
  assert.equal(countPaths({ ...detour, target: 2 }), 1);
});

await test('pathKey preserves the full coordinate order', () => {
  assert.equal(pathKey([start, right, summit]), '0,0;0,1;1,1');
  assert.notEqual(
    pathKey([start, right, summit]),
    pathKey([summit, right, start])
  );
  assert.notEqual(
    pathKey([start, right, summit]),
    pathKey([start, down, summit])
  );
  assert.equal(pathKey([]), '');
});

await test('validatePath requires distinct, in-bounds, orthogonally adjacent cells, both endpoints, and the exact sum', () => {
  assert.equal(validatePath(puzzle, [start, right, summit]), true);
  assert.equal(validatePath(puzzle, [start, down, summit]), true);
  assert.equal(validatePath({ ...puzzle, target: 4 }, [start, summit]), false);
  assert.equal(
    validatePath({ ...puzzle, target: 9 }, [start, right, start, down, summit]),
    false
  );
  assert.equal(
    validatePath(puzzle, [start, { row: -1, col: 0 }, summit]),
    false
  );
  assert.equal(
    validatePath(puzzle, [start, { row: 0, col: 0.5 }, summit]),
    false
  );
  assert.equal(validatePath(puzzle, [right, summit]), false);
  assert.equal(validatePath(puzzle, [start, right]), false);
  assert.equal(
    validatePath({ ...puzzle, target: 5 }, [start, right, summit]),
    false
  );
  assert.equal(validatePath(puzzle, []), false);
});
