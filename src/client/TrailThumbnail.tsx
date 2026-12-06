import type { Puzzle } from '../shared/types.ts';

export function TrailThumbnail({
  puzzle,
  pathKey,
  label,
}: {
  puzzle: Puzzle;
  pathKey: string;
  label: string;
}) {
  const cells = new Set(pathKey.split(';'));
  return (
    <div className="mini-trail" role="img" aria-label={label}>
      {puzzle.grid.flatMap((row, r) =>
        row.map((value, c) => (
          <span key={`${r},${c}`} data-selected={cells.has(`${r},${c}`)}>
            {value}
          </span>
        ))
      )}
    </div>
  );
}
