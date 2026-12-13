// Parquet file writer: PLAIN encoding, no compression, one data page per column in each row group.
// No dependencies. The metadata is Thrift compact protocol, written by the small writer below.
import { assertOptionsObject } from './internal/options-guard.js';
import { concatBytes, packBits, typedColumns, utf8Bytes, type TypedColumn } from './columnar-table.js';
import type { ColumnDef, GridRow } from './types.js';

export interface ParquetExportOptions {
  /** Rows in each row group. Default 65536. */
  rowGroupSize?: number;
  /** Called after each row group with the rows written and the total. */
  onProgress?: (done: number, total: number) => void;
}

// Thrift compact protocol type codes
const T_TRUE = 1;
const T_FALSE = 2;
const T_I32 = 5;
const T_I64 = 6;
const T_BINARY = 8;
const T_LIST = 9;
const T_STRUCT = 12;

class Thrift {
  private out: number[] = [];
  private last: number[] = [0];

  private varint(n: bigint | number): void {
    let v = BigInt(n);
    while (v > 0x7fn) {
      this.out.push(Number(v & 0x7fn) | 0x80);
      v >>= 7n;
    }
    this.out.push(Number(v));
  }
  private zigzag(n: number): bigint {
    const v = BigInt(n);
    return v >= 0n ? v << 1n : ((-v) << 1n) - 1n;
  }
  private head(id: number, type: number): void {
    const delta = id - this.last[this.last.length - 1];
    if (delta > 0 && delta <= 15) this.out.push((delta << 4) | type);
    else {
      this.out.push(type);
      this.varint(this.zigzag(id));
    }
    this.last[this.last.length - 1] = id;
  }
  i32(id: number, v: number): this {
    this.head(id, T_I32);
    this.varint(this.zigzag(v));
    return this;
  }
  i64(id: number, v: number): this {
    this.head(id, T_I64);
    this.varint(this.zigzag(v));
    return this;
  }
  bool(id: number, v: boolean): this {
    this.head(id, v ? T_TRUE : T_FALSE);
    return this;
  }
  text(id: number, s: string): this {
    this.head(id, T_BINARY);
    const b = utf8Bytes(s);
    this.varint(b.length);
    for (let i = 0; i < b.length; i++) this.out.push(b[i]);
    return this;
  }
  begin(id?: number): this {
    if (id !== undefined) this.head(id, T_STRUCT);
    this.last.push(0);
    return this;
  }
  end(): this {
    this.out.push(0);
    this.last.pop();
    return this;
  }
  /** A list header. The caller then writes `count` elements: structs with `begin()` and `end()`, others with `item*`. */
  list(id: number, type: number, count: number): this {
    this.head(id, T_LIST);
    if (count < 15) this.out.push((count << 4) | type);
    else {
      this.out.push(0xf0 | type);
      this.varint(count);
    }
    return this;
  }
  itemI32(v: number): this {
    this.varint(this.zigzag(v));
    return this;
  }
  itemText(s: string): this {
    const b = utf8Bytes(s);
    this.varint(b.length);
    for (let i = 0; i < b.length; i++) this.out.push(b[i]);
    return this;
  }
  bytes(): Uint8Array {
    return Uint8Array.from(this.out);
  }
}

// Parquet enumerations
const TYPE_BOOLEAN = 0;
const TYPE_INT64 = 2;
const TYPE_DOUBLE = 5;
const TYPE_BYTE_ARRAY = 6;
const CONVERTED_UTF8 = 0;
const CONVERTED_TIMESTAMP_MILLIS = 9;
const ENCODING_PLAIN = 0;
const ENCODING_RLE = 3;

const physical = (k: TypedColumn['kind']) => (k === 'bool' ? TYPE_BOOLEAN : k === 'f64' ? TYPE_DOUBLE : k === 'utf8' ? TYPE_BYTE_ARRAY : TYPE_INT64);

/** The PLAIN encoding of the values that are not null. */
function plainValues(col: TypedColumn, slice: TypedColumn['values']): Uint8Array {
  const present = slice.filter((v) => v !== null);
  if (col.kind === 'bool') return packBits(present.map((v) => v === true), present.length);
  if (col.kind === 'utf8') {
    const parts: Uint8Array[] = [];
    for (const v of present) {
      const b = utf8Bytes(v as string);
      const len = new Uint8Array(4);
      new DataView(len.buffer).setInt32(0, b.length, true);
      parts.push(len, b);
    }
    return concatBytes(parts);
  }
  const out = new Uint8Array(present.length * 8);
  const dv = new DataView(out.buffer);
  present.forEach((v, i) => {
    if (col.kind === 'f64') dv.setFloat64(i * 8, v as number, true);
    else if (col.kind === 'i64') dv.setBigInt64(i * 8, v as bigint, true);
    else dv.setBigInt64(i * 8, BigInt(v as number), true);
  });
  return out;
}

