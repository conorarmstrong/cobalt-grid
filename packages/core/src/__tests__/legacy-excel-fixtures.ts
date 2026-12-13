// Small generators of `.xls` and `.xlsb` files for the tests, written from the file format specifications.
import { crc32 } from 'node:zlib';

const u16 = (n: number): number[] => [n & 255, (n >> 8) & 255];
const u32 = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const f64 = (n: number): number[] => {
  const b = new DataView(new ArrayBuffer(8));
  b.setFloat64(0, n, true);
  return [...new Uint8Array(b.buffer)];
};
const utf16 = (s: string): number[] => [...s].flatMap((c) => u16(c.charCodeAt(0)));

// ---------- OLE compound file ----------

export function makeOle(streams: Array<{ name: string; data: number[] }>): Uint8Array {
  const S = 512;
  const sectorsFor = (n: number): number => Math.ceil(n / S);
  const big = streams.filter((s) => s.data.length >= 4096);
  const small = streams.filter((s) => s.data.length < 4096);
  // The mini stream holds the small streams in 64 byte pieces
  const mini: number[] = [];
  const miniFat: number[] = [];
  const placed = new Map<string, number>();
  for (const s of small) {
    placed.set(s.name, mini.length / 64);
    const n = Math.max(1, Math.ceil(s.data.length / 64));
    for (let i = 0; i < n; i++) miniFat.push(i === n - 1 ? 0xfffffffe : mini.length / 64 + i + 1);
    mini.push(...s.data, ...new Array(n * 64 - s.data.length).fill(0));
  }
  // Sector plan: FAT, directory, mini FAT, mini stream, then the big streams
  const dirEntries = 1 + streams.length;
  const dirSectors = sectorsFor(dirEntries * 128);
  const miniFatSectors = miniFat.length ? sectorsFor(miniFat.length * 4) : 0;
  const miniSectors = mini.length ? sectorsFor(mini.length) : 0;
  const bigSectors = big.map((s) => sectorsFor(s.data.length));
  const others = dirSectors + miniFatSectors + miniSectors + bigSectors.reduce((a, b) => a + b, 0);
  let fatSectors = 1;
  while (fatSectors * 128 < fatSectors + others) fatSectors++;
  const total = fatSectors + others;
  const fat = new Array<number>(fatSectors * 128).fill(0xffffffff);
  let next = 0;
  const alloc = (n: number): number => {
    const start = next;
    for (let i = 0; i < n; i++) fat[start + i] = i === n - 1 ? 0xfffffffe : start + i + 1;
    next += n;
    return start;
  };
  const fatStart = alloc(fatSectors);
  for (let i = 0; i < fatSectors; i++) fat[fatStart + i] = 0xfffffffd;
  const dirStart = alloc(dirSectors);
  const miniFatStart = miniFatSectors ? alloc(miniFatSectors) : 0xfffffffe;
  const miniStart = miniSectors ? alloc(miniSectors) : 0xfffffffe;
  const bigStart = big.map((_, i) => alloc(bigSectors[i]));

  const out = new Uint8Array(S + total * S);
  const header = new Uint8Array(S);
  header.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  header.set(u16(0x3e), 0x18);
  header.set(u16(3), 0x1a);
  header.set(u16(0xfffe), 0x1c);
  header.set(u16(9), 0x1e);
  header.set(u16(6), 0x20);
  header.set(u32(fatSectors), 0x2c);
  header.set(u32(dirStart), 0x30);
  header.set(u32(4096), 0x38);
  header.set(u32(miniFatStart), 0x3c);
  header.set(u32(miniFatSectors), 0x40);
  header.set(u32(0xfffffffe), 0x44);
  for (let i = 0; i < 109; i++) header.set(u32(i < fatSectors ? fatStart + i : 0xffffffff), 0x4c + i * 4);
  out.set(header, 0);
  const put = (sector: number, data: number[]): void => out.set(data, S + sector * S);
  put(fatStart, fat.flatMap(u32));
  const entry = (name: string, type: number, start: number, size: number): number[] => {
    const n = utf16(name);
    return [...n, ...new Array(64 - n.length).fill(0), ...u16(n.length + 2), type, 1, ...u32(0xffffffff), ...u32(0xffffffff), ...u32(0xffffffff), ...new Array(16).fill(0), ...u32(0), ...new Array(16).fill(0), ...u32(start), ...u32(size), ...u32(0)];
  };
  const dir = [
    ...entry('Root Entry', 5, miniSectors ? miniStart : 0xfffffffe, mini.length),
    ...streams.flatMap((s) => entry(s.name, 2, big.includes(s) ? bigStart[big.indexOf(s)] : (placed.get(s.name) ?? 0), s.data.length)),
  ];
  put(dirStart, dir);
  if (miniFatSectors) put(miniFatStart, miniFat.flatMap(u32));
  if (miniSectors) put(miniStart, mini);
  big.forEach((s, i) => put(bigStart[i], s.data));
  return out;
}

