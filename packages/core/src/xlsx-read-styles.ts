// How an `.xlsx` file says its cells look: fonts, fills, borders, alignment and number formats, read into `CellFormat`s. Used by
// `io-engine.ts` only.
import type { CellBorder, CellFormat } from './cell-format.js';
import type { ColourScale } from './colour-scale.js';
import type { ConditionalFormatStyle } from './sheet-tools.js';
import type { FilterOperator } from './types.js';
import { decodeXmlText, parseAttrs } from './xlsx-read-kit.js';

/** Theme colours in the order a `theme` attribute counts them. Office's own, for a file with no theme part. */
const OFFICE_THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];

// The palette behind `indexed` colours: 0 to 7 repeat as 8 to 15
const BASIC = ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF'];
const INDEXED = [
  ...BASIC, ...BASIC,
  '800000', '008000', '000080', '808000', '800080', '008080', 'C0C0C0', '808080', '9999FF', '993366', 'FFFFCC', 'CCFFFF', '660066', 'FF8080', '0066CC', 'CCCCFF',
  '000080', 'FF00FF', 'FFFF00', '00FFFF', '800080', '800000', '008080', '0000FF', '00CCFF', 'CCFFFF', 'CCFFCC', 'FFFF99', '99CCFF', 'FF99CC', 'CC99FF', 'FFCC99',
  '3366FF', '33CCCC', '99CC00', 'FFCC00', 'FF9900', 'FF6600', '666699', '969696', '003366', '339966', '003300', '333300', '993300', '993366', '333399', '333333',
];

/** Number formats a file may use by id alone. 14 is the reader's own short date, which is left to the column. */
const BUILTIN: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00',
  15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'yyyy-mm-dd h:mm',
  37: '#,##0;(#,##0)', 38: '#,##0;(#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;(#,##0.00)', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0',
};

const LINES: Record<string, CellBorder['style']> = {
  thin: 'thin', hair: 'dotted', dotted: 'dotted', dashed: 'dashed', dashDot: 'dashed', dashDotDot: 'dashed', medium: 'medium', mediumDashed: 'dashed',
  mediumDashDot: 'dashed', mediumDashDotDot: 'dashed', slantDashDot: 'dashed', thick: 'thick', double: 'double',
};

/** The direct uses of one element inside `xml`, as attributes and body. Elements of the same name do not nest in a styles part. */
export function elements(xml: string, tag: string): Array<{ attrs: Record<string, string>; body: string }> {
  const out: Array<{ attrs: Record<string, string>; body: string }> = [];
  const re = new RegExp(`<${tag}(?=[\\s/>])([^>]*)>`, 'g');
  const text = xml.slice(0, xml.lastIndexOf('>') + 1);
  const close = `</${tag}>`;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1].endsWith('/')) {
      out.push({ attrs: parseAttrs(m[1]), body: '' });
      continue;
    }
    const end = xml.indexOf(close, re.lastIndex);
    if (end < 0) break;
    out.push({ attrs: parseAttrs(m[1]), body: xml.slice(re.lastIndex, end) });
    re.lastIndex = end + close.length;
  }
  return out;
}

const first = (xml: string, tag: string) => elements(xml, tag)[0] as { attrs: Record<string, string>; body: string } | undefined;

/** A colour lightened or darkened, as `tint` does it: on the lightness of the colour, from -1 to 1 */
export function tinted(hex: string, tint: number): string {
  if (!tint || !Number.isFinite(tint)) return hex;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  l = tint < 0 ? l * (1 + Math.max(-1, tint)) : l * (1 - Math.min(1, tint)) + Math.min(1, tint);
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const [r1, g1, b1] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return [r1, g1, b1].map((v) => Math.round((v + l - c / 2) * 255).toString(16).toUpperCase().padStart(2, '0')).join('');
}

