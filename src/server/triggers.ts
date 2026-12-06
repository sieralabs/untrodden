import { EventSource } from '@devvit/protos/json/devvit/events/v1alpha/events.js';
import { redis } from '@devvit/web/server';
import { Hono } from 'hono';
import { getGuide } from './daily-post.ts';
import { redisKeys } from './redis.ts';

function thingId(value: unknown, prefix: 't1' | 't3') {
  if (typeof value !== 'string') return;
  const id = value.startsWith(`${prefix}_`) ? value.slice(3) : value;
  if (/^[a-z0-9]+$/.test(id)) return `${prefix}_${id}`;
}

function field(body: unknown, key: string) {
  return body && typeof body === 'object'
    ? (body as Record<string, unknown>)[key]
    : undefined;
}

export function createTriggers(
  store: Pick<typeof redis, 'get' | 'set' | 'del' | 'hKeys' | 'hDel'> & {
    watch(...keys: string[]): Promise<{
      multi(): Promise<void>;
      del(...keys: string[]): Promise<unknown>;
      exec(): Promise<unknown[]>;
      unwatch(): Promise<unknown>;
    }>;
  } = redis
) {
  const triggers = new Hono();

  triggers.post('/on-post-delete', async (context) => {
    const body: unknown = await context.req.json().catch(() => null);
    const postId = thingId(field(body, 'postId'), 't3');
    if (!postId) return context.json({ status: 'invalid-event' }, 400);
    if (field(body, 'source') === EventSource.MODERATOR) {
      return context.json({ status: 'ignored' });
    }
    await store.set(redisKeys.postDeleted(postId), '1', {
      expiration: new Date(Date.now() + 120_000),
    });
    const date = await store.get(redisKeys.postDate(postId));
    if (!date) return context.json({ status: 'ignored' });

    const postKeys = [
      redisKeys.postDate(postId),
      redisKeys.guide(postId),
      redisKeys.shares(postId),
    ];
    const dayPost = redisKeys.post(date);
    const participantsKey = redisKeys.participants(date);
    const runParticipantsKey = redisKeys.runParticipants(date);
    for (let attempt = 0; attempt < 8; attempt++) {
      const transaction = await store.watch(
        dayPost,
        participantsKey,
        runParticipantsKey
      );
      if ((await store.get(dayPost)) !== postId) {
        await transaction.unwatch();
        await store.del(...postKeys);
        return context.json({ status: 'cleaned' });
      }

      const participants = new Set([
        ...(await store.hKeys(participantsKey)),
        ...(await store.hKeys(runParticipantsKey)),
      ]);
      await transaction.multi();
      await transaction.del(
        ...postKeys,
        dayPost,
        redisKeys.puzzle(date),
        redisKeys.paths(date),
        redisKeys.first(date),
        redisKeys.cells(date),
        redisKeys.leaderboard(date),
        participantsKey,
        runParticipantsKey,
        ...[...participants].flatMap((userId) => [
          redisKeys.user(date, userId),
          redisKeys.run(date, userId),
        ])
      );
      if ((await transaction.exec()).length > 0) {
        return context.json({ status: 'cleaned' });
      }
    }
    return context.json({ status: 'busy' }, 503);
  });

  triggers.post('/on-comment-delete', async (context) => {
    const body: unknown = await context.req.json().catch(() => null);
    const postId = thingId(field(body, 'postId'), 't3');
    const commentId = thingId(field(body, 'commentId'), 't1');
    if (!postId || !commentId)
      return context.json({ status: 'invalid-event' }, 400);
    if (!(await store.get(redisKeys.postDate(postId)))) {
      return context.json({ status: 'ignored' });
    }
    await store.set(redisKeys.commentDeleted(commentId), '1', {
      expiration: new Date(Date.now() + 120_000),
    });

    const guideKey = redisKeys.guide(postId);
    let guideRemoved = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const transaction = await store.watch(guideKey);
      const guide = await getGuide(store, postId);
      if (guide?.id !== commentId) {
        await transaction.unwatch();
        break;
      }
      await transaction.multi();
      await transaction.del(guideKey);
      if ((await transaction.exec()).length > 0) {
        guideRemoved = true;
        break;
      }
      if (attempt === 7) return context.json({ status: 'busy' }, 503);
    }
    const removed = await store.hDel(redisKeys.shares(postId), [commentId]);
    return context.json({
      status: guideRemoved || removed ? 'cleaned' : 'ignored',
    });
  });

  return triggers;
}

export const triggers = createTriggers();
