import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';

const app = createApp();

serve({ createServer, fetch: app.fetch, port: getServerPort() }, ({ port }) =>
  console.info(`UNTRODDEN listening on port ${port}`)
);
