import React, { useEffect, useRef } from 'react';
import { getCellValue, type CellRange, type GridRow, type GridState, type RowId } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { PasteOptions, PasteResult, PreviewChange } from '../../hooks/useCobaltGrid.js';
import type { Translate } from './locale.js';
import type { BulkAction, BulkActionName, PasteMode, PendingPreview, RangeHighlight } from './selectionExtras.js';

// What `selectionToolsPart` in `lazyParts.ts` loads, the first time one of the opt-in selection features is used:
// range highlights, the copy outline, the paste preview, the bulk bar and the paste modes.

/** A box of cells drawn over the rows. `h` is a highlight, `c` the copy outline, `p` a cell a paste would change. */
export interface Mark {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  kind: 'h' | 'c' | 'p';
  color: string;
  label: string;
}

/** Colours come from the app, but a value that could load a file, such as url(), is dropped. */
function safeColor(color: string): string {
  return /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl|oklch|oklab|lab|lch)a?\([\d\s.,%/a-z-]+\))$/i.test(color.trim()) ? color.trim() : '';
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

/** What one row draws: `c0|c1|edges|kind|colour|label` for each box that crosses it, joined by `;`. Empty when none does. */
export function rowMarks(marks: readonly Mark[], rowIndex: number): string {
  let key = '';
  for (const m of marks) {
    if (rowIndex < m.r0 || rowIndex > m.r1) continue;
    if (key) key += ';';
    key += `${m.c0}|${m.c1}|${rowIndex === m.r0 ? 1 : 0}${rowIndex === m.r1 ? 1 : 0}|${m.kind}|${encodeURIComponent(m.color)}|${encodeURIComponent(m.label)}`;
  }
  return key;
}

interface Piece {
  c0: number;
  c1: number;
  top: boolean;
  bottom: boolean;
  kind: string;
  color: string;
  label: string;
}
const parsed = new Map<string, Piece[]>();

function parse(key: string): Piece[] {
  let pieces = parsed.get(key);
  if (!pieces) {
    pieces = key.split(';').map((part) => {
      const [c0, c1, edges, kind, color, label] = part.split('|');
      return { c0: Number(c0), c1: Number(c1), top: edges[0] === '1', bottom: edges[1] === '1', kind, color: decodeURIComponent(color), label: decodeURIComponent(label) };
    });
    if (parsed.size > 400) parsed.clear();
    parsed.set(key, pieces);
  }
  return pieces;
}

