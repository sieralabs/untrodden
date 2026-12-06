import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { generate, pathKey } from '../shared/puzzle.ts';
import type { Cell, DayStats, LockResult } from '../shared/types.ts';
import type { ApiDependencies } from './api.ts';
import { createApp } from './app.ts';
import { createGameStore, redisKeys } from './redis.ts';
import { MemoryRedis } from './test-redis.ts';
import { createTriggers } from './triggers.ts';

const date = '2026-12-06';
const alice = { id: 't2_alice', username: 'alice' };
const bob = { id: 't2_bob', username: 'bob' };
const carol = { id: 't2_carol', username: 'carol' };
const cells = (pairs: readonly [number, number][]) =>
  pairs.map(([row, col]) => ({ row, col }));
const trail = cells([
  [0, 0],
  [0, 1],
  [0, 2],
  [0, 3],
  [0, 4],
  [1, 4],
  [2, 4],
  [3, 4],
  [4, 4],
]);
const alternate = trail.map(({ row, col }) => ({ row: col, col: row }));
const grid = Array.from({ length: 5 }, () => Array<number>(5).fill(1));

async function fixture(updateFlair?: ApiDependencies['updateFlair']) {
  const redis = new MemoryRedis();
  const store = createGameStore(redis);
  let now = new Date(`${date}T12:00:00Z`);
  async function useDay(day: string) {
    now = new Date(`${day}T12:00:00Z`);
    const board = { ...generate(day), grid, target: 9 };
    await redis.set(redisKeys.puzzle(day), JSON.stringify(board), { nx: true });
    return board;
  }
  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };
  const board = await useDay(date);
  const app = (player?: typeof alice, postId?: string) =>
    createApp({
      store,
      now: () => now,
      player: async () => player,
      updateFlair,
      postId: () => postId,
    });
  const submit = (
    player: typeof alice | undefined,
    path: readonly Cell[] = trail,
    day = now.toISOString().slice(0, 10)
  ) =>
    app(player).request('/api/lock', {
      method: 'POST',
      body: JSON.stringify({
        date: day,
        path,
        username: 'untrusted',
        userId: 'untrusted',
      }),
    });
  async function result(
    response: Response | Promise<Response>
  ): Promise<LockResult> {
    const res = await response;
    assert.equal(res.status, 200);
    return res.json() as Promise<LockResult>;
  }
  async function start(player: typeof alice) {
    const day = now.toISOString().slice(0, 10);
    const response = await app(player).request(`/api/run?date=${day}`, {
      method: 'POST',
    });
    assert.equal(response.status, 200);
  }
  async function stats(day?: string): Promise<DayStats> {
    const query = day === undefined ? '' : `?date=${day}`;
    const response = await app(alice).request(`/api/stats${query}`);
    assert.equal(response.status, 200);
    return response.json() as Promise<DayStats>;
  }
  return { app, board, redis, result, stats, store, submit, useDay, advance, start };
}

await test('timed ranks use server time and break rarity ties by elapsed time', async () => {
  const { app, advance, submit, result } = await fixture();
  const run = `/api/run?date=${date}`;
  const start = (player: typeof alice) =>
    app(player).request(run, { method: 'POST' });
  assert.equal((await app().request(run, { method: 'POST' })).status, 401);
  assert.equal((await start(alice)).status, 200);
  advance(6000);
  assert.equal((await (await start(alice)).json()).elapsedMs, 6000);
  assert.equal((await result(submit(alice))).elapsedMs, 6000);
  assert.equal((await start(bob)).status, 200);
  advance(2000);
  assert.equal((await result(submit(bob, alternate))).elapsedMs, 2000);
  advance(1000);
  assert.equal((await result(submit(bob, alternate))).elapsedMs, 2000);
  assert.deepEqual(
    await (await app(alice).request('/api/leaderboard')).json(),
    {
      entries: [
        { rank: 1, username: 'bob', rarityScore: 100, elapsedMs: 2000 },
        { rank: 2, username: 'alice', rarityScore: 100, elapsedMs: 6000 },
      ],
      ownRank: 2,
    }
  );
});

