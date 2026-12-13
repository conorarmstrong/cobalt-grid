// The parts of an XLSX sheet for tables, page setup and sheet protection. Not public: `io-engine.ts` writes them.

/** A sheet written as an Excel table, with its own filter buttons and banded rows. */
export interface XlsxTableOptions {
  /** The table's name. It starts with a letter or underscore and holds letters, digits, underscores and dots. Made unique across the workbook. Default `Table1`, `Table2` and so on. */
  name?: string;
  /** An Excel table style such as `TableStyleMedium2`, the default, or `TableStyleLight9`. `null` draws no style. */
  style?: string | null;
  /** Shade every second row. Default true. */
  stripes?: boolean;
}

/** Text for the top or bottom of a printed page. A string is the centre. `{page}`, `{pages}`, `{date}`, `{time}`, `{sheet}` and `{file}` stand for what Excel fills in. */
export type XlsxHeaderFooter = string | { left?: string; center?: string; right?: string };

/** Margins in inches. */
export interface XlsxMargins {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  /** From the top edge of the paper to the header */
  header?: number;
  /** From the bottom edge of the paper to the footer */
  footer?: number;
}

/** How a sheet prints. */
export interface XlsxPageSetup {
  /** Default `'portrait'`. */
  orientation?: 'portrait' | 'landscape';
  /** A name, or an Excel paper size number. Default is the printer's. */
  paperSize?: 'letter' | 'legal' | 'tabloid' | 'a3' | 'a4' | 'a5' | number;
  /** Print at this percent, 10 to 400. Ignored when a fit is set. */
  scale?: number;
  /** Fit the sheet to this many pages wide, or to one with `true`. Rows run over as many pages as they need unless `fitToHeight` is set. */
  fitToWidth?: boolean | number;
  /** With `fitToWidth`: fit to this many pages tall. Default 0, which is as many as needed. */
  fitToHeight?: number;
  margins?: XlsxMargins;
  header?: XlsxHeaderFooter;
  footer?: XlsxHeaderFooter;
  /** Repeat the header row at the top of each printed page. Default false. */
  printTitles?: boolean;
  /** Print the grid lines. Default false. */
  gridLines?: boolean;
  centerHorizontally?: boolean;
  centerVertically?: boolean;
}

/** What a protected sheet lets people do. Cells are locked unless a column opts out. */
export interface XlsxProtection {
  /**
   * A password to unprotect the sheet. It is stored as Excel's old 16 bit hash, which stops accidental
   * edits and not someone who wants in. Without one, anyone can unprotect the sheet.
   */
  password?: string;
  /** Actions to allow on a protected sheet. */
  allow?: Array<
    | 'formatCells'
    | 'formatColumns'
    | 'formatRows'
    | 'insertColumns'
    | 'insertRows'
    | 'insertHyperlinks'
    | 'deleteColumns'
    | 'deleteRows'
    | 'sort'
    | 'autoFilter'
    | 'pivotTables'
  >;
  /** Leave the cells of editable columns unlocked, so people can still edit them. Default true. */
  unlockEditable?: boolean;
}

const PAPER: Record<string, number> = { letter: 1, tabloid: 3, legal: 5, a3: 8, a4: 9, a5: 11 };

/** Excel's 16 bit password hash for `sheetProtection`, as four hex digits at most. */
export function sheetPasswordHash(password: string): string {
  let hash = 0;
  for (let i = password.length - 1; i >= 0; i--) {
    hash = ((hash >> 14) & 1) | ((hash << 1) & 0x7fff);
    hash ^= password.charCodeAt(i);
  }
  hash = ((hash >> 14) & 1) | ((hash << 1) & 0x7fff);
  hash ^= password.length ^ 0xce4b;
  return hash.toString(16).toUpperCase();
}

const ALLOWED = ['formatCells', 'formatColumns', 'formatRows', 'insertColumns', 'insertRows', 'insertHyperlinks', 'deleteColumns', 'deleteRows', 'sort', 'autoFilter', 'pivotTables'];

export function protectionXml(p: XlsxProtection): string {
  const pw = p.password ? ` password="${sheetPasswordHash(p.password)}"` : '';
  const allow = (p.allow ?? []).filter((a) => ALLOWED.includes(a));
  return `<sheetProtection${pw} sheet="1" objects="1" scenarios="1"${allow.map((a) => ` ${a}="0"`).join('')}/>`;
}

const TOKENS: Record<string, string> = { page: '&P', pages: '&N', date: '&D', time: '&T', sheet: '&A', file: '&F' };

function hfText(s: string): string {
  return s.replace(/&/g, '&&').replace(/\{(page|pages|date|time|sheet|file)\}/g, (_m, k: string) => TOKENS[k]);
}

