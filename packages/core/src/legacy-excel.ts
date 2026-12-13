// Readers for the older Excel formats: `.xls` (BIFF8, inside an OLE compound file) and `.xlsb` (BIFF12, in a ZIP).
// They are their own entry point, `@cobalt-grid/core/legacy-excel`, so a page that does not read these files never downloads them.
import type { XlsxImportOptions, XlsxImportSheet } from './io-engine.js';
import type { ImportWarning } from './text-io.js';
import {
  isDateFormatCode,
  isDateNumFmtId,
  parseAttrs,
  readZipDirectory,
  readZipEntry,
  resolveXlsxTarget,
  serialToIso,
  shapeSheet,
} from './xlsx-read-kit.js';

/** What the readers give, as `importFromXlsx` does. */
export interface LegacyExcelResult {
  sheets: XlsxImportSheet[];
  warnings: ImportWarning[];
}

/** Options of the legacy readers. `formulas` is not read: a formula cell always gives its stored result. */
export type LegacyExcelOptions = Pick<XlsxImportOptions, 'headerRow' | 'sheet'>;

/** The largest stream the `.xls` reader will build, and the most sectors it will follow. */
const MAX_STREAM_BYTES = 256 * 1024 * 1024;
const MAX_XLSB_TOTAL_BYTES = 512 * 1024 * 1024;
/** Cells held across the sheets of one file. */
const MAX_CELLS = 25_000_000;

const ERRORS: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
const errorText = (code: number): string => ERRORS[code] ?? '#VALUE!';

/** Cells being gathered for one sheet, with the room they take counted against the file's limit. */
class Cells {
  rows: unknown[][] = [];
  width = 0;
  constructor(
    private readonly budget: { left: number },
    private readonly warn: (message: string) => void
  ) {}
  set(r: number, c: number, value: unknown): void {
    if (value === null || value === undefined) return;
    if (this.budget.left <= 0) {
      if (this.budget.left === 0) this.warn('the file has too many cells, so the rest were left out');
      this.budget.left = -1;
      return;
    }
    this.budget.left--;
    (this.rows[r] ??= [])[c] = value;
    if (c >= this.width) this.width = c + 1;
  }
  /** Every cell from A1 to the last used one, with null for the empty ones */
  matrix(): unknown[][] {
    const out: unknown[][] = [];
    for (let r = 0; r < this.rows.length; r++) {
      const row = this.rows[r] ?? [];
      const full: unknown[] = new Array<unknown>(this.width);
      for (let c = 0; c < this.width; c++) full[c] = row[c] ?? null;
      out.push(full);
    }
    return out;
  }
}

/** A number stored as an RK value: 30 bits of an integer or of a double, and a flag for hundredths. */
function rkValue(rk: number): number {
  let n: number;
  if (rk & 2) n = rk >> 2;
  else {
    const buf = new DataView(new ArrayBuffer(8));
    buf.setUint32(4, (rk & 0xfffffffc) >>> 0, true);
    n = buf.getFloat64(0, true);
  }
  return rk & 1 ? n / 100 : n;
}

const wanted = (names: string[], pick: LegacyExcelOptions['sheet']): number[] => {
  const all = names.map((_, i) => i);
  if (pick === undefined) return all;
  const found = all.filter((i) => (typeof pick === 'number' ? i === pick : names[i] === pick || names[i].toLowerCase() === String(pick).toLowerCase()));
  if (found.length === 0) {
    throw new Error(`Sheet ${JSON.stringify(pick)} not found. The workbook has ${names.length === 0 ? 'no sheets' : names.map((n) => `"${n}"`).join(', ')}`);
  }
  return found;
};

const toBytes = (input: Uint8Array | ArrayBuffer): Uint8Array => (input instanceof Uint8Array ? input : new Uint8Array(input));

// ==================== OLE COMPOUND FILE ====================

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

function isOle(b: Uint8Array): boolean {
  return b.length >= 8 && OLE_MAGIC.every((v, i) => b[i] === v);
}