await test('hints continue the trail, cannot be spent twice, and exclude the daily receipt from ranking', async () => {
  const { app, submit, advance, result } = await fixture();
  const hint = (path: readonly Cell[]) =>
    app(alice).request('/api/hint', {
      method: 'POST',
      body: JSON.stringify({ date, path }),
    });
  const run = `/api/run?date=${date}`;
  assert.equal((await app(alice).request(run, { method: 'POST' })).status, 200);
  assert.equal((await hint([])).status, 400);
  assert.equal((await hint([trail[0]!, trail[2]!])).status, 422);
  const responses = await Promise.all([
    hint(trail.slice(0, 8)),
    hint(trail.slice(0, 7)),
  ]);
  assert.deepEqual(
    responses.map((response) => response.status).sort(),
    [200, 409]
  );
  assert.deepEqual(
    await responses.find(({ status }) => status === 200)!.json(),
    responses[0].status === 200 ? trail.at(-1) : trail.at(-2)
  );
  const prefix = trail.slice(0, responses[0].status === 200 ? 8 : 7);
  const retry = await hint(prefix);
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), trail[prefix.length]);
  assert.equal((await hint([trail[0]!, trail[2]!])).status, 409);
  advance(3000);
  const receipt = await result(submit(alice));
  assert.equal(receipt.elapsedMs, 3000);
  assert.equal(receipt.hinted, true);
  assert.equal((await hint(prefix)).status, 409);
  assert.equal((await hint([trail[0]!, trail[2]!])).status, 409);
  assert.deepEqual(await (await app(alice).request(run)).json(), {
    elapsedMs: 3000,
    hinted: true,
    result: receipt,
  });
  assert.deepEqual(
    await (await app(alice).request('/api/leaderboard')).json(),
    {
      entries: [],
      ownRank: null,
    }
  );
});

