import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './api.ts';
import { menu } from './menu.ts';
import { scheduler } from './scheduler.ts';
import { triggers } from './triggers.ts';

const app = new Hono();
const internal = new Hono();

internal.route('/cron', scheduler);
internal.route('/menu', menu);
internal.route('/triggers', triggers);

app.route('/api', api);
app.route('/internal', internal);

serve({ fetch: app.fetch, createServer, port: getServerPort() }, ({ port }) =>
  console.info(`UNTRODDEN listening on port ${port}`)
);
