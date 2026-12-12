import { afterEach, describe, expect, it } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
afterEach(() => (document.body.innerHTML = ''));

type Row = Record<string, unknown>;

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' },
  ];
  el.rows = [
    { id: 1, name: 'Ann', qty: 1 },
    { id: 2, name: 'Bob', qty: 2 },
    { id: 3, name: 'Cy', qty: 3 },
  ];
  return el;
}

const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

describe('export options on the element', () => {
  it('CSV takes the CSV options and shaping', () => {
    const el = mount();
    expect(el.exportCSV()).toBe('Name,Qty\r\nAnn,1\r\nBob,2\r\nCy,3');
    expect(el.exportCSV({ delimiter: ';' })).toContain('Name;Qty');
    const shaped = el.exportCSV({
      skipRow: ({ row }) => row.id === 2,
      processCell: ({ column, value }) => (column.key === 'name' ? String(value).toUpperCase() : value),
    });
    expect(shaped).toBe('Name,Qty\r\nANN,1\r\nCY,3');
  });

  it('JSON takes pretty and shaping', () => {
    const el = mount();
    expect(el.exportJSON()).toContain('\n');
    expect(el.exportJSON({ pretty: false })).not.toContain('\n');
    const rows = JSON.parse(el.exportJSON({ skipRow: ({ rowIndex }) => rowIndex > 0 }));
    expect(rows).toHaveLength(1);
  });

  it('XLSX takes a sheet name and shaping, and keeps its default', async () => {
    const el = mount();
    const plain = await el.exportXLSX();
    expect(plain.length).toBeGreaterThan(400);
    const named = await el.exportXLSX({ sheetName: 'Mine', skipRow: ({ row }) => row.id !== 1 });
    expect(text(plain)).toContain('CobaltGrid');
    expect(text(named)).toContain('Mine');
    expect(text(named)).not.toContain('Bob');
    expect(text(plain)).toContain('Bob');
  });

  it('PDF takes a title', async () => {
    const el = mount();
    expect(text(await el.exportPDF())).toContain('Cobalt Grid Report');
    expect(text(await el.exportPDF({ title: 'Quarterly numbers' }))).toContain('Quarterly numbers');
  });

  it('keeps its defaults when an option is passed as undefined', async () => {
    const el = mount();
    expect(text(await el.exportXLSX({ sheetName: undefined }))).toContain('CobaltGrid');
    expect(text(await el.exportPDF({ title: undefined }))).toContain('Cobalt Grid Report');
  });
});