await test('hint readback survives a timer write after a missing acknowledgement', async (context) => {
  const { app, redis } = await fixture();
  redis.omitMSetReply = true;
  const get = redis.get.bind(redis);
  const watch = context.mock.method(redis, 'watch');
  const key = redisKeys.hint(date, alice.id);
  let wroteStart = false;
  context.mock.method(redis, 'get', async (name: string) => {
    if (name === key && !wroteStart) {
      wroteStart = true;
      const start = await app(alice).request(`/api/run?date=${date}`, {
        method: 'POST',
      });
      assert.equal(start.status, 200);
    }
    return get(name);
  });
  const response = await app(alice).request('/api/hint', {
    method: 'POST',
    body: JSON.stringify({ date, path: trail.slice(0, 8) }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), trail.at(-1));
  assert.equal(wroteStart, true);
  assert.equal(watch.mock.callCount(), 2);
  assert.notEqual(await get(redisKeys.run(date, alice.id)), undefined);
});

await test('a lock received before its timer started does not save a zero-time rank', async () => {
  const { store, board, redis } = await fixture();
  const now = new Date(`${date}T12:00:00Z`).getTime();
  assert.equal((await store.updateRun(date, alice.id, now)).status, 'started');
  assert.deepEqual(await store.lock(board, alice, trail, now - 1), {
    status: 'timer_pending',
  });
  assert.equal(await store.savedLock(date, alice.id), undefined);
  assert.equal(await redis.zRank(redisKeys.leaderboard(date), alice.id), undefined);
  const retry = await store.lock(board, alice, trail, now + 1000);
  assert.equal(retry.status === 'locked' && retry.result.elapsedMs, 1000);
});

await test('lock requires a timer even if a hint has already been used', async () => {
  const { app, board, redis, result, start, store, submit } = await fixture();
  assert.equal((await submit(alice)).status, 425);
  const hint = await app(alice).request('/api/hint', {
    method: 'POST',
    body: JSON.stringify({ date, path: trail.slice(0, 1) }),
  });
  assert.equal(hint.status, 200);
  assert.equal((await submit(alice)).status, 425);
  assert.equal(await redis.get(redisKeys.user(date, alice.id)), undefined);
  assert.equal((await store.stats(board)).totalSolves, 0);
  await start(alice);
  const receipt = await result(submit(alice));
  assert.equal(receipt.elapsedMs, 0);
  assert.equal(receipt.hinted, true);
});

await test('deleting and replacing a post preserves the daily hint claim and rank exclusion', async () => {
  const { app, redis, result, start, submit, useDay } = await fixture();
  const post = 't3_original';
  await redis.set(redisKeys.post(date), post);
  await redis.set(redisKeys.postDate(post), date);
  const hint = (length: number) =>
    app(alice).request('/api/hint', {
      method: 'POST',
      body: JSON.stringify({ date, path: trail.slice(0, length) }),
    });
  await start(alice);
  const timer = await redis.get(redisKeys.run(date, alice.id));
  const firstHint = await hint(8);
  assert.equal(firstHint.status, 200);
  const cell = await firstHint.json();
  const deleted = await createTriggers(redis).request('/on-post-delete', {
    method: 'POST',
    body: JSON.stringify({ postId: post }),
  });
  assert.deepEqual(await deleted.json(), { status: 'cleaned' });
  assert.equal(await redis.get(redisKeys.run(date, alice.id)), timer);
  await useDay(date);
  await redis.set(redisKeys.post(date), 't3_replacement');
  await redis.set(redisKeys.postDate('t3_replacement'), date);
  await start(alice);
  const run = await app(alice).request(`/api/run?date=${date}`);
  assert.equal((await run.json()).hintPath, pathKey(trail.slice(0, 8)));
  assert.equal((await hint(7)).status, 409);
  const replay = await hint(8);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), cell);
  assert.equal((await result(submit(alice))).hinted, true);
  const ranking = await app(alice).request('/api/leaderboard');
  assert.deepEqual(await ranking.json(), { entries: [], ownRank: null });
});

await test('deletion fences in-flight and concurrent writes to the old post generation', async (context) => {
  const { app, redis, useDay } = await fixture();
  const post = 't3_original';
  const replacement = 't3_replacement';
  const run = `/api/run?date=${date}`;
  const start = (actor: typeof alice, postId?: string) =>
    app(actor, postId).request(run, { method: 'POST' });
  const hint = (actor: typeof alice, postId: string) =>
    app(actor, postId).request('/api/hint', {
      method: 'POST',
      body: JSON.stringify({ date, path: trail.slice(0, 8) }),
    });
  await redis.set(redisKeys.post(date), post);
  await redis.set(redisKeys.postDate(post), date);
  assert.equal((await start(bob, post)).status, 200);
  const timer = await redis.get(redisKeys.run(date, bob.id));

  const hKeys = redis.hKeys.bind(redis);
  const concurrent: number[] = [];
  const hints: number[] = [];
  context.mock.method(redis, 'hKeys', async (key: string) => {
    const users = await hKeys(key);
    if (key === redisKeys.participants(date)) {
      const newcomer = { id: `t2_new${concurrent.length}`, username: 'new' };
      concurrent.push((await start(newcomer)).status);
      hints.push((await hint(newcomer, post)).status);
    }
    return users;
  });
  const triggers = createTriggers(redis);
  const mGet = redis.mGet.bind(redis);
  let deletion: Response | undefined;
  context.mock.method(redis, 'mGet', async (keys: string[]) => {
    if (!deletion && keys.includes(redisKeys.run(date, alice.id))) {
      deletion = await triggers.request('/on-post-delete', {
        method: 'POST',
        body: JSON.stringify({ postId: post }),
      });
      await useDay(date);
      await redis.set(redisKeys.post(date), replacement);
    }
    return mGet(keys);
  });

  assert.equal((await start(alice, post)).status, 410);
  assert.equal(deletion?.status, 200);
  assert.deepEqual(await deletion?.json(), { status: 'cleaned' });
  assert.deepEqual(concurrent, [410]);
  assert.deepEqual(hints, [410]);
  assert.equal(await redis.get(redisKeys.postDate(post)), undefined);
  assert.equal(await redis.get(redisKeys.run(date, alice.id)), undefined);
  assert.equal(await redis.get(redisKeys.run(date, bob.id)), timer);
  assert.equal((await start(alice, post)).status, 410);
  assert.equal((await hint(alice, post)).status, 410);
  assert.equal((await start(alice, replacement)).status, 200);
  assert.equal((await hint(alice, replacement)).status, 200);
});