/** The boxes that sit in one cell. Put it inside the cell. */
export function markAt(key: string, colIndex: number): React.ReactNode {
  const out: React.ReactNode[] = [];
  for (const p of parse(key)) {
    if (colIndex < p.c0 || colIndex > p.c1) continue;
    const start = colIndex === p.c0;
    let cls = `cg-mark cg-mark-${p.kind}`;
    if (p.top) cls += ' cg-mark-top';
    if (p.bottom) cls += ' cg-mark-bottom';
    if (start) cls += ' cg-mark-start';
    if (colIndex === p.c1) cls += ' cg-mark-end';
    out.push(
      <span key={out.length} className={cls} style={p.color ? ({ '--cg-mark-color': p.color } as React.CSSProperties) : undefined} data-mark={p.kind}>
        {p.label && p.top && start && <span className="cg-sr-only">{p.label}</span>}
      </span>
    );
  }
  return out.length > 0 ? <>{out}</> : null;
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

/** The state of the opt-in selection features of one grid. The grid draws again when it calls `tick`. */
export function createStore<T>(tick: () => void) {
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
      preview = { changes, apply, cancel };
      tick();
    },
    done(apply: boolean) {
      const pending = preview;
      preview = null;
      tick();
      if (apply) pending?.apply();
      else pending?.cancel?.();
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
    /** What one row draws, for the boxes of the last call to `marks` */
    rowMarks: (rowIndex: number) => (marks.length > 0 ? rowMarks(marks, rowIndex) : undefined),
    /** Pastes `matrix` at the start of `rect` in a mode, and asks first when `preview` is on */
    paste(h: PasteHost<T>, rect: { r0: number; c0: number }, matrix: string[][], mode?: PasteMode) {
      const options: PasteOptions = {};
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

const SHOWN_CHANGES = 8;

function show(v: unknown): string {
  const text = v === undefined || v === null ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return text.length > 40 ? `${text.slice(0, 39)}...` : text;
}

/** Lists the cells a paste or fill would change, and waits for Enter or Escape. */
export function ChangePreview({
  preview,
  titles,
  rowCount,
  t,
  onDone,
}: {
  preview: PendingPreview;
  /** Rows on show. A change past them is in a row the paste adds. */
  rowCount: number;
  /** Column titles by key */
  titles: ReadonlyMap<string, string>;
  t: Translate;
  /** Called when the user has chosen, with whether to apply */
  onDone: (apply: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  const { changes } = preview;
  return (
    <div
      ref={ref}
      className="cg-preview"
      role="dialog"
      aria-label={t('previewTitle', { count: changes.length })}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onDone(false);
        } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          e.stopPropagation();
          onDone(true);
        }
      }}
    >
      <div className="cg-preview-head">
        <strong>{t('previewTitle', { count: changes.length })}</strong>
        <span className="cg-preview-hint">{t('previewHint')}</span>
      </div>
      <table className="cg-preview-table">
        <thead>
          <tr>
            <th scope="col">{t('previewRow')}</th>
            <th scope="col">{t('previewColumn')}</th>
            <th scope="col">{t('previewFrom')}</th>
            <th scope="col">{t('previewTo')}</th>
          </tr>
        </thead>
        <tbody>
          {changes.slice(0, SHOWN_CHANGES).map((c, i) => (
            <tr key={i}>
              <td>{c.rowIndex >= rowCount ? '+' : c.rowIndex + 1}</td>
              <td>{titles.get(c.colKey) ?? c.colKey}</td>
              <td>{show(c.before)}</td>
              <td>{show(c.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {changes.length > SHOWN_CHANGES && <div className="cg-preview-more">{t('previewMore', { count: changes.length - SHOWN_CHANGES })}</div>}
      <div className="cg-preview-actions">
        <button type="button" className="cg-btn" onClick={() => onDone(true)}>
          {t('previewApply')}
        </button>
        <button type="button" className="cg-btn" onClick={() => onDone(false)}>
          {t('previewCancel')}
        </button>
      </div>
    </div>
  );
}

/** The bar that shows while rows are selected, with buttons that act on them. */
export function BulkBar<T>({
  actions,
  rowIds,
  api,
  readOnly,
  t,
}: {
  actions: true | readonly (BulkActionName | BulkAction<T>)[];
  rowIds: ReadonlySet<RowId>;
  api: CobaltGridApi<T>;
  readOnly: boolean;
  t: Translate;
}) {
  const list = actions === true ? (['export', 'delete'] as const) : actions;
  const ids = Array.from(rowIds);
  const rows = (): GridRow<T>[] => ids.map((id) => api.engine.getRowById(id)).filter((r): r is GridRow<T> => r !== undefined);
  const buttons: BulkAction<T>[] = [];
  for (const a of list) {
    if (a === 'export') buttons.push({ key: 'export', label: t('bulkExport'), onSelect: () => void api.exportAs('csv', { rows: 'selected' }) });
    else if (a === 'delete') {
      if (!readOnly) buttons.push({ key: 'delete', label: t('bulkDelete'), danger: true, onSelect: () => api.deleteRows(ids) });
    } else buttons.push(a);
  }
  return (
    <div className="cg-bulk-bar" role="toolbar" aria-label={t('bulkLabel')}>
      <span className="cg-bulk-count" role="status">
        {t('bulkSelected', { count: ids.length })}
      </span>
      {buttons.map((b) => (
        <button key={b.key} type="button" className={b.danger ? 'cg-btn cg-btn-danger' : 'cg-btn'} onClick={() => b.onSelect({ rows: rows(), rowIds: ids, api })}>
          {b.label}
        </button>
      ))}
      <button type="button" className="cg-btn" onClick={() => api.engine.setSelectedRowIds([])}>
        {t('bulkClear')}
      </button>
    </div>
  );
}

/** The paste preview and the bulk bar. One element for the grid to render, so its own code stays small. */
export function Overlays<T>({
  store,
  state,
  api,
  bulkActions,
  focus,
  t,
}: {
  store: SelectionStore<T>;
  state: GridState<T>;
  api: CobaltGridApi<T>;
  bulkActions: boolean | readonly (BulkActionName | BulkAction<T>)[] | undefined;
  focus: () => void;
  t: Translate;
}) {
  const pending = store.preview;
  // The outline goes when the rows change, which a paste, an edit, a sort and a filter all do
  useEffect(() => store.clearCopy(), [store, state.visibleRows, state.dataVersion]);
  return (
    <>
      {pending && (
        <ChangePreview
          preview={pending}
          titles={new Map(state.visibleColumns.map((c) => [c.key, c.title]))}
          rowCount={state.visibleRows.length}
          t={t}
          onDone={(apply) => {
            focus();
            store.done(apply);
          }}
        />
      )}
      {bulkActions && state.selectedRowIds.size > 0 && <BulkBar<T> actions={bulkActions} rowIds={state.selectedRowIds} api={api} readOnly={state.readOnly} t={t} />}
    </>
  );
}
