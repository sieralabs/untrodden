import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { EventSource } from '@devvit/protos/json/devvit/events/v1alpha/events.js';
import type { reddit } from '@devvit/web/server';
import { Hono } from 'hono';
import { generate } from '../shared/puzzle.ts';
import type { LockResult } from '../shared/types.ts';
import { createApp } from './app.ts';
import { postToday } from './daily-post.ts';
import { applyTrailFlair } from './flair.ts';
import { createMenu } from './menu.ts';
import { redisKeys } from './redis.ts';
import { createScheduler } from './scheduler.ts';
import { createShare } from './share.ts';
import { createTriggers } from './triggers.ts';

const date = '2026-12-07';
const subredditName = 'untrodden_test';
const postId = 't3_trail';
const guideId = 't1_guide';
const shareId = 't1_share';
const userId = 't2_player';

function memoryStore(mSetReply: unknown[] = ['OK']) {
  const values = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const versions = new Map<string, number>();
  const changed = (key: string) =>
    versions.set(key, (versions.get(key) ?? 0) + 1);
  const mSet = async (entries: Record<string, string>) => {
    for (const [key, value] of Object.entries(entries)) {
      values.set(key, value);
      changed(key);
    }
  };
  const del = async (...keys: string[]) => {
    for (const key of keys) {
      if (values.delete(key) || hashes.delete(key)) changed(key);
    }
  };
  const store = {
    async get(key: string) {
      return values.get(key);
    },
    async mGet(keys: string[]) {
      return keys.map((key) => values.get(key) ?? null);
    },
    async set(key: string, value: string, options?: { nx?: boolean }) {
      if (options?.nx && values.has(key)) return '';
      values.set(key, value);
      changed(key);
      return 'OK';
    },
    mSet,
    del,
    async watch(...keys: string[]) {
      const snapshot = keys.map((key) => versions.get(key));
      let toDelete: string[] = [];
      let toSet: Record<string, string> | undefined;
      let toHash: [string, Record<string, string>] | undefined;
      return {
        async multi() {},
        async del(...keys: string[]) {
          toDelete = keys;
        },
        async mSet(entries: Record<string, string>) {
          toSet = entries;
        },
        async expire() {},
        async hSet(key: string, fields: Record<string, string>) {
          toHash = [key, fields];
        },
        async exec(): Promise<unknown[]> {
          if (
            keys.some((key, index) => versions.get(key) !== snapshot[index])
          ) {
            return [];
          }
          if (toSet) {
            await mSet(toSet);
            if (!toDelete.length) return mSetReply;
          }
          if (toHash) return [await store.hSet(...toHash)];
          await del(...toDelete);
          return [toDelete.length];
        },
        async unwatch() {},
      };
    },
    async hSet(key: string, fields: Record<string, string>): Promise<number> {
      const hash = hashes.get(key) ?? new Map<string, string>();
      const count = Object.keys(fields).filter(
        (field) => !hash.has(field)
      ).length;
      for (const [field, value] of Object.entries(fields))
        hash.set(field, value);
      hashes.set(key, hash);
      changed(key);
      return count;
    },
    async hKeys(key: string) {
      return [...(hashes.get(key)?.keys() ?? [])];
    },
    async hDel(key: string, fields: string[]) {
      return fields.filter((field) => hashes.get(key)?.delete(field)).length;
    },
  };
  return store;
}

