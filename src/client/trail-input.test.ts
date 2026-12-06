/// <reference types="node" />

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { samplePuzzle } from '../shared/puzzle.ts';
import { meterMessage, visitCell } from './trail-input.ts';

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
