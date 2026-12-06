import type { Cell, Puzzle } from '../shared/types.ts';

export type Point = { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };
export type CellHit = { key: string; rect: Bounds };

function contains(rect: Bounds, { x, y }: Point) {
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

function entryTime(from: Point, to: Point, rect: Bounds) {
  let entry = 0;
  let exit = 1;
  for (const [start, end, min, max] of [
    [from.x, to.x, rect.left, rect.right],
    [from.y, to.y, rect.top, rect.bottom],
  ] as const) {
    if (min >= max) return Infinity;
    const distance = end - start;
    if (distance === 0) {
      if (start < min || start >= max) return Infinity;
    } else {
      const a = (min - start) / distance;
      const b = (max - start) / distance;
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
  }
  return entry < exit ? entry : contains(rect, to) ? 1 : Infinity;
}

export function traceCells(from: Point, to: Point, cells: readonly CellHit[]) {
  return {
    keys: cells
      .map(({ key, rect }) => ({ key, entry: entryTime(from, to, rect) }))
      .filter(({ entry }) => Number.isFinite(entry))
      .sort((a, b) => a.entry - b.entry)
      .map(({ key }) => key),
    end: cells.find(({ rect }) => contains(rect, to))?.key,
  };
}

function same(a: Cell, b: Cell) {
  return a.row === b.row && a.col === b.col;
}

export function visitCell(
  puzzle: Puzzle,
  path: readonly Cell[],
  cell: Cell,
  dragging = false
) {
  const previous = path.findIndex((visited) => same(visited, cell));
  if (previous >= 0) {
    if (dragging && previous < path.length - 2)
      return { message: 'Retrace your trail one cell at a time.' };
    return {
      path: previous === path.length - 1 ? path : path.slice(0, previous + 1),
    };
  }
  const last = path.at(-1);
  if (!last) {
    return same(puzzle.start, cell)
      ? { path: [cell] }
      : { message: 'Begin on Start.' };
  }
  if (same(last, puzzle.summit))
    return { message: 'You reached Summit. Retrace to change your route.' };
  if (Math.abs(last.row - cell.row) + Math.abs(last.col - cell.col) !== 1)
    return { message: 'Choose a cell next to the end of your trail.' };
  return { path: [...path, cell] };
}

export function meterMessage(
  puzzle: Puzzle,
  path: readonly Cell[],
  sum: number
) {
  const last = path.at(-1);
  if (last && same(last, puzzle.summit)) {
    return sum === puzzle.target
      ? 'Summit reached. Ready to lock!'
      : 'At Summit, but off target. Retrace to adjust.';
  }
  if (sum === puzzle.target)
    return 'Target met, but not at Summit. Try another route.';
  if (sum > puzzle.target) return 'Over target. Retrace a step.';
  return `${puzzle.target - sum} to the target`;
}
