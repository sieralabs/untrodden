import { context, reddit, redis } from '@devvit/web/server';
import { Hono } from 'hono';
import { pathKey, validatePath } from '../shared/puzzle.ts';
import type { Cell, LockResult } from '../shared/types.ts';
import { applyTrailFlair } from './flair.ts';
import { createGameStore, type Player } from './redis.ts';

export type ApiDependencies = {
  store: ReturnType<typeof createGameStore>;
  player: () => Promise<Player | undefined>;
  now: () => Date;
  updateFlair?: (username: string, result: LockResult) => Promise<void>;
};

const production: ApiDependencies = {
  store: createGameStore(redis),
  async player() {
    if (!context.userId) return undefined;
    const username = context.username || (await reddit.getCurrentUsername());
    return username ? { id: context.userId, username } : undefined;
  },
  now: () => new Date(),
  async updateFlair(username, result) {
    const { subredditName } = context;
    if (!subredditName) return;
    await applyTrailFlair({
      subredditName,
      username,
      streak: result.streak,
      isDiscoverer: result.discoverer === username,
    });
  },
};

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

function isCell(value: unknown): value is Cell {
  return (
    typeof value === 'object' &&
    value !== null &&
    'row' in value &&
    'col' in value &&
    Number.isInteger(value.row) &&
    Number.isInteger(value.col)
  );
}

function parseLock(body: unknown): { date: string; path: Cell[] } | undefined {
  if (
    typeof body !== 'object' ||
    body === null ||
    !('date' in body) ||
    typeof body.date !== 'string' ||
    !datePattern.test(body.date) ||
    !('path' in body) ||
    !Array.isArray(body.path) ||
    body.path.length === 0 ||
    body.path.length > 25 ||
    !body.path.every(isCell)
  ) {
    return undefined;
  }
  return { date: body.date, path: body.path };
}

export function createApi({
  store,
  player,
  now,
  updateFlair,
}: ApiDependencies = production) {
  const api = new Hono();
  const today = () => now().toISOString().slice(0, 10);

  api.use('*', async (request, next) => {
    request.header('Cache-Control', 'no-store');
    await next();
  });

  api.get('/today', async (request) =>
    request.json(await store.puzzle(today()))
  );

  api.post('/lock', async (request) => {
    const date = today();
    const actor = await player();
    if (!actor) {
      return request.json({ error: 'Sign in to lock a trail.' }, 401);
    }

    const submission = parseLock(
      await request.req.json<unknown>().catch(() => undefined)
    );
    if (!submission) {
      return request.json(
        { error: 'Send a date and a path of cell coordinates.' },
        400
      );
    }
    const dayChanged = { error: 'The daily puzzle has changed.' };
    if (submission.date !== date) {
      if (submission.date < date) {
        const receipt = await store.savedLock(submission.date, actor.id);
        if (receipt?.pathKey === pathKey(submission.path)) {
          return request.json(receipt);
        }
      }
      return request.json(dayChanged, 409);
    }

    const puzzle = await store.puzzle(date);
    if (!validatePath(puzzle, submission.path)) {
      return request.json(
        { error: 'The trail does not solve this puzzle.' },
        422
      );
    }
    const lock = await store.lock(puzzle, actor, submission.path);
    if (lock.status === 'locked') {
      if (lock.created && updateFlair) {
        try {
          await updateFlair(actor.username, lock.result);
        } catch {
          console.warn('Could not update trail flair.');
        }
      }
      return request.json(lock.result);
    }
    if (lock.status === 'day_changed') return request.json(dayChanged, 409);
    return request.json(
      { error: 'Trail locking is busy. Please retry.' },
      503,
      {
        'Retry-After': '1',
      }
    );
  });

  api.get('/stats', async (request) => {
    const current = today();
    const date = request.req.query('date') ?? current;
    if (!datePattern.test(date) || date > current) {
      return request.json(
        { error: 'Send a current or past puzzle date.' },
        400
      );
    }
    const actor = await player();
    if (!actor)
      return request.json({ error: 'Sign in to view trail stats.' }, 401);
    if (!(await store.savedLock(date, actor.id))) {
      return request.json(
        { error: 'Lock a trail before viewing its stats.' },
        403
      );
    }
    return request.json(await store.stats(await store.puzzle(date)));
  });

  return api;
}
