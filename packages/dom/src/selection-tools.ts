import { getCellValue, type CellRange, type GridState, type RowId } from '@cobalt-grid/core';
import type { SelectionMark } from './contracts/view.js';

// The logic of the opt-in selection tools that the React grid and the custom element share: range highlights, the copy outline, the
// paste preview, and where a paste puts its rows. It draws nothing and holds no framework. Each grid draws its own preview and bulk bar.

/** A range drawn in a colour, from `rangeHighlights` or `addRangeHighlight`. */
export interface RangeHighlight {
  /** Names the highlight, for `removeRangeHighlight`. A highlight with the same id is replaced. */
  id: string;
  /** The cells. A `rowId` or `colKey` on an end wins over its index, so the highlight follows the row or column. */
  range: CellRange;
  /** Any CSS colour. Used for the tint and the edge. */
  color: string;
  /** Read out to screen readers at the first cell of the range */
  label?: string;
}

/** How a paste places what it reads: over cells, into the rows with the same key, or as new rows. */
export type PasteMode = 'overwrite' | 'update' | 'insert';

/** One paste with its own placing. `mode` is how it places the rows, the others change what is placed. */
export interface PasteSpecial {
  /** Default: the grid's `pasteMode` */
  mode?: PasteMode;
  /** Turns the pasted rows into columns and the columns into rows */
  transpose?: boolean;
  /** A blank pasted cell leaves the cell under it as it is. Default: the grid's `pasteSkipBlanks`. */
  skipBlanks?: boolean;
}

/** One cell a paste or fill would change, as `previewChanges` shows it before anything is written. */
export interface PreviewChange {
  rowIndex: number;
  colIndex: number;
  colKey: string;
  /** The cell now. Absent for a row a paste would add, which has a `rowIndex` past the last row on show. */
  before: unknown;
  /** What the cell would hold, before the column reads it */
  after: unknown;
}

/** What a paste did, in cells. `skipped` did not fit or could not be changed. `unparsed` was kept as text. */
export interface PasteResult {
  applied: number;
  skipped: number;
  unparsed: number;
  /** Rows the paste added. Absent when it added none. */
  rowsAdded?: number;
  /** Why a paste that needed new rows was refused. Nothing was pasted. */
  refused?: string;
}

/** How a paste places the rows it reads. */
export interface PasteOptions {
  /** The row each pasted row goes to, as an index into the rows on show. -1 skips that row. Without it the rows go in order from the start row. */
  rowIndexes?: number[];
  /** Adds rows for the pasted rows that run past the last row on show */
  addRows?: boolean;
  /** Called with the cells that would change. Nothing is written. */
  preview?: (changes: PreviewChange[]) => void;
  /** A blank pasted cell leaves the cell under it as it is, instead of clearing it */
  skipBlanks?: boolean;
  /** Called with the cells that took what was pasted, `r` and `c` being their place in it */
  onWritten?: (cells: Array<{ rowId: RowId; colKey: string; r: number; c: number }>) => void;
}

/** A paste or fill waiting for the user to confirm it. */
export interface PendingPreview {
  changes: PreviewChange[];
  apply: () => void;
  cancel?: () => void;
}

/** A box of cells drawn over the rows. `h` is a highlight, `c` the copy outline, `p` a cell a paste would change. */
export type Mark = SelectionMark;