function postJson(app: Hono, path: string, body?: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function postFixture(mSetReply?: unknown[]) {
  const store = memoryStore(mSetReply);
  const distinguish = mock.fn(async (_sticky?: boolean) => {});
  const deletePost = mock.fn(async () => {});
  const deleteComment = mock.fn(async () => {});
  const comment = { id: guideId, distinguish, delete: deleteComment } as const;
  const client = {
    submitCustomPost: mock.fn(
      async (): Promise<{ id: `t3_${string}`; delete: typeof deletePost }> =>
        ({ id: postId, delete: deletePost })
    ),
    submitComment: mock.fn(
      async (
        _options: Parameters<typeof reddit.submitComment>[0]
      ): Promise<Omit<typeof comment, 'id'> & { id: `t1_${string}` }> => comment
    ),
    getCommentById: mock.fn(async () => comment),
  };
  const now = () => new Date('2026-12-06T20:30:00-05:00');
  const post = () => postToday(subredditName, { store, client, now });
  return { store, client, distinguish, post, deletePost, deleteComment };
}

await test('the scheduled handler creates the UTC-day puzzle and pins a guide on the custom post', async () => {
  const { store, client, distinguish, post } = postFixture();
  const response = await postJson(createScheduler(post), '/daily-post');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'created', postId });
  assert.deepEqual(
    JSON.parse((await store.get(redisKeys.puzzle(date)))!),
    generate(date)
  );
  assert.equal(await store.get(redisKeys.post(date)), postId);
  assert.equal(await store.get(redisKeys.postDate(postId)), date);
  assert.partialDeepStrictEqual(
    client.submitCustomPost.mock.calls[0]?.arguments,
    [{ subredditName, postData: { date } }]
  );
  assert.partialDeepStrictEqual(client.submitComment.mock.calls[0]?.arguments, [
    { id: postId },
  ]);
  const submitted = client.submitComment.mock.calls[0]?.arguments[0];
  assert.ok(submitted && 'text' in submitted);
  assert.match(
    submitted.text,
    /Begin on Start and finish on Summit\. Move up, down, left or right\. Don’t reuse cells\. Add the numbers you visit, including Start and Summit, to match the target exactly\./
  );
  assert.deepEqual(distinguish.mock.calls[0]?.arguments, [true]);
});

await test('the moderator action creates and navigates to the trail, then reuses it', async () => {
  const { client, distinguish, post } = postFixture();
  const menu = createMenu(post);
  const first = await postJson(menu, '/post-today');
  assert.deepEqual(await first.json(), {
    showToast: 'Daily trail posted.',
    navigateTo: 'https://www.reddit.com/comments/trail',
  });
  const second = await postJson(menu, '/post-today');
  assert.deepEqual(await second.json(), {
    showToast: "Today's trail is already posted.",
    navigateTo: 'https://www.reddit.com/comments/trail',
  });
  assert.equal(client.submitCustomPost.mock.callCount(), 1);
  assert.equal(client.submitComment.mock.callCount(), 1);
  assert.equal(distinguish.mock.callCount(), 1);
});

await test('simultaneous scheduler and moderator requests submit a single post', async () => {
  const { client, post } = postFixture();
  const [cron, menu] = await Promise.all([
    postJson(createScheduler(post), '/daily-post'),
    postJson(createMenu(post), '/post-today'),
  ]);
  assert.equal(cron.status, 200);
  assert.equal(menu.status, 200);
  assert.deepEqual(await cron.json(), { status: 'created', postId });
  assert.match((await menu.json()).showToast, /being posted/);
  assert.equal(client.submitCustomPost.mock.callCount(), 1);
});

await test('the moderator action keeps a registered trail and guide when Redis omits the write acknowledgement', async () => {
  const { store, client, post, deletePost, deleteComment } = postFixture([]);
  const menu = createMenu(post);

  assert.deepEqual(await (await postJson(menu, '/post-today')).json(), {
    showToast: 'Daily trail posted.',
    navigateTo: 'https://www.reddit.com/comments/trail',
  });
  assert.equal(await store.get(redisKeys.post(date)), postId);
  assert.equal(await store.get(redisKeys.postDate(postId)), date);
  assert.equal(
    await store.get(redisKeys.guide(postId)),
    JSON.stringify({ id: guideId, pinned: true })
  );
  assert.deepEqual(await post(), { status: 'existing', postId });
  assert.equal(client.submitCustomPost.mock.callCount(), 1);
  assert.equal(client.submitComment.mock.callCount(), 1);
  assert.equal(deletePost.mock.callCount(), 0);
  assert.equal(deleteComment.mock.callCount(), 0);
});

