// @vitest-environment node
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  exportToXlsxBytes,
  exportToXlsxStream,
  exportWorkbookToXlsxStream,
  importFromXlsx,
  xlsxStreamToReadableStream,
} from '../io-engine.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;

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

const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  { key: 'when', title: 'When', dataType: 'date' },
  { key: 'ok', title: 'OK', dataType: 'boolean' },
  { key: 'total', title: 'Total' },
];

const sampleRows = (n: number): GridRow<Rec>[] =>
  Array.from({ length: n }, (_, i) => ({
    id: String(i),
    data: {
      name: i % 7 === 0 ? `  padded <${i}> & "q"  ` : `Name ${i}`,
      qty: i * 1.5,
      when: i % 2 ? '2024-03-05' : new Date(Date.UTC(2024, 0, 1, 12, 30)),
      ok: i % 3 === 0,
      total: i % 5 === 0 ? null : `t${i}`,
    },
  }));

interface Entry {
  name: string;
  method: number;
  data: Uint8Array;
  zip64: boolean;
}

/** Read an archive through its central directory, ZIP64 aware, and check each CRC. */
function readEntries(bytes: Uint8Array): Entry[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = bytes.length - 22;
  while (v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  let total = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  if (p === 0xffffffff || total === 0xffff) {
    const rec = Number(v.getBigUint64(eocd - 20 + 8, true));
    expect(v.getUint32(rec, true)).toBe(0x06064b50);
    total = Number(v.getBigUint64(rec + 32, true));
    p = Number(v.getBigUint64(rec + 48, true));
  }
  const out: Entry[] = [];
  for (let i = 0; i < total; i++) {
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    let comp = v.getUint32(p + 20, true);
    let size = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true);
    const el = v.getUint16(p + 30, true);
    let lo = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    let zip64 = false;
    if (size === 0xffffffff || comp === 0xffffffff || lo === 0xffffffff) {
      zip64 = true;
      let q = p + 46 + nl + 4;
      if (size === 0xffffffff) {
        size = Number(v.getBigUint64(q, true));
        q += 8;
      }
      if (comp === 0xffffffff) {
        comp = Number(v.getBigUint64(q, true));
        q += 8;
      }
      if (lo === 0xffffffff) lo = Number(v.getBigUint64(q, true));
    }
    const start = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true);
    const body = bytes.subarray(start, start + comp);
    const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body.slice();
    expect(data.length, `${name} size`).toBe(size);
    expect(crc32(data), `${name} crc`).toBe(crc);
    out.push({ name, method, data, zip64 });
    p += 46 + nl + el + v.getUint16(p + 32, true);
  }
  return out;
}

function crc32(buf: Uint8Array): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