/** The theme's colours. The file lists dark before light, and `theme` counts light first. */
export function readTheme(xml: string | null): string[] {
  const scheme = xml ? first(xml, 'a:clrScheme')?.body : undefined;
  if (!scheme) return OFFICE_THEME;
  const get = (name: string, fallback: string): string => {
    const body = first(scheme, `a:${name}`)?.body ?? '';
    const hex = first(body, 'a:srgbClr')?.attrs.val ?? first(body, 'a:sysClr')?.attrs.lastClr;
    return hex && /^[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : fallback;
  };
  return ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'].map((n, i) => get(n, OFFICE_THEME[i]));
}

export interface XlsxFormats {
  /** By the index a cell's `s` attribute holds. Undefined for a cell with no look of its own. */
  xfs: Array<CellFormat | undefined>;
  /** By the index a conditional format's `dxfId` holds */
  dxfs: Array<CellFormat | undefined>;
  theme: string[];
  /** A colour element's attributes as `#RRGGBB` */
  colour: (attrs: Record<string, string> | undefined) => string | undefined;
}

/** Reads the styles part. Settings that are the workbook's default are left out, so a plain cell keeps the grid's own look. */
export function readFormats(xml: string, themeXml: string | null): XlsxFormats {
  const theme = readTheme(themeXml);
  const custom = new Map(elements(xml, 'numFmt').map((e) => [Number(e.attrs.numFmtId), e.attrs.formatCode ?? '']));
  const palette = elements(first(xml, 'indexedColors')?.body ?? '', 'rgbColor').map((e) => (e.attrs.rgb ?? '').slice(-6));
  const colour = (a: Record<string, string> | undefined): string | undefined => {
    if (!a) return undefined;
    let hex: string | undefined;
    if (a.rgb !== undefined) hex = a.rgb.slice(-6);
    else if (a.theme !== undefined) hex = theme[Number(a.theme)];
    // 64 and 65 are the system's own text and background
    else if (a.indexed !== undefined) hex = palette[Number(a.indexed)] ?? INDEXED[Number(a.indexed)];
    return hex && /^[0-9a-f]{6}$/i.test(hex) ? `#${tinted(hex.toUpperCase(), Number(a.tint ?? 0))}` : undefined;
  };
  const on = (body: string, tag: string): boolean => {
    const e = first(body, tag);
    return e !== undefined && !/^(?:0|false|none)$/i.test(e.attrs.val ?? '1');
  };

  const font = (body: string, base?: CellFormat): CellFormat => {
    const f: CellFormat = {};
    if (on(body, 'b')) f.bold = true;
    if (on(body, 'i')) f.italic = true;
    if (on(body, 'u')) f.underline = true;
    if (on(body, 'strike')) f.strikethrough = true;
    const c = colour(first(body, 'color')?.attrs);
    if (c) f.color = c;
    const size = Number(first(body, 'sz')?.attrs.val);
    if (size > 0 && size !== base?.fontSize) f.fontSize = size;
    const name = first(body, 'name')?.attrs.val;
    if (name && name !== base?.fontFamily) f.fontFamily = name;
    return f;
  };
  const fill = (body: string, differential = false): CellFormat => {
    const p = first(body, 'patternFill');
    if (p) {
      const type = p.attrs.patternType ?? (differential ? 'solid' : 'none');
      if (type === 'none') return {};
      const fg = colour(first(p.body, 'fgColor')?.attrs);
      const bg = colour(first(p.body, 'bgColor')?.attrs);
      // A rule keeps its solid colour as the background. A cell keeps it as the foreground. Any other pattern is drawn as its background.
      const c = differential ? (bg ?? fg) : type === 'solid' ? fg : bg;
      return c ? { fill: c } : {};
    }
    // A gradient is drawn as its first colour
    const stop = first(first(body, 'gradientFill')?.body ?? '', 'stop');
    const c = stop && colour(first(stop.body, 'color')?.attrs);
    return c ? { fill: c } : {};
  };
  const border = (body: string): CellFormat => {
    const f: CellFormat = {};
    for (const [key, tags] of [['borderLeft', ['left', 'start']], ['borderRight', ['right', 'end']], ['borderTop', ['top']], ['borderBottom', ['bottom']]] as const) {
      const e = tags.map((t) => first(body, t)).find(Boolean);
      const style = LINES[e?.attrs.style ?? ''];
      if (!e || !style) continue;
      const c = colour(first(e.body, 'color')?.attrs);
      f[key] = c ? { style, color: c } : { style };
    }
    return f;
  };

  const fontBodies = elements(first(xml, 'fonts')?.body ?? '', 'font').map((e) => e.body);
  const normal = fontBodies.length > 0 ? font(fontBodies[0]) : undefined;
  const fonts = fontBodies.map((b) => font(b, normal));
  const fills = elements(first(xml, 'fills')?.body ?? '', 'fill').map((e) => fill(e.body));
  const borders = elements(first(xml, 'borders')?.body ?? '', 'border').map((e) => border(e.body));

  const done = (f: CellFormat): CellFormat | undefined => {
    // Black text on no fill is what a plain cell has, and a dark theme needs its own colour there
    if (f.color === '#000000' && !f.fill) delete f.color;
    return Object.keys(f).length > 0 ? f : undefined;
  };
  const xfs = elements(first(xml, 'cellXfs')?.body ?? '', 'xf').map(({ attrs, body }) => {
    const f: CellFormat = { ...fonts[Number(attrs.fontId ?? 0)], ...fills[Number(attrs.fillId ?? 0)], ...borders[Number(attrs.borderId ?? 0)] };
    const a = first(body, 'alignment')?.attrs;
    const h = a?.horizontal;
    if (h === 'left' || h === 'right' || h === 'center') f.align = h;
    else if (h === 'centerContinuous') f.align = 'center';
    if (a?.vertical === 'top' || a?.vertical === 'bottom') f.verticalAlign = a.vertical;
    else if (a?.vertical === 'center') f.verticalAlign = 'middle';
    if (a?.wrapText === '1' || a?.wrapText === 'true') f.wrap = true;
    const id = Number(attrs.numFmtId ?? 0);
    const code = custom.get(id) ?? BUILTIN[id];
    if (code && !/^general$/i.test(code)) f.numberFormat = code;
    return done(f);
  });
  const dxfs = elements(first(xml, 'dxfs')?.body ?? '', 'dxf').map(({ body }) => {
    const f = { ...font(first(body, 'font')?.body ?? ''), ...fill(first(body, 'fill')?.body ?? '', true) };
    return Object.keys(f).length > 0 ? f : undefined;
  });
  return { xfs, dxfs, theme, colour };
}

/** A block of cells such as `B2:D9`, zero based with both corners included, or null */
export function readRange(ref: string | undefined): { r0: number; c0: number; r1: number; c1: number } | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(ref ?? '');
  if (!m) return null;
  const col = (s: string) => [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const [c0, r0] = [col(m[1]), Number(m[2]) - 1];
  return { r0, c0, r1: m[4] ? Number(m[4]) - 1 : r0, c1: m[3] ? col(m[3]) : c0 };
}

export interface SheetLook {
  /** The format of a cell by zero based position, with the row's and the column's behind it */
  at(row: number, col: number): CellFormat | undefined;
  /** One past the last row that holds a cell with a fill or a border */
  rows: number;
  /** One past the last column that does */
  columns: number;
  merges: Array<{ r0: number; c0: number; r1: number; c1: number }>;
  /** Pixels by zero based column, for those the file sizes */
  widths: Map<number, number>;
  /** Pixels by zero based row, for those taller than the grid's own */
  heights: Map<number, number>;
  hidden: Set<number>;
  rules: SheetRule[];
}

/** A conditional format of the file that the grid has a rule for */
export interface SheetRule {
  ranges: Array<{ r0: number; c0: number; r1: number; c1: number }>;
  operator?: FilterOperator;
  value?: unknown;
  valueTo?: unknown;
  style?: ConditionalFormatStyle;
  colours?: ColourScale['colours'];
  ends?: Pick<ColourScale, 'min' | 'mid' | 'max'>;
}

const OPERATORS: Record<string, FilterOperator> = {
  greaterThan: 'gt', greaterThanOrEqual: 'gte', lessThan: 'lt', lessThanOrEqual: 'lte', equal: 'equals', notEqual: 'notEquals', between: 'between',
  containsText: 'contains', notContains: 'notContains', notContainsText: 'notContains', beginsWith: 'startsWith', endsWith: 'endsWith',
};

/** A number or a quoted text. A formula has no plain value, so its rule is left out. */
function constant(body: string | undefined): string | number | undefined {
  const t = decodeXmlText(body ?? '').trim();
  const text = /^"((?:[^"]|"")*)"$/.exec(t);
  if (text) return text[1].replace(/""/g, '"');
  return t !== '' && Number.isFinite(Number(t)) ? Number(t) : undefined;
}

