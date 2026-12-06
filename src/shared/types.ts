export type Cell = {
  row: number;
  col: number;
};

export type Puzzle = {
  date: string;
  grid: readonly (readonly number[])[];
  start: Cell;
  summit: Cell;
  target: number;
};

export type LockResult = {
  date: string;
  pathKey: string;
  rarityScore: number;
  discoverer: string;
  streak: number;
  pathCount: number;
  totalSolves: number;
};

export type DayStats = {
  date: string;
  totalSolves: number;
  pathCounts: Record<string, number>;
  cellCounts: readonly (readonly number[])[];
};