/** The `&L&C&R` string of a header or footer, cut to the 255 characters Excel allows. */
function hfCode(v: XlsxHeaderFooter | undefined): string {
  if (v === undefined) return '';
  const { left = '', center = '', right = '' } = typeof v === 'string' ? { center: v } : v;
  const code = (left ? `&L${hfText(left)}` : '') + (center ? `&C${hfText(center)}` : '') + (right ? `&R${hfText(right)}` : '');
  return code.slice(0, 255);
}

const inches = (n: number | undefined, fallback: number): number => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : fallback);

/** The print elements of a worksheet, in schema order, and whether the sheet needs `fitToPage`. */
export function pageSetupXml(
  p: XlsxPageSetup,
  escape: (s: string) => string
): { xml: string; fit: boolean } {
  const m = p.margins ?? {};
  const fit = p.fitToWidth !== undefined && p.fitToWidth !== false;
  const paper = typeof p.paperSize === 'string' ? PAPER[p.paperSize] : p.paperSize;
  const scale = !fit && typeof p.scale === 'number' ? Math.min(400, Math.max(10, Math.round(p.scale))) : 0;
  const options =
    (p.gridLines ? ' gridLines="1"' : '') + (p.centerHorizontally ? ' horizontalCentered="1"' : '') + (p.centerVertically ? ' verticalCentered="1"' : '');
  const attrs =
    (typeof paper === 'number' && paper > 0 ? ` paperSize="${Math.floor(paper)}"` : '') +
    (scale ? ` scale="${scale}"` : '') +
    (fit ? ` fitToWidth="${p.fitToWidth === true ? 1 : Math.max(0, Math.floor(Number(p.fitToWidth)))}" fitToHeight="${Math.max(0, Math.floor(p.fitToHeight ?? 0))}"` : '') +
    (p.orientation ? ` orientation="${p.orientation === 'landscape' ? 'landscape' : 'portrait'}"` : '');
  const header = hfCode(p.header);
  const footer = hfCode(p.footer);
  const xml =
    (options ? `<printOptions${options}/>` : '') +
    `<pageMargins left="${inches(m.left, 0.7)}" right="${inches(m.right, 0.7)}" top="${inches(m.top, 0.75)}" bottom="${inches(m.bottom, 0.75)}" header="${inches(m.header, 0.3)}" footer="${inches(m.footer, 0.3)}"/>` +
    (attrs ? `<pageSetup${attrs}/>` : '') +
    (header || footer
      ? `<headerFooter>${header ? `<oddHeader>${escape(header)}</oddHeader>` : ''}${footer ? `<oddFooter>${escape(footer)}</oddFooter>` : ''}</headerFooter>`
      : '');
  return { xml, fit };
}

/** A table name Excel accepts: it cannot look like a cell reference or start with a digit, and has no spaces. */
export function tableName(wanted: string | undefined, taken: Set<string>, index: number): string {
  let base = (wanted ?? '').replace(/[^\p{L}\p{N}_.]/gu, '_').replace(/^[^\p{L}_]+/u, '');
  if (base === '' || /^(?:[a-z]{1,3}\d+|r\d*c?\d*|c\d*)$/i.test(base)) base = `Table${index}`;
  let name = base.slice(0, 255);
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 250)}_${n}`;
  taken.add(name.toLowerCase());
  return name;
}

/** Header titles that no two are the same ignoring case, which a table needs. */
export function uniqueTitles(titles: string[]): string[] {
  const seen = new Set<string>();
  return titles.map((raw, i) => {
    const base = raw.trim() === '' ? `Column${i + 1}` : raw;
    let t = base;
    for (let n = 2; seen.has(t.toLowerCase()); n++) t = `${base} (${n})`;
    seen.add(t.toLowerCase());
    return t;
  });
}

/** The part of a table, over the header row and the data rows. */
export function tableXml(
  id: number,
  name: string,
  ref: string,
  titles: string[],
  options: XlsxTableOptions,
  escape: (s: string) => string
): string {
  const cols = titles
    .map((t, i) => `<tableColumn id="${i + 1}" name="${escape(t.replace(/\r/g, '_x000d_').replace(/\n/g, '_x000a_').replace(/\t/g, '_x0009_'))}"/>`)
    .join('');
  const style = options.style === null ? '' : `<tableStyleInfo name="${escape(options.style ?? 'TableStyleMedium2')}" showFirstColumn="0" showLastColumn="0" showRowStripes="${options.stripes === false ? 0 : 1}" showColumnStripes="0"/>`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
    `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${name}" displayName="${name}" ref="${ref}" totalsRowShown="0">` +
    `<autoFilter ref="${ref}"/><tableColumns count="${titles.length}">${cols}</tableColumns>${style}</table>`
  );
}