// ---------- BIFF8 ----------

const rec = (id: number, data: number[]): number[] => [...u16(id), ...u16(data.length), ...data];
const bof = (kind: number): number[] => rec(0x809, [...u16(0x600), ...u16(kind), ...u16(0x1d0), ...u16(0x07cc), ...u32(0), ...u32(0x600)]);
const eof = (): number[] => rec(0x0a, []);

export type XlsCell =
  | { r: number; c: number; number: number; xf?: number }
  | { r: number; c: number; rk: number; xf?: number }
  | { r: number; c: number; mulrk: number[]; xf?: number }
  | { r: number; c: number; sst: number }
  | { r: number; c: number; label: string }
  | { r: number; c: number; bool: boolean }
  | { r: number; c: number; error: number }
  | { r: number; c: number; formula: number; xf?: number }
  | { r: number; c: number; formulaText: string }
  | { r: number; c: number; formulaBool: boolean }
  | { r: number; c: number; blank: true }
  | { r: number; c: number; formulaTokens: number[]; value: number }
  | { r: number; c: number; record: number; data: number[] };

/** An RK value for an integer of up to 30 bits, or for hundredths of one */
export const rkInt = (n: number): number => ((n << 2) | 2) >>> 0;
export const rkHundredths = (n: number): number => (((n * 100) << 2) | 3) >>> 0;

export interface XlsSheet {
  name: string;
  cells: XlsCell[];
  kind?: number;
}

export interface XlsBook {
  sheets: XlsSheet[];
  sst?: string[];
  date1904?: boolean;
  /** Pieces the SST is split into, to try CONTINUE records */
  splitSst?: number;
  /** Write the workbook stream as `Book` */
  streamName?: string;
  version?: number;
  filepass?: boolean;
  /** Pad the workbook stream so it is not a mini stream */
  pad?: boolean;
}

function sstRecords(strings: string[], split: number): number[] {
  // Each string as UTF-16 with a header; a split is made in the middle of the characters of the longest
  const body: number[] = [];
  const marks: number[] = [];
  for (const s of strings) {
    const wide = [...s].some((c) => c.charCodeAt(0) > 255);
    body.push(...u16(s.length), wide ? 1 : 0);
    marks.push(body.length);
    body.push(...(wide ? utf16(s) : [...s].map((c) => c.charCodeAt(0))));
  }
  const head = [...u32(strings.length), ...u32(strings.length)];
  if (!split) return rec(0xfc, [...head, ...body]);
  // Break `split` characters into the characters of the first string, with the flag byte a continued string starts with
  const wide = body[marks[0] - 1] === 1;
  const cut = Math.min(marks[0] + split * (wide ? 2 : 1), body.length);
  return [...rec(0xfc, [...head, ...body.slice(0, cut)]), ...rec(0x3c, [wide ? 1 : 0, ...body.slice(cut)])];
}

