import { formatCellValue, getCellValue } from './data-pipeline.js';
import { markWrittenAsUtc } from './dates.js';
import { cellText, dataColumns } from './rich-types.js';
import type { ColumnDef, GridRow } from './types.js';

// CSV, JSON, Markdown and HTML. These are small, so the grid holds them from the start.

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

export interface ExportOptions {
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
}

/** Column definitions can come from a server, so an alignment is checked before it goes into markup. */
export function isAlign(a: unknown): boolean {
  return a === 'left' || a === 'center' || a === 'right';
}

export function exportToCSV<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: ExportOptions = {}
): string {
  columns = dataColumns(columns);
  const includeHeaders = options.includeHeaders ?? true;
  const formatted = options.formatted ?? false;
  const delimiter = options.delimiter ?? ',';
  const sanitize = options.sanitizeFormulas ?? true;
  const guard = (s: string, numeric: boolean): string =>
    sanitize && !numeric && FORMULA_TRIGGER.test(s) ? `'${s}` : s;
  const lines: string[] = [];

  if (includeHeaders) {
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
  }

  return (options.bom ? '﻿' : '') + lines.join('\r\n');
}

export function exportToTSV<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: Omit<ExportOptions, 'delimiter'> = {}
): string {
  return exportToCSV(rows, columns, { ...options, delimiter: '\t' });
}

/** Sets an own property, so a key such as `__proto__` is data and does not change the prototype. */
export function setOwn(obj: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(obj, key, { value, writable: true, enumerable: true, configurable: true });
}

export function exportToJSON<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  pretty = true
): string {
  columns = dataColumns(columns);
  const records = rows
    .filter((r) => !isSkippedRow(r))
    .map((row) => {
      const obj: Record<string, unknown> = {};
      for (const col of columns) {
        // A masked value is never written out, whatever the file
        setOwn(obj, col.key, col.dataType === 'masked' ? cellText(getCellValue(row, col), col) : getCellValue(row, col));
      }
      return obj;
    });
  // A bigint is written as text, since JSON numbers are read back as doubles and would round it
  return JSON.stringify(records, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), pretty ? 2 : undefined);
}

const CSV_DELIMITER_CANDIDATES = [',', ';', '\t', '|'];

/**
 * Guess the delimiter from the first lines of the text. Quote aware.
 * Falls back to a comma.
 */