/** Definition levels of an optional column: a bit-packed run of one bit each, with its length in front. */
function definitionLevels(slice: TypedColumn['values']): Uint8Array {
  const groups = (slice.length + 7) >> 3;
  const packed = packBits(slice.map((v) => v !== null), slice.length);
  // The run header is (groups << 1) | 1, as a varint
  const header: number[] = [];
  let h = (groups << 1) | 1;
  while (h > 0x7f) {
    header.push((h & 0x7f) | 0x80);
    h >>>= 7;
  }
  header.push(h);
  const body = concatBytes([Uint8Array.from(header), packed]);
  const len = new Uint8Array(4);
  new DataView(len.buffer).setInt32(0, body.length, true);
  return concatBytes([len, body]);
}

/**
 * Writes the rows as a Parquet file with PLAIN encoding and no compression, which Parquet tools such as
 * pyarrow, DuckDB and Spark read. Numbers are `DOUBLE`, big integers `INT64`, booleans `BOOLEAN`, dates
 * `TIMESTAMP(MILLIS, UTC)` and everything else `STRING`. A column with more than one kind of value is
 * written as text. A column with no missing values is `REQUIRED`, and any other is `OPTIONAL`. Group rows are left out.
 */
export function exportToParquetBytes<T = Record<string, unknown>>(rows: GridRow<T>[], columns: ColumnDef<T>[], options: ParquetExportOptions = {}): Uint8Array {
  assertOptionsObject(options, 'exportToParquetBytes(rows, columns, { rowGroupSize })');
  const groupSize = Math.max(1, Math.floor(options.rowGroupSize ?? 65536));
  const { columns: cols, rowCount } = typedColumns(rows, columns);
  const parts: Uint8Array[] = [utf8Bytes('PAR1')];
  let pos = 4;
  const push = (p: Uint8Array) => {
    parts.push(p);
    pos += p.length;
  };

  interface Chunk {
    col: TypedColumn;
    offset: number;
    values: number;
    size: number;
  }
  const groups: Array<{ chunks: Chunk[]; rows: number; bytes: number }> = [];
  for (let from = 0; from < rowCount; from += groupSize) {
    const to = Math.min(rowCount, from + groupSize);
    const chunks: Chunk[] = [];
    let bytes = 0;
    for (const col of cols) {
      const slice = col.values.slice(from, to);
      const optional = col.nullCount > 0;
      const data = concatBytes(optional ? [definitionLevels(slice), plainValues(col, slice)] : [plainValues(col, slice)]);
      const header = new Thrift()
        .begin()
        .i32(1, 0)
        .i32(2, data.length)
        .i32(3, data.length)
        .begin(5)
        .i32(1, slice.length)
        .i32(2, ENCODING_PLAIN)
        .i32(3, ENCODING_RLE)
        .i32(4, ENCODING_RLE)
        .end()
        .end()
        .bytes();
      const offset = pos;
      push(header);
      push(data);
      chunks.push({ col, offset, values: slice.length, size: header.length + data.length });
      bytes += header.length + data.length;
    }
    groups.push({ chunks, rows: to - from, bytes });
    options.onProgress?.(to, rowCount);
  }

  const meta = new Thrift().begin().i32(1, 1);
  meta.list(2, T_STRUCT, cols.length + 1);
  meta.begin().text(4, 'schema').i32(5, cols.length).end();
  for (const col of cols) {
    meta.begin().i32(1, physical(col.kind)).i32(3, col.nullCount > 0 ? 1 : 0).text(4, col.name);
    if (col.kind === 'utf8') {
      meta.i32(6, CONVERTED_UTF8);
      // LogicalType STRING
      meta.begin(10).begin(1).end().end();
    } else if (col.kind === 'ts') {
      meta.i32(6, CONVERTED_TIMESTAMP_MILLIS);
      // LogicalType TIMESTAMP, adjusted to UTC, in milliseconds
      meta.begin(10).begin(8).bool(1, true).begin(2).begin(1).end().end().end().end();
    }
    meta.end();
  }
  meta.i64(3, rowCount);
  meta.list(4, T_STRUCT, groups.length);
  for (const g of groups) {
    meta.begin();
    meta.list(1, T_STRUCT, g.chunks.length);
    for (const c of g.chunks) {
      meta.begin().i64(2, c.offset);
      meta.begin(3).i32(1, physical(c.col.kind));
      meta.list(2, T_I32, 2).itemI32(ENCODING_PLAIN).itemI32(ENCODING_RLE);
      meta.list(3, T_BINARY, 1).itemText(c.col.name);
      meta.i32(4, 0).i64(5, c.values).i64(6, c.size).i64(7, c.size).i64(9, c.offset).end();
      meta.end();
    }
    meta.i64(2, g.bytes).i64(3, g.rows).end();
  }
  meta.text(6, 'Cobalt Grid').end();
  const footer = meta.bytes();
  push(footer);
  const tail = new Uint8Array(8);
  new DataView(tail.buffer).setInt32(0, footer.length, true);
  tail.set(utf8Bytes('PAR1'), 4);
  push(tail);
  return concatBytes(parts);
}
