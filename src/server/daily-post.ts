import { randomUUID } from 'node:crypto';
import { context, reddit, redis } from '@devvit/web/server';
import type { Comment, Post } from '@devvit/web/server';
import { generate } from '../shared/puzzle.ts';
import { trailRules } from '../shared/rules.ts';
import { cleanDeletedPost, type PostCleanupStore } from './post-cleanup.ts';
import { redisKeys } from './redis.ts';

const howTo =
  `Find the path nobody else took! ${trailRules.join(' ')} ` +
  'Any valid trail clears the day, but rarer trails score higher. The first player to find each route is credited as its discoverer.';

type PostId = Post['id'];
type Guide = { id: Comment['id']; pinned: boolean };
type PostStore = PostCleanupStore & Pick<typeof redis, 'set'>;

export async function getGuide(
  store: Pick<typeof redis, 'get'>,
  postId: string
) {
  const value = await store.get(redisKeys.guide(postId));
  return value ? (JSON.parse(value) as Guide) : undefined;
}

type PostOutcome =
  | { status: 'created' | 'existing'; postId: PostId }
  | { status: 'busy' | 'no-subreddit' };

export async function postToday(
  subredditName: string | undefined,
  {
    store = redis,
    client = reddit,
    now = () => new Date(),
  }: {
    store?: PostStore;
    client?: {
      submitCustomPost(
        options: Parameters<typeof reddit.submitCustomPost>[0]
      ): Promise<Pick<Post, 'id' | 'delete'>>;
      submitComment(
        options: Parameters<typeof reddit.submitComment>[0]
      ): Promise<Pick<Comment, 'id' | 'distinguish' | 'delete'>>;
      getCommentById(
        id: Comment['id']
      ): Promise<Pick<Comment, 'id' | 'distinguish'>>;
    };
    now?: () => Date;
  } = {}
): Promise<PostOutcome> {
  if (!subredditName) return { status: 'no-subreddit' };

  const time = now();
  const date = time.toISOString().slice(0, 10);
  const lease = redisKeys.postLease(date);
  const token = randomUUID();
  const acquired = await store.set(lease, token, {
    nx: true,
    expiration: new Date(time.getTime() + 120_000),
  });
  if (acquired !== 'OK') return { status: 'busy' };

  try {
    const dayPost = redisKeys.post(date);
    let storedPost = (await store.get(dayPost)) as PostId | undefined;
    if (storedPost && (await store.get(redisKeys.postDeleted(storedPost)))) {
      if ((await cleanDeletedPost(store, date, storedPost)) === 'busy')
        return { status: 'busy' };
      storedPost = (await store.get(dayPost)) as PostId | undefined;
    }
    let postId = storedPost;
    if (!postId) {
      await store.set(redisKeys.puzzle(date), JSON.stringify(generate(date)), {
        nx: true,
      });
      const post = await client.submitCustomPost({
        subredditName,
        title: `UNTRODDEN — Daily Trail for ${date}`,
        postData: { date },
        textFallback: { text: howTo },
      });
      postId = post.id;
      const deleted = redisKeys.postDeleted(postId);
      const registration = await store.watch(lease, deleted);
      const [owner, wasDeleted] = await Promise.all([
        store.get(lease),
        store.get(deleted),
      ]);
      if (owner !== token || wasDeleted) {
        await registration.unwatch();
        if (!wasDeleted) {
          console.warn(
            'Deleting an unregistered daily trail after losing its publishing lease.'
          );
          await post.delete();
        }
        return { status: 'busy' };
      }
      const postDate = redisKeys.postDate(postId);
      await registration.multi();
      await registration.mSet({
        [dayPost]: postId,
        [postDate]: date,
      });
      const registered = await registration.exec();
      if (registered?.[0] !== 'OK') {
        const [savedPost, savedDate, wasDeleted] = await store.mGet([
          dayPost,
          postDate,
          deleted,
        ]);
        if (wasDeleted) return { status: 'busy' };
        if (savedPost !== postId || savedDate !== date) {
          console.warn(
            'Deleting an unregistered daily trail after its publishing transaction did not commit.'
          );
          await post.delete();
          return { status: 'busy' };
        }
      }
    }

    const guideKey = redisKeys.guide(postId);
    const postDeleted = redisKeys.postDeleted(postId);
    const saveGuide = async (next: Guide, previousId?: Guide['id']) => {
      const deleted = redisKeys.commentDeleted(next.id);
      const transaction = await store.watch(
        lease, dayPost, guideKey, deleted, postDeleted
      );
      const [owner, currentPost, currentGuide, wasDeleted, removed] = await Promise.all([
        store.get(lease),
        store.get(dayPost),
        getGuide(store, postId),
        store.get(deleted),
        store.get(postDeleted),
      ]);
      if (
        owner !== token ||
        currentPost !== postId ||
        currentGuide?.id !== previousId ||
        wasDeleted ||
        removed
      ) {
        await transaction.unwatch();
        return false;
      }
      await transaction.multi();
      const nextValue = JSON.stringify(next);
      await transaction.mSet({ [guideKey]: nextValue });
      const saved = await transaction.exec();
      return saved?.[0] === 'OK' || (await store.get(guideKey)) === nextValue;
    };

    const guide = await getGuide(store, postId);
    if (!guide?.pinned) {
      let comment;
      if (guide) {
        comment = await client.getCommentById(guide.id);
      } else {
        const submitted = await client.submitComment({
          id: postId,
          text: howTo,
        });
        if (!(await saveGuide({ id: submitted.id, pinned: false }))) {
          if (!(await store.get(redisKeys.commentDeleted(submitted.id))))
            await submitted.delete();
          return { status: 'busy' };
        }
        comment = submitted;
      }
      await comment.distinguish(true);
      if (!(await saveGuide({ id: comment.id, pinned: true }, comment.id))) {
        return { status: 'busy' };
      }
    }

    if (await store.get(postDeleted)) return { status: 'busy' };
    return { status: storedPost ? 'existing' : 'created', postId };
  } finally {
    const transaction = await store.watch(lease);
    if ((await store.get(lease)) === token) {
      await transaction.multi();
      await transaction.del(lease);
      await transaction.exec();
    } else {
      await transaction.unwatch();
    }
  }
}

export const postTodayInContext = () => postToday(context.subredditName);
