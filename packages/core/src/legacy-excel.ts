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

/**
 * Options of the legacy readers. A formula cell gives its stored result, or with `formulas: 'text'` its formula as
 * text, such as `=SUM(A1:A3)`, when the formula uses only the tokens and functions the readers know. A formula that
 * does not keeps its stored result, and a warning says how many did.
 */
export type LegacyExcelOptions = Pick<XlsxImportOptions, 'headerRow' | 'sheet' | 'formulas'>;

/** The largest stream the `.xls` reader will build, and the most sectors it will follow. */
const MAX_STREAM_BYTES = 256 * 1024 * 1024;
const MAX_XLSB_TOTAL_BYTES = 512 * 1024 * 1024;
/** Cells held across the sheets of one file. */
const MAX_CELLS = 25_000_000;
/** The sheet grid of Excel: 1048576 rows by 16384 columns. */
const MAX_ROWS = 1_048_576;
const MAX_COLS = 16_384;

const ERRORS: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A' };
const errorText = (code: number): string => ERRORS[code] ?? '#VALUE!';


// ==================== FORMULA TOKENS ====================

/** The functions of the function table of BIFF, by index, with the number of arguments of those that always take the same number. */
const FUNCTIONS: Record<number, [name: string, args?: number]> = {
  0: ['COUNT'], 1: ['IF'], 2: ['ISNA', 1], 3: ['ISERROR', 1], 4: ['SUM'], 5: ['AVERAGE'], 6: ['MIN'], 7: ['MAX'], 8: ['ROW'], 9: ['COLUMN'], 10: ['NA', 0],
  15: ['SIN', 1], 16: ['COS', 1], 17: ['TAN', 1], 18: ['ATAN', 1], 19: ['PI', 0], 20: ['SQRT', 1], 21: ['EXP', 1], 22: ['LN', 1], 23: ['LOG10', 1],
  24: ['ABS', 1], 25: ['INT', 1], 26: ['SIGN', 1], 27: ['ROUND', 2], 28: ['LOOKUP'], 29: ['INDEX'], 30: ['REPT', 2], 31: ['MID', 3], 32: ['LEN', 1],
  33: ['VALUE', 1], 34: ['TRUE', 0], 35: ['FALSE', 0], 36: ['AND'], 37: ['OR'], 38: ['NOT', 1], 39: ['MOD', 2], 48: ['TEXT', 2], 63: ['RAND', 0],
  64: ['MATCH'], 65: ['DATE', 3], 66: ['TIME', 3], 67: ['DAY', 1], 68: ['MONTH', 1], 69: ['YEAR', 1], 70: ['WEEKDAY'], 71: ['HOUR', 1], 72: ['MINUTE', 1],
  73: ['SECOND', 1], 74: ['NOW', 0], 82: ['SEARCH'], 97: ['ATAN2', 2], 98: ['ASIN', 1], 99: ['ACOS', 1], 100: ['CHOOSE'], 101: ['HLOOKUP'], 102: ['VLOOKUP'],
  109: ['LOG'], 111: ['CHAR', 1], 112: ['LOWER', 1], 113: ['UPPER', 1], 114: ['PROPER', 1], 115: ['LEFT'], 116: ['RIGHT'], 117: ['EXACT', 2], 118: ['TRIM', 1],
  119: ['REPLACE', 4], 120: ['SUBSTITUTE'], 121: ['CODE', 1], 124: ['FIND'], 126: ['ISERR', 1], 127: ['ISTEXT', 1], 128: ['ISNUMBER', 1], 129: ['ISBLANK', 1],
  169: ['COUNTA'], 183: ['PRODUCT'], 184: ['FACT', 1], 197: ['TRUNC'], 212: ['ROUNDUP', 2], 213: ['ROUNDDOWN', 2], 221: ['TODAY', 0], 227: ['MEDIAN'],
  228: ['SUMPRODUCT'], 345: ['SUMIF'], 346: ['COUNTIF', 2], 347: ['COUNTBLANK', 1],
};
const BINARY: Record<number, string> = { 3: '+', 4: '-', 5: '*', 6: '/', 7: '^', 8: '&', 9: '<', 10: '<=', 11: '=', 12: '>=', 13: '>', 14: '<>', 15: ' ', 16: ',', 17: ':' };
const colName = (c: number): string => {
  let out = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
};
const cellRef = (row: number, col: number, relRow: boolean, relCol: boolean): string => `${relCol ? '' : '$'}${colName(col)}${relRow ? '' : '$'}${row + 1}`;