/** Colours come from the app, but a value that could load a file, such as url(), is dropped. */
function safeColor(color: string): string {
  const c = color.trim();
  if (/^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl|oklch|oklab|lab|lch)a?\([\d\s.,%/a-z-]+\))$/i.test(c)) return c;
  // A variable or a mix of colours, as long as nothing in it fetches
  if (/^(?:var\(\s*--[\w-]+\s*\)|color-mix\(\s*in\s[\w\s.,%#()/-]+\))$/i.test(c) && !/\b(?:url|image|image-set|src|element|expression)\s*\(/i.test(c)) return c;
  return '';
}

const MAX_PREVIEW_MARKS = 2000;

/** The boxes to draw, in indexes of the rows and columns on show. A highlight whose row or column is not on show is left out. */
export function buildMarks<T>(
  s: GridState<T>,
  highlights: readonly RangeHighlight[],
  copied: CellRange | null,
  changes: readonly PreviewChange[] | undefined
): Mark[] {
  const marks: Mark[] = [];
  let rowAt: Map<RowId, number> | null = null;
  let colAt: Map<string, number> | null = null;
  const rowOf = (a: CellRange['start']): number => {
    if (a.rowId === undefined) return a.rowIndex;
    rowAt ??= new Map(s.visibleRows.map((r, i) => [r.id, i]));
    return rowAt.get(a.rowId) ?? -1;
  };
  const colOf = (a: CellRange['start']): number => {
    if (a.colKey === undefined) return a.colIndex;
    colAt ??= new Map(s.visibleColumns.map((c, i) => [c.key, i]));
    return colAt.get(a.colKey) ?? -1;
  };
  const rect = (range: CellRange) => {
    const ra = rowOf(range.start);
    const rb = rowOf(range.end);
    const ca = colOf(range.start);
    const cb = colOf(range.end);
    if (ra < 0 || rb < 0 || ca < 0 || cb < 0) return null;
    return { r0: Math.min(ra, rb), r1: Math.max(ra, rb), c0: Math.min(ca, cb), c1: Math.max(ca, cb) };
  };
  for (const h of highlights) {
    const r = rect(h.range);
    if (r) marks.push({ ...r, kind: 'h', color: safeColor(h.color), label: h.label ?? '' });
  }
  if (copied) {
    const r = rect(copied);
    if (r) marks.push({ ...r, kind: 'c', color: '', label: '' });
  }
  if (changes) {
    for (const c of changes.slice(0, MAX_PREVIEW_MARKS)) {
      if (c.rowIndex < s.visibleRows.length) marks.push({ r0: c.rowIndex, r1: c.rowIndex, c0: c.colIndex, c1: c.colIndex, kind: 'p', color: '', label: '' });
    }
  }
  return marks;
}

/**
 * The row on show for each pasted row, for the `update` paste mode: the row whose key column holds what the
 * paste has in that column. -1 for a pasted row that has no match, or none when the paste does not reach the key column.
 */
export function matchRows<T>(s: GridState<T>, matrix: string[][], keyColIndex: number, startColIndex: number): number[] {
  const col = s.visibleColumns[keyColIndex];
  const offset = keyColIndex - startColIndex;
  if (!col || offset < 0) return matrix.map(() => -1);
  const index = new Map<string, number>();
  s.visibleRows.forEach((row, i) => {
    if (row.kind === 'group' || row.kind === 'detail' || row.total) return;
    const k = String(getCellValue(row, col) ?? '');
    if (!index.has(k)) index.set(k, i);
  });
  return matrix.map((cells) => (offset < cells.length ? (index.get(cells[offset]) ?? -1) : -1));
}

/** What a paste with a mode or a preview needs from the grid. */
export interface PasteHost<T> {
  pasteMatrixAt: (startRowIndex: number, startColIndex: number, matrix: string[][], options?: PasteOptions) => PasteResult;
  state: () => GridState<T>;
  pasteKey: string | undefined;
  preview: boolean;
  /** Reports what a paste did */
  report: (result: PasteResult) => void;
}

/** The rows of the matrix as its columns. A short row is padded, so a cell that is not there is blank. */
export function transpose(matrix: string[][]): string[][] {
  const width = matrix.reduce((n, row) => Math.max(n, row.length), 0);
  return Array.from({ length: width }, (_, c) => matrix.map((row) => row[c] ?? ''));
}

/** The state of the opt-in selection features of one grid. The grid draws again when it calls `tick`. */
export function createStore<T>(tick: () => void, say: (text: string) => void, t: () => (key: 'announcePreviewCancelled') => string) {
  let said = 0;
  /** Says text through the grid's live region. The mark makes the same text announce again. */
  const speak = (text: string) => say(text + (++said % 2 ? '' : '​'));
  let added: RangeHighlight[] = [];
  let copied: CellRange | null = null;
  let preview: PendingPreview | null = null;
  let marks: Mark[] = [];
  let seen: unknown[] = [];

  const store = {
    get preview() {
      return preview;
    },
    /** Adds, replaces, removes or clears the highlights that the API made */
    highlight(op: 'add' | 'remove' | 'clear', arg?: RangeHighlight | string) {
      added = op === 'clear' ? [] : op === 'remove' ? added.filter((h) => h.id !== arg) : [...added.filter((h) => h.id !== (arg as RangeHighlight).id), arg as RangeHighlight];
      tick();
    },
    copy(range: CellRange) {
      copied = range;
      tick();
    },
    clearCopy() {
      if (!copied) return;
      copied = null;
      tick();
    },
    /** Holds a paste or fill for the user to confirm */
    ask(changes: PreviewChange[], apply: () => void, cancel?: () => void) {
      copied = null;
      // A preview this one replaces is cancelled, so what it held is let go
      preview?.cancel?.();
      preview = { changes, apply, cancel };
      tick();
    },
    done(apply: boolean) {
      const pending = preview;
      preview = null;
      tick();
      if (apply) pending?.apply();
      else {
        pending?.cancel?.();
        if (pending) speak(t()('announcePreviewCancelled'));
      }
    },
    /** The boxes to draw now. Worked out again only when something they come from changed. */
    marks(s: GridState<T>, highlights: readonly RangeHighlight[] | undefined): readonly Mark[] {
      const now = [highlights, added, copied, preview, s.visibleRows, s.visibleColumns];
      if (now.some((v, i) => v !== seen[i])) {
        seen = now;
        marks = buildMarks(s, [...(highlights ?? []), ...added], copied, preview?.changes);
      }
      return marks;
    },
    /** Pastes `matrix` at the start of `rect` in a mode, and asks first when `preview` is on */
    paste(h: PasteHost<T>, rect: { r0: number; c0: number }, matrix: string[][], special: PasteSpecial = {}) {
      const { mode } = special;
      if (special.transpose) matrix = transpose(matrix);
      const options: PasteOptions = { skipBlanks: special.skipBlanks };
      let row = rect.r0;
      if (mode === 'insert') {
        options.addRows = true;
        row = h.state().visibleRows.length;
      } else if (mode === 'update') {
        const state = h.state();
        const key = h.pasteKey === undefined ? rect.c0 : state.visibleColumns.findIndex((c) => c.key === h.pasteKey);
        options.rowIndexes = matchRows(state, matrix, key, rect.c0);
      }
      const apply = () => h.report(h.pasteMatrixAt(row, rect.c0, matrix, options));
      if (!h.preview) return apply();
      let changes: PreviewChange[] = [];
      h.pasteMatrixAt(row, rect.c0, matrix, { ...options, preview: (c) => (changes = c) });
      if (changes.length === 0) apply();
      else store.ask(changes, apply);
    },
    /** Runs a fill, or asks first when `preview` is on. `revert` runs if the user declines. */
    fill(
      preview: boolean,
      dry: (preview: (changes: PreviewChange[]) => void) => PasteResult,
      go: () => void,
      revert?: () => void
    ) {
      if (!preview) return go();
      let changes: PreviewChange[] = [];
      dry((c) => (changes = c));
      if (changes.length === 0) go();
      else store.ask(changes, go, revert);
    },
  };
  return store;
}

export type SelectionStore<T> = ReturnType<typeof createStore<T>>;
