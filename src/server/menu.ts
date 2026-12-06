import { Hono } from 'hono';
import { postTodayInContext } from './daily-post.ts';

export function createMenu(postToday = postTodayInContext) {
  return new Hono().post('/post-today', async (context) => {
    const outcome = await postToday();
    if (outcome.status === 'busy') {
      return context.json({
        showToast: "Today's trail is being posted. Try again shortly.",
      });
    }
    if ('postId' in outcome) {
      return context.json({
        showToast:
          outcome.status === 'created'
            ? 'Daily trail posted.'
            : "Today's trail is already posted.",
        navigateTo: `https://www.reddit.com/comments/${outcome.postId.slice(3)}`,
      });
    }
    return context.json({ showToast: "Couldn't identify the subreddit." });
  });
}

export const menu = createMenu();
