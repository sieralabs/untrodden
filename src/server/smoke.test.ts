import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { generate, pathKey } from '../shared/puzzle.ts';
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
  'built client uses API data, validates trails, retries failures and renders results',
  { timeout: 10_000 },
  async (context) => {
    context.mock.timers.enable({
      apis: ['Date'],
      now: new Date('2026-12-06T23:59:59Z'),
    });
    const entry = new URL('../../dist/client/index.html', import.meta.url);
    const dom = new JSDOM(await readFile(entry, 'utf8'));
    const { document } = dom.window;
    const postData: { date?: string } = { date: '2026-12-06' };
    const globals = {
      window: dom.window,
      document,
      Element: dom.window.Element,
      MutationObserver: dom.window.MutationObserver,
      location: new URL('https://untrodden.test/'),
      addEventListener: dom.window.addEventListener.bind(dom.window),
      devvit: { context: { postData } },
    };
    Object.assign(globalThis, globals);
    context.after(() => {
      dom.window.close();
      for (const key of Object.keys(globals))
        Reflect.deleteProperty(globalThis, key);
    });

    // A known valid perimeter trail makes submission assertions unambiguous.
    const daily = {
      ...generate('2026-12-06'),
      grid: Array.from({ length: 5 }, () => [1, 1, 1, 1, 1]),
      target: 9,
    };
    const solution = [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
      { row: 0, col: 3 },
      { row: 0, col: 4 },
      { row: 1, col: 4 },
      { row: 2, col: 4 },
      { row: 3, col: 4 },
      { row: 4, col: 4 },
    ];
    const key = solution.map(({ row, col }) => `${row},${col}`).join(';');
    const result = {
      date: daily.date,
      pathKey: key,
      rarityScore: 92,
      discoverer: 'alpine_scout',
      streak: 7,
      pathCount: 2,
      totalSolves: 25,
    };
    const stats = {
      date: daily.date,
      totalSolves: 25,
      pathCounts: { [key]: 2, 'another-path': 23 },
      cellCounts: daily.grid.map((row, r) =>
        row.map((_, c) => (r === 0 || c === 4 ? 25 : 0))
      ),
    };
    let todayRequests = 0;
    let lockRequests = 0;
    let startRequests = 0;
    let failStart = true;
    let savedHint = false;
    let statsRequests = 0;
    let servedDate = daily.date;
    let serverDateOverride: string | undefined;
    let expiredSubmission = false;
    let expiredTimer = false;
    let failNextToday = false;
    let loseTimerConfirmation = false;
    let readCommittedTimer = false;
    let signedOut = false;
    let timerRemoved = false;
    let finishOldStats: (response: Response) => void;
    let finishNewStats: (response: Response) => void;
    context.mock.method(
      globalThis,
      'fetch',
      async (url: string, init?: RequestInit) => {
        if (url === '/api/today') {
          todayRequests++;
          if (failNextToday) {
            failNextToday = false;
            throw new Error('Offline');
          }
          if (todayRequests === 1) throw new Error('Offline');
          servedDate =
            serverDateOverride ?? new Date().toISOString().slice(0, 10);
          return Response.json({
            ...daily,
            date: servedDate,
          });
        }
        if (url.startsWith('/api/run?date=')) {
          if (init?.method === 'POST') {
            startRequests++;
            if (signedOut)
              return Response.json(
                { error: 'Sign in to time your daily trail.' },
                { status: 401 }
              );
            if (expiredTimer)
              return Response.json(
                { error: 'The daily puzzle has changed.' },
                { status: 409 }
              );
            if (loseTimerConfirmation)
              return Response.json({}, { status: 503 });
            if (failStart) return Response.json({}, { status: 503 });
          }
          return Response.json({
            elapsedMs: init?.method === 'POST' || readCommittedTimer ? 0 : null,
            hinted: init?.method === 'POST' && savedHint,
            ...(savedHint ? { hintPath: pathKey(solution.slice(0, 2)) } : {}),
            result: null,
          });
        }
        if (url === '/api/hint') {
          assert.deepEqual(JSON.parse(String(init?.body)), {
            date: servedDate,
            path: solution.slice(0, 2),
          });
          return Response.json(solution[2]);
        }
        if (url === '/api/lock') {
          lockRequests++;
          assert.equal(init?.method, 'POST');
          assert.deepEqual(JSON.parse(String(init?.body)), {
            date: servedDate,
            path: solution,
          });
          if (timerRemoved)
            return Response.json(
              { error: 'Your timer is not ready. Please try again.' },
              { status: 425 }
            );
          if (expiredSubmission)
            return Response.json(
              { error: 'The daily puzzle has changed.' },
              { status: 409 }
            );
          // Keep the request in flight to verify duplicate submissions are suppressed.
          await delay(30);
          return lockRequests === 1
            ? Response.json(
                { error: 'Please retry your trail.' },
                { status: 503 }
              )
            : Response.json({
                ...result,
                date: new Date().toISOString().slice(0, 10),
              });
        }
        if (url === '/api/stats?date=2026-12-06') {
          statsRequests++;
          if (statsRequests === 4)
            return new Promise<Response>((resolve) => {
              finishOldStats = resolve;
            });
          if (statsRequests === 1) return Response.json({}, { status: 503 });
          return Response.json(
            statsRequests === 2
              ? stats
              : {
                  ...stats,
                  totalSolves: 0,
                  pathCounts: {},
                  cellCounts: daily.grid.map((row) => row.map(() => 0)),
                }
          );
        }
        if (url === '/api/stats?date=2026-12-07') {
          return new Promise<Response>((resolve) => {
            finishNewStats = resolve;
          });
        }
        if (url === '/api/archive?before=2026-12-06')
          return Response.json(['2026-12-05']);
        if (url === '/api/archive/2026-12-05')
          return Response.json({ ...daily, date: '2026-12-05' });
        if (url === '/api/leaderboard?date=2026-12-06')
          return Response.json({ entries: [], ownRank: null });
        throw new Error(`Unexpected request: ${url}`);
      }
    );
    const script = document.querySelector<HTMLScriptElement>(
      'script[type="module"][src]'
    );
    assert.ok(script?.src);
    await import(
      new URL(script.getAttribute('src')!.replace(/^\//, ''), entry).href
    );

    async function until(check: () => boolean) {
      for (let attempt = 0; attempt < 150; attempt++) {
        if (check()) return;
        await delay(10);
      }
      throw new Error(`Client condition not met: ${document.body.textContent}`);
    }
    const button = (text: string) =>
      Array.from(document.querySelectorAll('button')).find((item) =>
        item.textContent?.includes(text)
      )!;
    const cell = (row: number, col: number) =>
      document.querySelector<HTMLButtonElement>(`[data-cell="${row},${col}"]`)!;
    await until(() => !!button('Try again'));
    button('Try again').click();
    await until(() => !!button('Play'));
    assert.match(
      document.querySelector('.lede')?.textContent ?? '',
      /START to SUMMIT and add up to 9/
    );
    assert.equal(
      document.querySelector('time')?.getAttribute('datetime'),
      daily.date
    );
    assert.equal(
      document.querySelector('.expedition-ticket strong')?.textContent,
      '9'
    );
    button('Play').click();
    await until(() => !!document.querySelector('.board'));
    assert.equal(document.querySelectorAll('.cell').length, 25);
    assert.match(
      document.querySelector('#grid-help')?.textContent ?? '',
      /Tap START, then drag to SUMMIT/
    );
    assert.equal(cell(0, 0).dataset.awaitingStart, 'true');
    assert.equal(button('Lock trail').disabled, true);
    assert.equal(button('Hint').disabled, true);

    // Invalid starts and diagonals cannot enter the trail.
    cell(2, 2).click();
    await delay(10);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    cell(0, 0).click();
    await until(() => cell(0, 0).getAttribute('aria-pressed') === 'true');
    cell(1, 1).click();
    await delay(10);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 1);

    // Coalesced fast pointer input crosses intermediate cells in order.
    const board = document.querySelector<HTMLDivElement>('.board')!;
    let boardOffset = 0;
    board.querySelectorAll<HTMLButtonElement>('[data-cell]').forEach((item) => {
      const [r, c] = item.dataset.cell!.split(',').map(Number);
      item.getBoundingClientRect = () =>
        new dom.window.DOMRect(c! * 44, r! * 44 + boardOffset, 40, 40);
    });
    board.setPointerCapture = () => {};
    const pointer = { bubbles: true, pointerId: 1, clientX: 20, clientY: 20 };
    // Moves queued in one render must build on the pending trail, not stale props.
    cell(0, 0).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', pointer)
    );
    for (const clientX of [64, 108, 152]) {
      board.dispatchEvent(
        new dom.window.PointerEvent('pointermove', { ...pointer, clientX })
      );
    }
    await until(() => cell(0, 3).getAttribute('aria-pressed') === 'true');
    board.dispatchEvent(
      new dom.window.PointerEvent('pointerup', { ...pointer, clientX: 152 })
    );
    button('Reset trail').click();
    await until(
      () => document.querySelectorAll('[aria-pressed="true"]').length === 0
    );
    cell(0, 0).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', pointer)
    );
    board.dispatchEvent(
      new dom.window.PointerEvent('pointermove', { ...pointer, clientX: 108 })
    );
    await until(() => cell(0, 2).getAttribute('aria-pressed') === 'true');
    board.dispatchEvent(
      new dom.window.PointerEvent('pointerup', { ...pointer, clientX: 108 })
    );
    await delay(10);
    assert.equal(cell(0, 1).getAttribute('aria-pressed'), 'true');
    cell(0, 1).click();
    await until(() => cell(0, 2).getAttribute('aria-pressed') === 'false');
    button('Reset trail').click();
    await until(
      () => document.querySelectorAll('[aria-pressed="true"]').length === 0
    );

    // A coalesced overshoot, retrace and turn must retain the actual order.
    cell(0, 0).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', pointer)
    );
    await until(() => cell(0, 0).getAttribute('aria-pressed') === 'true');
    const turn = { ...pointer, clientX: 64, clientY: 64 };
    board.dispatchEvent(
      Object.assign(new dom.window.PointerEvent('pointermove', turn), {
        getCoalescedEvents: () => [
          new dom.window.PointerEvent('pointermove', {
            ...pointer,
            clientX: 108,
          }),
          new dom.window.PointerEvent('pointermove', {
            ...pointer,
            clientX: 64,
          }),
          new dom.window.PointerEvent('pointermove', turn),
        ],
      })
    );
    await until(() => cell(1, 1).getAttribute('aria-pressed') === 'true');
    assert.equal(cell(0, 2).getAttribute('aria-pressed'), 'false');
    board.dispatchEvent(new dom.window.PointerEvent('pointerup', turn));
    await delay(10);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 3);
    button('Reset trail').click();
    await until(
      () => document.querySelectorAll('[aria-pressed="true"]').length === 0
    );

    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    assert.equal(button('Lock trail').disabled, false);
    button('Lock trail').click();
    await until(() =>
      document.body.textContent!.includes('Your time wasn’t recorded')
    );
    assert.equal(lockRequests, 0);
    failStart = false;
    savedHint = true;
    const failedStartRequests = startRequests;
    button('Reset trail').click();
    await until(() => !document.querySelector('[aria-pressed="true"]'));

    cell(0, 0).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', pointer)
    );
    await until(() => cell(0, 0).getAttribute('aria-pressed') === 'true');
    await until(() => button('Hint used')?.disabled === true);
    savedHint = false;
    boardOffset = 44;
    const shifted = { ...pointer, clientX: 64, clientY: 64 };
    board.dispatchEvent(new dom.window.PointerEvent('pointermove', shifted));
    await until(() => cell(0, 1).getAttribute('aria-pressed') === 'true');
    board.dispatchEvent(new dom.window.PointerEvent('pointerup', shifted));
    assert.equal(cell(1, 1).getAttribute('aria-pressed'), 'false');
    boardOffset = 0;
    assert.equal(button('Replay hint').disabled, false);
    button('Replay hint').click();
    await until(() => cell(solution[2]!.row, solution[2]!.col).dataset.hinted === 'true');

    document.querySelector<HTMLAnchorElement>('.wordmark')!.click();
    await until(() => !!button('Archive'));
    button('Archive').click();
    await until(() => !!document.querySelector('.archive-day'));
    document.querySelector<HTMLButtonElement>('.archive-day')!.click();
    await until(() => !!button('Finish practice'));
    cell(0, 0).click();
    await until(() => cell(0, 0).getAttribute('aria-pressed') === 'true');
    button('Back to archive').click();
    await until(() => !!document.querySelector('#archive-title'));
    document.querySelector<HTMLAnchorElement>('.wordmark')!.click();
    await until(() => !!button('Play'));
    button('Play').click();
    await until(() => !!button('Lock trail'));
    assert.equal(cell(0, 1).getAttribute('aria-pressed'), 'true');
    assert.equal(startRequests, failedStartRequests + 1);
    for (const { row, col } of solution.slice(2)) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    // A pointer captured before submission must not edit the locked draft.
    const resumedBoard = document.querySelector<HTMLDivElement>('.board')!;
    cell(4, 4).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', {
        ...pointer,
        clientX: 196,
        clientY: 196,
      })
    );
    button('Lock trail').click();
    await until(() => !!button('Locking'));
    resumedBoard.dispatchEvent(new dom.window.PointerEvent('pointermove', pointer));
    resumedBoard.dispatchEvent(new dom.window.PointerEvent('pointerup', pointer));
    button('Locking').click();
    await until(() => !!document.querySelector('[role="alert"]'));
    assert.equal(lockRequests, 1);
    assert.match(
      document.querySelector('[role="alert"]')?.textContent ?? '',
      /Please retry/
    );
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 9);
    button('Lock trail').click();
    await until(() => !!document.querySelector('#result-title'));
    assert.match(
      document.querySelector('.rarity-score')?.textContent ?? '',
      /92/
    );
    assert.match(
      document.querySelector('.result-details')?.textContent ?? '',
      /alpine_scout/
    );
    assert.match(
      document.querySelector('.result-details')?.textContent ?? '',
      /7 days/
    );
    assert.match(
      document.querySelector('.result-details')?.textContent ?? '',
      /8.0%/
    );
    await until(() =>
      document.body.textContent!.includes('Your result is safe')
    );
    assert.ok(document.querySelector('#result-title'));
    button('Refresh').click();
    await until(() => document.querySelectorAll('.heat-cell').length === 25);
    assert.equal(
      document.querySelectorAll('.heat-cell[data-own="true"]').length,
      9
    );
    assert.equal(
      document.querySelectorAll('.heat-cell[data-level="4"]').length,
      9
    );
    assert.match(
      document.querySelector('.community-count')?.textContent ?? '',
      /25/
    );
    button('Refresh').click();
    await until(() => document.body.textContent!.includes('still untouched'));
    assert.equal(
      document.querySelectorAll('.heat-cell[data-level="0"]').length,
      25
    );

    const previousRequests = [
      todayRequests,
      startRequests,
      lockRequests,
      statsRequests,
    ];
    const previousHeatmap = document.querySelector('.heatmap')?.innerHTML;
    button('Practice today').click();
    await until(() => !!button('Finish practice'));
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    assert.equal(button('Hint'), undefined);
    // A non-START press must not start a drag by passing over START.
    cell(0, 1).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', {
        ...pointer,
        clientX: 64,
      })
    );
    document.body.dispatchEvent(
      new dom.window.PointerEvent('pointermove', pointer)
    );
    document.body.dispatchEvent(
      new dom.window.PointerEvent('pointerup', pointer)
    );
    await delay(10);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    // Capture can be lost while the same pointer still moves inside the webview.
    const practiceBoard = document.querySelector<HTMLDivElement>('.board')!;
    practiceBoard.setPointerCapture = () => {};
    practiceBoard
      .querySelectorAll<HTMLButtonElement>('[data-cell]')
      .forEach((item) => {
        const [r, c] = item.dataset.cell!.split(',').map(Number);
        item.getBoundingClientRect = () =>
          new dom.window.DOMRect(c! * 44, r! * 44, 40, 40);
      });
    cell(0, 0).dispatchEvent(
      new dom.window.PointerEvent('pointerdown', pointer)
    );
    await until(() => cell(0, 0).getAttribute('aria-pressed') === 'true');
    practiceBoard.dispatchEvent(
      new dom.window.PointerEvent('lostpointercapture', pointer)
    );
    const adjacentMove = { ...pointer, clientX: 64 };
    document.body.dispatchEvent(
      new dom.window.PointerEvent('pointermove', adjacentMove)
    );
    await until(() => cell(0, 1).getAttribute('aria-pressed') === 'true');
    document.body.dispatchEvent(
      new dom.window.PointerEvent('pointerup', adjacentMove)
    );
    for (const { row, col } of solution.slice(2)) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    button('Finish practice').click();
    await until(() => document.body.textContent!.includes('Practice complete'));
    assert.equal(
      document.querySelectorAll('.practice-recap [data-selected="true"]')
        .length,
      9
    );
    assert.match(
      document.querySelector('.practice-recap')!.textContent!,
      /Sum \/ target9 \/ 9Time\d{2}:\d{2}HintNot used/
    );
    button('Practice again').click();
    await until(() => !!button('Finish practice'));
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    button('Back to result').click();
    await until(() => !!document.querySelector('#result-title'));
    assert.match(
      document.querySelector('.rarity-score')?.textContent ?? '',
      /92/
    );
    assert.match(
      document.querySelector('.result-details')?.textContent ?? '',
      /7 days/
    );
    assert.equal(
      document.querySelector('.heatmap')?.innerHTML,
      previousHeatmap
    );
    const goHome = () => {
      const home = button('← Home');
      assert.ok(home.closest('.view-actions'));
      assert.doesNotMatch(
        document.querySelector('.masthead')!.textContent!,
        /← Home/
      );
      home.click();
    };
    assert.deepEqual(
      Array.from(
        document.querySelectorAll('.community .view-actions button'),
        (item) => item.textContent
      ),
      ['← Home', 'Rankings', 'Refresh ↻']
    );
    goHome();
    await until(() => !!button('Practice today'));
    assert.match(
      document.querySelector('.lede')?.textContent ?? '',
      /Today’s trail is done — score 92\/100. Next trail in/
    );
    button('Practice today').click();
    await until(() => !!button('Finish practice'));
    assert.equal(button('Lock trail'), undefined);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    button('Back to daily trail').click();
    await until(() => !!button('See result'));
    button('See result').click();
    await until(() => !!document.querySelector('#result-title'));
    assert.deepEqual(
      [todayRequests, startRequests, lockRequests, statsRequests],
      previousRequests
    );
    button('Rankings').click();
    await until(() => !!document.querySelector('#leaderboard-title'));
    button('Back to result').click();
    await until(() => !!document.querySelector('#result-title'));
    button('Rankings').click();
    await until(() => !!document.querySelector('#leaderboard-title'));
    goHome();
    await until(() => !!button('Practice today'));
    button('Archive').click();
    await until(() => !!document.querySelector('#archive-title'));
    goHome();
    await until(() => !!button('See result'));
    button('See result').click();
    await until(() => !!document.querySelector('#result-title'));

    // A return after UTC midnight loads the next puzzle and clears yesterday's result.
    button('Refresh').click();
    await until(() => !!finishOldStats);
    document.querySelector<HTMLAnchorElement>('.wordmark')!.click();
    await until(() => !!button('See result'));
    context.mock.timers.setTime(new Date('2026-12-07T00:00:00Z').getTime());
    // Unscoped local access can advance days; a dated Reddit post cannot.
    delete postData.date;
    button('See result').click();
    await until(() => !!document.querySelector('.board'));
    assert.equal(
      document.querySelector('time')?.getAttribute('datetime'),
      '2026-12-07'
    );
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    assert.equal(lockRequests, 2);
    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    button('Lock trail').click();
    await until(() => !!finishNewStats);
    finishOldStats!(Response.json(stats));
    await delay(20);
    assert.equal(document.querySelectorAll('.heat-cell').length, 0);
    assert.equal(button('Refreshing').disabled, true);
    finishNewStats!(
      Response.json({
        ...stats,
        date: '2026-12-07',
        totalSolves: 0,
        pathCounts: {},
        cellCounts: daily.grid.map((row) => row.map(() => 0)),
      })
    );
    await until(() => document.body.textContent!.includes('still untouched'));
    assert.equal(
      document.querySelectorAll('.heat-cell[data-level="0"]').length,
      25
    );
    // A server-side date refusal recovers even if the local clock is behind.
    document.querySelector<HTMLAnchorElement>('.wordmark')!.click();
    await until(() => !!button('See result'));
    context.mock.timers.setTime(new Date('2026-12-08T00:00:00Z').getTime());
    button('See result').click();
    await until(() => !!document.querySelector('.board'));
    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    serverDateOverride = '2026-12-09';
    expiredSubmission = true;
    failNextToday = true;
    button('Lock trail').click();
    await until(() => !!button('Try again'));
    assert.equal(document.querySelector('.board'), null);
    assert.equal(button('Lock trail'), undefined);
    button('Try again').click();
    await until(
      () =>
        document.querySelector('time')?.getAttribute('datetime') ===
        '2026-12-09'
    );
    assert.ok(document.querySelector('.board'));
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);

    // The first move on an expired board follows the same recovery without locking.
    expiredTimer = true;
    serverDateOverride = '2026-12-10';
    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    const locksBeforeTimerRollover = lockRequests;
    button('Lock trail').click();
    await until(
      () =>
        document.querySelector('time')?.getAttribute('datetime') ===
        '2026-12-10'
    );
    assert.equal(lockRequests, locksBeforeTimerRollover);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);

    // A lock refusal on a dated post closes it instead of swapping its trail.
    expiredTimer = false;
    postData.date = '2026-12-10';
    signedOut = true;
    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    button('Lock trail').click();
    await until(() => document.body.textContent!.includes('Sign in to lock a trail.'));
    assert.equal(lockRequests, locksBeforeTimerRollover);
    signedOut = false;
    button('Reset trail').click();
    await until(() => !document.querySelector('[aria-pressed="true"]'));

    // Cleanup can delete a timer after the client has recorded its start.
    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    timerRemoved = true;
    button('Lock trail').click();
    await until(() => document.body.textContent!.includes('Your timer is not ready.'));
    assert.equal(lockRequests, locksBeforeTimerRollover + 1);
    button('Lock trail').click();
    await until(() => document.body.textContent!.includes('Your time wasn’t recorded'));
    assert.equal(lockRequests, locksBeforeTimerRollover + 1);
    button('Reset trail').click();
    await until(() => !document.querySelector('[aria-pressed="true"]'));
    timerRemoved = false;
    const startsBeforeResetRetry = startRequests;
    loseTimerConfirmation = true;
    for (const { row, col } of solution) {
      cell(row, col).click();
      await until(() => cell(row, col).getAttribute('aria-pressed') === 'true');
    }
    button('Lock trail').click();
    await until(() =>
      document.body.textContent!.includes('Your time wasn’t recorded')
    );
    assert.equal(startRequests, startsBeforeResetRetry + 1);
    assert.equal(lockRequests, locksBeforeTimerRollover + 1);
    assert.equal(
      document.querySelectorAll('[aria-pressed="true"]').length,
      solution.length
    );
    readCommittedTimer = true;
    serverDateOverride = '2026-12-11';
    failNextToday = true;
    button('Lock trail').click();
    await until(() => !!button('Try again'));
    assert.equal(document.querySelector('.board'), null);
    assert.equal(button('Lock trail'), undefined);
    button('Try again').click();
    await until(() => !!document.querySelector('#closed-title'));
    assert.match(
      document.querySelector('#closed-title')?.textContent ?? '',
      /2026-12-10/
    );
    assert.equal(
      document.querySelector('time')?.getAttribute('datetime'),
      postData.date
    );
    assert.equal(document.querySelector('.board'), null);
    assert.equal(button('Play'), undefined);
    assert.equal(button('Lock trail'), undefined);
    assert.equal(lockRequests, 6);
  }
);
