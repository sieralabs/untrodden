import { useState } from 'react';
import { formatDuration } from '../shared/time.ts';
import type { LockResult, Puzzle } from '../shared/types.ts';
import { copyResult, resultSummary } from './result-copy.ts';

export function ResultCard({
  result,
  puzzle,
  postId,
  onPractice,
}: {
  result: LockResult;
  puzzle: Puzzle;
  postId: string | undefined;
  onPractice: () => void;
}) {
  const [copyState, setCopyState] = useState<'ready' | 'copied' | 'manual'>(
    'ready'
  );
  const cells = new Set(result.pathKey.split(';'));
  const summary = resultSummary(result, postId);
  const share =
    result.totalSolves > 0 ? (result.pathCount / result.totalSolves) * 100 : 0;
  return (
    <section className="result-card" aria-labelledby="result-title">
      <div className="result-topline">
        <div>
          <span className="eyebrow">Expedition complete</span>
          <h2 id="result-title">A path of your own.</h2>
        </div>
        <div className="result-actions">
          <button type="button" className="text-button" onClick={onPractice}>
            Play again (practice)
          </button>
          {copyState === 'manual' ? (
            <textarea
              className="manual-copy"
              aria-label="Copy this result manually"
              title="Copy this result manually"
              readOnly
              value={summary}
              onFocus={(event) => event.currentTarget.select()}
            />
          ) : (
            <button
              type="button"
              className="text-button copy-result"
              onClick={async () =>
                setCopyState((await copyResult(summary)) ? 'copied' : 'manual')
              }
            >
              {copyState === 'copied' ? 'Copied ✓' : 'Copy result'}
            </button>
          )}
          <span className="sr-only" role="status">
            {copyState === 'copied'
              ? 'Result copied to clipboard.'
              : copyState === 'manual'
                ? 'Clipboard unavailable. Select the result text to copy it manually.'
                : ''}
          </span>
        </div>
      </div>
      <p className="result-intro">
        You reached the summit. Here’s the mark you made.
      </p>
      <div className="score-row">
        <div>
          <span className="eyebrow">Rarity score</span>
          <div className="rarity-score">
            {Math.round(result.rarityScore)}
            <span>/ 100</span>
          </div>
          <p>
            {result.pathCount} of {result.totalSolves.toLocaleString()}{' '}
            {result.totalSolves === 1 ? 'solver' : 'solvers'} took your trail
          </p>
          {(result.elapsedMs !== undefined || result.hinted) && (
            <p className="run-result">
              {result.elapsedMs !== undefined &&
                `Time ${formatDuration(result.elapsedMs)}`}
              {result.hinted &&
                (result.elapsedMs !== undefined ? ' · Hint used' : 'Hint used')}
            </p>
          )}
        </div>
        <div
          className="mini-trail"
          role="img"
          aria-label="Your locked path from start to summit"
        >
          {puzzle.grid.flatMap((row, r) =>
            row.map((value, c) => (
              <span key={`${r},${c}`} data-selected={cells.has(`${r},${c}`)}>
                {value}
              </span>
            ))
          )}
        </div>
      </div>
      <dl className="result-details">
        <div>
          <dt>Trail discoverer</dt>
          <dd>u/{result.discoverer.replace(/^u\//, '')}</dd>
        </div>
        <div>
          <dt>Your streak</dt>
          <dd>
            {result.streak} <span>{result.streak === 1 ? 'day' : 'days'}</span>
          </dd>
        </div>
        <div>
          <dt>Trail frequency</dt>
          <dd>
            {share > 0 && share < 0.1 ? '<0.1' : share.toFixed(1)}
            <span>%</span>
          </dd>
        </div>
      </dl>
      <p className="result-note">
        Rarity is a snapshot at lock-in. Community trails below can change.
      </p>
    </section>
  );
}
