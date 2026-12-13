// Arrow IPC file writer. No dependencies. The metadata is FlatBuffers, built by the small builder below.
import { assertOptionsObject } from './internal/options-guard.js';
import { concatBytes, packBits, typedColumns, utf8Bytes, type TypedColumn } from './columnar-table.js';
import type { ColumnDef, GridRow } from './types.js';

export interface ArrowExportOptions {
  /** Rows in each record batch. Default 65536. */
  batchSize?: number;
  /** Called after each record batch with the rows written and the total. */
  onProgress?: (done: number, total: number) => void;
}

/** The FlatBuffers builder. It writes from the end of the buffer towards the start, as the format does. */
class Flat {
  private bytes = new Uint8Array(1024);
  private view = new DataView(this.bytes.buffer);
  private space = 1024;
  private minAlign = 1;
  private slots: number[] = [];
  private objectStart = 0;

  offset(): number {
    return this.bytes.length - this.space;
  }
  private grow(): void {
    const old = this.bytes;
    const next = new Uint8Array(old.length * 2);
    next.set(old, next.length - old.length);
    this.bytes = next;
    this.view = new DataView(next.buffer);
    this.space += old.length;
  }
  pad(n: number): void {
    for (let i = 0; i < n; i++) this.bytes[--this.space] = 0;
  }
  prep(size: number, extra: number): void {
    if (size > this.minAlign) this.minAlign = size;
    const align = (~(this.offset() + extra) + 1) & (size - 1);
    while (this.space < align + size + extra) this.grow();
    this.pad(align);
  }
  i8(v: number): void {
    this.prep(1, 0);
    this.bytes[--this.space] = v & 0xff;
  }
  i16(v: number): void {
    this.prep(2, 0);
    this.space -= 2;
    this.view.setInt16(this.space, v, true);
  }
  i32(v: number): void {
    this.prep(4, 0);
    this.space -= 4;
    this.view.setInt32(this.space, v, true);
  }
  i64(v: number): void {
    this.prep(8, 0);
    this.space -= 8;
    this.view.setBigInt64(this.space, BigInt(v), true);
  }
  /** A reference to something written earlier. */
  ref(target: number): void {
    this.prep(4, 0);
    this.i32(this.offset() - target + 4);
  }
  start(fields: number): void {
    this.slots = new Array<number>(fields).fill(0);
    this.objectStart = this.offset();
  }
  private slot(i: number): void {
    this.slots[i] = this.offset();
  }
  fieldI8(i: number, v: number, dflt = 0): void {
    if (v !== dflt) {
      this.i8(v);
      this.slot(i);
    }
  }
  fieldI16(i: number, v: number, dflt = 0): void {
    if (v !== dflt) {
      this.i16(v);
      this.slot(i);
    }
  }
  fieldI32(i: number, v: number, dflt = 0): void {
    if (v !== dflt) {
      this.i32(v);
      this.slot(i);
    }
  }
  fieldI64(i: number, v: number): void {
    if (v !== 0) {
      this.i64(v);
      this.slot(i);
    }
  }
  fieldRef(i: number, target: number): void {
    if (target !== 0) {
      this.ref(target);
      this.slot(i);
    }
  }
  end(): number {
    this.i32(0);
    const at = this.offset();
    let n = this.slots.length - 1;
    while (n >= 0 && this.slots[n] === 0) n--;
    for (let i = n; i >= 0; i--) this.i16(this.slots[i] !== 0 ? at - this.slots[i] : 0);
    this.i16(at - this.objectStart);
    this.i16((n + 3) * 2);
    this.view.setInt32(this.bytes.length - at, this.offset() - at, true);
    return at;
  }
  string(s: string): number {
    const b = utf8Bytes(s);
    this.i8(0);
    this.prep(4, b.length);
    this.space -= b.length;
    this.bytes.set(b, this.space);
    this.i32(b.length);
    return this.offset();
  }
  refVector(targets: number[]): number {
    this.prep(4, targets.length * 4);
    for (let i = targets.length - 1; i >= 0; i--) this.ref(targets[i]);
    this.i32(targets.length);
    return this.offset();
  }
  /** A vector of structs of two 64-bit numbers each, such as a buffer or a field node. */
  pairVector(pairs: Array<[number, number]>): number {
    this.prep(8, pairs.length * 16);
    for (let i = pairs.length - 1; i >= 0; i--) {
      this.prep(8, 16);
      this.i64(pairs[i][1]);
      this.i64(pairs[i][0]);
    }
    this.i32(pairs.length);
    return this.offset();
  }
  /** A vector of blocks: an offset, a metadata length and a body length. */
  blockVector(blocks: Array<{ offset: number; meta: number; body: number }>): number {
    this.prep(8, blocks.length * 24);
    for (let i = blocks.length - 1; i >= 0; i--) {
      this.prep(8, 24);
      this.i64(blocks[i].body);
      this.pad(4);
      this.i32(blocks[i].meta);
      this.i64(blocks[i].offset);
    }
    this.i32(blocks.length);
    return this.offset();
  }
  finish(root: number): Uint8Array {
    this.prep(Math.max(this.minAlign, 8), 4);
    this.ref(root);
    return this.bytes.slice(this.space);
  }
}

