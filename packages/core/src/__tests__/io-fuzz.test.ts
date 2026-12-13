// @vitest-environment node
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  exportToCSV,
  exportToXlsxBytes,
  exportWorkbookToXlsxBytes,
  exportWorkbookToXlsxStream,
  importFromCSV,
  importFromXlsx,
} from '../index.js';
import { toWallClockMs } from '../dates.js';
import type { ColumnDef, GridRow } from '../types.js';

/*
 * Property and fuzz tests for the CSV and XLSX importers.
 *
 * Every case is driven by a seeded generator. A failure message always names
 * its seed, so it can be replayed on its own:
 *
 *   FUZZ_SEED=1234 npx vitest run packages/core/src/__tests__/io-fuzz.test.ts
 *
 * FUZZ_RUNS sets how many seeds each property tries (default 25).
 *
 * The property for every importer call: it returns a result, or it rejects
 * with a real Error that has a message. It never hangs, never throws a
 * non-Error and never allocates memory from a declared size.
 */

type Rec = Record<string, unknown>;

// ---------- seeded generator ----------

class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  /** mulberry32, uniform in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  bool(p = 0.5): boolean {
    return this.next() < p;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.int(0, list.length - 1)];
  }
}

const SEED_BASE = 0x5eed;
const RUNS = Number(process.env.FUZZ_RUNS ?? 25);
const ONLY_SEED = process.env.FUZZ_SEED !== undefined ? Number(process.env.FUZZ_SEED) : undefined;

/** Run `body` once per seed, tagging any failure with the seed that caused it. */
async function forSeeds(body: (rng: Rng, seed: number) => void | Promise<void>): Promise<void> {
  const seeds =
    ONLY_SEED !== undefined
      ? [ONLY_SEED]
      : Array.from({ length: RUNS }, (_, i) => SEED_BASE + i);
  for (const seed of seeds) {
    try {
      await body(new Rng(seed), seed);
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      err.message = `[seed=${seed}] ${err.message}`;
      throw err;
    }
  }
}

// ---------- the property ----------

const TIME_BOUND_MS = 4000;

/** Call an async importer. Pass or reject with a real Error, inside the time bound. */
async function settle<R>(
  label: string,
  fn: () => R | Promise<R>,
  boundMs = TIME_BOUND_MS
): Promise<{ ok: true; value: R } | { ok: false; error: Error }> {
  const t0 = performance.now();
  let out: { ok: true; value: R } | { ok: false; error: Error };
  try {
    out = { ok: true, value: await fn() };
  } catch (e) {
    expect(e instanceof Error, `${label}: threw a non-Error: ${String(e)}`).toBe(true);
    const error = e as Error;
    expect(error.message.length, `${label}: Error with an empty message`).toBeGreaterThan(0);
    out = { ok: false, error };
  }
  const ms = performance.now() - t0;
  expect(ms, `${label}: took ${Math.round(ms)}ms, bound ${boundMs}ms`).toBeLessThan(boundMs);
  return out;
}

/** Heap plus external memory, in bytes. */
function memNow(): number {
  const m = process.memoryUsage();
  return m.heapUsed + m.external + m.arrayBuffers;
}

const MEMORY_BOUND = 400 * 1024 * 1024;

// ---------- text generators ----------

const NASTY_FRAGMENTS = [
  '"',
  '""',
  '"""',
  ',',
  ';',
  '\t',
  '|',
  '\n',
  '\r',
  '\r\n',
  '\n\r',
  '﻿',
  ' ',
  '  ',
  '=',
  '+1',
  '-',
  '@',
  '0',
  '007',
  '1e999',
  '-0',
  '.5',
  'true',
  'FALSE',
  '2024-02-30',
  '2024-03-05T10:20:30Z',
  'a',
  'Zed',
  'café',
  '\u0000',
  '\u0001',
  '\u001f',
  '\u007f',
  ' ',
  '​',
  '😀',
  '\ud800',
  '\udfff',
  '￾',
  '￿',
  '<',
  '>',
  '&',
  '&amp;',
  "'",
  '_x0041_',
  '_x000D_',
];

function nastyText(rng: Rng, maxFragments: number): string {
  const n = rng.int(0, maxFragments);
  let s = '';
  for (let i = 0; i < n; i++) s += rng.pick(NASTY_FRAGMENTS);
  return s;
}

function binaryBytes(rng: Rng, len: number): Uint8Array {
  const b = new Uint8Array(len);
  for (let i = 0; i < len; i++) b[i] = rng.int(0, 255);
  return b;
}

// ---------- CSV: adversarial input ----------

function checkCsvShape(
  label: string,
  r: { headers: string[]; records: Rec[]; delimiter: string },
  requested: string
): void {
  expect(Array.isArray(r.headers), label).toBe(true);
  expect(Array.isArray(r.records), label).toBe(true);
  expect(r.delimiter.length, `${label}: delimiter`).toBe(1);
  if (requested === 'auto') expect([',', ';', '\t', '|'], label).toContain(r.delimiter);
  else expect(r.delimiter, label).toBe(requested);
  const keys = new Set(r.headers);
  for (const rec of r.records) {
    for (const k of Object.keys(rec)) expect(keys.has(k), `${label}: stray key ${k}`).toBe(true);
  }
}

