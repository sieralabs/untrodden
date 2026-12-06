import { seededRandom } from './rng.ts';
import type { Cell, Puzzle } from './types.ts';

const size = 5;
const directions = [
  { row: -1, col: 0 },
  { row: 1, col: 0 },
  { row: 0, col: -1 },
  { row: 0, col: 1 },
] as const;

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

export function generate(date: string): Puzzle {
  const random = seededRandom(date);
  const grid = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => 1 + Math.floor(random() * 9))
  );
  const start = { row: 0, col: 0 };
  const summit = { row: size - 1, col: size - 1 };
  let { row, col } = start;
  let target = grid[row]![col]!;
  while (row !== summit.row || col !== summit.col) {
    if (col === summit.col || (row < summit.row && random() < 0.5)) {
      row++;
    } else {
      col++;
    }
    target += grid[row]![col]!;
  }

  return { date, grid, start, summit, target };
}

function sameCell(a: Cell, b: Cell): boolean {
  return a.row === b.row && a.col === b.col;
}

function cellValue(puzzle: Puzzle, { row, col }: Cell): number | undefined {
  return puzzle.grid[row]?.[col];
}

export function countPaths(puzzle: Puzzle): number {
  const visited = new Set<string>();

  function visit(cell: Cell, sum: number): number {
    const value = cellValue(puzzle, cell);
    if (value === undefined) return 0;
    const key = pathKey([cell]);
    if (visited.has(key)) return 0;

    const nextSum = sum + value;
    if (sameCell(cell, puzzle.summit)) {
      return Number(nextSum === puzzle.target);
    }

    visited.add(key);
    let count = 0;
    for (const { row, col } of directions) {
      count += visit({ row: cell.row + row, col: cell.col + col }, nextSum);
    }
    visited.delete(key);
    return count;
  }

  return visit(puzzle.start, 0);
}

export function validatePath(puzzle: Puzzle, path: readonly Cell[]): boolean {
  const first = path[0];
  const last = path.at(-1);
  if (
    !first ||
    !last ||
    !sameCell(first, puzzle.start) ||
    !sameCell(last, puzzle.summit)
  ) {
    return false;
  }

  const visited = new Set<string>();
  let sum = 0;
  let previous: Cell | undefined;
  for (const cell of path) {
    const { row, col } = cell;
    if (!Number.isInteger(row) || !Number.isInteger(col)) return false;
    const value = cellValue(puzzle, cell);
    const key = pathKey([cell]);
    if (value === undefined || visited.has(key)) return false;
    if (
      previous &&
      Math.abs(row - previous.row) + Math.abs(col - previous.col) !== 1
    ) {
      return false;
    }
    visited.add(key);
    sum += value;
    previous = cell;
  }
  return sum === puzzle.target;
}

export function pathKey(path: readonly Cell[]): string {
  return path.map(({ row, col }) => `${row},${col}`).join(';');
}

export function nextHint(
  puzzle: Puzzle,
  path: readonly Cell[]
): Cell | undefined {
  if (path.length === 0) return puzzle.start;
  if (!sameCell(path[0]!, puzzle.start)) return undefined;
  const visited = new Set<string>();
  let sum = 0;
  let previous: Cell | undefined;
  for (const cell of path) {
    const value = cellValue(puzzle, cell);
    const key = pathKey([cell]);
    if (
      value === undefined ||
      visited.has(key) ||
      (previous &&
        (sameCell(previous, puzzle.summit) ||
          Math.abs(previous.row - cell.row) +
            Math.abs(previous.col - cell.col) !==
            1))
    )
      return undefined;
    sum += value;
    visited.add(key);
    previous = cell;
  }
  if (sameCell(previous!, puzzle.summit)) return undefined;

  function canFinish(cell: Cell, total: number): boolean {
    const value = cellValue(puzzle, cell);
    const key = pathKey([cell]);
    if (
      value === undefined ||
      visited.has(key) ||
      total + value > puzzle.target
    )
      return false;
    const next = total + value;
    if (sameCell(cell, puzzle.summit)) return next === puzzle.target;
    visited.add(key);
    const found = directions.some(({ row, col }) =>
      canFinish({ row: cell.row + row, col: cell.col + col }, next)
    );
    visited.delete(key);
    return found;
  }

  return directions
    .map(({ row, col }) => ({
      row: previous!.row + row,
      col: previous!.col + col,
    }))
    .find((cell) => canFinish(cell, sum));
}