export function detectDelimiter(text: string): string {
  const sample = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).slice(0, 65536);
  const lines: Map<string, number>[] = [];
  let counts = new Map<string, number>();
  let inQuotes = false;
  for (let i = 0; i < sample.length && lines.length < 20; i++) {
    const ch = sample[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && sample[i + 1] === '\n') i++;
        lines.push(counts);
        counts = new Map();
      } else if (CSV_DELIMITER_CANDIDATES.includes(ch)) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
    }
  }
  if (counts.size > 0 && lines.length < 20) lines.push(counts);
  const nonEmpty = lines.filter((l) => l.size > 0);
  if (nonEmpty.length === 0) return ',';

  let best = ',';
  let bestScore = 0;
  for (const cand of CSV_DELIMITER_CANDIDATES) {
    // A delimiter is in the header too. Commas only in the data are decimal commas.
    if (!nonEmpty[0].has(cand)) continue;
    const per = lines.map((l) => l.get(cand) ?? 0);
    const freq = new Map<number, number>();
    for (const c of per) if (c > 0) freq.set(c, (freq.get(c) ?? 0) + 1);
    let modeCount = 0;
    let modeFreq = 0;
    for (const [c, f] of freq) {
      if (f > modeFreq || (f === modeFreq && c > modeCount)) {
        modeCount = c;
        modeFreq = f;
      }
    }
    const score = modeCount * modeFreq * modeFreq;
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

/** Parse an ISO date or date time. Text without a zone designator is read as UTC. */
export function parseIsoText(t: string): Date {
  // JavaScript reads 30 February as 2 March and 24:00 as the next day. Those are not dates.
  const asWritten = new Date(`${t.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(asWritten.getTime()) || asWritten.toISOString().slice(0, 10) !== t.slice(0, 10)) return new Date(NaN);
  if (t.length === 10) return asWritten;
  if (Number(t.slice(11, 13)) > 23) return new Date(NaN);
  const iso = t.replace(' ', 'T');
  if (/(?:Z|[+-]\d{2}:?\d{2})$/.test(iso)) return new Date(iso);
  return markWrittenAsUtc(new Date(`${iso}Z`));
}

const NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const DECIMAL_COMMA_RE = /^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$/;
export const ISO_DATE_RE =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Convert a CSV text cell into a number, boolean, Date (ISO input) or the original string. */
function inferCsvValue(s: string, decimal: '.' | ',' = '.'): unknown {
  let t = s.trim();
  if (t === '') return s;
  if (decimal === ',' && DECIMAL_COMMA_RE.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  if (NUMBER_RE.test(t) && !/^[+-]?0\d/.test(t)) {
    const n = Number(t);
    if (Number.isFinite(n)) return n;
  }
  const lower = t.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (ISO_DATE_RE.test(t)) {
    const d = parseIsoText(t);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return s;
}

export interface CsvImportOptions {
  /** A single delimiter character, or 'auto' to detect among , ; tab |. Default ','. */
  delimiter?: string;
  hasHeaders?: boolean;
  /** Convert numbers, booleans and ISO dates (to Date) instead of returning strings. Default false. */
  inferTypes?: boolean;
  /** The decimal mark used when inferring numbers. With ',' both 1,5 and 1.234,50 read as numbers. Default '.'. */
  decimal?: '.' | ',';
}

/** Something the import changed or left out. `row` counts lines of data from 1, the header being row 1. */
export interface ImportWarning {
  row?: number;
  message: string;
}

/**
 * RFC 4180 compliant CSV parser supporting quoted fields, escaped quotes,
 * embedded newlines, CRLF, BOM stripping, delimiter auto-detection, and
 * automatic header mapping.
 */
export function importFromCSV(
  csvText: string,
  options?: CsvImportOptions & { inferTypes?: false }
): { headers: string[]; records: Record<string, string>[]; delimiter: string; warnings: ImportWarning[] };
export function importFromCSV(
  csvText: string,
  options: CsvImportOptions & { inferTypes: true }
): { headers: string[]; records: Record<string, unknown>[]; delimiter: string; warnings: ImportWarning[] };
export function importFromCSV(
  csvText: string,
  options: CsvImportOptions = {}
): { headers: string[]; records: Record<string, unknown>[]; delimiter: string; warnings: ImportWarning[] } {
  const warnings: ImportWarning[] = [];
  const text = csvText.charCodeAt(0) === 0xfeff ? csvText.slice(1) : csvText;
  const requested = options.delimiter ?? ',';
  const delimiter = requested === 'auto' ? detectDelimiter(text) : requested;
  const hasHeaders = options.hasHeaders ?? true;
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;
  let fieldQuoted = false;
  let quoteRow = 0;

  const endField = (): void => {
    currentRow.push(currentField);
    currentField = '';
    fieldQuoted = false;
  };
  const endRow = (): void => {
    endField();
    rows.push(currentRow);
    currentRow = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"' && currentField === '' && !fieldQuoted) {
      inQuotes = true;
      quoteRow = rows.length + 1;
      fieldQuoted = true;
    } else if (ch === delimiter) {
      endField();
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      endRow();
    } else if (ch === '\n') {
      endRow();
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    warnings.push({
      row: quoteRow,
      message: `A quoted field starting on line ${quoteRow} has no closing quote, so the rest of the file was read into it`,
    });
  }
  if (currentField.length > 0 || currentRow.length > 0 || fieldQuoted) {
    endRow();
  }

  const nonEmpty = rows.filter((r) => !(r.length === 1 && r[0] === ''));
  if (nonEmpty.length === 0) return { headers: [], records: [], delimiter, warnings };

  const headers = hasHeaders
    ? uniqueHeaders(nonEmpty[0].map((h, i) => h.trim() || `col_${i}`))
    : nonEmpty[0].map((_, i) => `col_${i}`);

  const dataRows = hasHeaders ? nonEmpty.slice(1) : nonEmpty;
  const infer = options.inferTypes ?? false;
  const decimal = options.decimal ?? '.';
  const records = dataRows.map((cells, n) => {
    if (cells.length > headers.length) {
      const extra = cells.length - headers.length;
      warnings.push({
        row: n + (hasHeaders ? 2 : 1),
        message: `Row has ${cells.length} cells but there are ${headers.length} headers, so ${extra} extra ${extra === 1 ? 'cell was' : 'cells were'} dropped`,
      });
    }
    const rec: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      const cell = cells[i] ?? '';
      setOwn(rec, h, infer ? inferCsvValue(cell, decimal) : cell);
    });
    return rec;
  });

  return { headers, records, delimiter, warnings };
}

/** Make header names unique by suffixing repeats with _2, _3 and so on. */
export function uniqueHeaders(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((h) => {
    let out = h;
    for (let n = 2; used.has(out); n++) out = `${h}_${n}`;
    used.add(out);
    return out;
  });
}

// ==================== MARKDOWN / HTML EXPORT ====================

export interface TableTextOptions {
  /** Use column formatters and data types for display text. Default true. */
  formatted?: boolean;
}

function displayCell<T>(
  row: GridRow<T>,
  col: ColumnDef<T>,
  colIndex: number,
  formatted: boolean
): string {
  if (row.kind === 'group' && colIndex === 0) return groupLabel(row);
  const raw = safeCellValue(row, col);
  if (raw == null) return '';
  return formatted ? formatCellValue(raw, row, col) : cellText(raw, col);
}

/** GitHub flavoured Markdown table. Pipes and newlines are escaped. */
export function exportToMarkdown<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: TableTextOptions = {}
): string {
  columns = dataColumns(columns);
  const formatted = options.formatted ?? true;
  const esc = (s: string): string =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/[|[\]]/g, '\\$&')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\r\n|\r|\n/g, '<br>');
  const lines: string[] = [];
  lines.push(`| ${columns.map((c) => esc(c.title)).join(' | ')} |`);
  lines.push(
    `| ${columns
      .map((c) => (c.align === 'right' ? '---:' : c.align === 'center' ? ':---:' : '---'))
      .join(' | ')} |`
  );
  for (const row of rows) {
    if (isSkippedRow(row)) continue;
    const cells = columns.map((col, ci) => {
      const text = esc(displayCell(row, col, ci, formatted));
      return row.kind === 'group' && text !== '' ? `**${text}**` : text;
    });
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}

function htmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Clean, escaped HTML table with thead and tbody. */
export function exportToHTML<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: TableTextOptions = {}
): string {
  columns = dataColumns(columns);
  const formatted = options.formatted ?? true;
  const alignAttr = (c: ColumnDef<T>): string =>
    isAlign(c.align) ? ` style="text-align:${c.align}"` : '';
  const out: string[] = ['<table>', '<thead>', '<tr>'];
  for (const c of columns) out.push(`<th${alignAttr(c)}>${htmlEscape(c.title)}</th>`);
  out.push('</tr>', '</thead>', '<tbody>');
  for (const row of rows) {
    if (isSkippedRow(row)) continue;
    out.push('<tr>');
    columns.forEach((col, ci) => {
      const text = htmlEscape(displayCell(row, col, ci, formatted)).replace(/\r\n|\r|\n/g, '<br>');
      const inner = row.kind === 'group' && text !== '' ? `<strong>${text}</strong>` : text;
      out.push(`<td${alignAttr(col)}>${inner}</td>`);
    });
    out.push('</tr>');
  }
  out.push('</tbody>', '</table>');
  return out.join('\n');
}
