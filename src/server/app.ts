import { Hono } from 'hono';
import { createApi, type ApiDependencies } from './api.ts';
import { menu } from './menu.ts';
import { scheduler } from './scheduler.ts';
import { share } from './share.ts';
import { triggers } from './triggers.ts';

export function createApp(api?: ApiDependencies) {
  const app = new Hono();
  const internal = new Hono();

  internal.route('/cron', scheduler);
  internal.route('/menu', menu);
  internal.route('/triggers', triggers);

  app.route('/api', createApi(api));
  app.route('/api', share);
  app.route('/internal', internal);

  return app;
}
