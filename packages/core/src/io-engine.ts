import { currencyDecimals } from './number-format.js';
import { markWrittenAsUtc, plainText, toWallClockMs } from './dates.js';
import { formatCellValue, getCellValue } from './data-pipeline.js';
import { colIndexToLetter, isSelfContainedFormula, shiftFormulaReferences } from './formula-engine.js';
import type { ColumnDef, GridRow } from './types.js';
import { ZipStreamWriter, crc32Update } from './zip-writer.js';

/** Worksheet row of the first data row (row 1 is the header) */
const FIRST_DATA_ROW = 2;

// ==================== SHARED HELPERS ====================

/** Rows that never carry exportable data. */
function isSkippedRow<T>(row: GridRow<T>): boolean {
  return row.kind === 'detail' || row.kind === 'loading';
}

function safeCellValue<T>(row: GridRow<T>, col: ColumnDef<T>): unknown {
  return row.data == null && !col.valueGetter ? undefined : getCellValue(row, col);
}

function groupLabel<T>(row: GridRow<T>): string {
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
function isAlign(a: unknown): boolean {
  return a === 'left' || a === 'center' || a === 'right';
}

export function exportToCSV<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: ExportOptions = {}
): string {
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
      const str = formatted ? formatCellValue(raw, row, col) : raw == null ? '' : plainText(raw, col.dataType === 'date');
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

export function exportToJSON<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  pretty = true
): string {
  const records = rows
    .filter((r) => !isSkippedRow(r))
    .map((row) => {
      const obj: Record<string, unknown> = {};
      for (const col of columns) {
        obj[col.key] = getCellValue(row, col);
      }
      return obj;
    });
  return JSON.stringify(records, null, pretty ? 2 : undefined);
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
function parseIsoText(t: string): Date {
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
const ISO_DATE_RE =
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
      rec[h] = infer ? inferCsvValue(cell, decimal) : cell;
    });
    return rec;
  });

  return { headers, records, delimiter, warnings };
}

/** Make header names unique by suffixing repeats with _2, _3 and so on. */
function uniqueHeaders(names: string[]): string[] {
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
  return formatted ? formatCellValue(raw, row, col) : plainText(raw, col.dataType === 'date');
}

/** GitHub flavoured Markdown table. Pipes and newlines are escaped. */
export function exportToMarkdown<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: TableTextOptions = {}
): string {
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

// ==================== XML HELPERS ====================

function isInvalidXmlChar(code: number): boolean {
  return (
    (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
    code === 0xfffe ||
    code === 0xffff
  );
}

/** Escape text content. Characters illegal in XML 1.0 use the OOXML _xHHHH_ escape. */
function xmlText(str: string): string {
  let out = '';
  const s = str.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_');
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const hex = (c: number): string => `_x${c.toString(16).toUpperCase().padStart(4, '0')}_`;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = s.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += s[i] + s[i + 1];
        i++;
      } else {
        out += hex(code);
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      out += hex(code);
    } else if (isInvalidXmlChar(code)) {
      out += hex(code);
    } else if (code === 0x26) out += '&amp;';
    else if (code === 0x3c) out += '&lt;';
    else if (code === 0x3e) out += '&gt;';
    else out += s[i];
  }
  return out;
}

/** Escape attribute values and formula text. Illegal characters are dropped. */
function xmlAttr(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (isInvalidXmlChar(code)) continue;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        out += str[i] + str[i + 1];
        i++;
      }
      continue;
    }
    if (code >= 0xdc00 && code <= 0xdfff) continue;
    out += str[i];
  }
  return out
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ==================== CRC32, ZIP AND DEFLATE ====================

function crc32(bytes: Uint8Array): number {
  return (crc32Update(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
}

const LEN_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131,
  163, 195, 227, 258,
];
const LEN_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
];
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
];
const LEN_CODE = (() => {
  const t = new Uint8Array(259);
  for (let l = 3; l <= 258; l++) {
    let idx = 28;
    while (LEN_BASE[idx] > l) idx--;
    t[l] = idx;
  }
  return t;
})();

function reverseBits(code: number, len: number): number {
  let r = 0;
  for (let i = 0; i < len; i++) {
    r = (r << 1) | (code & 1);
    code >>>= 1;
  }
  return r;
}

/** Raw DEFLATE using LZ77 (hash chains) and the fixed Huffman code (RFC 1951 block type 1). */
function deflateFixed(input: Uint8Array, final = true): Uint8Array {
  let out = new Uint8Array(Math.max(256, input.length >> 1));
  let pos = 0;
  let bitBuf = 0;
  let bitCnt = 0;

  const putBits = (value: number, n: number): void => {
    bitBuf |= value << bitCnt;
    bitCnt += n;
    while (bitCnt >= 8) {
      if (pos >= out.length) {
        const grown = new Uint8Array(out.length * 2);
        grown.set(out);
        out = grown;
      }
      out[pos++] = bitBuf & 0xff;
      bitBuf >>>= 8;
      bitCnt -= 8;
    }
  };
  const putHuff = (code: number, len: number): void => putBits(reverseBits(code, len), len);
  const putSymbol = (v: number): void => {
    if (v < 144) putHuff(0x30 + v, 8);
    else if (v < 256) putHuff(0x190 + v - 144, 9);
    else if (v < 280) putHuff(v - 256, 7);
    else putHuff(0xc0 + v - 280, 8);
  };

  putBits(final ? 1 : 0, 1);
  putBits(1, 2);

  const n = input.length;
  const head = new Int32Array(1 << 15).fill(-1);
  const prev = new Int32Array(n);
  const hash = (i: number): number =>
    ((input[i] << 10) ^ (input[i + 1] << 5) ^ input[i + 2]) & 0x7fff;
  const insert = (i: number): void => {
    if (i + 2 < n) {
      const h = hash(i);
      prev[i] = head[h];
      head[h] = i;
    }
  };

  let i = 0;
  while (i < n) {
    let bestLen = 0;
    let bestDist = 0;
    if (i + 2 < n) {
      let cand = head[hash(i)];
      let chain = 0;
      const max = Math.min(258, n - i);
      while (cand >= 0 && i - cand <= 32768 && chain++ < 32) {
        let l = 0;
        while (l < max && input[cand + l] === input[i + l]) l++;
        if (l > bestLen) {
          bestLen = l;
          bestDist = i - cand;
          if (l === max) break;
        }
        cand = prev[cand];
      }
    }
    if (bestLen >= 3) {
      const li = LEN_CODE[bestLen];
      putSymbol(257 + li);
      if (LEN_EXTRA[li]) putBits(bestLen - LEN_BASE[li], LEN_EXTRA[li]);
      let di = 29;
      while (DIST_BASE[di] > bestDist) di--;
      putHuff(di, 5);
      if (DIST_EXTRA[di]) putBits(bestDist - DIST_BASE[di], DIST_EXTRA[di]);
      for (let k = 0; k < bestLen; k++) insert(i + k);
      i += bestLen;
    } else {
      putSymbol(input[i]);
      insert(i);
      i++;
    }
  }
  putSymbol(256);
  if (!final) {
    // An empty stored block ends the chunk on a byte boundary, so chunks can be joined.
    putBits(0, 3);
    if (bitCnt > 0) putBits(0, 8 - bitCnt);
    putBits(0, 16);
    putBits(0xffff, 16);
  }
  if (bitCnt > 0) putBits(0, 8 - bitCnt);
  return out.subarray(0, pos);
}

