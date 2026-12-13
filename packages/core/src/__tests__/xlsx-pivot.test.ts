import { describe, it, expect } from 'vitest';
import { exportPivotToXlsx, importFromXlsx, type ColumnDef, type GridRow, type PivotConfig } from '../index';
import { buildPivotTable } from '../enterprise-engine.js';
import { readZipDirectory, readZipEntry } from '../xlsx-read-kit.js';

interface Sale {
  id: string;
  region: string;
  country: string;
  when: string;
  revenue: number;
  note: string | null;
}
const data: Sale[] = [
  { id: '1', region: 'EMEA', country: 'UK', when: '2023-02-14', revenue: 100, note: 'a & b' },
  { id: '2', region: 'EMEA', country: 'UK', when: '2024-01-03', revenue: 40.5, note: null },
  { id: '3', region: 'EMEA', country: 'FR', when: '2024-05-20', revenue: 60, note: 'x<y' },
  { id: '4', region: 'AMER', country: 'US', when: '2023-11-30', revenue: 300, note: null },
  { id: '5', region: 'AMER', country: 'CA', when: '2024-02-29', revenue: 20, note: 'z' },
];
const rows: GridRow<Sale>[] = data.map((d) => ({ id: d.id, data: d, kind: 'data' }));
const cols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'country', title: 'Country' },
  { key: 'when', title: 'When', dataType: 'date' },
  { key: 'revenue', title: 'Revenue', dataType: 'number' },
  { key: 'note', title: 'Note' },
];
const cfg = (extra: Partial<PivotConfig> = {}): PivotConfig => ({
  enabled: true,
  rowGroupColumns: ['region'],
  pivotColumns: ['country'],
  valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
  showRowTotals: true,
  showGrandTotal: true,
  ...extra,
});

async function unzip(bytes: Uint8Array): Promise<Map<string, string>> {
  const dir = readZipDirectory(bytes);
  const out = new Map<string, string>();
  for (const e of dir.values()) out.set(e.name, new TextDecoder().decode((await readZipEntry(bytes, dir, e.name))!));
  return out;
}

function parse(xml: string, name: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror').length, `${name} is well formed`).toBe(0);
  return doc;
}

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const all = (d: Document, tag: string) => Array.from(d.getElementsByTagNameNS(NS, tag));

