import { compileColumnFilter } from './data-pipeline.js';
import type { CellSpanInfo } from './enterprise-engine.js';
import type { ColumnDef, ColumnKey, FilterCondition, GridRow, RowId } from './types.js';

// Notes, merged cells and conditional formats for a sheet. Plain data and pure functions, so a
// grid can keep them in its own state and an app can store them as it likes.

// ==================== NOTES ====================

/** A note on one cell. It follows its row through sorting and filtering. */
export interface CellNote {
  rowId: RowId;
  colKey: ColumnKey;
  text: string;
}

const SEP = '\u0001';

/** The key `noteMap` uses for a cell */
export function cellNoteKey(rowId: RowId, colKey: ColumnKey): string {
  return `${String(rowId)}${SEP}${colKey}`;
}

/** The notes by cell. A later note on the same cell wins. */
export function noteMap(notes: readonly CellNote[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const n of notes) if (n.text.trim() !== '') map.set(cellNoteKey(n.rowId, n.colKey), n.text);
  return map;
}

/** The notes with one cell set. Empty text, or null, removes the note. */
export function withCellNote(notes: readonly CellNote[], rowId: RowId, colKey: ColumnKey, text: string | null): CellNote[] {
  const key = cellNoteKey(rowId, colKey);
  const rest = notes.filter((n) => cellNoteKey(n.rowId, n.colKey) !== key);
  return text === null || text.trim() === '' ? rest : [...rest, { rowId, colKey, text }];
}

// ==================== MERGED CELLS ====================

/**
 * A block of cells drawn as one. The top left cell is `rowId` and `colKey`, and the block runs over the
 * rows and columns that follow it in the current view. The cells it covers keep their data.
 */
export interface CellMerge {
  rowId: RowId;
  colKey: ColumnKey;
  rowSpan: number;
  colSpan: number;
}