/** The bytes of the named stream of a compound file, or null. */
function oleStream(bytes: Uint8Array, names: string[]): Uint8Array | null {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const shift = v.getUint16(0x1e, true);
  const miniShift = v.getUint16(0x20, true);
  if (shift < 7 || shift > 16 || miniShift > shift) throw new Error('Invalid XLS: bad sector size');
  const size = 1 << shift;
  const miniSize = 1 << miniShift;
  const sectors = Math.floor((bytes.length - 512 + size - 1) / size);
  const at = (sector: number): number => 512 + sector * size;
  const FREE = 0xfffffffe;
  // The sectors of the allocation table, from the header and from the extra table sectors
  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < v.getUint32(0x2c, true); i++) fatSectors.push(v.getUint32(0x4c + i * 4, true));
  let dif = v.getUint32(0x44, true);
  for (let n = v.getUint32(0x48, true); n > 0 && dif < FREE && at(dif) + size <= bytes.length; n--) {
    for (let i = 0; i < size / 4 - 1 && fatSectors.length < v.getUint32(0x2c, true); i++) fatSectors.push(v.getUint32(at(dif) + i * 4, true));
    dif = v.getUint32(at(dif) + size - 4, true);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    if (s >= sectors) throw new Error('Invalid XLS: bad allocation table');
    for (let i = 0; i < size / 4; i++) fat.push(v.getUint32(at(s) + i * 4, true));
  }
  const chain = (start: number, table: number[]): number[] => {
    const out: number[] = [];
    for (let s = start; s < FREE; s = table[s] ?? FREE) {
      if (out.length > table.length) throw new Error('Invalid XLS: the sectors loop');
      out.push(s);
    }
    return out;
  };
  const read = (start: number, length: number): Uint8Array => {
    if (length > MAX_STREAM_BYTES) throw new Error('Invalid XLS: a stream is too large to read');
    const out = new Uint8Array(length);
    const list = chain(start, fat);
    for (let i = 0; i < list.length && i * size < length; i++) {
      out.set(bytes.subarray(at(list[i]), at(list[i]) + size).subarray(0, Math.min(size, length - i * size)), i * size);
    }
    return out;
  };
  // The directory
  const dir = read(v.getUint32(0x30, true), chain(v.getUint32(0x30, true), fat).length * size);
  const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  const entries: Array<{ name: string; type: number; start: number; length: number }> = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nameLen = Math.max(0, Math.min(64, dv.getUint16(o + 64, true)) - 2);
    entries.push({
      name: new TextDecoder('utf-16le').decode(dir.subarray(o, o + nameLen)),
      type: dir[o + 66],
      start: dv.getUint32(o + 116, true),
      length: dv.getUint32(o + 120, true),
    });
  }
  const target = entries.find((e) => e.type === 2 && names.includes(e.name));
  if (!target) return null;
  if (target.length >= v.getUint32(0x38, true)) return read(target.start, target.length);
  // A short stream lives in the mini stream, which the root entry holds
  const root = entries.find((e) => e.type === 5);
  if (!root) throw new Error('Invalid XLS: no root entry');
  const mini = read(root.start, root.length);
  const miniFatBytes = read(v.getUint32(0x3c, true), v.getUint32(0x40, true) * size);
  const mv = new DataView(miniFatBytes.buffer, miniFatBytes.byteOffset, miniFatBytes.byteLength);
  const miniFat: number[] = [];
  for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) miniFat.push(mv.getUint32(i, true));
  const out = new Uint8Array(target.length);
  const list = chain(target.start, miniFat);
  for (let i = 0; i < list.length && i * miniSize < target.length; i++) {
    out.set(mini.subarray(list[i] * miniSize, list[i] * miniSize + miniSize).subarray(0, Math.min(miniSize, target.length - i * miniSize)), i * miniSize);
  }
  return out;
}

// ==================== BIFF8 (.xls) ====================