interface ZipFile {
  name: string;
  data: Uint8Array;
}

/**
 * Minimal, spec-compliant ZIP builder with zero dependencies.
 * Entries are STOREd unless `compress` is set and DEFLATE makes them smaller.
 */
function buildZipArchive(files: ZipFile[], compress = false): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  const DOS_DATE = 0x0021; // 1980-01-01
  const FLAG_UTF8 = 0x0800;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const raw = file.data;
    const crc = crc32(raw);
    let body = raw;
    let method = 0;
    if (compress && raw.length > 0) {
      const packed = deflateFixed(raw);
      if (packed.length < raw.length) {
        body = packed;
        method = 8;
      }
    }

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, FLAG_UTF8, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, body);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, FLAG_UTF8, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + body.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const result = new Uint8Array(offset + centralSize + eocd.length);
  let pos = 0;
  for (const p of localParts) {
    result.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    result.set(p, pos);
    pos += p.length;
  }
  result.set(eocd, pos);
  return result;
}

// ==================== XLSX WRITER ====================

export interface XlsxSheetOptions<T = Record<string, unknown>> {
  /**
   * Which formulas are written as live formulas. `'safe'`, the default, writes those that use only
   * built-in functions and cells in the workbook. Any other, such as one with `WEBSERVICE` or a
   * link to another file, is written as text, since cell data can come from people you do not
   * trust. `'all'` writes every one and `'none'` writes none.
   */
  formulas?: 'safe' | 'all' | 'none';
  /** Bold header with fill. Default true. */
  headerStyle?: boolean;
  /** Freeze the header row. Default true. */
  freezeHeader?: boolean;
  /** Add an autofilter over the header row. Default false. */
  autoFilter?: boolean;
  /** Emit column widths derived from ColumnDef.width. Default true. */
  columnWidths?: boolean;
  /** Emit outline levels from GridRow.depth. Default true. */
  groupOutline?: boolean;
  /** Supplies the cached result stored next to a formula. */
  formulaValue?: (row: GridRow<T>, column: ColumnDef<T>, formula: string) => unknown;
}

/** What an XLSX export cut to fit the format. Cell text is limited to 32,767 characters and a sheet to 1,048,576 rows. */
export interface XlsxTruncation {
  /** Rows left out because the sheet was full, counted across sheets. */
  rowsDropped: number;
  /** Cells whose text was cut to 32,767 characters. */
  cellsTruncated: number;
}

export interface XlsxWorkbookOptions {
  /** Called once, after the file is built, when anything was cut. Not called when nothing was. */
  onTruncate?: (info: XlsxTruncation) => void;
  /** DEFLATE entries (fixed Huffman). Default false (stored entries). */
  compress?: boolean;
  creator?: string;
  created?: Date;
}

export interface XlsxExportOptions<T = Record<string, unknown>>
  extends XlsxSheetOptions<T>,
    XlsxWorkbookOptions {
  sheetName?: string;
}

export interface XlsxSheet<T = Record<string, unknown>> extends XlsxSheetOptions<T> {
  name: string;
  rows: GridRow<T>[];
  columns: ColumnDef<T>[];
}

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  CNY: '¥',
  INR: '₹',
  KRW: '₩',
  CAD: 'CA$',
  AUD: 'A$',
};

const BUILTIN_NUMFMT: Record<string, number> = {
  '0': 1,
  '0.00': 2,
  '#,##0': 3,
  '#,##0.00': 4,
  '0%': 9,
  '0.00%': 10,
};

const FMT_DATE = 'yyyy-mm-dd';
const FMT_DATETIME = 'yyyy-mm-dd hh:mm:ss';
const DAY_MS = 86400000;
const NUMERIC_TYPES = new Set(['number', 'currency', 'percent']);

function decimalsPattern(dec: number): string {
  const d = Math.max(0, Math.min(15, Math.floor(dec)));
  return d > 0 ? `.${'0'.repeat(d)}` : '';
}

function numFmtFor<T>(col: ColumnDef<T>): string | null {
  switch (col.dataType) {
    case 'currency': {
      const code = (col.currency ?? 'USD').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'USD';
      const sym = CURRENCY_SYMBOLS[code];
      const prefix = sym ? `"${sym}"` : `"${code} "`;
      return `${prefix}#,##0${decimalsPattern(col.decimals ?? currencyDecimals(code))}`;
    }
    case 'percent':
      return `0${decimalsPattern(col.decimals ?? 1)}%`;
    case 'number':
      return col.decimals !== undefined ? `#,##0${decimalsPattern(col.decimals)}` : null;
    case 'date':
      return FMT_DATE;
    default:
      return null;
  }
}

interface XfKey {
  fmt: string | null;
  bold: boolean;
  header: boolean;
  align?: string;
}

class StyleRegistry {
  private customFmts = new Map<string, number>();
  private xfIndex = new Map<string, number>();
  private xfs: Array<{ numFmtId: number; font: number; fill: number; border: number; align?: string }> =
    [{ numFmtId: 0, font: 0, fill: 0, border: 0 }];

  xf(key: XfKey): number {
    const id = `${key.fmt ?? ''}|${key.bold ? 1 : 0}|${key.header ? 1 : 0}|${key.align ?? ''}`;
    const existing = this.xfIndex.get(id);
    if (existing !== undefined) return existing;
    let numFmtId = 0;
    if (key.fmt) {
      const builtin = BUILTIN_NUMFMT[key.fmt];
      if (builtin !== undefined) numFmtId = builtin;
      else {
        let cid = this.customFmts.get(key.fmt);
        if (cid === undefined) {
          cid = 164 + this.customFmts.size;
          this.customFmts.set(key.fmt, cid);
        }
        numFmtId = cid;
      }
    }
    const entry = {
      numFmtId,
      font: key.bold || key.header ? 1 : 0,
      fill: key.header ? 2 : 0,
      border: key.header ? 1 : 0,
      align: key.align,
    };
    if (numFmtId === 0 && entry.font === 0 && entry.fill === 0 && !entry.align) {
      this.xfIndex.set(id, 0);
      return 0;
    }
    this.xfs.push(entry);
    this.xfIndex.set(id, this.xfs.length - 1);
    return this.xfs.length - 1;
  }

  toXml(): string {
    const fmts = [...this.customFmts.entries()]
      .map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xmlAttr(code)}"/>`)
      .join('');
    const xfs = this.xfs
      .map((x) => {
        const align = isAlign(x.align) ? `<alignment horizontal="${x.align}"/>` : '';
        const attrs =
          `numFmtId="${x.numFmtId}" fontId="${x.font}" fillId="${x.fill}" borderId="${x.border}" xfId="0"` +
          (x.numFmtId ? ' applyNumberFormat="1"' : '') +
          (x.font ? ' applyFont="1"' : '') +
          (x.fill ? ' applyFill="1"' : '') +
          (x.border ? ' applyBorder="1"' : '') +
          (isAlign(x.align) ? ' applyAlignment="1"' : '');
        return align ? `<xf ${attrs}>${align}</xf>` : `<xf ${attrs}/>`;
      })
      .join('');
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      (fmts ? `<numFmts count="${this.customFmts.size}">${fmts}</numFmts>` : '') +
      `<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font>` +
      `<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>` +
      `<fills count="3"><fill><patternFill patternType="none"/></fill>` +
      `<fill><patternFill patternType="gray125"/></fill>` +
      `<fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill></fills>` +
      `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>` +
      `<border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border></borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${xfs}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`
    );
  }
}