describe('CSV importer on adversarial input', () => {
  it('never throws on random mixes of quotes, newlines, delimiters, BOM and control characters', async () => {
    await forSeeds(async (rng, seed) => {
      const text = nastyText(rng, 400);
      const delimiter = rng.pick([',', ';', '\t', '|', 'auto']);
      const opts = { delimiter, hasHeaders: rng.bool(), inferTypes: rng.bool() };
      const r = await settle(`csv seed ${seed}`, () => importFromCSV(text, opts));
      // The CSV parser is total: it must return, not reject.
      expect(r.ok, `csv rejected: ${r.ok ? '' : r.error.message}`).toBe(true);
      if (r.ok) checkCsvShape(`csv seed ${seed}`, r.value, delimiter);
    });
  });

  it('survives structured but broken quoting', async () => {
    await forSeeds(async (rng, seed) => {
      const rows: string[] = [];
      const nRows = rng.int(1, 30);
      for (let i = 0; i < nRows; i++) {
        const cells: string[] = [];
        for (let c = rng.int(1, 6); c > 0; c--) {
          const body = nastyText(rng, 6);
          const style = rng.int(0, 4);
          if (style === 0) cells.push(`"${body.replace(/"/g, '""')}"`);
          else if (style === 1) cells.push(`"${body}`); // unterminated
          else if (style === 2) cells.push(`${body}"`); // stray closing quote
          else if (style === 3) cells.push(`"${body}"tail`); // text after the close
          else cells.push(body);
        }
        rows.push(cells.join(rng.pick([',', ';'])));
      }
      const text = rows.join(rng.pick(['\n', '\r\n', '\r']));
      const r = await settle(`csv seed ${seed}`, () => importFromCSV(text, { delimiter: 'auto' }));
      expect(r.ok).toBe(true);
    });
  });

  it('handles a leading BOM, with and without content', () => {
    expect(importFromCSV('﻿').headers).toEqual([]);
    const r = importFromCSV('﻿a,b\n1,2');
    expect(r.headers).toEqual(['a', 'b']);
    expect(r.records).toEqual([{ a: '1', b: '2' }]);
  });

  it('handles very long fields, rows and columns inside the time bound', async () => {
    const big = 'x'.repeat(1_000_000);
    const cases: Array<[string, string]> = [
      ['1MB plain field', `h\n${big}`],
      ['1MB quoted field', `h\n"${big}"`],
      ['1MB unterminated quote', `h\n"${big}`],
      ['1MB of quotes', '"'.repeat(1_000_000)],
      ['1MB of newlines', '\n'.repeat(1_000_000)],
      ['200k columns', Array.from({ length: 200_000 }, (_, i) => `c${i}`).join(',')],
      ['100k rows', 'a,b\n' + '1,2\n'.repeat(100_000)],
      ['2M delimiters', ','.repeat(2_000_000)],
    ];
    for (const [label, text] of cases) {
      for (const delimiter of [',', 'auto']) {
        const r = await settle(`${label} (${delimiter})`, () => importFromCSV(text, { delimiter }), 8000);
        expect(r.ok, label).toBe(true);
      }
    }
  });

  it('never throws on binary bytes decoded as UTF-8 or Latin-1', async () => {
    await forSeeds(async (rng, seed) => {
      const bytes = binaryBytes(rng, rng.int(0, 20000));
      const asUtf8 = new TextDecoder().decode(bytes);
      const asLatin1 = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
      for (const text of [asUtf8, asLatin1]) {
        const r = await settle(`binary seed ${seed}`, () =>
          importFromCSV(text, { delimiter: 'auto', inferTypes: true })
        );
        expect(r.ok).toBe(true);
      }
    });
  });
});

// ---------- round trips ----------

const csvCell = (rng: Rng): string => {
  const kind = rng.int(0, 5);
  if (kind === 0) return '';
  if (kind === 1) return String(rng.int(-1000, 1000));
  return nastyText(rng, 8);
};

/** Titles are unique, non blank and already trimmed, because the importer trims and renames headers. */
function makeTitles(rng: Rng, n: number): string[] {
  const used = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    let t = '';
    while (t.trim() === '' || used.has(t.trim()) || t.trim().startsWith('﻿')) {
      t = nastyText(rng, 4) + `t${rng.int(0, 99999)}`;
    }
    t = t.trim();
    used.add(t);
    out.push(t);
  }
  return out;
}

const row = (id: string, data: Rec): GridRow<Rec> => ({ id, data });

describe('CSV round trip', () => {
  it('export then import returns the input, for every explicit delimiter', async () => {
    await forSeeds((rng, seed) => {
      const nCols = rng.int(2, 6);
      const titles = makeTitles(rng, nCols);
      const cols: ColumnDef<Rec>[] = titles.map((t, i) => ({ key: `k${i}`, title: t }));
      const data: Array<Record<string, string>> = [];
      const nRows = rng.int(0, 25);
      for (let r = 0; r < nRows; r++) {
        const rec: Record<string, string> = {};
        cols.forEach((c) => (rec[c.key] = csvCell(rng)));
        data.push(rec);
      }
      const rows = data.map((d, i) => row(String(i), d));
      const delimiter = rng.pick([',', ';', '\t', '|']);
      const bom = rng.bool();
      const text = exportToCSV(rows, cols, { delimiter, bom, sanitizeFormulas: false });
      const back = importFromCSV(text, { delimiter });
      expect(back.headers, `seed ${seed}`).toEqual(titles);
      expect(back.records.length, `seed ${seed}`).toBe(data.length);
      data.forEach((d, i) => {
        const expected: Record<string, string> = {};
        cols.forEach((c) => (expected[c.title] = d[c.key]));
        expect(back.records[i], `seed ${seed} row ${i}`).toEqual(expected);
      });
    });
  });
});

