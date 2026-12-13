import { formatCellValue, getCellValue } from './data-pipeline.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { dataColumns } from './rich-types.js';
import { buildToUnicode, bytesToBinaryString, parseTrueType, type ParsedTrueType } from './pdf-font.js';
import { bidiVisual, hasRtl, paragraphIsRtl, presentationBase, shapeArabic } from './pdf-bidi.js';
import { readPdfImage, type PdfImage } from './pdf-image.js';
import type { ColumnDef, GridRow } from './types.js';

// ==================== ZERO-DEPENDENCY NATIVE PDF 1.4 EXPORTER ====================

// Windows-1252 code points for 0x80-0x9F (the part that differs from Latin-1).
const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Maps a code point to a WinAnsi byte; unsupported characters become '?', whitespace/control become space. */
function toWinAnsi(cp: number): number {
  if (cp >= 0x20 && cp <= 0x7e) return cp;
  if (cp >= 0xa1 && cp <= 0xff) return cp;
  if (cp === 0xa0) return 0x20;
  const high = CP1252_HIGH[cp];
  if (high !== undefined) return high;
  if (cp < 0x20 || (cp >= 0x7f && cp <= 0xa0) || (cp >= 0x2000 && cp <= 0x200f) || cp === 0x202f || cp === 0x2028 || cp === 0x2029) {
    return 0x20;
  }
  return 0x3f;
}

/** Builds an ASCII-only PDF literal string; bytes outside printable ASCII use octal escapes. */
function pdfString(bytes: number[]): string {
  let out = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b >= 0x20 && b <= 0x7e) out += String.fromCharCode(b);
    else out += `\\${b.toString(8).padStart(3, '0')}`;
  }
  return `${out})`;
}

function encodeWinAnsi(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) bytes.push(toWinAnsi(ch.codePointAt(0)!));
  return bytes;
}

// Helvetica advance widths for ASCII 32..126 (units per 1000).
const HELV_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

function byteWidth(b: number, bold: boolean): number {
  const w = b >= 0x20 && b <= 0x7e ? HELV_WIDTHS[b - 0x20] : 556;
  return bold ? w * 1.06 : w;
}

/** How text becomes PDF string codes, measured and shown. Base-14 Helvetica by default. */
interface PdfTextCodec {
  /** Codes in the order they are drawn. `rtl` is the paragraph direction, found from the text when left out. */
  encode(text: string, rtl?: boolean): number[];
  width(code: number, bold: boolean): number;
  dots: number[];
  show(codes: number[]): string;
}

const HELVETICA_CODEC: PdfTextCodec = {
  encode: encodeWinAnsi,
  width: byteWidth,
  dots: [0x2e, 0x2e, 0x2e],
  show: pdfString,
};

function textWidth(bytes: number[], size: number, bold: boolean, codec: PdfTextCodec = HELVETICA_CODEC): number {
  let w = 0;
  for (const b of bytes) w += codec.width(b, bold);
  return (w * size) / 1000;
}

function fitBytes(
  bytes: number[],
  maxWidth: number,
  size: number,
  bold: boolean,
  codec: PdfTextCodec = HELVETICA_CODEC
): number[] {
  if (textWidth(bytes, size, bold, codec) <= maxWidth) return bytes;
  const dots = codec.dots;
  const budget = maxWidth - textWidth(dots, size, bold, codec);
  const out: number[] = [];
  let w = 0;
  for (const b of bytes) {
    const bw = (codec.width(b, bold) * size) / 1000;
    if (w + bw > budget) break;
    out.push(b);
    w += bw;
  }
  return budget <= 0 ? [] : out.concat(dots);
}

/** The text of a header or footer band. Each part may use `{page}`, `{pages}`, `{title}` and `{date}`. */
export interface PdfBand {
  left?: string;
  centre?: string;
  right?: string;
}

/** What a `cellStyle` callback of a PDF export may return. Colours are `#rgb`, `#rrggbb`, `rgb(r, g, b)` or a basic CSS colour name. */
export interface PdfCellStyle {
  color?: string;
  background?: string;
  bold?: boolean;
}

export interface PdfCellStyleParams<T = Record<string, unknown>> {
  value: unknown;
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
}

export interface PdfWatermark {
  text: string;
  /** Font size in points. Default 64. */
  size?: number;
  /** Default `#808080`. */
  color?: string;
  /** From 0 to 1. Default 0.18. */
  opacity?: number;
  /** Degrees anticlockwise. Default 45. */
  angle?: number;
}

export interface PdfCoverPage {
  /** Default is the export title. */
  title?: string;
  subtitle?: string;
  /** Lines of text under the subtitle. */
  lines?: string[];
}

