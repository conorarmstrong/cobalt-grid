import { getCellValue } from './data-pipeline.js';
import type { ColumnDef, ColumnKey, GridRow } from './types.js';

// Colour scales: a cell is shaded between two or three colours by where its number falls among
// the numbers of its column. Plain data and pure functions, so a server or a test can use them.

/** A colour scale. Colours are hex: `#rgb` or `#rrggbb`. */
export interface ColourScale {
  /** Names the scale, as the key in a list */
  id: string;
  /** The columns it applies to. Left out, every column, and a cell that holds no number is left alone. */
  columns?: ColumnKey[];
  /** Low, then high; or low, middle, then high. */
  colours: [string, string] | [string, string, string];
  /** The number that gets the first colour. `'min'` (default) is the smallest in the column. */
  min?: number | 'min';
  /** For three colours, the number that gets the middle one. `'median'` (default), `'mid'` for halfway between the ends. */
  mid?: number | 'median' | 'mid';
  /** The number that gets the last colour. `'max'` (default) is the largest in the column. */
  max?: number | 'max';
}

/** The numbers a scale runs between. `mid` is set for a three-colour scale. */
export interface ColourScaleDomain {
  min: number;
  mid?: number;
  max: number;
}

type Rgb = [number, number, number];

function parseHex(colour: string): Rgb | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(colour.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

const hex = (rgb: Rgb): string => `#${rgb.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;

/** Whether a scale can be drawn: two or three colours that are all hex. */
export function isColourScale(value: unknown): value is ColourScale {
  const v = value as Partial<ColourScale> | null;
  return (
    !!v &&
    typeof v.id === 'string' &&
    Array.isArray(v.colours) &&
    (v.colours.length === 2 || v.colours.length === 3) &&
    v.colours.every((c) => typeof c === 'string' && parseHex(c) !== null)
  );
}

/** The numbers a scale runs between for these values. Values that are not finite numbers are skipped. Null when there are none. */
export function colourScaleDomain(scale: ColourScale, values: Iterable<unknown>): ColourScaleDomain | null {
  const nums: number[] = [];
  for (const v of values) if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
  if (nums.length === 0) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const n of nums) {
    if (n < lo) lo = n;
    if (n > hi) hi = n;
  }
  const min = typeof scale.min === 'number' ? scale.min : lo;
  const max = typeof scale.max === 'number' ? scale.max : hi;
  if (scale.colours.length === 2) return { min, max };
  let mid: number;
  if (typeof scale.mid === 'number') mid = scale.mid;
  else if (scale.mid === 'mid') mid = (min + max) / 2;
  else {
    nums.sort((a, b) => a - b);
    const h = nums.length >> 1;
    mid = nums.length % 2 ? nums[h] : (nums[h - 1] + nums[h]) / 2;
  }
  return { min, mid: Math.min(Math.max(mid, Math.min(min, max)), Math.max(min, max)), max };
}

/** The colour a number gets, as `#rrggbb`. A number outside the domain gets the colour of the nearer end. Null when the scale has an unreadable colour. */
export function colourScaleColour(scale: ColourScale, domain: ColourScaleDomain, value: number): string | null {
  const stops = scale.colours.map(parseHex);
  if (stops.some((s) => s === null)) return null;
  const rgb = stops as Rgb[];
  const points = rgb.length === 2 ? [domain.min, domain.max] : [domain.min, domain.mid as number, domain.max];
  // The points can run downwards when min is above max, so find the pair the value is between
  let i = 0;
  const up = points[points.length - 1] >= points[0];
  while (i < points.length - 2 && (up ? value > points[i + 1] : value < points[i + 1])) i++;
  const a = points[i];
  const b = points[i + 1];
  const t = a === b ? (value < a ? 0 : 1) : Math.min(1, Math.max(0, (value - a) / (b - a)));
  const from = rgb[i];
  const to = rgb[i + 1];
  return hex([0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * t) as Rgb);
}

/** A CSS `linear-gradient` from the first colour to the last, for drawing the scale. Empty when a colour is unreadable. */
export function colourScaleGradient(scale: ColourScale, direction = 'to right'): string {
  if (!isColourScale(scale)) return '';
  return `linear-gradient(${direction}, ${scale.colours.map((c) => hex(parseHex(c) as Rgb)).join(', ')})`;
}

/** Black or white, whichever reads better on this background. */
function readableOn(background: string): string {
  const [r, g, b] = (parseHex(background) as Rgb).map((n) => {
    const c = n / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

/**
 * Turns the scales into one function that gives the inline style of a cell, or undefined when no scale
 * applies. Each column's numbers are read once, here, so build it again when the rows change. A cell that holds
 * no number, and a group or detail row, are left alone. A later scale wins where two apply to a column.
 * The style is a background and a text colour that reads on it.
 */
export function compileColourScales<T>(
  scales: readonly ColourScale[],
  columns: ReadonlyArray<ColumnDef<T>>,
  rows: ReadonlyArray<GridRow<T>>
): (row: GridRow<T>, column: ColumnDef<T>) => Record<string, string> | undefined {
  const byColumn = new Map<string, { scale: ColourScale; domain: ColourScaleDomain }>();
  for (const column of columns) {
    for (const scale of scales) {
      if (!isColourScale(scale) || (scale.columns && !scale.columns.includes(column.key))) continue;
      const values: unknown[] = [];
      for (const row of rows) if (row.kind !== 'group' && row.kind !== 'detail') values.push(getCellValue(row, column));
      const domain = colourScaleDomain(scale, values);
      if (domain) byColumn.set(column.key, { scale, domain });
    }
  }
  return (row, column) => {
    const hit = byColumn.get(column.key);
    if (!hit || row.kind === 'group' || row.kind === 'detail') return undefined;
    const value = getCellValue(row, column);
    if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
    const background = colourScaleColour(hit.scale, hit.domain, value);
    return background ? { backgroundColor: background, color: readableOn(background) } : undefined;
  };
}
