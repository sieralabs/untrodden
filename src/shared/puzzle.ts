import type { Cell, Puzzle } from './types.ts';

export const samplePuzzle: Puzzle = {
  date: '2026-12-06',
  grid: [
    [1, 5, 9, 2, 6],
    [3, 4, 4, 9, 8],
    [2, 3, 7, 9, 3],
    [7, 7, 2, 2, 1],
    [5, 3, 9, 3, 8],
  ],
  start: { row: 0, col: 0 },
  summit: { row: 4, col: 4 },
  target: 29,
};

export function generate(_date: string): Puzzle {
  throw new Error('Puzzle generation not implemented');
}

export function countPaths(_puzzle: Puzzle): number {
  throw new Error('Path counting not implemented');
}

export function pathKey(path: readonly Cell[]): string {
  return path.map(({ row, col }) => `${row},${col}`).join(';');
}
