import { toWallClockMs } from './dates.js';
import { getCellValue } from './data-pipeline.js';
import type { ColumnDef, ColumnKey, GridRow, PivotConfig } from './types.js';

// Parts of a date as pivot fields. A field key `orderDate::year` is the year of the date column
// `orderDate`. The field is made when the pivot is built, so nothing is added to the columns.

export const PIVOT_DATE_PARTS = ['year', 'quarter', 'month', 'week', 'day'] as const;
export type PivotDatePart = (typeof PIVOT_DATE_PARTS)[number];

const pad = (n: number): string => String(n).padStart(2, '0');

/** The key of a date part field: `orderDate::year` */
export function pivotDateKey(colKey: ColumnKey, part: PivotDatePart): ColumnKey {
  return `${colKey}::${part}`;
}

/** The column and part a key stands for, or null when it is not a date part key */
export function parsePivotDateKey(key: ColumnKey): { colKey: ColumnKey; part: PivotDatePart } | null {
  const at = key.lastIndexOf('::');
  if (at <= 0) return null;
  const part = key.slice(at + 2);
  return (PIVOT_DATE_PARTS as readonly string[]).includes(part) ? { colKey: key.slice(0, at), part: part as PivotDatePart } : null;
}

/**
 * One part of a date as text that sorts in time order: `2024`, `2024 Q1`, `2024-03`, `2024-W09` (ISO
 * week, with the ISO year) or `2024-03-07`. Null when the value is not a date.
 */
export function pivotDatePart(part: PivotDatePart, value: unknown): string | null {
  const ms = toWallClockMs(value);
  if (ms === null) return null;
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  if (part === 'year') return String(year);
  if (part === 'quarter') return `${year} Q${Math.floor(month / 3) + 1}`;
  if (part === 'month') return `${year}-${pad(month + 1)}`;
  if (part === 'day') return `${year}-${pad(month + 1)}-${pad(d.getUTCDate())}`;
  // ISO 8601: the week belongs to the year of its Thursday
  const day = (d.getUTCDay() + 6) % 7;
  const thursday = new Date(Date.UTC(year, month, d.getUTCDate() - day + 3));
  const weekYear = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(weekYear, 0, 1)) / 86400000 / 7) + 1;
  return `${weekYear}-W${pad(week)}`;
}

const PART_TITLE: Record<PivotDatePart, string> = { year: 'Year', quarter: 'Quarter', month: 'Month', week: 'Week', day: 'Day' };

/** The field for a date part of a column */
export function pivotDateColumn<T>(base: ColumnDef<T>, part: PivotDatePart): ColumnDef<T> {
  return {
    key: pivotDateKey(base.key, part),
    title: `${base.title} (${PART_TITLE[part]})`,
    dataType: 'text',
    width: base.width,
    valueGetter: (row: GridRow<T>) => pivotDatePart(part, getCellValue(row, base)),
  };
}

const memo = new WeakMap<ColumnDef<never>[], Map<string, ColumnDef<never>[]>>();

/**
 * The columns with a field added for each date part the pivot names, so the pivot can read them like
 * any column. The same array comes back for the same columns and keys, so what is remembered by
 * column identity still holds.
 */
export function withPivotDateColumns<T>(columns: ColumnDef<T>[], pivot: PivotConfig): ColumnDef<T>[] {
  const keys = new Set<ColumnKey>([...pivot.rowGroupColumns, ...pivot.pivotColumns, ...(pivot.filterColumns ?? [])]);
  for (const f of pivot.filters ?? []) keys.add(f.colKey);
  for (const v of pivot.valueColumns) keys.add(v.colKey);
  const wanted: string[] = [];
  for (const k of keys) if (parsePivotDateKey(k)) wanted.push(k);
  if (wanted.length === 0) return columns;
  wanted.sort();
  const sig = wanted.join('\u0001');
  let byKeys = memo.get(columns as never);
  if (!byKeys) memo.set(columns as never, (byKeys = new Map()));
  const hit = byKeys.get(sig);
  if (hit) return hit as unknown as ColumnDef<T>[];
  const byKey = new Map(columns.map((c) => [c.key, c] as const));
  const extra: ColumnDef<T>[] = [];
  for (const k of wanted) {
    const parsed = parsePivotDateKey(k)!;
    const base = byKey.get(parsed.colKey);
    if (base && !byKey.has(k)) extra.push(pivotDateColumn(base, parsed.part));
  }
  const out = extra.length === 0 ? columns : [...columns, ...extra];
  byKeys.set(sig, out as never);
  return out;
}