function cellRecords(c: XlsCell): number[] {
  const at = [...u16(c.r), ...u16(c.c)];
  const xf = (k: { xf?: number }): number[] => u16(k.xf ?? 0);
  if ('number' in c) return rec(0x203, [...at, ...xf(c), ...f64(c.number)]);
  if ('rk' in c) return rec(0x27e, [...at, ...xf(c), ...u32(c.rk)]);
  if ('mulrk' in c) return rec(0xbd, [...at, ...c.mulrk.flatMap((n) => [...xf(c), ...u32(rkInt(n))]), ...u16(c.c + c.mulrk.length - 1)]);
  if ('sst' in c) return rec(0xfd, [...at, ...u16(0), ...u32(c.sst)]);
  if ('label' in c) return rec(0x204, [...at, ...u16(0), ...u16(c.label.length), 0, ...[...c.label].map((ch) => ch.charCodeAt(0))]);
  if ('bool' in c) return rec(0x205, [...at, ...u16(0), c.bool ? 1 : 0, 0]);
  if ('error' in c) return rec(0x205, [...at, ...u16(0), c.error, 1]);
  if ('formula' in c) return rec(0x06, [...at, ...xf(c), ...f64(c.formula), ...u16(0), ...u32(0), ...u16(0)]);
  if ('formulaText' in c) {
    const f = rec(0x06, [...at, ...u16(0), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(0)]);
    return [...f, ...rec(0x207, [...u16(c.formulaText.length), 0, ...[...c.formulaText].map((ch) => ch.charCodeAt(0))])];
  }
  if ('formulaBool' in c) return rec(0x06, [...at, ...u16(0), 1, 0, c.formulaBool ? 1 : 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(0)]);
  if ('formulaTokens' in c) return rec(0x06, [...at, ...u16(0), ...f64(c.value), ...u16(0), ...u32(0), ...u16(c.formulaTokens.length), ...c.formulaTokens]);
  if ('record' in c) return rec(c.record, c.data);
  return rec(0x201, [...at, ...u16(0)]);
}

export function makeXls(book: XlsBook): Uint8Array {
  const globalsBefore = [
    ...rec(0x809, [...u16(book.version ?? 0x600), ...u16(5), ...u16(0x1d0), ...u16(0x07cc), ...u32(0), ...u32(0x600)]),
    ...(book.filepass ? rec(0x2f, [0, 0]) : []),
    ...rec(0x22, u16(book.date1904 ? 1 : 0)),
    // A custom format, then three cell formats: general, the built-in date 14, the custom date format
    ...rec(0x41e, [...u16(164), ...u16(10), 0, ...[...'dd/mm/yyyy'].map((c) => c.charCodeAt(0))]),
    ...[0, 14, 164].flatMap((fmt) => rec(0xe0, [...u16(0), ...u16(fmt), ...u16(1), ...new Array(14).fill(0)])),
  ];
  const sst = book.sst ? sstRecords(book.sst, book.splitSst ?? 0) : [];
  const sheetRecs = book.sheets.map((s) => [bof(0x10), ...s.cells.map(cellRecords), eof()].flat());
  const boundLen = (s: XlsSheet): number => 4 + 8 + s.name.length;
  const globalsLen = globalsBefore.length + sst.length + book.sheets.reduce((n, s) => n + boundLen(s), 0) + eof().length;
  let offset = globalsLen;
  const bounds = book.sheets.flatMap((s, i) => {
    const r = rec(0x85, [...u32(offset), 0, s.kind ?? 0, s.name.length, 0, ...[...s.name].map((c) => c.charCodeAt(0))]);
    offset += sheetRecs[i].length;
    return r;
  });
  const stream = [...globalsBefore, ...sst, ...bounds, ...eof(), ...sheetRecs.flat()];
  if (book.pad) stream.push(...new Array(5000).fill(0));
  return makeOle([{ name: book.streamName ?? 'Workbook', data: stream }]);
}

// ---------- BIFF12 and ZIP ----------

function zip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const parts: number[] = [];
  const central: number[] = [];
  for (const f of files) {
    const name = [...new TextEncoder().encode(f.name)];
    const crc = crc32(f.data);
    const local = parts.length;
    parts.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...name, ...f.data);
    central.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(f.data.length), ...u32(f.data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(local), ...name);
  }
  return new Uint8Array([...parts, ...central, ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(central.length), ...u32(parts.length), ...u16(0)]);
}

