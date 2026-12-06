import { setTimeout as delay } from 'node:timers/promises';
import { generate, pathKey } from '../shared/puzzle.ts';
import type { Cell, DayStats, LockResult, Puzzle } from '../shared/types.ts';
import { nextStreak, rarityScore, type Streak } from './scoring.ts';

export const redisKeys = {
  puzzle: (date: string) => `day:${date}:puzzle`,
  paths: (date: string) => `day:${date}:paths`,
  first: (date: string) => `day:${date}:first`,
  user: (date: string, userId: string) => `day:${date}:user:${userId}`,
  streak: (userId: string) => `user:${userId}:streak`,
  cells: (date: string) => `day:${date}:cells`,
  participants: (date: string) => `day:${date}:participants`,
  post: (date: string) => `day:${date}:post`,
  postDate: (postId: string) => `post:${postId}:date`,
  postDeleted: (postId: string) => `post:${postId}:deleted`,
  commentDeleted: (commentId: string) => `comment:${commentId}:deleted`,
  postLease: (date: string) => `day:${date}:post-lease`,
  guide: (postId: string) => `post:${postId}:guide`,
  shares: (postId: string) => `post:${postId}:shares`,
};

type RedisTransaction = {
  multi(): Promise<void>;
  mSet(values: Record<string, string>): Promise<unknown>;
  hSet(key: string, fields: Record<string, string>): Promise<unknown>;
  exec(): Promise<unknown[] | null>;
  discard(): Promise<void>;
};

export type RedisStorage = {
  get(key: string): Promise<string | null | undefined>;
  set(key: string, value: string, options: { nx: true }): Promise<unknown>;
  mGet(keys: string[]): Promise<(string | null)[]>;
  watch(...keys: string[]): Promise<RedisTransaction>;
};

export type Player = { id: string; username: string };

type LockOutcome =
  | { status: 'locked'; result: LockResult; created: boolean }
  | { status: 'day_changed' | 'busy' };

function read<T>(value: string | null | undefined): T | undefined {
  return value == null ? undefined : (JSON.parse(value) as T);
}

function emptyCells(puzzle: Puzzle): number[][] {
  return puzzle.grid.map((row) => row.map(() => 0));
}

export function createGameStore(redis: RedisStorage) {
  async function savedLock(
    date: string,
    userId: string
  ): Promise<LockResult | undefined> {
    return read<LockResult>(await redis.get(redisKeys.user(date, userId)));
  }

  async function puzzle(date: string): Promise<Puzzle> {
    const key = redisKeys.puzzle(date);
    const saved = read<Puzzle>(await redis.get(key));
    if (saved) return saved;

    await redis.set(key, JSON.stringify(generate(date)), { nx: true });
    const canonical = read<Puzzle>(await redis.get(key));
    if (!canonical) throw new Error('Daily puzzle was not stored');
    return canonical;
  }

  async function stats(board: Puzzle): Promise<DayStats> {
    const { date } = board;
    const [paths, cells] = await redis.mGet([
      redisKeys.paths(date),
      redisKeys.cells(date),
    ]);
    const pathCounts = read<Record<string, number>>(paths) ?? {};
    return {
      date,
      totalSolves: Object.values(pathCounts).reduce(
        (sum, count) => sum + count,
        0
      ),
      pathCounts,
      cellCounts: read<number[][]>(cells) ?? emptyCells(board),
    };
  }

  async function lock(
    board: Puzzle,
    player: Player,
    path: readonly Cell[]
  ): Promise<LockOutcome> {
    const { date } = board;
    const user = redisKeys.user(date, player.id);
    const streak = redisKeys.streak(player.id);
    const paths = redisKeys.paths(date);
    const first = redisKeys.first(date);
    const cells = redisKeys.cells(date);
    const participants = redisKeys.participants(date);
    const keys = [user, streak, paths, first, cells];
    const key = pathKey(path);

    for (let attempt = 0; attempt < 8; attempt++) {
      const transaction = await redis.watch(...keys, participants);
      let executed = false;
      try {
        await transaction.multi();
        const [saved, previous, counts, firsts, visits] =
          await redis.mGet(keys);
        const existing = read<LockResult>(saved);
        if (existing) {
          return { status: 'locked', result: existing, created: false };
        }

        const previousStreak = read<Streak>(previous);
        if (previousStreak && previousStreak.date > date) {
          return { status: 'day_changed' };
        }

        const currentStreak = nextStreak(date, previousStreak);
        const pathCounts = read<Record<string, number>>(counts) ?? {};
        const discoverers = read<Record<string, string>>(firsts) ?? {};
        const cellCounts = read<number[][]>(visits) ?? emptyCells(board);
        const pathCount = (pathCounts[key] ?? 0) + 1;
        pathCounts[key] = pathCount;
        const discoverer = (discoverers[key] ??= player.username);
        const totalSolves = Object.values(pathCounts).reduce(
          (sum, count) => sum + count,
          0
        );
        for (const { row, col } of path) {
          const rowCounts = cellCounts[row]!;
          rowCounts[col] = rowCounts[col]! + 1;
        }

        const result: LockResult = {
          date,
          pathKey: key,
          rarityScore: rarityScore(pathCount, totalSolves),
          discoverer,
          streak: currentStreak.count,
          pathCount,
          totalSolves,
        };

        await transaction.mSet({
          [user]: JSON.stringify(result),
          [streak]: JSON.stringify(currentStreak),
          [paths]: JSON.stringify(pathCounts),
          [first]: JSON.stringify(discoverers),
          [cells]: JSON.stringify(cellCounts),
        });
        await transaction.hSet(participants, { [player.id]: '1' });
        const replies = await transaction.exec();
        executed = true;
        if (replies?.[0] === 'OK' && typeof replies[1] === 'number') {
          return { status: 'locked', result, created: true };
        }
        const receipt = await savedLock(date, player.id);
        if (receipt)
          return { status: 'locked', result: receipt, created: false };
        if (replies?.length) throw new Error('Unable to commit trail');
      } finally {
        if (!executed) await transaction.discard();
      }
      if (attempt < 7) await delay(Math.random() * 5 * (attempt + 1));
    }

    return { status: 'busy' };
  }

  return { puzzle, stats, lock, savedLock };
}