class SharedStrings {
  private index = new Map<string, number>();
  private list: string[] = [];
  count = 0;

  add(s: string): number {
    this.count++;
    let i = this.index.get(s);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(s);
      this.index.set(s, i);
    }
    return i;
  }

  toXml(): string {
    const items = this.list
      .map((s) => {
        const preserve = /^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : '';
        return `<si><t${preserve}>${xmlText(s)}</t></si>`;
      })
      .join('');
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.count}" uniqueCount="${this.list.length}">${items}</sst>`
    );
  }
}

interface XlsxContext {
  styles: StyleRegistry;
  strings: SharedStrings;
  /** Write strings in the cell (inlineStr) instead of the shared string table. */
  inline?: boolean;
  /** Counts what was cut, for `onTruncate`. */
  cut: XlsxTruncation;
}

function newCut(): XlsxTruncation {
  return { rowsDropped: 0, cellsTruncated: 0 };
}

function reportCut(ctx: XlsxContext, options: XlsxWorkbookOptions): void {
  if (options.onTruncate && (ctx.cut.rowsDropped > 0 || ctx.cut.cellsTruncated > 0)) options.onTruncate({ ...ctx.cut });
}

function clipText(ctx: XlsxContext, text: string): string {
  if (text.length <= MAX_CELL_CHARS) return text;
  ctx.cut.cellsTruncated++;
  return text.slice(0, MAX_CELL_CHARS);
}

/** A string cell. The streaming writer keeps no shared string table, so it writes inline. */
function stringCell(ctx: XlsxContext, ref: string, style: string, text: string): string {
  if (!ctx.inline) return `<c r="${ref}"${style} t="s"><v>${ctx.strings.add(text)}</v></c>`;
  const preserve = /^\s|\s$|\n/.test(text) ? ' xml:space="preserve"' : '';
  return `<c r="${ref}"${style} t="inlineStr"><is><t${preserve}>${xmlText(text)}</t></is></c>`;
}

const MAX_CELL_CHARS = 32767;
const MAX_ROWS = 1048576;
const ERROR_RE = /^#(?:DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/;
const PLAIN_NUMBER_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function dateToSerial(d: Date): number {
  return (toWallClockMs(d) as number) / DAY_MS + 25569;
}

function parseIsoDateString(s: string): Date | null {
  const t = s.trim();
  if (!ISO_DATE_RE.test(t)) return null;
  const d = parseIsoText(t);
  return Number.isNaN(d.getTime()) ? null : d;
}

function hasTimePart(d: Date): boolean {
  return (toWallClockMs(d) as number) % DAY_MS !== 0;
}

function sheetCell<T>(
  ref: string,
  raw: unknown,
  col: ColumnDef<T>,
  ctx: XlsxContext,
  bold: boolean,
  formula?: string,
  cached?: unknown
): string {
  const colFmt = numFmtFor(col);
  const align = col.align;
  const sty = (fmt: string | null): string => {
    const s = ctx.styles.xf({ fmt, bold, header: false, align });
    return s ? ` s="${s}"` : '';
  };

  const encode = (v: unknown): { t: string; v: string; fmt: string | null } | null => {
    if (v === null || v === undefined || v === '') return null;
    let val = v;
    if (typeof val === 'string' && col.dataType === 'date') {
      const d = parseIsoDateString(val);
      if (d) val = d;
    } else if (
      typeof val === 'string' &&
      col.dataType &&
      NUMERIC_TYPES.has(col.dataType) &&
      PLAIN_NUMBER_RE.test(val.trim())
    ) {
      val = Number(val);
    }
    if (val instanceof Date) {
      if (Number.isNaN(val.getTime())) return null;
      return {
        t: 'n',
        v: String(dateToSerial(val)),
        fmt: hasTimePart(val) ? FMT_DATETIME : FMT_DATE,
      };
    }
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) return { t: 'str', v: String(val), fmt: null };
      return { t: 'n', v: String(val), fmt: colFmt };
    }
    if (typeof val === 'boolean') return { t: 'b', v: val ? '1' : '0', fmt: null };
    return { t: 'str', v: clipText(ctx, String(val)), fmt: null };
  };

  if (formula !== undefined) {
    const f = `<f>${xmlAttr(formula)}</f>`;
    const enc = encode(cached);
    if (!enc) return `<c r="${ref}"${sty(colFmt)}>${f}</c>`;
    if (enc.t === 'str') {
      const text = enc.v;
      const isErr = ERROR_RE.test(text);
      return `<c r="${ref}"${sty(colFmt)} t="${isErr ? 'e' : 'str'}">${f}<v>${xmlText(text)}</v></c>`;
    }
    return `<c r="${ref}"${sty(enc.fmt ?? colFmt)}${enc.t === 'b' ? ' t="b"' : ''}>${f}<v>${enc.v}</v></c>`;
  }

  const enc = encode(raw);
  if (!enc) return bold ? `<c r="${ref}"${sty(null)}/>` : '';
  if (enc.t === 'str') {
    return stringCell(ctx, ref, sty(null), enc.v);
  }
  return `<c r="${ref}"${sty(enc.fmt)}${enc.t === 'b' ? ' t="b"' : ''}><v>${enc.v}</v></c>`;
}

function sheetNumToChars(px: number): number {
  return Math.max(4, Math.round(((px - 5) / 7) * 100) / 100);
}

function buildRowXml<T>(
  row: GridRow<T>,
  rowNum: number,
  sheet: XlsxSheetOptions<T> & { columns: ColumnDef<T>[] },
  ctx: XlsxContext,
  maxLevel = 7
): { xml: string; level: number } {
  const { columns } = sheet;
  const outline = sheet.groupOutline ?? true;
  const isGroup = row.kind === 'group';
  const cells: string[] = [];
  columns.forEach((col, ci) => {
    const ref = `${colIndexToLetter(ci)}${rowNum}`;
    if (isGroup && ci === 0) {
      cells.push(sheetCell(ref, groupLabel(row), col, ctx, true));
      return;
    }
    const raw = safeCellValue(row, col);
    const mapped = row.formulas?.[col.key];
    const held =
      typeof mapped === 'string' && mapped.length > 0
        ? mapped
        : typeof raw === 'string' && raw.length > 1 && raw.startsWith('=')
          ? raw
          : undefined;
    const mode = sheet.formulas ?? 'safe';
    const formula =
      held !== undefined && (mode === 'all' || (mode === 'safe' && isSelfContainedFormula(held))) ? held : undefined;
    if (formula !== undefined) {
      // Grid formulas count data rows from 1. In the file the header occupies row 1,
      // so every reference moves down by the number of rows above the data.
      const normalized = formula.startsWith('=') ? formula : `=${formula}`;
      const text = shiftFormulaReferences(normalized, FIRST_DATA_ROW - 1, 0, true).slice(1);
      let cachedValue: unknown;
      if (sheet.formulaValue) cachedValue = sheet.formulaValue(row, col, formula);
      else if (raw !== formula && !(typeof raw === 'string' && raw.startsWith('='))) cachedValue = raw;
      cells.push(sheetCell(ref, raw, col, ctx, isGroup, text, cachedValue));
    } else {
      // A formula that is not written as one still shows its text
      cells.push(sheetCell(ref, mode === 'none' || held === undefined ? raw : held, col, ctx, isGroup));
    }
  });
  const level = outline ? Math.min(maxLevel, Math.max(0, row.depth ?? 0)) : 0;
  return { xml: `<row r="${rowNum}"${level ? ` outlineLevel="${level}"` : ''}>${cells.join('')}</row>`, level };
}