const brt = (id: number, data: number[]): number[] => {
  const idBytes = id < 128 ? [id] : [(id & 0x7f) | 0x80, id >> 7];
  const size: number[] = [];
  let n = data.length;
  do {
    const b = n & 0x7f;
    n >>= 7;
    size.push(n ? b | 0x80 : b);
  } while (n);
  return [...idBytes, ...size, ...data];
};
const wide = (s: string): number[] => [...u32(s.length), ...utf16(s)];

export type XlsbCell =
  | { c: number; xf?: number; real: number }
  | { c: number; xf?: number; rk: number }
  | { c: number; sst: number }
  | { c: number; text: string }
  | { c: number; bool: boolean }
  | { c: number; error: number }
  | { c: number; formulaReal: number; xf?: number }
  | { c: number; formulaText: string }
  | { c: number; formulaTokens: number[]; value: number }
  | { c: number; blank: true };

export interface XlsbBook {
  sheets: Array<{ name: string; rows: Array<{ r: number; cells: XlsbCell[] }> }>;
  sst?: string[];
  date1904?: boolean;
}

export function makeXlsb(book: XlsbBook): Uint8Array {
  const enc = new TextEncoder();
  const cell = (c: XlsbCell): number[] => {
    const base = (xf?: number): number[] => [...u32(c.c), (xf ?? 0) & 255, ((xf ?? 0) >> 8) & 255, 0, 0];
    if ('real' in c) return brt(5, [...base(c.xf), ...f64(c.real)]);
    if ('rk' in c) return brt(2, [...base(c.xf), ...u32(c.rk)]);
    if ('sst' in c) return brt(7, [...base(), ...u32(c.sst)]);
    if ('text' in c) return brt(6, [...base(), ...wide(c.text)]);
    if ('bool' in c) return brt(4, [...base(), c.bool ? 1 : 0]);
    if ('error' in c) return brt(3, [...base(), c.error]);
    if ('formulaReal' in c) return brt(9, [...base(c.xf), ...f64(c.formulaReal), ...u16(0), ...u32(0)]);
    if ('formulaTokens' in c) return brt(9, [...base(), ...f64(c.value), ...u16(0), ...u32(c.formulaTokens.length), ...c.formulaTokens, ...u32(0)]);
    if ('formulaText' in c) return brt(8, [...base(), ...wide(c.formulaText), ...u16(0), ...u32(0)]);
    return brt(1, base());
  };
  const bytes = (n: number[]): Uint8Array => new Uint8Array(n);
  const files = [
    { name: '[Content_Types].xml', data: enc.encode('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
    {
      name: 'xl/workbook.bin',
      data: bytes([...brt(0x99, [...u32(book.date1904 ? 1 : 0), ...u32(0)]), ...book.sheets.flatMap((s, i) => brt(0x9c, [...u32(0), ...u32(i + 1), ...wide(`rId${i + 1}`), ...wide(s.name)]))]),
    },
    {
      name: 'xl/_rels/workbook.bin.rels',
      data: enc.encode(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${book.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="worksheets/sheet${i + 1}.bin"/>`).join('')}</Relationships>`),
    },
    // A cell format that is a date: the built-in 14, then one with a custom code
    {
      name: 'xl/styles.bin',
      data: bytes([...brt(0x2c, [...u16(164), ...wide('dd/mm/yyyy')]), ...brt(0x269, u32(3)), ...[0, 14, 164].flatMap((fmt) => brt(0x2f, [...u16(0), ...u16(fmt), ...new Array(14).fill(0)])), ...brt(0x26a, [])]),
    },
    ...(book.sst ? [{ name: 'xl/sharedStrings.bin', data: bytes(book.sst.flatMap((s) => brt(0x13, [0, ...wide(s)]))) }] : []),
    ...book.sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.bin`,
      data: bytes(s.rows.flatMap((r) => [...brt(0, [...u32(r.r), ...new Array(12).fill(0)]), ...r.cells.flatMap(cell)])),
    })),
  ];
  return zip(files);
}
