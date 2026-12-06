import { serve } from '@hono/node-server';
import { getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';

const app = createApp();

serve({ fetch: app.fetch, port: getServerPort() }, ({ port }) =>
  console.info(`UNTRODDEN listening on port ${port}`)
);
