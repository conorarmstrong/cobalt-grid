// Typed columns for the Arrow and Parquet writers. Each grid column becomes one typed array of values.
import { getCellValue } from './data-pipeline.js';
import { cellText, dataColumns } from './rich-types.js';
import { isSkippedRow } from './text-writers.js';
import type { ColumnDef, GridRow } from './types.js';

/** The types a column is written as. `ts` is a UTC timestamp in milliseconds. */
export type ColumnKind = 'f64' | 'i64' | 'bool' | 'ts' | 'utf8';

export interface TypedColumn {
  name: string;
  kind: ColumnKind;
  /** `null` is a missing value. `ts` holds milliseconds as numbers and `i64` holds bigints. */
  values: Array<number | bigint | boolean | string | null>;
  nullCount: number;
}

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

function plain(v: unknown): { kind: ColumnKind; value: number | bigint | boolean | string } | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return { kind: 'f64', value: v };
  if (typeof v === 'bigint') return v >= INT64_MIN && v <= INT64_MAX ? { kind: 'i64', value: v } : { kind: 'utf8', value: v.toString() };
  if (typeof v === 'boolean') return { kind: 'bool', value: v };
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : { kind: 'ts', value: v.getTime() };
  if (typeof v === 'string') return { kind: 'utf8', value: v };
  if (typeof v === 'object') {
    try {
      return { kind: 'utf8', value: JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? x.toString() : x)) };
    } catch {
      return { kind: 'utf8', value: String(v) };
    }
  }
  return { kind: 'utf8', value: String(v) };
}

/**
 * Reads the rows into typed columns. A column that holds one kind of value keeps it: numbers, big
 * integers, booleans or dates. Any mix is written as text. Group rows, detail rows and rows still
 * loading are left out, so the columns hold data rows only.
 */
export function typedColumns<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): { columns: TypedColumn[]; rowCount: number } {
  const data = rows.filter((r) => !isSkippedRow(r) && r.kind !== 'group');
  const out = dataColumns(columns).map((col): TypedColumn => {
    const cells = data.map((row) => {
      const raw = row.data == null && !col.valueGetter ? undefined : getCellValue(row, col);
      return plain(col.dataType === 'masked' ? cellText(raw, col) : raw);
    });
    const kinds = new Set<ColumnKind>();
    for (const c of cells) if (c) kinds.add(c.kind);
    const kind: ColumnKind = kinds.size === 1 ? [...kinds][0] : 'utf8';
    let nullCount = 0;
    const values = cells.map((c) => {
      if (!c) {
        nullCount++;
        return null;
      }
      return kind === 'utf8' && c.kind !== 'utf8' ? (c.kind === 'ts' ? new Date(c.value as number).toISOString() : String(c.value)) : c.value;
    });
    return { name: col.key, kind, values, nullCount };
  });
  return { columns: out, rowCount: data.length };
}

const encoder = new TextEncoder();
export const utf8Bytes = (s: string) => encoder.encode(s);

export function concatBytes(parts: Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Bits packed least significant first, one bit per value. `true` is a set bit. */
export function packBits(flags: Iterable<boolean>, count: number): Uint8Array {
  const out = new Uint8Array((count + 7) >> 3);
  let i = 0;
  for (const f of flags) {
    if (f) out[i >> 3] |= 1 << (i & 7);
    i++;
  }
  return out;
}