/** A block of cells by position in the current view. Corners are included. */
export interface CellBlock {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

const blockedRow = (row: GridRow<unknown> | undefined) => !row || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading';

function merged(rows: ReadonlyArray<GridRow<unknown>>, columns: ReadonlyArray<ColumnDef<unknown>>, m: CellMerge) {
  const r = rows.findIndex((row) => row.id === m.rowId);
  const c = columns.findIndex((col) => col.key === m.colKey);
  return r < 0 || c < 0 ? null : { r, c, rs: m.rowSpan, cs: m.colSpan };
}

/**
 * Adds the merges to the spans the columns gave. A merge is cut short at the edge of the grid and at
 * a group or detail row, and left out when it would touch a cell another span owns. Returns `spans` itself.
 */
export function applyCellMerges<T>(
  spans: Map<string, CellSpanInfo>,
  merges: readonly CellMerge[],
  rows: ReadonlyArray<GridRow<T>>,
  columns: ReadonlyArray<ColumnDef<T>>
): Map<string, CellSpanInfo> {
  if (merges.length === 0) return spans;
  const rowAt = new Map<string, number>();
  rows.forEach((r, i) => rowAt.set(String(r.id), i));
  const colAt = new Map<string, number>();
  columns.forEach((c, i) => colAt.set(c.key, i));
  for (const m of merges) {
    const r = rowAt.get(String(m.rowId));
    const c = colAt.get(m.colKey);
    if (r === undefined || c === undefined || blockedRow(rows[r] as GridRow<unknown>)) continue;
    let rs = Math.min(Math.max(1, Math.floor(m.rowSpan) || 1), rows.length - r);
    const cs = Math.min(Math.max(1, Math.floor(m.colSpan) || 1), columns.length - c);
    for (let dr = 0; dr < rs; dr++) {
      if (dr > 0 && blockedRow(rows[r + dr] as GridRow<unknown>)) {
        rs = dr;
        break;
      }
    }
    // A merge that would touch a cell another span owns is left out
    let free = true;
    for (let dr = 0; dr < rs && free; dr++) for (let dc = 0; dc < cs && free; dc++) free = !spans.has(`${r + dr}:${c + dc}`);
    if (!free || (rs === 1 && cs === 1)) continue;
    spans.set(`${r}:${c}`, { colSpan: cs, rowSpan: rs, covered: false });
    for (let dr = 0; dr < rs; dr++) {
      for (let dc = 0; dc < cs; dc++) if (dr > 0 || dc > 0) spans.set(`${r + dr}:${c + dc}`, { colSpan: 1, rowSpan: 1, covered: true });
    }
  }
  return spans;
}

const overlaps = (a: CellBlock, b: CellBlock) => a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1;

function blockOf(rows: ReadonlyArray<GridRow<unknown>>, columns: ReadonlyArray<ColumnDef<unknown>>, m: CellMerge): CellBlock | null {
  const at = merged(rows, columns, m);
  return at ? { r0: at.r, c0: at.c, r1: at.r + Math.max(1, m.rowSpan) - 1, c1: at.c + Math.max(1, m.colSpan) - 1 } : null;
}

/**
 * The merges with `block` merged. Merges it overlaps are replaced. Returns null when the block is a
 * single cell, runs over a group or detail row, or is off the grid, so there is nothing to merge.
 */
export function mergeBlock<T>(
  merges: readonly CellMerge[],
  rows: ReadonlyArray<GridRow<T>>,
  columns: ReadonlyArray<ColumnDef<T>>,
  block: CellBlock
): CellMerge[] | null {
  const b: CellBlock = {
    r0: Math.min(block.r0, block.r1),
    r1: Math.max(block.r0, block.r1),
    c0: Math.min(block.c0, block.c1),
    c1: Math.max(block.c0, block.c1),
  };
  if ((b.r0 === b.r1 && b.c0 === b.c1) || b.r0 < 0 || b.c0 < 0 || b.r1 >= rows.length || b.c1 >= columns.length) return null;
  for (let r = b.r0; r <= b.r1; r++) if (blockedRow(rows[r] as GridRow<unknown>)) return null;
  const keep = merges.filter((m) => {
    const o = blockOf(rows as ReadonlyArray<GridRow<unknown>>, columns as ReadonlyArray<ColumnDef<unknown>>, m);
    return !o || !overlaps(o, b);
  });
  return [...keep, { rowId: rows[b.r0].id, colKey: columns[b.c0].key, rowSpan: b.r1 - b.r0 + 1, colSpan: b.c1 - b.c0 + 1 }];
}

/** The merges without those that touch `block`. The same array comes back when none do. */
export function unmergeBlock<T>(
  merges: readonly CellMerge[],
  rows: ReadonlyArray<GridRow<T>>,
  columns: ReadonlyArray<ColumnDef<T>>,
  block: CellBlock
): readonly CellMerge[] {
  const b: CellBlock = {
    r0: Math.min(block.r0, block.r1),
    r1: Math.max(block.r0, block.r1),
    c0: Math.min(block.c0, block.c1),
    c1: Math.max(block.c0, block.c1),
  };
  const keep = merges.filter((m) => {
    const o = blockOf(rows as ReadonlyArray<GridRow<unknown>>, columns as ReadonlyArray<ColumnDef<unknown>>, m);
    return !o || !overlaps(o, b);
  });
  return keep.length === merges.length ? merges : keep;
}

// ==================== CONDITIONAL FORMATS ====================

/** How a matching cell is drawn. Colours are any CSS colour. */
export interface ConditionalFormatStyle {
  color?: string;
  backgroundColor?: string;
  bold?: boolean;
  italic?: boolean;
  strikethrough?: boolean;
}

/**
 * A rule that styles the cells whose value passes a test. The test is a filter condition, so the
 * operators and the way values are read are those of the column filter.
 */
export interface ConditionalFormat extends FilterCondition {
  /** Names the rule, for removing it and as the key in a list */
  id: string;
  /** The columns it applies to. Left out, every column. */
  columns?: ColumnKey[];
  style: ConditionalFormatStyle;
}

/** The inline style for a `ConditionalFormatStyle` */
export function conditionalFormatCss(style: ConditionalFormatStyle): Record<string, string> {
  const css: Record<string, string> = {};
  if (style.color) css.color = style.color;
  if (style.backgroundColor) css.backgroundColor = style.backgroundColor;
  if (style.bold) css.fontWeight = '700';
  if (style.italic) css.fontStyle = 'italic';
  if (style.strikethrough) css.textDecoration = 'line-through';
  return css;
}

/**
 * Turns the rules into one function that gives the style of a cell, or undefined when no rule
 * matches. Each rule is compiled once. Every matching rule applies, and a later rule wins where
 * two set the same property. The cost of a cell is one test per rule that names its column.
 */
export function compileConditionalFormats<T>(
  rules: readonly ConditionalFormat[],
  columns: ReadonlyArray<ColumnDef<T>>
): (row: GridRow<T>, column: ColumnDef<T>) => Record<string, string> | undefined {
  const byColumn = new Map<string, Array<{ test: (row: GridRow<T>) => boolean; css: Record<string, string> }>>();
  const make = (rule: ConditionalFormat, column: ColumnDef<T>) => ({
    test: compileColumnFilter(
      { colKey: column.key, operator: rule.operator, value: rule.value, valueTo: rule.valueTo, caseSensitive: rule.caseSensitive },
      column
    ),
    css: conditionalFormatCss(rule.style),
  });
  for (const column of columns) {
    const list = [];
    for (const rule of rules) {
      if (rule.columns ? rule.columns.includes(column.key) : true) list.push(make(rule, column));
    }
    if (list.length) byColumn.set(column.key, list);
  }
  return (row, column) => {
    const list = byColumn.get(column.key);
    if (!list || row.kind === 'group' || row.kind === 'detail') return undefined;
    let out: Record<string, string> | undefined;
    for (const item of list) {
      if (item.test(row)) out = { ...out, ...item.css };
    }
    return out;
  };
}

/** Whether a rule can be read: it has an id, a style and an operator. */
export function isConditionalFormat(value: unknown): value is ConditionalFormat {
  const v = value as Partial<ConditionalFormat> | null;
  return !!v && typeof v.id === 'string' && typeof v.operator === 'string' && typeof v.style === 'object' && v.style !== null;
}
