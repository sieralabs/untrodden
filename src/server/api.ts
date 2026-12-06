import { context, reddit, redis } from '@devvit/web/server';
import { Hono } from 'hono';
import { pathKey, validatePath } from '../shared/puzzle.ts';
import { dayMs } from '../shared/time.ts';
import type { Cell, LockResult } from '../shared/types.ts';
import { applyTrailFlair } from './flair.ts';
import { createGameStore, type Player } from './redis.ts';

export type ApiDependencies = {
  store: ReturnType<typeof createGameStore>;
  player: () => Promise<Player | undefined>;
  now: () => Date;
  postId?: () => string | undefined;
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
  postId: () => context.postId,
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
const dayChanged = { error: 'The daily puzzle has changed.' };
const postClosed = {
  error: 'This daily post is closed. Open the current daily post to play.',
};

function validDate(date: string) {
  if (!datePattern.test(date)) return false;
  const time = new Date(date);
  return (
    Number.isFinite(time.valueOf()) && time.toISOString().slice(0, 10) === date
  );
}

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

function parsePath(body: unknown): { date: string; path: Cell[] } | undefined {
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
  postId,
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

  api.get('/archive', (request) => {
    const latest = today();
    const before = request.req.query('before') ?? latest;
    if (!validDate(before) || before > latest)
      return request.json(
        { error: 'Send a current or past archive date.' },
        400
      );
    const dates = Array.from({ length: 7 }, (_, i) =>
      new Date(Date.parse(before) - (i + 1) * dayMs).toISOString().slice(0, 10)
    ).filter(validDate);
    return request.json(dates);
  });

  api.get('/archive/:date', async (request) => {
    const date = request.req.param('date');
    if (!validDate(date) || date >= today())
      return request.json(
        { error: 'Only past trails are available for practice.' },
        404
      );
    return request.json(await store.practice(date));
  });

  api.get('/run', async (request) => {
    const date = request.req.query('date');
    if (date !== today()) return request.json(dayChanged, 409);
    const actor = await player();
    return request.json(
      actor
        ? await store.run(date, actor.id, now().getTime())
        : { elapsedMs: null, hinted: false, result: null }
    );
  });

  api.post('/run', async (request) => {
    const date = request.req.query('date');
    const started = now();
    if (date !== started.toISOString().slice(0, 10))
      return request.json(dayChanged, 409);
    const actor = await player();
    if (!actor)
      return request.json({ error: 'Sign in to time your daily trail.' }, 401);
    const { status } = await store.updateRun(
      date,
      actor.id,
      started.getTime(),
      undefined,
      postId?.()
    );
    if (status === 'post_closed') return request.json(postClosed, 410);
    if (status === 'busy')
      return request.json(
        { error: 'Could not start the timer. Try again.' },
        503
      );
    return request.json(await store.run(date, actor.id, now().getTime()));
  });

  api.post('/hint', async (request) => {
    const date = today();
    const actor = await player();
    if (!actor) return request.json({ error: 'Sign in to use a hint.' }, 401);
    const submission = parsePath(
      await request.req.json<unknown>().catch(() => undefined)
    );
    if (!submission)
      return request.json(
        { error: 'Select Start before asking for a hint.' },
        400
      );
    if (submission.date !== date) return request.json(dayChanged, 409);
    const hint = await store.updateRun(
      date,
      actor.id,
      now().getTime(),
      { puzzle: await store.practice(date), path: submission.path },
      postId?.()
    );
    if (hint.status === 'post_closed') return request.json(postClosed, 410);
    if (hint.status === 'dead_end')
      return request.json(
        { error: 'No solution continues here. Try Undo and ask again.' },
        422
      );
    if (hint.status === 'busy')
      return request.json(
        { error: 'Could not check the hint. Try again.' },
        503
      );
    if (hint.status !== 'hint')
      return request.json(
        { error: 'A hint is no longer available for this trail.' },
        409
      );
    return request.json(hint.cell);
  });

  api.get('/leaderboard', async (request) => {
    const current = today();
    const date = request.req.query('date') ?? current;
    if (!validDate(date) || date > current)
      return request.json(
        { error: 'Send a current or past puzzle date.' },
        400
      );
    const actor = await player();
    return request.json(await store.leaderboard(date, actor?.id));
  });

  api.post('/lock', async (request) => {
    const received = now();
    const date = received.toISOString().slice(0, 10);
    const actor = await player();
    if (!actor) {
      return request.json({ error: 'Sign in to lock a trail.' }, 401);
    }

    const submission = parsePath(
      await request.req.json<unknown>().catch(() => undefined)
    );
    if (!submission) {
      return request.json(
        { error: 'Send a date and a path of cell coordinates.' },
        400
      );
    }
    if (submission.date !== date) {
      if (submission.date < date) {
        const receipt = await store.savedLock(submission.date, actor.id);
        if (receipt?.pathKey === pathKey(submission.path)) {
          return request.json(receipt);
        }
      }
      return request.json(dayChanged, 409);
    }

    const puzzle = await store.practice(date);
    if (!validatePath(puzzle, submission.path)) {
      return request.json(
        { error: 'The trail does not solve this puzzle.' },
        422
      );
    }
    const lock = await store.lock(
      puzzle,
      actor,
      submission.path,
      received.getTime(),
      postId?.()
    );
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
    if (lock.status === 'post_closed') return request.json(postClosed, 410);
    if (lock.status === 'timer_pending')
      return request.json(
        { error: 'Your timer is not ready. Please try again.' },
        425
      );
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