describe('streaming XLSX export', () => {
  it('round trips through the importer with the same cells as the synchronous writer', async () => {
    const rows = sampleRows(300);
    const streamed = await importFromXlsx(await collect(exportToXlsxStream(rows, COLS)));
    const sync = await importFromXlsx(exportToXlsxBytes(rows, COLS));
    expect(streamed.sheets[0].name).toBe('CobaltGrid');
    expect(streamed.sheets[0].matrix).toEqual(sync.sheets[0].matrix);
    expect(streamed.sheets[0].headers).toEqual(sync.sheets[0].headers);
  });

  it('accepts async iterables and does not need the rows up front', async () => {
    async function* gen(): AsyncGenerator<GridRow<Rec>> {
      for (const r of sampleRows(50)) yield r;
    }
    const out = await importFromXlsx(await collect(exportToXlsxStream(gen(), COLS, 'Live')));
    expect(out.sheets[0].name).toBe('Live');
    expect(out.sheets[0].rows).toHaveLength(50);
  });

  it('emits many chunks and skips group-less empty input cleanly', async () => {
    const chunks: Uint8Array[] = [];
    for await (const c of exportToXlsxStream(sampleRows(2000), COLS, { chunkSize: 2000 })) chunks.push(c);
    expect(chunks.length).toBeGreaterThan(20);
    const empty = await importFromXlsx(await collect(exportToXlsxStream([], COLS)));
    expect(empty.sheets[0].rows).toEqual([]);
    expect(empty.sheets[0].headers).toEqual(['Name', 'Qty', 'When', 'OK', 'Total']);
  });

  it('writes several sheets, formulas, outlines and an autofilter', async () => {
    const rows: GridRow<Rec>[] = [
      { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G', groupField: 'name' } as unknown as GridRow<Rec>,
      { id: '1', data: { name: 'a', qty: 2, when: null, ok: null, total: null }, depth: 1, formulas: { total: '=B1*2' } },
    ];
    const bytes = await collect(
      exportWorkbookToXlsxStream(
        [
          { name: 'One', rows, columns: COLS, autoFilter: true, maxOutlineLevel: 1 },
          { name: 'Two', rows: sampleRows(3), columns: COLS },
        ],
        { compress: true }
      )
    );
    const entries = readEntries(bytes);
    const sheet = new TextDecoder().decode(entries.find((e) => e.name === 'xl/worksheets/sheet1.xml')!.data);
    expect(sheet).toContain('outlineLevel="1"');
    expect(sheet).toContain('outlineLevelRow="1"');
    expect(sheet).toContain('<autoFilter ref="A1:E3"/>');
    expect(sheet).toContain('<f>B2*2</f>');
    const wb = new TextDecoder().decode(entries.find((e) => e.name === 'xl/workbook.xml')!.data);
    expect(wb).toContain("'One'!$A$1:$E$3");
    const back = await importFromXlsx(bytes);
    expect(back.sheets.map((s) => s.name)).toEqual(['One', 'Two']);
    expect(back.sheets[1].rows).toHaveLength(3);
  });

  it('compresses with chunks that join into one valid DEFLATE stream', async () => {
    const rows = sampleRows(3000);
    // One time for both, or they differ when the clock ticks between them
    const created = new Date(0);
    const stored = await collect(exportToXlsxStream(rows, COLS, { chunkSize: 4000, created }));
    const packed = await collect(exportToXlsxStream(rows, COLS, { chunkSize: 4000, created, compress: true }));
    expect(packed.length).toBeLessThan(stored.length);
    const a = readEntries(stored);
    const b = readEntries(packed);
    expect(b.every((e) => e.method === 8)).toBe(true);
    expect(b.map((e) => e.name)).toEqual(a.map((e) => e.name));
    for (let i = 0; i < a.length; i++) expect(b[i].data).toEqual(a[i].data);
    const back = await importFromXlsx(packed);
    expect(back.sheets[0].rows).toHaveLength(3000);
  }, 20_000);

  it('writes data descriptors with correct sizes and CRCs', async () => {
    const bytes = await collect(exportToXlsxStream(sampleRows(100), COLS));
    const entries = readEntries(bytes);
    expect(entries.every((e) => !e.zip64)).toBe(true);
    const v = new DataView(bytes.buffer);
    expect(v.getUint16(6, true) & 0x08).toBe(0x08);
  });

  it('forces ZIP64 and the importer reads it back', async () => {
    const rows = sampleRows(500);
    for (const compress of [false, true]) {
      const bytes = await collect(exportToXlsxStream(rows, COLS, { zip64: true, compress }));
      const entries = readEntries(bytes);
      expect(entries.every((e) => e.zip64)).toBe(true);
      const back = await importFromXlsx(bytes);
      const sync = await importFromXlsx(exportToXlsxBytes(rows, COLS));
      expect(back.sheets[0].matrix).toEqual(sync.sheets[0].matrix);
    }
  });

  it('switches to ZIP64 on its own when a limit is passed', async () => {
    const rows = sampleRows(400);
    const small = await collect(exportToXlsxStream(rows, COLS));
    expect(readEntries(small).some((e) => e.zip64)).toBe(false);
    // Lower the limit so the worksheet and the directory offset cross it.
    const bytes = await collect(exportToXlsxStream(rows, COLS, { zip64Limit: 5000 }));
    const entries = readEntries(bytes);
    const flagged = entries.filter((e) => e.zip64).map((e) => e.name);
    expect(flagged).toContain('xl/worksheets/sheet1.xml');
    expect(flagged).not.toContain('[Content_Types].xml');
    const back = await importFromXlsx(bytes);
    expect(back.sheets[0].rows).toHaveLength(400);
  });

  it('uses a ZIP64 end record when the entry count passes the limit', async () => {
    const bytes = await collect(exportToXlsxStream(sampleRows(2), COLS, { zip64Limit: 5 }));
    const v = new DataView(bytes.buffer);
    expect(v.getUint32(bytes.length - 22 + 16, true)).toBe(0xffffffff);
    expect(v.getUint16(bytes.length - 22 + 10, true)).toBe(0xffff);
    const back = await importFromXlsx(bytes);
    expect(back.sheets[0].rows).toHaveLength(2);
  });

  it('leaves the synchronous writer unchanged', () => {
    const a = exportToXlsxBytes(sampleRows(20), COLS, { created: new Date(0) });
    const b = exportToXlsxBytes(sampleRows(20), COLS, { created: new Date(0) });
    expect(a).toEqual(b);
    const parts = readEntries(a).map((e) => e.name);
    expect(parts).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'docProps/app.xml',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/sharedStrings.xml',
      'xl/worksheets/sheet1.xml',
    ]);
  });

  it('wraps the chunks in a ReadableStream', async () => {
    const rows = sampleRows(200);
    const stream = xlsxStreamToReadableStream(exportToXlsxStream(rows, COLS, { chunkSize: 3000 }));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    let n = 0;
    for (const c of chunks) n += c.length;
    const all = new Uint8Array(n);
    let pos = 0;
    for (const c of chunks) {
      all.set(c, pos);
      pos += c.length;
    }
    const back = await importFromXlsx(all);
    expect(back.sheets[0].rows).toHaveLength(200);
  });

  it('stops reading rows when the stream is cancelled', async () => {
    let pulled = 0;
    function* gen(): Generator<GridRow<Rec>> {
      for (let i = 0; i < 1_000_000; i++) {
        pulled++;
        yield { id: String(i), data: { name: 'x', qty: i, when: null, ok: null, total: null } };
      }
    }
    const stream = xlsxStreamToReadableStream(exportToXlsxStream(gen(), COLS));
    const reader = stream.getReader();
    await reader.read();
    await reader.read();
    await reader.read();
    await reader.cancel();
    expect(pulled).toBeLessThan(50_000);
  });
});