/** The rules the grid can keep, least important first, since a later rule of the grid wins */
function readRules(xml: string, formats: XlsxFormats): SheetRule[] {
  const out: Array<SheetRule & { order: number }> = [];
  for (const block of elements(xml, 'conditionalFormatting')) {
    const ranges = (block.attrs.sqref ?? '').split(/\s+/).map(readRange).filter((r) => r !== null);
    for (const { attrs: a, body } of elements(block.body, 'cfRule')) {
      const order = Number(a.priority ?? 0);
      if (a.type === 'colorScale') {
        const stops = elements(body, 'color').map((e) => formats.colour(e.attrs));
        const ends = elements(body, 'cfvo').map((e) => (e.attrs.type === 'num' ? Number(e.attrs.val) : e.attrs.type === 'percentile' && e.attrs.val === '50' ? 'median' : e.attrs.type === 'min' || e.attrs.type === 'max' ? e.attrs.type : null));
        if (stops.some((c) => !c) || ends.some((e) => e === null) || (stops.length !== 2 && stops.length !== 3) || ends.length !== stops.length) continue;
        const three = stops.length === 3;
        out.push({ order, ranges, colours: stops as ColourScale['colours'], ends: { min: ends[0], ...(three ? { mid: ends[1] } : {}), max: ends[three ? 2 : 1] } as SheetRule['ends'] });
        continue;
      }
      const operator = OPERATORS[a.type === 'cellIs' ? (a.operator ?? '') : (a.type ?? '')];
      const look = a.dxfId === undefined ? undefined : formats.dxfs[Number(a.dxfId)];
      if (!operator || !look) continue;
      const [one, two] = elements(body, 'formula').map((e) => constant(e.body));
      const value = a.type === 'cellIs' ? one : a.text;
      if (value === undefined || (operator === 'between' && two === undefined)) continue;
      const style: ConditionalFormatStyle = {};
      if (look.color) style.color = look.color;
      if (look.fill) style.backgroundColor = look.fill;
      if (look.bold) style.bold = true;
      if (look.italic) style.italic = true;
      if (look.strikethrough) style.strikethrough = true;
      out.push({ order, ranges, operator, value, valueTo: two, style });
    }
  }
  return out.sort((x, y) => y.order - x.order);
}

