import { context as redditContext, reddit, redis } from '@devvit/web/server';
import type { Comment, Post } from '@devvit/web/server';
import { Hono } from 'hono';
import type { LockResult } from '../shared/types.ts';
import { formatDuration } from '../shared/time.ts';
import { redisKeys } from './redis.ts';

export function createShare({
  store = redis,
  client = reddit,
  getContext = () => redditContext,
}: {
  store?: Pick<typeof redis, 'get'> & {
    watch(...keys: string[]): Promise<{
      multi(): Promise<void>;
      hSet(key: string, fields: Record<string, string>): Promise<unknown>;
      exec(): Promise<unknown[]>;
      unwatch(): Promise<unknown>;
    }>;
  };
  client?: {
    submitComment(
      options: Parameters<typeof reddit.submitComment>[0]
    ): Promise<Pick<Comment, 'id' | 'url'>>;
  };
  getContext?: () => { postId?: Post['id']; userId?: string };
} = {}) {
  return new Hono().post('/share', async (context) => {
    const { userId, postId } = getContext();
    if (!userId)
      return context.json({ error: 'Sign in to share your trail.' }, 401);
    if (!postId)
      return context.json(
        { error: 'Open the daily trail to share your result.' },
        404
      );

    const postDate = redisKeys.postDate(postId);
    const date = await store.get(postDate);
    if (!date || (await store.get(redisKeys.post(date))) !== postId) {
      return context.json({ error: 'This is not a daily trail post.' }, 404);
    }
    const stored = await store.get(redisKeys.user(date, userId));
    if (!stored)
      return context.json({ error: 'Lock your trail before sharing.' }, 409);

    const result = JSON.parse(stored) as LockResult;
    const comment = await client.submitComment({
      id: postId,
      runAs: 'USER',
      text:
        `I cleared the UNTRODDEN trail for ${date}!\n\n` +
        `Rarity: ${result.rarityScore} · Trail streak: ${result.streak} days` +
        (result.elapsedMs === undefined
          ? ''
          : ` · Time: ${formatDuration(result.elapsedMs)}`) +
        (result.hinted ? ' · Hint used' : ''),
    });
    try {
      const dayPost = redisKeys.post(date);
      const deleted = redisKeys.commentDeleted(comment.id);
      const transaction = await store.watch(postDate, dayPost, deleted);
      const [currentDate, currentPost, wasDeleted] = await Promise.all([
        store.get(postDate),
        store.get(dayPost),
        store.get(deleted),
      ]);
      if (currentDate === date && currentPost === postId && !wasDeleted) {
        await transaction.multi();
        await transaction.hSet(redisKeys.shares(postId), {
          [comment.id]: userId,
        });
        await transaction.exec();
      } else {
        await transaction.unwatch();
      }
    } catch {
      console.warn('Published a trail reply but could not index it.');
    }
    return context.json({ commentId: comment.id, url: comment.url }, 201);
  });
}

export const share = createShare();
