import { useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Puzzle } from '../shared/types.ts';

type Point = { x: number; y: number };

function entryTime(from: Point, to: Point, rect: DOMRect): number {
  let entry = 0;
  let exit = 1;
  for (const [start, end, min, max] of [
    [from.x, to.x, rect.left, rect.right],
    [from.y, to.y, rect.top, rect.bottom],
  ] as const) {
    if (min >= max) return Infinity;
    const distance = end - start;
    if (distance === 0) {
      if (start < min || start >= max) return Infinity;
    } else {
      const a = (min - start) / distance;
      const b = (max - start) / distance;
      entry = Math.max(entry, Math.min(a, b));
      exit = Math.min(exit, Math.max(a, b));
    }
  }
  return entry < exit ? entry : Infinity;
}

export function Grid({ puzzle }: { puzzle: Puzzle }) {
  const [selected, setSelected] = useState<readonly string[]>([]);
  const drag = useRef<{ id: number; point: Point } | null>(null);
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
    if (event.button !== 0 || drag.current !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const cell = cellAt(event.currentTarget, target);
    if (!cell) return;

    drag.current = {
      id: event.pointerId,
      point: { x: event.clientX, y: event.clientY },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected([cell]);
  }

  function extendDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (event.pointerId !== active?.id) return;
    const cells = Array.from(
      event.currentTarget.querySelectorAll<HTMLButtonElement>(
        'button[data-cell]'
      ),
      (button) => ({
        cell: button.dataset.cell!,
        rect: button.getBoundingClientRect(),
      })
    );
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    const crossed = new Set<string>();
    for (const sample of [...samples, event]) {
      const to = { x: sample.clientX, y: sample.clientY };
      const segment = cells
        .map(({ cell, rect }) => ({
          cell,
          entry: entryTime(active.point, to, rect),
        }))
        .filter(({ entry }) => Number.isFinite(entry))
        .sort((a, b) => a.entry - b.entry);
      for (const { cell } of segment) crossed.add(cell);
      active.point = to;
    }
    setSelected((path) => {
      const added = [...crossed].filter((cell) => !path.includes(cell));
      return added.length ? [...path, ...added] : path;
    });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === drag.current?.id) drag.current = null;
  }

  return (
    <>
      <div
        className="board"
        role="group"
        aria-label="Trail grid"
        onPointerDown={startDrag}
        onPointerMove={extendDrag}
        onPointerUp={(event) => {
          extendDrag(event);
          endDrag(event);
        }}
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
