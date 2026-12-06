import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { generate, nextHint, pathKey } from '../shared/puzzle.ts';
import { dayMs } from '../shared/time.ts';
import type {
  Cell,
  DailyRun,
  DayStats,
  Leaderboard,
  LockResult,
  Puzzle,
} from '../shared/types.ts';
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
  run: (date: string, userId: string) => `day:${date}:run:${userId}`,
  hint: (date: string, userId: string) => `day:${date}:hint:${userId}`,
  leaderboard: (date: string) => `day:${date}:leaderboard`,
};

type RedisTransaction = {
  multi(): Promise<void>;
  mSet(values: Record<string, string>): Promise<unknown>;
  hSet(key: string, fields: Record<string, string>): Promise<unknown>;
  zAdd(
    key: string,
    member: { score: number; member: string }
  ): Promise<unknown>;
  expire(key: string, seconds: number): Promise<unknown>;
  exec(): Promise<unknown[] | null>;
  discard(): Promise<void>;
};

export type RedisStorage = {
  get(key: string): Promise<string | null | undefined>;
  set(key: string, value: string, options: { nx: true }): Promise<unknown>;
  mGet(keys: string[]): Promise<(string | null)[]>;
  watch(...keys: string[]): Promise<RedisTransaction>;
  zRange(
    key: string,
    start: number,
    stop: number
  ): Promise<{ member: string; score: number }[]>;
  zRank(key: string, member: string): Promise<number | undefined>;
};

export type Player = { id: string; username: string };
type HintClaim = { claim: string; path: string; cell: Cell };
type RunState = {
  started: number | null;
  hinted?: boolean;
  hint?: HintClaim;
};
type RunChange =
  | { status: 'started' }
  | { status: 'hint'; cell: Cell }
  | { status: 'locked' | 'used' | 'busy' | 'dead_end' | 'post_closed' };

type LockOutcome =
  | { status: 'locked'; result: LockResult; created: boolean }
  | { status: 'day_changed' | 'timer_pending' | 'busy' | 'post_closed' };

function read<T>(value: string | null | undefined): T | undefined {
  return value == null ? undefined : (JSON.parse(value) as T);
}

function emptyCells(puzzle: Puzzle): number[][] {
  return puzzle.grid.map((row) => row.map(() => 0));
}