describe('7.314 native Excel pivot table', () => {
  it('writes every part, each well formed', async () => {
    const { bytes } = exportPivotToXlsx(rows, cols, cfg());
    const files = await unzip(bytes);
    expect([...files.keys()].sort()).toEqual(
      [
        '[Content_Types].xml',
        '_rels/.rels',
        'docProps/app.xml',
        'docProps/core.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels',
        'xl/pivotCache/pivotCacheDefinition1.xml',
        'xl/pivotCache/pivotCacheRecords1.xml',
        'xl/pivotTables/_rels/pivotTable1.xml.rels',
        'xl/pivotTables/pivotTable1.xml',
        'xl/styles.xml',
        'xl/workbook.xml',
        'xl/worksheets/_rels/sheet1.xml.rels',
        'xl/worksheets/sheet1.xml',
        'xl/worksheets/sheet2.xml',
      ].sort()
    );
    for (const [name, xml] of files) parse(xml, name);
  });

  it('has relationships that all resolve, and a content type for every part', async () => {
    const files = await unzip(exportPivotToXlsx(rows, cols, cfg()).bytes);
    const types = parse(files.get('[Content_Types].xml')!, 'types');
    const overrides = new Set(Array.from(types.getElementsByTagName('Override')).map((o) => o.getAttribute('PartName')));
    for (const name of files.keys()) {
      if (name === '[Content_Types].xml' || name.endsWith('.rels')) continue;
      expect(overrides.has(`/${name}`), `content type for ${name}`).toBe(true);
    }
    for (const o of overrides) expect(files.has(o!.slice(1)), `part for ${o}`).toBe(true);
    for (const [name, xml] of files) {
      if (!name.endsWith('.rels')) continue;
      const base = name === '_rels/.rels' ? '' : name.replace(/_rels\/([^/]+)\.rels$/, '');
      for (const r of Array.from(parse(xml, name).getElementsByTagName('Relationship'))) {
        const target = r.getAttribute('Target')!;
        const parts = (target.startsWith('/') ? target.slice(1) : base + target).split('/');
        const stack: string[] = [];
        for (const p of parts) {
          if (p === '..') stack.pop();
          else if (p !== '.') stack.push(p);
        }
        expect(files.has(stack.join('/')), `${name} -> ${target}`).toBe(true);
      }
    }
  });

  it('links the sheet, table, cache and records the way Excel expects', async () => {
    const files = await unzip(exportPivotToXlsx(rows, cols, cfg()).bytes);
    expect(files.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('relationships/pivotTable" Target="../pivotTables/pivotTable1.xml"');
    expect(files.get('xl/pivotTables/_rels/pivotTable1.xml.rels')).toContain('relationships/pivotCacheDefinition" Target="../pivotCache/pivotCacheDefinition1.xml"');
    expect(files.get('xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels')).toContain('relationships/pivotCacheRecords" Target="pivotCacheRecords1.xml"');
    const wb = parse(files.get('xl/workbook.xml')!, 'workbook');
    const caches = all(wb, 'pivotCache');
    expect(caches).toHaveLength(1);
    expect(caches[0].getAttribute('cacheId')).toBe('1');
    expect(files.get('xl/_rels/workbook.xml.rels')).toContain(`Id="${caches[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/pivotCacheDefinition"`);
    // pivotCaches comes after calcPr, as the schema orders them
    const order = Array.from(wb.documentElement.children).map((c) => c.localName);
    expect(order.indexOf('pivotCaches')).toBeGreaterThan(order.indexOf('calcPr'));
    expect(order.indexOf('calcPr')).toBeGreaterThan(order.indexOf('sheets'));
  });

  it('describes the cache: fields, shared items and records agree', async () => {
    const files = await unzip(exportPivotToXlsx(rows, cols, cfg()).bytes);
    const def = parse(files.get('xl/pivotCache/pivotCacheDefinition1.xml')!, 'def');
    const root = def.documentElement;
    expect(root.getAttribute('recordCount')).toBe('5');
    expect(root.getAttribute('refreshOnLoad')).toBe('1');
    const src = all(def, 'worksheetSource')[0];
    expect(src.getAttribute('sheet')).toBe('Data');
    expect(src.getAttribute('ref')).toBe('A1:E6');
    const fields = all(def, 'cacheField');
    expect(fields.map((f) => f.getAttribute('name'))).toEqual(['Region', 'Country', 'When', 'Revenue', 'Note']);
    expect(all(def, 'cacheFields')[0].getAttribute('count')).toBe('5');
    const shared = fields.map((f) => f.getElementsByTagNameNS(NS, 'sharedItems')[0]);
    // Region is on an axis and a string, so it is listed
    expect(shared[0].getAttribute('count')).toBe('2');
    expect(shared[0].children).toHaveLength(2);
    // Revenue is a plain number, so it is not listed and has a range
    expect(shared[3].getAttribute('containsNumber')).toBe('1');
    expect(shared[3].getAttribute('minValue')).toBe('20');
    expect(shared[3].getAttribute('maxValue')).toBe('300');
    expect(shared[3].children).toHaveLength(0);
    expect(shared[2].getAttribute('containsDate')).toBe('1');
    expect(shared[4].getAttribute('containsBlank')).toBe('1');
    const recs = parse(files.get('xl/pivotCache/pivotCacheRecords1.xml')!, 'recs');
    const rs = all(recs, 'r');
    expect(rs).toHaveLength(5);
    expect(recs.documentElement.getAttribute('count')).toBe('5');
    for (const r of rs) {
      expect(r.children).toHaveLength(5);
      Array.from(r.children).forEach((cell, i) => {
        if (cell.localName === 'x') expect(Number(cell.getAttribute('v'))).toBeLessThan(Number(shared[i].getAttribute('count') ?? 0));
      });
    }
    expect(rs[0].children[3].localName).toBe('n');
    expect(rs[0].children[2].localName).toBe('d');
    expect(rs[0].children[2].getAttribute('v')).toBe('2023-02-14T00:00:00');
    expect(rs[1].children[4].localName).toBe('x');
  });

  it('describes the table: axes, data fields and location', async () => {
    const files = await unzip(exportPivotToXlsx(rows, cols, cfg()).bytes);
    const pt = parse(files.get('xl/pivotTables/pivotTable1.xml')!, 'pt');
    const root = pt.documentElement;
    expect(root.getAttribute('cacheId')).toBe('1');
    expect(root.getAttribute('name')).toBe('PivotTable1');
    const kids = Array.from(root.children).map((c) => c.localName);
    // The order the schema gives
    expect(kids).toEqual(['location', 'pivotFields', 'rowFields', 'colFields', 'dataFields', 'pivotTableStyleInfo']);
    const pfs = all(pt, 'pivotField');
    expect(pfs).toHaveLength(5);
    expect(all(pt, 'pivotFields')[0].getAttribute('count')).toBe('5');
    expect(pfs[0].getAttribute('axis')).toBe('axisRow');
    expect(pfs[1].getAttribute('axis')).toBe('axisCol');
    expect(pfs[3].getAttribute('dataField')).toBe('1');
    // Items in display order, with the default item for the column field
    const colItems = Array.from(pfs[1].getElementsByTagNameNS(NS, 'item'));
    expect(colItems.map((i) => i.getAttribute('x') ?? i.getAttribute('t'))).toEqual(['3', '1', '0', '2', 'default']);
    expect(all(pt, 'rowFields')[0].children[0].getAttribute('x')).toBe('0');
    expect(all(pt, 'colFields')[0].children[0].getAttribute('x')).toBe('1');
    const df = all(pt, 'dataField')[0];
    expect(df.getAttribute('fld')).toBe('3');
    expect(df.getAttribute('name')).toBe('Sum of Revenue');
    expect(df.getAttribute('subtotal')).toBeNull();
    const loc = all(pt, 'location')[0];
    expect(loc.getAttribute('ref')).toMatch(/^A1:[A-Z]+\d+$/);
  });

  it('puts several values in the columns with a values field, and maps the aggregate', async () => {
    const files = await unzip(
      exportPivotToXlsx(rows, cols, cfg({ valueColumns: [{ colKey: 'revenue', aggFunc: 'avg' }, { colKey: 'revenue', aggFunc: 'max', label: 'Biggest' }] })).bytes
    );
    const pt = parse(files.get('xl/pivotTables/pivotTable1.xml')!, 'pt');
    const dfs = all(pt, 'dataField');
    expect(dfs.map((d) => d.getAttribute('subtotal'))).toEqual(['average', 'max']);
    expect(dfs.map((d) => d.getAttribute('name'))).toEqual(['Average of Revenue', 'Biggest']);
    const col = all(pt, 'colFields')[0];
    expect(Array.from(col.children).map((c) => c.getAttribute('x'))).toEqual(['1', '-2']);
  });

  it('skips a value Excel cannot total and says so', async () => {
    const out = exportPivotToXlsx(rows, cols, cfg({ valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }, { colKey: 'revenue', aggFunc: 'distinctCount' }] }));
    expect(out.warnings.some((w) => w.includes('distinctCount'))).toBe(true);
    const pt = parse((await unzip(out.bytes)).get('xl/pivotTables/pivotTable1.xml')!, 'pt');
    expect(all(pt, 'dataField')).toHaveLength(1);
    expect(() => exportPivotToXlsx(rows, cols, cfg({ valueColumns: [{ colKey: 'revenue', aggFunc: 'first' }] }))).toThrow(/no value column/);
  });

  it('turns grand totals off, writes page fields and layouts', async () => {
    const files = await unzip(
      exportPivotToXlsx(rows, cols, cfg({ showRowTotals: false, showGrandTotal: false, filterColumns: ['note'], layout: 'compact', rowSubtotals: 'bottom', rowGroupColumns: ['region', 'country'], pivotColumns: [] })).bytes
    );
    const pt = parse(files.get('xl/pivotTables/pivotTable1.xml')!, 'pt');
    const root = pt.documentElement;
    expect(root.getAttribute('rowGrandTotals')).toBe('0');
    expect(root.getAttribute('colGrandTotals')).toBe('0');
    expect(root.getAttribute('compact')).toBeNull();
    expect(root.getAttribute('outline')).toBe('1');
    expect(all(pt, 'pageField')[0].getAttribute('fld')).toBe('4');
    expect(all(pt, 'pivotField')[4].getAttribute('axis')).toBe('axisPage');
    expect(all(pt, 'location')[0].getAttribute('rowPageCount')).toBe('1');
    expect(all(pt, 'pivotField')[0].getAttribute('subtotalTop')).toBe('0');
    // The last row field has no subtotal
    expect(all(pt, 'pivotField')[1].getAttribute('defaultSubtotal')).toBe('0');
    const tab = parse((await unzip(exportPivotToXlsx(rows, cols, cfg({ layout: 'tabular' })).bytes)).get('xl/pivotTables/pivotTable1.xml')!, 'tab');
    expect(tab.documentElement.getAttribute('compact')).toBe('0');
    expect(tab.documentElement.getAttribute('outline')).toBeNull();
  });

  it('keeps a field on one axis only', async () => {
    const files = await unzip(exportPivotToXlsx(rows, cols, cfg({ pivotColumns: ['region'] })).bytes);
    const pt = parse(files.get('xl/pivotTables/pivotTable1.xml')!, 'pt');
    expect(all(pt, 'colFields')).toHaveLength(0);
  });

  it('applies the pivot filters to the records and writes date parts as fields', async () => {
    const out = exportPivotToXlsx(rows, cols, cfg({ rowGroupColumns: ['when::year'], filters: [{ colKey: 'country', values: ['UK', 'FR'] }] }));
    const files = await unzip(out.bytes);
    const def = parse(files.get('xl/pivotCache/pivotCacheDefinition1.xml')!, 'def');
    expect(def.documentElement.getAttribute('recordCount')).toBe('3');
    expect(all(def, 'cacheField').map((f) => f.getAttribute('name'))).toContain('When (Year)');
    const items = all(def, 'cacheField')[5].getElementsByTagNameNS(NS, 'sharedItems')[0];
    expect(Array.from(items.children).map((c) => c.getAttribute('v'))).toEqual(['2023', '2024']);
  });

  it('writes the values the pivot shows, and a data sheet that reads back', async () => {
    const out = exportPivotToXlsx(rows, cols, cfg(), { table: buildPivotTable(rows, cols, cfg()) as never });
    const files = await unzip(out.bytes);
    const sheet = parse(files.get('xl/worksheets/sheet1.xml')!, 'pivot sheet');
    const text = Array.from(sheet.getElementsByTagNameNS(NS, 't')).map((t) => t.textContent);
    expect(text).toContain('Region');
    expect(text).toContain('Grand Total');
    const read = await importFromXlsx(out.bytes, { sheet: 'Data' });
    const first = read.sheets.find((s) => s.name === 'Data')!;
    expect(first.rows).toHaveLength(5);
    expect(first.rows[1]).toMatchObject({ Region: 'EMEA', Revenue: 40.5 });
    expect(first.rows[0].Note).toBe('a & b');
  });

  it('leaves the pivot sheet to Excel when it is given no table', async () => {
    const files = await unzip(exportPivotToXlsx(rows, cols, cfg({ filterColumns: ['note'] })).bytes);
    const sheet = parse(files.get('xl/worksheets/sheet1.xml')!, 'pivot sheet');
    const text = Array.from(sheet.getElementsByTagNameNS(NS, 't')).map((t) => t.textContent);
    expect(text).toEqual(['Note', '(All)']);
  });

  it('escapes names and warns that Excel puts totals at the bottom and right', () => {
    const out = exportPivotToXlsx(rows, cols, cfg({ grandTotalRow: 'top' }), { dataSheetName: 'A:B/Data*', pivotSheetName: 'Pivot [x]' });
    expect(out.warnings.some((w) => w.includes('grand total'))).toBe(true);
    expect(out.warnings.some((w) => w.includes('not opened in Excel'))).toBe(true);
  });

  it('rejects a pivot with no value column', () => {
    expect(() => exportPivotToXlsx(rows, cols, cfg({ valueColumns: [] }))).toThrow(/value column/);
  });
});
