import { getRequestListener } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';

const app = createApp();

const listener = getRequestListener(app.fetch);
const server = createServer(listener);
const [handleRequest] = server.listeners('request') as [typeof listener];
server.removeListener('request', handleRequest);
server.on('request', (request, response) => {
  if (!request.headers['devvit-subreddit']) {
    response.writeHead(400).end('Missing Reddit subreddit context.');
    return;
  }
  void handleRequest(request, response).catch(() => {
    if (response.headersSent) response.destroy();
    else response.writeHead(500).end('Internal Server Error');
  });
});
server.listen(getServerPort(), () => {
  const address = server.address();
  if (address && typeof address === 'object') {
    console.info(`UNTRODDEN listening on port ${address.port}`);
  }
});
