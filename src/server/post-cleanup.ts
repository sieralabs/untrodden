import type { redis } from '@devvit/web/server';
import { dayMs } from '../shared/time.ts';
import { legacyHint, redisKeys } from './redis.ts';

export type PostCleanupStore = Pick<typeof redis, 'get' | 'mGet' | 'del' | 'hKeys'> & {
  watch(...keys: string[]): Promise<{
    multi(): Promise<void>;
    del(...keys: string[]): Promise<unknown>;
    mSet(values: Record<string, string>): Promise<unknown>;
    expire(key: string, seconds: number): Promise<unknown>;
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
      return 'cleaned';
    }

    const participants = new Set([
      ...(await store.hKeys(participantsKey)),
      ...(await store.hKeys(runParticipantsKey)),
    ]);
    const players = [...participants];
    const runKeys = players.map((userId) => redisKeys.run(date, userId));
    const hintKeys = players.map((userId) => redisKeys.hint(date, userId));
    const previous = players.length
      ? await store.mGet([...runKeys, ...hintKeys])
      : [];
    const migrated = Object.fromEntries(
      hintKeys.flatMap((key, index) => {
        const claim =
          !previous[players.length + index] && legacyHint(previous[index]);
        return claim ? [[key, claim]] : [];
      })
    );
    await transaction.multi();
    if (Object.keys(migrated).length) {
      await transaction.mSet(migrated);
      for (const key of Object.keys(migrated))
        await transaction.expire(key, (2 * dayMs) / 1000);
    }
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
      ...players.map((userId) => redisKeys.user(date, userId)),
      ...runKeys
    );
    if ((await transaction.exec())?.length) {
      return 'cleaned';
    }
  }
  return 'busy';
}
