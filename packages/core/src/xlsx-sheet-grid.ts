import { cellFormatCss, type CellFormat } from './cell-format.js';
import type { ColourScale } from './colour-scale.js';
import { shiftFormulaReferences } from './formula-ref-shift.js';
import type { XlsxImportSheet } from './io-engine.js';
import type { CellMerge, ConditionalFormat } from './sheet-tools.js';
import { setOwn } from './text-writers.js';
import type { CellDataType, ColumnDef, GridRow } from './types.js';

type Rec = Record<string, unknown>;

/** A sheet of an Excel file, ready to hand to a grid. */
export interface SheetGrid {
  /** Types are read from the values, widths and header colours from the file */
  columns: ColumnDef<Rec>[];
  /** Every row under the header, blank ones too, so a formula's row numbers stay right. Each carries its cell formats. */
  rows: GridRow<Rec>[];
  merges: CellMerge[];
  conditionalFormats: ConditionalFormat[];
  colourScales: ColourScale[];
}

function isIsoDate(v: unknown): boolean {
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/.test(v);
}

function inferType(values: Iterable<unknown>): CellDataType {
  let kind: CellDataType | null = null;
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    if (typeof v === 'string' && v.startsWith('=')) continue;
    const k: CellDataType =
      typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : isIsoDate(v) ? 'date' : 'text';
    if (kind === null) kind = k;
    else if (kind !== k) return 'text';
  }
  return kind ?? 'text';
}

/** How far past the last value a run of filled or bordered blank rows is kept */
const MAX_BLANK_ROWS = 200;

/**
 * Turns a sheet read by `importFromXlsx` into columns and rows for a grid, with the colours, fonts, borders, number formats, merged
 * cells, column widths and row heights of the file. A sheet read from `.xls` or `.xlsb` gives its values alone.
 */
export function sheetToGrid(sheet: XlsxImportSheet): SheetGrid {
  const { headers, matrix, look } = sheet;
  const start = sheet.firstDataRow;
  const end = Math.max(matrix.length, Math.min(look?.rows ?? 0, matrix.length + MAX_BLANK_ROWS));
  const rows: GridRow<Rec>[] = [];
  for (let r = start; r < end; r++) {
    const data: Rec = {};
    let formats: Record<string, CellFormat> | undefined;
    headers.forEach((h, c) => {
      const v = matrix[r]?.[c] ?? null;
      setOwn(data, h, start > 0 && typeof v === 'string' && v.length > 1 && v.startsWith('=') ? shiftFormulaReferences(v, -start, 0, true) : v);
      const f = look?.at(r, c);
      if (f) setOwn((formats ??= {}), h, f);
    });
    const row: GridRow<Rec> = { id: `r${r - start}`, data, kind: 'data' };
    if (formats) row.formats = formats;
    const height = look?.heights.get(r);
    if (height !== undefined) row.height = height;
    rows.push(row);
  }

  const columns = headers.map((h, c): ColumnDef<Rec> => {
    const col: ColumnDef<Rec> = { key: h, title: h, dataType: inferType(rows.map((r) => r.data[h])), editable: true };
    const width = look?.widths.get(c);
    if (width !== undefined) col.width = Math.max(24, width);
    if (look?.hidden.has(c)) col.hidden = true;
    const head = start > 0 ? look?.at(start - 1, c) : undefined;
    if (head) {
      // The header keeps its own size and place, so only what colours it is taken
      const css = cellFormatCss({ fill: head.fill, color: head.color, bold: head.bold, italic: head.italic, underline: head.underline }, true);
      if (Object.keys(css).length > 0) col.headerStyle = css;
    }
    return col;
  });

  const merges: CellMerge[] = [];
  for (const m of look?.merges ?? []) {
    // One that starts in the header or above it has no cell of the grid to start from
    if (m.r0 < start || m.r0 >= end || m.c0 >= headers.length) continue;
    merges.push({ rowId: rows[m.r0 - start].id, colKey: headers[m.c0], rowSpan: Math.min(m.r1, end - 1) - m.r0 + 1, colSpan: Math.min(m.c1, headers.length - 1) - m.c0 + 1 });
  }

  // A rule of the grid runs down a whole column, so one that covers only some of the rows is left out
  const over = (ranges: NonNullable<typeof look>['rules'][number]['ranges']): string[] =>
    ranges.flatMap((g) => (g.r0 <= start && g.r1 >= matrix.length - 1 ? headers.slice(g.c0, g.c1 + 1) : []));
  const conditionalFormats: ConditionalFormat[] = [];
  const colourScales: ColourScale[] = [];
  look?.rules.forEach((rule, i) => {
    const keys = over(rule.ranges);
    if (keys.length === 0) return;
    if (rule.colours) {
      // Excel runs one scale over the whole range, and the grid runs one for each column
      if (keys.length === 1) colourScales.push({ id: `xlsx-${i}`, columns: keys, colours: rule.colours, ...rule.ends });
    } else if (rule.operator && rule.style) {
      conditionalFormats.push({ id: `xlsx-${i}`, columns: keys, operator: rule.operator, value: rule.value, valueTo: rule.valueTo, style: rule.style });
    }
  });
  return { columns, rows, merges, conditionalFormats, colourScales };
}