/**
 * Turns the tokens of a formula into its text. `wide` is the BIFF12 layout of references (32-bit rows) and strings
 * (16-bit lengths, UTF-16). `at` is the cell of the formula, which a shared formula's relative references count from.
 * Returns null for a token it does not know, such as a name, a reference to another sheet or an array, or a function
 * that is not in the table: the formula is then not read.
 */
function formulaText(t: Uint8Array, wide: boolean, at?: { r: number; c: number }): string | null {
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const stack: string[] = [];
  let p = 0;
  const ref = (rel: boolean): string | null => {
    // A shared formula keeps relative references as offsets from its cell
    let row: number;
    let colWord: number;
    if (wide) {
      row = d.getUint32(p, true);
      colWord = d.getUint16(p + 4, true);
      p += 6;
    } else {
      row = d.getUint16(p, true);
      colWord = d.getUint16(p + 2, true);
      p += 4;
    }
    const relRow = (colWord & 0x8000) !== 0;
    const relCol = (colWord & 0x4000) !== 0;
    if (!rel) return cellRef(row, colWord & 0x3fff, relRow, relCol);
    if (!at) return null;
    const r = relRow ? at.r + (wide ? (row | 0) : (row << 16) >> 16) : row;
    const c = relCol ? at.c + (((colWord & 0xff) << 24) >> 24) : colWord & 0xff;
    return r < 0 || c < 0 ? null : cellRef(r, c, relRow, relCol);
  };
  const area = (rel: boolean): string | null => {
    let r1: number, r2: number, w1: number, w2: number;
    if (wide) {
      [r1, r2, w1, w2] = [d.getUint32(p, true), d.getUint32(p + 4, true), d.getUint16(p + 8, true), d.getUint16(p + 10, true)];
      p += 12;
    } else {
      [r1, r2, w1, w2] = [d.getUint16(p, true), d.getUint16(p + 2, true), d.getUint16(p + 4, true), d.getUint16(p + 6, true)];
      p += 8;
    }
    const one = (row: number, word: number): string | null => {
      const relRow = (word & 0x8000) !== 0;
      const relCol = (word & 0x4000) !== 0;
      if (!rel) return cellRef(row, word & 0x3fff, relRow, relCol);
      if (!at) return null;
      const r = relRow ? at.r + (wide ? (row | 0) : (row << 16) >> 16) : row;
      const c = relCol ? at.c + (((word & 0xff) << 24) >> 24) : word & 0xff;
      return r < 0 || c < 0 ? null : cellRef(r, c, relRow, relCol);
    };
    const [a, b] = [one(r1, w1), one(r2, w2)];
    return a === null || b === null ? null : `${a}:${b}`;
  };
  try {
    while (p < t.length) {
      const id = t[p++];
      const type = id >= 0x20 ? (id & 0x1f) | 0x20 : id;
      if (id === 0x1e) {
        stack.push(String(d.getUint16(p, true)));
        p += 2;
      } else if (id === 0x1f) {
        stack.push(String(d.getFloat64(p, true)));
        p += 8;
      } else if (id === 0x1d) stack.push(t[p++] ? 'TRUE' : 'FALSE');
      else if (id === 0x1c) stack.push(errorText(t[p++]));
      else if (id === 0x16) stack.push('');
      else if (id === 0x17) {
        let text: string;
        if (wide) {
          const n = d.getUint16(p, true);
          text = new TextDecoder('utf-16le').decode(t.subarray(p + 2, p + 2 + n * 2));
          p += 2 + n * 2;
        } else {
          const n = t[p];
          const two = (t[p + 1] & 1) === 1;
          text = two ? new TextDecoder('utf-16le').decode(t.subarray(p + 2, p + 2 + n * 2)) : String.fromCharCode(...t.subarray(p + 2, p + 2 + n));
          p += 2 + (two ? n * 2 : n);
        }
        stack.push(`"${text.replace(/"/g, '""')}"`);
      } else if (id === 0x15) stack.push(`(${stack.pop()})`);
      else if (id === 0x12) stack.push(`+${stack.pop()}`);
      else if (id === 0x13) stack.push(`-${stack.pop()}`);
      else if (id === 0x14) stack.push(`${stack.pop()}%`);
      else if (BINARY[id]) {
        const b = stack.pop();
        const a = stack.pop();
        if (a === undefined || b === undefined) return null;
        stack.push(`${a}${BINARY[id]}${b}`);
      } else if (id === 0x24 || id === 0x44 || id === 0x64) {
        const r = ref(false);
        if (r === null) return null;
        stack.push(r);
      } else if (id === 0x25 || id === 0x45 || id === 0x65) {
        const r = area(false);
        if (r === null) return null;
        stack.push(r);
      } else if (id === 0x2c || id === 0x4c || id === 0x6c) {
        const r = ref(true);
        if (r === null) return null;
        stack.push(r);
      } else if (id === 0x2d || id === 0x4d || id === 0x6d) {
        const r = area(true);
        if (r === null) return null;
        stack.push(r);
      } else if (type === 0x21 || type === 0x22) {
        // A function of fixed argument count, or of a count the token gives
        const var_ = type === 0x22;
        const argc = var_ ? t[p++] & 0x7f : -1;
        const index = d.getUint16(p, true) & 0x7fff;
        p += 2;
        const f = FUNCTIONS[index];
        if (!f) return null;
        const n = var_ ? argc : f[1];
        if (n === undefined || stack.length < n) return null;
        const args = n === 0 ? [] : stack.splice(stack.length - n, n);
        stack.push(`${f[0]}(${args.join(',')})`);
      } else if (id === 0x19) {
        // A hint for the calculation, except the one that sums the cell range before it
        const kind = t[p];
        if (kind === 0x10) {
          p += 3;
          stack.push(`SUM(${stack.pop()})`);
        } else if (kind === 0x04) p += 3 + (d.getUint16(p + 1, true) + 1) * 2;
        else p += 3;
      } else if (id === 0x29 || id === 0x49 || id === 0x69) p += 2;
      else return null;
    }
  } catch {
    return null;
  }
  return stack.length === 1 ? stack[0] : null;
}