function buildSheetXml<T>(
  sheet: XlsxSheet<T>,
  ctx: XlsxContext,
  isFirst: boolean
): { xml: string; lastRow: number } {
  const { rows, columns } = sheet;
  const headerStyle = sheet.headerStyle ?? true;
  const freeze = sheet.freezeHeader ?? true;
  const useWidths = sheet.columnWidths ?? true;
  const rowXml: string[] = [];
  let maxLevel = 0;

  const hStyle = ctx.styles.xf({ fmt: null, bold: false, header: headerStyle, align: undefined });
  const hAttr = hStyle ? ` s="${hStyle}"` : '';
  const headerCells = columns
    .map((col, ci) => {
      return stringCell(ctx, `${colIndexToLetter(ci)}1`, hAttr, clipText(ctx, col.title));
    })
    .join('');
  rowXml.push(`<row r="1">${headerCells}</row>`);

  let rowNum = FIRST_DATA_ROW;
  for (const row of rows) {
    if (isSkippedRow(row)) continue;
    if (rowNum > MAX_ROWS) {
      ctx.cut.rowsDropped++;
      continue;
    }
    const built = buildRowXml(row, rowNum, sheet, ctx);
    if (built.level > maxLevel) maxLevel = built.level;
    rowXml.push(built.xml);
    rowNum++;
  }
  const lastRow = rowNum - 1;
  const lastCol = columns.length > 0 ? colIndexToLetter(columns.length - 1) : 'A';

  const sheetPr = maxLevel > 0 ? '<sheetPr><outlinePr summaryBelow="0"/></sheetPr>' : '';
  const dimension = `<dimension ref="A1:${lastCol}${lastRow}"/>`;
  const pane =
    freeze && columns.length > 0
      ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
      : '';
  const views = `<sheetViews><sheetView${isFirst ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews>`;
  const fmtPr = `<sheetFormatPr defaultRowHeight="15"${maxLevel ? ` outlineLevelRow="${maxLevel}"` : ''}/>`;
  const cols =
    columns.length > 0
      ? `<cols>${columns
          .map((col, ci) => {
            const w = useWidths
              ? col.width !== undefined
                ? sheetNumToChars(col.width)
                : Math.max(10, Math.min(60, col.title.length + 4))
              : 8.43;
            return `<col min="${ci + 1}" max="${ci + 1}" width="${w}" customWidth="1"/>`;
          })
          .join('')}</cols>`
      : '';
  const filter =
    (sheet.autoFilter ?? false) && columns.length > 0
      ? `<autoFilter ref="A1:${lastCol}${lastRow}"/>`
      : '';

  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `${sheetPr}${dimension}${views}${fmtPr}${cols}<sheetData>${rowXml.join('')}</sheetData>${filter}</worksheet>`;
  return { xml, lastRow };
}

function sanitizeSheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = raw.replace(/[:\\/?*[\]]/g, '_').replace(/^'+|'+$/g, '').trim();
    base = (base || `Sheet${i + 1}`).slice(0, 31);
    let name = base;
    let n = 2;
    while (used.has(name.toLowerCase())) {
      const suffix = ` (${n++})`;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

const XML_DECL = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n`;

/** The package parts that do not depend on the sheet data, shared by both writers. */
function buildPackageParts(
  count: number,
  names: string[],
  filterNames: string[],
  options: XlsxWorkbookOptions,
  shared: boolean
) {
  const XML = XML_DECL;
  const n = count;
  const contentTypes =
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    Array.from({ length: count }, (_, i) => i)
      .map(
        (i) =>
          `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
      )
      .join('') +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    (shared
      ? `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>`
      : '') +
    `<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>` +
    `<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>` +
    `</Types>`;

  const rootRels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
    `</Relationships>`;

  const created = (options.created ?? new Date()).toISOString().replace(/\.\d+Z$/, 'Z');
  const core =
    `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
    `<dc:creator>${xmlText(options.creator ?? 'Cobalt Grid')}</dc:creator>` +
    `<dcterms:created xsi:type="dcterms:W3CDTF">${created}</dcterms:created>` +
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${created}</dcterms:modified>` +
    `</cp:coreProperties>`;

  const app =
    `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">` +
    `<Application>Cobalt Grid</Application></Properties>`;

  const workbook =
    `${XML}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews><workbookView xWindow="0" yWindow="0" windowWidth="28800" windowHeight="17000"/></bookViews>` +
    `<sheets>${names
      .map((nm, i) => `<sheet name="${xmlAttr(nm)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
      .join('')}</sheets>` +
    (filterNames.length ? `<definedNames>${filterNames.join('')}</definedNames>` : '') +
    `<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;

  const workbookRels =
    `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    Array.from({ length: count }, (_, i) => i)
      .map(
        (i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    (shared
      ? `<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`
      : '') +
    `</Relationships>`;
  return { contentTypes, rootRels, core, app, workbook, workbookRels };
}

/**
 * Writes a multi-sheet native `.xlsx` workbook with zero dependencies.
 * Dates are written as UTC based Excel serial numbers.
 */
export function exportWorkbookToXlsxBytes<T = Record<string, unknown>>(
  sheets: XlsxSheet<T>[],
  options: XlsxWorkbookOptions = {}
): Uint8Array {
  const list = sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [], columns: [] }];
  const names = sanitizeSheetNames(list.map((s) => s.name));
  const ctx: XlsxContext = { styles: new StyleRegistry(), strings: new SharedStrings(), cut: newCut() };
  const enc = new TextEncoder();

  const sheetFiles: ZipFile[] = [];
  const filterNames: string[] = [];
  list.forEach((sheet, i) => {
    const built = buildSheetXml(sheet as XlsxSheet<T>, ctx, i === 0);
    sheetFiles.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(built.xml) });
    if ((sheet.autoFilter ?? false) && sheet.columns.length > 0) {
      const last = colIndexToLetter(sheet.columns.length - 1);
      const q = names[i].replace(/'/g, "''");
      filterNames.push(
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlAttr(q)}'!$A$1:$${last}$${built.lastRow}</definedName>`
      );
    }
  });

  const pkg = buildPackageParts(list.length, names, filterNames, options, true);

  const files: ZipFile[] = [
    { name: '[Content_Types].xml', data: enc.encode(pkg.contentTypes) },
    { name: '_rels/.rels', data: enc.encode(pkg.rootRels) },
    { name: 'docProps/core.xml', data: enc.encode(pkg.core) },
    { name: 'docProps/app.xml', data: enc.encode(pkg.app) },
    { name: 'xl/workbook.xml', data: enc.encode(pkg.workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(pkg.workbookRels) },
    { name: 'xl/styles.xml', data: enc.encode(ctx.styles.toXml()) },
    { name: 'xl/sharedStrings.xml', data: enc.encode(ctx.strings.toXml()) },
    ...sheetFiles,
  ];
  reportCut(ctx, options);
  return buildZipArchive(files, options.compress ?? false);
}

