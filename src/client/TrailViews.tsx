import { useEffect, useRef, useState } from 'react';
import { dayMs, formatDuration } from '../shared/time.ts';
import type { Leaderboard } from '../shared/types.ts';
import { getArchive, getLeaderboard } from './api.ts';

export function TrailClock({
  start,
  date,
}: {
  start: number | null;
  date?: string;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (date === undefined && start === null) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [date, start]);
  const until = date ? Date.parse(date) + dayMs - now : null;
  return until === null ? (
    <span className="trail-clock">
      Time {formatDuration(start === null ? 0 : now - start)}
    </span>
  ) : (
    <span className="trail-clock">
      {until > 0
        ? `Next trail in ${formatDuration(until + 999)} UTC`
        : 'New trail available · UTC'}
    </span>
  );
}

export function Archive({
  today,
  onHome,
  onSelect,
}: {
  today: string;
  onHome: () => void;
  onSelect: (date: string) => Promise<void>;
}) {
  const [pages, setPages] = useState([today]);
  const before = pages.at(-1)!;
  const [page, setPage] = useState<{ before: string; dates: string[] }>();
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    void getArchive(before).then(
      (dates) => {
        if (active) setPage({ before, dates });
      },
      () => {
        if (active)
          setError('Could not load the archive. Reopen it to try again.');
      }
    );
    return () => {
      active = false;
    };
  }, [before]);
  const dates = page?.before === before ? page.dates : undefined;

  async function select(date: string) {
    setOpening(true);
    setError('');
    try {
      await onSelect(date);
    } catch {
      setError('Could not open that trail. Try again.');
    } finally {
      setOpening(false);
    }
  }

  return (
    <section className="secondary-view" aria-labelledby="archive-title">
      <div className="section-heading">
        <h1 id="archive-title" tabIndex={-1} ref={title}>
          Trail archive
        </h1>
      </div>
      <p>Play past trails for practice. No streak or ranking changes.</p>
      {error && <p role="alert">{error}</p>}
      {!dates && !error && <p role="status">Finding past trails…</p>}
      <ul className="archive-list">
        {dates?.map((date) => (
          <li key={date}>
            <button
              className="archive-day"
              disabled={opening}
              onClick={() => void select(date)}
            >
              <time dateTime={date}>{date}</time>
              <span>Practice ↗</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="view-actions">
        <button className="text-button" onClick={onHome}>
          ← Home
        </button>
        <button
          className="text-button"
          disabled={opening || pages.length < 2}
          onClick={() => {
            setError('');
            setPages(pages.slice(0, -1));
          }}
        >
          Newer
        </button>
        <button
          className="text-button"
          disabled={opening || !dates?.length}
          onClick={() => {
            setError('');
            setPages([...pages, dates!.at(-1)!]);
          }}
        >
          Older
        </button>
      </div>
    </section>
  );
}

export function Rankings({
  date,
  onHome,
  onResult,
}: {
  date: string;
  onHome: () => void;
  onResult: (() => void) | undefined;
}) {
  const [board, setBoard] = useState<Leaderboard | null>(null);
  const [failed, setFailed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, []);
  useEffect(() => {
    let active = true;
    void getLeaderboard(date).then(
      (next) => {
        if (active) setBoard(next);
      },
      () => {
        if (active) setFailed(true);
      }
    );
    return () => {
      active = false;
    };
  }, [date]);
  return (
    <section className="secondary-view" aria-labelledby="leaderboard-title">
      <div className="section-heading">
        <h1 id="leaderboard-title" tabIndex={-1} ref={title}>
          Leaderboard
        </h1>
        <div className="view-actions">
          <button className="text-button" onClick={onHome}>
            ← Home
          </button>
          {onResult && (
            <button className="text-button" onClick={onResult}>
              Back to result
            </button>
          )}
        </div>
      </div>
      <p>{date} · Rarity first, fastest time breaks ties.</p>
      {failed ? (
        <p role="alert">Could not load rankings. Reopen them to try again.</p>
      ) : !board ? (
        <p role="status">Loading rankings…</p>
      ) : (
        <>
          {board.entries.length ? (
            <table className="ranking-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Player</th>
                  <th scope="col">Score</th>
                  <th scope="col">Time</th>
                </tr>
              </thead>
              <tbody>
                {board.entries.map((entry) => (
                  <tr key={entry.rank}>
                    <td>{entry.rank}</td>
                    <td>u/{entry.username}</td>
                    <td>{entry.rarityScore}</td>
                    <td>{formatDuration(entry.elapsedMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No ranked trails yet.</p>
          )}
          <p>
            Your rank: {board.ownRank ?? 'Unranked'} · Hinted runs are excluded.
          </p>
        </>
      )}
    </section>
  );
}
