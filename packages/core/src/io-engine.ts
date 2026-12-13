import { currencyDecimals } from './currency-decimals.js';
import { toWallClockMs } from './dates.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { cellText, dataColumns, isSafeBigInt, objectText, readBigInt, readDateTime, readTime } from './rich-types.js';
import { isSelfContainedFormula } from './formula-engine.js';
import { colIndexToLetter } from './formula-refs.js';
import { shiftFormulaReferences } from './formula-ref-shift.js';
import { ISO_DATE_RE, isAlign, parseIsoText, uniqueHeaders, type ImportWarning } from './text-io.js';
import { groupLabel, isSkippedRow, safeCellValue, setOwn } from './text-writers.js';
import type { ColumnDef, GridRow } from './types.js';
import type { CellSpanInfo } from './cell-spans.js';
import { applyCellMergesToIndex, resolveCellSpanIndex } from './internal/span-index.js';
import { cellNoteKey, noteMap, type CellMerge, type CellNote } from './sheet-tools.js';
import { groupBands, groupDepth } from './column-groups.js';
import { isLiteralColumn, type ExportExtraCell } from './export-shaping.js';
import { ZipStreamWriter, crc32Update } from './zip-writer.js';
import { parseCellStyle, type XlsxBorderSide, type XlsxCellStyle } from './xlsx-styles.js';

/** Worksheet row of the first data row (row 1 is the header) */
const FIRST_DATA_ROW = 2;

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
  /**
   * Write what a column's `cellStyle` gives as cell styles: colours, fill, bold, italic, underline,
   * strike-through, alignment, borders, font size and font. Default true. Set false to leave them out.
   */
  styles?: boolean;
  /** Lines of text above the header, one array per row. Text stays text, even when it starts with `=`. Default none. */
  prependRows?: ExportExtraCell[][];
  /** Lines of text below the data, one array per row. Default none. */
  appendRows?: ExportExtraCell[][];
  /**
   * Write a header row for each level of `ColumnDef.groupHeader` above the column names, with the
   * cells of a group merged. Default false.
   */
  groupHeaders?: boolean;
  /**
   * Merge the cells that a column's `colSpan` and `rowSpan` cover. Rows count from 0 among the rows
   * written. Default false.
   */
  mergeCells?: boolean;
  /**
   * Merges you made by hand, as `CellMerge` (`rowId`, `colKey`, `rowSpan`, `colSpan`). A merge is found by its
   * row id among the rows written, so a row `skipRow` leaves out takes its merges with it. It is cut at a group or
   * detail row and at the edge of the sheet, and left out when it touches a cell a `colSpan` or `rowSpan` covers.
   * Written whatever `mergeCells` is. Not available to the streaming writer.
   */
  merges?: readonly CellMerge[];
  /**
   * Notes to write as legacy Excel notes, as `CellNote` (`rowId`, `colKey`, `text`). A note is found by its row id
   * among the rows written, so a row `skipRow` leaves out takes its notes with it, and one on a group row, an unknown
   * row or an unknown column is left out. A later note on the same cell wins, and empty text writes none. Text is cut
   * to 32,767 characters. Not available to the streaming writer.
   */
  notes?: readonly CellNote[];
  /**
   * Freeze this many columns at the left, beside the frozen header. Default 0. A number above the
   * column count is cut to it.
   */
  freezeColumns?: number;
  /**
   * Freeze this many data rows under the header, so the header and those rows stay in view. Default 0.
   * Above 0 the header is frozen whatever `freezeHeader` says. A number above the row count is not cut.
   * Not available to the streaming writer.
   */
  freezeRows?: number;
  /** Give each column an outline level from the depth of its `groupHeader`, so Excel can fold the group. Default false. */
  columnOutline?: boolean;
  /**
   * Make links of cell text. `true` links text that starts with `http://`, `https://` or `mailto:`. A
   * function returns the address for a cell, or nothing. Only those three schemes are written.
   * Default false.
   */
  hyperlinks?: boolean | ((params: { value: unknown; row: GridRow<T>; column: ColumnDef<T> }) => string | null | undefined);
  /**
   * Put a picture in the cell. `true` uses text that is a `data:image/png`, `jpeg` or `gif` base64
   * URL. A function returns such a URL for a cell, or nothing. The picture fills the cell and the
   * cell holds no text. Default false.
   */
  images?: boolean | ((params: { value: unknown; row: GridRow<T>; column: ColumnDef<T> }) => string | null | undefined);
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
const FMT_TIME = 'hh:mm:ss';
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
    case 'datetime':
      return FMT_DATETIME;
    case 'time':
      return FMT_TIME;
    default:
      return null;
  }
}

interface XfKey {
  fmt: string | null;
  bold: boolean;
  header: boolean;
  align?: string;
  /** What a column's `cellStyle` gave, read once by `StyleRegistry.style` */
  css?: XlsxCellStyle | null;
}

const BASE_FONT = '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>';
const BOLD_FONT = '<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>';
const NO_FILL = '<fill><patternFill patternType="none"/></fill>';
const GRAY_FILL = '<fill><patternFill patternType="gray125"/></fill>';
const HEADER_FILL =
  '<fill><patternFill patternType="solid"><fgColor rgb="FFD9E1F2"/><bgColor indexed="64"/></patternFill></fill>';
const NO_BORDER = '<border><left/><right/><top/><bottom/><diagonal/></border>';
const HEADER_BORDER =
  '<border><left/><right/><top/><bottom style="thin"><color auto="1"/></bottom><diagonal/></border>';
/** Excel stops at 64,000 cell formats */
const MAX_XFS = 64000;

function borderSide(tag: string, side: XlsxBorderSide | null): string {
  if (!side) return `<${tag}/>`;
  return `<${tag} style="${side.style}"><color ${side.color ? `rgb="${side.color}"` : 'auto="1"'}/></${tag}>`;
}