// Arrow's enumerations for what the schema needs
const TYPE_INT = 2;
const TYPE_FLOAT = 3;
const TYPE_UTF8 = 5;
const TYPE_BOOL = 6;
const TYPE_TIMESTAMP = 10;
const HEADER_SCHEMA = 1;
const HEADER_BATCH = 3;
const VERSION_V5 = 4;

function fieldOf(b: Flat, col: TypedColumn): number {
  let type: number;
  let kind: number;
  if (col.kind === 'f64') {
    b.start(1);
    b.fieldI16(0, 2);
    type = b.end();
    kind = TYPE_FLOAT;
  } else if (col.kind === 'i64') {
    b.start(2);
    b.fieldI8(1, 1);
    b.fieldI32(0, 64);
    type = b.end();
    kind = TYPE_INT;
  } else if (col.kind === 'ts') {
    const zone = b.string('UTC');
    b.start(2);
    b.fieldRef(1, zone);
    b.fieldI16(0, 1);
    type = b.end();
    kind = TYPE_TIMESTAMP;
  } else {
    b.start(0);
    type = b.end();
    kind = col.kind === 'bool' ? TYPE_BOOL : TYPE_UTF8;
  }
  const name = b.string(col.name);
  const children = b.refVector([]);
  b.start(7);
  b.fieldRef(5, children);
  b.fieldRef(3, type);
  b.fieldI8(2, kind);
  b.fieldI8(1, 1);
  b.fieldRef(0, name);
  return b.end();
}

function schemaOf(b: Flat, cols: TypedColumn[]): number {
  const fields = b.refVector(cols.map((c) => fieldOf(b, c)));
  b.start(4);
  b.fieldRef(1, fields);
  return b.end();
}

/** A message in the stream: the continuation marker, the metadata length, the metadata and the body, in 8-byte units. */
function messageOf(header: number, build: (b: Flat) => number, bodyLength: number): Uint8Array {
  const b = new Flat();
  const h = build(b);
  b.start(5);
  b.fieldI64(3, bodyLength);
  b.fieldRef(2, h);
  b.fieldI8(1, header);
  b.fieldI16(0, VERSION_V5);
  const meta = b.finish(b.end());
  const head = new Uint8Array(8);
  const v = new DataView(head.buffer);
  v.setUint32(0, 0xffffffff, true);
  v.setInt32(4, meta.length, true);
  return concatBytes([head, meta]);
}

function align8(n: number): number {
  return (n + 7) & ~7;
}