export interface PdfExportOptions<T = Record<string, unknown>> {
  /** The heading of the first page and the document title. Default `Cobalt Grid Export`. */
  title?: string;
  /** Maximum number of data rows written (default 10000). A note is added to the last page when rows are cut. */
  maxRows?: number;
  /**
   * A TrueType (glyf) font as bytes. When given, all text is set in it as an embedded subset
   * Type0 font with a ToUnicode map, so Greek, Cyrillic, CJK and other characters print and
   * can be selected and searched. Characters the font lacks print as its "?" glyph, or its
   * missing-glyph box. Hebrew and Arabic are reordered and Arabic letters are joined, when the
   * font has the characters. Other complex scripts are not shaped. Without this option the
   * output uses Helvetica and WinAnsi, as before.
   */
  font?: Uint8Array;
  /** Paper size. `letter` is 8.5 by 11 inches and is the default. `a4` is 210 by 297 mm. */
  pageSize?: 'a4' | 'letter';
  /** The footer text of a page. Default `Page 1 of 3`. */
  pageLabel?: (page: number, pages: number) => string;
  /** The note when rows were cut. Default `Showing first 10000 of 12000 rows`. */
  truncatedLabel?: (shown: number, total: number) => string;
  /** Page margins in points. A number sets all four sides. Default 36. */
  margins?: number | { top?: number; right?: number; bottom?: number; left?: number };
  /** `auto`, the default, uses landscape for more than six columns. */
  orientation?: 'auto' | 'portrait' | 'landscape';
  /** Column widths in points, by column key. The other columns share what is left in proportion to their `width`. */
  columnWidths?: Record<string, number>;
  /** Font size of the table in points. Default 9. */
  fontSize?: number;
  /**
   * Wrap long text onto more lines, in place of cutting it with an ellipsis. `true` wraps every column and `false`
   * none. Left out, a column wraps when its `wrapText` is true.
   */
  wrapText?: boolean;
  /** With wrapping: most lines in a cell. The last line ends in an ellipsis when there is more. Default 8. */
  maxLines?: number;
  /** Text under the title on the first page. */
  subtitle?: string;
  /** A line at the top of every page. */
  header?: string | PdfBand;
  /** A line at the foot of every page. Default is the page label in the centre. */
  footer?: string | PdfBand;
  /** The date for `{date}`. Default is today. */
  date?: Date;
  /** A page before the table. It is not counted in the page numbers. */
  coverPage?: boolean | PdfCoverPage;
  /** Fill of the header row. */
  headerBackground?: string;
  /** Text colour of the header row. */
  headerColor?: string;
  /** Fill of every second data row. */
  stripeColor?: string;
  /** Colour of a thin line under each row. */
  gridLineColor?: string;
  /** Colour, fill and bold of a cell. */
  cellStyle?: (params: PdfCellStyleParams<T>) => PdfCellStyle | null | undefined;
  /** Read each column's own `cellStyle` for `color`, `backgroundColor` and `fontWeight`. Default false. */
  styles?: boolean;
  /** Make links of text that starts with `http://`, `https://` or `mailto:`, or of what the function returns. Default false. */
  hyperlinks?: boolean | ((params: PdfCellStyleParams<T>) => string | null | undefined);
  /** Draw a picture in cells that hold a `data:image` PNG or JPEG URL, or what the function returns. Default false. */
  images?: boolean | ((params: PdfCellStyleParams<T>) => string | null | undefined);
  /** Height of a picture in points. Default 28. */
  imageHeight?: number;
  /** Text across every page. */
  watermark?: string | PdfWatermark;
  /** Called after each page of the table with the rows laid out and the total. */
  onProgress?: (done: number, total: number) => void;
  /** Lay the table out right to left: the first column on the right, and text aligned to the right unless the column says otherwise. Default false. */
  rtl?: boolean;
}

/** `a4` for a locale whose region is not the US or Canada, and `letter` for those or when there is no locale. */
export function pdfPageSizeForLocale(locale: string | undefined): 'a4' | 'letter' {
  if (!locale) return 'letter';
  try {
    const region = new Intl.Locale(locale).maximize().region;
    return region && region !== 'US' && region !== 'CA' ? 'a4' : 'letter';
  } catch {
    return 'letter';
  }
}


function isBlankCodePoint(cp: number): boolean {
  return cp < 0x20 || (cp >= 0x7f && cp <= 0xa0) || (cp >= 0x2000 && cp <= 0x200f) || cp === 0x202f || cp === 0x2028 || cp === 0x2029;
}

/** Codec for an embedded font: codes are glyph indexes, written as 2-byte hex strings. */
function createFontCodec(font: ParsedTrueType) {
  const used = new Map<number, number | string>();
  const scale = 1000 / font.unitsPerEm;
  const glyphOrZero = (cp: number) => font.glyphFor(cp);
  const replacement = glyphOrZero(0x3f);
  const dot = glyphOrZero(0x2e) || replacement;
  const codec: PdfTextCodec = {
    encode(text, rtl) {
      let cps = [...text].map((ch) => ch.codePointAt(0)!);
      // Right-to-left scripts: join Arabic letters, then put the line in drawing order
      if (hasRtl(text)) cps = bidiVisual(shapeArabic(cps), rtl);
      const out: number[] = [];
      const add = (gid: number, cp: number | string) => {
        out.push(gid);
        if (gid && !used.has(gid)) used.set(gid, cp);
      };
      for (let cp of cps) {
        if (isBlankCodePoint(cp)) cp = 0x20;
        let gid = glyphOrZero(cp);
        if (!gid) {
          // A font without the joining forms shows the letters themselves. A ligature is two letters, drawn right to left.
          const base = presentationBase(cp);
          const glyphs = base ? base.map(glyphOrZero) : [];
          if (base && glyphs.every((g) => g)) {
            const text2 = String.fromCodePoint(...base);
            [...glyphs].reverse().forEach((g, k) => add(g, k === 0 ? text2 : 0x20));
            continue;
          }
          gid = replacement;
          cp = 0x3f;
        }
        add(gid, presentationBase(cp) ? String.fromCodePoint(...presentationBase(cp)!) : cp);
      }
      return out;
    },
    width: (gid) => font.advance(gid) * scale,
    dots: [dot, dot, dot],
    show: (codes) => `<${codes.map((g) => g.toString(16).padStart(4, '0')).join('')}>`,
  };
  if (dot) used.set(dot, dot === replacement ? 0x3f : 0x2e);
  return { codec, used };
}

