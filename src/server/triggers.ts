import { Hono } from 'hono';

export const triggers = new Hono();

triggers.post('/on-post-delete', (context) => {
  console.info('Deleted post cleanup is not implemented.');
  return context.json({ status: 'placeholder' });
});

triggers.post('/on-comment-delete', (context) => {
  console.info('Deleted comment cleanup is not implemented.');
  return context.json({ status: 'placeholder' });
});
