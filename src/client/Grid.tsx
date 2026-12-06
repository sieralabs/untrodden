import { useRef } from 'react';
import type { Dispatch, PointerEvent, SetStateAction } from 'react';
import type { Cell, Puzzle } from '../shared/types.ts';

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

export function Grid({
  puzzle,
  path,
  onChange,
  disabled,
}: {
  puzzle: Puzzle;
  path: readonly Cell[];
  onChange: Dispatch<SetStateAction<readonly Cell[]>>;
  disabled: boolean;
}) {
  const selected = path.map(({ row, col }) => `${row},${col}`);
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

  function visit(current: readonly Cell[], key: string): readonly Cell[] {
    const [row, col] = key.split(',').map(Number) as [number, number];
    const previous = current.findIndex(
      (cell) => cell.row === row && cell.col === col
    );
    if (previous >= 0) return current.slice(0, previous + 1);
    const last = current.at(-1);
    if (!last)
      return row === puzzle.start.row && col === puzzle.start.col
        ? [{ row, col }]
        : current;
    if (last.row === puzzle.summit.row && last.col === puzzle.summit.col)
      return current;
    return Math.abs(last.row - row) + Math.abs(last.col - col) === 1
      ? [...current, { row, col }]
      : current;
  }

  function cellAt(grid: HTMLDivElement, element: Element | null) {
    const cell = element?.closest<HTMLButtonElement>('button[data-cell]');
    return cell && grid.contains(cell) ? cell.dataset.cell : undefined;
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0 || drag.current !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const cell = cellAt(event.currentTarget, target);
    if (!cell) return;

    drag.current = {
      id: event.pointerId,
      point: { x: event.clientX, y: event.clientY },
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    onChange((current) => visit(current, cell));
  }

  function extendDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (disabled || event.pointerId !== active?.id) return;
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
    const crossed: string[] = [];
    for (const sample of [...samples, event]) {
      const to = { x: sample.clientX, y: sample.clientY };
      const segment = cells
        .map(({ cell, rect }) => ({
          cell,
          entry: entryTime(active.point, to, rect),
        }))
        .filter(({ entry }) => Number.isFinite(entry))
        .sort((a, b) => a.entry - b.entry);
      for (const { cell } of segment) crossed.push(cell);
      active.point = to;
    }
    // Each move starts within the last cell: skip that first intersection.
    onChange((current) => {
      let next = current;
      for (const cell of crossed) {
        const last = next.at(-1);
        if (last && cell === `${last.row},${last.col}`) continue;
        next = visit(next, cell);
      }
      return next;
    });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === drag.current?.id) drag.current = null;
  }

  return (
    <>
      <div className="trail-meter">
        <div>
          <span className="eyebrow">Your sum</span>
          <output
            aria-live="polite"
            className={sum > puzzle.target ? 'over-target' : ''}
          >
            {sum}
            <span> / {puzzle.target}</span>
          </output>
        </div>
        <div className="meter-copy">
          {sum > puzzle.target
            ? 'Over target. Retrace a step.'
            : sum === puzzle.target
              ? 'At target. Are you at the summit?'
              : `${puzzle.target - sum} to the target`}
          <small>
            {path.length} {path.length === 1 ? 'cell' : 'cells'} on your trail
          </small>
        </div>
      </div>
      <div className="board-frame">
        <div className="coordinates" aria-hidden="true">
          <span>A</span>
          <span>B</span>
          <span>C</span>
          <span>D</span>
          <span>E</span>
        </div>
        <div
          className="board"
          role="group"
          aria-label="Trail grid"
          aria-describedby="grid-help"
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
              const isSummit =
                r === puzzle.summit.row && c === puzzle.summit.col;
              const landmark = isStart ? 'Start' : isSummit ? 'Summit' : '';
              return (
                <button
                  type="button"
                  key={cell}
                  className="cell"
                  data-cell={cell}
                  data-landmark={
                    isStart ? 'start' : isSummit ? 'summit' : undefined
                  }
                  disabled={disabled}
                  aria-label={`Row ${r + 1}, column ${c + 1}: ${value}${landmark ? `, ${landmark}` : ''}`}
                  aria-pressed={selected.includes(cell)}
                  onClick={(event) => {
                    if (event.detail !== 0) return;
                    onChange((current) => visit(current, cell));
                  }}
                >
                  <span>{value}</span>
                  {landmark && <small>{landmark}</small>}
                </button>
              );
            })
          )}
        </div>
        <div className="map-key">
          <span>
            <i className="start-key" /> Trailhead
          </span>
          <span>
            <i className="summit-key" /> Summit
          </span>
        </div>
      </div>
      <div className="grid-tools">
        <p id="grid-help">Drag or tap adjacent cells. Retrace to undo.</p>
        <button
          className="text-button"
          disabled={disabled || !path.length}
          onClick={() => onChange([])}
        >
          Reset trail ↺
        </button>
      </div>
    </>
  );
}