await test('a retry after pinning fails reuses the post and its guide', async () => {
  const { store, client, distinguish, post } = postFixture();
  distinguish.mock.mockImplementationOnce(async () => {
    throw new Error('Temporary moderation failure');
  });
  await assert.rejects(post(), /Temporary moderation failure/);
  assert.equal(await store.get(redisKeys.postDate(postId)), date);
  assert.deepEqual(await post(), { status: 'existing', postId });
  assert.equal(client.submitCustomPost.mock.callCount(), 1);
  assert.equal(client.submitComment.mock.callCount(), 1);
  assert.deepEqual(client.getCommentById.mock.calls[0]?.arguments, [guideId]);
  assert.deepEqual(distinguish.mock.calls[1]?.arguments, [true]);
});

await test('a post deleted before registration is not saved as the daily trail', async () => {
  const { store, client, post, deletePost } = postFixture();
  const triggers = createTriggers(store);
  client.submitCustomPost.mock.mockImplementationOnce(async () => {
    const removal = await postJson(triggers, '/on-post-delete', {
      postId,
      source: EventSource.USER,
    });
    assert.equal(removal.status, 200);
    return { id: postId, delete: deletePost } as const;
  });
  assert.deepEqual(await post(), { status: 'busy' });
  assert.equal(await store.get(redisKeys.post(date)), undefined);
  assert.equal(await store.get(redisKeys.postDate(postId)), undefined);
  assert.equal(client.submitComment.mock.callCount(), 0);
  assert.equal(deletePost.mock.callCount(), 0);
});

await test('an expired publisher cannot overwrite a replacement guide', async () => {
  const { store, client, distinguish, post, deleteComment } = postFixture();
  const guideKey = redisKeys.guide(postId);
  const replacement = JSON.stringify({ id: 't1_replacement', pinned: true });
  client.submitComment.mock.mockImplementationOnce(async () => {
    await store.set(redisKeys.postLease(date), 'new owner');
    await store.set(guideKey, replacement);
    return { id: guideId, distinguish, delete: deleteComment };
  });

  assert.deepEqual(await post(), { status: 'busy' });
  assert.equal(await store.get(guideKey), replacement);
  assert.equal(deleteComment.mock.callCount(), 1);
  assert.equal(distinguish.mock.callCount(), 0);
});

await test('deleting a guide during pinning leaves the record clear for a retry', async () => {
  const { store, client, distinguish, post, deleteComment } = postFixture();
  const triggers = createTriggers(store);
  distinguish.mock.mockImplementationOnce(async () => {
    const response = await postJson(triggers, '/on-comment-delete', {
      postId,
      commentId: guideId,
    });
    assert.deepEqual(await response.json(), { status: 'cleaned' });
  });

  assert.deepEqual(await post(), { status: 'busy' });
  assert.equal(await store.get(redisKeys.post(date)), postId);
  assert.equal(await store.get(redisKeys.guide(postId)), undefined);
  client.submitComment.mock.mockImplementationOnce(async () => ({
    id: 't1_replacement',
    distinguish,
    delete: deleteComment,
  }));
  assert.deepEqual(await post(), { status: 'existing', postId });
  assert.equal(
    await store.get(redisKeys.guide(postId)),
    JSON.stringify({ id: 't1_replacement', pinned: true })
  );
});

await test('a guide deleted before registration is not saved or pinned', async () => {
  const { store, client, distinguish, post, deleteComment } = postFixture();
  const triggers = createTriggers(store);
  client.submitComment.mock.mockImplementationOnce(async () => {
    const removal = await postJson(triggers, '/on-comment-delete', {
      postId,
      commentId: guideId,
    });
    assert.equal(removal.status, 200);
    return { id: guideId, distinguish, delete: deleteComment };
  });

  assert.deepEqual(await post(), { status: 'busy' });
  assert.equal(await store.get(redisKeys.guide(postId)), undefined);
  assert.equal(distinguish.mock.callCount(), 0);
  assert.equal(deleteComment.mock.callCount(), 0);
});