class StyleRegistry {
  #customFmts = new Map<string, number>();
  #xfIndex = new Map<string, number>();
  #xfs: Array<{ numFmtId: number; font: number; fill: number; border: number; align?: string }> =
    [{ numFmtId: 0, font: 0, fill: 0, border: 0 }];
  #fonts = [BASE_FONT, BOLD_FONT];
  #fills = [NO_FILL, GRAY_FILL, HEADER_FILL];
  #borders = [NO_BORDER, HEADER_BORDER];
  #fontIndex = new Map(this.#fonts.map((x, i) => [x, i]));
  #fillIndex = new Map(this.#fills.map((x, i) => [x, i]));
  #borderIndex = new Map(this.#borders.map((x, i) => [x, i]));
  // A cellStyle that returns the same object each time is read once
  #byObject = new WeakMap<object, XlsxCellStyle | null>();
  #byText = new Map<string, XlsxCellStyle | null>();
  #bySig = new Map<string, XlsxCellStyle>();

  /** Reads a `cellStyle` result. Equal styles come back as the same object. */
  style(css: Record<string, string | number> | null | undefined): XlsxCellStyle | null {
    if (!css || typeof css !== 'object') return null;
    const seen = this.#byObject.get(css);
    if (seen !== undefined) return seen;
    // Most callbacks make a new object each time, with one of a few sets of values in it
    let text = '';
    for (const k in css) text += `${k}\u0001${css[k]}\u0002`;
    let found = this.#byText.get(text);
    if (found === undefined) {
      const read = parseCellStyle(css);
      found = read ? (this.#bySig.get(read.sig) ?? (this.#bySig.set(read.sig, read), read)) : null;
      if (this.#byText.size < 10_000) this.#byText.set(text, found);
    }
    this.#byObject.set(css, found);
    return found;
  }

  #slot(list: string[], index: Map<string, number>, xml: string): number {
    let at = index.get(xml);
    if (at === undefined) {
      at = list.length;
      list.push(xml);
      index.set(xml, at);
    }
    return at;
  }

  xf(key: XfKey): number {
    const css = this.#xfs.length < MAX_XFS ? key.css : null;
    const id = `${key.fmt ?? ''}|${key.bold ? 1 : 0}|${key.header ? 1 : 0}|${key.align ?? ''}${css ? `|${css.sig}` : ''}`;
    const existing = this.#xfIndex.get(id);
    if (existing !== undefined) return existing;
    let numFmtId = 0;
    if (key.fmt) {
      const builtin = BUILTIN_NUMFMT[key.fmt];
      if (builtin !== undefined) numFmtId = builtin;
      else {
        let cid = this.#customFmts.get(key.fmt);
        if (cid === undefined) {
          cid = 164 + this.#customFmts.size;
          this.#customFmts.set(key.fmt, cid);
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
    if (css) {
      entry.font = this.#slot(
        this.#fonts,
        this.#fontIndex,
        `<font>${key.bold || css.bold ? '<b/>' : ''}${css.italic ? '<i/>' : ''}${css.strike ? '<strike/>' : ''}` +
          `${css.underline ? '<u/>' : ''}<sz val="${css.size ?? 11}"/>${css.color ? `<color rgb="${css.color}"/>` : ''}` +
          `<name val="${xmlAttr(css.name ?? 'Calibri')}"/>${css.name ? '' : '<family val="2"/>'}</font>`
      );
      if (css.fill) {
        entry.fill = this.#slot(
          this.#fills,
          this.#fillIndex,
          `<fill><patternFill patternType="solid"><fgColor rgb="${css.fill}"/><bgColor indexed="64"/></patternFill></fill>`
        );
      }
      if (css.left || css.right || css.top || css.bottom) {
        entry.border = this.#slot(
          this.#borders,
          this.#borderIndex,
          `<border>${borderSide('left', css.left)}${borderSide('right', css.right)}${borderSide('top', css.top)}` +
            `${borderSide('bottom', css.bottom)}<diagonal/></border>`
        );
      }
      if (css.align) entry.align = css.align;
    }
    if (numFmtId === 0 && entry.font === 0 && entry.fill === 0 && entry.border === 0 && !entry.align) {
      this.#xfIndex.set(id, 0);
      return 0;
    }
    this.#xfs.push(entry);
    this.#xfIndex.set(id, this.#xfs.length - 1);
    return this.#xfs.length - 1;
  }

  toXml(): string {
    const fmts = [...this.#customFmts.entries()]
      .map(([code, id]) => `<numFmt numFmtId="${id}" formatCode="${xmlAttr(code)}"/>`)
      .join('');
    const xfs = this.#xfs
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
      (fmts ? `<numFmts count="${this.#customFmts.size}">${fmts}</numFmts>` : '') +
      `<fonts count="${this.#fonts.length}">${this.#fonts.join('')}</fonts>` +
      `<fills count="${this.#fills.length}">${this.#fills.join('')}</fills>` +
      `<borders count="${this.#borders.length}">${this.#borders.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.#xfs.length}">${xfs}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`
    );
  }
}

class SharedStrings {
  #index = new Map<string, number>();
  #list: string[] = [];
  count = 0;

  add(s: string): number {
    this.count++;
    let i = this.#index.get(s);
    if (i === undefined) {
      i = this.#list.length;
      this.#list.push(s);
      this.#index.set(s, i);
    }
    return i;
  }