const drawn = (f: CellFormat | undefined): boolean => f !== undefined && Boolean(f.fill || f.borderTop || f.borderRight || f.borderBottom || f.borderLeft);
/** The grid's default row height. A shorter Excel row keeps it, since the grid's text and padding need the room. */
const GRID_ROW = 36;

/** Reads how one worksheet part looks. */
export function readSheetLook(xml: string, formats: XlsxFormats, tables: string[] = []): SheetLook {
  const cells = new Map<number, Map<number, CellFormat | undefined>>();
  const rowFormats = new Map<number, CellFormat>();
  const columnFormats = new Map<number, CellFormat>();
  const widths = new Map<number, number>();
  const heights = new Map<number, number>();
  const hidden = new Set<number>();
  let rows = 0;
  let last = 0;

  const head = xml.slice(0, Math.max(0, xml.indexOf('<sheetData')));
  // A sheet has at most 16,384 columns, so more entries than that are no real file
  for (const { attrs: a } of elements(head, 'col').slice(0, 16_384)) {
    const from = Number(a.min) - 1;
    const to = Math.min(16383, Number(a.max) - 1);
    if (!(from >= 0) || !(to >= from)) continue;
    const w = Number(a.width);
    const format = a.style ? formats.xfs[Number(a.style)] : undefined;
    // A style or a width often runs to the last column of the sheet. The data never goes that far, so stop well past it.
    for (let c = from; c <= Math.min(to, from + 1023); c++) {
      if (format && !columnFormats.has(c)) columnFormats.set(c, format);
      if (a.hidden === '1' || a.hidden === 'true') hidden.add(c);
      else if (w > 0) widths.set(c, Math.round(w * 7 + 5));
    }
  }

  let row = -1;
  let next = 0;
  const re = /<(row|c)(?=[\s/>])([^>]*)>/g;
  const text = xml.slice(0, xml.lastIndexOf('>') + 1);
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1] === 'row') {
      const a = parseAttrs(m[2]);
      row = a.r ? Number(a.r) - 1 : row + 1;
      next = 0;
      const f = a.s && a.customFormat !== '0' ? formats.xfs[Number(a.s)] : undefined;
      if (f) rowFormats.set(row, f);
      const px = Math.round((Number(a.ht) * 4) / 3);
      if (px > GRID_ROW) heights.set(row, px);
      continue;
    }
    const ref = /\br="([A-Z]+)\d+"/.exec(m[2]);
    const col = ref ? [...ref[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1 : next;
    next = col + 1;
    const s = /\bs="(\d+)"/.exec(m[2]);
    const f = s ? formats.xfs[Number(s[1])] : undefined;
    let own = cells.get(row);
    if (!own) cells.set(row, (own = new Map()));
    // A cell in the file with no look hides the look of its row and column
    own.set(col, f);
    if (drawn(f)) {
      rows = Math.max(rows, row + 1);
      last = Math.max(last, col + 1);
    }
  }

  const banded = tables.map((t) => tableLook(t, formats.theme)).filter((t) => t !== null);
  const merges = elements(first(xml, 'mergeCells')?.body ?? '', 'mergeCell')
    .map((e) => readRange(e.attrs.ref))
    .filter((r) => r !== null && (r.r1 > r.r0 || r.c1 > r.c0)) as SheetLook['merges'];
  return {
    at(r, c) {
      const own = cells.get(r);
      const f = own?.has(c) ? own.get(c) : (rowFormats.get(r) ?? columnFormats.get(c));
      for (const t of banded) {
        const under = t(r, c);
        if (under) return f ? { ...under, ...f } : under;
      }
      return f;
    },
    rows,
    columns: last,
    merges,
    widths,
    heights,
    hidden,
    rules: readRules(xml, formats),
  };
}