await test('an expired publisher deletes its unregistered post without overwriting a replacement', async () => {
  const { store, client, post, deletePost } = postFixture();
  const replacement = 't3_replacement';
  client.submitCustomPost.mock.mockImplementationOnce(async () => {
    await store.set(redisKeys.postLease(date), 'new owner');
    await store.mSet({
      [redisKeys.post(date)]: replacement,
      [redisKeys.postDate(replacement)]: date,
    });
    return { id: postId, delete: deletePost } as const;
  });
  assert.deepEqual(await post(), { status: 'busy' });
  assert.equal(await store.get(redisKeys.post(date)), replacement);
  assert.equal(await store.get(redisKeys.postDate(postId)), undefined);
  assert.equal(client.submitComment.mock.callCount(), 0);
  assert.equal(deletePost.mock.callCount(), 1);
});

await test('post deletion removes indexed daily data, leaving unrelated data and streaks', async () => {
  const { store, post } = postFixture();
  await post();
  const unfinishedPlayer = 't2_unfinished';
  const daily = [
    redisKeys.paths(date),
    redisKeys.first(date),
    redisKeys.cells(date),
    redisKeys.user(date, userId),
    redisKeys.run(date, userId),
    redisKeys.run(date, unfinishedPlayer),
  ];
  await store.mSet(Object.fromEntries(daily.map((key) => [key, 'stored'])));
  await store.mSet({
    [redisKeys.run(date, userId)]: JSON.stringify({ started: 1, hinted: true }),
    [redisKeys.run(date, unfinishedPlayer)]: JSON.stringify({ started: 2 }),
  });
  await store.hSet(redisKeys.participants(date), {
    [userId]: '1',
  });
  await store.hSet(redisKeys.runParticipants(date), {
    [unfinishedPlayer]: '1',
  });
  await store.hSet(redisKeys.shares(postId), { [shareId]: userId });
  await store.set(redisKeys.streak(userId), '3');
  const otherDate = '2026-12-08';
  await store.set(redisKeys.puzzle(otherDate), 'other puzzle');

  const triggers = createTriggers(store);
  const removal = await postJson(triggers, '/on-post-delete', {
    postId,
    source: EventSource.MODERATOR,
  });
  assert.deepEqual(await removal.json(), { status: 'ignored' });
  assert.equal(await store.get(redisKeys.post(date)), postId);
  assert.equal(await store.get(redisKeys.user(date, userId)), 'stored');

  const response = await postJson(triggers, '/on-post-delete', {
    postId,
    source: EventSource.USER,
  });
  assert.deepEqual(await response.json(), { status: 'cleaned' });
  for (const key of [
    ...daily,
    redisKeys.post(date),
    redisKeys.postDate(postId),
    redisKeys.guide(postId),
    redisKeys.puzzle(date),
  ]) {
    assert.equal(await store.get(key), undefined, key);
  }
  assert.deepEqual(await store.hKeys(redisKeys.participants(date)), []);
  assert.deepEqual(await store.hKeys(redisKeys.runParticipants(date)), []);
  assert.equal(await store.get(redisKeys.hint(date, userId)), '{}');
  assert.deepEqual(await store.hKeys(redisKeys.shares(postId)), []);
  assert.equal(await store.get(redisKeys.streak(userId)), '3');
  assert.equal(await store.get(redisKeys.puzzle(otherDate)), 'other puzzle');
  const duplicate = await postJson(triggers, '/on-post-delete', { postId });
  assert.deepEqual(await duplicate.json(), { status: 'ignored' });
});