await test('a ranked solve on a replacement post keeps the original daily start', async () => {
  const { app, redis, board, useDay, advance } = await fixture();
  const original = 't3_original';
  const replacement = 't3_replacement';
  const run = `/api/run?date=${date}`;
  await redis.set(redisKeys.post(date), original);
  await redis.set(redisKeys.postDate(original), date);
  assert.equal((await app(alice, original).request(run, { method: 'POST' })).status, 200);
  advance(60_000);
  const deletion = await createTriggers(redis).request('/on-post-delete', {
    method: 'POST',
    body: JSON.stringify({ postId: original }),
  });
  assert.deepEqual(await deletion.json(), { status: 'cleaned' });

  await redis.set(redisKeys.puzzle(date), JSON.stringify(board));
  await redis.set(redisKeys.post(date), replacement);
  await redis.set(redisKeys.postDate(replacement), date);
  const current = app(alice, replacement);
  const resumed = await current.request(run, { method: 'POST' });
  assert.equal(resumed.status, 200);
  assert.equal((await resumed.json()).elapsedMs, 60_000);
  advance(1_000);
  const locked = await current.request('/api/lock', {
    method: 'POST',
    body: JSON.stringify({ date, path: trail }),
  });
  assert.equal(locked.status, 200);
  assert.equal((await locked.json()).elapsedMs, 61_000);
  const ranks = await current.request('/api/leaderboard');
  const ranking = await ranks.json();
  assert.equal(ranking.ownRank, 1);
  assert.equal(ranking.entries[0].elapsedMs, 61_000);

  await useDay('2026-12-07');
  const next = await app(alice).request('/api/run?date=2026-12-07');
  assert.equal((await next.json()).elapsedMs, null);
});

await test('an unregistered playtest post can start and lock a daily run', async () => {
  const { app, redis } = await fixture();
  const playtest = 't3_playtest';
  const play = async (actor: typeof alice) => {
    assert.equal(
      (await app(actor, playtest).request(`/api/run?date=${date}`, {
        method: 'POST',
      })).status,
      200
    );
    const receipt = await app(actor, playtest).request('/api/lock', {
      method: 'POST',
      body: JSON.stringify({ date, path: trail }),
    });
    assert.equal(receipt.status, 200);
    assert.equal((await receipt.json()).playerName, actor.username);
  };
  await play(alice);
  await redis.set(redisKeys.post(date), 't3_registered');
  await play(bob);
});

await test('a timer in flight survives the first daily post registration', async (context) => {
  const { app, redis, advance } = await fixture();
  const playtest = app(alice, 't3_playtest');
  const mGet = redis.mGet.bind(redis);
  let registered = false;
  context.mock.method(redis, 'mGet', async (keys: string[]) => {
    if (!registered && keys.includes(redisKeys.run(date, alice.id))) {
      registered = true;
      await redis.set(redisKeys.post(date), 't3_registered');
      await redis.set(redisKeys.postDate('t3_registered'), date);
      advance(1_000);
    }
    return mGet(keys);
  });
  const run = `/api/run?date=${date}`;
  const started = await playtest.request(run, { method: 'POST' });
  assert.equal(started.status, 200);
  assert.equal(registered, true);
  assert.equal(redis.conflicts, 1);
  assert.equal((await started.json()).elapsedMs, 1_000);
});