const cachedLooks = new Map<string, CellFormat>();
/** One object for each look, so a sheet of a million banded cells holds a handful of them */
function look(f: CellFormat): CellFormat {
  const key = JSON.stringify(f);
  const known = cachedLooks.get(key);
  if (known) return known;
  if (cachedLooks.size > 500) cachedLooks.clear();
  cachedLooks.set(key, f);
  return f;
}

/**
 * The built-in style of an Excel table: its header, totals row and stripes. Excel keeps only the name of the style, so the colours are
 * worked out from the theme. They are close to Excel's, and a style the workbook defines itself is not read.
 */
function tableLook(xml: string, theme: string[]): ((r: number, c: number) => CellFormat | undefined) | null {
  const table = /<table(?=\s)([^>]*)>/.exec(xml);
  const a = table ? parseAttrs(table[1]) : undefined;
  const at = readRange(a?.ref);
  const info = first(xml, 'tableStyleInfo')?.attrs;
  const name = /^TableStyle(Light|Medium|Dark)(\d+)$/.exec(info?.name ?? '');
  if (!a || !at || !info || !name) return null;
  const n = Number(name[2]);
  // Each run of seven styles goes black, then accent 1 to 6. The dark ones end in pairs of accents, which are drawn as the first.
  const accent = n % 7 === 1 ? theme[1] : theme[4 + ((n - 2 + 7) % 7)] ?? theme[4];
  const c = (tint: number) => `#${tinted(accent, tint)}`;
  const group = Math.floor((n - 1) / 7);
  const filled = name[1] === 'Dark' || (name[1] === 'Medium' && group !== 3) || (name[1] === 'Light' && group === 1);
  const headLook: CellFormat = filled ? { fill: c(0), color: '#FFFFFF', bold: true } : name[1] === 'Medium' ? { fill: c(0.8), bold: true } : { bold: true, borderBottom: { style: 'thin', color: c(0) } };
  const grey = `#${tinted(theme[0], -0.15)}`;
  const stripe: CellFormat = { fill: name[1] === 'Dark' ? c(0.4) : name[1] === 'Medium' && group === 2 ? grey : name[1] === 'Medium' && group !== 0 ? c(0.6) : c(0.8) };
  // Medium 8 to 14 and 22 to 28, and the dark styles, colour the other rows too
  const other: CellFormat | undefined = name[1] === 'Dark' ? { fill: c(0.6) } : name[1] === 'Medium' && (group === 1 || group === 3) ? { fill: c(0.8) } : undefined;
  const heads = Number(a.headerRowCount ?? 1);
  const totals = Number(a.totalsRowCount ?? 0);
  const rowStripes = info.showRowStripes !== '0' && info.showRowStripes !== undefined;
  const columnStripes = info.showColumnStripes === '1';
  const total: CellFormat = { bold: true, borderTop: { style: 'double', color: c(0) } };
  return (r, col) => {
    if (r < at.r0 || r > at.r1 || col < at.c0 || col > at.c1) return undefined;
    if (r < at.r0 + heads) return look(headLook);
    if (r > at.r1 - totals) return look(total);
    const odd = (rowStripes && (r - at.r0 - heads) % 2 === 0) || (columnStripes && (col - at.c0) % 2 === 0);
    const body = odd ? stripe : other;
    const bold = (info.showFirstColumn === '1' && col === at.c0) || (info.showLastColumn === '1' && col === at.c1);
    return bold ? look({ ...body, bold: true }) : body && look(body);
  };
}