describe('XLSX round trip', () => {
  const xlsxCell = (rng: Rng): unknown => {
    const kind = rng.int(0, 5);
    if (kind === 0) return null;
    if (kind === 1) return rng.bool() ? rng.int(-100000, 100000) : rng.int(-1e6, 1e6) / 1000;
    if (kind === 2) return rng.bool();
    if (kind === 3) {
      // A date at millisecond precision, inside the range Excel serials resolve exactly.
      return new Date(Date.UTC(1990, 0, 1) + rng.int(0, 1_000_000_000) * 1000 + (rng.bool() ? rng.int(0, 999) : 0));
    }
    let s = nastyText(rng, 6);
    if (s.startsWith('=') && s.length > 1) s = `x${s}`; // a leading equals sign means a formula
    return s;
  };

  const expectedBack = (v: unknown): unknown => {
    if (v === '' || v === undefined) return null;
    if (v instanceof Date) {
      // A Date is written as the time it shows on a clock
      const ms = toWallClockMs(v) as number;
      const iso = new Date(ms).toISOString();
      if (ms % 86400000 === 0) return iso.slice(0, 10);
      return ms % 1000 === 0 ? iso.slice(0, 19) : iso.slice(0, 23);
    }
    return v;
  };

  it('export then import returns the input for stored and compressed archives', async () => {
    await forSeeds(async (rng, seed) => {
      const nCols = rng.int(1, 6);
      const titles = makeTitles(rng, nCols);
      const cols: ColumnDef<Rec>[] = titles.map((t, i) => ({ key: `k${i}`, title: t }));
      const nRows = rng.int(0, 25);
      const grid: unknown[][] = [];
      for (let r = 0; r < nRows; r++) grid.push(cols.map(() => xlsxCell(rng)));
      const rows = grid.map((g, i) => row(String(i), Object.fromEntries(cols.map((c, ci) => [c.key, g[ci]]))));
      const bytes = exportToXlsxBytes(rows, cols, { compress: rng.bool(), sheetName: 'Data' });
      const res = await settle(`xlsx round trip seed ${seed}`, () => importFromXlsx(bytes));
      expect(res.ok, res.ok ? '' : res.error.message).toBe(true);
      if (!res.ok) return;
      const sheet = res.value.sheets[0];
      expect(sheet.name).toBe('Data');
      expect(sheet.headers).toEqual(titles);
      const expected = grid.map((g) => g.map(expectedBack));
      while (expected.length > 0 && expected[expected.length - 1].every((v) => v === null)) expected.pop();
      expect(sheet.matrix.slice(1)).toEqual(expected);
      const nonEmpty = expected.filter((r) => r.some((v) => v !== null));
      expect(sheet.rows.length).toBe(nonEmpty.length);
    });
  });

  it('keeps several sheets apart', async () => {
    await forSeeds(async (rng, seed) => {
      const sheets = Array.from({ length: rng.int(1, 4) }, (_, i) => {
        const titles = makeTitles(rng, 2);
        const cols: ColumnDef<Rec>[] = titles.map((t, ci) => ({ key: `k${ci}`, title: t }));
        const vals = Array.from({ length: rng.int(1, 6) }, () => [rng.int(1, 999), `v${rng.int(0, 99)}`]);
        const rows = vals.map((v, ri) => row(String(ri), { k0: v[0], k1: v[1] }));
        return { name: `S${i}`, rows, columns: cols, vals, titles };
      });
      const bytes = exportWorkbookToXlsxBytes(sheets, { compress: rng.bool() });
      const res = await settle(`workbook seed ${seed}`, () => importFromXlsx(bytes));
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.value.sheets.map((s) => s.name)).toEqual(sheets.map((s) => s.name));
      res.value.sheets.forEach((s, i) => {
        expect(s.headers).toEqual(sheets[i].titles);
        expect(s.matrix.slice(1)).toEqual(sheets[i].vals);
      });
    });
  });
});

// ---------- ZIP helpers for building and mutating archives ----------

interface ZipPart {
  name: string;
  data: Uint8Array;
}

/** Read every entry of a well formed archive made by the exporter. */
function readParts(bytes: Uint8Array): ZipPart[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const total = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const parts: ZipPart[] = [];
  for (let i = 0; i < total; i++) {
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    const lo = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
    const body = bytes.subarray(start, start + compSize);
    parts.push({ name, data: method === 8 ? new Uint8Array(inflateRawSync(body)) : body.slice() });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return parts;
}

interface BuildPart {
  name: string;
  /** Bytes as stored in the archive (already compressed when method is 8). */
  body: Uint8Array;
  method: 0 | 8;
  /** What the headers claim. Defaults to the true value. */
  declaredSize?: number;
  declaredComp?: number;
}

function partOf(name: string, data: Uint8Array, deflate: boolean): BuildPart {
  return deflate
    ? { name, body: new Uint8Array(deflateRawSync(data)), method: 8, declaredSize: data.length }
    : { name, body: data, method: 0, declaredSize: data.length };
}

/** A small ZIP writer. CRCs are left at zero, the importer does not check them. */
function buildZip(parts: BuildPart[]): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const p of parts) {
    const name = enc.encode(p.name);
    const comp = p.declaredComp ?? p.body.length;
    const size = p.declaredSize ?? p.body.length;
    const lh = new Uint8Array(30 + name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, p.method, true);
    lv.setUint32(18, comp, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, p.method, true);
    cv.setUint32(20, comp, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    ch.set(name, 46);
    chunks.push(lh, p.body);
    central.push(ch);
    offset += lh.length + p.body.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, parts.length, true);
  ev.setUint16(10, parts.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, eocd];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let pos = 0;
  for (const c of all) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

const FUZZ_COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  { key: 'when', title: 'When', dataType: 'date' },
  { key: 'ok', title: 'OK', dataType: 'boolean' },
  { key: 'total', title: 'Total' },
];

function validWorkbook(compress: boolean): Uint8Array {
  const rows = [
    { id: '1', data: { name: 'Alpha', qty: 3, when: new Date('2024-03-05T00:00:00Z'), ok: true, total: null }, formulas: { total: '=B1*2' } },
    { id: '2', data: { name: 'Beta & <Co>', qty: 4.5, when: '2024-12-31', ok: false, total: 'x' } },
  ] as GridRow<Rec>[];
  return exportWorkbookToXlsxBytes(
    [
      { name: 'One', rows, columns: FUZZ_COLS },
      { name: 'Two', rows, columns: FUZZ_COLS },
    ],
    { compress }
  );
}

interface Layout {
  eocd: number;
  centralStart: number;
  /** Absolute offsets of each central directory header. */
  central: number[];
}

