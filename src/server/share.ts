import { context as redditContext, reddit, redis } from '@devvit/web/server';
import type { Comment, Post } from '@devvit/web/server';
import { Hono } from 'hono';
import type { LockResult } from '../shared/types.ts';
import { redisKeys } from './redis.ts';

export function createShare({
  store = redis,
  client = reddit,
  getContext = () => redditContext,
}: {
  store?: Pick<typeof redis, 'get' | 'hSet'>;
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

    const date = await store.get(redisKeys.postDate(postId));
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
        `Rarity: ${result.rarityScore} · Trail streak: ${result.streak} days`,
    });
    try {
      await store.hSet(redisKeys.shares(postId), { [comment.id]: userId });
    } catch {
      console.warn('Published a trail reply but could not index it.');
    }
    return context.json({ commentId: comment.id, url: comment.url }, 201);
  });
}

export const share = createShare();
