import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import type { Cell, Puzzle } from '../shared/types.ts';
import { meterMessage, visitCell } from './trail-input.ts';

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
  toolbar,
  hint,
  hintError,
}: {
  puzzle: Puzzle;
  path: readonly Cell[];
  onChange: (path: readonly Cell[]) => void;
  disabled: boolean;
  toolbar: ReactNode;
  hint: Cell | null;
  hintError: string;
}) {
  const selected = path.map(({ row, col }) => `${row},${col}`);
  const pendingPath = useRef(path);
  const drag = useRef<{
    id: number;
    point: Point;
    cell: string | undefined;
  } | null>(null);
  const [feedback, setFeedback] = useState<{
    cell: string;
    message: string;
  } | null>(null);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 2500);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  const sum = puzzle.grid.reduce(
    (total, row, r) =>
      row.reduce(
        (subtotal, value, c) =>
          selected.includes(`${r},${c}`) ? subtotal + value : subtotal,
        total
      ),
    0
  );

  function changePath(next: readonly Cell[]) {
    pendingPath.current = next;
    onChange(next);
    setFeedback(null);
  }

  function visit(key: string) {
    const [row, col] = key.split(',').map(Number) as [number, number];
    const outcome = visitCell(puzzle, pendingPath.current, { row, col });
    if (outcome.path) {
      if (outcome.path !== pendingPath.current) changePath(outcome.path);
    } else {
      setFeedback({ cell: key, message: outcome.message });
      navigator.vibrate?.(35);
    }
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
      cell,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    visit(cell);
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
    for (const sample of [...samples, event]) {
      const to = { x: sample.clientX, y: sample.clientY };
      const segment = cells
        .map(({ cell, rect }) => ({
          cell,
          entry: entryTime(active.point, to, rect),
        }))
        .filter(({ entry }) => Number.isFinite(entry))
        .sort((a, b) => a.entry - b.entry);
      for (const { cell } of segment) {
        if (cell !== active.cell) visit(cell);
        active.cell = cell;
      }
      active.cell = cells.find(
        ({ rect }) =>
          to.x >= rect.left &&
          to.x < rect.right &&
          to.y >= rect.top &&
          to.y < rect.bottom
      )?.cell;
      active.point = to;
    }
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerId === drag.current?.id) drag.current = null;
  }

  return (
    <>
      <div className="play-toolbar">
        <p
          id="grid-help"
          role="status"
          data-rejected={Boolean(feedback || hintError)}
          data-awaiting-start={!path.length && !feedback && !hint && !hintError}
        >
          {feedback?.message ??
            (hintError ||
              (hint
                ? `Try row ${hint.row + 1}, column ${hint.col + 1}.`
                : path.length
                  ? 'Drag or tap neighboring cells.'
                  : 'Tap START, then drag to SUMMIT.'))}
        </p>
        {toolbar}
      </div>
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
          <div aria-live="polite">{meterMessage(puzzle, path, sum)}</div>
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
                  data-awaiting-start={(isStart && !path.length) || undefined}
                  data-rejected={feedback?.cell === cell || undefined}
                  data-hinted={(hint?.row === r && hint.col === c) || undefined}
                  data-landmark={
                    isStart ? 'start' : isSummit ? 'summit' : undefined
                  }
                  disabled={disabled}
                  aria-label={`Row ${r + 1}, column ${c + 1}: ${value}${landmark ? `, ${landmark}` : ''}`}
                  aria-pressed={selected.includes(cell)}
                  onClick={(event) => {
                    if (event.detail !== 0) return;
                    if (!disabled) visit(cell);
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
        <button
          className="text-button"
          disabled={disabled || !path.length}
          onClick={() => changePath([])}
        >
          Reset trail ↺
        </button>
        <button
          className="text-button"
          disabled={disabled || path.length <= 1}
          onClick={() => changePath(pendingPath.current.slice(0, -1))}
        >
          Undo
        </button>
      </div>
    </>
  );
}
