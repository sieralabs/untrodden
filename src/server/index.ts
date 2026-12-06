import { getRequestListener } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';

const app = createApp();

const server = createServer(getRequestListener(app.fetch));
server.listen(getServerPort(), () => {
  const address = server.address();
  if (address && typeof address === 'object') {
    console.info(`UNTRODDEN listening on port ${address.port}`);
  }
});
