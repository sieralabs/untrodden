import type { Cell, Puzzle } from '../shared/types.ts';

function same(a: Cell, b: Cell) {
  return a.row === b.row && a.col === b.col;
}

export function visitCell(puzzle: Puzzle, path: readonly Cell[], cell: Cell) {
  const previous = path.findIndex((visited) => same(visited, cell));
  if (previous >= 0)
    return {
      path: previous === path.length - 1 ? path : path.slice(0, previous + 1),
    };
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
