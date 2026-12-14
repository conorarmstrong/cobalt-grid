import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { exportToXlsxBytes } from '@cobalt-grid/core';
import { importFromXls } from '@cobalt-grid/core/legacy-excel';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps, type GridImportResult } from '../index.js';
import { makeXls } from '../../../core/src/__tests__/legacy-excel-fixtures.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; qty: number; joined?: string };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const rows: Rec[] = [
  { id: 1, name: 'Ann', qty: 10 },
  { id: 2, name: 'Bob', qty: 20 },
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
          { key: 'name', title: 'Name', validators: [(v) => (String(v).length > 0 && String(v) !== 'bad') || 'Name is not allowed'] },
          { key: 'qty', title: 'Qty', dataType: 'number' },
          { key: 'joined', title: 'Joined', dataType: 'date' },
        ]}
        apiRef={apiRef}
        {...props}
      />
    )
  );
  return { api: apiRef, el };
}
const file = (text: string, name = 'in.csv') => new File([text], name);
const data = (api: React.MutableRefObject<CobaltGridApi<Rec> | null>) => api.current!.engine.getState().rawRows.map((r) => r.data);

it('imports a CSV, matching headers to keys and titles, and reading values as the column type', async () => {
  const { api } = mount();
  const res = await act(async () => api.current!.importFile(file('Name,qty,Joined,Extra\nCy,5,2024-03-05,z\nDee,7.5,,y')));
  expect(res).toMatchObject({ imported: 2, skipped: 0, cancelled: false, fileName: 'in.csv' });
  expect(res.warnings.map((w) => w.message)).toEqual(['Column "Extra" is not in the grid and was left out']);
  expect(data(api)).toHaveLength(4);
  expect(data(api)[2]).toMatchObject({ name: 'Cy', qty: 5, joined: '2024-03-05' });
  expect(data(api)[3]).toMatchObject({ name: 'Dee', qty: 7.5 });
});

it('replaces the rows with mode replace, and undoes it in one step', async () => {
  const { api } = mount();
  await act(async () => api.current!.importFile(file('Name,Qty\nCy,5'), { mode: 'replace' }));
  expect(data(api).map((d) => d.name)).toEqual(['Cy']);
  act(() => api.current!.engine.undo());
  expect(data(api).map((d) => d.name)).toEqual(['Ann', 'Bob']);
});

it('keeps the rows and warns when mode replace has no record to import', async () => {
  const { api } = mount();
  const res = await act(async () => api.current!.importFile(file('Name,Qty\nbad,1'), { mode: 'replace' }));
  expect(res).toMatchObject({ imported: 0, cancelled: true });
  expect(res.warnings.map((w) => w.message)).toContain('The file has no record to import, so the rows were kept');
  expect(data(api).map((d) => d.name)).toEqual(['Ann', 'Bob']);
});

it.each([
  ['FF FE', [0xff, 0xfe], true],
  ['FE FF', [0xfe, 0xff], false],
])('reads a UTF-16 CSV with the %s byte order mark', async (_name, bom, little) => {
  const { api } = mount();
  const text = 'Name,Qty\nZoë,5';
  const body = new Uint8Array(text.length * 2);
  [...text].forEach((ch, i) => {
    const c = ch.charCodeAt(0);
    body[i * 2 + (little ? 0 : 1)] = c & 0xff;
    body[i * 2 + (little ? 1 : 0)] = c >> 8;
  });
  const res = await act(async () => api.current!.importFile(new File([new Uint8Array(bom), body], 'in.csv')));
  expect(res.imported).toBe(1);
  expect(data(api)[2]).toMatchObject({ name: 'Zoë', qty: 5 });
});

it('does not read a record key that only the prototype has', async () => {
  const { api } = mount();
  const res = await act(async () => api.current!.importFile(file('[{"name":"Pat","constructor":"x","toString":"y"}]', 'in.json')));
  expect(res.imported).toBe(1);
  expect(data(api)[2]).toEqual({ name: 'Pat' });
});

it('checks records: validators, unreadable numbers and validate, and skips the ones that fail', async () => {
  const { api } = mount();
  const res = await act(async () =>
    api.current!.importFile(file('Name,Qty\nbad,1\nOk,abc\nGood,2\nNope,3'), { validate: (d) => (d.name === 'Nope' ? 'Not Nope' : undefined) })
  );
  expect(res.imported).toBe(1);
  expect(res.skipped).toBe(3);
  expect(res.warnings.map((w) => `${w.row}: ${w.message}`)).toEqual(['2: Name: Name is not allowed', '3: Qty: could not read "abc" as number', '5: Not Nope']);
  expect(data(api).map((d) => d.name)).toEqual(['Ann', 'Bob', 'Good']);
});

it('keeps refused records with invalid keep, and adds nothing with invalid cancel', async () => {
  const kept = mount();
  const res = await act(async () => kept.api.current!.importFile(file('Name,Qty\nbad,1'), { invalid: 'keep' }));
  expect(res.imported).toBe(1);
  expect(res.warnings).toHaveLength(1);
  const cancelled = mount();
  const out = await act(async () => cancelled.api.current!.importFile(file('Name,Qty\nbad,1\nGood,2'), { invalid: 'cancel' }));
  expect(out).toMatchObject({ cancelled: true, imported: 0, rows: [] });
  expect(data(cancelled.api)).toHaveLength(2);
});