function layoutOf(bytes: Uint8Array): Layout {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const total = v.getUint16(eocd + 10, true);
  const centralStart = v.getUint32(eocd + 16, true);
  const central: number[] = [];
  let p = centralStart;
  for (let i = 0; i < total; i++) {
    central.push(p);
    p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return { eocd, centralStart, central };
}

/** An importer must resolve or reject cleanly, never hang or throw a non-Error. */
async function importSettles(label: string, bytes: Uint8Array, boundMs = TIME_BOUND_MS): Promise<void> {
  const before = memNow();
  await settle(label, () => importFromXlsx(bytes), boundMs);
  expect(memNow() - before, `${label}: memory grew`).toBeLessThan(MEMORY_BOUND);
}

// ---------- XLSX: malformed archives ----------

describe('XLSX importer on mutated archives', () => {
  const stored = validWorkbook(false);
  const packed = validWorkbook(true);

  it('imports the unmodified fixtures', async () => {
    for (const b of [stored, packed]) {
      const r = await importFromXlsx(b);
      expect(r.sheets.map((s) => s.name)).toEqual(['One', 'Two']);
    }
  });

  it('copes with truncation at every interesting length and at random lengths', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored : packed;
      const lens = [0, 1, 3, 4, 21, 22, 23, 30, src.length - 23, src.length - 22, src.length - 1];
      for (let i = 0; i < 6; i++) lens.push(rng.int(0, src.length));
      for (const len of lens) {
        if (len < 0 || len > src.length) continue;
        await importSettles(`truncate to ${len} seed ${seed}`, src.slice(0, len));
      }
    });
  });

  it('copes with flipped bytes anywhere in the archive', async () => {
    await forSeeds(async (rng, seed) => {
      for (let round = 0; round < 8; round++) {
        const bytes = (rng.bool() ? stored : packed).slice();
        for (let n = rng.int(1, 12); n > 0; n--) {
          const at = rng.int(0, bytes.length - 1);
          bytes[at] = rng.bool() ? bytes[at] ^ (1 << rng.int(0, 7)) : rng.int(0, 255);
        }
        await importSettles(`flip seed ${seed} round ${round}`, bytes);
      }
    });
  });

  it('copes with flipped bytes limited to the central directory and end record', async () => {
    await forSeeds(async (rng, seed) => {
      for (let round = 0; round < 8; round++) {
        const bytes = (rng.bool() ? stored : packed).slice();
        const lay = layoutOf(bytes);
        for (let n = rng.int(1, 6); n > 0; n--) {
          const at = rng.int(lay.centralStart, bytes.length - 1);
          bytes[at] = rng.int(0, 255);
        }
        await importSettles(`directory flip seed ${seed} round ${round}`, bytes);
      }
    });
  });

  it('copes with bad central directory offsets and entry counts', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored : packed;
      const lay = layoutOf(src);
      const offsets = [0, 1, src.length - 1, src.length, src.length + 1, 0x7fffffff, 0xfffffffe, 0xffffffff, rng.int(0, 0xffffffff)];
      for (const off of offsets) {
        const b = src.slice();
        new DataView(b.buffer).setUint32(lay.eocd + 16, off, true);
        await importSettles(`directory offset ${off} seed ${seed}`, b);
      }
      for (const total of [0, 1, 0xffff, 0x8000, rng.int(0, 0xffff)]) {
        const b = src.slice();
        new DataView(b.buffer).setUint16(lay.eocd + 10, total, true);
        new DataView(b.buffer).setUint16(lay.eocd + 8, total, true);
        await importSettles(`entry count ${total} seed ${seed}`, b);
      }
      const b = src.slice();
      new DataView(b.buffer).setUint16(lay.eocd + 20, 0xffff, true); // comment length past the end
      await importSettles(`comment length seed ${seed}`, b);
    });
  });

  it('copes with bad per entry offsets, sizes and name lengths', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored : packed;
      const lay = layoutOf(src);
      const big = [0, 1, 0xffff, 0x10000, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff];
      // [field offset in central header, width]
      const fields: Array<[string, number, 2 | 4]> = [
        ['method', 10, 2],
        ['compressed size', 20, 4],
        ['uncompressed size', 24, 4],
        ['name length', 28, 2],
        ['extra length', 30, 2],
        ['comment length', 32, 2],
        ['local offset', 42, 4],
      ];
      for (const [label, rel, width] of fields) {
        for (let k = 0; k < 4; k++) {
          const b = src.slice();
          const v = new DataView(b.buffer);
          const entry = lay.central[rng.int(0, lay.central.length - 1)];
          const value = rng.bool() ? rng.pick(big) : rng.int(0, 0xffffffff);
          if (width === 2) v.setUint16(entry + rel, value & 0xffff, true);
          else v.setUint32(entry + rel, value, true);
          await importSettles(`${label}=${value} seed ${seed}`, b);
        }
      }
    });
  });

  it('copes with bad local header lengths', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored : packed;
      const lay = layoutOf(src);
      const v0 = new DataView(src.buffer, src.byteOffset, src.byteLength);
      for (const c of lay.central) {
        const lo = v0.getUint32(c + 42, true);
        for (const rel of [26, 28]) {
          const b = src.slice();
          new DataView(b.buffer).setUint16(lo + rel, rng.pick([0xffff, 0x8000, 0x1000, rng.int(0, 0xffff)]), true);
          await importSettles(`local header +${rel} seed ${seed}`, b);
        }
      }
    });
  });

  it('copes with missing parts', async () => {
    await forSeeds(async (rng, seed) => {
      const parts = readParts(rng.bool() ? stored : packed);
      const names = parts.map((p) => p.name);
      const optional = ['xl/sharedStrings.xml', 'xl/styles.xml', 'xl/_rels/workbook.xml.rels', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'];
      for (const gone of [...optional, 'xl/workbook.xml', rng.pick(names)]) {
        const kept = parts.filter((p) => p.name !== gone).map((p) => partOf(p.name, p.data, rng.bool()));
        const res = await settle(`missing ${gone} seed ${seed}`, () => importFromXlsx(buildZip(kept)));
        if (gone === 'xl/workbook.xml') {
          expect(res.ok, 'a missing workbook part must be rejected').toBe(false);
        }
      }
      const empty = await settle(`empty archive seed ${seed}`, () => importFromXlsx(buildZip([])));
      expect(empty.ok).toBe(false);
    });
  });

  it('copes with unsupported methods and random garbage', async () => {
    await forSeeds(async (rng, seed) => {
      const parts = readParts(stored).map((p) => partOf(p.name, p.data, false));
      const bad = parts.map((p) => ({ ...p, method: rng.pick([1, 6, 9, 12, 14, 93, 99]) as 0 }));
      const r = await settle(`method seed ${seed}`, () => importFromXlsx(buildZip(bad)));
      expect(r.ok).toBe(false);
      for (const len of [0, 1, 21, 22, 100, 70000]) {
        await importSettles(`garbage ${len} seed ${seed}`, binaryBytes(rng, len));
      }
      // Garbage that ends in a valid end record.
      const tail = binaryBytes(rng, 200);
      tail.set(stored.subarray(stored.length - 22), 178);
      await importSettles(`garbage with end record seed ${seed}`, tail);
      // A DEFLATE entry whose body is random bytes.
      const junk = readParts(stored).map((p) => ({
        name: p.name,
        body: binaryBytes(rng, rng.int(0, 400)),
        method: 8 as const,
      }));
      await importSettles(`random deflate bodies seed ${seed}`, buildZip(junk));
    });
  });
});