const PDF_FONT_NAME = 'CGSUBS+EmbeddedFont';

// Synthetic bold for an embedded font: fill and stroke.
const BOLD_ON = '2 Tr 0.3 w';
const BOLD_OFF = '0 Tr';

const RIGHT_ALIGNED_TYPES = new Set(['number', 'currency', 'percent', 'progress', 'rating', 'bigint']);

type Rgb = [number, number, number];

const NAMED: Record<string, Rgb> = {
  black: [0, 0, 0], white: [255, 255, 255], red: [255, 0, 0], green: [0, 128, 0], blue: [0, 0, 255], yellow: [255, 255, 0],
  gray: [128, 128, 128], grey: [128, 128, 128], silver: [192, 192, 192], orange: [255, 165, 0], purple: [128, 0, 128],
  navy: [0, 0, 128], teal: [0, 128, 128], maroon: [128, 0, 0], lime: [0, 255, 0], aqua: [0, 255, 255], fuchsia: [255, 0, 255],
};

/** Reads `#rgb`, `#rrggbb`, `rgb(r, g, b)` or a basic colour name. Anything else gives `null`. */
function parseColour(value: unknown): Rgb | null {
  if (typeof value !== 'string') return null;
  const c = value.trim().toLowerCase();
  const named = NAMED[c];
  if (named) return named;
  let m = /^#([0-9a-f]{3})$/.exec(c);
  if (m) return [...m[1]].map((h) => parseInt(h + h, 16)) as Rgb;
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m![1].slice(i, i + 2), 16)) as Rgb;
  m = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/.exec(c);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])].map((n) => Math.min(255, n)) as Rgb;
  return null;
}

const num3 = (n: number) => String(Math.round(n * 1000) / 1000);
const rgbOps = (c: Rgb, op: 'rg' | 'RG') => `${c.map((n) => num3(n / 255)).join(' ')} ${op}`;
const LINK_BLUE: Rgb = [13, 71, 199];
const LINK_RE = /^(?:https?:\/\/|mailto:)[^\u0000-\u001f\u007f\s]*$/i;

/** The page margins in points, from the option. */
function resolveMargins(m: PdfExportOptions['margins']): { top: number; right: number; bottom: number; left: number } {
  const ok = (n: unknown, d: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, n) : d);
  if (typeof m === 'number') return { top: ok(m, 36), right: ok(m, 36), bottom: ok(m, 36), left: ok(m, 36) };
  return { top: ok(m?.top, 36), right: ok(m?.right, 36), bottom: ok(m?.bottom, 36), left: ok(m?.left, 36) };
}

/** The styles a column's own `cellStyle` gives for the options of a PDF cell. */
function recordStyle(rec: Record<string, string | number> | undefined): PdfCellStyle | undefined {
  if (!rec) return undefined;
  const bold = rec.fontWeight === 'bold' || (typeof rec.fontWeight === 'number' ? rec.fontWeight >= 600 : Number(rec.fontWeight) >= 600);
  const bg = rec.backgroundColor ?? rec['background-color'] ?? rec.background;
  return { color: typeof rec.color === 'string' ? rec.color : undefined, background: typeof bg === 'string' ? bg : undefined, bold: bold || undefined };
}

interface PageDraw {
  /** Fills and lines, drawn before the text */
  under: string[];
  text: string[];
  /** Lines drawn after the text, such as link underlines */
  over: string[];
  links: Array<{ rect: [number, number, number, number]; url: string }>;
  /** Pictures on the page, by position in the image list */
  pictures: Set<number>;
}

/**
 * Generates a valid, zero-dependency PDF 1.4 binary document (`Uint8Array`)
 * from Cobalt Grid rows & columns. Rows paginate across pages with a repeated
 * header, columns share the page width in proportion to their width, wide tables
 * switch to landscape, and text is encoded as WinAnsi (Latin-1 plus common
 * typographic characters; anything else prints as "?").
 */
