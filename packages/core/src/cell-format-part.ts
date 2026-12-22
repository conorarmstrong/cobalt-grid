// What a grid does with cell formats beyond drawing them: format the selection, and take formats along with a copy, a paste and a fill.
// It loads when a row has a format or the formatting toolbar is on.
import { isCellEditable } from './cell-editability.js';
import { cellFormatCss, setCellFormats, type CellFormat, type CellFormatChange, type CellFormatPatch } from './cell-format.js';
import type { GridEngine } from './grid-engine.js';
import type { HistoryEntry } from './history.js';
import { formatOf } from './internal/format-of.js';
import type { CellRange, ColumnDef, ColumnKey, GridRow, GridState, RowId } from './types.js';

/** Whether a cell can be edited, for a host with a rule of its own, such as the element's `editable` attribute */
export type CanEdit<T> = (col: ColumnDef<T>, row: GridRow<T>) => boolean;

interface Rect {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

const rectOf = ({ start, end }: CellRange): Rect => ({
  r0: Math.min(start.rowIndex, end.rowIndex),
  r1: Math.max(start.rowIndex, end.rowIndex),
  c0: Math.min(start.colIndex, end.colIndex),
  c1: Math.max(start.colIndex, end.colIndex),
});

const formatAt = <T>(s: GridState<T>, r: number, c: number): CellFormat | undefined => {
  const col = s.visibleColumns[c];
  return col && formatOf(s.visibleRows[r], col.key);
};

/** A cell the user may edit is one they may format */
function change<T>(s: GridState<T>, r: number, c: number, format: CellFormatPatch | null, canEdit?: CanEdit<T>): CellFormatChange | null {
  const row = s.visibleRows[r] as GridRow<T> | undefined;
  const col = s.visibleColumns[c];
  if (!row || !col || (row.kind !== undefined && row.kind !== 'data') || s.readOnly || !(canEdit?.(col, row) ?? isCellEditable(col, row, s.treeData))) return null;
  return { rowId: row.id, colKey: col.key, format };
}

/** Formats the selected cells as one undo step. `patch` may depend on where a cell is in its range. Returns how many cells changed. */
export function formatSelection<T>(engine: GridEngine<T>, patch: CellFormatPatch | null | ((r: number, c: number, range: Rect) => CellFormatPatch | null), canEdit?: CanEdit<T>): number {
  const s = engine.getState();
  const changes: CellFormatChange[] = [];
  const ranges = s.selectionRanges.length > 0 ? s.selectionRanges : s.activeCell ? [{ start: s.activeCell, end: s.activeCell }] : [];
  for (const range of ranges) {
    const rect = rectOf(range);
    for (let r = rect.r0; r <= rect.r1; r++) {
      for (let c = rect.c0; c <= rect.c1; c++) {
        const one = change(s, r, c, typeof patch === 'function' ? patch(r, c, rect) : patch, canEdit);
        if (one) changes.push(one);
      }
    }
  }
  return setCellFormats(engine, changes);
}

/** The format of the active cell, which a toolbar shows */
export function activeFormat<T>(engine: GridEngine<T>): CellFormat {
  const s = engine.getState();
  return (s.activeCell && formatAt(s, s.activeCell.rowIndex, s.activeCell.colIndex)) || {};
}

/** Turns bold, italic, underline, strikethrough or wrap on for the selection, or off when the active cell has it */
export function toggleFormat<T>(engine: GridEngine<T>, key: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'wrap', canEdit?: CanEdit<T>): number {
  return formatSelection(engine, { [key]: !activeFormat(engine)[key] }, canEdit);
}

const KEYS = { b: 'bold', i: 'italic', u: 'underline' } as const;

/** Ctrl or Cmd with B, I or U. True when the key was used, with how many cells it changed told to `done`. */
export function formatKey<T>(engine: GridEngine<T>, e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'preventDefault'>, done: (count: number) => void, canEdit?: CanEdit<T>): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || engine.getState().readOnly) return false;
  const key = KEYS[e.key.toLowerCase() as keyof typeof KEYS];
  if (!key) return false;
  e.preventDefault();
  done(toggleFormat(engine, key, canEdit));
  return true;
}