await test('a delayed delete event cannot erase a replacement trail', async () => {
  const { store, post } = postFixture();
  await post();
  const readParticipants = store.hKeys;
  const replacement = 't3_replacement';
  const triggers = createTriggers(store);
  const remove = () => postJson(triggers, '/on-post-delete', { postId });

  store.hKeys = async (key) => {
    store.hKeys = readParticipants;
    const previous = await readParticipants(key);
    assert.equal((await remove()).status, 200);
    await store.mSet({
      [redisKeys.post(date)]: replacement,
      [redisKeys.postDate(replacement)]: date,
      [redisKeys.puzzle(date)]: 'replacement puzzle',
      [redisKeys.user(date, userId)]: 'replacement score',
    });
    await store.hSet(redisKeys.participants(date), { [userId]: '1' });
    return previous;
  };

  assert.equal((await remove()).status, 200);
  assert.equal(await store.get(redisKeys.post(date)), replacement);
  assert.equal(await store.get(redisKeys.puzzle(date)), 'replacement puzzle');
  assert.equal(
    await store.get(redisKeys.user(date, userId)),
    'replacement score'
  );
  assert.deepEqual(await store.hKeys(redisKeys.participants(date)), [userId]);
});

await test('the moderator menu replaces a post when its deletion cleanup was interrupted', async () => {
  const { store, client, post } = postFixture();
  await post();
  const replacement = 't3_replacement';
  client.submitCustomPost.mock.mockImplementation(async () => ({
    id: replacement,
    delete: mock.fn(async () => {}),
  }));
  await store.set(redisKeys.postDeleted(postId), '1');
  await store.mSet({ [redisKeys.run(date, userId)]: '{"started":1}' });
  await store.hSet(redisKeys.runParticipants(date), { [userId]: '1' });

  const response = await postJson(createMenu(post), '/post-today');
  assert.deepEqual(await response.json(), {
    showToast: 'Daily trail posted.',
    navigateTo: 'https://www.reddit.com/comments/replacement',
  });
  assert.equal(await store.get(redisKeys.post(date)), replacement);
  assert.equal(await store.get(redisKeys.postDate(postId)), undefined);
  assert.equal(await store.get(redisKeys.run(date, userId)), undefined);
});

await test('comment deletion cleans the matching share or guide, not scores or unrelated comments', async () => {
  const { store, post } = postFixture();
  await post();
  await store.hSet(redisKeys.shares(postId), {
    [shareId]: userId,
    t1_other: userId,
  });
  await store.set(redisKeys.user(date, userId), 'locked');
  const triggers = createTriggers(store);

  for (const commentId of [shareId, guideId]) {
    const response = await postJson(triggers, '/on-comment-delete', {
      postId,
      commentId,
    });
    assert.deepEqual(await response.json(), { status: 'cleaned' });
  }
  assert.deepEqual(await store.hKeys(redisKeys.shares(postId)), ['t1_other']);
  assert.equal(await store.get(redisKeys.guide(postId)), undefined);
  assert.equal(await store.get(redisKeys.user(date, userId)), 'locked');
  const unrelated = await postJson(triggers, '/on-comment-delete', {
    postId,
    commentId: 't1_untracked',
  });
  assert.deepEqual(await unrelated.json(), { status: 'ignored' });
});

await test('a delayed comment deletion cannot erase a replacement guide', async () => {
  const { store, post } = postFixture();
  await post();
  const guideKey = redisKeys.guide(postId);
  const replacement = JSON.stringify({ id: 't1_replacement', pinned: true });
  const read = store.get;
  const triggers = createTriggers(store);
  const remove = () =>
    postJson(triggers, '/on-comment-delete', { postId, commentId: guideId });
  store.get = async (key) => {
    const value = await read(key);
    if (key === guideKey) {
      store.get = read;
      assert.deepEqual(await (await remove()).json(), { status: 'cleaned' });
      await store.set(guideKey, replacement);
    }
    return value;
  };

  assert.deepEqual(await (await remove()).json(), { status: 'ignored' });
  assert.equal(await store.get(guideKey), replacement);
});