export function exportToPdfBytes<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  options: PdfExportOptions<T> = {}
): Uint8Array {
  assertOptionsObject(options, 'exportToPdfBytes(rows, columns, { title, pageSize, ... })');
  const title = options.title ?? 'Cobalt Grid Export';
  columns = dataColumns(columns);
  const maxRows = Math.max(0, options.maxRows ?? 10000);
  const allRows = rows.filter((r) => r.kind !== 'detail');
  const dataRows = allRows.length > maxRows ? allRows.slice(0, maxRows) : allRows;
  const truncated = allRows.length - dataRows.length;

  const landscape = options.orientation === 'landscape' || (options.orientation !== 'portrait' && columns.length > 6);
  const a4 = options.pageSize === 'a4';
  const longSide = a4 ? 842 : 792;
  const shortSide = a4 ? 595 : 612;
  const pageW = landscape ? longSide : shortSide;
  const pageH = landscape ? shortSide : longSide;
  const { top: mTop, right: mRight, bottom: mBottom, left: mLeft } = resolveMargins(options.margins);
  const contentW = Math.max(40, pageW - mLeft - mRight);
  const rtlGrid = options.rtl === true;
  const fontSize = typeof options.fontSize === 'number' && options.fontSize >= 4 ? Math.min(options.fontSize, 48) : 9;
  const lineH = fontSize * 1.25;
  // A row is 14 points high at the default size. It grows by a line for each wrapped line.
  const rowBase = (fontSize * 14) / 9;
  const headerH = (fontSize * 18) / 9;
  const cellPad = 3;
  const maxLines = Math.max(1, Math.floor(options.maxLines ?? 8));
  const imageH = Math.max(4, options.imageHeight ?? 28);

  // Column layout: fixed widths where given, the rest in proportion to declared width.
  const fixed = columns.map((c) => {
    const w = options.columnWidths?.[c.key];
    return typeof w === 'number' && Number.isFinite(w) && w > 0 ? Math.max(8, w) : null;
  });
  const fixedTotal = fixed.reduce<number>((a, w) => a + (w ?? 0), 0);
  const weights = columns.map((c, i) => (fixed[i] === null ? Math.min(400, Math.max(40, c.width ?? 120)) : 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const flexCount = weights.filter((w) => w > 0).length;
  let colW: number[];
  if (flexCount > 0 && contentW - fixedTotal >= flexCount * 20) {
    colW = columns.map((_, i) => fixed[i] ?? (weights[i] / totalWeight) * (contentW - fixedTotal));
  } else {
    // The fixed widths use the page, or are all there is: keep them, shrunk to fit the page when they are too wide
    const raw = columns.map((_, i) => fixed[i] ?? 20);
    const sum = raw.reduce((x, y) => x + y, 0);
    colW = sum > contentW ? raw.map((w) => (w * contentW) / sum) : raw;
  }
  const colX: number[] = [];
  let acc = 0;
  for (const w of colW) {
    colX.push(rtlGrid ? pageW - mRight - acc - w : mLeft + acc);
    acc += w;
  }

  const parsedFont = options.font ? parseTrueType(options.font) : null;
  const fontState = parsedFont ? createFontCodec(parsedFont) : null;
  const codec = fontState ? fontState.codec : HELVETICA_CODEC;
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
  const date = options.date ?? new Date();
  const dateText = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

  const images: PdfImage[] = [];
  const imageIndex = new Map<string, number>();
  const pictureFor = (url: string): number => {
    let at = imageIndex.get(url);
    if (at === undefined) {
      const img = images.length < 500 ? readPdfImage(url) : null;
      if (img) images.push(img);
      at = img ? images.length - 1 : -1;
      imageIndex.set(url, at);
    }
    return at;
  };

  /** The text of `text` that fits `avail`, cut with an ellipsis. Works on the logical text so a right-to-left cell loses its end. */
  const cutText = (text: string, avail: number, bold: boolean): string => {
    const dotsW = textWidth(codec.dots, fontSize, bold, codec);
    const budget = avail - dotsW;
    let w = 0;
    let out = '';
    for (const ch of text) {
      const cw = (codec.width(codec.encode(ch)[0] ?? 0, bold) * fontSize) / 1000;
      if (w + cw > budget) break;
      out += ch;
      w += cw;
    }
    return budget <= 0 ? '' : `${out}...`;
  };

  /** Codes for one line that is no wider than `avail`. */
  const fitLine = (text: string, avail: number, bold: boolean, rtl: boolean): number[] => {
    const codes = codec.encode(text, rtl);
    if (textWidth(codes, fontSize, bold, codec) <= avail) return codes;
    if (!fontState || !hasRtl(text)) return fitBytes(codes, avail, fontSize, bold, codec);
    return codec.encode(cutText(text, avail, bold), rtl);
  };

  const widthOf = (text: string, bold: boolean, rtl: boolean) => textWidth(codec.encode(text, rtl), fontSize, bold, codec);

  /** Breaks text at spaces, and inside a word that is wider than the cell. The last line takes an ellipsis when lines run out. */
  const wrap = (text: string, avail: number, bold: boolean, rtl: boolean): string[] => {
    const lines: string[] = [];
    for (const para of text.slice(0, 4000).split(/\r\n|\r|\n/)) {
      let line = '';
      const push = (s: string) => lines.push(s);
      for (const word of para.split(' ')) {
        const tryLine = line === '' ? word : `${line} ${word}`;
        if (widthOf(tryLine, bold, rtl) <= avail) {
          line = tryLine;
          continue;
        }
        if (line !== '') push(line);
        // A word wider than the cell is broken by character
        let piece = '';
        for (const ch of word) {
          if (piece !== '' && widthOf(piece + ch, bold, rtl) > avail) {
            push(piece);
            piece = '';
          }
          piece += ch;
        }
        line = piece;
      }
      push(line);
    }
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      kept[maxLines - 1] = cutText(lines.slice(maxLines - 1).join(' '), avail, bold);
      return kept;
    }
    return lines;
  };

  const alignOf = (col: ColumnDef<T>): 'left' | 'right' | 'center' =>
    col.align ?? (rtlGrid || RIGHT_ALIGNED_TYPES.has(col.dataType ?? '') ? 'right' : 'left');

  /** The operator that shows `codes` with its left edge placed by the column's alignment. */
  const place = (
    codes: number[],
    i: number,
    y: number,
    bold: boolean,
    align: 'left' | 'right' | 'center',
    indent: number,
    colour: Rgb | null,
    size = fontSize
  ): { op: string; x: number; w: number } => {
    const w = textWidth(codes, size, bold, codec);
    const startSide = rtlGrid ? 'right' : 'left';
    const inStart = align === startSide ? indent : 0;
    let x: number;
    if (align === 'right') x = colX[i] + colW[i] - cellPad - inStart - w;
    else if (align === 'center') x = colX[i] + (colW[i] - w) / 2;
    else x = colX[i] + cellPad + inStart;
    const font = `/${bold ? 'F2' : 'F1'} ${fmt(size)} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm ${codec.show(codes)} Tj`;
    let op = font;
    if (fontState && bold) op = `${BOLD_ON} ${op} ${BOLD_OFF}`;
    return { op, x, w };
  };

  // ---- Page furniture ----

  const bandOf = (b: string | PdfBand | undefined): PdfBand | null => (b === undefined ? null : typeof b === 'string' ? { centre: b } : b);
  const header = bandOf(options.header);
  const footerBand = bandOf(options.footer);
  const cover = options.coverPage ? (options.coverPage === true ? {} : options.coverPage) : null;
  const subtitle = options.subtitle;
  const fillTokens = (s: string, page: number, pages: number) =>
    s.replace(/\{page\}/g, String(page)).replace(/\{pages\}/g, String(pages)).replace(/\{title\}/g, title).replace(/\{date\}/g, dateText);
  const bandOps = (b: PdfBand, y: number, size: number, page: number, pages: number): string => {
    const parts: string[] = [];
    const left = mLeft;
    const right = pageW - mRight;
    const show = (s: string | undefined, where: 'l' | 'c' | 'r') => {
      if (!s) return;
      const text = fillTokens(s, page, pages);
      const codes = codec.encode(text, rtlGrid || undefined);
      const w = textWidth(codes, size, false, codec);
      const x = where === 'l' ? left : where === 'r' ? right - w : (left + right) / 2 - w / 2;
      parts.push(`BT /F1 ${fmt(size)} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm ${codec.show(codes)} Tj ET`);
    };
    show(b.left, 'l');
    show(b.centre, 'c');
    show(b.right, 'r');
    return parts.join('\n');
  };

  const headerSpace = header ? 16 : 0;
  const titleH = 28 + (subtitle ? 12 : 0);
  const firstTop = pageH - mTop - (cover ? 0 : titleH) - headerSpace;
  const otherTop = pageH - mTop - headerSpace;
  const bottom = mBottom + 18;
  const footerY = Math.max(mBottom - 12, 6);

  // ---- Layout ----

  const newPage = (): PageDraw => ({ under: [], text: [], over: [], links: [], pictures: new Set() });
  const pages: PageDraw[] = [];
  const headerFill = parseColour(options.headerBackground);
  const headerInk = parseColour(options.headerColor);
  const stripe = parseColour(options.stripeColor);
  const gridLine = parseColour(options.gridLineColor);
  const wantLinks = !!options.hyperlinks;
  const wantImages = !!options.images;

  interface Laid {
    lines: number[][];
    align: 'left' | 'right' | 'center';
    bold: boolean;
    colour: Rgb | null;
    fill: Rgb | null;
    indent: number;
    url?: string;
    picture?: number;
  }

  const layoutRow = (row: GridRow<T>, rowIndex: number): { cells: Laid[]; h: number } => {
    const isGroup = row.kind === 'group';
    let maxLinesHere = 1;
    let hasPicture = false;
    const cells = columns.map((col, i): Laid => {
      const value = getCellValue(row, col);
      const text = formatCellValue(value, row, col);
      const params = { value, row, column: col, rowIndex } as PdfCellStyleParams<T>;
      let st: PdfCellStyle | undefined;
      try {
        st = options.cellStyle?.(params) ?? undefined;
        if (!st && options.styles && col.cellStyle) st = recordStyle(col.cellStyle(value, row));
      } catch {
        st = undefined;
      }
      const bold = isGroup || st?.bold === true;
      const indent = i === 0 ? Math.min(row.depth ?? 0, 6) * 8 : 0;
      const avail = colW[i] - cellPad * 2 - indent;
      const rtl = rtlGrid ? true : paragraphIsRtl(text);
      let url: string | undefined;
      let picture: number | undefined;
      if (wantImages || wantLinks) {
        try {
          if (wantImages) {
            const u = typeof options.images === 'function' ? options.images(params) : value;
            if (typeof u === 'string' && u.startsWith('data:image/')) {
              const at = pictureFor(u);
              if (at >= 0) picture = at;
            }
          }
          if (picture === undefined && wantLinks) {
            const u = typeof options.hyperlinks === 'function' ? options.hyperlinks(params) : typeof value === 'string' ? value.trim() : null;
            if (typeof u === 'string' && u.length <= 2083 && LINK_RE.test(u)) url = u;
          }
        } catch {
          // A callback that fails leaves the cell as plain text
        }
      }
      let lines: number[][];
      if (picture !== undefined) {
        hasPicture = true;
        lines = [];
      } else if (options.wrapText ?? col.wrapText === true) {
        const parts = wrap(text, avail, bold, rtl);
        lines = parts.map((p) => codec.encode(p, rtl));
        maxLinesHere = Math.max(maxLinesHere, lines.length);
      } else {
        lines = [fitLine(text, avail, bold, rtl)];
      }
      return {
        lines,
        align: alignOf(col),
        bold,
        colour: parseColour(st?.color) ?? (url ? LINK_BLUE : null),
        fill: parseColour(st?.background),
        indent,
        url,
        picture,
      };
    });
    const textH = rowBase + (maxLinesHere - 1) * lineH;
    return { cells, h: hasPicture ? Math.max(textH, imageH + 4) : textH };
  };

  const headerCells = columns.map((col, i) => {
    const avail = colW[i] - cellPad * 2;
    const rtl = rtlGrid ? true : paragraphIsRtl(col.title);
    return { codes: fitLine(col.title, avail, true, rtl), align: alignOf(col) };
  });

  let idx = 0;
  do {
    const draw = newPage();
    const first = pages.length === (cover ? 1 : 0);
    const top = first ? firstTop : otherTop;
    const bandTop = pageH - mTop - 8;
    if (first && !cover) {
      const tcodes = codec.encode(title, rtlGrid || undefined);
      const tw = textWidth(tcodes, 14, true, codec);
      const tx = rtlGrid ? pageW - mRight - tw : mLeft;
      const op = `/F2 14 Tf 1 0 0 1 ${fmt(tx)} ${fmt(bandTop - headerSpace)} Tm ${codec.show(tcodes)} Tj`;
      draw.text.push(`BT ${fontState ? `${BOLD_ON} ${op} ${BOLD_OFF}` : op} ET`);
      if (subtitle) {
        const sc = codec.encode(subtitle, rtlGrid || undefined);
        const sx = rtlGrid ? pageW - mRight - textWidth(sc, fontSize, false, codec) : mLeft;
        draw.text.push(`BT /F1 ${fmt(fontSize)} Tf 1 0 0 1 ${fmt(sx)} ${fmt(bandTop - headerSpace - 14)} Tm ${codec.show(sc)} Tj ET`);
      }
    }
    // Header row
    let y = top - 12;
    const hy = y;
    if (headerFill) draw.under.push(`${rgbOps(headerFill, 'rg')} ${fmt(mLeft)} ${fmt(hy - 5)} ${fmt(contentW)} ${fmt(headerH)} re f`);
    const cmds: string[] = ['BT'];
    let ink: Rgb | null = null;
    const setInk = (c: Rgb | null) => {
      if ((c === null) === (ink === null) && (c === null || ink === null || c.every((v, k) => v === ink![k]))) return;
      cmds.push(c ? `${rgbOps(c, 'rg')} ${rgbOps(c, 'RG')}` : '0 g 0 G');
      ink = c;
    };
    headerCells.forEach((hc, i) => {
      setInk(headerInk);
      cmds.push(place(hc.codes, i, y, true, hc.align, 0, null).op);
    });
    setInk(null);
    cmds.push('ET');
    draw.text.push(cmds.join('\n'));
    draw.over.push(`0.5 w ${fmt(mLeft)} ${fmt(y - 5)} m ${fmt(pageW - mRight)} ${fmt(y - 5)} l S`);
    y -= headerH;

    const body: string[] = ['BT'];
    ink = null;
    const setBodyInk = (c: Rgb | null) => {
      if ((c === null) === (ink === null) && (c === null || ink === null || c.every((v, k) => v === ink![k]))) return;
      body.push(c ? `${rgbOps(c, 'rg')} ${rgbOps(c, 'RG')}` : '0 g 0 G');
      ink = c;
    };
    let placed = 0;
    while (idx < dataRows.length) {
      const laid = layoutRow(dataRows[idx], idx);
      // The row must fit, though the first row of a page is always written so a tall row cannot stall the table
      if (placed > 0 && y - (laid.h - rowBase) < bottom) break;
      const rowTop = y + 10;
      const rowBottom = rowTop - laid.h;
      if (stripe && idx % 2 === 1) draw.under.push(`${rgbOps(stripe, 'rg')} ${fmt(mLeft)} ${fmt(rowBottom)} ${fmt(contentW)} ${fmt(laid.h)} re f`);
      laid.cells.forEach((c, i) => {
        if (c.fill) draw.under.push(`${rgbOps(c.fill, 'rg')} ${fmt(colX[i])} ${fmt(rowBottom)} ${fmt(colW[i])} ${fmt(laid.h)} re f`);
        if (c.picture !== undefined) {
          const img = images[c.picture];
          const boxW = colW[i] - cellPad * 2;
          const boxH = Math.min(laid.h - 4, imageH);
          const s = Math.min(boxW / img.width, boxH / img.height);
          const w = img.width * s;
          const h = img.height * s;
          const x = c.align === 'right' ? colX[i] + colW[i] - cellPad - w : c.align === 'center' ? colX[i] + (colW[i] - w) / 2 : colX[i] + cellPad;
          draw.over.push(`q ${fmt(w)} 0 0 ${fmt(h)} ${fmt(x)} ${fmt(rowBottom + 2)} cm /Im${c.picture + 1} Do Q`);
          draw.pictures.add(c.picture);
          return;
        }
        setBodyInk(c.colour);
        c.lines.forEach((codes, k) => {
          const p = place(codes, i, y - k * lineH, c.bold, c.align, c.indent, c.colour);
          body.push(p.op);
          if (c.url && k === 0) {
            draw.links.push({ rect: [p.x, rowBottom, p.x + p.w, rowTop], url: c.url });
            draw.over.push(`${rgbOps(c.colour ?? LINK_BLUE, 'RG')} 0.5 w ${fmt(p.x)} ${fmt(y - 2)} m ${fmt(p.x + p.w)} ${fmt(y - 2)} l S`);
          }
        });
      });
      if (gridLine) draw.over.push(`${rgbOps(gridLine, 'RG')} 0.25 w ${fmt(mLeft)} ${fmt(rowBottom)} m ${fmt(pageW - mRight)} ${fmt(rowBottom)} l S`);
      y -= laid.h;
      placed++;
      idx++;
    }
    setBodyInk(null);
    body.push('ET');
    draw.text.push(body.join('\n'));
    if (idx >= dataRows.length && truncated > 0) {
      const note = codec.encode(options.truncatedLabel ? options.truncatedLabel(dataRows.length, allRows.length) : `Showing first ${dataRows.length} of ${allRows.length} rows`);
      draw.text.push(`BT /F1 8 Tf 1 0 0 1 ${fmt(mLeft)} ${fmt(bottom - 4)} Tm ${codec.show(note)} Tj ET`);
    }
    pages.push(draw);
    options.onProgress?.(idx, dataRows.length);
  } while (idx < dataRows.length);

  if (cover) {
    const draw = newPage();
    const mid = (s: string, size: number, y: number, bold: boolean) => {
      const codes = codec.encode(s, rtlGrid || undefined);
      const w = textWidth(codes, size, bold, codec);
      const op = `/${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${fmt(Math.max(mLeft, pageW / 2 - w / 2))} ${fmt(y)} Tm ${codec.show(fitBytes(codes, contentW, size, bold, codec))} Tj`;
      draw.text.push(`BT ${fontState && bold ? `${BOLD_ON} ${op} ${BOLD_OFF}` : op} ET`);
    };
    let cy = pageH * 0.6;
    mid(cover.title ?? title, 28, cy, true);
    if (cover.subtitle) {
      cy -= 30;
      mid(cover.subtitle, 14, cy, false);
    }
    for (const line of cover.lines ?? []) {
      cy -= 18;
      mid(line, 11, cy, false);
    }
    pages.unshift(draw);
  }

  // Footers and the watermark need the final page count.
  const dataPages = pages.length - (cover ? 1 : 0);
  const mark: PdfWatermark | null = options.watermark
    ? typeof options.watermark === 'string'
      ? { text: options.watermark }
      : options.watermark
    : null;
  const markFill = mark ? (parseColour(mark.color) ?? [128, 128, 128]) : null;
  const markAlpha = mark ? Math.min(1, Math.max(0, mark.opacity ?? 0.18)) : 0;
  const streams = pages.map((draw, p) => {
    const isCover = !!cover && p === 0;
    const n = p + 1 - (cover ? 1 : 0);
    const parts: string[] = [...draw.under, ...draw.text, ...draw.over];
    if (header && !isCover) parts.push(bandOps(header, pageH - mTop - 8, 8, n, dataPages));
    if (!isCover) {
      if (footerBand) parts.push(bandOps(footerBand, footerY, 8, n, dataPages));
      else {
        const label = codec.encode(options.pageLabel ? options.pageLabel(n, dataPages) : `Page ${n} of ${dataPages}`, rtlGrid || undefined);
        const w = textWidth(label, 8, false, codec);
        parts.push(`BT /F1 8 Tf 1 0 0 1 ${fmt(pageW / 2 - w / 2)} ${fmt(footerY)} Tm ${codec.show(label)} Tj ET`);
      }
    }
    if (mark && markFill) {
      const size = Math.max(6, mark.size ?? 64);
      const codes = codec.encode(mark.text, rtlGrid || undefined);
      const w = textWidth(codes, size, false, codec);
      const a = ((mark.angle ?? 45) * Math.PI) / 180;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const x = pageW / 2 - (w / 2) * cos + size * 0.3 * sin;
      const y = pageH / 2 - (w / 2) * sin - size * 0.3 * cos;
      parts.push(
        `q /GS1 gs ${rgbOps(markFill, 'rg')} BT /F1 ${fmt(size)} Tf ${num3(cos)} ${num3(sin)} ${num3(-sin)} ${num3(cos)} ${fmt(x)} ${fmt(y)} Tm ${codec.show(codes)} Tj ET Q`
      );
    }
    return parts.filter((s) => s !== '').join('\n');
  });

  // ---- Objects ----

  const objects: string[] = [];
  const pageObjNum = (p: number) => 6 + p * 2;
  let next = 6 + pages.length * 2;
  const fontExtra = next;
  if (fontState) next += 3;
  const gsObj = mark ? next++ : 0;
  const imageObj = images.map(() => next++);
  const annotObjs = pages.map((d) => d.links.map(() => next++));
  const put = (n: number, body: string) => {
    objects[n - 1] = body;
  };
  put(1, '<< /Type /Catalog /Pages 2 0 R >>');
  put(2, `<< /Type /Pages /Kids [${pages.map((_, p) => `${pageObjNum(p)} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  if (fontState && parsedFont) {
    // Objects 3 and 4 are the Type0 font and its descendant. The descriptor, font file and
    // ToUnicode map follow the pages, so page object numbers stay the same.
    put(3, `<< /Type /Font /Subtype /Type0 /BaseFont /${PDF_FONT_NAME} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode ${fontExtra + 2} 0 R >>`);
    const widths = [...fontState.used.keys()]
      .sort((a, b) => a - b)
      .map((g) => `${g} [${Math.round((parsedFont.advance(g) * 1000) / parsedFont.unitsPerEm)}]`)
      .join(' ');
    put(
      4,
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${PDF_FONT_NAME} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fontExtra} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${widths}] >>`
    );
  } else {
    put(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    put(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  }
  put(5, `<< /Title ${pdfString(encodeWinAnsi(title))} /Producer (Cobalt Grid) >>`);
  streams.forEach((stream, p) => {
    const xobjects = images.length > 0 ? ` /XObject << ${[...pages[p].pictures].map((k) => `/Im${k + 1} ${imageObj[k]} 0 R`).join(' ')} >>` : '';
    const gs = mark ? ` /ExtGState << /GS1 ${gsObj} 0 R >>` : '';
    const annots = annotObjs[p].length > 0 ? ` /Annots [${annotObjs[p].map((n) => `${n} 0 R`).join(' ')}]` : '';
    put(
      pageObjNum(p),
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 3 0 R /F2 ${fontState ? 3 : 4} 0 R >>${xobjects}${gs} >> /Contents ${pageObjNum(p) + 1} 0 R${annots} >>`
    );
    // Stream content is pure ASCII, so character count equals byte count.
    put(pageObjNum(p) + 1, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  if (fontState && parsedFont) {
    const k = 1000 / parsedFont.unitsPerEm;
    const [x0, y0, x1, y1] = parsedFont.bbox.map((n) => Math.round(n * k));
    put(
      fontExtra,
      `<< /Type /FontDescriptor /FontName /${PDF_FONT_NAME} /Flags 4 /FontBBox [${x0} ${y0} ${x1} ${y1}] /ItalicAngle ${parsedFont.italicAngle} /Ascent ${Math.round(parsedFont.ascent * k)} /Descent ${Math.round(parsedFont.descent * k)} /CapHeight ${Math.round(parsedFont.capHeight * k)} /StemV 80 /FontFile2 ${fontExtra + 1} 0 R >>`
    );
    // Not compressed: CompressionStream is asynchronous and this function is synchronous.
    const fontFile = bytesToBinaryString(parsedFont.subset(fontState.used.keys()));
    put(fontExtra + 1, `<< /Length ${fontFile.length} /Length1 ${fontFile.length} >>\nstream\n${fontFile}\nendstream`);
    const cmap = buildToUnicode(fontState.used);
    put(fontExtra + 2, `<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
  }
  if (mark) put(gsObj, `<< /Type /ExtGState /ca ${num3(markAlpha)} /CA ${num3(markAlpha)} >>`);
  images.forEach((img, k) => {
    const data = bytesToBinaryString(img.data);
    put(imageObj[k], `<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ${img.entries} /Length ${data.length} >>\nstream\n${data}\nendstream`);
  });
  pages.forEach((d, p) =>
    d.links.forEach((l, k) => {
      const [a, b, c, e] = l.rect;
      put(
        annotObjs[p][k],
        `<< /Type /Annot /Subtype /Link /Rect [${fmt(a)} ${fmt(b)} ${fmt(c)} ${fmt(e)}] /Border [0 0 0] /A << /S /URI /URI ${pdfString([...encodeURI(l.url)].map((ch) => ch.charCodeAt(0) & 0x7f))} >> >>`
      );
    })
  );

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  if (fontState || images.length > 0) {
    // The string holds one char per byte (the font file and pictures are binary).
    const out = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i) & 0xff;
    return out;
  }
  return new TextEncoder().encode(pdf);
}