// ---------- Copy, paste and fill ----------

const plain = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');

/** The last copy made in a grid on this page. A paste of the same text takes the formats of its cells with it. */
let clip: { text: string; keys: Array<ColumnKey | undefined>; cells: Array<Array<CellFormat | undefined>> } | null = null;

export function copied<T>(s: GridState<T>, range: CellRange, text: string, withHeaders = false): void {
  const n = rectOf(range);
  clip = null;
  const cells: Array<Array<CellFormat | undefined>> = withHeaders ? [[]] : [];
  for (let r = n.r0; r <= n.r1; r++) {
    const line = [];
    for (let c = n.c0; c <= n.c1; c++) line.push(formatAt(s, r, c));
    cells.push(line);
  }
  clip = { text: plain(text), keys: s.visibleColumns.slice(n.c0, n.c1 + 1).map((c) => c.key), cells };
}

/** A cell a paste or fill wrote, by key, since the write may have sorted the rows. `r` and `c` say where in the paste, or on show before the fill. */
export interface WrittenCell {
  rowId: RowId;
  colKey: ColumnKey;
  r: number;
  c: number;
}

/**
 * Gives the written cells exactly the format `from` finds, undefined for none and null to leave a cell alone. `before` is the undo step
 * that was on top before the write: formats join the step the write made, or make their own when it made none.
 */
function put<T>(engine: GridEngine<T>, written: readonly WrittenCell[], from: (cell: WrittenCell) => CellFormat | undefined | null, before: HistoryEntry | undefined, label: string): void {
  const changes: CellFormatChange[] = [];
  for (const cell of written) {
    const to = from(cell);
    if (to === null) continue;
    const old = Object.keys(formatOf(engine.getRowById(cell.rowId), cell.colKey) ?? {});
    if (to || old.length > 0) changes.push({ rowId: cell.rowId, colKey: cell.colKey, format: to ? { ...Object.fromEntries(old.map((k) => [k, null])), ...to } : null });
  }
  const top = engine.getHistory().peekUndo();
  setCellFormats(engine, changes, label, top !== before ? top : undefined);
}

/** Call after a paste of `text` with the cells it wrote. Does nothing when the text was not copied from a grid. `byKey` is for JSON, which goes to the columns it names. */
export function pasted<T>(engine: GridEngine<T>, text: string, written: readonly WrittenCell[], before: HistoryEntry | undefined, byKey = false): void {
  if (!clip || clip.text !== plain(text)) return;
  const { cells, keys } = clip;
  const one = cells.length === 1 && cells[0].length === 1;
  put(engine, written, ({ r, c, colKey }) => {
    const at = byKey ? keys.indexOf(colKey) : c;
    return one ? cells[0][0] : cells[r] && at >= 0 && at < cells[r].length ? cells[r][at] : null;
  }, before, 'Paste');
}

/** Call after a fill with the cells it wrote and the state before it. The formats of the source repeat over them. */
export function filled<T>(engine: GridEngine<T>, was: GridState<T>, source: CellRange, written: readonly WrittenCell[], before: HistoryEntry | undefined): void {
  const from = rectOf(source);
  const h = from.r1 - from.r0 + 1;
  const w = from.c1 - from.c0 + 1;
  const wrap = (n: number, size: number) => ((n % size) + size) % size;
  put(engine, written, ({ r, c }) => formatAt(was, from.r0 + wrap(r - from.r0, h), from.c0 + wrap(c - from.c0, w)), before, 'Smart Fill');
}

/** The format as the text of a `style` attribute, for the HTML a copy puts on the clipboard. Excel and Sheets read it. */
export function clipStyle(format: CellFormat): string {
  const css = Object.entries(cellFormatCss(format)).map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`);
  if (format.numberFormat) css.push(`mso-number-format:'${format.numberFormat.replace(/[\\"']/g, (c) => (c === '\\' ? '\\\\' : c === '"' ? '\\0022 ' : '\\0027 '))}'`);
  return css.join(';').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
