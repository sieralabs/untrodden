import { Hono } from 'hono';
import { api } from './api.ts';
import { menu } from './menu.ts';
import { scheduler } from './scheduler.ts';
import { triggers } from './triggers.ts';

export function createApp() {
  const app = new Hono();
  const internal = new Hono();

  internal.route('/cron', scheduler);
  internal.route('/menu', menu);
  internal.route('/triggers', triggers);

  app.route('/api', api);
  app.route('/internal', internal);

  return app;
}