/** Cells being gathered for one sheet, with the room they take counted against the file's limit. */
class Cells {
  rows: unknown[][] = [];
  width = 0;
  private outside = false;
  constructor(
    private readonly budget: { left: number },
    private readonly warn: (message: string) => void
  ) {}
  set(r: number, c: number, value: unknown): void {
    if (value === null || value === undefined) return;
    if (r >= MAX_ROWS || c >= MAX_COLS) {
      if (!this.outside) this.warn('a cell lies outside the sheet grid, so it was left out');
      this.outside = true;
      return;
    }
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
    if (this.rows.length * this.width > MAX_CELLS) {
      this.warn('the used area is too large to read as a block, so the sheet was read as empty');
      return out;
    }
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
  const fatCount = v.getUint32(0x2c, true);
  let dif = v.getUint32(0x44, true);
  const seenDif = new Set<number>();
  for (let n = v.getUint32(0x48, true); n > 0 && dif < FREE && at(dif) + size <= bytes.length && fatSectors.length < fatCount; n--) {
    if (seenDif.has(dif)) throw new Error('Invalid XLS: the allocation table sectors loop');
    seenDif.add(dif);
    for (let i = 0; i < size / 4 - 1 && fatSectors.length < fatCount; i++) fatSectors.push(v.getUint32(at(dif) + i * 4, true));
    dif = v.getUint32(at(dif) + size - 4, true);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    if (s >= sectors || at(s) + size > bytes.length) throw new Error('Invalid XLS: bad allocation table');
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
    const list = chain(start, fat);
    length = Math.min(length, list.length * size);
    if (length > MAX_STREAM_BYTES) throw new Error('Invalid XLS: a stream is too large to read');
    const out = new Uint8Array(length);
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
  const list = chain(target.start, miniFat);
  const out = new Uint8Array(Math.min(target.length, list.length * miniSize));
  for (let i = 0; i < list.length && i * miniSize < out.length; i++) {
    out.set(mini.subarray(list[i] * miniSize, list[i] * miniSize + miniSize).subarray(0, Math.min(miniSize, out.length - i * miniSize)), i * miniSize);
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
    // Formulas read as text, set once the sheet is read because a string result and a shared formula come after the cell
    const asText = options.formulas === 'text';
    const formulaCells: Array<{ r: number; c: number; tokens: Uint8Array }> = [];
    const sharedTokens = new Map<string, Uint8Array>();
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
        else if (rec.id === 0x4bc) sharedTokens.set(`${d.getUint16(0, true)}:${rec.data[4]}`, rec.data.subarray(10, 10 + d.getUint16(8, true)));
        else if (rec.id === 0x06) {
          if (asText) formulaCells.push({ r, c, tokens: rec.data.subarray(22, 22 + d.getUint16(20, true)) });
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
    if (asText) {
      let missed = 0;
      for (const f of formulaCells) {
        const exp = f.tokens[0] === 0x01 && f.tokens.length >= 5;
        const tokens = exp ? sharedTokens.get(`${(f.tokens[1] | (f.tokens[2] << 8)).toString()}:${f.tokens[3] | (f.tokens[4] << 8)}`) : f.tokens;
        const text = tokens ? formulaText(tokens, false, exp ? { r: f.r, c: f.c } : undefined) : null;
        if (text === null) missed++;
        else (cells.rows[f.r] ??= [])[f.c] = `=${text}`;
      }
      if (missed > 0) warnings.push({ message: `Sheet "${sheet.name}": ${missed} formulas use something that is not read as text, so they give their stored results` });
    }
    return shapeSheet(sheet.name, cells.matrix(), options.headerRow ?? true);
  });
}

/**
 * Reads an `.xls` workbook, the Excel 97 to 2003 binary format. Gives each sheet as `importFromXlsx` does, with
 * cell values, text, numbers, booleans and dates. Dates are told by their number format, as in an `.xlsx` file.
 * A formula cell gives its stored result, or with `formulas: 'text'` its formula as text. It does not read styles, merged cells, notes, pictures or charts.
 * Rejects a file that is password protected, or from Excel 5 or 95.
 */
export async function importFromXls(input: Uint8Array | ArrayBuffer, options: LegacyExcelOptions = {}): Promise<LegacyExcelResult> {
  const bytes = toBytes(input);
  if (!isOle(bytes)) throw new Error('Invalid XLS: not an Excel 97 to 2003 file');
  const warnings: ImportWarning[] = [];
  try {
    const book = oleStream(bytes, ['Workbook', 'Book']);
    if (!book) throw new Error('Invalid XLS: the file holds no workbook');
    return { sheets: readBiff8(book, options, warnings), warnings };
  } catch (e) {
    if (e instanceof RangeError) throw new Error('Invalid XLS: the file is cut short or damaged', { cause: e });
    throw e;
  }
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
 * does, with cell values, text, numbers, booleans and dates. A formula cell gives its stored result, or with
 * `formulas: 'text'` its formula as text. It does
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
    let missed = 0;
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
        if (options.formulas === 'text' && rec.id >= 8 && rec.id <= 11) {
          // The formula follows the result and a flags word: its length, then its tokens
          const at = rec.id === 9 ? 18 : rec.id === 8 ? wide(rec.data, 8).end + 2 : 11;
          const n = at + 4 <= rec.data.length ? d.getUint32(at, true) : 0;
          const text = n > 0 && at + 4 + n <= rec.data.length ? formulaText(rec.data.subarray(at + 4, at + 4 + n), true) : null;
          if (text === null) missed++;
          else (cells.rows[row] ??= [])[col] = `=${text}`;
        }
      }
    }
    if (missed > 0) warnings.push({ message: `Sheet "${name}": ${missed} formulas use something that is not read as text, so they give their stored results` });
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