/** Reads fields across the pieces of a record that CONTINUE records carry on. */
class Pieces {
  #i = 0;
  #p = 0;
  constructor(private readonly parts: Uint8Array[]) {}
  get done(): boolean {
    while (this.#i < this.parts.length && this.#p >= this.parts[this.#i].length) {
      this.#i++;
      this.#p = 0;
    }
    return this.#i >= this.parts.length;
  }
  u8(): number {
    if (this.done) return 0;
    return this.parts[this.#i][this.#p++];
  }
  u16(): number {
    return this.u8() | (this.u8() << 8);
  }
  u32(): number {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number): void {
    while (n > 0 && !this.done) {
      const take = Math.min(n, this.parts[this.#i].length - this.#p);
      this.#p += take;
      n -= take;
    }
  }
  /** `count` characters. A piece that starts a new part of the text begins with a byte that says how wide its characters are. */
  chars(count: number, wide: boolean): string {
    let out = '';
    while (count > 0 && !this.done) {
      if (this.#p === 0 && this.#i > 0 && out !== '') wide = (this.parts[this.#i][this.#p++] & 1) === 1;
      const part = this.parts[this.#i];
      const fit = Math.min(count, Math.floor((part.length - this.#p) / (wide ? 2 : 1)));
      if (fit === 0) {
        this.#p = part.length;
        continue;
      }
      const chunk = part.subarray(this.#p, this.#p + fit * (wide ? 2 : 1));
      out += wide ? new TextDecoder('utf-16le').decode(chunk) : Array.from(chunk, (c) => String.fromCharCode(c)).join('');
      this.#p += chunk.length;
      count -= fit;
    }
    return out;
  }
}

function readSst(parts: Uint8Array[]): string[] {
  const r = new Pieces(parts);
  r.skip(4);
  const unique = r.u32();
  const out: string[] = [];
  for (let n = 0; n < unique && !r.done; n++) {
    const length = r.u16();
    const flags = r.u8();
    const runs = flags & 8 ? r.u16() : 0;
    const ext = flags & 4 ? r.u32() : 0;
    out.push(r.chars(length, (flags & 1) === 1));
    r.skip(runs * 4 + ext);
  }
  return out;
}

/** Reads the workbook stream of an `.xls` file. */
function readBiff8(book: Uint8Array, options: LegacyExcelOptions, warnings: ImportWarning[]): XlsxImportSheet[] {
  const v = new DataView(book.buffer, book.byteOffset, book.byteLength);
  /** The records from `at` to the end of the stream, one at a time, with the CONTINUE records after each joined to it */
  function* records(at: number): Generator<{ id: number; data: Uint8Array; parts: Uint8Array[] }> {
    let p = at;
    let pending: { id: number; parts: Uint8Array[] } | null = null;
    while (p + 4 <= book.length) {
      const id = v.getUint16(p, true);
      const length = v.getUint16(p + 2, true);
      const data = book.subarray(p + 4, Math.min(book.length, p + 4 + length));
      p += 4 + length;
      if (id === 0x3c && pending) {
        pending.parts.push(data);
        continue;
      }
      if (pending) yield { id: pending.id, data: pending.parts[0], parts: pending.parts };
      pending = { id, parts: [data] };
    }
    if (pending) yield { id: pending.id, data: pending.parts[0], parts: pending.parts };
  }
  const dv = (d: Uint8Array): DataView => new DataView(d.buffer, d.byteOffset, d.byteLength);
  const sheets: Array<{ name: string; offset: number; kind: number }> = [];
  const formats = new Map<number, string>();
  const xfFormat: number[] = [];
  let shared: string[] = [];
  let date1904 = false;
  let version = 0;
  let depth = 0;
  for (const rec of records(0)) {
    const d = dv(rec.data);
    if (rec.id === 0x809) {
      if (depth === 0) version = d.getUint16(0, true);
      depth++;
      if (version < 0x600) throw new Error('Unsupported XLS: this is an Excel 5 or 95 file. Only Excel 97 to 2003 files can be read');
    } else if (rec.id === 0x0a) {
      if (--depth <= 0) break;
    } else if (rec.id === 0x2f) throw new Error('Unsupported XLS: the file is password protected');
    else if (rec.id === 0x22) date1904 = d.getUint16(0, true) === 1;
    else if (rec.id === 0x85) {
      const flags = rec.data[7];
      const name = new Pieces([rec.data.subarray(8)]).chars(rec.data[6], (flags & 1) === 1);
      sheets.push({ name, offset: d.getUint32(0, true), kind: rec.data[5] });
    } else if (rec.id === 0x41e) {
      const r = new Pieces([rec.data.subarray(2)]);
      const length = r.u16();
      formats.set(d.getUint16(0, true), r.chars(length, (r.u8() & 1) === 1));
    } else if (rec.id === 0xe0) xfFormat.push(d.getUint16(2, true));
    else if (rec.id === 0xfc) shared = readSst(rec.parts);
  }
  const isDate = xfFormat.map((id) => {
    const code = formats.get(id);
    return code !== undefined ? isDateFormatCode(code) : isDateNumFmtId(id);
  });
  const worksheets = sheets.filter((s) => s.kind === 0);
  const budget = { left: MAX_CELLS };
  return wanted(worksheets.map((s) => s.name), options.sheet).map((i) => {
    const sheet = worksheets[i];
    const cells = new Cells(budget, (m) => warnings.push({ message: `Sheet "${sheet.name}": ${m}` }));
    const number = (r: number, c: number, xf: number, n: number): void => cells.set(r, c, isDate[xf] ? serialToIso(n, date1904) : n);
    let last: { r: number; c: number } | null = null;
    let level = 0;
    for (const rec of records(sheet.offset)) {
      const d = dv(rec.data);
      if (rec.id === 0x809) level++;
      else if (rec.id === 0x0a) {
        if (--level <= 0) break;
      } else if (level === 1) {
        const r = rec.data.length >= 6 ? d.getUint16(0, true) : 0;
        const c = rec.data.length >= 6 ? d.getUint16(2, true) : 0;
        const xf = rec.data.length >= 6 ? d.getUint16(4, true) : 0;
        if (rec.id === 0x203) number(r, c, xf, d.getFloat64(6, true));
        else if (rec.id === 0x27e) number(r, c, xf, rkValue(d.getUint32(6, true)));
        else if (rec.id === 0xbd) {
          // Several numbers in a row: a first column, then a style and an RK value for each, then the last column
          for (let o = 4, col = c; o + 6 <= rec.data.length - 2; o += 6, col++) number(r, col, d.getUint16(o, true), rkValue(d.getUint32(o + 2, true)));
        } else if (rec.id === 0xfd) cells.set(r, c, shared[d.getUint32(6, true)] ?? null);
        else if (rec.id === 0x204) {
          const r2 = new Pieces(rec.parts.map((p, n) => (n === 0 ? p.subarray(6) : p)));
          const length = r2.u16();
          cells.set(r, c, r2.chars(length, (r2.u8() & 1) === 1));
        } else if (rec.id === 0x205) cells.set(r, c, rec.data[7] ? errorText(rec.data[6]) : rec.data[6] !== 0);
        else if (rec.id === 0x06) {
          // The result: a number, unless its last two bytes are 0xFFFF, when the first says what it is
          if (d.getUint16(12, true) !== 0xffff) number(r, c, xf, d.getFloat64(6, true));
          else if (rec.data[6] === 0) last = { r, c };
          else if (rec.data[6] === 1) cells.set(r, c, rec.data[8] !== 0);
          else if (rec.data[6] === 2) cells.set(r, c, errorText(rec.data[8]));
        } else if (rec.id === 0x207 && last) {
          const r2 = new Pieces(rec.parts);
          const length = r2.u16();
          cells.set(last.r, last.c, r2.chars(length, (r2.u8() & 1) === 1));
          last = null;
        }
      }
    }
    return shapeSheet(sheet.name, cells.matrix(), options.headerRow ?? true);
  });
}

/**
 * Reads an `.xls` workbook, the Excel 97 to 2003 binary format. Gives each sheet as `importFromXlsx` does, with
 * cell values, text, numbers, booleans and dates. Dates are told by their number format, as in an `.xlsx` file.
 * A formula cell gives its stored result. It does not read styles, merged cells, notes, pictures or charts.
 * Rejects a file that is password protected, or from Excel 5 or 95.
 */
export async function importFromXls(input: Uint8Array | ArrayBuffer, options: LegacyExcelOptions = {}): Promise<LegacyExcelResult> {
  const bytes = toBytes(input);
  if (!isOle(bytes)) throw new Error('Invalid XLS: not an Excel 97 to 2003 file');
  const book = oleStream(bytes, ['Workbook', 'Book']);
  if (!book) throw new Error('Invalid XLS: the file holds no workbook');
  const warnings: ImportWarning[] = [];
  return { sheets: readBiff8(book, options, warnings), warnings };
}

// ==================== BIFF12 (.xlsb) ====================

interface Biff12Record {
  id: number;
  data: Uint8Array;
}

function* biff12(bytes: Uint8Array): Generator<Biff12Record> {
  let p = 0;
  while (p < bytes.length) {
    let id = bytes[p++];
    if (id & 0x80 && p < bytes.length) id = (id & 0x7f) | ((bytes[p++] & 0x7f) << 7);
    let size = 0;
    for (let shift = 0, n = 0; n < 4 && p < bytes.length; n++, shift += 7) {
      const b = bytes[p++];
      size |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
    }
    yield { id, data: bytes.subarray(p, Math.min(bytes.length, p + size)) };
    p += size;
  }
}

/** A string of 32-bit length and UTF-16 text, at `at`, and the byte after it */
function wide(d: Uint8Array, at: number): { text: string; end: number } {
  const length = new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(at, true);
  const end = Math.min(d.length, at + 4 + length * 2);
  return { text: new TextDecoder('utf-16le').decode(d.subarray(at + 4, end)), end };
}

/**
 * Reads an `.xlsb` workbook, the Excel binary format that sits in a ZIP. Gives each sheet as `importFromXlsx`
 * does, with cell values, text, numbers, booleans and dates. A formula cell gives its stored result. It does
 * not read styles, merged cells, notes, pictures or charts. Needs `DecompressionStream` for deflated entries.
 */
export async function importFromXlsb(input: Uint8Array | ArrayBuffer, options: LegacyExcelOptions = {}): Promise<LegacyExcelResult> {
  const bytes = toBytes(input);
  const entries = readZipDirectory(bytes);
  const budget = { left: MAX_XLSB_TOTAL_BYTES };
  const part = (name: string) => readZipEntry(bytes, entries, name, budget);
  const book = await part('xl/workbook.bin');
  if (!book) throw new Error('Invalid XLSB: xl/workbook.bin is missing');
  const rels = new Map<string, string>();
  const relsXml = await part('xl/_rels/workbook.bin.rels');
  for (const m of new TextDecoder().decode(relsXml ?? new Uint8Array()).matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    const a = parseAttrs(m[1]);
    if (a.Id && a.Target) rels.set(a.Id, a.Target);
  }
  let date1904 = false;
  const declared: Array<{ name: string; path: string }> = [];
  for (const rec of biff12(book)) {
    if (rec.id === 0x99) date1904 = (rec.data[0] & 1) === 1;
    else if (rec.id === 0x9c) {
      const rid = wide(rec.data, 8);
      const name = wide(rec.data, rid.end).text;
      declared.push({ name, path: resolveXlsxTarget(rels.get(rid.text) ?? `worksheets/sheet${declared.length + 1}.bin`) });
    }
  }
  const warnings: ImportWarning[] = [];
  const shared: string[] = [];
  const sst = await part('xl/sharedStrings.bin');
  if (sst) for (const rec of biff12(sst)) if (rec.id === 0x13) shared.push(wide(rec.data, 1).text);
  const formats = new Map<number, string>();
  const xfFormat: number[] = [];
  const styles = await part('xl/styles.bin');
  if (styles) {
    let inXfs = false;
    for (const rec of biff12(styles)) {
      if (rec.id === 0x2c) formats.set(rec.data[0] | (rec.data[1] << 8), wide(rec.data, 2).text);
      else if (rec.id === 0x269) inXfs = true;
      else if (rec.id === 0x26a) inXfs = false;
      else if (rec.id === 0x2f && inXfs) xfFormat.push(rec.data[2] | (rec.data[3] << 8));
    }
  }
  const isDate = xfFormat.map((id) => {
    const code = formats.get(id);
    return code !== undefined ? isDateFormatCode(code) : isDateNumFmtId(id);
  });
  const cellBudget = { left: MAX_CELLS };
  const sheets: XlsxImportSheet[] = [];
  for (const i of wanted(declared.map((s) => s.name), options.sheet)) {
    const { name, path } = declared[i];
    const data = await part(path);
    if (!data) warnings.push({ message: `Sheet "${name}": its part ${path} is missing from the file, so the sheet was read as empty` });
    const cells = new Cells(cellBudget, (m) => warnings.push({ message: `Sheet "${name}": ${m}` }));
    let row = 0;
    for (const rec of data ? biff12(data) : []) {
      const d = new DataView(rec.data.buffer, rec.data.byteOffset, rec.data.byteLength);
      if (rec.id === 0) row = d.getUint32(0, true);
      else if (rec.id >= 1 && rec.id <= 11 && rec.data.length >= 8) {
        const col = d.getUint32(0, true);
        const xf = rec.data[4] | (rec.data[5] << 8) | (rec.data[6] << 16);
        const num = (n: number): void => cells.set(row, col, isDate[xf] ? serialToIso(n, date1904) : n);
        if (rec.id === 2) num(rkValue(d.getUint32(8, true)));
        else if (rec.id === 3 || rec.id === 0x0b) cells.set(row, col, errorText(rec.data[8]));
        else if (rec.id === 4 || rec.id === 0x0a) cells.set(row, col, rec.data[8] !== 0);
        else if (rec.id === 5 || rec.id === 9) num(d.getFloat64(8, true));
        else if (rec.id === 6 || rec.id === 8) cells.set(row, col, wide(rec.data, 8).text);
        else if (rec.id === 7) cells.set(row, col, shared[d.getUint32(8, true)] ?? null);
      }
    }
    sheets.push(shapeSheet(name, cells.matrix(), options.headerRow ?? true));
  }
  return { sheets, warnings };
}

/**
 * Reads an Excel file of any kind it knows: `.xlsx` (read by `importFromXlsx`), `.xls` and `.xlsb`. It looks at the
 * bytes and not the file name.
 */
export async function importFromExcelFile(input: Uint8Array | ArrayBuffer, options: LegacyExcelOptions = {}): Promise<LegacyExcelResult> {
  const bytes = toBytes(input);
  if (isOle(bytes)) return importFromXls(bytes, options);
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && readZipDirectory(bytes).has('xl/workbook.bin')) return importFromXlsb(bytes, options);
  const { importFromXlsx } = await import('./io-engine.js');
  return importFromXlsx(bytes, options);
}
