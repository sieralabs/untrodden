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
  elapsedMs?: number;
  hinted?: boolean;
  playerName?: string;
};

export type DailyRun = {
  elapsedMs: number | null;
  hinted: boolean;
  hintPath?: string;
  result: LockResult | null;
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  rarityScore: number;
  elapsedMs: number;
};

export type Leaderboard = {
  entries: LeaderboardEntry[];
  ownRank: number | null;
};

export type DayStats = {
  date: string;
  totalSolves: number;
  pathCounts: Record<string, number>;
  cellCounts: readonly (readonly number[])[];
};
