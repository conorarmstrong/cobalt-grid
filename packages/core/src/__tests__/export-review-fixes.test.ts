// @vitest-environment node
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  exportToJSON,
  exportToXlsxBytes,
  exportToXlsxStream,
  importFromCSV,
  importFromXlsx,
} from '../index.js';
import { ZipStreamWriter } from '../zip-writer.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;

const row = (id: string, data: Rec): GridRow<Rec> => ({ id, data });

function unzip(bytes: Uint8Array): Map<string, string> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const body = bytes.subarray(start, start + compSize);
    const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body;
    out.set(name, new TextDecoder().decode(data));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

const sheetOf = (bytes: Uint8Array): string => unzip(bytes).get('xl/worksheets/sheet1.xml') ?? '';
const merges = (sheet: string): string[] => [...sheet.matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1]);

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('merged cells', () => {
  it('does not overlap a colSpan with a column an earlier rowSpan covers', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', colSpan: (r) => (r.id === '2' ? 2 : 1) },
      { key: 'b', title: 'B', rowSpan: (r) => (r.id === '1' ? 3 : 1) },
    ];
    const rows = [1, 2, 3].map((n) => row(String(n), { a: `a${n}`, b: `b${n}` }));
    const found = merges(sheetOf(exportToXlsxBytes(rows, cols, { mergeCells: true })));
    expect(found).toEqual(['B2:B4']);
  });

  it('never lets a rowSpan run across a group row, and keeps every data cell', async () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', rowSpan: (r) => (r.id === '1' ? 2 : 1) },
      { key: 'b', title: 'B' },
    ];
    const group = { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G' } as unknown as GridRow<Rec>;
    const rows = [row('1', { a: 'one', b: 1 }), group, row('2', { a: 'two', b: 2 }), row('3', { a: 'three', b: 3 })];
    const bytes = exportToXlsxBytes(rows, cols, { mergeCells: true });
    expect(merges(sheetOf(bytes))).toEqual([]);
    const back = await importFromXlsx(bytes);
    expect(back.sheets[0].matrix.map((r) => r[0])).toEqual(['A', 'one', 'G', 'two', 'three']);
  });

  it('still merges a rowSpan that stays inside one run of data rows', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', rowSpan: (r) => (r.id === '2' ? 5 : 1) }];
    const group = { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G' } as unknown as GridRow<Rec>;
    const rows = [group, row('2', { a: 'x' }), row('3', { a: 'y' }), row('4', { a: 'z' })];
    expect(merges(sheetOf(exportToXlsxBytes(rows, cols, { mergeCells: true })))).toEqual(['A3:A5']);
  });
});

describe('XLSX import formulas', () => {
  it('reads a formula that has a cached value', async () => {
    const r = row('1', { a: 2, b: null });
    r.formulas = { b: '=A1*3' };
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
    ];
    const bytes = exportToXlsxBytes([r], cols, { formulaValue: () => 6 });
    expect(sheetOf(bytes)).toContain('<v>6</v>');
    expect((await importFromXlsx(bytes)).sheets[0].rows[0].B).toBe(6);
    expect((await importFromXlsx(bytes, { formulas: 'values' })).sheets[0].rows[0].B).toBe(6);
    const back = await importFromXlsx(bytes, { formulas: 'text' });
    expect(back.sheets[0].rows[0].B).toBe('=A1*3');
  });

  it('returns formula text by default when the file holds no cached value', async () => {
    const r = row('1', { a: 2, b: null });
    r.formulas = { b: '=A1*3' };
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
    ];
    const back = await importFromXlsx(exportToXlsxBytes([r], cols));
    expect(back.sheets[0].rows[0].B).toBe('=A1*3');
  });

  it('keeps the cached value of a shared formula child with an empty body', async () => {
    const xml =
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>H</t></is></c></row>' +
      '<row r="2"><c r="A2"><f t="shared" ref="A2:A3" si="0">1+1</f><v>2</v></c></row>' +
      '<row r="3"><c r="A3"><f t="shared" si="0"/><v>5</v></c></row></sheetData></worksheet>';
    const bytes = minimalXlsx(xml);
    expect((await importFromXlsx(bytes)).sheets[0].matrix.map((r) => r[0])).toEqual(['H', 2, 5]);
    const back = await importFromXlsx(bytes, { formulas: 'text' });
    expect(back.sheets[0].matrix.map((r) => r[0])).toEqual(['H', '=1+1', 5]);
  });
});

