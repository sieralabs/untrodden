import type { DayStats, Puzzle } from '../shared/types.ts';

export function Heatmap({
  stats,
  puzzle,
  pathKey,
}: {
  stats: DayStats;
  puzzle: Puzzle;
  pathKey: string;
}) {
  const cells = new Set(pathKey.split(';'));
  const maximum = Math.max(1, ...stats.cellCounts.flat());
  const colors = ['#f3eddf', '#d8e2c7', '#a2b78d', '#67835b', '#244936'];
  return (
    <figure className="heatmap-figure">
      <div
        className="heatmap"
        role="group"
        aria-label="Community cell usage heatmap"
      >
        {puzzle.grid.flatMap((row, r) =>
          row.map((value, c) => {
            const count = stats.cellCounts[r]?.[c] ?? 0;
            const level =
              count === 0 ? 0 : Math.max(1, Math.ceil((count / maximum) * 4));
            return (
              <div
                className="heat-cell"
                key={`${r},${c}`}
                style={{ backgroundColor: colors[level] }}
                data-level={level}
                data-own={cells.has(`${r},${c}`)}
                role="img"
                aria-label={`Row ${r + 1}, column ${c + 1}: ${count} ${count === 1 ? 'solver' : 'solvers'}${cells.has(`${r},${c}`) ? ', on your trail' : ''}`}
              >
                <span aria-hidden="true">{value}</span>
                {cells.has(`${r},${c}`) && <i aria-hidden="true" />}
              </div>
            );
          })
        )}
      </div>
      <div className="heatmap-summary">
        <p className="community-count">
          {stats.totalSolves.toLocaleString()}
          <span>
            {stats.totalSolves === 1 ? 'trail locked' : 'trails locked'}
          </span>
        </p>
        <p>
          <strong>
            {Object.keys(stats.pathCounts).length.toLocaleString()}
          </strong>{' '}
          distinct{' '}
          {Object.keys(stats.pathCounts).length === 1 ? 'path' : 'paths'}{' '}
          discovered
        </p>
        <figcaption>
          {stats.totalSolves === 0
            ? 'The landscape is still untouched. Be the first to leave a trail.'
            : 'Darker squares are the places more people passed through.'}
        </figcaption>
        <p className="own-key">
          <i /> Your locked trail
        </p>
        <div className="heat-legend" aria-hidden="true">
          <span>LESS</span>
          {colors.map((color) => (
            <i key={color} style={{ background: color }} />
          ))}
          <span>MORE</span>
        </div>
      </div>
    </figure>
  );
}