// ---------- XLSX: hostile XML ----------

function workbookWithSheet(sheetXml: string, extra: { shared?: string; styles?: string; workbook?: string; rels?: string; deflate?: boolean } = {}): Uint8Array {
  const enc = new TextEncoder();
  const deflate = extra.deflate ?? false;
  const base = readParts(validWorkbook(false));
  const swap: Record<string, string | undefined> = {
    'xl/worksheets/sheet1.xml': sheetXml,
    'xl/sharedStrings.xml': extra.shared,
    'xl/styles.xml': extra.styles,
    'xl/workbook.xml': extra.workbook,
    'xl/_rels/workbook.xml.rels': extra.rels,
  };
  return buildZip(
    base.map((p) => partOf(p.name, swap[p.name] !== undefined ? enc.encode(swap[p.name]) : p.data, deflate))
  );
}


const XML_PIECES = [
  '<row r="1">',
  '<row>',
  '</row>',
  '<c r="A1" t="s"><v>0</v></c>',
  '<c r="B2" t="inlineStr"><is><t>hi</t></is></c>',
  '<c r="C3"><f>A1+B1</f><v>3</v></c>',
  '<c>',
  '<c ',
  '</c>',
  '<v>',
  '</v>',
  '<is>',
  '<t>',
  '</t>',
  '<f>',
  '<si>',
  '</si>',
  '<![CDATA[x]]>',
  '<!-- c -->',
  '<?pi ?>',
  '&',
  '&#x110000;',
  '&#99999999999999999999;',
  '&#;',
  '&bogus;',
  '"',
  "'",
  '=',
  '<',
  '>',
  ' r="',
  ' t="s"',
  ' s="99999999"',
  'A1',
  'XFD1048576',
  'ZZZZZZZZZ1',
  'a0',
  '1e400',
  '-1',
  'NaN',
  '\u0000',
  '</worksheet>',
  '<sheetData>',
];

function xmlSoup(rng: Rng, n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += rng.pick(XML_PIECES);
  return s;
}