await test('share replies as the player using their stored result rather than request data', async () => {
  const { store, post } = postFixture();
  await post();
  const result: LockResult = {
    date,
    pathKey: 'private-path',
    rarityScore: 42,
    discoverer: 'player',
    streak: 3,
    pathCount: 1,
    totalSolves: 2,
  };
  await store.set(redisKeys.user(date, userId), JSON.stringify(result));
  const url = 'https://www.reddit.com/comments/trail/title/share/';
  const submitComment = mock.fn(async () => ({ id: shareId, url }) as const);
  const app = createShare({
    store,
    client: { submitComment },
    getContext: () => ({ postId, userId }),
  });
  const response = await postJson(app, '/share', {
    rarityScore: 9999,
    postId: 't3_other',
  });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { commentId: shareId, url });
  assert.deepEqual(submitComment.mock.calls[0]?.arguments, [
    {
      id: postId,
      runAs: 'USER',
      text: `I cleared the UNTRODDEN trail for ${date}!\n\nRarity: 42 · Trail streak: 3 days`,
    },
  ]);
  assert.deepEqual(await store.hKeys(redisKeys.shares(postId)), [shareId]);
});

await test('an index write failure does not report a published reply as failed', async (testContext) => {
  const { store, post } = postFixture();
  await post();
  await store.set(
    redisKeys.user(date, userId),
    JSON.stringify({ rarityScore: 42, streak: 3 })
  );
  store.hSet = async () => {
    throw new Error('Redis unavailable');
  };
  testContext.mock.method(console, 'warn', () => {});
  const url = 'https://www.reddit.com/comments/trail/title/share/';
  const submitComment = mock.fn(async () => ({ id: shareId, url }) as const);
  const app = createShare({
    store,
    client: { submitComment },
    getContext: () => ({ postId, userId }),
  });
  const response = await postJson(app, '/share');
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { commentId: shareId, url });
  assert.equal(submitComment.mock.callCount(), 1);
});

await test('share does not recreate the index when the post is deleted after publication', async () => {
  const { store, post } = postFixture();
  await post();
  await store.set(
    redisKeys.user(date, userId),
    JSON.stringify({ rarityScore: 42, streak: 3 })
  );
  const triggers = createTriggers(store);
  const app = createShare({
    store,
    client: {
      async submitComment() {
        const removal = await postJson(triggers, '/on-post-delete', { postId });
        assert.deepEqual(await removal.json(), { status: 'cleaned' });
        return { id: shareId, url: '' };
      },
    },
    getContext: () => ({ postId, userId }),
  });
  const response = await postJson(app, '/share');
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { commentId: shareId, url: '' });
  assert.deepEqual(await store.hKeys(redisKeys.shares(postId)), []);
});

await test('share refuses anonymous users, unknown posts and players without their own lock', async () => {
  const { store, post } = postFixture();
  await post();
  const submitComment = mock.fn(
    async () => ({ id: shareId, url: '' }) as const
  );
  for (const [getContext, status] of [
    [() => ({ postId }) as const, 401],
    [() => ({ userId, postId: 't3_other' as const }), 404],
    [() => ({ userId, postId }) as const, 409],
  ] as const) {
    const app = createShare({ store, client: { submitComment }, getContext });
    assert.equal((await postJson(app, '/share')).status, status);
  }
  assert.equal(submitComment.mock.callCount(), 0);
});

await test('flair shows the streak and adds the discoverer title only when awarded', async () => {
  const setUserFlair = mock.fn(async () => {});
  const username = 'player';
  await applyTrailFlair(
    { subredditName, username, streak: 3, isDiscoverer: false },
    { setUserFlair }
  );
  await applyTrailFlair(
    { subredditName, username, streak: 3, isDiscoverer: true },
    { setUserFlair }
  );
  assert.deepEqual(
    setUserFlair.mock.calls.map((call) => call.arguments),
    [
      [{ subredditName, username, text: '3-day trail streak' }],
      [
        {
          subredditName,
          username,
          text: 'Trail Discoverer · 3-day trail streak',
        },
      ],
    ]
  );
});

await test('the app mounts the share endpoint and both deletion handlers', async () => {
  const app = createApp();
  assert.equal(
    (await postJson(app, '/internal/triggers/on-post-delete', {})).status,
    400
  );
  assert.equal(
    (await postJson(app, '/internal/triggers/on-comment-delete', {})).status,
    400
  );
  assert.ok(
    app.routes.some(
      ({ method, path }) => method === 'POST' && path === '/api/share'
    )
  );
});
