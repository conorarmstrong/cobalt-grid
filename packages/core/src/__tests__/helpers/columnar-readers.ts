// Readers for Arrow IPC files and Parquet files, written from the format specifications, so the
// writers can be checked by reading their output back. They read what the writers make and no more.

export type Cell = number | bigint | boolean | string | null;
export interface ReadColumn {
  name: string;
  type: string;
  nullable: boolean;
  values: Cell[];
}

const text = (b: Uint8Array) => new TextDecoder().decode(b);

// ---- Arrow ----

class Table {
  constructor(
    readonly v: DataView,
    readonly pos: number
  ) {}
  private slot(i: number): number {
    const vt = this.pos - this.v.getInt32(this.pos, true);
    const size = this.v.getUint16(vt, true);
    return 4 + i * 2 < size ? this.v.getUint16(vt + 4 + i * 2, true) : 0;
  }
  has(i: number) {
    return this.slot(i) !== 0;
  }
  i8(i: number, d = 0) {
    const s = this.slot(i);
    return s ? this.v.getInt8(this.pos + s) : d;
  }
  i16(i: number, d = 0) {
    const s = this.slot(i);
    return s ? this.v.getInt16(this.pos + s, true) : d;
  }
  i32(i: number, d = 0) {
    const s = this.slot(i);
    return s ? this.v.getInt32(this.pos + s, true) : d;
  }
  i64(i: number) {
    const s = this.slot(i);
    return s ? Number(this.v.getBigInt64(this.pos + s, true)) : 0;
  }
  private target(i: number): number {
    const at = this.pos + this.slot(i);
    return at + this.v.getUint32(at, true);
  }
  table(i: number): Table | null {
    return this.slot(i) ? new Table(this.v, this.target(i)) : null;
  }
  string(i: number): string {
    if (!this.slot(i)) return '';
    const at = this.target(i);
    const len = this.v.getUint32(at, true);
    return text(new Uint8Array(this.v.buffer, this.v.byteOffset + at + 4, len));
  }
  /** Start of the elements and the number of them */
  vector(i: number): { start: number; length: number } {
    if (!this.slot(i)) return { start: 0, length: 0 };
    const at = this.target(i);
    return { start: at + 4, length: this.v.getUint32(at, true) };
  }
  tables(i: number): Table[] {
    const { start, length } = this.vector(i);
    return Array.from({ length }, (_, k) => {
      const at = start + k * 4;
      return new Table(this.v, at + this.v.getUint32(at, true));
    });
  }
}

const root = (v: DataView, at: number) => new Table(v, at + v.getUint32(at, true));

