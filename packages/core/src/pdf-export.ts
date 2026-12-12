import { formatCellValue, getCellValue } from './data-pipeline.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { dataColumns } from './rich-types.js';
import { buildToUnicode, bytesToBinaryString, parseTrueType, type ParsedTrueType } from './pdf-font.js';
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
  encode(text: string): number[];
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

export interface PdfExportOptions {
  /** The heading of the first page and the document title. Default `Cobalt Grid Export`. */
  title?: string;
  /** Maximum number of data rows written (default 10000). A note is added to the last page when rows are cut. */
  maxRows?: number;
  /**
   * A TrueType (glyf) font as bytes. When given, all text is set in it as an embedded subset
   * Type0 font with a ToUnicode map, so Greek, Cyrillic, CJK and other characters print and
   * can be selected and searched. Characters the font lacks print as its "?" glyph, or its
   * missing-glyph box. Right-to-left shaping and complex scripts are not supported. Without
   * this option the output uses Helvetica and WinAnsi, as before.
   */
  font?: Uint8Array;
  /** Paper size. `letter` is 8.5 by 11 inches and is the default. `a4` is 210 by 297 mm. */
  pageSize?: 'a4' | 'letter';
  /** The footer text of a page. Default `Page 1 of 3`. */
  pageLabel?: (page: number, pages: number) => string;
  /** The note when rows were cut. Default `Showing first 10000 of 12000 rows`. */
  truncatedLabel?: (shown: number, total: number) => string;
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
  const used = new Map<number, number>();
  const scale = 1000 / font.unitsPerEm;
  const glyphOrZero = (cp: number) => font.glyphFor(cp);
  const replacement = glyphOrZero(0x3f);
  const dot = glyphOrZero(0x2e) || replacement;
  const codec: PdfTextCodec = {
    encode(text) {
      const out: number[] = [];
      for (const ch of text) {
        let cp = ch.codePointAt(0)!;
        if (isBlankCodePoint(cp)) cp = 0x20;
        let gid = glyphOrZero(cp);
        if (!gid) {
          gid = replacement;
          cp = 0x3f;
        }
        out.push(gid);
        if (gid && !used.has(gid)) used.set(gid, cp);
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
  options: PdfExportOptions = {}
): Uint8Array {
  assertOptionsObject(options, 'exportToPdfBytes(rows, columns, { title, pageSize, ... })');
  const title = options.title ?? 'Cobalt Grid Export';
  columns = dataColumns(columns);
  const maxRows = Math.max(0, options.maxRows ?? 10000);
  const allRows = rows.filter((r) => r.kind !== 'detail');
  const dataRows = allRows.length > maxRows ? allRows.slice(0, maxRows) : allRows;
  const truncated = allRows.length - dataRows.length;

  const landscape = columns.length > 6;
  const a4 = options.pageSize === 'a4';
  const longSide = a4 ? 842 : 792;
  const shortSide = a4 ? 595 : 612;
  const pageW = landscape ? longSide : shortSide;
  const pageH = landscape ? shortSide : longSide;
  const margin = 36;
  const contentW = pageW - margin * 2;
  const fontSize = 9;
  const rowH = 14;
  const headerH = 18;
  const cellPad = 3;

  // Column layout: proportional to declared width, with a floor so narrow columns stay readable.
  const weights = columns.map((c) => Math.min(400, Math.max(40, c.width ?? 120)));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const colW = weights.map((w) => (w / totalWeight) * contentW);
  const colX: number[] = [];
  let acc = margin;
  for (const w of colW) {
    colX.push(acc);
    acc += w;
  }

  const parsedFont = options.font ? parseTrueType(options.font) : null;
  const fontState = parsedFont ? createFontCodec(parsedFont) : null;
  const codec = fontState ? fontState.codec : HELVETICA_CODEC;
  const titleBytes = codec.encode(title);
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

  const place = (
    bytes: number[],
    i: number,
    y: number,
    bold: boolean,
    alignRight: boolean,
    indent: number
  ): string => {
    const avail = colW[i] - cellPad * 2 - indent;
    const fitted = fitBytes(bytes, avail, fontSize, bold, codec);
    const w = textWidth(fitted, fontSize, bold, codec);
    const x = alignRight ? colX[i] + colW[i] - cellPad - w : colX[i] + cellPad + indent;
    const op = `/${bold ? 'F2' : 'F1'} ${fontSize} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm ${codec.show(fitted)} Tj`;
    return fontState && bold ? `${BOLD_ON} ${op} ${BOLD_OFF}` : op;
  };

  // Paginate: first page loses room to the title block.
  const firstTop = pageH - margin - 28;
  const otherTop = pageH - margin;
  const bottom = margin + 18;
  const pages: string[][] = [];
  let idx = 0;
  do {
    const top = pages.length === 0 ? firstTop : otherTop;
    const cmds: string[] = [];
    if (pages.length === 0) {
      cmds.push(`BT /F2 14 Tf 1 0 0 1 ${margin} ${pageH - margin - 8} Tm ${codec.show(titleBytes)} Tj ET`);
    }
    // Header row
    let y = top - 12;
    cmds.push('BT');
    columns.forEach((col, i) => {
      const right = col.align === 'right' || (col.align === undefined && RIGHT_ALIGNED_TYPES.has(col.dataType ?? ''));
      cmds.push(place(codec.encode(col.title), i, y, true, right, 0));
    });
    cmds.push('ET');
    cmds.push(`0.5 w ${margin} ${fmt(y - 5)} m ${fmt(pageW - margin)} ${fmt(y - 5)} l S`);
    y -= headerH;

    cmds.push('BT');
    while (idx < dataRows.length && y >= bottom) {
      const row = dataRows[idx++];
      const isGroup = row.kind === 'group';
      columns.forEach((col, i) => {
        const text = formatCellValue(getCellValue(row, col), row, col);
        const right = col.align === 'right' || (col.align === undefined && RIGHT_ALIGNED_TYPES.has(col.dataType ?? ''));
        const indent = i === 0 ? Math.min(row.depth ?? 0, 6) * 8 : 0;
        cmds.push(place(codec.encode(text), i, y, isGroup, right, indent));
      });
      y -= rowH;
    }
    cmds.push('ET');
    if (idx >= dataRows.length && truncated > 0) {
      const note = codec.encode(options.truncatedLabel ? options.truncatedLabel(dataRows.length, allRows.length) : `Showing first ${dataRows.length} of ${allRows.length} rows`);
      cmds.push(`BT /F1 8 Tf 1 0 0 1 ${margin} ${bottom - 4} Tm ${codec.show(note)} Tj ET`);
    }
    pages.push(cmds);
  } while (idx < dataRows.length);

  // Footers need the final page count.
  const streams = pages.map((cmds, p) => {
    const label = codec.encode(options.pageLabel ? options.pageLabel(p + 1, pages.length) : `Page ${p + 1} of ${pages.length}`);
    const w = textWidth(label, 8, false, codec);
    const footer = `BT /F1 8 Tf 1 0 0 1 ${fmt(pageW / 2 - w / 2)} ${margin - 12} Tm ${codec.show(label)} Tj ET`;
    return [...cmds, footer].join('\n');
  });

  const objects: string[] = [];
  const pageObjNum = (p: number) => 6 + p * 2;
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(
    `<< /Type /Pages /Kids [${pages.map((_, p) => `${pageObjNum(p)} 0 R`).join(' ')}] /Count ${pages.length} >>`
  );
  if (fontState && parsedFont) {
    // Objects 3 and 4 are the Type0 font and its descendant. The descriptor, font file and
    // ToUnicode map follow the pages, so page object numbers stay the same.
    const extra = 6 + pages.length * 2;
    objects.push(`<< /Type /Font /Subtype /Type0 /BaseFont /${PDF_FONT_NAME} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode ${extra + 2} 0 R >>`);
    const widths = [...fontState.used.keys()]
      .sort((a, b) => a - b)
      .map((g) => `${g} [${Math.round((parsedFont.advance(g) * 1000) / parsedFont.unitsPerEm)}]`)
      .join(' ');
    objects.push(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${PDF_FONT_NAME} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${extra} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${widths}] >>`
    );
  } else {
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  }
  objects.push(`<< /Title ${pdfString(encodeWinAnsi(title))} /Producer (Cobalt Grid) >>`);
  streams.forEach((stream, p) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 3 0 R /F2 ${fontState ? 3 : 4} 0 R >> >> /Contents ${pageObjNum(p) + 1} 0 R >>`
    );
    // Stream content is pure ASCII, so character count equals byte count.
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  if (fontState && parsedFont) {
    const extra = 6 + pages.length * 2;
    const k = 1000 / parsedFont.unitsPerEm;
    const [x0, y0, x1, y1] = parsedFont.bbox.map((n) => Math.round(n * k));
    objects.push(
      `<< /Type /FontDescriptor /FontName /${PDF_FONT_NAME} /Flags 4 /FontBBox [${x0} ${y0} ${x1} ${y1}] /ItalicAngle ${parsedFont.italicAngle} /Ascent ${Math.round(parsedFont.ascent * k)} /Descent ${Math.round(parsedFont.descent * k)} /CapHeight ${Math.round(parsedFont.capHeight * k)} /StemV 80 /FontFile2 ${extra + 1} 0 R >>`
    );
    // Not compressed: CompressionStream is asynchronous and this function is synchronous.
    const fontFile = bytesToBinaryString(parsedFont.subset(fontState.used.keys()));
    objects.push(`<< /Length ${fontFile.length} /Length1 ${fontFile.length} >>\nstream\n${fontFile}\nendstream`);
    const cmap = buildToUnicode(fontState.used);
    objects.push(`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
  }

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

  if (fontState) {
    // The string holds one char per byte (the font file is binary).
    const out = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i) & 0xff;
    return out;
  }
  return new TextEncoder().encode(pdf);
}
