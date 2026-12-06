import { useEffect, useRef, useState } from 'react';
import { context } from '@devvit/web/client';
import { pathKey, validatePath } from '../shared/puzzle.ts';
import { trailRules } from '../shared/rules.ts';
import { formatDuration } from '../shared/time.ts';
import type { Cell, DailyRun, DayStats, LockResult, Puzzle } from '../shared/types.ts';
import {
  ApiError,
  getHint,
  getPractice,
  getRun,
  getStats,
  getToday,
  lockTrail,
  startRun,
} from './api.ts';
import { Grid } from './Grid.tsx';
import { ResultCard } from './ResultCard.tsx';
import { Heatmap } from './Heatmap.tsx';
import { TrailArt } from './TrailArt.tsx';
import { TrailThumbnail } from './TrailThumbnail.tsx';
import { Archive, Rankings, TrailClock } from './TrailViews.tsx';

type Screen =
  'start' | 'play' | 'result' | 'archive' | 'leaderboard' | 'practice-result';
type PracticeReturn = 'start' | 'result' | 'archive';
type TimerStart = 'recorded' | 'failed' | 'day_changed' | 'signed_out' | ApiError;

export function App() {
  const postDate =
    typeof context?.postData?.date === 'string'
      ? context.postData.date
      : undefined;
  const [screen, setScreen] = useState<Screen>('start');
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [dailyPath, setDailyPath] = useState<readonly Cell[]>([]);
  const [practicePath, setPracticePath] = useState<readonly Cell[]>([]);
  const [result, setResult] = useState<LockResult | null>(null);
  const [stats, setStats] = useState<DayStats | null>(null);
  const [error, setError] = useState('');
  const [statsError, setStatsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [locking, setLocking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [practice, setPractice] = useState<Puzzle | null>(null);
  const [practiceReturn, setPracticeReturn] =
    useState<PracticeReturn>('archive');
  const [practiceTime, setPracticeTime] = useState(0);
  const [practiceStart, setPracticeStart] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [timerError, setTimerError] = useState('');
  const [hintUsed, setHintUsed] = useState(false);
  const [hintPath, setHintPath] = useState<string | null>(null);
  const [hint, setHint] = useState<Cell | null>(null);
  const [hintError, setHintError] = useState('');
  const [hinting, setHinting] = useState(false);
  const [rankReturn, setRankReturn] = useState<'start' | 'result'>('start');
  const startRequest = useRef<Promise<TimerStart> | null>(null);
  const startFailed = useRef(false);
  const submitting = useRef(false);
  const statsRequest = useRef(0);
  const archiveRequest = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  async function loadToday() {
    setLoading(true);
    setError('');
    try {
      setPuzzle(await getToday());
    } catch {
      setError(
        'We couldn’t load today’s trail. Check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    void getToday().then(
      (daily) => {
        if (active) {
          setPuzzle(daily);
          setLoading(false);
        }
      },
      () => {
        if (active) {
          setError(
            'We couldn’t load today’s trail. Check your connection and try again.'
          );
          setLoading(false);
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    heading.current?.focus();
  }, [screen]);

  const dailyDate = puzzle?.date;
  useEffect(() => {
    if (!dailyDate || (postDate && postDate !== dailyDate)) return;
    let active = true;
    void getRun(dailyDate)
      .then((run) => {
        if (!active) return;
        if (run.elapsedMs !== null)
          setStartedAt((previous) => previous ?? Date.now() - run.elapsedMs!);
        rememberHint(run);
        if (run.result) {
          setResult(run.result);
          void refreshStats(dailyDate);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dailyDate, postDate]);

  function rememberHint(run: DailyRun) {
    if (run.hinted) setHintUsed(true);
    if (run.hintPath !== undefined) setHintPath(run.hintPath);
  }

  async function refreshStats(date: string) {
    const request = ++statsRequest.current;
    setRefreshing(true);
    setStatsError('');
    try {
      const next = await getStats(date);
      if (request !== statsRequest.current) return;
      if (next.date !== date) throw new Error('Different day');
      setStats(next);
    } catch {
      if (request === statsRequest.current) {
        setStatsError(
          'Community trails couldn’t be loaded. Your result is safe.'
        );
      }
    } finally {
      if (request === statsRequest.current) setRefreshing(false);
    }
  }

  async function lock() {
    if (!board || !validatePath(board, path) || submitting.current) return;
    if (practice) {
      setPracticeTime(practiceStart === null ? 0 : Date.now() - practiceStart);
      setScreen('practice-result');
      return;
    }
    if (!puzzle || hinting) return;
    submitting.current = true;
    setLocking(true);
    setError('');
    setTimerError('');
    try {
      const timer = startRequest.current
        ? await startRequest.current
        : startedAt === null ? 'failed' : 'recorded';
      if (timer instanceof ApiError) throw timer;
      if (timer === 'day_changed') {
        await beginTrail(true);
        return;
      }
      if (timer === 'signed_out') {
        setTimerError('Sign in to lock a trail.');
        return;
      }
      if (timer === 'failed') {
        const run = await getRun(puzzle.date).catch((cause) => {
          if (cause instanceof ApiError && cause.status === 409) throw cause;
          return null;
        });
        if (run) rememberHint(run);
        if (run?.elapsedMs == null) {
          setTimerError(
            'Your time wasn’t recorded. Retry locking or reset your trail.'
          );
          return;
        }
        setStartedAt(Date.now() - run.elapsedMs);
        startRequest.current = Promise.resolve('recorded');
        startFailed.current = false;
      }
      const locked = await lockTrail(puzzle.date, path);
      if (
        locked.date !== puzzle.date ||
        typeof locked.rarityScore !== 'number' ||
        !locked.pathKey
      ) {
        throw new Error('Your trail could not be confirmed. Please try again.');
      }
      setResult(locked);
      setScreen('result');
      void refreshStats(locked.date);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        await beginTrail(true);
        return;
      }
      if (cause instanceof ApiError && cause.status === 410) {
        setTimerError(cause.message);
        return;
      }
      if (cause instanceof ApiError && cause.status === 425) {
        startRequest.current = Promise.resolve('failed');
        startFailed.current = true;
        setTimerError('Your timer is not ready. Retry locking or reset your trail.');
        return;
      }
      setError(
        cause instanceof Error
          ? cause.message
          : 'Your trail couldn’t be locked. Please try again.'
      );
    } finally {
      submitting.current = false;
      setLocking(false);
    }
  }

  const board = practice ?? puzzle;
  const path = practice ? practicePath : dailyPath;
  const valid = board ? validatePath(board, path) : false;
  const canReplayHint = hintPath !== null && hintPath === pathKey(path);

  function changePath(next: readonly Cell[]) {
    if (practice) {
      setPracticePath(next);
      if (next.length) setPracticeStart((time) => time ?? Date.now());
      return;
    }
    setDailyPath(next);
    setHint(null);
    setHintError('');
    if (!next.length) {
      if (startFailed.current) {
        startFailed.current = false;
        startRequest.current = null;
        setStartedAt(null);
        setTimerError('');
      }
      return;
    }
    if (puzzle && startedAt === null && !startRequest.current) {
      setStartedAt(Date.now());
      const request = startRun(puzzle.date)
        .catch((cause) => {
          if (
            cause instanceof ApiError &&
            (cause.status === 409 || cause.status === 401 || cause.status === 410)
          )
            throw cause;
          return getRun(puzzle.date);
        })
        .then((run): TimerStart => {
          if (startRequest.current === request) rememberHint(run);
          if (run.elapsedMs === null) return 'failed';
          if (startRequest.current === request)
            setStartedAt(Date.now() - run.elapsedMs);
          return 'recorded';
        })
        .catch((cause): TimerStart => {
          if (cause instanceof ApiError) {
            if (cause.status === 409) return 'day_changed';
            if (cause.status === 401) return 'signed_out';
            if (cause.status === 410) return cause;
          }
          return 'failed';
        })
        .then((status) => {
          if (startRequest.current === request)
            startFailed.current = status === 'failed' || status === 'signed_out';
          return status;
        });
      startRequest.current = request;
    }
  }

  async function requestHint() {
    if (!puzzle || practice || (hintUsed && !canReplayHint) || hinting || valid || !path.length)
      return;
    setHinting(true);
    setHintError('');
    try {
      setHint(await getHint(puzzle.date, path));
      setHintUsed(true);
      setHintPath(pathKey(path));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        setHintUsed(true);
      }
      setHintError(
        cause instanceof Error ? cause.message : 'Could not load a hint.'
      );
    } finally {
      setHinting(false);
    }
  }

  function beginPractice(selected: Puzzle, from: PracticeReturn) {
    setPractice(selected);
    setPracticeReturn(from);
    setPracticeStart(null);
    setPracticePath([]);
    setError('');
    setScreen('play');
  }

  function leavePractice() {
    setPractice(null);
    setPracticePath([]);
    setScreen(practiceReturn);
  }

  async function openArchivedPractice(date: string) {
    const request = ++archiveRequest.current;
    const selected = await getPractice(date);
    if (request === archiveRequest.current) beginPractice(selected, 'archive');
  }

  const practiceBackLabel =
    practiceReturn === 'archive'
      ? 'Back to archive'
      : practiceReturn === 'result'
        ? 'Back to result'
        : 'Back to daily trail';

  function openRankings(from: 'start' | 'result') {
    setRankReturn(from);
    setScreen('leaderboard');
  }

  function resetDailyTrail() {
    statsRequest.current++;
    setRefreshing(false);
    setStatsError('');
    setDailyPath([]);
    setStartedAt(null);
    startRequest.current = null;
    startFailed.current = false;
    setTimerError('');
    setHintUsed(false);
    setHintPath(null);
    setHint(null);
    setHintError('');
    setResult(null);
    setStats(null);
  }

  async function beginTrail(forceReload = false) {
    if (forceReload || puzzle?.date !== new Date().toISOString().slice(0, 10)) {
      setLoading(true);
      setError('');
      if (forceReload) {
        resetDailyTrail();
        setPuzzle(null);
      }
      try {
        const daily = await getToday();
        if (!forceReload) resetDailyTrail();
        setPuzzle(daily);
        setScreen('play');
      } catch {
        setError(
          'A new day is here, but its trail couldn’t load. Please try again.'
        );
      } finally {
        setLoading(false);
      }
      return;
    }
    setError('');
    setScreen(result ? 'result' : 'play');
  }

  function goHome() {
    if (locking || hinting) return;
    archiveRequest.current++;
    setError('');
    if (practice) {
      setPractice(null);
      setPracticePath([]);
    }
    setScreen('start');
  }

  return (
    <main className={`trail screen-${screen}`}>
      <header className="masthead">
        <a
          className="wordmark"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            goHome();
          }}
          aria-label="UNTRODDEN home"
        >
          <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
            <path
              d="m2 23 9-17 5 9 3-5 7 13H2Z"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path d="m9 19 2-4 5 8" stroke="currentColor" strokeWidth="2" />
          </svg>
          UNTRODDEN
        </a>
        <span className="edition">A DAILY PATH PUZZLE</span>
      </header>
      <div className="dayline">
        <span>
          <span className="status-dot" />{' '}
          {practice ? 'PRACTICE TRAIL' : 'DAILY EXPEDITION'}
        </span>
        {puzzle && (
          <time dateTime={practice?.date ?? postDate ?? puzzle.date}>
            {practice?.date ?? postDate ?? puzzle.date} · UTC
          </time>
        )}
      </div>
      {loading ? (
        <section className="loading-state" aria-live="polite">
          <p className="eyebrow">Charting the day</p>
          <h1>Finding your trail…</h1>
        </section>
      ) : !puzzle ? (
        <section className="loading-state">
          <h1>The trail will be here.</h1>
          <p role="alert">{error}</p>
          <button className="action" onClick={() => void loadToday()}>
            Try again <span aria-hidden="true">↗</span>
          </button>
        </section>
      ) : screen === 'archive' ? (
        <Archive
          today={puzzle.date}
          onHome={goHome}
          onSelect={openArchivedPractice}
        />
      ) : screen === 'leaderboard' ? (
        <Rankings
          date={result?.date ?? puzzle.date}
          onHome={goHome}
          onResult={
            rankReturn === 'result' ? () => setScreen('result') : undefined
          }
        />
      ) : screen === 'practice-result' && practice ? (
        <section className="secondary-view practice-result">
          <p className="eyebrow">Practice complete</p>
          <h1 ref={heading} tabIndex={-1}>
            Summit reached!
          </h1>
          <div className="practice-recap">
            <dl className="result-details">
              <div>
                <dt>Sum / target</dt>
                <dd>
                  {path.reduce(
                    (sum, { row, col }) => sum + practice.grid[row]![col]!,
                    0
                  )}
                  {' / '}
                  {practice.target}
                </dd>
              </div>
              <div>
                <dt>Time</dt>
                <dd>{formatDuration(practiceTime)}</dd>
              </div>
              <div>
                <dt>Hint</dt>
                <dd>Not used</dd>
              </div>
            </dl>
            <TrailThumbnail
              puzzle={practice}
              pathKey={pathKey(path)}
              label="Your practice path from start to summit"
            />
          </div>
          <p>Practice trails don’t count toward your streak or rank.</p>
          <button
            className="action"
            onClick={() => beginPractice(practice, practiceReturn)}
          >
            Practice again
          </button>
          <div className="view-actions">
            <button className="text-button" onClick={goHome}>
              ← Home
            </button>
            {practiceReturn !== 'start' && (
              <button className="text-button" onClick={leavePractice}>
                {practiceBackLabel}
              </button>
            )}
          </div>
        </section>
      ) : !practice && postDate && postDate !== puzzle.date ? (
        <section className="loading-state" aria-labelledby="closed-title">
          <p className="eyebrow">Daily trail closed</p>
          <h1 id="closed-title" ref={heading} tabIndex={-1}>
            This trail belongs to {postDate}.
          </h1>
          <p>
            Each post holds one UTC day’s trail. Open today’s UNTRODDEN post to
            play the current puzzle.
          </p>
          <button className="text-button" onClick={() => setScreen('archive')}>
            Trail archive
          </button>
        </section>
      ) : screen === 'start' ? (
        <section className="start-content">
          <div className="intro">
            <p className="eyebrow">Leave the ordinary behind</p>
            <h1 ref={heading} tabIndex={-1}>
              Find the path
              <br />
              nobody else took<span className="rust">.</span>
            </h1>
            <p className="lede">
              {result ? (
                <>
                  Today’s trail is done — score {Math.round(result.rarityScore)}
                  /100. <TrailClock start={null} date={result.date} />
                </>
              ) : (
                <>Go from START to SUMMIT and add up to {puzzle.target}.</>
              )}
            </p>
          </div>
          <div className="start-actions">
            <button className="action" onClick={() => void beginTrail()}>
              {result ? 'See result' : 'Play'}
              <span aria-hidden="true">↗</span>
            </button>
            <button
              className="text-button"
              onClick={() => setScreen('archive')}
            >
              Archive
            </button>
            <button
              className="text-button"
              onClick={() => openRankings('start')}
            >
              Rankings
            </button>
          </div>
          {result ? (
            <button
              className="text-button"
              onClick={() => beginPractice(puzzle, 'start')}
            >
              Practice today
            </button>
          ) : (
            <TrailArt />
          )}
          <div className="expedition-ticket">
            <div>
              <span className="eyebrow">Today’s target</span>
              <strong>{puzzle.target}</strong>
            </div>
            <div className="ticket-copy">
              A 5 × 5 landscape.
              <br />
              Your own way to the summit.
            </div>
          </div>
          <section className="how-to" aria-labelledby="how-to-title">
            <h2 className="eyebrow" id="how-to-title">
              How to play
            </h2>
            <ol className="field-notes">
              {trailRules.map((rule, index) => (
                <li key={rule}>
                  <b aria-hidden="true">0{index + 1}</b>
                  <span>{rule}</span>
                </li>
              ))}
            </ol>
          </section>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>
      ) : screen === 'play' && board ? (
        <section className="play-content">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Make your own way</p>
              <h1 ref={heading} tabIndex={-1}>
                Plot your trail<span className="rust">.</span>
              </h1>
            </div>
            {practice ? (
              <button className="text-button" onClick={leavePractice}>
                {practiceBackLabel}
              </button>
            ) : (
              <span className="map-label">
                5 × 5<br />
                FIELD MAP
              </span>
            )}
          </div>
          <Grid
            puzzle={board}
            path={path}
            onChange={changePath}
            disabled={locking || hinting}
            toolbar={
              <>
                <TrailClock start={practice ? practiceStart : startedAt} />
                {!practice && (
                  <button
                    className="text-button"
                    disabled={
                      locking || hinting || (hintUsed && !canReplayHint) || valid || !path.length
                    }
                    onClick={() => void requestHint()}
                  >
                    {hinting
                      ? 'Checking…'
                      : canReplayHint
                        ? 'Replay hint'
                        : hintUsed ? 'Hint used' : 'Hint'}
                  </button>
                )}
              </>
            }
            hint={practice ? null : hint}
            hintError={practice ? '' : hintError}
            notice={practice ? '' : timerError}
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button
            className="action"
            disabled={!valid || locking || hinting}
            onClick={() => void lock()}
          >
            {practice
              ? 'Finish practice'
              : locking
                ? 'Locking your trail…'
                : 'Lock trail'}
            <span aria-hidden="true">↗</span>
          </button>
          <p className="footnote">
            One trail per day. Lock it when it feels like yours.
          </p>
        </section>
      ) : result ? (
        <section className="result-content">
          <h1 className="sr-only" ref={heading} tabIndex={-1}>
            Your trail result
          </h1>
          <ResultCard
            result={result}
            puzzle={puzzle}
            postId={context?.postId}
            onPractice={() => beginPractice(puzzle, 'result')}
          />
          <section className="community" aria-labelledby="community-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">
                  <TrailClock start={null} date={result.date} />
                </p>
                <h2 id="community-title">The paths we take</h2>
              </div>
              <div className="view-actions">
                <button className="text-button" onClick={goHome}>
                  ← Home
                </button>
                <button
                  className="text-button"
                  onClick={() => openRankings('result')}
                >
                  Rankings
                </button>
                <button
                  className="text-button"
                  disabled={refreshing}
                  onClick={() => void refreshStats(result.date)}
                >
                  {refreshing ? 'Refreshing…' : 'Refresh ↻'}
                </button>
              </div>
            </div>
            {stats ? (
              <Heatmap stats={stats} puzzle={puzzle} pathKey={result.pathKey} />
            ) : (
              !statsError && (
                <p role="status">Mapping the community’s trails…</p>
              )
            )}
            {statsError && (
              <p className="error" role="alert">
                {statsError}
              </p>
            )}
          </section>
          <p className="return-note">
            A new landscape awaits tomorrow.{' '}
            <span>See you at the trailhead.</span>
          </p>
        </section>
      ) : null}
      <footer className="footer">
        <span>TAKE THE ROAD LESS TRAVELED.</span>
        <span>UNTRODDEN © 2026</span>
      </footer>
    </main>
  );
}