export function readArrow(file: Uint8Array): { columns: ReadColumn[]; rows: number; batches: number } {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (text(file.subarray(0, 6)) !== 'ARROW1' || text(file.subarray(file.length - 6)) !== 'ARROW1') throw new Error('no magic');
  if (file[6] !== 0 || file[7] !== 0) throw new Error('magic not padded');
  const footerLen = v.getInt32(file.length - 10, true);
  const footer = root(v, file.length - 10 - footerLen);
  const fields = footer.table(1)!.tables(1).map((f) => {
    const t = f.table(3);
    const kind = f.i8(2);
    let type = ({ 5: 'utf8', 6: 'bool' } as Record<number, string>)[kind];
    if (kind === 2) type = `int${t!.i32(0)}`;
    if (kind === 3) type = `float${[16, 32, 64][t!.i16(0)]}`;
    if (kind === 10) type = `timestamp[${['s', 'ms', 'us', 'ns'][t!.i16(0)]},${t!.string(1)}]`;
    return { name: f.string(0), nullable: f.i8(1) === 1, type };
  });
  const blocks = footer.vector(3);
  const columns: ReadColumn[] = fields.map((f) => ({ ...f, values: [] }));
  let rows = 0;
  for (let b = 0; b < blocks.length; b++) {
    const at = blocks.start + b * 24;
    const offset = Number(v.getBigInt64(at, true));
    const meta = v.getInt32(at + 8, true);
    const body = Number(v.getBigInt64(at + 16, true));
    if (offset % 8 !== 0 || meta % 8 !== 0 || body % 8 !== 0) throw new Error('block not aligned');
    if (v.getUint32(offset, true) !== 0xffffffff) throw new Error('no continuation marker');
    const msgLen = v.getInt32(offset + 4, true);
    if (8 + msgLen !== meta) throw new Error('metadata length differs from the block');
    const msg = root(v, offset + 8);
    if (msg.i8(1) !== 3) throw new Error('not a record batch');
    if (msg.i64(3) !== body) throw new Error('body length differs from the block');
    const batch = msg.table(2)!;
    const length = batch.i64(0);
    const nodes = batch.vector(1);
    const bufs = batch.vector(2);
    const bodyAt = offset + meta;
    let bi = 0;
    const buffer = () => {
      const o = Number(v.getBigInt64(bufs.start + bi * 16, true));
      const l = Number(v.getBigInt64(bufs.start + bi * 16 + 8, true));
      bi++;
      if (o % 8 !== 0) throw new Error('buffer not aligned');
      return new Uint8Array(file.buffer, file.byteOffset + bodyAt + o, l);
    };
    columns.forEach((col, ci) => {
      const nullCount = Number(v.getBigInt64(nodes.start + ci * 16 + 8, true));
      const validity = buffer();
      const valid = (i: number) => nullCount === 0 || (validity[i >> 3] & (1 << (i & 7))) !== 0;
      if (col.type === 'utf8') {
        const offs = buffer();
        const data = buffer();
        const ov = new DataView(offs.buffer, offs.byteOffset, offs.byteLength);
        for (let i = 0; i < length; i++) col.values.push(valid(i) ? text(data.subarray(ov.getInt32(i * 4, true), ov.getInt32(i * 4 + 4, true))) : null);
      } else if (col.type === 'bool') {
        const data = buffer();
        for (let i = 0; i < length; i++) col.values.push(valid(i) ? (data[i >> 3] & (1 << (i & 7))) !== 0 : null);
      } else {
        const data = buffer();
        const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
        for (let i = 0; i < length; i++) {
          if (!valid(i)) col.values.push(null);
          else if (col.type === 'float64') col.values.push(dv.getFloat64(i * 8, true));
          else if (col.type === 'int64') col.values.push(dv.getBigInt64(i * 8, true));
          else col.values.push(Number(dv.getBigInt64(i * 8, true)));
        }
      }
    });
    rows += length;
  }
  return { columns, rows, batches: blocks.length };
}

// ---- Parquet ----

type Thrift = number | bigint | boolean | Uint8Array | Thrift[] | Map<number, Thrift>;

function readThrift(b: Uint8Array, start: number): { value: Map<number, Thrift>; end: number } {
  let p = start;
  const varint = (): bigint => {
    let r = 0n;
    let shift = 0n;
    for (;;) {
      const x = b[p++];
      r |= BigInt(x & 0x7f) << shift;
      if (!(x & 0x80)) return r;
      shift += 7n;
    }
  };
  const zig = () => {
    const n = varint();
    return n & 1n ? -((n + 1n) >> 1n) : n >> 1n;
  };
  const value = (type: number): Thrift => {
    switch (type) {
      case 1:
        return true;
      case 2:
        return false;
      case 5:
        return Number(zig());
      case 6:
        return zig();
      case 8: {
        const n = Number(varint());
        const out = b.subarray(p, p + n);
        p += n;
        return out;
      }
      case 9: {
        const h = b[p++];
        const n = h >> 4 === 15 ? Number(varint()) : h >> 4;
        return Array.from({ length: n }, () => value(h & 15));
      }
      case 12:
        return struct();
      default:
        throw new Error(`thrift type ${type}`);
    }
  };
  const struct = (): Map<number, Thrift> => {
    const m = new Map<number, Thrift>();
    let id = 0;
    for (;;) {
      const h = b[p++];
      if (h === 0) return m;
      const delta = h >> 4;
      id = delta ? id + delta : Number(zig());
      m.set(id, value(h & 15));
    }
  };
  const result = struct();
  return { value: result, end: p };
}