export function createGameStore(redis: RedisStorage) {
  async function postGeneration(date: string, requestPost?: string) {
    const mapping = redisKeys.post(date);
    let post = (await redis.get(mapping)) ?? null;
    return {
      get keys() {
        const posts = new Set([post, requestPost]);
        return [
          mapping,
          ...[...posts].flatMap((id) => (id ? [redisKeys.postDeleted(id)] : [])),
        ];
      },
      async status(keys: string[]) {
        const [registered, ...deleted] = await redis.mGet(keys);
        if (deleted.some(Boolean)) return 'closed';
        if ((registered ?? null) === post) return 'open';
        if (post === null && registered) {
          post = registered;
          return 'registered';
        }
        return 'closed';
      },
    };
  }

  const elapsed = (run: RunState, now: number) =>
    run.started === null
      ? null
      : Math.max(0, Math.min(dayMs, now - run.started));

  async function run(
    date: string,
    userId: string,
    now: number
  ): Promise<DailyRun> {
    const [saved, attempt, hint] = await redis.mGet([
      redisKeys.user(date, userId),
      redisKeys.run(date, userId),
      redisKeys.hint(date, userId),
    ]);
    const state = read<RunState>(attempt);
    const result = read<LockResult>(saved) ?? null;
    const hintPath = (read<HintClaim>(hint) ?? state?.hint)?.path;
    return {
      elapsedMs: result
        ? (result.elapsedMs ?? null)
        : state
          ? elapsed(state, now)
          : null,
      hinted: Boolean(result?.hinted || state?.hinted || hint),
      ...(!result && hintPath !== undefined ? { hintPath } : {}),
      result,
    };
  }

  async function updateRun(
    date: string,
    userId: string,
    now: number,
    hint?: { puzzle: Puzzle; path: readonly Cell[] },
    postId?: string
  ): Promise<RunChange> {
    const user = redisKeys.user(date, userId);
    const key = redisKeys.run(date, userId);
    const hintKey = redisKeys.hint(date, userId);
    const prefix = hint && pathKey(hint.path);
    const generation = await postGeneration(date, postId);
    for (let attempt = 0; attempt < 8; attempt++) {
      const generationKeys = generation.keys;
      const transaction = await redis.watch(
        user, key, hintKey, ...generationKeys
      );
      let executed = false;
      try {
        await transaction.multi();
        const status = await generation.status(generationKeys);
        if (status === 'registered') continue;
        if (status === 'closed') return { status: 'post_closed' };
        const [saved, raw, savedHint] = await redis.mGet([user, key, hintKey]);
        if (saved) return { status: 'locked' };
        const state = read<RunState>(raw) ?? { started: null };
        let claim: HintClaim | undefined;
        let result: RunChange;
        if (hint && prefix !== undefined) {
          if (savedHint || state.hinted) {
            const existing = read<HintClaim>(savedHint) ?? state.hint;
            return existing?.path === prefix
              ? { status: 'hint', cell: existing.cell }
              : { status: 'used' };
          }
          const cell = nextHint(hint.puzzle, hint.path);
          if (!cell) return { status: 'dead_end' };
          claim = { claim: randomUUID(), path: prefix, cell };
          result = { status: 'hint', cell };
        } else {
          if (state.started !== null) return { status: 'started' };
          result = { status: 'started' };
        }
        if (claim) {
          await transaction.mSet({ [hintKey]: JSON.stringify(claim) });
          await transaction.expire(hintKey, (2 * dayMs) / 1000);
        } else {
          await transaction.mSet({
            [key]: JSON.stringify({ ...state, started: now }),
          });
          await transaction.expire(key, (2 * dayMs) / 1000);
        }
        const replies = await transaction.exec();
        executed = true;
        if (replies?.[0] === 'OK') return result;
        if (claim) {
          if (read<HintClaim>(await redis.get(hintKey))?.claim === claim.claim)
            return result;
        } else if (read<RunState>(await redis.get(key))?.started != null) {
          return result;
        }
      } finally {
        if (!executed) await transaction.discard();
      }
      if (attempt < 7) await delay(Math.random() * 5 * (attempt + 1));
    }
    return { status: 'busy' };
  }

  async function leaderboard(
    date: string,
    userId?: string
  ): Promise<Leaderboard> {
    const key = redisKeys.leaderboard(date);
    const [top, own] = await Promise.all([
      redis.zRange(key, 0, 9),
      userId ? redis.zRank(key, userId) : undefined,
    ]);
    const receipts = top.length
      ? await redis.mGet(top.map(({ member }) => redisKeys.user(date, member)))
      : [];
    return {
      entries: receipts.flatMap((receipt, index) => {
        const result = read<LockResult>(receipt);
        return result?.playerName && result.elapsedMs !== undefined
          ? [
              {
                rank: index + 1,
                username: result.playerName,
                rarityScore: result.rarityScore,
                elapsedMs: result.elapsedMs,
              },
            ]
          : [];
      }),
      ownRank: own == null ? null : own + 1,
    };
  }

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

  async function practice(date: string): Promise<Puzzle> {
    return (
      read<Puzzle>(await redis.get(redisKeys.puzzle(date))) ?? generate(date)
    );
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
    path: readonly Cell[],
    now = Date.now(),
    postId?: string
  ): Promise<LockOutcome> {
    const { date } = board;
    const user = redisKeys.user(date, player.id);
    const streak = redisKeys.streak(player.id);
    const paths = redisKeys.paths(date);
    const first = redisKeys.first(date);
    const cells = redisKeys.cells(date);
    const participants = redisKeys.participants(date);
    const keys = [
      user,
      streak,
      paths,
      first,
      cells,
      redisKeys.run(date, player.id),
      redisKeys.hint(date, player.id),
    ];
    const ranking = redisKeys.leaderboard(date);
    const key = pathKey(path);
    const generation = await postGeneration(date, postId);

    for (let attempt = 0; attempt < 8; attempt++) {
      const generationKeys = generation.keys;
      const transaction = await redis.watch(
        ...keys,
        participants,
        ranking,
        ...generationKeys
      );
      let executed = false;
      try {
        await transaction.multi();
        const [saved, previous, counts, firsts, visits, attemptState, hint] =
          await redis.mGet(keys);
        const existing = read<LockResult>(saved);
        if (existing) {
          return { status: 'locked', result: existing, created: false };
        }
        const status = await generation.status(generationKeys);
        if (status === 'registered') continue;
        if (status === 'closed') return { status: 'post_closed' };

        const previousStreak = read<Streak>(previous);
        if (previousStreak && previousStreak.date > date) {
          return { status: 'day_changed' };
        }

        const state = read<RunState>(attemptState);
        if (!state || state.started === null || state.started > now)
          return { status: 'timer_pending' };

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
          elapsedMs: Math.min(dayMs, now - state.started),
          playerName: player.username,
        };
        if (state.hinted || hint) result.hinted = true;

        await transaction.mSet({
          [user]: JSON.stringify(result),
          [streak]: JSON.stringify(currentStreak),
          [paths]: JSON.stringify(pathCounts),
          [first]: JSON.stringify(discoverers),
          [cells]: JSON.stringify(cellCounts),
        });
        await transaction.hSet(participants, { [player.id]: '1' });
        if (result.elapsedMs !== undefined && !result.hinted) {
          await transaction.zAdd(ranking, {
            member: player.id,
            score: (100 - result.rarityScore) * (dayMs + 1) + result.elapsedMs,
          });
        }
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

  return {
    puzzle,
    practice,
    stats,
    lock,
    savedLock,
    run,
    updateRun,
    leaderboard,
  };
}