await test('an unrelated timer start does not invalidate a lock transaction', async (context) => {
  const { board, redis, store } = await fixture();
  const now = new Date(`${date}T12:00:00Z`).getTime();
  await store.updateRun(date, alice.id, now);
  const mGet = redis.mGet.bind(redis);
  const watch = redis.watch.bind(redis);
  const timerExpirations: number[] = [];
  context.mock.method(redis, 'watch', async (...keys: string[]) => {
    const transaction = await watch(...keys);
    const expire = transaction.expire.bind(transaction);
    return {
      ...transaction,
      async expire(key: string, seconds: number) {
        if (key === redisKeys.run(date, bob.id))
          timerExpirations.push(seconds);
        return expire();
      },
    };
  });
  let startedBob = false;
  context.mock.method(redis, 'mGet', async (keys: string[]) => {
    if (!startedBob && keys.includes(redisKeys.paths(date))) {
      startedBob = true;
      assert.equal((await store.updateRun(date, bob.id, now)).status, 'started');
    }
    return mGet(keys);
  });
  assert.equal((await store.lock(board, alice, trail, now)).status, 'locked');
  assert.equal(startedBob, true);
  assert.equal(redis.conflicts, 0);
  assert.deepEqual(timerExpirations, [172800]);
});

await test('the leaderboard limits entries to ten and returns the player rank separately', async () => {
  const { app, submit, advance, result } = await fixture();
  for (let i = 1; i <= 11; i++) {
    const player = { id: `t2_rank${i}`, username: `player${i}` };
    await app(player).request(`/api/run?date=${date}`, { method: 'POST' });
    advance(i * 1000);
    await result(submit(player, i === 1 ? trail : alternate));
  }
  const board = await (
    await app({ id: 't2_rank11', username: 'player11' }).request(
      '/api/leaderboard'
    )
  ).json();
  assert.equal(board.entries.length, 10);
  assert.equal(board.entries[0].username, 'player1');
  assert.equal(board.ownRank, 11);
});

await test('archive only returns past UTC boards and never creates daily progress', async () => {
  const { app, store, redis } = await fixture();
  const dates: string[] = await (await app().request('/api/archive')).json();
  assert.equal(dates.length, 7);
  assert.equal(dates[0], '2026-12-05');
  assert.ok(dates.every((day) => day < date));
  assert.deepEqual(
    await (await app().request(`/api/archive/${dates[0]}`)).json(),
    generate(dates[0]!)
  );
  assert.equal(
    (await app().request('/api/archive?before=2026-12-07')).status,
    400
  );
  for (const day of [date, '2026-12-07', '2026-02-30']) {
    assert.equal((await app().request(`/api/archive/${day}`)).status, 404);
  }
  assert.equal(await store.savedLock(dates[0]!, alice.id), undefined);
  assert.equal(await redis.get(redisKeys.puzzle(dates[0]!)), undefined);
});

await test('today generates and persists the UTC puzzle and serves the saved board', async () => {
  const { app, board, redis } = await fixture();
  const current = await app().request('/api/today');
  assert.equal(current.status, 200);
  assert.equal(current.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await current.json(), board);

  const nextDate = '2026-12-07';
  const next = createApp({
    store: createGameStore(redis),
    now: () => new Date('2026-12-06T20:00:00-04:00'),
    player: async () => undefined,
  });
  const daily = generate(nextDate);
  const responses = await Promise.all([
    next.request('/api/today'),
    next.request('/api/today'),
  ]);
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), daily);
  }
  assert.deepEqual(
    JSON.parse((await redis.get(redisKeys.puzzle(nextDate)))!),
    daily
  );
});