/**
 * Generates a native Excel `.xlsx` (OOXML) file with zero dependencies.
 * The third argument is either the sheet name (legacy) or an options object.
 */
export function exportToXlsxBytes<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  sheetNameOrOptions: string | XlsxExportOptions<T> = 'CobaltGrid'
): Uint8Array {
  const opts: XlsxExportOptions<T> =
    typeof sheetNameOrOptions === 'string' ? { sheetName: sheetNameOrOptions } : sheetNameOrOptions;
  return exportWorkbookToXlsxBytes(
    [{ ...opts, name: opts.sheetName ?? 'CobaltGrid', rows, columns }],
    opts
  );
}

// ==================== XLSX STREAMING WRITER ====================

export interface XlsxStreamSheet<T = Record<string, unknown>> extends XlsxSheetOptions<T> {
  name: string;
  columns: ColumnDef<T>[];
  /** Rows are read once, in order. Any iterable or async iterable works. */
  rows: Iterable<GridRow<T>> | AsyncIterable<GridRow<T>>;
  /**
   * Deepest outline level the rows will use, 0 to 7. The sheet header has to declare it
   * before any row is written. Default 0, which writes no outline levels.
   */
  maxOutlineLevel?: number;
}

export interface XlsxStreamOptions extends XlsxWorkbookOptions {
  /** Write ZIP64 structures even for a small file. Default false: only when a limit is passed. */
  zip64?: boolean;
  /** Characters of XML gathered before a chunk is emitted. Default 65536. */
  chunkSize?: number;
  /** Size, offset and count above which ZIP64 is used. Default 0xffffffff. Tests lower it. */
  zip64Limit?: number;
}

/** Closes a run of non-final fixed Huffman blocks. */
const DEFLATE_END = new Uint8Array([0x03, 0x00]);

async function* sheetXmlChunks<T>(
  sheet: XlsxStreamSheet<T>,
  ctx: XlsxContext,
  isFirst: boolean,
  chunkSize: number,
  done: (lastRow: number) => void
): AsyncGenerator<string> {
  const { columns } = sheet;
  const headerStyle = sheet.headerStyle ?? true;
  const freeze = sheet.freezeHeader ?? true;
  const useWidths = sheet.columnWidths ?? true;
  const maxLevel = Math.min(7, Math.max(0, Math.floor(sheet.maxOutlineLevel ?? 0)));
  const rowSheet = { ...sheet, groupOutline: (sheet.groupOutline ?? true) && maxLevel > 0 };
  const hStyle = ctx.styles.xf({ fmt: null, bold: false, header: headerStyle, align: undefined });
  const hAttr = hStyle ? ` s="${hStyle}"` : '';
  const headerCells = columns
    .map((col, ci) =>
      stringCell(ctx, `${colIndexToLetter(ci)}1`, hAttr, clipText(ctx, col.title))
    )
    .join('');
  const pane =
    freeze && columns.length > 0
      ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
      : '';
  const cols =
    columns.length > 0
      ? `<cols>${columns
          .map((col, ci) => {
            const w = useWidths
              ? col.width !== undefined
                ? sheetNumToChars(col.width)
                : Math.max(10, Math.min(60, col.title.length + 4))
              : 8.43;
            return `<col min="${ci + 1}" max="${ci + 1}" width="${w}" customWidth="1"/>`;
          })
          .join('')}</cols>`
      : '';
  // The dimension element needs the last row, which is not known yet, so it is left out.
  let buf =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    (maxLevel > 0 ? '<sheetPr><outlinePr summaryBelow="0"/></sheetPr>' : '') +
    `<sheetViews><sheetView${isFirst ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"${maxLevel ? ` outlineLevelRow="${maxLevel}"` : ''}/>` +
    `${cols}<sheetData><row r="1">${headerCells}</row>`;

  let rowNum = FIRST_DATA_ROW;
  for await (const row of sheet.rows) {
    if (isSkippedRow(row)) continue;
    if (rowNum > MAX_ROWS) {
      ctx.cut.rowsDropped++;
      continue;
    }
    buf += buildRowXml(row, rowNum, rowSheet, ctx, maxLevel).xml;
    rowNum++;
    if (buf.length >= chunkSize) {
      yield buf;
      buf = '';
    }
  }
  const lastRow = rowNum - 1;
  const lastCol = columns.length > 0 ? colIndexToLetter(columns.length - 1) : 'A';
  const filter =
    (sheet.autoFilter ?? false) && columns.length > 0 ? `<autoFilter ref="A1:${lastCol}${lastRow}"/>` : '';
  yield `${buf}</sheetData>${filter}</worksheet>`;
  done(lastRow);
}

/**
 * Writes a multi-sheet `.xlsx` as a sequence of chunks. Rows are pulled one at a time and
 * the sheet XML is written row by row, so peak memory does not grow with the row count.
 * Strings are written inline instead of in a shared string table, and the styles and
 * workbook parts come last, because they depend on what the rows contained.
 * Entries use ZIP data descriptors. ZIP64 structures appear when a size, offset or count
 * passes the 32-bit limits, or always when `zip64` is set.
 */
export async function* exportWorkbookToXlsxStream<T = Record<string, unknown>>(
  sheets: XlsxStreamSheet<T>[],
  options: XlsxStreamOptions = {}
): AsyncGenerator<Uint8Array, void, undefined> {
  const list: XlsxStreamSheet<T>[] =
    sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [], columns: [] }];
  const names = sanitizeSheetNames(list.map((s) => s.name));
  const ctx: XlsxContext = { styles: new StyleRegistry(), strings: new SharedStrings(), inline: true, cut: newCut() };
  const enc = new TextEncoder();
  const compress = options.compress ?? false;
  const chunkSize = Math.max(1, options.chunkSize ?? 65536);
  const zip = new ZipStreamWriter({ zip64: options.zip64, limit: options.zip64Limit });

  async function* entry(
    name: string,
    chunks: Iterable<string> | AsyncIterable<string>
  ): AsyncGenerator<Uint8Array> {
    yield zip.begin(name, compress ? 8 : 0);
    for await (const text of chunks) {
      if (text.length === 0) continue;
      const raw = enc.encode(text);
      yield zip.track(raw, compress ? deflateFixed(raw, false) : raw);
    }
    if (compress) yield zip.track(new Uint8Array(0), DEFLATE_END);
    yield zip.end();
  }

  const filterNames: string[] = [];
  const parts = buildPackageParts(list.length, names, [], options, false);
  yield* entry('[Content_Types].xml', [parts.contentTypes]);
  yield* entry('_rels/.rels', [parts.rootRels]);
  yield* entry('docProps/core.xml', [parts.core]);
  yield* entry('docProps/app.xml', [parts.app]);
  yield* entry('xl/_rels/workbook.xml.rels', [parts.workbookRels]);
  for (let i = 0; i < list.length; i++) {
    const sheet = list[i];
    yield* entry(
      `xl/worksheets/sheet${i + 1}.xml`,
      sheetXmlChunks(sheet, ctx, i === 0, chunkSize, (lastRow) => {
        if ((sheet.autoFilter ?? false) && sheet.columns.length > 0) {
          const last = colIndexToLetter(sheet.columns.length - 1);
          const q = names[i].replace(/'/g, "''");
          filterNames.push(
            `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlAttr(q)}'!$A$1:$${last}$${lastRow}</definedName>`
          );
        }
      })
    );
  }
  yield* entry('xl/workbook.xml', [
    buildPackageParts(list.length, names, filterNames, options, false).workbook,
  ]);
  yield* entry('xl/styles.xml', [ctx.styles.toXml()]);
  reportCut(ctx, options);
  yield zip.finish();
}