/** A stored workbook with one sheet, built by hand. */
function minimalXlsx(sheetXml: string): Uint8Array {
  const zip = new ZipStreamWriter();
  const enc = new TextEncoder();
  const out: Uint8Array[] = [];
  const parts: Array<[string, string]> = [
    ['xl/workbook.xml', '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    [
      'xl/_rels/workbook.xml.rels',
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ],
    ['xl/worksheets/sheet1.xml', sheetXml],
  ];
  for (const [name, text] of parts) {
    const raw = enc.encode(text);
    out.push(zip.begin(name, 0), zip.track(raw, raw), zip.end());
  }
  out.push(zip.finish());
  const total = out.reduce((n, p) => n + p.length, 0);
  const all = new Uint8Array(total);
  let at = 0;
  for (const p of out) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

describe('XLSX import limits', () => {
  it('rejects a workbook whose parts together inflate past the total cap', async () => {
    const zip = new ZipStreamWriter();
    const enc = new TextEncoder();
    const out: Uint8Array[] = [];
    const sheets = [1, 2, 3].map((n) => `<sheet name="S${n}" sheetId="${n}" r:id="rId${n}"/>`).join('');
    const rels = [1, 2, 3].map((n) => `<Relationship Id="rId${n}" Target="worksheets/sheet${n}.xml"/>`).join('');
    const small: Array<[string, string]> = [
      ['xl/workbook.xml', `<workbook><sheets>${sheets}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<Relationships>${rels}</Relationships>`],
    ];
    for (const [name, text] of small) {
      const raw = enc.encode(text);
      out.push(zip.begin(name, 0), zip.track(raw, raw), zip.end());
    }
    // Zeros deflate to almost nothing, so the file stays small while each part inflates to 200 MiB
    const big = new Uint8Array(200 * 1024 * 1024);
    const packed = deflateRawSync(big);
    for (let n = 1; n <= 3; n++) out.push(zip.begin(`xl/worksheets/sheet${n}.xml`, 8), zip.track(big, packed), zip.end());
    out.push(zip.finish());
    const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of out) {
      all.set(p, at);
      at += p.length;
    }
    // Each part is under the per-part cap. Together they pass the total.
    await expect(importFromXlsx(all)).rejects.toThrow(/parts are too large/);
  });

  it('rejects a single part past 256 MiB', async () => {
    const zip = new ZipStreamWriter();
    const big = new Uint8Array(257 * 1024 * 1024);
    const out = [zip.begin('xl/workbook.xml', 8), zip.track(big, deflateRawSync(big)), zip.end(), zip.finish()];
    const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of out) {
      all.set(p, at);
      at += p.length;
    }
    await expect(importFromXlsx(all)).rejects.toThrow(/too large to read/);
  });
});

