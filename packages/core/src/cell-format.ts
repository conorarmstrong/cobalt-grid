import { formatOf } from './internal/format-of.js';
import type { HistoryEntry } from './history.js';
import type { ColumnKey, GridRow, RowId } from './types.js';

// What a cell looks like when someone formats it, or when an Excel file says so. A format is held on the row beside `formulas`, by
// column key, so it follows its row through sorting, filtering, snapshots and export.

export interface CellBorder {
  style: 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
  /** Any CSS colour. Left out, the colour of the text. */
  color?: string;
}

/** The look of one cell. Colours are any CSS colour, and `#rrggbb` is what an import gives. */
export interface CellFormat {
  /** Background colour */
  fill?: string;
  /** Text colour. Left out on a filled cell, black or white is drawn, whichever reads better. */
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** Points, as Excel counts them */
  fontSize?: number;
  fontFamily?: string;
  align?: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  /** Text runs over several lines. The row does not grow by itself. */
  wrap?: boolean;
  /** An Excel number format code such as `#,##0.00` or `dd/mm/yyyy`. It wins over the column's own format. */
  numberFormat?: string;
  borderTop?: CellBorder;
  borderRight?: CellBorder;
  borderBottom?: CellBorder;
  borderLeft?: CellBorder;
}

/** Changes to a format. `null` takes a setting away. */
export type CellFormatPatch = { [K in keyof CellFormat]?: CellFormat[K] | null };

export interface CellFormatChange {
  rowId: RowId;
  colKey: ColumnKey;
  /** Merged into the format the cell has. `null` clears it. */
  format: CellFormatPatch | null;
}

const LINE: Record<CellBorder['style'], string> = {
  thin: '1px solid',
  medium: '2px solid',
  thick: '4px solid',
  dashed: '1px dashed',
  dotted: '1px dotted',
  double: '3px double',
};

const cssCache = [new WeakMap<CellFormat, Record<string, string>>(), new WeakMap<CellFormat, Record<string, string>>()];

/** Black or white, whichever reads better on a `#rrggbb` fill */
function textOn(fill: string): string | undefined {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(fill);
  if (!m) return undefined;
  const [r, g, b] = m.slice(1).map((h) => {
    const v = parseInt(h, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

/**
 * The format as inline CSS, in the form a column's `cellStyle` returns. The number format is not in it. With `onScreen`, a filled cell
 * that names no text colour gets black or white, so it can be read in a light and a dark theme.
 */
export function cellFormatCss(format: CellFormat, onScreen = false): Record<string, string> {
  const cache = cssCache[onScreen ? 1 : 0];
  const known = cache.get(format);
  if (known) return known;
  const css: Record<string, string> = {};
  if (format.fill) css.backgroundColor = format.fill;
  const color = format.color ?? (onScreen && format.fill ? textOn(format.fill) : undefined);
  if (color) css.color = color;
  if (format.bold) css.fontWeight = '700';
  if (format.italic) css.fontStyle = 'italic';
  if (format.underline || format.strikethrough) css.textDecoration = [format.underline && 'underline', format.strikethrough && 'line-through'].filter(Boolean).join(' ');
  if (format.fontSize) css.fontSize = `${format.fontSize}pt`;
  // A name from a file must not end the declaration when this is written out as text
  if (format.fontFamily) css.fontFamily = format.fontFamily.replace(/[;:(){}\\]/g, '');
  if (format.align) css.textAlign = format.align;
  if (format.verticalAlign) css.verticalAlign = format.verticalAlign;
  if (format.wrap) css.whiteSpace = 'normal';
  for (const side of ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'] as const) {
    const b = format[side];
    if (b && LINE[b.style]) css[side] = b.color ? `${LINE[b.style]} ${b.color}` : LINE[b.style];
  }
  cache.set(format, css);
  return css;
}

/** `base` with `patch` applied, or undefined when nothing is left of it. */
export function mergeCellFormat(base: CellFormat | undefined, patch: CellFormatPatch | null): CellFormat | undefined {
  if (!patch) return undefined;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === false) delete out[k];
    else out[k] = v;
  }
  return Object.keys(out).length > 0 ? (out as CellFormat) : undefined;
}

/** What `setCellFormats` needs of a grid. A `GridEngine` is one. */
export interface CellFormatHost<T> {
  getState(): { rawRows: GridRow<T>[]; readOnly?: boolean };
  applyTransaction(tx: { update: GridRow<T>[]; source?: string }): unknown;
  pushUndoAction(label: string, action: { undo(): void; redo(): void }): unknown;
  /** Set on a view made from another grid, such as a transposed one. Its cells cannot be formatted. */
  historySource?: unknown;
}

/**
 * Formats cells, as one undo step. Returns how many cells changed. Rows are found by id among the rows the grid holds, so a
 * pinned row, or a row that a server-side grid loads, is left as it is. With `join`, the change is undone with that step.
 */
export function setCellFormats<T>(engine: CellFormatHost<T>, changes: readonly CellFormatChange[], label = 'Format Cells', join?: HistoryEntry): number {
  // The rows of a transposed view are made from its source, and undo there is the source's, so a format would not last
  if (engine.historySource) return 0;
  const byRow = new Map<RowId, CellFormatChange[]>();
  for (const c of changes) {
    const list = byRow.get(c.rowId);
    if (list) list.push(c);
    else byRow.set(c.rowId, [c]);
  }
  type Formats = Record<ColumnKey, CellFormat | undefined>;
  const before = new Map<RowId, Formats>();
  const after = new Map<RowId, Formats>();
  let count = 0;
  for (const row of engine.getState().rawRows) {
    const list = byRow.get(row.id);
    if (!list) continue;
    // No prototype, so a column named `constructor` is not found in them
    const was: Formats = Object.create(null) as Formats;
    const now: Formats = Object.create(null) as Formats;
    for (const { colKey, format } of list) {
      const old = formatOf(row, colKey);
      const next = mergeCellFormat(colKey in now ? now[colKey] : old, format);
      if (JSON.stringify(next) === JSON.stringify(old)) continue;
      if (!(colKey in now)) count++;
      was[colKey] = old;
      now[colKey] = next;
    }
    if (Object.keys(now).length === 0) continue;
    before.set(row.id, was);
    after.set(row.id, now);
  }
  if (count === 0) return 0;
  // Only the cells of this step are written, so undo leaves values and formats that changed since alone
  const put = (cells: Map<RowId, Formats>): void => {
    const update: GridRow<T>[] = [];
    for (const row of engine.getState().rawRows) {
      const own = cells.get(row.id);
      if (!own) continue;
      const formats: Record<ColumnKey, CellFormat> = { ...row.formats };
      for (const key of Object.keys(own)) {
        const f = own[key];
        if (f) formats[key] = f;
        else delete formats[key];
      }
      update.push({ ...row, formats });
    }
    if (update.length > 0) engine.applyTransaction({ update, source: 'format' });
  };
  put(after);
  const action = { undo: () => put(before), redo: () => put(after) };
  if (join) {
    const own = join.action;
    join.action = own ? { undo: () => (action.undo(), own.undo()), redo: () => (own.redo(), action.redo()) } : action;
  } else engine.pushUndoAction(label, action);
  return count;
}