/**
 * Streaming export of one sheet. The third argument is the sheet name or an options object,
 * as for `exportToXlsxBytes`. `rows` is read once.
 */
export function exportToXlsxStream<T = Record<string, unknown>>(
  rows: Iterable<GridRow<T>> | AsyncIterable<GridRow<T>>,
  columns: ColumnDef<T>[],
  sheetNameOrOptions:
    | string
    | (XlsxExportOptions<T> & XlsxStreamOptions & { maxOutlineLevel?: number }) = 'CobaltGrid'
): AsyncGenerator<Uint8Array, void, undefined> {
  const opts =
    typeof sheetNameOrOptions === 'string' ? { sheetName: sheetNameOrOptions } : sheetNameOrOptions;
  return exportWorkbookToXlsxStream([{ ...opts, name: opts.sheetName ?? 'CobaltGrid', rows, columns }], opts);
}

/**
 * Wraps a chunk sequence in a `ReadableStream`, pulling one chunk at a time so the
 * consumer sets the pace. Throws where `ReadableStream` does not exist.
 */
export function xlsxStreamToReadableStream(
  chunks: AsyncIterable<Uint8Array>
): ReadableStream<Uint8Array> {
  if (typeof ReadableStream === 'undefined') {
    throw new Error('ReadableStream is not available in this runtime');
  }
  const it = chunks[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await it.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await it.return?.();
    },
  });
}

// ==================== XLSX READER ====================

export interface XlsxImportOptions {
  /** Treat the first non-empty row as headers. Default true. */
  headerRow?: boolean;
  /** Only read the sheet with this name, or at this zero based index. */
  sheet?: string | number;
}

export interface XlsxImportSheet {
  name: string;
  headers: string[];
  /** Records keyed by header. Fully empty rows are omitted. */
  rows: Record<string, unknown>[];
  /** Every cell from A1 to the last used cell. Empty cells are null. */
  matrix: unknown[][];
}

interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  size: number;
  localOffset: number;
}

/** Largest single part the reader will inflate, whatever the archive declares. */
const MAX_XLSX_PART_BYTES = 256 * 1024 * 1024;
/** Largest dense matrix (rows times columns) the reader will build for one sheet. */
const MAX_XLSX_MATRIX_CELLS = 25_000_000;

/** Reads a ZIP64 64-bit field. Values past 2^53 cannot be offsets into a real buffer. */
function readU64(view: DataView, at: number): number {
  const hi = view.getUint32(at + 4, true);
  if (hi >= 0x200000) throw new Error('Invalid XLSX: ZIP64 value is too large');
  return hi * 0x100000000 + view.getUint32(at, true);
}

function readZipDirectory(bytes: Uint8Array): Map<string, ZipEntry> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid XLSX: ZIP end of central directory not found');
  let total = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (total === 0xffff || p === 0xffffffff || view.getUint32(eocd + 12, true) === 0xffffffff) {
    // ZIP64: the real values are in the record that the locator before the EOCD points at.
    const loc = eocd - 20;
    if (loc < 0 || view.getUint32(loc, true) !== 0x07064b50) {
      if (p === 0xffffffff) throw new Error('Invalid XLSX: ZIP64 locator not found');
    } else {
      const rec = readU64(view, loc + 8);
      if (rec + 56 > bytes.length || view.getUint32(rec, true) !== 0x06064b50) {
        throw new Error('Invalid XLSX: corrupt ZIP64 end of central directory');
      }
      total = readU64(view, rec + 32);
      p = readU64(view, rec + 48);
    }
  }
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  for (let i = 0; i < total; i++) {
    if (p + 46 > bytes.length || view.getUint32(p, true) !== 0x02014b50) {
      throw new Error('Invalid XLSX: corrupt ZIP central directory');
    }
    const method = view.getUint16(p + 10, true);
    let compSize = view.getUint32(p + 20, true);
    let size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    let localOffset = view.getUint32(p + 42, true);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/^\/+/, '');
    if (size === 0xffffffff || compSize === 0xffffffff || localOffset === 0xffffffff) {
      // The ZIP64 extra field holds only the fields whose 32-bit value is 0xffffffff, in this order.
      const extraStart = p + 46 + nameLen;
      const extraEnd = Math.min(extraStart + extraLen, bytes.length);
      let q = extraStart;
      let found = false;
      while (q + 4 <= extraEnd) {
        const id = view.getUint16(q, true);
        const len = view.getUint16(q + 2, true);
        if (id === 0x0001) {
          let f = q + 4;
          const end = Math.min(q + 4 + len, extraEnd);
          const next = (): number => {
            if (f + 8 > end) throw new Error('Invalid XLSX: corrupt ZIP64 extra field');
            const v = readU64(view, f);
            f += 8;
            return v;
          };
          if (size === 0xffffffff) size = next();
          if (compSize === 0xffffffff) compSize = next();
          if (localOffset === 0xffffffff) localOffset = next();
          found = true;
          break;
        }
        q += 4 + len;
      }
      if (!found) throw new Error('Invalid XLSX: ZIP64 extra field is missing');
    }
    entries.set(name.toLowerCase(), { name, method, compSize, size, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array, limit: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is not available in this runtime');
  }
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(data as BufferSource).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel().catch(() => undefined);
        throw new Error('Invalid XLSX: a part inflates past its declared size');
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Invalid XLSX')) throw e;
    throw new Error('Invalid XLSX: corrupt compressed data', { cause: e });
  }
  const out = new Uint8Array(size);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

async function readZipEntry(
  bytes: Uint8Array,
  entries: Map<string, ZipEntry>,
  name: string
): Promise<Uint8Array | null> {
  const entry = entries.get(name.toLowerCase());
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = entry.localOffset;
  if (o + 30 > bytes.length || view.getUint32(o, true) !== 0x04034b50) {
    throw new Error('Invalid XLSX: bad local header');
  }
  if (entry.size > MAX_XLSX_PART_BYTES) throw new Error('Invalid XLSX: a part is too large to read');
  const start = o + 30 + view.getUint16(o + 26, true) + view.getUint16(o + 28, true);
  const raw = bytes.subarray(start, start + entry.compSize);
  if (entry.method === 0) return raw;
  if (entry.method === 8) return inflateRaw(raw, entry.size);
  throw new Error(`Unsupported ZIP compression method ${entry.method}`);
}

