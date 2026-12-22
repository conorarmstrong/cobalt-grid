// Reads the CSS a column's `cellStyle` returns, for the XLSX writers. Only what a spreadsheet cell can
// show is kept. What cannot be read, such as `var(--x)`, a gradient or an unknown name, is left out.

export interface XlsxBorderSide {
  /** An OOXML border style such as `thin` */
  style: string;
  /** `FFRRGGBB`, or null for the automatic colour */
  color: string | null;
}

export interface XlsxCellStyle {
  /** Two styles with the same signature are the same style */
  sig: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** `FFRRGGBB` */
  color: string | null;
  fill: string | null;
  /** Points */
  size: number | null;
  name: string | null;
  align: 'left' | 'center' | 'right' | null;
  valign?: 'top' | 'center' | 'bottom';
  wrap?: boolean;
  left: XlsxBorderSide | null;
  right: XlsxBorderSide | null;
  top: XlsxBorderSide | null;
  bottom: XlsxBorderSide | null;
}

const NAMED: Record<string, string> = {
  black: '000000',
  silver: 'C0C0C0',
  gray: '808080',
  grey: '808080',
  white: 'FFFFFF',
  maroon: '800000',
  red: 'FF0000',
  purple: '800080',
  fuchsia: 'FF00FF',
  magenta: 'FF00FF',
  green: '008000',
  lime: '00FF00',
  olive: '808000',
  yellow: 'FFFF00',
  navy: '000080',
  blue: '0000FF',
  teal: '008080',
  aqua: '00FFFF',
  cyan: '00FFFF',
  orange: 'FFA500',
};

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** Mixes a channel with white by the colour's opacity, since a cell has no transparency */
function onWhite(channel: number, alpha: number): number {
  return Math.round(channel * alpha + 255 * (1 - alpha));
}

function argb(r: number, g: number, b: number, alpha: number): string | null {
  if (alpha <= 0) return null;
  const a = Math.min(1, alpha);
  return `FF${hex2(onWhite(r, a))}${hex2(onWhite(g, a))}${hex2(onWhite(b, a))}`;
}

function channel(token: string): number {
  const t = token.trim();
  const n = t.endsWith('%') ? (parseFloat(t) * 255) / 100 : Number(t);
  return Number.isFinite(n) ? Math.min(255, Math.max(0, Math.round(n))) : NaN;
}

function alphaOf(token: string | undefined): number {
  if (token === undefined) return 1;
  const t = token.trim();
  const n = t.endsWith('%') ? parseFloat(t) / 100 : Number(t);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : NaN;
}

/**
 * A CSS colour as `FFRRGGBB`: hex in three, four, six or eight digits, `rgb()` and `rgba()` in the comma
 * and the space forms, and the basic named colours. A colour with opacity is mixed with white. Returns
 * null for anything else, and for a colour that is fully transparent.
 */
export function parseCssColor(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const s = input.trim().toLowerCase();
  if (s === '') return null;
  if (s.charCodeAt(0) === 35) {
    const h = s.slice(1);
    if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(h)) return null;
    const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
    const alpha = full.length === 8 ? parseInt(full.slice(6), 16) / 255 : 1;
    return argb(parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16), alpha);
  }
  const fn = /^rgba?\(([^()]*)\)$/.exec(s);
  if (fn) {
    const parts = fn[1].split(/[\s,/]+/).filter(Boolean);
    if (parts.length !== 3 && parts.length !== 4) return null;
    const [r, g, b] = [channel(parts[0]), channel(parts[1]), channel(parts[2])];
    const a = alphaOf(parts[3]);
    if (Number.isNaN(r + g + b + a)) return null;
    return argb(r, g, b, a);
  }
  const named = NAMED[s];
  return named ? `FF${named}` : null;
}

/** Splits at spaces, keeping `rgb(0, 0, 0)` as one piece */
function tokens(text: string): string[] {
  return text.match(/[^\s(]+(?:\([^)]*\))?/g) ?? [];
}

const LINE_STYLES = new Set(['solid', 'groove', 'ridge', 'inset', 'outset']);

function pixels(token: string): number {
  if (token === 'thin') return 1;
  if (token === 'medium') return 3;
  if (token === 'thick') return 5;
  const m = /^(\d*\.?\d+)(px|pt|em|rem)?$/.exec(token);
  if (!m) return NaN;
  const n = Number(m[1]);
  return m[2] === 'pt' ? (n * 4) / 3 : m[2] === 'em' || m[2] === 'rem' ? n * 16 : n;
}

/** `1px solid #ccc` as a border side, or null when it draws nothing or cannot be read */
function parseBorder(value: unknown): XlsxBorderSide | null {
  if (typeof value !== 'string') return null;
  let width = 3;
  let line: string | undefined;
  let color: string | null = null;
  for (const token of tokens(value.trim().toLowerCase())) {
    if (token === 'none' || token === 'hidden' || token === 'dashed' || token === 'dotted' || token === 'double' || LINE_STYLES.has(token)) {
      line = token;
      continue;
    }
    const w = pixels(token);
    if (!Number.isNaN(w)) {
      width = w;
      continue;
    }
    const c = parseCssColor(token);
    if (c) color = c;
  }
  if (!line || line === 'none' || line === 'hidden' || width <= 0) return null;
  if (line === 'double') return { style: 'double', color };
  if (line === 'dotted') return { style: 'dotted', color };
  if (line === 'dashed') return { style: width <= 1.5 ? 'dashed' : 'mediumDashed', color };
  return { style: width <= 1.5 ? 'thin' : width <= 3 ? 'medium' : 'thick', color };
}

