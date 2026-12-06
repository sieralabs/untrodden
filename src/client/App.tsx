import { useEffect, useRef, useState } from 'react';
import { context } from '@devvit/web/client';
import { validatePath } from '../shared/puzzle.ts';
import type { Cell, DayStats, LockResult, Puzzle } from '../shared/types.ts';
import { ApiError, getStats, getToday, lockTrail } from './api.ts';
import { Grid } from './Grid.tsx';
import { ResultCard } from './ResultCard.tsx';
import { Heatmap } from './Heatmap.tsx';
import { TrailArt } from './TrailArt.tsx';

type Screen = 'start' | 'play' | 'result';

export function App() {
  const postDate =
    typeof context?.postData?.date === 'string'
      ? context.postData.date
      : undefined;
  const [screen, setScreen] = useState<Screen>('start');
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [path, setPath] = useState<readonly Cell[]>([]);
  const [result, setResult] = useState<LockResult | null>(null);
  const [stats, setStats] = useState<DayStats | null>(null);
  const [error, setError] = useState('');
  const [statsError, setStatsError] = useState('');
  const [loading, setLoading] = useState(true);
  const [locking, setLocking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const submitting = useRef(false);
  const statsRequest = useRef(0);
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
    if (!puzzle || !validatePath(puzzle, path) || submitting.current) return;
    submitting.current = true;
    setLocking(true);
    setError('');
    try {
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

  const valid = puzzle ? validatePath(puzzle, path) : false;

  async function beginTrail(forceReload = false) {
    if (forceReload || puzzle?.date !== new Date().toISOString().slice(0, 10)) {
      setLoading(true);
      setError('');
      if (forceReload) {
        setPuzzle(null);
        setPath([]);
      }
      try {
        const daily = await getToday();
        statsRequest.current++;
        setRefreshing(false);
        setStatsError('');
        setPuzzle(daily);
        setPath([]);
        setResult(null);
        setStats(null);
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

  return (
    <main className={`trail screen-${screen}`}>
      <header className="masthead">
        <a
          className="wordmark"
          href="#"
          onClick={(event) => {
            event.preventDefault();
            if (!locking) {
              setError('');
              setScreen('start');
            }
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
          <span className="status-dot" /> DAILY EXPEDITION
        </span>
        {puzzle && (
          <time dateTime={postDate ?? puzzle.date}>
            {postDate ?? puzzle.date} · UTC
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
      ) : postDate && postDate !== puzzle.date ? (
        <section className="loading-state" aria-labelledby="closed-title">
          <p className="eyebrow">Daily trail closed</p>
          <h1 id="closed-title" ref={heading} tabIndex={-1}>
            This trail belongs to {postDate}.
          </h1>
          <p>
            Each post holds one UTC day’s trail. Open today’s UNTRODDEN post to
            play the current puzzle.
          </p>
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
              One grid. A thousand possibilities.
              <br />
              The less traveled your trail, the more it’s worth.
            </p>
          </div>
          <TrailArt />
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
          <button className="action" onClick={() => void beginTrail()}>
            {result ? 'Open daily trail' : 'Start trail'}
            <span aria-hidden="true">↗</span>
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <ol className="field-notes">
            <li>
              <b>01</b>
              <span>
                Connect start to summit.
                <small>Move up, down, left or right.</small>
              </span>
            </li>
            <li>
              <b>02</b>
              <span>
                Make the target exactly.
                <small>No diagonals. No repeat cells.</small>
              </span>
            </li>
            <li>
              <b>03</b>
              <span>
                Take the uncommon route.
                <small>Rarer trails earn a higher score.</small>
              </span>
            </li>
          </ol>
        </section>
      ) : screen === 'play' ? (
        <section className="play-content">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Make your own way</p>
              <h1 ref={heading} tabIndex={-1}>
                Plot your trail<span className="rust">.</span>
              </h1>
            </div>
            <span className="map-label">
              5 × 5<br />
              FIELD MAP
            </span>
          </div>
          <p className="play-hint">
            Start at the trailhead. Reach the summit. Match the target.
          </p>
          <Grid
            puzzle={puzzle}
            path={path}
            onChange={setPath}
            disabled={locking}
          />
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button
            className="action"
            disabled={!valid || locking}
            onClick={() => void lock()}
          >
            {locking ? 'Locking your trail…' : 'Lock trail'}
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
          <ResultCard result={result} puzzle={puzzle} />
          <section className="community" aria-labelledby="community-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Many minds. One mountain.</p>
                <h2 id="community-title">The paths we take</h2>
              </div>
              <button
                className="text-button"
                disabled={refreshing}
                onClick={() => void refreshStats(result.date)}
              >
                {refreshing ? 'Refreshing…' : 'Refresh ↻'}
              </button>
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
