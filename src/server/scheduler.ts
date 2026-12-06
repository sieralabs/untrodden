import { Hono } from 'hono';
import { postTodayInContext } from './daily-post.ts';

export function createScheduler(postToday = postTodayInContext) {
  return new Hono().post('/daily-post', async (context) => {
    const outcome = await postToday();
    return context.json(outcome, outcome.status === 'no-subreddit' ? 400 : 200);
  });
}

export const scheduler = createScheduler();
