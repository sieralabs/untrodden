import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { samplePuzzle } from '../shared/puzzle.ts';
import { createApp } from './app.ts';

await test(
  'built server starts and serves the API stubs without Reddit context',
  { timeout: 10_000 },
  async (context) => {
    const entry = new URL('../../dist/server/index.cjs', import.meta.url);
    const server = spawn(process.execPath, [entry.pathname], {
      env: { ...process.env, WEBBIT_PORT: '0' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const lines = createInterface({ input: server.stdout });
    context.after(async () => {
      lines.close();
      if (server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
      }
    });

    let port: string | undefined;
    for await (const line of lines) {
      port = /^UNTRODDEN listening on port (\d+)$/.exec(line)?.[1];
      if (port) break;
    }
    assert.ok(port, 'The compiled server did not report a listening port');
    const base = `http://127.0.0.1:${port}`;
    const responses = [
      ['/api/today', 'GET', samplePuzzle],
      ['/api/lock', 'POST', { status: 'placeholder' }],
      [
        '/api/stats',
        'GET',
        {
          date: samplePuzzle.date,
          totalSolves: 0,
          pathCounts: {},
          cellCounts: Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]),
        },
      ],
    ] as const;

    for (const [path, method, expected] of responses) {
      const response = await fetch(`${base}${path}`, {
        method,
        signal: AbortSignal.timeout(3_000),
      });
      assert.equal(response.status, 200, path);
      assert.match(
        response.headers.get('content-type') ?? '',
        /^application\/json/
      );
      assert.deepEqual(await response.json(), expected, path);
    }
  }
);

await test('route exceptions return 500 without breaking later requests', async (context) => {
  const app = createApp();
  context.mock.method(console, 'error', () => {});
  app.get('/api/test-error', async () => {
    throw new Error('unexpected route failure');
  });

  const response = await app.request('/api/test-error');
  assert.equal(response.status, 500);
  assert.equal(await response.text(), 'Internal Server Error');
  assert.equal((await app.request('/api/today')).status, 200);
});

await test(
  'built client renders Start, Play, and Result',
  { timeout: 10_000 },
  async (context) => {
    const entry = new URL('../../dist/client/index.html', import.meta.url);
    const html = await readFile(entry, 'utf8');
    const dom = new JSDOM(html);
    const { document } = dom.window;
    const globals = {
      window: dom.window,
      document,
      Element: dom.window.Element,
      MutationObserver: dom.window.MutationObserver,
    };
    Object.assign(globalThis, globals);
    context.after(() => {
      dom.window.close();
      Reflect.deleteProperty(globalThis, 'window');
      Reflect.deleteProperty(globalThis, 'document');
      Reflect.deleteProperty(globalThis, 'Element');
      Reflect.deleteProperty(globalThis, 'MutationObserver');
    });

    const script = document.querySelector<HTMLScriptElement>(
      'script[type="module"][src]'
    );
    assert.ok(
      script,
      'The client entrypoint did not include a compiled script'
    );
    const src = script.getAttribute('src');
    assert.ok(src);
    await import(new URL(src.replace(/^\//, ''), entry).href);

    async function find<T extends Element>(selector: string): Promise<T> {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const element = document.querySelector<T>(selector);
        if (element) return element;
        await delay(20);
      }
      throw new Error(`Client did not render ${selector}`);
    }

    const start = await find<HTMLButtonElement>('.action');
    assert.equal(start.textContent, 'Start trail');
    assert.match(document.body.textContent ?? '', /Today’s target: 29/);
    start.click();

    const board = await find<HTMLElement>('.board');
    assert.equal(board.querySelectorAll('button').length, 25);
    assert.equal(document.querySelector('h2')?.textContent, 'Plot your trail');
    const firstCell = board.querySelector('button');
    assert.ok(firstCell);
    firstCell.click();
    await find('.cell[aria-pressed="true"]');
    assert.equal(document.querySelector('output')?.textContent, 'Trail sum: 1');

    const nextCell = board.querySelector('[data-cell="0,1"]');
    assert.ok(nextCell);
    let captured: number | undefined;
    board.setPointerCapture = (pointerId) => {
      captured = pointerId;
    };
    document.elementFromPoint = () => nextCell;
    const { PointerEvent } = dom.window;
    const pointer = { bubbles: true, pointerId: 1 };
    firstCell.dispatchEvent(new PointerEvent('pointerdown', pointer));
    assert.equal(captured, pointer.pointerId);
    board.dispatchEvent(new PointerEvent('pointermove', pointer));
    board.dispatchEvent(new PointerEvent('pointerup', pointer));
    await find('[data-cell="0,1"][aria-pressed="true"]');
    assert.equal(document.querySelector('output')?.textContent, 'Trail sum: 6');

    const preview = await find<HTMLButtonElement>('.action');
    assert.equal(preview.textContent, 'Preview result');
    preview.click();

    const result = await find('#result-title');
    assert.equal(result.textContent, 'Trail result');
    assert.match(document.body.textContent ?? '', /Sample result — not scored/);
    assert.equal(document.querySelectorAll('.heatmap span').length, 25);
  }
);