function decodeXmlText(s: string): string {
  return s
    .replace(/&(#x[0-9A-Fa-f]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, g: string) => {
      switch (g) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default: {
          const code = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
          return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
        }
      }
    })
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
}

function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s)) !== null) out[m[1]] = decodeXmlText(m[2] ?? m[3] ?? '');
  return out;
}

/**
 * Calls `each` for every opening tag named `tag`. The cost is linear: a tag cannot start after
 * the last '>', so the text is cut there and a lazy match never scans to the end and fails.
 * `each` may return the index to resume from.
 */
function eachOpenTag(
  xml: string,
  tag: string,
  each: (attrs: string, selfClosing: boolean, end: number) => number | void
): void {
  const re = new RegExp(`<${tag}\\b([^>]*?)(\\/?)>`, 'g');
  const text = xml.slice(0, xml.lastIndexOf('>') + 1);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const next = each(m[1], m[2] === '/', re.lastIndex);
    if (next !== undefined) re.lastIndex = next;
  }
}

/**
 * Calls `each` for every `<tag>body</tag>` and `<tag/>` (body null). An element with no closing
 * tag ends the scan, because nothing after it can close either.
 */
function eachElement(xml: string, tag: string, each: (attrs: string, body: string | null) => void): void {
  const close = `</${tag}>`;
  eachOpenTag(xml, tag, (attrs, selfClosing, end) => {
    if (selfClosing) {
      each(attrs, null);
      return;
    }
    const at = xml.indexOf(close, end);
    if (at < 0) return xml.length;
    each(attrs, xml.slice(end, at));
    return at + close.length;
  });
}

/** The body of the first `<tag>` element: null when self closing, undefined when absent. */
function firstElement(xml: string, tag: string): string | null | undefined {
  let found: string | null | undefined;
  const close = `</${tag}>`;
  eachOpenTag(xml, tag, (_attrs, selfClosing, end) => {
    if (selfClosing) {
      found = null;
      return xml.length;
    }
    const at = xml.indexOf(close, end);
    if (at >= 0) found = xml.slice(end, at);
    return xml.length;
  });
  return found;
}

/** Remove every `<tag ...>...</tag>` block. An unclosed block is left in place. */
function stripElements(xml: string, tag: string): string {
  const open = `<${tag}`;
  const close = `</${tag}>`;
  let out = '';
  let last = 0;
  let from = 0;
  for (;;) {
    const at = xml.indexOf(open, from);
    if (at < 0) break;
    if (/\w/.test(xml.charAt(at + open.length))) {
      from = at + open.length;
      continue;
    }
    const end = xml.indexOf(close, at);
    if (end < 0) break;
    out += xml.slice(last, at);
    last = from = end + close.length;
  }
  return out + xml.slice(last);
}

/** Concatenate every <t> text node inside a fragment, ignoring phonetic runs. */
function collectText(fragment: string): string {
  let out = '';
  eachElement(stripElements(fragment, 'rPh'), 't', (_attrs, body) => {
    out += decodeXmlText(body ?? '');
  });
  return out;
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  eachElement(xml, 'si', (_attrs, body) => {
    out.push(collectText(body ?? ''));
  });
  return out;
}

function isDateFormatCode(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, '')
    .replace(/\\./g, '')
    .replace(/\[(?!(?:h+|m+|s+)\])[^\]]*\]/gi, '')
    .replace(/_./g, '')
    .replace(/\*./g, '');
  return /[dmyhs]/i.test(stripped);
}

function isDateNumFmtId(id: number): boolean {
  return (
    (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) || (id >= 50 && id <= 58)
  );
}

/** Returns the set of cellXfs indexes whose number format is a date or time. */
function parseDateStyles(xml: string): Set<number> {
  const custom = new Map<number, string>();
  eachOpenTag(xml, 'numFmt', (attrs) => {
    const a = parseAttrs(attrs);
    if (a.numFmtId !== undefined && a.formatCode !== undefined) custom.set(Number(a.numFmtId), a.formatCode);
  });
  const dateXfs = new Set<number>();
  const block = firstElement(xml, 'cellXfs');
  if (!block) return dateXfs;
  let idx = 0;
  eachOpenTag(block, 'xf', (attrs) => {
    const id = Number(parseAttrs(attrs).numFmtId ?? 0);
    const code = custom.get(id);
    if (code !== undefined ? isDateFormatCode(code) : isDateNumFmtId(id)) dateXfs.add(idx);
    idx++;
  });
  return dateXfs;
}

function serialToIso(serial: number, date1904: boolean): string {
  if (serial >= 0 && serial < 1) {
    const secs = Math.round(serial * 86400);
    const h = Math.floor(secs / 3600) % 24;
    const mi = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return [h, mi, s].map((n) => String(n).padStart(2, '0')).join(':');
  }
  // Excel counts a 29 February 1900 that never was, so days before it sit one later
  const early = !date1904 && serial < 60 ? 1 : 0;
  const ms = Math.round((serial - 25569 + early + (date1904 ? 1462 : 0)) * DAY_MS);
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(serial);
  const iso = d.toISOString();
  if (ms % DAY_MS === 0) return iso.slice(0, 10);
  return ms % 1000 === 0 ? iso.slice(0, 19) : iso.slice(0, 23);
}

