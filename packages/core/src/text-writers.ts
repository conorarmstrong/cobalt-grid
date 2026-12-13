import { groupBands, groupDepth } from './column-groups.js';
import { formatCellValue, getCellValue } from './data-pipeline.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { cellText, dataColumns } from './rich-types.js';
import type { ColumnDef, GridRow } from './types.js';
import type { ExportExtraCell } from './export-shaping.js';

// The CSV and JSON writers, apart from `text-io.ts`, because the element's `exportCSV` and
// `exportJSON` are synchronous and so load with the grid, and the rest of that file loads later.

export const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

// ==================== SHARED HELPERS ====================

/** Rows that never carry exportable data. */
export function isSkippedRow<T>(row: GridRow<T>): boolean {
  return row.kind === 'detail' || row.kind === 'loading';
}

export function safeCellValue<T>(row: GridRow<T>, col: ColumnDef<T>): unknown {
  return row.data == null && !col.valueGetter ? undefined : getCellValue(row, col);
}

export function groupLabel<T>(row: GridRow<T>): string {
  const base = String(row.groupValue ?? row.groupKey ?? '');
  return row.groupChildCount !== undefined ? `${base} (${row.groupChildCount})` : base;
}

// ==================== CSV / TSV / JSON EXPORT & IMPORT ====================

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

function escapeCsvCell(value: string, delimiter: string): string {
  if (
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r')
  ) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface CsvExportOptions<T = Record<string, unknown>> {
  includeHeaders?: boolean;
  formatted?: boolean;
  delimiter?: string;
  /**
   * Prefix a single quote to text cells starting with = + - @, so a spreadsheet program does not
   * run them as formulas. Numbers are left alone. Default true.
   */
  sanitizeFormulas?: boolean;
  /** Prepend a UTF-8 byte order mark so Excel detects the encoding. Default false. */
  bom?: boolean;
  /**
   * With headers: write a row for each level of `ColumnDef.groupHeader` above the column names. A
   * group's name is in the first column it covers and the rest of its cells are empty. Default false.
   */
  groupHeaders?: boolean;
  /**
   * Lines to write under a row, one array per line, in the columns from the second. Called for data rows. A line
   * that is text is quoted like any cell. Default none.
   */
  detailRows?: (row: GridRow<T>) => ExportExtraCell[][] | null | undefined;
}

export function exportToCSV<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: CsvExportOptions<T> = {}
): string {
  assertOptionsObject(options, 'exportToCSV(rows, columns, { includeHeaders, delimiter, ... })');
  columns = dataColumns(columns);
  const includeHeaders = options.includeHeaders ?? true;
  const formatted = options.formatted ?? false;
  const delimiter = options.delimiter ?? ',';
  const sanitize = options.sanitizeFormulas ?? true;
  const guard = (s: string, numeric: boolean): string =>
    sanitize && !numeric && FORMULA_TRIGGER.test(s) ? `'${s}` : s;
  const lines: string[] = [];

  if (includeHeaders) {
    const bands = options.groupHeaders ? groupDepth(columns) : 0;
    for (let level = 0; level < bands; level++) {
      const cells = columns.map(() => '');
      for (const band of groupBands(columns, level)) cells[band.start] = escapeCsvCell(guard(band.name, false), delimiter);
      lines.push(cells.join(delimiter));
    }
    lines.push(columns.map((c) => escapeCsvCell(guard(c.title, false), delimiter)).join(delimiter));
  }

  for (const row of rows) {
    if (isSkippedRow(row)) continue;
    const cells = columns.map((col) => {
      const raw = getCellValue(row, col);
      const str = formatted ? formatCellValue(raw, row, col) : raw == null ? '' : cellText(raw, col);
      const numeric = typeof raw === 'number' || (str.startsWith('-') && NUMBER_RE.test(str));
      return escapeCsvCell(guard(str, numeric), delimiter);
    });
    lines.push(cells.join(delimiter));
    if (options.detailRows && row.kind !== 'group') {
      let extra: ExportExtraCell[][] | null | undefined;
      try {
        extra = options.detailRows(row);
      } catch {
        // A callback that fails leaves its row without lines
      }
      for (const line of Array.isArray(extra) ? extra : []) {
        const text = (Array.isArray(line) ? line : []).map((v) => (v === null || v === undefined ? '' : escapeCsvCell(guard(String(v), typeof v === 'number'), delimiter)));
        lines.push(['', ...text].join(delimiter));
      }
    }
  }

  return (options.bom ? '﻿' : '') + lines.join('\r\n');
}

export function exportToTSV<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: Omit<CsvExportOptions<T>, 'delimiter'> = {}
): string {
  assertOptionsObject(options, 'exportToTSV(rows, columns, { includeHeaders, ... })');
  return exportToCSV<T>(rows, columns, { ...options, delimiter: '\t' });
}

/** Sets an own property, so a key such as `__proto__` is data and does not change the prototype. */
export function setOwn(obj: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
}

export interface JsonExportOptions {
  /** Indent with two spaces. Default true. */
  pretty?: boolean;
}

/** One object per exported row, keyed by column key. */
function jsonRecords<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): Record<string, unknown>[] {
  columns = dataColumns(columns);
  return rows
    .filter((r) => !isSkippedRow(r))
    .map((row) => {
      const obj: Record<string, unknown> = {};
      for (const col of columns) {
        // A masked value is never written out, whatever the file
        setOwn(obj, col.key, col.dataType === 'masked' ? cellText(getCellValue(row, col), col) : getCellValue(row, col));
      }
      return obj;
    });
}

// A bigint is written as text, since JSON numbers are read back as doubles and would round it
const jsonValue = (_k: string, v: unknown) => (typeof v === 'bigint' ? v.toString() : v);

export function exportToJSON<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: JsonExportOptions = {}
): string {
  assertOptionsObject(options, 'exportToJSON(rows, columns, { pretty })');
  const pretty = options.pretty ?? true;
  return JSON.stringify(jsonRecords(rows, columns), jsonValue, pretty ? 2 : undefined);
}

/**
 * JSON Lines: one JSON object per line, with a line feed after each, and an empty string for no rows.
 * The objects are the same as those of `exportToJSON`.
 */
export function exportToJSONL<T = Record<string, unknown>>(rows: GridRow<T>[], columns: ColumnDef<T>[]): string {
  return jsonRecords(rows, columns)
    .map((r) => `${JSON.stringify(r, jsonValue)}\n`)
    .join('');
}
