import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { generate } from '../shared/puzzle.ts';
import { createApp } from './app.ts';
import { createGameStore } from './redis.ts';
import { MemoryRedis } from './test-redis.ts';

await test(
  'built server starts and uses Reddit request context to reject anonymous locks',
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
    const withoutMetadata = await fetch(`${base}/api/today`, {
      signal: AbortSignal.timeout(3_000),
    });
    assert.equal(withoutMetadata.status, 400);

    const response = await fetch(`${base}/api/lock`, {
      method: 'POST',
      headers: { 'devvit-subreddit': 't5_smoke' },
      signal: AbortSignal.timeout(3_000),
    });
    assert.equal(response.status, 401);
    assert.match(
      response.headers.get('content-type') ?? '',
      /^application\/json/
    );
    assert.deepEqual(await response.json(), {
      error: 'Sign in to lock a trail.',
    });

    const share = await fetch(`${base}/api/share`, {
      method: 'POST',
      headers: { 'devvit-subreddit': 't5_test' },
      signal: AbortSignal.timeout(3_000),
    });
    assert.equal(share.status, 401);
  }
);

await test('route exceptions return 500 without breaking later requests', async (context) => {
  const app = createApp({
    store: createGameStore(new MemoryRedis()),
    player: async () => undefined,
    now: () => new Date('2026-12-06T12:00:00Z'),
  });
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
    const beforeMidnight = new Date('2026-12-06T23:59:59.000Z');
    context.mock.timers.enable({ apis: ['Date'], now: beforeMidnight });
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
    const daily = generate(new Date().toISOString().slice(0, 10));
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
    assert.equal(document.querySelector('time')?.textContent, daily.date);
    assert.match(
      document.body.textContent ?? '',
      new RegExp(`Today’s target: ${daily.target}`)
    );
    start.click();

    const board = await find<HTMLElement>('.board');
    assert.equal(board.querySelectorAll('button').length, 25);
    assert.deepEqual(
      Array.from(board.querySelectorAll('.cell span'), (cell) =>
        Number(cell.textContent)
      ),
      daily.grid.flat()
    );
    assert.equal(document.querySelector('h2')?.textContent, 'Plot your trail');
    assert.equal(
      document.querySelector('strong')?.textContent,
      String(daily.target)
    );
    const firstCell = board.querySelector('button');
    assert.ok(firstCell);
    firstCell.click();
    await find('.cell[aria-pressed="true"]');
    const [first, second, third] = daily.grid[0]!;
    assert.equal(
      document.querySelector('output')?.textContent,
      `Trail sum: ${first}`
    );

    const nextCell = board.querySelector('[data-cell="0,1"]');
    assert.ok(nextCell);
    const thirdCell = board.querySelector('[data-cell="0,2"]');
    assert.ok(thirdCell);
    [firstCell, nextCell, thirdCell].forEach((cell, index) => {
      cell.getBoundingClientRect = () =>
        new dom.window.DOMRect(index * 44, 0, 40, 40);
    });
    let captured: number | undefined;
    board.setPointerCapture = (pointerId) => {
      captured = pointerId;
    };
    const { PointerEvent } = dom.window;
    const pointer = { bubbles: true, pointerId: 1, clientX: 20, clientY: 20 };
    firstCell.dispatchEvent(new PointerEvent('pointerdown', pointer));
    assert.equal(captured, pointer.pointerId);
    const adjacent = { ...pointer, clientX: 64 };
    board.dispatchEvent(new PointerEvent('pointermove', adjacent));
    board.dispatchEvent(new PointerEvent('pointerup', adjacent));
    await find('[data-cell="0,1"][aria-pressed="true"]');
    assert.equal(
      document.querySelector('output')?.textContent,
      `Trail sum: ${first! + second!}`
    );

    firstCell.dispatchEvent(new PointerEvent('pointerdown', pointer));
    board.dispatchEvent(
      new PointerEvent('pointermove', { ...pointer, clientX: 108 })
    );
    board.dispatchEvent(
      new PointerEvent('pointerup', { ...pointer, clientX: 108 })
    );
    await find('[data-cell="0,2"][aria-pressed="true"]');
    assert.equal(nextCell.getAttribute('aria-pressed'), 'true');
    assert.equal(
      document.querySelector('output')?.textContent,
      `Trail sum: ${first! + second! + third!}`
    );

    board.querySelectorAll<HTMLElement>('[data-cell]').forEach((cell) => {
      const [row, col] = cell.dataset.cell!.split(',').map(Number);
      cell.getBoundingClientRect = () =>
        new dom.window.DOMRect(col! * 44, row! * 44, 40, 40);
    });
    firstCell.dispatchEvent(new PointerEvent('pointerdown', pointer));
    const endOfTurn = { ...pointer, clientX: 108, clientY: 108 };
    const batchedMove = Object.assign(
      new PointerEvent('pointermove', endOfTurn),
      {
        getCoalescedEvents: () => [
          new PointerEvent('pointermove', { ...pointer, clientX: 108 }),
          new PointerEvent('pointermove', endOfTurn),
        ],
      }
    );
    board.dispatchEvent(batchedMove);
    board.dispatchEvent(new PointerEvent('pointerup', endOfTurn));
    await find('[data-cell="2,2"][aria-pressed="true"]');
    assert.deepEqual(
      Array.from(board.querySelectorAll('.cell[aria-pressed="true"]'), (cell) =>
        cell.getAttribute('data-cell')
      ),
      ['0,0', '0,1', '0,2', '1,2', '2,2']
    );

    const preview = await find<HTMLButtonElement>('.action');
    assert.equal(preview.textContent, 'Preview result');
    preview.click();

    const result = await find('#result-title');
    assert.equal(result.textContent, 'Trail result');
    assert.match(document.body.textContent ?? '', /Sample result — not scored/);
    assert.equal(document.querySelectorAll('.heatmap span').length, 25);

    const back = await find<HTMLButtonElement>('.action');
    back.click();
    const newTrail = await find<HTMLButtonElement>('main > p + .action');
    assert.equal(newTrail.textContent, 'Start trail');
    context.mock.timers.setTime(beforeMidnight.getTime() + 1_000);
    const tomorrow = generate('2026-12-07');
    newTrail.click();
    await find('.board');
    assert.equal(document.querySelector('time')?.textContent, tomorrow.date);
    assert.equal(
      document.querySelector('strong')?.textContent,
      String(tomorrow.target)
    );
  }
);