describe('pictures', () => {
  const cols: ColumnDef<Rec>[] = [{ key: 'img', title: 'Img' }];

  it('stops adding pictures past the count cap', () => {
    // Distinct, valid pictures: vary the trailing bytes of the data
    const rows = Array.from({ length: 1100 }, (_, i) => {
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, i >> 8, i & 255, 1, 2]);
      return row(String(i), { img: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` });
    });
    const files = unzip(exportToXlsxBytes(rows, cols, { images: true }));
    const media = [...files.keys()].filter((k) => k.startsWith('xl/media/'));
    expect(media).toHaveLength(1000);
  });

  it('stops adding pictures past the total byte cap', () => {
    const rows = Array.from({ length: 20 }, (_, i) => {
      const bytes = new Uint8Array(1_800_000);
      bytes.set([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, i]);
      return row(String(i), { img: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` });
    });
    const files = unzip(exportToXlsxBytes(rows, cols, { images: true }));
    const media = [...files.keys()].filter((k) => k.startsWith('xl/media/'));
    expect(media.length).toBeGreaterThan(0);
    expect(media.length).toBeLessThan(20);
    expect(media.length * 1_800_000).toBeLessThanOrEqual(32 * 1024 * 1024);
  });

  it('does not decode a rejected picture again', () => {
    const png = (i: number) => {
      const bytes = new Uint8Array(1_800_000);
      bytes.set([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, i]);
      return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
    };
    // 20 distinct pictures pass the byte cap, then the last one repeats 50 times
    const urls = [...Array.from({ length: 20 }, (_, i) => png(i)), ...Array.from({ length: 50 }, () => png(19))];
    const rows = urls.map((u, i) => row(String(i), { img: u }));
    const decode = vi.spyOn(globalThis, 'atob');
    try {
      exportToXlsxBytes(rows, cols, { images: true });
      expect(decode).toHaveBeenCalledTimes(20);
    } finally {
      decode.mockRestore();
    }
  });

  it('does not decode any picture once the count cap is reached', () => {
    const rows = Array.from({ length: 1100 }, (_, i) => {
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, i >> 8, i & 255, 1, 2]);
      return row(String(i), { img: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` });
    });
    const decode = vi.spyOn(globalThis, 'atob');
    try {
      exportToXlsxBytes(rows, cols, { images: true });
      expect(decode).toHaveBeenCalledTimes(1000);
    } finally {
      decode.mockRestore();
    }
  });

  it('does not export a masked column as a picture or a link', () => {
    const masked: ColumnDef<Rec>[] = [{ key: 'img', title: 'Img', dataType: 'masked' }];
    const files = unzip(exportToXlsxBytes([row('1', { img: PNG })], masked, { images: true }));
    expect([...files.keys()].some((k) => k.startsWith('xl/media/'))).toBe(false);
    const link: ColumnDef<Rec>[] = [{ key: 'u', title: 'U', dataType: 'masked' }];
    const out = unzip(exportToXlsxBytes([row('1', { u: 'https://secret.example/token' })], link, { hyperlinks: true }));
    expect(out.has('xl/worksheets/_rels/sheet1.xml.rels')).toBe(false);
    expect([...out.values()].join('')).not.toContain('secret.example');
  });
});

describe('__proto__ keys', () => {
  it('keeps a __proto__ CSV header as an own column', () => {
    const res = importFromCSV('__proto__,b\nx,y');
    expect(Object.keys(res.records[0])).toEqual(['__proto__', 'b']);
    expect(Object.getPrototypeOf(res.records[0])).toBe(Object.prototype);
    expect(Object.getOwnPropertyDescriptor(res.records[0], '__proto__')?.value).toBe('x');
  });

  it('keeps a __proto__ XLSX header as an own column', async () => {
    const xml =
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>__proto__</t></is></c></row>' +
      '<row r="2"><c r="A2" t="inlineStr"><is><t>v</t></is></c></row></sheetData></worksheet>';
    const back = await importFromXlsx(minimalXlsx(xml));
    expect(Object.getOwnPropertyDescriptor(back.sheets[0].rows[0], '__proto__')?.value).toBe('v');
  });

  it('writes a __proto__ column to JSON', () => {
    const json = exportToJSON([row('1', { ['__proto__']: 'x' })], [{ key: '__proto__', title: 'P' }], { pretty: false });
    expect(json).toContain('"__proto__":"x"');
  });
});

describe('small fixes', () => {
  it('falls back to now for an invalid created date', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
    expect(() => exportToXlsxBytes([row('1', { a: 1 })], cols, { created: new Date(NaN) })).not.toThrow();
  });

  it('strips control characters from sheet names', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
    const files = unzip(exportToXlsxBytes([row('1', { a: 1 })], cols, { sheetName: 'Re\u0001po\u001frt\u007f' }));
    expect(files.get('xl/workbook.xml')).toContain('name="Report"');
  });

  it('keeps the clear error for a direct writer entry past the limit without zip64', () => {
    const zip = new ZipStreamWriter({ limit: 10 });
    zip.begin('a.bin', 0);
    const data = new Uint8Array(20);
    expect(() => zip.track(data, data)).toThrow(/zip64: true/);
    const wide = new ZipStreamWriter({ limit: 10 });
    wide.begin('a.bin', 0, true);
    expect(() => wide.track(data, data)).not.toThrow();
  });

  it('opens the streamed sheet part with ZIP64 so it cannot fail mid-stream', async () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
    const rows = Array.from({ length: 300 }, (_, i) => row(String(i), { a: i }));
    for (const compress of [false, true]) {
      const chunks: Uint8Array[] = [];
      for await (const c of exportToXlsxStream(rows, cols, { zip64Limit: 2000, compress })) chunks.push(c);
      const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) {
        all.set(c, at);
        at += c.length;
      }
      // Local header versions: 45 means the entry announces ZIP64
      const text = new TextDecoder('latin1').decode(all);
      const v = new DataView(all.buffer);
      const versions = new Map<string, number>();
      for (let at = text.indexOf('PK\x03\x04'); at >= 0; at = text.indexOf('PK\x03\x04', at + 4)) {
        const name = text.slice(at + 30, at + 30 + v.getUint16(at + 26, true));
        if (/^[[\w]/.test(name) && !versions.has(name)) versions.set(name, v.getUint16(at + 4, true));
      }
      expect(versions.get('xl/worksheets/sheet1.xml')).toBe(45);
      expect(versions.get('[Content_Types].xml')).toBe(20);
      const back = await importFromXlsx(all);
      expect(back.sheets[0].rows).toHaveLength(300);
    }
  });
});


describe('CSV grouped headers', () => {
  const cols: ColumnDef<Record<string, unknown>>[] = [
    { key: 'a', title: 'A', groupHeader: ['G, one', 'H'] },
    { key: 'b', title: 'B', groupHeader: ['G, one'] },
    { key: 'c', title: 'C' },
  ];
  it('is off by default', async () => {
    const { exportToCSV } = await import('../text-writers.js');
    expect(exportToCSV([], cols)).toBe('A,B,C');
  });
  it('writes a row per level with the name in the first column of the group', async () => {
    const { exportToCSV } = await import('../text-writers.js');
    expect(exportToCSV([], cols, { groupHeaders: true })).toBe('"G, one",,\r\nH,,\r\nA,B,C');
  });
  it('writes none without headers', async () => {
    const { exportToCSV } = await import('../text-writers.js');
    expect(exportToCSV([], cols, { groupHeaders: true, includeHeaders: false })).toBe('');
  });
});
