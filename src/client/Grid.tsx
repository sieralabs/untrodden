import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Puzzle } from '../shared/types.ts';

export function Grid({ puzzle }: { puzzle: Puzzle }) {
  const [selected, setSelected] = useState<readonly string[]>([]);
  const activePointer = useRef<number | null>(null);
  const sum = puzzle.grid.reduce(
    (total, row, r) =>
      row.reduce(
        (subtotal, value, c) =>
          selected.includes(`${r},${c}`) ? subtotal + value : subtotal,
        total
      ),
    0
  );

  function cellAt(grid: HTMLDivElement, element: Element | null) {
    const cell = element?.closest<HTMLButtonElement>('button[data-cell]');
    return cell && grid.contains(cell) ? cell.dataset.cell : undefined;
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || activePointer.current !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const cell = cellAt(event.currentTarget, target);
    if (!cell) return;

    activePointer.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected([cell]);
  }

  function extendDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId !== activePointer.current) return;
    const cell = cellAt(
      event.currentTarget,
      document.elementFromPoint(event.clientX, event.clientY)
    );
    if (cell) {
      setSelected((path) => (path.includes(cell) ? path : [...path, cell]));
    }
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === activePointer.current) activePointer.current = null;
  }

  return (
    <>
      <div
        className="board"
        role="group"
        aria-label="Trail grid"
        onPointerDown={startDrag}
        onPointerMove={extendDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {puzzle.grid.map((row, r) =>
          row.map((value, c) => {
            const cell = `${r},${c}`;
            const isStart = r === puzzle.start.row && c === puzzle.start.col;
            const isSummit = r === puzzle.summit.row && c === puzzle.summit.col;
            const landmark = isStart ? 'Start' : isSummit ? 'Summit' : '';
            return (
              <button
                type="button"
                key={cell}
                className="cell"
                data-cell={cell}
                aria-label={`Row ${r + 1}, column ${c + 1}: ${value}${landmark ? `, ${landmark}` : ''}`}
                aria-pressed={selected.includes(cell)}
                onClick={(event) => {
                  if (event.detail !== 0) return;
                  setSelected((path) =>
                    path.includes(cell)
                      ? path.filter((entry) => entry !== cell)
                      : [...path, cell]
                  );
                }}
              >
                <span>{value}</span>
                {landmark && <small>{landmark}</small>}
              </button>
            );
          })
        )}
      </div>
      <p>
        <output aria-live="polite">Trail sum: {sum}</output>
      </p>
    </>
  );
}
