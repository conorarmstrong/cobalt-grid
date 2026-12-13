import type { GridEngine } from './grid-engine.js';
import type { ColumnKey, GridState, PinPosition } from './types.js';

interface Layout {
  order: ColumnKey[];
  widths: Record<ColumnKey, number>;
  hidden: ReadonlySet<ColumnKey>;
  pins: Record<ColumnKey, PinPosition>;
}

/** What `trackColumnHistory` returns. */
export interface ColumnHistoryTracker {
  /** Stops recording. Steps already recorded stay in the history. */
  dispose: () => void;
}

/** Width changes of one column within this many milliseconds make one step. */
const MERGE_MS = 1000;

function layoutOf<T>(s: GridState<T>): Layout {
  const pins: Record<ColumnKey, PinPosition> = {};
  for (const c of s.columns) {
    const own = Object.hasOwn(s.pinnedColumns, c.key) ? s.pinnedColumns[c.key] : undefined;
    pins[c.key] = own !== undefined ? own : (c.pinned ?? null);
  }
  const widths: Record<ColumnKey, number> = {};
  for (const c of s.visibleColumns) widths[c.key] = s.resolvedWidths[c.key];
  return { order: s.columnOrder, widths, hidden: s.hiddenColumns, pins };
}

function kindOf(a: Layout, b: Layout): { label: string; key?: ColumnKey } | null {
  const wide = Object.keys(b.widths).filter((k) => k in a.widths && a.widths[k] !== b.widths[k]);
  if (a.order !== b.order && a.order.join('\n') !== b.order.join('\n')) return { label: 'Move column' };
  if (wide.length === 1) return { label: 'Resize column', key: wide[0] };
  if (wide.length > 1) return { label: 'Resize columns' };
  if (b.hidden !== a.hidden && (b.hidden.size !== a.hidden.size || [...b.hidden].some((k) => !a.hidden.has(k)))) return { label: 'Show or hide columns' };
  if (Object.keys(b.pins).some((k) => k in a.pins && a.pins[k] !== b.pins[k])) return { label: 'Pin column' };
  return null;
}

/**
 * Records changes to the column layout as undo steps: resizing, moving, pinning, hiding and
 * showing, whoever makes them. Undo and redo put the layout back. Changes while the columns
 * themselves are replaced are not recorded, and neither are the changes undo and redo make.
 * Width changes of one column less than a second apart are one step, so a drag of a resize handle is one step. Returns a tracker with `dispose`.
 */
export function trackColumnHistory<T>(engine: GridEngine<T>): ColumnHistoryTracker {
  let last = layoutOf(engine.getState());
  let columns = engine.getState().columns;
  let applying = false;
  let mine: { entry: unknown; key: ColumnKey; at: number; step: { before: Layout; after: Layout } } | null = null;

  const apply = (to: Layout) => {
    applying = true;
    try {
      engine.batch(() => {
        const now = layoutOf(engine.getState());
        if (now.order.join('\n') !== to.order.join('\n')) engine.restoreState({ columnOrder: to.order }, { only: ['columnOrder'] });
        for (const k of Object.keys(to.widths)) if (k in now.widths && now.widths[k] !== to.widths[k]) engine.setColumnWidth(k, to.widths[k]);
        const show = [...now.hidden].filter((k) => !to.hidden.has(k));
        const hide = [...to.hidden].filter((k) => !now.hidden.has(k));
        if (show.length) engine.setColumnsHidden(show, false);
        if (hide.length) engine.setColumnsHidden(hide, true);
        for (const k of Object.keys(to.pins)) if (k in now.pins && now.pins[k] !== to.pins[k]) engine.setColumnPinned(k, to.pins[k]);
      });
    } finally {
      applying = false;
      last = layoutOf(engine.getState());
      columns = engine.getState().columns;
    }
  };

  const off = engine.subscribe((s) => {
    if (applying) return;
    const next = layoutOf(s);
    const before = last;
    const replaced = s.columns !== columns;
    last = next;
    columns = s.columns;
    if (replaced) {
      mine = null;
      return;
    }
    const kind = kindOf(before, next);
    if (!kind) return;
    const now = Date.now();
    const history = engine.getHistory();
    if (mine && kind.key !== undefined && kind.key === mine.key && history.peekUndo() === mine.entry && now - mine.at < MERGE_MS) {
      mine.step.after = next;
      mine.at = now;
      return;
    }
    const step = { before, after: next };
    const entry = engine.pushUndoAction(kind.label, { undo: () => apply(step.before), redo: () => apply(step.after) });
    mine = kind.key !== undefined ? { entry, key: kind.key, at: now, step } : null;
  });

  return { dispose: off };
}