function points(value: unknown): number | null {
  if (typeof value === 'number') return value > 0 ? value * 0.75 : null;
  if (typeof value !== 'string') return null;
  const m = /^\s*(\d*\.?\d+)\s*(px|pt|em|rem)?\s*$/i.exec(value);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] ?? 'px').toLowerCase();
  const pt = unit === 'pt' ? n : unit === 'px' ? n * 0.75 : n * 12;
  return pt > 0 ? pt : null;
}

const GENERIC_FAMILIES = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit', 'initial', 'unset',
]);

function family(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  for (const part of value.split(',')) {
    const name = part.trim().replace(/^["']|["']$/g, '').trim();
    if (!name || name.includes('(') || GENERIC_FAMILIES.has(name.toLowerCase())) continue;
    return name.length > 31 ? null : name;
  }
  return null;
}

const sideSig = (b: XlsxBorderSide | null): string => (b ? `${b.style}:${b.color ?? ''}` : '');

/**
 * Reads a `cellStyle` result: `color`, `backgroundColor`, `fontWeight`, `fontStyle`, `textDecoration`,
 * `textAlign`, `border` and the four side borders, `fontSize` and `fontFamily`. Names may be camelCase
 * or kebab-case. Returns null when nothing in it could be used.
 */
export function parseCellStyle(css: Record<string, string | number> | null | undefined): XlsxCellStyle | null {
  if (!css || typeof css !== 'object') return null;
  const s: XlsxCellStyle = {
    sig: '',
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: null,
    fill: null,
    size: null,
    name: null,
    align: null,
    left: null,
    right: null,
    top: null,
    bottom: null,
  };
  let all: XlsxBorderSide | null = null;
  const sides: Partial<Record<'left' | 'right' | 'top' | 'bottom', XlsxBorderSide | null>> = {};
  let used = false;
  for (const name of Object.keys(css)) {
    const value = css[name];
    switch (name.replace(/-/g, '').toLowerCase()) {
      case 'color':
        s.color = parseCssColor(value) ?? s.color;
        break;
      case 'backgroundcolor':
      case 'background':
        s.fill = parseCssColor(value) ?? s.fill;
        break;
      case 'fontweight': {
        const w = typeof value === 'number' ? value : /^\d+$/.test(String(value).trim()) ? Number(value) : NaN;
        s.bold = Number.isNaN(w) ? /^(bold|bolder)$/i.test(String(value).trim()) : w >= 600;
        break;
      }
      case 'fontstyle':
        s.italic = /^(italic|oblique)/i.test(String(value).trim());
        break;
      case 'textdecoration':
      case 'textdecorationline': {
        const d = String(value).toLowerCase();
        s.underline = d.includes('underline');
        s.strike = d.includes('line-through');
        break;
      }
      case 'textalign': {
        const a = String(value).trim().toLowerCase();
        s.align =
          a === 'left' || a === 'start' ? 'left' : a === 'right' || a === 'end' ? 'right' : a === 'center' ? 'center' : null;
        break;
      }
      case 'verticalalign': {
        const v = String(value).trim().toLowerCase();
        if (v === 'top' || v === 'bottom') s.valign = v;
        else if (v === 'middle') s.valign = 'center';
        break;
      }
      case 'whitespace':
        s.wrap = /^(normal|pre-wrap|pre-line|break-spaces)$/i.test(String(value).trim()) || undefined;
        break;
      case 'fontsize':
        s.size = points(value);
        break;
      case 'fontfamily':
        s.name = family(value);
        break;
      case 'border':
        all = parseBorder(value);
        break;
      case 'borderleft':
        sides.left = parseBorder(value);
        break;
      case 'borderright':
        sides.right = parseBorder(value);
        break;
      case 'bordertop':
        sides.top = parseBorder(value);
        break;
      case 'borderbottom':
        sides.bottom = parseBorder(value);
        break;
      default:
        continue;
    }
    used = true;
  }
  if (!used) return null;
  s.left = 'left' in sides ? sides.left ?? null : all;
  s.right = 'right' in sides ? sides.right ?? null : all;
  s.top = 'top' in sides ? sides.top ?? null : all;
  s.bottom = 'bottom' in sides ? sides.bottom ?? null : all;
  if (s.size !== null) s.size = Math.min(409, Math.max(1, Math.round(s.size * 100) / 100));
  s.sig = [
    s.bold ? 'b' : '',
    s.italic ? 'i' : '',
    s.underline ? 'u' : '',
    s.strike ? 's' : '',
    s.color ?? '',
    s.fill ?? '',
    s.size ?? '',
    s.name ?? '',
    s.align ?? '',
    sideSig(s.left),
    sideSig(s.right),
    sideSig(s.top),
    sideSig(s.bottom),
    s.valign ?? '',
    s.wrap ? 'w' : '',
  ].join('|');
  // Nothing readable: every part is empty
  return /^\|+$/.test(s.sig) ? null : s;
}