  toXml(): string {
    const items = this.#list
      .map((s) => {
        const preserve = /^\s|\s$|\n/.test(s) ? ' xml:space="preserve"' : '';
        return `<si><t${preserve}>${xmlText(s)}</t></si>`;
      })
      .join('');
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${this.count}" uniqueCount="${this.#list.length}">${items}</sst>`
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
  /** Pictures of the workbook, by their data URL. Used by the synchronous writer. */
  media?: Map<string, { path: string; ext: string; bytes: Uint8Array }>;
  /** Picture bytes kept so far. */
  mediaBytes?: number;
  /** Data URLs that were left out, so a repeat is not decoded again. */
  mediaRejected?: Set<string>;
  /** Drawing parts made so far. */
  drawings?: number;
  /** Sheets with notes so far. */
  noteParts?: number;
  /** Blocks of 1,024 shape ids given to note drawings so far. */
  noteBlocks?: number;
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

// Excel counts a 29 February 1900 that never was, so days before it sit one earlier on export
function msToSerial(ms: number): number {
  const s = ms / DAY_MS + 25569;
  return s < 61 ? s - 1 : s;
}

function dateToSerial(d: Date): number {
  return msToSerial(toWallClockMs(d) as number);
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
  cached?: unknown,
  /** Given when the column's `cellStyle` is to be written for this cell */
  styleRow?: GridRow<T>
): string {
  const colFmt = numFmtFor(col);
  const align = col.align;
  let css: XlsxCellStyle | null = null;
  if (styleRow && col.cellStyle) {
    try {
      css = ctx.styles.style(col.cellStyle(formula !== undefined ? cached : raw, styleRow));
    } catch {
      // A style that fails on one cell must not lose the file
    }
  }
  const sty = (fmt: string | null): string => {
    const s = ctx.styles.xf({ fmt, bold, header: false, align, css });
    return s ? ` s="${s}"` : '';
  };

  const encode = (v: unknown): { t: string; v: string; fmt: string | null } | null => {
    if (v === null || v === undefined || v === '') return null;
    let val = v;
    if (col.dataType === 'datetime') {
      const ms = readDateTime(val);
      if (ms !== null) return { t: 'n', v: String(msToSerial(ms)), fmt: FMT_DATETIME };
    } else if (col.dataType === 'time') {
      const sec = readTime(val);
      if (sec !== null) return { t: 'n', v: String(sec / 86400), fmt: FMT_TIME };
    } else if (col.dataType === 'bigint') {
      // Excel holds numbers as doubles, and shows 15 digits, so a larger integer goes out as text
      const big = readBigInt(val, col.locale);
      if (big !== null) return isSafeBigInt(big) ? { t: 'n', v: big.toString(), fmt: null } : { t: 'str', v: big.toString(), fmt: null };
    } else if (col.dataType === 'object') {
      return { t: 'str', v: clipText(ctx, objectText(val)), fmt: null };
    } else if (col.dataType === 'tags' || col.dataType === 'masked') {
      const shown = cellText(val, col);
      return shown === '' ? null : { t: 'str', v: clipText(ctx, shown), fmt: null };
    }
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
  if (!enc) return bold || css ? `<c r="${ref}"${sty(null)}/>` : '';
  if (enc.t === 'str') {
    return stringCell(ctx, ref, sty(null), enc.v);
  }
  return `<c r="${ref}"${sty(enc.fmt)}${enc.t === 'b' ? ' t="b"' : ''}><v>${enc.v}</v></c>`;
}

function sheetNumToChars(px: number): number {
  return Math.max(4, Math.round(((px - 5) / 7) * 100) / 100);
}

/** What the synchronous writer watches in each row, for merged cells, links and pictures. */
interface RowExtras {
  /** True for a cell that a merge covers. It is not written. */
  covered(ci: number): boolean;
  /** Sees a cell's value. Returns true when a picture takes the cell, so no cell is written. */
  see(ref: string, ci: number, raw: unknown): boolean;
}

function buildRowXml<T>(
  row: GridRow<T>,
  rowNum: number,
  sheet: XlsxSheetOptions<T> & { columns: ColumnDef<T>[]; firstDataRow?: number },
  ctx: XlsxContext,
  maxLevel = 7,
  extras?: RowExtras
): { xml: string; level: number } {
  const { columns } = sheet;
  const outline = sheet.groupOutline ?? true;
  const isGroup = row.kind === 'group';
  const styled = !isGroup && sheet.styles !== false;
  const cells: string[] = [];
  columns.forEach((col, ci) => {
    const ref = `${colIndexToLetter(ci)}${rowNum}`;
    if (isGroup && ci === 0) {
      cells.push(sheetCell(ref, groupLabel(row), col, ctx, true));
      return;
    }
    if (!isGroup && extras?.covered(ci)) return;
    const raw = safeCellValue(row, col);
    if (!isGroup && extras?.see(ref, ci, raw)) return;
    const mapped = row.formulas?.[col.key];
    // Text from `processCell` is text, never a formula
    const held =
      isLiteralColumn(col, row) || col.formulas === false
        ? undefined
        : typeof mapped === 'string' && mapped.length > 0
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
      const text = shiftFormulaReferences(normalized, (sheet.firstDataRow ?? FIRST_DATA_ROW) - 1, 0, true).slice(1);
      let cachedValue: unknown;
      if (sheet.formulaValue) cachedValue = sheet.formulaValue(row, col, formula);
      else if (raw !== formula && !(typeof raw === 'string' && raw.startsWith('='))) cachedValue = raw;
      cells.push(sheetCell(ref, raw, col, ctx, isGroup, text, cachedValue, styled ? row : undefined));
    } else {
      // A formula that is not written as one still shows its text
      cells.push(sheetCell(ref, mode === 'none' || held === undefined ? raw : held, col, ctx, isGroup, undefined, undefined, styled ? row : undefined));
    }
  });
  const level = outline ? Math.min(maxLevel, Math.max(0, row.depth ?? 0)) : 0;
  return { xml: `<row r="${rowNum}"${level ? ` outlineLevel="${level}"` : ''}>${cells.join('')}</row>`, level };
}

const MAX_LINKS = 65530;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
/** Most pictures one workbook carries. Later ones are left out. */
const MAX_IMAGES = 1000;
/** Most picture bytes one workbook carries, after decoding. Later pictures are left out. */
const MAX_TOTAL_IMAGE_BYTES = 32 * 1024 * 1024;
const IMAGE_URL_RE = /^data:image\/(png|jpeg|jpg|gif);base64,([A-Za-z0-9+/=\s]+)$/i;
const LINK_RE = /^(?:https?:\/\/|mailto:)[^\u0000-\u001f\u007f\s]*$/i;

function decodeBase64(text: string): Uint8Array | null {
  try {
    const bin = atob(text.replace(/\s+/g, ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** The bytes of a picture, when the data URL is a PNG, JPEG or GIF whose first bytes say so. */
function readImage(url: string): { ext: string; bytes: Uint8Array } | null {
  if (url.length > MAX_IMAGE_BYTES * 1.4) return null;
  const m = IMAGE_URL_RE.exec(url);
  if (!m) return null;
  const bytes = decodeBase64(m[2]);
  if (!bytes || bytes.length < 8 || bytes.length > MAX_IMAGE_BYTES) return null;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
  const gif = bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  if (png) return { ext: 'png', bytes };
  if (jpeg) return { ext: 'jpeg', bytes };
  if (gif) return { ext: 'gif', bytes };
  return null;
}

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** A part of a sheet other than its XML: the relationships, the drawing and its relationships. */
interface SheetParts {
  rels: string | null;
  drawing: { index: number; xml: string; rels: string } | null;
  notes: { index: number; comments: string; vml: string } | null;
}

function extraRowXml(rowNum: number, cells: ExportExtraCell[], ctx: XlsxContext): string {
  const out: string[] = [];
  const n = Math.min(cells.length, 16384);
  for (let ci = 0; ci < n; ci++) {
    const v = cells[ci];
    if (v === null || v === undefined || v === '') continue;
    const ref = `${colIndexToLetter(ci)}${rowNum}`;
    if (typeof v === 'number') {
      out.push(Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : stringCell(ctx, ref, '', String(v)));
    } else if (typeof v === 'boolean') {
      out.push(`<c r="${ref}" t="b"><v>${v ? 1 : 0}</v></c>`);
    } else {
      out.push(stringCell(ctx, ref, '', clipText(ctx, String(v))));
    }
  }
  return `<row r="${rowNum}">${out.join('')}</row>`;
}

function buildSheetXml<T>(
  sheet: XlsxSheet<T>,
  ctx: XlsxContext,
  isFirst: boolean
): { xml: string; lastRow: number; headerRow: number; parts: SheetParts } {
  const { rows, columns } = sheet;
  const headerStyle = sheet.headerStyle ?? true;
  const freeze = sheet.freezeHeader ?? true;
  const useWidths = sheet.columnWidths ?? true;
  const rowXml: string[] = [];
  let maxLevel = 0;
  const top = sheet.prependRows ?? [];
  const bands = sheet.groupHeaders ? groupDepth(columns) : 0;
  const headerRow = top.length + bands + 1;
  const firstDataRow = headerRow + 1;
  const merges: string[] = [];
  const lastCol = columns.length > 0 ? colIndexToLetter(columns.length - 1) : 'A';

  top.forEach((cells, i) => rowXml.push(extraRowXml(i + 1, cells, ctx)));

  const hStyle = ctx.styles.xf({ fmt: null, bold: false, header: headerStyle, align: undefined });
  const hAttr = hStyle ? ` s="${hStyle}"` : '';
  if (bands > 0) {
    const gStyle = ctx.styles.xf({ fmt: null, bold: false, header: headerStyle, align: 'center' });
    const gAttr = gStyle ? ` s="${gStyle}"` : '';
    for (let level = 0; level < bands; level++) {
      const r = top.length + level + 1;
      const cells: string[] = [];
      for (const band of groupBands(columns, level)) {
        const ref = `${colIndexToLetter(band.start)}${r}`;
        cells.push(band.name === '' ? `<c r="${ref}"${gAttr}/>` : stringCell(ctx, ref, gAttr, clipText(ctx, band.name)));
        if (band.span > 1) merges.push(`${ref}:${colIndexToLetter(band.start + band.span - 1)}${r}`);
      }
      rowXml.push(`<row r="${r}">${cells.join('')}</row>`);
    }
  }
  const headerCells = columns
    .map((col, ci) => {
      return stringCell(ctx, `${colIndexToLetter(ci)}${headerRow}`, hAttr, clipText(ctx, col.title));
    })
    .join('');
  rowXml.push(`<row r="${headerRow}">${headerCells}</row>`);

  // Merged cells, links and pictures are looked for only when asked for
  const links: Array<{ ref: string; url: string }> = [];
  const pictures: Array<{ ci: number; row: number; target: string }> = [];
  const handMerges = sheet.merges ?? [];
  const wantSpans = (sheet.mergeCells === true && columns.some((c) => c.colSpan || c.rowSpan)) || handMerges.length > 0;
  const wantLinks = !!sheet.hyperlinks;
  const noteText = sheet.notes && sheet.notes.length > 0 ? noteMap(sheet.notes) : null;
  const colKeys = noteText ? columns.map((c) => c.key) : [];
  const noteCells: Array<{ ci: number; row: number; text: string }> = [];
  const wantImages = !!sheet.images;
  const rowShape = { ...sheet, firstDataRow };
  // One map of every span and merge, by position among the rows written. Spans are not made at a group row
  // and a callback that fails leaves its cell unmerged.
  let spans = new Map<number, CellSpanInfo>();
  const spanColsByRow = new Map<number, number[]>();
  if (wantSpans) {
    const kept = rows.filter((r) => !isSkippedRow(r));
    if (sheet.mergeCells === true) {
      const guard = (fn: ((row: GridRow<T>, i: number) => number) | undefined) =>
        fn
          ? (row: GridRow<T>, i: number) => {
              if (row.kind === 'group') return 1;
              try {
                return fn(row, i);
              } catch {
                return 1;
              }
            }
          : undefined;
      spans = resolveCellSpanIndex(
        kept,
        columns.map((c) => (c.colSpan || c.rowSpan ? { ...c, colSpan: guard(c.colSpan), rowSpan: guard(c.rowSpan) } : c))
      );
    }
    applyCellMergesToIndex(spans, handMerges, kept, columns);
    // The columns of each row that a span or merge touches, so the rows written visit those cells alone
    const n = columns.length;
    for (const key of spans.keys()) {
      const r = Math.floor(key / n);
      const list = spanColsByRow.get(r);
      if (list) list.push(key % n);
      else spanColsByRow.set(r, [key % n]);
    }
    for (const list of spanColsByRow.values()) list.sort((a, b) => a - b);
  }
  let current: GridRow<T> | null = null;
  let blank = new Set<number>();
  const extras: RowExtras | undefined =
    wantSpans || wantLinks || wantImages
      ? {
          covered: (ci) => blank.has(ci),
          see: (ref, ci, raw) => {
            const row = current;
            if (!row) return false;
            const col = columns[ci];
            // A masked column never gives its raw value to a link or a picture
            if (col.dataType === 'masked') raw = cellText(raw, col);
            if (wantImages) {
              const url = typeof sheet.images === 'function' ? sheet.images({ value: raw, row, column: col }) : raw;
              if (typeof url === 'string' && url.startsWith('data:image/')) {
                let media = ctx.media?.get(url);
                if (!media && ctx.media && !ctx.mediaRejected?.has(url)) {
                  // Past the picture count there is no point in decoding the next one
                  const img = ctx.media.size < MAX_IMAGES ? readImage(url) : null;
                  if (img && (ctx.mediaBytes ?? 0) + img.bytes.length <= MAX_TOTAL_IMAGE_BYTES) {
                    media = { path: `xl/media/image${ctx.media.size + 1}.${img.ext}`, ext: img.ext, bytes: img.bytes };
                    ctx.media.set(url, media);
                    ctx.mediaBytes = (ctx.mediaBytes ?? 0) + img.bytes.length;
                  } else ctx.mediaRejected?.add(url);
                }
                if (media) {
                  pictures.push({ ci, row: Number(/\d+$/.exec(ref)?.[0]) - 1, target: `../media/${media.path.slice(9)}` });
                  return true;
                }
              }
            }
            if (wantLinks && links.length < MAX_LINKS) {
              const url =
                typeof sheet.hyperlinks === 'function'
                  ? sheet.hyperlinks({ value: raw, row, column: col })
                  : typeof raw === 'string'
                    ? raw.trim()
                    : null;
              if (typeof url === 'string' && url.length <= 2083 && LINK_RE.test(url)) links.push({ ref, url });
            }
            return false;
          },
        }
      : undefined;

  let rowNum = firstDataRow;
  let dataIndex = 0;
  for (const row of rows) {
    if (isSkippedRow(row)) continue;
    if (rowNum > MAX_ROWS) {
      ctx.cut.rowsDropped++;
      continue;
    }
    current = row;
    blank = new Set<number>();
    if (wantSpans) {
      for (const ci of spanColsByRow.get(dataIndex) ?? []) {
        const span = spans.get(dataIndex * columns.length + ci)!;
        if (span.covered) {
          blank.add(ci);
          continue;
        }
        const down = Math.min(span.rowSpan, MAX_ROWS - rowNum + 1);
        if (span.colSpan === 1 && down === 1) continue;
        merges.push(`${colIndexToLetter(ci)}${rowNum}:${colIndexToLetter(ci + span.colSpan - 1)}${rowNum + down - 1}`);
      }
    }
    if (noteText && row.kind !== 'group') {
      colKeys.forEach((key, ci) => {
        const text = noteText.get(cellNoteKey(row.id, key));
        if (text !== undefined) noteCells.push({ ci, row: rowNum, text: text.slice(0, 32767) });
      });
    }
    const built = buildRowXml(row, rowNum, rowShape, ctx, 7, extras);
    if (built.level > maxLevel) maxLevel = built.level;
    rowXml.push(built.xml);
    rowNum++;
    dataIndex++;
  }
  const lastRow = rowNum - 1;
  let endRow = lastRow;
  for (const cells of sheet.appendRows ?? []) {
    endRow++;
    if (endRow > MAX_ROWS) {
      ctx.cut.rowsDropped++;
      continue;
    }
    rowXml.push(extraRowXml(endRow, cells, ctx));
  }

  let colLevels = 0;
  const outline = sheet.columnOutline === true;
  if (outline) {
    for (const c of columns) colLevels = Math.max(colLevels, Math.min(7, groupDepth([c])));
  }
  const sheetPr = maxLevel > 0 ? '<sheetPr><outlinePr summaryBelow="0"/></sheetPr>' : '';
  const dimension = `<dimension ref="A1:${lastCol}${Math.min(endRow, MAX_ROWS)}"/>`;
  const xSplit = Math.max(0, Math.min(columns.length, Math.floor(sheet.freezeColumns ?? 0)));
  const extraRows = Math.max(0, Math.floor(sheet.freezeRows ?? 0));
  const ySplit = columns.length > 0 && (freeze || extraRows > 0) ? headerRow + extraRows : 0;
  let pane = '';
  if (xSplit > 0 && ySplit > 0) {
    const at = `${colIndexToLetter(xSplit)}${ySplit + 1}`;
    pane =
      `<pane xSplit="${xSplit}" ySplit="${ySplit}" topLeftCell="${at}" activePane="bottomRight" state="frozen"/>` +
      `<selection pane="topRight" activeCell="${colIndexToLetter(xSplit)}1" sqref="${colIndexToLetter(xSplit)}1"/>` +
      `<selection pane="bottomLeft" activeCell="A${ySplit + 1}" sqref="A${ySplit + 1}"/>` +
      `<selection pane="bottomRight" activeCell="${at}" sqref="${at}"/>`;
  } else if (xSplit > 0) {
    const at = `${colIndexToLetter(xSplit)}1`;
    pane =
      `<pane xSplit="${xSplit}" topLeftCell="${at}" activePane="topRight" state="frozen"/>` +
      `<selection pane="topRight" activeCell="${at}" sqref="${at}"/>`;
  } else if (ySplit > 0) {
    pane = `<pane ySplit="${ySplit}" topLeftCell="A${ySplit + 1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A${ySplit + 1}" sqref="A${ySplit + 1}"/>`;
  }
  const views = `<sheetViews><sheetView${isFirst ? ' tabSelected="1"' : ''} workbookViewId="0">${pane}</sheetView></sheetViews>`;
  const fmtPr = `<sheetFormatPr defaultRowHeight="15"${maxLevel ? ` outlineLevelRow="${maxLevel}"` : ''}${colLevels ? ` outlineLevelCol="${colLevels}"` : ''}/>`;
  const cols =
    columns.length > 0
      ? `<cols>${columns
          .map((col, ci) => {
            const w = useWidths
              ? col.width !== undefined
                ? sheetNumToChars(col.width)
                : Math.max(10, Math.min(60, col.title.length + 4))
              : 8.43;
            const level = outline ? Math.min(7, groupDepth([col])) : 0;
            return `<col min="${ci + 1}" max="${ci + 1}" width="${w}" customWidth="1"${level ? ` outlineLevel="${level}"` : ''}/>`;
          })
          .join('')}</cols>`
      : '';
  const filter =
    (sheet.autoFilter ?? false) && columns.length > 0
      ? `<autoFilter ref="A${headerRow}:${lastCol}${lastRow}"/>`
      : '';
  const mergeXml =
    merges.length > 0 ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';

  // Relationships: links first, then the drawing
  const rels: string[] = [];
  const linkXml: string[] = [];
  for (const l of links) {
    rels.push(
      `<Relationship Id="rId${rels.length + 1}" Type="${REL_NS}/hyperlink" Target="${xmlAttr(l.url)}" TargetMode="External"/>`
    );
    linkXml.push(`<hyperlink ref="${l.ref}" r:id="rId${rels.length}"/>`);
  }
  let drawing: SheetParts['drawing'] = null;
  let drawingXml = '';
  if (pictures.length > 0) {
    const index = (ctx.drawings = (ctx.drawings ?? 0) + 1);
    rels.push(`<Relationship Id="rId${rels.length + 1}" Type="${REL_NS}/drawing" Target="../drawings/drawing${index}.xml"/>`);
    drawingXml = `<drawing r:id="rId${rels.length}"/>`;
    const targets = [...new Set(pictures.map((p) => p.target))];
    const anchors = pictures
      .map((p, i) => {
        const id = targets.indexOf(p.target) + 1;
        return (
          `<xdr:twoCellAnchor editAs="oneCell"><xdr:from><xdr:col>${p.ci}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${p.row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from>` +
          `<xdr:to><xdr:col>${p.ci + 1}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${p.row + 1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>` +
          `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="Picture ${i + 1}"/><xdr:cNvPicPr/></xdr:nvPicPr>` +
          `<xdr:blipFill><a:blip r:embed="rId${id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
          `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:twoCellAnchor>`
        );
      })
      .join('');
    drawing = {
      index,
      xml:
        `${XML_DECL}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL_NS}">${anchors}</xdr:wsDr>`,
      rels:
        `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        targets.map((t, i) => `<Relationship Id="rId${i + 1}" Type="${REL_NS}/image" Target="${t}"/>`).join('') +
        `</Relationships>`,
    };
  }

  let notes: SheetParts['notes'] = null;
  let legacyXml = '';
  if (noteCells.length > 0) {
    const index = (ctx.noteParts = (ctx.noteParts ?? 0) + 1);
    rels.push(`<Relationship Id="rId${rels.length + 1}" Type="${REL_NS}/comments" Target="../comments${index}.xml"/>`);
    rels.push(`<Relationship Id="rId${rels.length + 1}" Type="${REL_NS}/vmlDrawing" Target="../drawings/vmlDrawing${index}.vml"/>`);
    legacyXml = `<legacyDrawing r:id="rId${rels.length}"/>`;
    const firstBlock = (ctx.noteBlocks ?? 0) + 1;
    const blocks = Math.ceil(noteCells.length / 1023);
    ctx.noteBlocks = firstBlock + blocks - 1;
    notes = {
      index,
      comments:
        `${XML_DECL}<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>Cobalt Grid</author></authors><commentList>` +
        noteCells
          .map((n) => `<comment ref="${colIndexToLetter(n.ci)}${n.row}" authorId="0"><text><t xml:space="preserve">${xmlText(n.text)}</t></text></comment>`)
          .join('') +
        `</commentList></comments>`,
      vml:
        `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">` +
        `<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${Array.from({ length: blocks }, (_, b) => firstBlock + b).join(',')}"/></o:shapelayout>` +
        `<v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>` +
        noteCells
          .map((n, i) => {
            // A block holds the ids from block * 1024 to block * 1024 + 1023, so 1023 notes fit in one block after its first id
            const id = (firstBlock + Math.floor(i / 1023)) * 1024 + (i % 1023) + 1;
            return (
              `<v:shape id="_x0000_s${id}" type="#_x0000_t202" style="position:absolute;margin-left:80pt;margin-top:5pt;width:120pt;height:60pt;z-index:${i + 1};visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto">` +
              `<v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/>` +
              `<v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox>` +
              `<x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/>` +
              `<x:Anchor>${n.ci + 1}, 15, ${Math.max(0, n.row - 2)}, 10, ${n.ci + 3}, 15, ${n.row + 2}, 4</x:Anchor>` +
              `<x:AutoFill>False</x:AutoFill><x:Row>${n.row - 1}</x:Row><x:Column>${n.ci}</x:Column></x:ClientData></v:shape>`
            );
          })
          .join('') +
        `</xml>`,
    };
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL_NS}">` +
    `${sheetPr}${dimension}${views}${fmtPr}${cols}<sheetData>${rowXml.join('')}</sheetData>${filter}${mergeXml}` +
    `${linkXml.length ? `<hyperlinks>${linkXml.join('')}</hyperlinks>` : ''}${drawingXml}${legacyXml}</worksheet>`;
  return {
    xml,
    lastRow,
    headerRow,
    parts: {
      rels: rels.length ? `${XML_DECL}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>` : null,
      drawing,
      notes,
    },
  };
}

function sanitizeSheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = raw.replace(/[:\\/?*[\]]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '').replace(/^'+|'+$/g, '').trim();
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
  shared: boolean,
  extra?: { drawings: number; exts: string[]; notes?: number }
) {
  const XML = XML_DECL;
  const n = count;
  const contentTypes =
    `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    (extra?.exts ?? []).map((e) => `<Default Extension="${e}" ContentType="image/${e}"/>`).join('') +
    ((extra?.notes ?? 0) > 0 ? `<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>` : '') +
    Array.from({ length: extra?.notes ?? 0 }, (_, i) => `<Override PartName="/xl/comments${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>`).join('') +
    Array.from({ length: extra?.drawings ?? 0 }, (_, i) => `<Override PartName="/xl/drawings/drawing${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`).join('') +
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

  const made = options.created instanceof Date && !Number.isNaN(options.created.getTime()) ? options.created : new Date();
  const created = made.toISOString().replace(/\.\d+Z$/, 'Z');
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
  const list = (sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [], columns: [] }]).map((s) => ({ ...s, columns: dataColumns(s.columns) }));
  const names = sanitizeSheetNames(list.map((s) => s.name));
  const ctx: XlsxContext = { styles: new StyleRegistry(), strings: new SharedStrings(), cut: newCut(), media: new Map(), mediaBytes: 0, mediaRejected: new Set() };
  const enc = new TextEncoder();

  const sheetFiles: ZipFile[] = [];
  const filterNames: string[] = [];
  list.forEach((sheet, i) => {
    const built = buildSheetXml(sheet as XlsxSheet<T>, ctx, i === 0);
    sheetFiles.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(built.xml) });
    if (built.parts.rels) {
      sheetFiles.push({ name: `xl/worksheets/_rels/sheet${i + 1}.xml.rels`, data: enc.encode(built.parts.rels) });
    }
    if (built.parts.drawing) {
      const d = built.parts.drawing;
      sheetFiles.push({ name: `xl/drawings/drawing${d.index}.xml`, data: enc.encode(d.xml) });
      sheetFiles.push({ name: `xl/drawings/_rels/drawing${d.index}.xml.rels`, data: enc.encode(d.rels) });
    }
    if (built.parts.notes) {
      const n = built.parts.notes;
      sheetFiles.push({ name: `xl/comments${n.index}.xml`, data: enc.encode(n.comments) });
      sheetFiles.push({ name: `xl/drawings/vmlDrawing${n.index}.vml`, data: enc.encode(n.vml) });
    }
    if ((sheet.autoFilter ?? false) && sheet.columns.length > 0) {
      const last = colIndexToLetter(sheet.columns.length - 1);
      const q = names[i].replace(/'/g, "''");
      filterNames.push(
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${xmlAttr(q)}'!$A$${built.headerRow}:$${last}$${built.lastRow}</definedName>`
      );
    }
  });
  const media = [...(ctx.media?.values() ?? [])];
  for (const m of media) sheetFiles.push({ name: m.path, data: m.bytes });

  const pkg = buildPackageParts(list.length, names, filterNames, options, true, {
    drawings: ctx.drawings ?? 0,
    notes: ctx.noteParts ?? 0,
    exts: [...new Set(media.map((m) => m.ext))],
  });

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
 * `options.sheetName` names the sheet, `CobaltGrid` by default.
 */
export function exportToXlsxBytes<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  opts: XlsxExportOptions<T> = {}
): Uint8Array {
  assertOptionsObject(opts, 'exportToXlsxBytes(rows, columns, { sheetName, ... })');
  return exportWorkbookToXlsxBytes(
    [{ ...opts, name: opts.sheetName ?? 'CobaltGrid', rows, columns }],
    opts
  );
}

// ==================== XLSX STREAMING WRITER ====================

/**
 * The sheet options the streaming writer honours. It is a list of what it reads, so a new sheet
 * option is not streamable until it is added here.
 */
export type XlsxStreamSheetOptions<T = Record<string, unknown>> = Pick<
  XlsxSheetOptions<T>,
  'formulas' | 'headerStyle' | 'freezeHeader' | 'autoFilter' | 'columnWidths' | 'groupOutline' | 'formulaValue' | 'styles'
>;

export interface XlsxStreamSheet<T = Record<string, unknown>> extends XlsxStreamSheetOptions<T> {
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
  /** Write ZIP64 structures in every part. Default false. Sheet parts always use ZIP64, so they can pass 4 GiB. */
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
 * Entries use ZIP data descriptors. Sheet parts always announce ZIP64, so they can pass 4 GiB.
 * Other parts use ZIP64 only when `zip64` is set. The central directory uses ZIP64 records when
 * a size, offset or count passes the 32-bit limits.
 */
export async function* exportWorkbookToXlsxStream<T = Record<string, unknown>>(
  sheets: XlsxStreamSheet<T>[],
  options: XlsxStreamOptions = {}
): AsyncGenerator<Uint8Array, void, undefined> {
  const list: XlsxStreamSheet<T>[] = (sheets.length > 0 ? sheets : [{ name: 'Sheet1', rows: [], columns: [] }]).map((s) => ({
    ...s,
    columns: dataColumns(s.columns),
  }));
  const names = sanitizeSheetNames(list.map((s) => s.name));
  const ctx: XlsxContext = { styles: new StyleRegistry(), strings: new SharedStrings(), inline: true, cut: newCut() };
  const enc = new TextEncoder();
  const compress = options.compress ?? false;
  const chunkSize = Math.max(1, options.chunkSize ?? 65536);
  const zip = new ZipStreamWriter({ zip64: options.zip64, limit: options.zip64Limit });

  async function* entry(
    name: string,
    chunks: Iterable<string> | AsyncIterable<string>,
    zip64 = false
  ): AsyncGenerator<Uint8Array> {
    yield zip.begin(name, compress ? 8 : 0, zip64);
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
      }),
      // A sheet part can pass 4 GiB, and the local header is written before its size is known
      true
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
 * Streaming export of one sheet. `options.sheetName` names the sheet. `rows` is read once.
 */
export function exportToXlsxStream<T = Record<string, unknown>>(
  rows: Iterable<GridRow<T>> | AsyncIterable<GridRow<T>>,
  columns: ColumnDef<T>[],
  opts: XlsxStreamSheetOptions<T> & XlsxStreamOptions & { sheetName?: string; maxOutlineLevel?: number } = {}
): AsyncGenerator<Uint8Array, void, undefined> {
  assertOptionsObject(opts, 'exportToXlsxStream(rows, columns, { sheetName, ... })');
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
  /**
   * `'values'`, the default, returns the cached result of a formula and falls back to the formula
   * text (`=A1*2`) when the file holds no result. `'text'` returns the formula text whenever the
   * cell has a formula. A shared formula child with no text keeps its cached value either way.
   */
  formulas?: 'values' | 'text';
}

export interface XlsxImportSheet {
  name: string;
  headers: string[];
  /** Records keyed by header. Fully empty rows are omitted. */
  rows: Record<string, unknown>[];
  /**
   * Rows frozen under the header by a frozen pane, 0 when there is none. Without a header row it is
   * every frozen row. Only a pane with `state="frozen"` or `"frozenSplit"` counts.
   */
  frozenRows: number;
  /** Columns frozen at the left by a frozen pane (its `xSplit`), 0 when there is none. */
  frozenColumns: number;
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
/** Largest total the reader will inflate across all the parts of one workbook. */
const MAX_XLSX_TOTAL_BYTES = 512 * 1024 * 1024;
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
  name: string,
  budget?: { left: number }
): Promise<Uint8Array | null> {
  const entry = entries.get(name.toLowerCase());
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = entry.localOffset;
  if (o + 30 > bytes.length || view.getUint32(o, true) !== 0x04034b50) {
    throw new Error('Invalid XLSX: bad local header');
  }
  if (entry.size > MAX_XLSX_PART_BYTES) throw new Error('Invalid XLSX: a part is too large to read');
  if (budget) {
    budget.left -= entry.size;
    if (budget.left < 0) throw new Error('Invalid XLSX: the parts are too large to read');
  }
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
  warn: (message: string) => void = () => undefined,
  formulasAsText = false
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
    // An empty body (a shared formula child) keeps the cached value.
    const fBody = firstElement(inner, 'f');
    const formulaText = typeof fBody === 'string' && fBody.trim() !== '' ? decodeXmlText(fBody) : undefined;
    let value: unknown = null;
    if (t === 'inlineStr') {
      const is = firstElement(inner, 'is');
      value = typeof is === 'string' ? collectText(is) : null;
    } else if (formulaText !== undefined && (formulasAsText || vText === undefined)) {
      value = `=${formulaText}`;
    } else if (vText !== undefined) {
      if (t === 's') value = shared[Number(vText)] ?? null;
      else if (t === 'str' || t === 'e' || t === 'd') value = vText;
      else if (t === 'b') value = vText === '1' || vText.toLowerCase() === 'true';
      else {
        const num = Number(vText);
        if (vText.trim() === '' || Number.isNaN(num)) value = vText === '' ? null : vText;
        else value = dateXfs.has(Number(a.s ?? 0)) ? serialToIso(num, date1904) : num;
      }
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

/** Rows above, and columns left of, the frozen split of a worksheet, or 0 for each */
function parseFrozenSplit(xml: string): { rows: number; columns: number } {
  const pane = /<pane\b([^>]*?)\/?>/.exec(xml);
  if (!pane) return { rows: 0, columns: 0 };
  const a = parseAttrs(pane[1]);
  if (a.state !== 'frozen' && a.state !== 'frozenSplit') return { rows: 0, columns: 0 };
  const count = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
  return { rows: count(a.ySplit), columns: count(a.xSplit) };
}

function shapeSheet(name: string, matrix: unknown[][], headerRow: boolean, frozen = { rows: 0, columns: 0 }): XlsxImportSheet {
  const frozenSplit = frozen.rows;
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
        setOwn(rec, h, r[i] ?? null);
      });
      return rec;
    });
  const headerRows = headerRow && firstIdx >= 0 ? firstIdx + 1 : 0;
  return { name, headers, rows, matrix, frozenRows: Math.max(0, frozenSplit - headerRows), frozenColumns: frozen.columns };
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
  const budget = { left: MAX_XLSX_TOTAL_BYTES };
  const text = async (name: string): Promise<string | null> => {
    const data = await readZipEntry(bytes, entries, name, budget);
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
      ? parseSheetMatrix(xml, shared, dateXfs, date1904, (message) => warnings.push({ message: `Sheet "${s.name}": ${message}` }), options.formulas === 'text')
      : [];
    sheets.push(shapeSheet(s.name, matrix, headerRow, xml ? parseFrozenSplit(xml) : undefined));
  }
  return { sheets, warnings };
}
