import { Hono } from 'hono';

export const menu = new Hono();

menu.post('/post-today', (context) =>
  context.json({ showToast: 'Daily post creation is not implemented.' })
);
