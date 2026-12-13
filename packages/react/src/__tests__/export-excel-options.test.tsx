import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { importFromXlsx } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; amount: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const rows: Rec[] = [
  { id: 1, name: 'Ann', amount: 10 },
  { id: 2, name: 'Bob', amount: 20 },
];

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        columns={[
          { key: 'name', title: 'Name', editable: true },
          { key: 'amount', title: 'Amount', dataType: 'number' },
        ]}
        apiRef={apiRef}
        {...props}
      />
    )
  );
  return apiRef;
}

async function fileOf(api: React.MutableRefObject<CobaltGridApi<Rec> | null>, format: Parameters<CobaltGridApi<Rec>['exportAs']>[0], options: Parameters<CobaltGridApi<Rec>['exportAs']>[1]) {
  let blob: Blob | undefined;
  let name = '';
  URL.createObjectURL = ((b: Blob) => ((blob = b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download;
  });
  await act(async () => api.current!.exportAs(format, options));
  return { blob: blob as Blob, name };
}
const text = (b: Blob) => new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsText(b); });
const bytes = (b: Blob) => new Promise<Uint8Array>((done) => { const r = new FileReader(); r.onload = () => done(new Uint8Array(r.result as ArrayBuffer)); r.readAsArrayBuffer(b); });

it('writes an Excel 2003 XML file', async () => {
  const f = await fileOf(mount(), 'xml2003', { filename: 'old' });
  expect(f.name).toBe('old.xml');
  const xml = await text(f.blob);
  expect(xml).toContain('<?mso-application progid="Excel.Sheet"?>');
  expect(xml).toContain('<Data ss:Type="Number">20</Data>');
  expect(xml).toContain('Ann');
});

it('writes a table, protection and print setup in an XLSX file', async () => {
  const f = await fileOf(mount(), 'xlsx', { table: true, protect: { password: 'x' }, pageSetup: { orientation: 'landscape' } });
  const out = await importFromXlsx(await bytes(f.blob));
  expect(out.sheets[0].rows).toHaveLength(2);
  const raw = new TextDecoder('latin1').decode(await bytes(f.blob));
  expect(raw).toContain('xl/tables/table1.xml');
  expect(raw).toContain('<sheetProtection');
  expect(raw).toContain('orientation="landscape"');
});

it('writes detail rows in CSV and XLSX, from values', async () => {
  const detailRows = (row: { data: unknown }) => [[`about ${(row.data as Rec).name}`]];
  const csv = await fileOf(mount(), 'csv', { detailRows });
  expect((await text(csv.blob)).replace(/^\uFEFF/, '').trim().split('\r\n')).toEqual(['Name,Amount', 'Ann,10', ',about Ann', 'Bob,20', ',about Bob']);
  const x = await fileOf(mount(), 'xlsx', { detailRows });
  const out = await importFromXlsx(await bytes(x.blob), { headerRow: false });
  expect(out.sheets[0].matrix.map((r) => r[1])).toEqual(['Amount', 10, 'about Ann', 20, 'about Bob']);
});
