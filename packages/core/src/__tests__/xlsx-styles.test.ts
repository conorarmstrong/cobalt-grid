// @vitest-environment node
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportToXlsxBytes, exportToXlsxStream, importFromXlsx } from '../index.js';
import { parseCellStyle, parseCssColor } from '../xlsx-styles.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;

/** Entries by name, read through the central directory */
function unzip(bytes: Uint8Array): Map<string, string> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const method = v.getUint16(p + 10, true);
    let compSize = v.getUint32(p + 20, true);
    const nl = v.getUint16(p + 28, true);
    let local = v.getUint32(p + 42, true);
    // A ZIP64 entry keeps size, compressed size and offset in its extra field
    if (compSize === 0xffffffff) {
      compSize = Number(v.getBigUint64(p + 46 + nl + 12, true));
      local = Number(v.getBigUint64(p + 46 + nl + 20, true));
    }
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const body = bytes.subarray(start, start + compSize);
    out.set(name, new TextDecoder().decode(method === 8 ? new Uint8Array(inflateRawSync(body)) : body));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

async function collect(chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  for await (const c of chunks) parts.push(c);
  const out = new Uint8Array(parts.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of parts) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

const rows = (n: number): GridRow<Rec>[] =>
  Array.from({ length: n }, (_, i) => ({ id: String(i), data: { name: `N${i}`, qty: i - 2 } }));

const cols: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  {
    key: 'qty',
    title: 'Qty',
    dataType: 'number',
    decimals: 1,
    cellStyle: (v) =>
      typeof v === 'number' && v < 0
        ? { color: '#c00', backgroundColor: 'rgba(255, 0, 0, 0.5)', fontWeight: 700, fontStyle: 'italic', textDecoration: 'underline line-through', textAlign: 'right', border: '2px solid red', fontSize: '14px', fontFamily: '"Fira Code", monospace' }
        : { color: 'var(--ok)', background: 'linear-gradient(red, blue)' },
  },
];

describe('parseCssColor', () => {
  it.each([
    ['#fff', 'FFFFFFFF'],
    ['#1a2B3c', 'FF1A2B3C'],
    ['#00000080', 'FF7F7F7F'],
    ['rgb(10, 20, 30)', 'FF0A141E'],
    ['rgb(10 20 30 / 50%)', 'FF858A8F'],
    ['rgba(0,0,0,0.5)', 'FF808080'],
    ['rgb(100%, 0%, 0%)', 'FFFF0000'],
    ['Red', 'FFFF0000'],
  ])('reads %s', (input, out) => expect(parseCssColor(input)).toBe(out));

  it.each(['var(--x)', 'linear-gradient(red, blue)', 'transparent', 'rgba(1,2,3,0)', '#12', 'rgb(1,2)', 'hsl(0,0%,0%)', '', 'notacolor'])(
    'leaves out %s',
    (input) => expect(parseCssColor(input)).toBeNull()
  );
  it('leaves out non text', () => expect(parseCssColor(5)).toBeNull());
});

describe('parseCellStyle', () => {
  it('reads kebab case names and weights', () => {
    const s = parseCellStyle({ 'font-weight': '600', 'background-color': '#eee', 'text-align': 'center' });
    expect(s).toMatchObject({ bold: true, fill: 'FFEEEEEE', align: 'center' });
    expect(parseCellStyle({ fontWeight: 400, color: 'red' })?.bold).toBe(false);
  });
  it('returns null when nothing can be used', () => {
    expect(parseCellStyle({ cursor: 'pointer' })).toBeNull();
    expect(parseCellStyle({ color: 'var(--x)' })).toBeNull();
    expect(parseCellStyle(undefined)).toBeNull();
  });
  it('turns a border into a style and colour', () => {
    expect(parseCellStyle({ borderBottom: '1px solid rgb(0, 0, 255)' })?.bottom).toEqual({ style: 'thin', color: 'FF0000FF' });
    expect(parseCellStyle({ border: '4px dashed #000' })?.left).toEqual({ style: 'mediumDashed', color: 'FF000000' });
    expect(parseCellStyle({ border: '1px solid red', borderTop: 'none' })?.top).toBeNull();
    expect(parseCellStyle({ border: '1px red' })).toBeNull();
  });
  it('converts font sizes to points and skips generic families', () => {
    expect(parseCellStyle({ fontSize: 16 })?.size).toBe(12);
    expect(parseCellStyle({ fontSize: '12pt' })?.size).toBe(12);
    expect(parseCellStyle({ fontFamily: 'system-ui, Arial' })?.name).toBe('Arial');
    expect(parseCellStyle({ fontFamily: 'sans-serif' })).toBeNull();
    expect(parseCellStyle({ fontFamily: "'Open Sans', sans-serif" })?.name).toBe('Open Sans');
  });
});

