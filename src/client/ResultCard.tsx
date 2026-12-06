import type { LockResult, Puzzle } from '../shared/types.ts';

export function ResultCard({
  result,
  puzzle,
}: {
  result: LockResult;
  puzzle: Puzzle;
}) {
  const cells = new Set(result.pathKey.split(';'));
  const share =
    result.totalSolves > 0 ? (result.pathCount / result.totalSolves) * 100 : 0;
  return (
    <section className="result-card" aria-labelledby="result-title">
      <div className="result-topline">
        <span className="eyebrow">Expedition complete</span>
        <span className="result-stamp">TRAIL LOCKED ✓</span>
      </div>
      <h2 id="result-title">A path of your own.</h2>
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
        </div>
        <div
          className="mini-trail"
          role="img"
          aria-label="Your locked path from start to summit"
        >
          {puzzle.grid.flatMap((row, r) =>
            row.map((_, c) => (
              <span key={`${r},${c}`} data-selected={cells.has(`${r},${c}`)} />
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