describe('XLSX importer on hostile XML', () => {
  it('copes with random XML soup in every part', async () => {
    await forSeeds(async (rng, seed) => {
      for (let round = 0; round < 6; round++) {
        const soup = () => xmlSoup(rng, rng.int(0, 300));
        const bytes = workbookWithSheet(`<worksheet><sheetData>${soup()}</sheetData></worksheet>`, {
          shared: rng.bool() ? `<sst>${soup()}</sst>` : undefined,
          styles: rng.bool() ? `<styleSheet><cellXfs>${soup()}</cellXfs></styleSheet>` : undefined,
          workbook: rng.bool() ? `<workbook>${soup()}</workbook>` : undefined,
          rels: rng.bool() ? soup() : undefined,
          deflate: rng.bool(),
        });
        await importSettles(`xml soup seed ${seed} round ${round}`, bytes);
      }
    });
  });

  it('copes with random cell references, row numbers and indexes', async () => {
    await forSeeds(async (rng, seed) => {
      const refs = ['A1', 'a1', 'XFD1', 'XFE1', 'A0', 'A1048576', 'A1048577', 'ZZZ99', '1A', 'A', '', '$A$1', 'A-1', 'A1.5', 'AAAAAAAAAAAAAAAAAAAA1', 'A99999999999999999999'];
      const rowNums = ['1', '0', '-5', '1.5', '1e9', 'abc', '', '99999999999', '1048576', '1048577', 'NaN', 'Infinity'];
      let sheet = '';
      for (let i = rng.int(1, 40); i > 0; i--) {
        const rattr = rng.bool() ? ` r="${rng.pick(rowNums)}"` : '';
        let cells = '';
        for (let c = rng.int(0, 6); c > 0; c--) {
          const ref = rng.bool() ? ` r="${rng.pick(refs)}"` : '';
          const t = rng.pick(['', ' t="s"', ' t="b"', ' t="e"', ' t="str"', ' t="inlineStr"', ' t="d"', ' t="zz"']);
          const s = rng.bool() ? ` s="${rng.pick(['0', '1', '-1', '1.5', 'x', '4294967296'])}"` : '';
          const v = rng.pick(['0', '1', '-1', '1e308', '1e400', 'x', '', ' ', '99999999999', '0.5', '-1e9', '1e12', '253402300800', '-99999999999']);
          cells += `<c${ref}${t}${s}><v>${v}</v></c>`;
        }
        sheet += `<row${rattr}>${cells}</row>`;
      }
      const styles =
        '<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/></cellXfs></styleSheet>';
      const wb =
        rng.bool()
          ? undefined
          : '<workbook><workbookPr date1904="1"/><sheets><sheet name="One" sheetId="1" r:id="rId1"/></sheets></workbook>';
      const bytes = workbookWithSheet(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`, { styles, workbook: wb });
      await importSettles(`cell refs seed ${seed}`, bytes);
    });
  });

  it('rejects, rather than allocates for, a cell at the far corner of the sheet', async () => {
    const sheet = '<worksheet><sheetData><row r="1048576"><c r="XFD1048576"><v>1</v></c></row></sheetData></worksheet>';
    const bytes = workbookWithSheet(sheet);
    const before = memNow();
    const res = await settle('corner cell', () => importFromXlsx(bytes));
    expect(memNow() - before).toBeLessThan(MEMORY_BOUND);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toMatch(/too large/);
  });

  it('runs in bounded time on unterminated and deeply repeated elements', async () => {
    const n = 150_000;
    const shapes: Array<[string, string]> = [
      ['unclosed <c>', `<worksheet><sheetData><row r="1">${'<c>'.repeat(n)}</row></sheetData></worksheet>`],
      ['unclosed <c r>', `<worksheet><sheetData><row r="1">${'<c r="A1">'.repeat(n)}</row></sheetData></worksheet>`],
      ['unclosed <row>', `<worksheet><sheetData>${'<row>'.repeat(n)}</sheetData></worksheet>`],
      ['unclosed <v>', `<worksheet><sheetData><row r="1"><c r="A1">${'<v>'.repeat(n)}</c></row></sheetData></worksheet>`],
      ['unclosed <is><t>', `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr">${'<is><t>'.repeat(n)}</c></row></sheetData></worksheet>`],
      ['unclosed <f>', `<worksheet><sheetData><row r="1"><c r="A1">${'<f>'.repeat(n)}</c></row></sheetData></worksheet>`],
      ['nested <c>', `<worksheet><sheetData><row r="1">${'<c r="A1">'.repeat(n)}${'</c>'.repeat(n)}</row></sheetData></worksheet>`],
    ];
    for (const [label, sheet] of shapes) {
      await settle(label, () => importFromXlsx(workbookWithSheet(sheet)), 3000);
    }
  });

  it('runs in bounded time on hostile shared strings, styles and workbook parts', async () => {
    const n = 150_000;
    const enc = (s: string) => s;
    const cases: Array<[string, { shared?: string; styles?: string; workbook?: string; rels?: string }]> = [
      ['unclosed <si>', { shared: enc(`<sst>${'<si>'.repeat(n)}</sst>`) }],
      ['unclosed <t>', { shared: enc(`<sst><si>${'<t>'.repeat(n)}</si></sst>`) }],
      ['unclosed <rPh>', { shared: enc(`<sst><si>${'<rPh>'.repeat(n)}<t>x</t></si></sst>`) }],
      ['unclosed <xf>', { styles: enc(`<styleSheet><cellXfs>${'<xf '.repeat(n)}</cellXfs></styleSheet>`) }],
      ['unclosed <numFmt>', { styles: enc(`<styleSheet>${'<numFmt '.repeat(n)}</styleSheet>`) }],
      ['unclosed <cellXfs>', { styles: enc(`<styleSheet><cellXfs>${'<xf/>'.repeat(n)}`) }],
      ['unclosed <sheet>', { workbook: enc(`<workbook><sheets>${'<sheet '.repeat(n)}</sheets></workbook>`) }],
      ['many sheets', { workbook: enc(`<workbook><sheets>${'<sheet name="s" r:id="rId1"/>'.repeat(20_000)}</sheets></workbook>`) }],
      ['unclosed <Relationship>', { rels: enc(`<Relationships>${'<Relationship '.repeat(n)}</Relationships>`) }],
      ['long attribute', { workbook: enc(`<workbook><sheets><sheet name="${'a'.repeat(5_000_000)}" r:id="rId1"/></sheets></workbook>`) }],
      ['attribute spam', { workbook: enc(`<workbook><sheets><sheet ${'a="1" '.repeat(300_000)}/></sheets></workbook>`) }],
    ];
    for (const [label, extra] of cases) {
      await settle(label, () => importFromXlsx(workbookWithSheet('<worksheet><sheetData/></worksheet>', extra)), 3000);
    }
  });

  it('does not expand entities', async () => {
    const dtd =
      '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;"><!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;"><!ENTITY h "&g;&g;&g;&g;&g;&g;&g;&g;&g;&g;">]>';
    const sheet = `${dtd}<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&h;</t></is></c><c r="B1" t="s"><v>0</v></c></row></sheetData></worksheet>`;
    const shared = `${dtd}<sst><si><t>&h;</t></si></sst>`;
    const res = await settle('entities', () => importFromXlsx(workbookWithSheet(sheet, { shared })));
    expect(res.ok).toBe(true);
    if (res.ok) {
      const cell = res.value.sheets[0].matrix[0]?.[0];
      expect(String(cell).length).toBeLessThan(10);
    }
    // Character references that are huge, out of range or repeated many times.
    const refs = '&#x110000;&#xFFFFFFFFFF;&#99999999999999999;&#0;&#xD800;'.repeat(100_000);
    const r2 = await settle(
      'character references',
      () => importFromXlsx(workbookWithSheet(`<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${refs}</t></is></c></row></sheetData></worksheet>`)),
      8000
    );
    void r2;
  });
});

// ---------- XLSX: declared sizes and zip bombs ----------

describe('XLSX importer on declared sizes', () => {
  const sheetXml = new TextEncoder().encode(
    '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>'
  );
  const withSheet = (part: BuildPart): Uint8Array => {
    const base = readParts(validWorkbook(false)).filter((p) => p.name !== 'xl/worksheets/sheet1.xml');
    return buildZip([...base.map((p) => partOf(p.name, p.data, false)), part]);
  };

  it('does not allocate from a huge declared size on a small stored entry', async () => {
    for (const declared of [0xffffffff, 0x7fffffff, 0x40000000]) {
      const part: BuildPart = { ...partOf('xl/worksheets/sheet1.xml', sheetXml, false), declaredSize: declared, declaredComp: declared };
      await importSettles(`stored declared ${declared}`, withSheet(part));
    }
  });

  it('does not allocate from a huge declared size on a small deflated entry', async () => {
    for (const declared of [0xffffffff, 0x7fffffff, 0x40000000]) {
      const part: BuildPart = { ...partOf('xl/worksheets/sheet1.xml', sheetXml, true), declaredSize: declared };
      await importSettles(`deflated declared ${declared}`, withSheet(part));
    }
  });

  it('rejects an entry that inflates far past its declared size', async () => {
    // 61MB of zeros compresses to about 64KB. The header claims 1KB.
    const zeros = new Uint8Array(64 * 1024 * 1024);
    const part: BuildPart = { ...partOf('xl/worksheets/sheet1.xml', zeros, true), declaredSize: 1024 };
    const res = await settle('lying bomb', () => importFromXlsx(withSheet(part)), 8000);
    expect(res.ok, 'a lying size header must be rejected').toBe(false);
  });

  it('rejects an honestly declared entry that is far too large', async () => {
    // 300MB of zeros compresses to about 300KB and is declared truthfully.
    const zeros = new Uint8Array(300 * 1024 * 1024);
    const part = partOf('xl/worksheets/sheet1.xml', zeros, true);
    const bytes = withSheet(part);
    const before = memNow();
    const res = await settle('honest bomb', () => importFromXlsx(bytes), 15000);
    expect(res.ok, 'an oversized part must be rejected').toBe(false);
    expect(memNow() - before).toBeLessThan(MEMORY_BOUND + zeros.length);
  });

  it('copes with many tiny entries and repeated names', async () => {
    const many = Array.from({ length: 20_000 }, (_, i) => partOf(`junk/${i}.xml`, new Uint8Array(4), false));
    const base = readParts(validWorkbook(false)).map((p) => partOf(p.name, p.data, false));
    await importSettles('many entries', buildZip([...many, ...base]), 8000);
    const dupes = [...base, ...base, ...base];
    await importSettles('duplicate entries', buildZip(dupes));
  });
});

// ---------- regressions ----------
// Each test is named for a fault the fuzzing found in io-engine.ts.

describe('regressions found by fuzzing', () => {
  it('seed 24301: corrupt DEFLATE data rejects with a message, not an empty TypeError', async () => {
    const rng = new Rng(24301);
    const parts = readParts(validWorkbook(false)).map((p) => ({
      name: p.name,
      body: binaryBytes(rng, rng.int(1, 400)),
      method: 8 as const,
    }));
    const res = await settle('corrupt deflate', () => importFromXlsx(buildZip(parts)));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toMatch(/corrupt/i);
  });

  it('a local header offset past the end of the file is a clear error', async () => {
    const src = validWorkbook(false);
    const lay = layoutOf(src);
    const b = src.slice();
    for (const c of lay.central) new DataView(b.buffer).setUint32(c + 42, b.length - 3, true);
    const res = await settle('local offset', () => importFromXlsx(b));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toMatch(/Invalid XLSX/);
  });

  it('non integer row and column numbers are skipped, not thrown as a TypeError', async () => {
    const sheet =
      '<worksheet><sheetData><row r="abc"><c><v>1</v></c></row><row r="1.5"><c><v>2</v></c></row><row r="2"><c r="A2.5"><v>3</v></c></row></sheetData></worksheet>';
    const res = await settle('non integer refs', () => importFromXlsx(workbookWithSheet(sheet)));
    expect(res.ok).toBe(true);
  });

  it('unclosed cells, strings and styles are scanned in linear time', async () => {
    const n = 200_000;
    const res = await settle(
      'unclosed cells',
      () => importFromXlsx(workbookWithSheet(`<worksheet><sheetData><row r="1">${'<c>'.repeat(n)}</row></sheetData></worksheet>`)),
      3000
    );
    expect(res.ok).toBe(true);
  });
});

// ---------- XLSX: ZIP64 structures ----------

async function collect(chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const c of chunks) {
    parts.push(c);
    n += c.length;
  }
  const out = new Uint8Array(n);
  let pos = 0;
  for (const c of parts) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

interface Layout64 {
  eocd: number;
  locator: number;
  record: number;
  central: number[];
}

function layout64(bytes: Uint8Array): Layout64 {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  const locator = eocd - 20;
  const record = Number(v.getBigUint64(locator + 8, true));
  const total = Number(v.getBigUint64(record + 32, true));
  let p = Number(v.getBigUint64(record + 48, true));
  const central: number[] = [];
  for (let i = 0; i < total; i++) {
    central.push(p);
    p += 46 + v.getUint16(p + 28, true) + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return { eocd, locator, record, central };
}

const U64_VALUES = [
  0n,
  1n,
  0xffffffffn,
  0x100000000n,
  0x1fffffffffffffn,
  0x20000000000000n,
  0x7fffffffffffffffn,
  0xffffffffffffffffn,
];

describe('XLSX importer on ZIP64 archives', () => {
  const rows = [
    { id: '1', data: { name: 'Alpha', qty: 3, when: '2024-03-05', ok: true, total: 'a' } },
    { id: '2', data: { name: 'Beta & <Co>', qty: 4.5, when: '2024-12-31', ok: false, total: 'x' } },
  ] as GridRow<Rec>[];
  let stored64: Uint8Array;
  let packed64: Uint8Array;

  beforeAll(async () => {
    const sheets = [{ name: 'One', rows, columns: FUZZ_COLS }];
    stored64 = await collect(exportWorkbookToXlsxStream(sheets, { zip64: true }));
    packed64 = await collect(exportWorkbookToXlsxStream(sheets, { zip64: true, compress: true }));
  });

  it('imports the unmodified fixtures', async () => {
    for (const b of [stored64, packed64]) {
      const r = await importFromXlsx(b);
      expect(r.sheets.map((s) => s.name)).toEqual(['One']);
      expect(r.sheets[0].rows[0].Name).toBe('Alpha');
    }
  });

  it('copes with truncation of a ZIP64 archive', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored64 : packed64;
      const lay = layout64(src);
      const lens = [lay.record, lay.record + 1, lay.record + 55, lay.locator, lay.locator + 19, lay.eocd, src.length - 1];
      for (let i = 0; i < 6; i++) lens.push(rng.int(0, src.length));
      for (const len of lens) await importSettles(`zip64 truncate to ${len} seed ${seed}`, src.slice(0, len));
    });
  });

  it('copes with flipped bytes anywhere in a ZIP64 archive', async () => {
    await forSeeds(async (rng, seed) => {
      for (let round = 0; round < 8; round++) {
        const bytes = (rng.bool() ? stored64 : packed64).slice();
        for (let n = rng.int(1, 12); n > 0; n--) {
          const at = rng.int(0, bytes.length - 1);
          bytes[at] = rng.bool() ? bytes[at] ^ (1 << rng.int(0, 7)) : rng.int(0, 255);
        }
        await importSettles(`zip64 flip seed ${seed} round ${round}`, bytes);
      }
    });
  });

  it('copes with flipped bytes limited to the directory, ZIP64 record and locator', async () => {
    await forSeeds(async (rng, seed) => {
      for (let round = 0; round < 8; round++) {
        const bytes = (rng.bool() ? stored64 : packed64).slice();
        const lay = layout64(bytes);
        for (let n = rng.int(1, 6); n > 0; n--) {
          bytes[rng.int(lay.central[0], bytes.length - 1)] = rng.int(0, 255);
        }
        await importSettles(`zip64 directory flip seed ${seed} round ${round}`, bytes);
      }
    });
  });

  it('rejects hostile ZIP64 end records cleanly', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored64 : packed64;
      const lay = layout64(src);
      const fields: Array<[string, number]> = [
        ['record offset', lay.locator + 8],
        ['entries on disk', lay.record + 24],
        ['entries', lay.record + 32],
        ['directory size', lay.record + 40],
        ['directory offset', lay.record + 48],
      ];
      for (const [label, at] of fields) {
        for (const value of [...U64_VALUES, BigInt(rng.int(0, 0x7fffffff))]) {
          const b = src.slice();
          new DataView(b.buffer).setBigUint64(at, value, true);
          const res = await settle(`${label}=${value} seed ${seed}`, () => importFromXlsx(b));
          if (!res.ok) expect(res.error.message).toMatch(/Invalid XLSX|ZIP64/);
        }
      }
      for (const [label, at] of [['record signature', lay.record], ['locator signature', lay.locator]] as const) {
        const b = src.slice();
        new DataView(b.buffer).setUint32(at, 0x12345678, true);
        const res = await settle(`${label} seed ${seed}`, () => importFromXlsx(b));
        expect(res.ok, `${label} broken`).toBe(false);
      }
    });
  });

  it('rejects hostile ZIP64 extra fields cleanly', async () => {
    await forSeeds(async (rng, seed) => {
      const src = rng.bool() ? stored64 : packed64;
      const lay = layout64(src);
      const dv = new DataView(src.buffer, src.byteOffset);
      for (const c of lay.central) {
        const extra = c + 46 + dv.getUint16(c + 28, true);
        for (const [label, at] of [['size', extra + 4], ['compressed size', extra + 12], ['local offset', extra + 20]] as const) {
          for (const value of U64_VALUES) {
            const b = src.slice();
            new DataView(b.buffer).setBigUint64(at, value, true);
            const res = await settle(`extra ${label}=${value} seed ${seed}`, () => importFromXlsx(b));
            if (!res.ok) expect(res.error.message).toMatch(/Invalid XLSX|Unsupported|ZIP64/);
          }
        }
        for (const [label, rel, value] of [
          ['id', 0, rng.int(0, 0xffff)],
          ['length', 2, rng.pick([0, 8, 16, 23, 0xffff])],
        ] as const) {
          const b = src.slice();
          new DataView(b.buffer).setUint16(extra + rel, value, true);
          await importSettles(`extra ${label}=${value} seed ${seed}`, b);
        }
      }
    });
  }, 30000);

  it('rejects a sentinel size with no ZIP64 extra field', async () => {
    const lay = layout64(stored64);
    for (const [label, rel] of [['size', 24], ['compressed size', 20], ['local offset', 42]] as const) {
      const b = stored64.slice();
      const v = new DataView(b.buffer);
      for (const c of lay.central) {
        v.setUint32(c + rel, 0xffffffff, true);
        v.setUint16(c + 30, 0, true);
      }
      const res = await settle(`bare sentinel ${label}`, () => importFromXlsx(b));
      expect(res.ok, `bare sentinel ${label}`).toBe(false);
    }
  });

  it('does not allocate from a huge ZIP64 declared size', async () => {
    const lay = layout64(stored64);
    const dv = new DataView(stored64.buffer);
    const entry = lay.central[lay.central.length - 3]; // the worksheet
    const extra = entry + 46 + dv.getUint16(entry + 28, true);
    for (const big of [0x40000000n, 0x100000000n, 0x10000000000n, 0x1fffffffffffffn]) {
      const b = stored64.slice();
      const v = new DataView(b.buffer);
      v.setBigUint64(extra + 4, big, true);
      v.setBigUint64(extra + 12, big, true);
      await importSettles(`zip64 declared ${big}`, b);
    }
  });

  it('rejects a ZIP64 local offset past the end of the file', async () => {
    const lay = layout64(stored64);
    const dv = new DataView(stored64.buffer);
    const wb = lay.central[lay.central.length - 2]; // xl/workbook.xml
    const extra = wb + 46 + dv.getUint16(wb + 28, true);
    for (const off of [BigInt(stored64.length), 0x100000000n, 0x1fffffffffffffn]) {
      const b = stored64.slice();
      new DataView(b.buffer).setBigUint64(extra + 20, off, true);
      const res = await settle(`zip64 offset ${off}`, () => importFromXlsx(b));
      expect(res.ok, `zip64 offset ${off}`).toBe(false);
    }
  });
});