/** The buffers of one column over rows `from` to `to`, and the number of nulls in them. */
function columnBuffers(col: TypedColumn, from: number, to: number): { buffers: Uint8Array[]; nulls: number } {
  const n = to - from;
  const slice = col.values.slice(from, to);
  const nulls = slice.reduce<number>((a, v) => a + (v === null ? 1 : 0), 0);
  const validity = nulls > 0 ? packBits(slice.map((v) => v !== null), n) : new Uint8Array(0);
  if (col.kind === 'bool') return { buffers: [validity, packBits(slice.map((v) => v === true), n)], nulls };
  if (col.kind === 'utf8') {
    const offsets = new Uint8Array((n + 1) * 4);
    const ov = new DataView(offsets.buffer);
    const parts: Uint8Array[] = [];
    let pos = 0;
    slice.forEach((v, i) => {
      if (v !== null) {
        const bytes = utf8Bytes(v as string);
        parts.push(bytes);
        pos += bytes.length;
        if (pos > 0x7fffffff) throw new Error('exportToArrowBytes: a record batch holds more than 2 GiB of text, use a smaller batchSize');
      }
      ov.setInt32((i + 1) * 4, pos, true);
    });
    return { buffers: [validity, offsets, concatBytes(parts)], nulls };
  }
  const data = new Uint8Array(n * 8);
  const dv = new DataView(data.buffer);
  slice.forEach((v, i) => {
    if (v === null) return;
    if (col.kind === 'i64') dv.setBigInt64(i * 8, v as bigint, true);
    else if (col.kind === 'ts') dv.setBigInt64(i * 8, BigInt(v as number), true);
    else dv.setFloat64(i * 8, v as number, true);
  });
  return { buffers: [validity, data], nulls };
}

/**
 * Writes the rows as an Arrow IPC file, which Arrow tools such as pyarrow, DuckDB and Polars read.
 * Numbers are `float64`, big integers `int64`, booleans `bool`, dates `timestamp[ms, UTC]` and
 * everything else `utf8`. A column with more than one kind of value is written as text.
 * Group rows are left out.
 */
export function exportToArrowBytes<T = Record<string, unknown>>(rows: GridRow<T>[], columns: ColumnDef<T>[], options: ArrowExportOptions = {}): Uint8Array {
  assertOptionsObject(options, 'exportToArrowBytes(rows, columns, { batchSize })');
  const batchSize = Math.max(1, Math.floor(options.batchSize ?? 65536));
  const { columns: cols, rowCount } = typedColumns(rows, columns);
  const magic = utf8Bytes('ARROW1\0\0');
  const parts: Uint8Array[] = [magic];
  let pos = magic.length;
  const blocks: Array<{ offset: number; meta: number; body: number }> = [];
  const push = (p: Uint8Array) => {
    parts.push(p);
    pos += p.length;
  };

  const schemaMsg = messageOf(HEADER_SCHEMA, (b) => schemaOf(b, cols), 0);
  push(schemaMsg);

  for (let from = 0; from < rowCount || (rowCount === 0 && from === 0); from += batchSize) {
    const to = Math.min(rowCount, from + batchSize);
    const nodes: Array<[number, number]> = [];
    const spans: Array<[number, number]> = [];
    const body: Uint8Array[] = [];
    let at = 0;
    for (const col of cols) {
      const { buffers, nulls } = columnBuffers(col, from, to);
      nodes.push([to - from, nulls]);
      for (const buf of buffers) {
        spans.push([at, buf.length]);
        const padded = new Uint8Array(align8(buf.length));
        padded.set(buf);
        body.push(padded);
        at += padded.length;
      }
    }
    const msg = messageOf(
      HEADER_BATCH,
      (b) => {
        const bufs = b.pairVector(spans);
        const nodeVec = b.pairVector(nodes);
        b.start(5);
        b.fieldRef(2, bufs);
        b.fieldRef(1, nodeVec);
        b.fieldI64(0, to - from);
        return b.end();
      },
      at
    );
    blocks.push({ offset: pos, meta: msg.length, body: at });
    push(msg);
    for (const p of body) push(p);
    options.onProgress?.(to, rowCount);
    if (rowCount === 0) break;
  }
  // The end of the stream, then the footer that repeats the schema and where each batch is
  push(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0]));
  const f = new Flat();
  const schema = schemaOf(f, cols);
  const batches = f.blockVector(blocks);
  const dicts = f.blockVector([]);
  f.start(5);
  f.fieldRef(3, batches);
  f.fieldRef(2, dicts);
  f.fieldRef(1, schema);
  f.fieldI16(0, VERSION_V5);
  const footer = f.finish(f.end());
  push(footer);
  const tail = new Uint8Array(10);
  new DataView(tail.buffer).setInt32(0, footer.length, true);
  tail.set(utf8Bytes('ARROW1'), 4);
  push(tail);
  return concatBytes(parts);
}