it('changes records with mapRecord, and drops one when it returns null', async () => {
  const { api } = mount();
  const res = await act(async () =>
    api.current!.importFile(file('Name,Qty\n  cy ,5\nskip,1'), {
      mapRecord: (r) => (r.name === 'skip' ? null : { ...r, name: String(r.name).trim().toUpperCase() }),
    })
  );
  expect(res).toMatchObject({ imported: 1, skipped: 1 });
  expect(data(api)[2]).toMatchObject({ name: 'CY', qty: 5 });
});

it('stops before adding when onBeforeImport returns false, and reports through onImport', async () => {
  const onImport = vi.fn();
  const { api } = mount({ onImport });
  const res = await act(async () => api.current!.importFile(file('Name,Qty\nCy,5'), { onBeforeImport: () => false }));
  expect(res.cancelled).toBe(true);
  expect(onImport).toHaveBeenCalledWith(expect.objectContaining({ cancelled: true }));
  await act(async () => api.current!.importFile(file('Name,Qty\nCy,5')));
  expect(onImport).toHaveBeenLastCalledWith(expect.objectContaining({ imported: 1 }));
});

it('imports JSON, XLSX and, with a reader, XLS', async () => {
  const { api } = mount();
  await act(async () => api.current!.importFile(file('[{"name":"J","qty":1}]', 'x.json')));
  const xlsx = exportToXlsxBytes([{ id: '1', data: { name: 'X', qty: 2 } }], [{ key: 'name', title: 'Name' }, { key: 'qty', title: 'Qty' }]);
  await act(async () => api.current!.importFile(new File([xlsx as BlobPart], 'x.xlsx')));
  const xls = makeXls({ sst: ['Name', 'Qty', 'L'], sheets: [{ name: 'S', cells: [{ r: 0, c: 0, sst: 0 }, { r: 0, c: 1, sst: 1 }, { r: 1, c: 0, sst: 2 }, { r: 1, c: 1, number: 3 }] }] });
  await expect(api.current!.importFile(new File([xls as BlobPart], 'x.xls'))).rejects.toThrow('needs a reader');
  await act(async () => api.current!.importFile(new File([xls as BlobPart], 'x.xls'), { readers: { xls: importFromXls } }));
  expect(data(api).slice(2).map((d) => [d.name, d.qty])).toEqual([['J', 1], ['X', 2], ['L', 3]]);
});

it('refuses a file with no matching column and a read-only grid', async () => {
  const { api } = mount();
  await expect(api.current!.importFile(file('A,B\n1,2'))).rejects.toThrow('No column');
  const ro = mount({ readOnly: true });
  await expect(ro.api.current!.importFile(file('Name\nx'))).rejects.toThrow('read only');
});

it('fills columns by position without a header row', async () => {
  const { api } = mount();
  await act(async () => api.current!.importFile(file('Zed,9'), { headerRow: false }));
  expect(data(api)[2]).toMatchObject({ name: 'Zed', qty: 9 });
});

it('imports a dropped file when fileImport is on, with a notice, and ignores drags that hold no file', async () => {
  const onImport = vi.fn() as (r: GridImportResult<Rec>) => void;
  const { api, el } = mount({ fileImport: true, onImport });
  const root = el.querySelector('.cg-root') as HTMLElement;
  const drag = (type: string, files: File[], types: string[]) => {
    const e = new Event(type, { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
    e.dataTransfer = { types, files };
    root.dispatchEvent(e);
    return e;
  };
  expect(drag('dragover', [], ['text/plain']).defaultPrevented).toBe(false);
  expect(drag('dragover', [], ['Files']).defaultPrevented).toBe(true);
  expect(root.classList.contains('cg-file-over')).toBe(true);
  await act(async () => {
    drag('drop', [file('Name,Qty\nCy,5')], ['Files']);
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(root.classList.contains('cg-file-over')).toBe(false);
  expect(onImport).toHaveBeenCalledTimes(1);
  expect(data(api)).toHaveLength(3);
  expect(document.body.textContent).toContain('Imported 1 rows.');
});

it('does nothing for a drop when fileImport is off', () => {
  const { el } = mount();
  const root = el.querySelector('.cg-root') as HTMLElement;
  const e = new Event('dragover', { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown };
  e.dataTransfer = { types: ['Files'], files: [] };
  root.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(false);
});

it('reads a value as typed, with a warning, when a valueParser throws', async () => {
  const { api } = mount({
    columns: [
      { key: 'name', title: 'Name' },
      {
        key: 'qty',
        title: 'Qty',
        dataType: 'number',
        valueParser: (v: unknown) => {
          if (v === '5') throw new Error('boom');
          return undefined;
        },
      },
    ],
  });
  const res = await act(async () => api.current!.importFile(file('Name,Qty\nCy,5\nDee,7')));
  expect(res.imported).toBe(2);
  expect(data(api)[2]).toMatchObject({ name: 'Cy', qty: 5 });
  expect(res.warnings).toEqual([{ row: 2, message: expect.stringContaining('boom') }]);
});
