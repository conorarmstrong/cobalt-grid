import { normalizeNumberText, numberToEditText } from '../number-format.js';

/**
 * Moves the decimal point of a plain decimal text by `places`, without going through a float,
 * so 0.07 becomes 7 and not 7.000000000000001.
 */
function shiftPoint(text: string, places: number): string {
  const m = /^(-?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(text);
  if (!m) return text;
  const [, sign, int, frac, exp] = m;
  const digits = int + frac;
  const point = int.length + places + (exp ? Number(exp) : 0);
  let out: string;
  if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) out = digits + '0'.repeat(point - digits.length);
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  out = out.replace(/^0+(?=\d)/, '');
  if (out.includes('.')) out = out.replace(/0+$/, '').replace(/\.$/, '');
  return (out === '0' ? '' : sign) + out;
}

/** The number a ratio is as a percentage: 0.125 is `12.5`. */
function ratioToPercentNumber(ratio: number): string {
  return Number.isFinite(ratio) ? shiftPoint(String(ratio), 2) : String(ratio);
}

/**
 * The number a ratio is shown as in a filter box, with no sign: 0.125 is `12.5`. Below 1% it is
 * the ratio itself, because `0.5` would read back as 50%. Reads back to the same ratio.
 */
export function percentBoxText(ratio: number, locale?: string): string {
  return numberToEditText(Number(Math.abs(ratio) < 0.01 ? ratio : ratioToPercentNumber(ratio)), locale);
}

/** The text a percent cell opens on: 0.125 is `12.5%`. Reads back to the same stored value. */
export function percentEditText(ratio: number, locale: string | undefined): string {
  if (!Number.isFinite(ratio)) return String(ratio);
  const s = ratioToPercentNumber(ratio);
  return (numberToEditText(1.5, locale)[1] === ',' ? s.replace('.', ',') : s) + '%';
}

/**
 * A number typed into a percent column, as the ratio it stores. As in Excel, a number below 1 is
 * the ratio and any other is a percentage, so 0.125, 12.5 and 12.5% are all 0.125. With a percent
 * sign it is always a percentage: 0.5% is 0.005.
 */
export function percentToRatio(cleaned: string, signed: boolean): number {
  const n = Number(cleaned);
  if (!signed && Math.abs(n) < 1) return n;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:e([+-]?\d+))?$/i.exec(cleaned);
  // The nearest double to the decimal result, so 1.1 gives 0.011 and 33.33333333333333 reads back exactly
  if (m) return Number(`${m[1]}e${(m[2] ? Number(m[2]) : 0) - 2}`);
  return n / 100;
}

/**
 * Filter text typed as a percentage, `10` or `10%`, as the ratio the filter stores.
 * Text that is not a number comes back as it was, so it can be reported.
 */
export function percentFilterValue(text: string, locale: string | undefined): number | string {
  const trimmed = text.trim();
  const signed = trimmed.endsWith('%');
  const cleaned = normalizeNumberText(trimmed.replace(/%$/, '').trim(), locale);
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(cleaned) ? percentToRatio(cleaned, signed) : text;
}

/** What the formula bar shows for a cell: the raw value, with a percent column as a percentage. */
export function formulaBarText(raw: unknown, col: { dataType?: string; locale?: string } | undefined): string {
  if (typeof raw === 'number' && col?.dataType === 'percent') return percentEditText(raw, col.locale);
  return raw == null ? '' : String(raw);
}
