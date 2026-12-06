export type Streak = { date: string; count: number };

export function rarityScore(pathCount: number, totalSolves: number): number {
  if (totalSolves === 1) return 100;
  return Math.round((100 * (totalSolves - pathCount)) / (totalSolves - 1));
}

export function nextStreak(date: string, previous?: Streak): Streak {
  if (previous?.date === date) return previous;
  const yesterday = new Date(date);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  return {
    date,
    count:
      previous?.date === yesterday.toISOString().slice(0, 10)
        ? previous.count + 1
        : 1,
  };
}
