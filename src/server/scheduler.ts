import { Hono } from 'hono';

export const scheduler = new Hono();

scheduler.post('/daily-post', (context) => {
  console.info('Daily post creation is not implemented.');
  return context.json({ status: 'placeholder' });
});