describe('streaming XLSX export at scale', () => {
  it('writes 1,000,000 rows by 10 columns within a memory ceiling', async () => {
    const ROWS = 1_000_000;
    const cols: ColumnDef<Rec>[] = [
      { key: 'id', title: 'Id', dataType: 'number' },
      { key: 'name', title: 'Name' },
      { key: 'city', title: 'City' },
      { key: 'qty', title: 'Qty', dataType: 'number' },
      { key: 'price', title: 'Price', dataType: 'currency' },
      { key: 'when', title: 'When', dataType: 'date' },
      { key: 'ok', title: 'OK', dataType: 'boolean' },
      { key: 'note', title: 'Note' },
      { key: 'rate', title: 'Rate', dataType: 'percent' },
      { key: 'code', title: 'Code' },
    ];
    // Rows are made on demand, so the input itself never holds more than one row.
    function* rows(): Generator<GridRow<Rec>> {
      for (let i = 0; i < ROWS; i++) {
        yield {
          id: String(i),
          data: {
            id: i,
            name: `Customer ${i}`,
            city: `City ${i % 997}`,
            qty: i % 100,
            price: (i % 10000) / 100,
            when: '2024-05-17',
            ok: i % 2 === 0,
            note: `note ${i} with <markup> & text`,
            rate: (i % 100) / 100,
            code: `C-${i.toString(36)}`,
          },
        };
      }
    }
    const mem = (): number => {
      const m = process.memoryUsage();
      return m.heapUsed + m.external + m.arrayBuffers;
    };
    const baseline = mem();
    let peak = 0;
    let total = 0;
    let chunks = 0;
    let rowEnds = 0;
    const decoder = new TextDecoder();
    let inSheet = false;
    for await (const chunk of exportToXlsxStream(rows(), cols)) {
      total += chunk.length;
      chunks++;
      // The worksheet is the only large entry. Its chunks are whole rows.
      if (chunk.length > 1000 && chunk[0] === 0x3c) {
        inSheet = true;
        const text = decoder.decode(chunk);
        let at = text.indexOf('</row>');
        while (at >= 0) {
          rowEnds++;
          at = text.indexOf('</row>', at + 6);
        }
      }
      if (chunks % 50 === 0) peak = Math.max(peak, mem() - baseline);
    }
    expect(inSheet).toBe(true);
    expect(rowEnds).toBe(ROWS + 1);
    expect(total).toBeGreaterThan(100 * 1024 * 1024);
    // The file is over 100 MB. Holding it, or its sheet string, would blow far past this.
    expect(peak, `peak ${Math.round(peak / 1048576)} MB`).toBeLessThan(150 * 1024 * 1024);
  }, 600_000);
});
