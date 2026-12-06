import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, ReactNode } from 'react';
import type { Cell, Puzzle } from '../shared/types.ts';
import { meterMessage, traceCells, visitCell } from './trail-input.ts';
import type { Point } from './trail-input.ts';

export function Grid({
  puzzle,
  path,
  onChange,
  disabled,
  toolbar,
  hint,
  hintError,
  notice,
}: {
  puzzle: Puzzle;
  path: readonly Cell[];
  onChange: (path: readonly Cell[]) => void;
  disabled: boolean;
  toolbar: ReactNode;
  hint: Cell | null;
  hintError: string;
  notice: string;
}) {
  const selected = path.map(({ row, col }) => `${row},${col}`);
  const pendingPath = useRef(path);
  const drag = useRef<{
    id: number;
    point: Point;
    cell: string | undefined;
    cells: HTMLButtonElement[];
    stop: () => void;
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
  useEffect(() => {
    if (disabled) drag.current?.stop();
  }, [disabled]);
  useEffect(() => () => drag.current?.stop(), []);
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

  function visit(key: string, dragging = false) {
    const [row, col] = key.split(',').map(Number) as [number, number];
    const outcome = visitCell(
      puzzle,
      pendingPath.current,
      { row, col },
      dragging
    );
    if (outcome.path) {
      if (outcome.path !== pendingPath.current) changePath(outcome.path);
      return true;
    }
    setFeedback({ cell: key, message: outcome.message });
    navigator.vibrate?.(35);
    return false;
  }

  function cellAt(grid: HTMLDivElement, element: Element | null) {
    const cell = element?.closest<HTMLButtonElement>('button[data-cell]');
    return cell && grid.contains(cell) ? cell.dataset.cell : undefined;
  }

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (disabled || event.button !== 0 || drag.current !== null) return;
    const target = event.target instanceof Element ? event.target : null;
    const cell = cellAt(event.currentTarget, target);
    if (!cell || !visit(cell)) return;

    const board = event.currentTarget;
    const doc = board.ownerDocument;
    function stop() {
      doc.removeEventListener('pointermove', extendDrag, true);
      doc.removeEventListener('pointerup', finish, true);
      doc.removeEventListener('pointercancel', cancel, true);
      doc.defaultView?.removeEventListener('blur', stop);
      drag.current = null;
    }
    function finish(event: globalThis.PointerEvent) {
      if (event.pointerId !== drag.current?.id) return;
      extendDrag(event);
      stop();
    }
    function cancel(event: globalThis.PointerEvent) {
      if (event.pointerId === drag.current?.id) stop();
    }
    drag.current = {
      id: event.pointerId,
      point: { x: event.clientX, y: event.clientY },
      cell,
      cells: Array.from(
        board.querySelectorAll<HTMLButtonElement>('button[data-cell]')
      ),
      stop,
    };
    doc.addEventListener('pointermove', extendDrag, true);
    doc.addEventListener('pointerup', finish, true);
    doc.addEventListener('pointercancel', cancel, true);
    doc.defaultView?.addEventListener('blur', stop);
    try {
      board.setPointerCapture(event.pointerId);
    } catch {
      // Events delivered inside the document still reach the drag handler.
    }
  }

  function extendDrag(event: globalThis.PointerEvent) {
    const active = drag.current;
    if (disabled || event.pointerId !== active?.id) return;
    const cells = active.cells.map((button) => ({
      key: button.dataset.cell!,
      rect: button.getBoundingClientRect(),
    }));
    const samples = event.getCoalescedEvents?.() ?? [];
    for (const sample of [...samples, event]) {
      const to = { x: sample.clientX, y: sample.clientY };
      const segment = traceCells(active.point, to, cells);
      for (const cell of segment.keys) {
        if (cell !== active.cell) visit(cell, true);
        active.cell = cell;
      }
      active.cell = segment.end;
      active.point = to;
    }
  }

  return (
    <>
      <div className="play-toolbar">
        <p
          id="grid-help"
          role="status"
          data-rejected={Boolean(feedback || hintError || notice)}
          data-awaiting-start={
            !path.length && !feedback && !hint && !hintError && !notice
          }
        >
          {notice ||
            feedback?.message ||
            hintError ||
            (hint
              ? `Try row ${hint.row + 1}, column ${hint.col + 1}.`
              : path.length
                ? 'Drag or tap neighboring cells.'
                : 'Tap START, then drag to SUMMIT.')}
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