describe('XLSX cell styles', () => {
  it('writes fonts, fills, borders and cell formats in order, and keeps the number format', () => {
    const parts = unzip(exportToXlsxBytes(rows(5), cols, { sheetName: 'S' }));
    const styles = parts.get('xl/styles.xml') as string;
    const order = ['<numFmts', '<fonts', '<fills', '<borders', '<cellStyleXfs', '<cellXfs', '<cellStyles'].map((t) => styles.indexOf(t));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(styles).toContain('<b/><i/><strike/><u/><sz val="10.5"/><color rgb="FFCC0000"/><name val="Fira Code"/></font>');
    expect(styles).toContain('<fgColor rgb="FFFF8080"/>');
    expect(styles).toContain('<left style="medium"><color rgb="FFFF0000"/></left>');
    expect(styles).toContain('horizontal="right"');
    expect(styles).toMatch(/applyNumberFormat="1"/);
    // counts agree with what is listed
    for (const tag of ['fonts', 'fills', 'borders', 'cellXfs']) {
      const m = new RegExp(`<${tag} count="(\\d+)">(.*?)</${tag}>`).exec(styles) as RegExpExecArray;
      const inner = tag === 'cellXfs' ? /<xf /g : tag === 'fonts' ? /<font>/g : tag === 'fills' ? /<fill>/g : /<border>/g;
      expect(Number(m[1])).toBe((m[2].match(inner) ?? []).length);
    }
  });

  it('shares one cell format between cells with the same style', () => {
    const parts = unzip(exportToXlsxBytes(rows(10), cols, { sheetName: 'S' }));
    const sheet = parts.get('xl/worksheets/sheet1.xml') as string;
    const used = new Set([...sheet.matchAll(/<c r="B(?:[2-9]|\d\d)" s="(\d+)"/g)].map((m) => m[1]));
    // negative values share one format, the others have a style that cannot be read and so use the plain number one
    expect(used.size).toBeLessThanOrEqual(2);
  });

  it('writes the plain file when styles is false, the same as a column with no cellStyle', () => {
    const plain = unzip(exportToXlsxBytes(rows(5), cols.map(({ cellStyle: _c, ...c }) => c), { sheetName: 'S' }));
    const off = unzip(exportToXlsxBytes(rows(5), cols, { sheetName: 'S', styles: false }));
    expect(off.get('xl/styles.xml')).toBe(plain.get('xl/styles.xml'));
    expect(off.get('xl/worksheets/sheet1.xml')).toBe(plain.get('xl/worksheets/sheet1.xml'));
  });

  it('writes a styled empty cell so a fill shows', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', cellStyle: () => ({ backgroundColor: '#ff0' }) }];
    const sheet = unzip(exportToXlsxBytes([{ id: '1', data: { a: null } }], c, { sheetName: 'S' })).get('xl/worksheets/sheet1.xml') as string;
    expect(sheet).toMatch(/<c r="A2" s="\d+"\/>/);
  });

  it('gives the streaming writer the same styles, and both files read back', async () => {
    const data = rows(6);
    const bytes = exportToXlsxBytes(data, cols, { sheetName: 'S' });
    const streamed = await collect(exportToXlsxStream(data, cols, { sheetName: 'S' }));
    const a = unzip(bytes).get('xl/styles.xml') as string;
    const b = unzip(streamed).get('xl/styles.xml') as string;
    expect(b).toBe(a);
    for (const file of [bytes, streamed]) {
      const book = await importFromXlsx(file);
      expect(book.sheets[0].rows.map((r) => r.Qty)).toEqual([-2, -1, 0, 1, 2, 3]);
    }
  });

  it('keeps a bold group row bold with a style', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', cellStyle: () => ({ color: '#00f' }) }];
    const group: GridRow<Rec> = { id: 'g', data: {}, kind: 'group', groupValue: 'G' } as GridRow<Rec>;
    const styles = unzip(exportToXlsxBytes([group, { id: '1', data: { a: 'x' } }], c, { sheetName: 'S' })).get('xl/styles.xml') as string;
    expect(styles).toContain('<font><sz val="11"/><color rgb="FF0000FF"/><name val="Calibri"/><family val="2"/></font>');
  });
});
