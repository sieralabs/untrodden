/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samplePuzzle } from '../shared/puzzle.ts';
import { meterMessage, traceCells, visitCell } from './trail-input.ts';

const { start, summit, target } = samplePuzzle;
const adjacent = { row: start.row, col: start.col + 1 };
const diagonal = { row: start.row + 1, col: start.col + 1 };

await test('invalid moves explain why without changing the trail', () => {
  assert.deepEqual(visitCell(samplePuzzle, [], adjacent), {
    message: 'Begin on Start.',
  });
  assert.deepEqual(visitCell(samplePuzzle, [start], diagonal), {
    message: 'Choose a cell next to the end of your trail.',
  });
  assert.deepEqual(visitCell(samplePuzzle, [start, summit], adjacent), {
    message: 'You reached Summit. Retrace to change your route.',
  });
});

await test('selecting adjacent cells and retracing still work', () => {
  assert.deepEqual(visitCell(samplePuzzle, [], start), { path: [start] });
  assert.deepEqual(visitCell(samplePuzzle, [start], adjacent), {
    path: [start, adjacent],
  });
  assert.deepEqual(visitCell(samplePuzzle, [start, adjacent], start), {
    path: [start],
  });
});

await test('drag retraces one cell at a time without changing tap shortcuts', () => {
  const path = [start, adjacent, diagonal];
  assert.deepEqual(visitCell(samplePuzzle, path, start, true), {
    message: 'Retrace your trail one cell at a time.',
  });
  assert.deepEqual(visitCell(samplePuzzle, path, adjacent, true), {
    path: [start, adjacent],
  });
  assert.deepEqual(visitCell(samplePuzzle, path, start), { path: [start] });
});

await test('fast swipes cross gaps in order and ignore corner-only hits', () => {
  const at = (x: number, y: number) => ({ x, y });
  const hit = (col: number, row: number) => ({
    key: `${row},${col}`,
    rect: {
      left: col * 44,
      right: col * 44 + 40,
      top: row * 44,
      bottom: row * 44 + 40,
    },
  });
  const cells = [hit(2, 0), hit(0, 1), hit(1, 1), hit(1, 0), hit(0, 0)];
  assert.deepEqual(traceCells(at(20, 20), at(88, 20), cells), {
    keys: ['0,0', '0,1', '0,2'],
    end: '0,2',
  });
  assert.deepEqual(traceCells(at(108, 20), at(20, 20), cells), {
    keys: ['0,2', '0,1', '0,0'],
    end: '0,0',
  });
  assert.deepEqual(traceCells(at(20, 20), at(64, 64), cells), {
    keys: ['0,0', '1,1'],
    end: '1,1',
  });
});

await test('the meter distinguishes target and summit states', () => {
  assert.equal(
    meterMessage(samplePuzzle, [start, summit], target),
    'Summit reached. Ready to lock!'
  );
  assert.equal(
    meterMessage(samplePuzzle, [start], target),
    'Target met, but not at Summit. Try another route.'
  );
  for (const sum of [target - 1, target + 1]) {
    assert.equal(
      meterMessage(samplePuzzle, [start, summit], sum),
      'At Summit, but off target. Retrace to adjust.'
    );
  }
});