function letterToIndex(letters: string): number {
  let n = 0;
  for (let i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
  return n - 1;
}

function parseSheetMatrix(
  xml: string,
  shared: string[],
  dateXfs: Set<number>,
  date1904: boolean,
  warn: (message: string) => void = () => undefined
): unknown[][] {
  let outOfBounds = 0;
  const grid: unknown[][] = [];
  let maxCol = 0;
  let curRow = 0;
  let nextCol = 0;
  const re = /<(row|c)\b([^>]*?)(\/?)>/g;
  const text = xml.slice(0, xml.lastIndexOf('>') + 1);
  let closeMissing = false;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1] === 'row') {
      const r = parseAttrs(m[2]).r;
      curRow = r ? Number(r) : curRow + 1;
      nextCol = 0;
      continue;
    }
    let inner = '';
    if (m[3] !== '/') {
      const end = closeMissing ? -1 : xml.indexOf('</c>', re.lastIndex);
      if (end < 0) {
        // No closing tag anywhere after this point, so no later cell can close either.
        closeMissing = true;
        continue;
      }
      inner = xml.slice(re.lastIndex, end);
      re.lastIndex = end + 4;
    }
    const a = parseAttrs(m[2]);
    let rowIdx = curRow - 1;
    let colIdx = nextCol;
    if (a.r) {
      const ref = /^([A-Za-z]+)(\d+)$/.exec(a.r);
      if (ref) {
        colIdx = letterToIndex(ref[1].toUpperCase());
        rowIdx = Number(ref[2]) - 1;
      }
    }
    nextCol = colIdx + 1;
    if (!Number.isInteger(rowIdx) || !Number.isInteger(colIdx) || rowIdx < 0 || rowIdx >= MAX_ROWS || colIdx < 0 || colIdx >= 16384) {
      outOfBounds++;
      continue;
    }
    // The matrix is dense, so a lone cell far from A1 would allocate every cell before it.
    if (Math.max(grid.length, rowIdx + 1) * Math.max(maxCol, colIdx + 1) > MAX_XLSX_MATRIX_CELLS) {
      throw new Error('Invalid XLSX: sheet is too large to import');
    }

    const vBody = firstElement(inner, 'v');
    const vText = typeof vBody === 'string' ? decodeXmlText(vBody) : undefined;
    const t = a.t ?? 'n';
    let value: unknown = null;
    if (t === 'inlineStr') {
      const is = firstElement(inner, 'is');
      value = typeof is === 'string' ? collectText(is) : null;
    } else if (vText !== undefined) {
      if (t === 's') value = shared[Number(vText)] ?? null;
      else if (t === 'str' || t === 'e' || t === 'd') value = vText;
      else if (t === 'b') value = vText === '1' || vText.toLowerCase() === 'true';
      else {
        const num = Number(vText);
        if (vText.trim() === '' || Number.isNaN(num)) value = vText === '' ? null : vText;
        else value = dateXfs.has(Number(a.s ?? 0)) ? serialToIso(num, date1904) : num;
      }
    } else {
      const f = firstElement(inner, 'f');
      if (f) value = `=${decodeXmlText(f)}`;
    }

    while (grid.length <= rowIdx) grid.push([]);
    const rowArr = grid[rowIdx];
    while (rowArr.length < colIdx) rowArr.push(null);
    rowArr[colIdx] = value;
    if (colIdx + 1 > maxCol) maxCol = colIdx + 1;
  }

  if (outOfBounds > 0) warn(`${outOfBounds} ${outOfBounds === 1 ? 'cell' : 'cells'} outside the sheet bounds (1,048,576 rows by 16,384 columns) ${outOfBounds === 1 ? 'was' : 'were'} skipped`);
  if (closeMissing) {
    warn(
      `A cell has no closing tag, so it and every cell after it were skipped`
    );
  }

  // A cell far from the rest makes a sheet that is nearly all padding
  const populated = grid.reduce((n, r) => n + r.reduce((m: number, v) => (v === null || v === undefined ? m : m + 1), 0), 0);
  if (grid.length * maxCol > 1_000_000 && grid.length * maxCol > populated * 64) {
    throw new Error('Invalid XLSX: sheet is too large for the data it holds');
  }
  for (const r of grid) while (r.length < maxCol) r.push(null);
  while (grid.length > 0 && grid[grid.length - 1].every((v) => v === null)) grid.pop();
  return grid;
}

function resolveXlsxTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = `xl/${target}`.split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

function shapeSheet(name: string, matrix: unknown[][], headerRow: boolean): XlsxImportSheet {
  const width = matrix.reduce((w, r) => Math.max(w, r.length), 0);
  const firstIdx = matrix.findIndex((r) => r.some((v) => v !== null));
  let headers: string[];
  let dataRows: unknown[][];
  if (headerRow && firstIdx >= 0) {
    headers = uniqueHeaders(
      matrix[firstIdx].map((v, i) => {
        const base = v === null || v === undefined ? '' : String(v).trim();
        return base || `col_${i}`;
      })
    );
    // Formulas in the file count the header rows. Shift them up so that, as in the
    // grid, row 1 is the first data row (the exact inverse of the export).
    const offset = firstIdx + 1;
    dataRows = matrix.slice(offset).map((r) =>
      r.map((v) =>
        typeof v === 'string' && v.length > 1 && v.startsWith('=')
          ? shiftFormulaReferences(v, -offset, 0, true)
          : v
      )
    );
  } else {
    headers = Array.from({ length: width }, (_, i) => `col_${i}`);
    dataRows = matrix;
  }
  const rows = dataRows
    .filter((r) => r.some((v) => v !== null))
    .map((r) => {
      const rec: Record<string, unknown> = {};
      headers.forEach((h, i) => {
        rec[h] = r[i] ?? null;
      });
      return rec;
    });
  return { name, headers, rows, matrix };
}

/**
 * Reads an `.xlsx` workbook. Date formatted numeric cells become ISO strings
 * (date only, local style date time without zone, or HH:MM:SS for times).
 * Requires DecompressionStream for DEFLATE entries (browsers, Node 18+).
 */
export async function importFromXlsx(
  input: Uint8Array | ArrayBuffer,
  options: XlsxImportOptions = {}
): Promise<{ sheets: XlsxImportSheet[]; warnings: ImportWarning[] }> {
  const warnings: ImportWarning[] = [];
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const entries = readZipDirectory(bytes);
  const decoder = new TextDecoder();
  const text = async (name: string): Promise<string | null> => {
    const data = await readZipEntry(bytes, entries, name);
    return data ? decoder.decode(data) : null;
  };

  const workbookXml = await text('xl/workbook.xml');
  if (workbookXml === null) throw new Error('Invalid XLSX: xl/workbook.xml is missing');
  const relsXml = (await text('xl/_rels/workbook.xml.rels')) ?? '';
  const rels = new Map<string, string>();
  const relRe = /<Relationship\b([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = relRe.exec(relsXml)) !== null) {
    const a = parseAttrs(m[1]);
    if (a.Id && a.Target) rels.set(a.Id, a.Target);
  }

  const date1904 = /<workbookPr\b[^>]*\bdate1904\s*=\s*["'](?:1|true)["']/i.test(workbookXml);
  const declared: Array<{ name: string; path: string }> = [];
  const sheetRe = /<sheet\b([^>]*?)\/?>/g;
  let idx = 0;
  while ((m = sheetRe.exec(workbookXml)) !== null) {
    const a = parseAttrs(m[1]);
    const target = rels.get(a['r:id'] ?? '') ?? `worksheets/sheet${idx + 1}.xml`;
    declared.push({ name: a.name ?? `Sheet${idx + 1}`, path: resolveXlsxTarget(target) });
    idx++;
  }

  const wanted = declared.filter((s, i) => {
    const f = options.sheet;
    if (f === undefined) return true;
    if (typeof f === 'number') return i === f;
    return s.name === f || s.name.toLowerCase() === f.toLowerCase();
  });
  if (wanted.length === 0) {
    if (options.sheet !== undefined) {
      const names = declared.map((d) => `"${d.name}"`).join(', ');
      throw new Error(`Sheet ${JSON.stringify(options.sheet)} not found. The workbook has ${declared.length === 0 ? 'no sheets' : names}`);
    }
    return { sheets: [], warnings };
  }

  const sharedXml = await text('xl/sharedStrings.xml');
  const shared = sharedXml ? parseSharedStrings(sharedXml) : [];
  const stylesXml = await text('xl/styles.xml');
  const dateXfs = stylesXml ? parseDateStyles(stylesXml) : new Set<number>();

  const headerRow = options.headerRow ?? true;
  const sheets: XlsxImportSheet[] = [];
  for (const s of wanted) {
    const xml = await text(s.path);
    if (xml === null) warnings.push({ message: `Sheet "${s.name}": its part ${s.path} is missing from the file, so the sheet was read as empty` });
    const matrix = xml
      ? parseSheetMatrix(xml, shared, dateXfs, date1904, (message) => warnings.push({ message: `Sheet "${s.name}": ${message}` }))
      : [];
    sheets.push(shapeSheet(s.name, matrix, headerRow));
  }
  return { sheets, warnings };
}