await test('lock rejects bad submissions and leaves stats and streaks untouched', async () => {
  const { app, board, redis, store, submit } = await fixture();
  assert.equal((await submit(undefined)).status, 401);
  for (const body of ['{', '{}', JSON.stringify({ date, path: [null] })]) {
    assert.equal(
      (await app(alice).request('/api/lock', { method: 'POST', body })).status,
      400
    );
  }
  assert.equal((await submit(alice, trail, '2026-12-05')).status, 409);
  const invalid = [
    trail.slice(1),
    trail.slice(0, -1),
    [trail[0]!, ...trail.slice(2)],
    [trail[0]!, trail[1]!, ...trail],
    [trail[0]!, { row: -1, col: 0 }, ...trail.slice(1)],
    [
      ...cells([
        [0, 0],
        [1, 0],
        [1, 1],
      ]),
      ...trail.slice(1),
    ],
  ];
  for (const path of invalid) {
    assert.equal((await submit(alice, path)).status, 422, pathKey(path));
  }
  assert.deepEqual(await store.stats(board), {
    date,
    totalSolves: 0,
    pathCounts: {},
    cellCounts: grid.map((row) => row.map(() => 0)),
  });
  assert.equal(await redis.get(redisKeys.streak(alice.id)), undefined);
});

await test('stats do not reveal winning trails to viewers who have not locked that day', async () => {
  const { app, result, start, stats, submit, useDay } = await fixture();
  await start(alice);
  await result(submit(alice));
  assert.equal((await app().request('/api/stats')).status, 401);
  const rejected = await app(bob).request('/api/stats');
  assert.equal(rejected.status, 403);
  assert.deepEqual(await rejected.json(), {
    error: 'Lock a trail before viewing its stats.',
  });
  assert.deepEqual((await stats()).pathCounts, { [pathKey(trail)]: 1 });
  await useDay('2026-12-07');
  assert.equal((await app(alice).request('/api/stats')).status, 403);
  assert.equal(
    (await app(alice).request('/api/stats?date=not-a-date')).status,
    400
  );
  assert.deepEqual((await stats(date)).pathCounts, { [pathKey(trail)]: 1 });
});

await test('a committed lock succeeds when Redis omits the MSET acknowledgement', async () => {
  const { redis, result, start, stats, store, submit } = await fixture();
  await start(alice);
  redis.omitMSetReply = true;
  const receipt = await result(submit(alice));
  assert.deepEqual(await store.savedLock(date, alice.id), receipt);
  assert.equal(receipt.pathKey, pathKey(trail));
  assert.deepEqual(await result(submit(alice)), receipt);
  assert.equal((await stats()).totalSolves, 1);
  assert.deepEqual(redis.hGetAll(redisKeys.participants(date)), {
    [alice.id]: '1',
  });
});

await test('lock scores against recorded solves, credits the original discoverer, and replays the same result', async () => {
  const { result, start, stats, submit } = await fixture();
  await start(alice);
  await start(bob);
  await start(carol);
  const initial = await result(submit(alice));
  assert.deepEqual(initial, {
    date,
    pathKey: pathKey(trail),
    rarityScore: 100,
    discoverer: alice.username,
    streak: 1,
    pathCount: 1,
    totalSolves: 1,
    elapsedMs: 0,
    playerName: alice.username,
  });
  assert.equal((await result(submit(bob, alternate))).rarityScore, 100);
  assert.deepEqual(await result(submit(carol)), {
    ...initial,
    rarityScore: 50,
    pathCount: 2,
    totalSolves: 3,
    playerName: carol.username,
  });
  assert.deepEqual(await result(submit(alice, alternate)), initial);
  const day = await stats();
  assert.deepEqual(day, {
    date,
    totalSolves: 3,
    pathCounts: { [pathKey(trail)]: 2, [pathKey(alternate)]: 1 },
    cellCounts: [
      [3, 2, 2, 2, 2],
      [1, 0, 0, 0, 2],
      [1, 0, 0, 0, 2],
      [1, 0, 0, 0, 2],
      [1, 1, 1, 1, 3],
    ],
  });
});

