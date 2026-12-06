import type { redis } from '@devvit/web/server';
import { redisKeys } from './redis.ts';

export type PostCleanupStore = Pick<typeof redis, 'get' | 'mGet' | 'del' | 'hKeys'> & {
  watch(...keys: string[]): Promise<{
    multi(): Promise<void>;
    del(...keys: string[]): Promise<unknown>;
    mSet(values: Record<string, string>): Promise<unknown>;
    exec(): Promise<unknown[] | null>;
    unwatch(): Promise<unknown>;
  }>;
};

export async function cleanDeletedPost(
  store: PostCleanupStore,
  date: string,
  postId: string
): Promise<'cleaned' | 'busy'> {
  const postKeys = [
    redisKeys.postDate(postId),
    redisKeys.guide(postId),
    redisKeys.shares(postId),
  ];
  const dayPost = redisKeys.post(date);
  const participantsKey = redisKeys.participants(date);
  for (let attempt = 0; attempt < 8; attempt++) {
    const transaction = await store.watch(dayPost, participantsKey);
    if ((await store.get(dayPost)) !== postId) {
      await transaction.unwatch();
      await store.del(...postKeys);
      return 'cleaned';
    }

    const participants = await store.hKeys(participantsKey);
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
      ...participants.map((userId) => redisKeys.user(date, userId))
    );
    if ((await transaction.exec())?.length) {
      return 'cleaned';
    }
  }
  return 'busy';
}