const str = (t: Thrift | undefined) => text(t as Uint8Array);
const get = (m: Thrift, id: number) => (m as Map<number, Thrift>).get(id);

export function readParquet(file: Uint8Array): { columns: ReadColumn[]; rows: number; groups: number; createdBy: string } {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (text(file.subarray(0, 4)) !== 'PAR1' || text(file.subarray(file.length - 4)) !== 'PAR1') throw new Error('no magic');
  const len = v.getInt32(file.length - 8, true);
  const meta = readThrift(file, file.length - 8 - len);
  if (meta.end !== file.length - 8) throw new Error('footer length is wrong');
  const schema = get(meta.value, 2) as Thrift[];
  const elements = schema.slice(1).map((e) => ({
    name: str(get(e, 4)),
    physical: get(e, 1) as number,
    optional: get(e, 3) === 1,
    converted: get(e, 6) as number | undefined,
    logical: get(e, 10) as Map<number, Thrift> | undefined,
  }));
  const typeName = (e: (typeof elements)[number]) => {
    if (e.physical === 6) return e.converted === 0 && e.logical?.has(1) ? 'string' : 'binary';
    if (e.physical === 2 && e.converted === 9) return 'timestamp-millis-utc';
    return ['boolean', 'int32', 'int64', 'int96', 'float', 'double'][e.physical];
  };
  const columns: ReadColumn[] = elements.map((e) => ({ name: e.name, type: typeName(e), nullable: e.optional, values: [] }));
  const groups = get(meta.value, 4) as Thrift[];
  for (const g of groups) {
    (get(g, 1) as Thrift[]).forEach((chunk, ci) => {
      const cm = get(chunk, 3)!;
      const offset = Number(get(cm, 9));
      if (Number(get(chunk, 2)) !== offset) throw new Error('file_offset differs from the page offset');
      const header = readThrift(file, offset);
      const dph = get(header.value, 5)!;
      const n = get(dph, 1) as number;
      if (get(dph, 2) !== 0) throw new Error('not PLAIN');
      const size = get(header.value, 2) as number;
      const data = file.subarray(header.end, header.end + size);
      if (header.end + size - offset !== Number(get(cm, 7))) throw new Error('chunk size is wrong');
      const e = elements[ci];
      let p = 0;
      const present: boolean[] = [];
      if (e.optional) {
        const dl = new DataView(data.buffer, data.byteOffset, data.byteLength).getInt32(0, true);
        let q = 4;
        const end = 4 + dl;
        while (q < end) {
          let h = 0;
          let shift = 0;
          for (;;) {
            const x = data[q++];
            h |= (x & 0x7f) << shift;
            if (!(x & 0x80)) break;
            shift += 7;
          }
          if (!(h & 1)) throw new Error('only bit-packed runs are read');
          for (let k = 0; k < (h >> 1) * 8; k++) present.push((data[q + (k >> 3)] & (1 << (k & 7))) !== 0);
          q += h >> 1;
        }
        p = end;
      } else {
        for (let k = 0; k < n; k++) present.push(true);
      }
      const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
      let seen = 0;
      for (let i = 0; i < n; i++) {
        if (!present[i]) {
          columns[ci].values.push(null);
          continue;
        }
        if (e.physical === 0) columns[ci].values.push((data[p + (seen >> 3)] & (1 << (seen & 7))) !== 0);
        else if (e.physical === 5) columns[ci].values.push(dv.getFloat64(p + seen * 8, true));
        else if (e.physical === 2) columns[ci].values.push(e.converted === 9 ? Number(dv.getBigInt64(p + seen * 8, true)) : dv.getBigInt64(p + seen * 8, true));
        else {
          const l = dv.getInt32(p, true);
          columns[ci].values.push(text(data.subarray(p + 4, p + 4 + l)));
          p += 4 + l;
        }
        seen++;
      }
    });
  }
  return { columns, rows: Number(get(meta.value, 3)), groups: groups.length, createdBy: str(get(meta.value, 6)) };
}