await test('concurrent locks preserve unique user locks, counts, and the first discoverer', async () => {
  const updateFlair = mock.fn(async (_user: string, _result: LockResult) => {});
  const { redis, result, start, stats, submit } = await fixture(updateFlair);
  await start(alice);
  await start(bob);
  const [a, repeat, b] = await Promise.all([
    result(submit(alice)),
    result(submit(alice)),
    result(submit(bob)),
  ]);
  assert.ok(redis.conflicts > 0);
  assert.deepEqual(a, repeat);
  assert.deepEqual(redis.hGetAll(redisKeys.participants(date)), {
    [alice.id]: '1',
    [bob.id]: '1',
  });
  assert.deepEqual(
    updateFlair.mock.calls
      .map(({ arguments: args }) => args)
      .sort(([user], [other]) => user.localeCompare(other)),
    [
      [alice.username, a],
      [bob.username, b],
    ]
  );
  assert.deepEqual([a.totalSolves, b.totalSolves].sort(), [1, 2]);
  const first = a.totalSolves === 1 ? alice.username : bob.username;
  assert.equal(a.discoverer, first);
  assert.equal(b.discoverer, first);
  assert.equal(a.totalSolves === 2 ? a.rarityScore : b.rarityScore, 0);
  const day = await stats();
  assert.equal(day.totalSolves, 2);
  assert.equal(day.pathCounts[pathKey(trail)], 2);
  assert.equal(day.cellCounts[0]?.[0], 2);
});

await test('a flair failure does not change a successful lock or its repeat receipt', async (context) => {
  context.mock.method(console, 'warn', () => {});
  const updateFlair = mock.fn(async () => {
    throw new Error('Flair unavailable');
  });
  const { redis, result, start, submit } = await fixture(updateFlair);
  await start(alice);
  const first = await result(submit(alice));
  assert.deepEqual(await result(submit(alice)), first);
  assert.equal(updateFlair.mock.callCount(), 1);
  assert.deepEqual(redis.hGetAll(redisKeys.participants(date)), {
    [alice.id]: '1',
  });
});

await test('streaks increment on consecutive UTC days, reset after gaps, and do not leak day stats', async () => {
  const { result, start, store, submit, useDay } = await fixture();
  await start(alice);
  assert.equal((await result(submit(alice))).streak, 1);
  const next = await useDay('2026-12-07');
  assert.equal((await store.stats(next)).totalSolves, 0);
  await start(alice);
  const second = await result(submit(alice, alternate));
  assert.equal(second.streak, 2);
  assert.deepEqual(await result(submit(alice)), second);
  await useDay('2026-12-09');
  await start(alice);
  assert.equal((await result(submit(alice))).streak, 1);
});

await test('an exact retry after UTC rollover returns the receipt without accepting old submissions', async () => {
  const { result, start, stats, submit, useDay } = await fixture();
  await start(alice);
  const first = await result(submit(alice));
  await useDay('2026-12-07');
  assert.deepEqual(await result(submit(alice, trail, date)), first);
  assert.equal((await submit(alice, alternate, date)).status, 409);
  assert.equal((await submit(bob, trail, date)).status, 409);
  assert.equal((await stats(date)).totalSolves, 1);
  await start(alice);
  assert.equal((await result(submit(alice))).streak, 2);
});

await test('only the transaction that creates a lock reports it as new', async () => {
  const { board, redis, start, store } = await fixture();
  await start(alice);
  redis.abortWithNull = true;
  const outcomes = await Promise.all([
    store.lock(board, alice, trail),
    store.lock(board, alice, alternate),
  ]);
  assert.ok(redis.conflicts > 0);
  const created = outcomes.find(
    (outcome) => outcome.status === 'locked' && outcome.created
  );
  assert.ok(created && created.status === 'locked');
  assert.deepEqual(
    outcomes.filter((outcome) => outcome !== created),
    [{ status: 'locked', result: created.result, created: false }]
  );
});
