import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { importFromXlsx } from '@cobalt-grid/core';
import { CobaltGrid, printGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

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
  { id: 3, name: 'Cy', amount: 5 },
];

function mount(props: Partial<CobaltGridProps<Rec>>) {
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
          { key: 'name', title: 'Name' },
          { key: 'amount', title: 'Amount', dataType: 'number' },
        ]}
        apiRef={apiRef}
        {...props}
      />
    )
  );
  return apiRef;
}

async function csvOf(api: React.MutableRefObject<CobaltGridApi<Rec> | null>, options: Parameters<CobaltGridApi<Rec>['exportAs']>[1]) {
  let blob: Blob | undefined;
  URL.createObjectURL = ((b: Blob) => ((blob = b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await act(async () => api.current!.exportAs('csv', options));
  if (!blob) return null;
  return new Promise<string>((done) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result).replace(/^\uFEFF/, '').trim());
    r.readAsText(blob as Blob);
  });
}

it('skips rows and changes values in the file only', async () => {
  const api = mount({});
  const text = await csvOf(api, {
    skipRow: ({ row }) => String(row.id) === '2',
    processCell: ({ value, column }) => (column.key === 'name' ? String(value).toUpperCase() : value),
  });
  expect(text?.split('\r\n')).toEqual(['Name,Amount', 'ANN,10', 'CY,5']);
  expect(api.current!.engine.getState().processedRows).toHaveLength(3);
});

it('tells onBeforeExport and onAfterExport, and a false from the first cancels', async () => {
  const before = vi.fn(() => false as boolean | void);
  const after = vi.fn();
  const api = mount({ onBeforeExport: before, onAfterExport: after });
  expect(await csvOf(api, { filename: 'one' })).toBeNull();
  expect(before).toHaveBeenCalledTimes(1);
  expect(after).not.toHaveBeenCalled();
  before.mockReturnValue(undefined);
  expect(await csvOf(api, { filename: 'two', skipRow: ({ rowIndex }) => rowIndex === 0 })).not.toBeNull();
  const params = after.mock.calls[0][0];
  expect(params).toMatchObject({ format: 'csv', filename: 'two', rowCount: 2, columnCount: 2 });
});

it('prints the rows from a hidden frame, with text escaped', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom has no print
  const api = mount({ rows: [{ id: 1, name: '<b>Ann</b>', amount: 3 }] });
  await act(async () => printGrid(api.current!, { skipRow: () => false }));
  await act(async () => new Promise((done) => setTimeout(done, 20)));
  const frame = document.body.querySelector('iframe');
  expect(frame?.getAttribute('aria-hidden')).toBe('true');
  const doc = frame?.srcdoc ?? '';
  expect(doc).toContain('&lt;b&gt;Ann&lt;/b&gt;');
  expect(doc).not.toContain('<b>Ann');
  expect(doc).toContain('<th>Name</th>');
});

async function xlsxOf(api: React.MutableRefObject<CobaltGridApi<Rec> | null>, options: Parameters<CobaltGridApi<Rec>['exportAs']>[1]) {
  let blob: Blob | undefined;
  URL.createObjectURL = ((b: Blob) => ((blob = b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await act(async () => api.current!.exportAs('xlsx', options));
  // A large export is written in chunks, and the file arrives a little later
  for (let i = 0; i < 200 && !blob; i++) await act(async () => new Promise((done) => setTimeout(done, 25)));
  if (!blob) return null;
  const bytes = new Uint8Array(await new Promise<ArrayBuffer>((done) => {
    const r = new FileReader();
    r.onload = () => done(r.result as ArrayBuffer);
    r.readAsArrayBuffer(blob as Blob);
  }));
  const back = await importFromXlsx(bytes);
  return Object.assign(back, { text: new TextDecoder('latin1').decode(bytes) });
}

const formulaRows = [
  { id: 1, name: 'Ann', amount: 10 },
  { id: 2, name: 'Bob', amount: 20 },
  { id: 3, name: 'Cy', amount: '=B2*2' },
] as unknown as Rec[];

it('removes skipped rows before formula references are written', async () => {
  const api = mount({ rows: formulaRows });
  const back = await xlsxOf(api, { skipRow: ({ row }) => String(row.id) === '1' });
  // Bob is now row 1 of the data, so the formula in Cy's row reads B1
  expect(back!.sheets[0].rows.map((r) => r.Name)).toEqual(['Bob', 'Cy']);
  expect(back!.sheets[0].rows[1].Amount).toBe('=B1*2');
});

it('keeps formulas as formulas when processCell leaves the cell as it is', async () => {
  const seen: unknown[] = [];
  const api = mount({ rows: formulaRows });
  const back = await xlsxOf(api, {
    processCell: ({ value, column }) => {
      if (column.key === 'amount') seen.push(value);
      return column.key === 'name' ? String(value).toUpperCase() : value;
    },
  });
  expect(seen).toEqual([10, 20, 40]);
  expect(back!.sheets[0].rows.map((r) => r.Name)).toEqual(['ANN', 'BOB', 'CY']);
  expect(back!.sheets[0].rows[2].Amount).toBe('=B2*2');
});

it('writes text from processCell as text, even when it starts with an equals sign', async () => {
  const api = mount({ rows: formulaRows });
  const back = await xlsxOf(api, { processCell: ({ value, column }) => (column.key === 'name' ? `=${String(value)}` : value) });
  expect(back!.sheets[0].rows[0].Name).toBe('=Ann');
  const xlsx = back!.sheets[0].rows[0];
  expect(xlsx.Amount).toBe(10);
});

it('streams a large XLSX export, and keeps the one-piece writer for options the stream ignores', { timeout: 30000 }, async () => {
  const many = Array.from({ length: 50_001 }, (_, i) => ({ id: i, name: `n${i}`, amount: i }));
  const api = mount({ rows: many });
  const streamed = await xlsxOf(api, { filename: 'big' });
  expect(streamed!.sheets[0].rows).toHaveLength(50_001);
  // Only the one-piece writer writes a dimension element
  expect(streamed!.text).not.toContain('<dimension');
  const merged = await xlsxOf(api, { filename: 'big', prependRows: [['Report']] });
  expect(merged!.sheets[0].matrix[0][0]).toBe('Report');
  expect(merged!.text).toContain('<dimension');
});

const manyRows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, name: `n${i}`, amount: i }));

it('still streams when the one-piece options are off or empty', { timeout: 30000 }, async () => {
  const api = mount({ rows: manyRows(50_001) });
  const back = await xlsxOf(api, {
    filename: 'big',
    freezeColumns: 0,
    appendRows: [],
    prependRows: [],
    mergeCells: false,
    hyperlinks: false,
    images: false,
    groupHeaders: false,
    columnOutline: false,
  });
  expect(back!.sheets[0].rows).toHaveLength(50_001);
  expect(back!.text).not.toContain('<dimension');
  const frozen = await xlsxOf(api, { filename: 'big', freezeColumns: 1 });
  expect(frozen!.text).toContain('<dimension');
});

it('ignores a second export while a large XLSX streams, and takes one after it ends', { timeout: 30000 }, async () => {
  const before = vi.fn();
  const after = vi.fn();
  const api = mount({ rows: manyRows(50_001), onBeforeExport: before, onAfterExport: after });
  const made: Blob[] = [];
  URL.createObjectURL = ((b: Blob) => (made.push(b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await act(async () => api.current!.exportAs('xlsx', { filename: 'a' }));
  await act(async () => api.current!.exportAs('xlsx', { filename: 'b' }));
  for (let i = 0; i < 200 && made.length === 0; i++) await act(async () => new Promise((done) => setTimeout(done, 25)));
  await act(async () => new Promise((done) => setTimeout(done, 50)));
  expect(before).toHaveBeenCalledTimes(1);
  expect(after).toHaveBeenCalledTimes(1);
  expect(made).toHaveLength(1);
  await act(async () => api.current!.exportAs('xlsx', { filename: 'c' }));
  for (let i = 0; i < 200 && made.length < 2; i++) await act(async () => new Promise((done) => setTimeout(done, 25)));
  expect(made).toHaveLength(2);
  expect(after).toHaveBeenCalledTimes(2);
});

it('reports a stream that throws, skips onAfterExport and lets the next export run', { timeout: 30000 }, async () => {
  const after = vi.fn();
  const data = [...manyRows(50_000), { id: 50_000, name: 'f', amount: '=B2*2' }] as unknown as Rec[];
  const api = mount({ rows: data, onAfterExport: after });
  const made: Blob[] = [];
  URL.createObjectURL = ((b: Blob) => (made.push(b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const fail = vi.fn(() => {
    throw new Error('stream broke');
  });
  await act(async () => api.current!.exportAs('xlsx', { formulaValue: fail } as never));
  for (let i = 0; i < 200 && !document.body.textContent?.includes('stream broke'); i++) {
    await act(async () => new Promise((done) => setTimeout(done, 25)));
  }
  expect(document.body.textContent).toContain('stream broke');
  expect(made).toHaveLength(0);
  expect(after).not.toHaveBeenCalled();
  // The guard is released, so a later export streams
  await act(async () => api.current!.exportAs('xlsx', { filename: 'again' }));
  for (let i = 0; i < 200 && made.length === 0; i++) await act(async () => new Promise((done) => setTimeout(done, 25)));
  expect(made).toHaveLength(1);
  expect(after).toHaveBeenCalledTimes(1);
});

it('writes grouped headers to a CSV only when asked', async () => {
  const columns = [
    { key: 'name', title: 'Name', groupHeader: 'Person' },
    { key: 'amount', title: 'Amount', dataType: 'number' as const, groupHeader: ['Money', 'Total'] },
  ];
  const api = mount({ columns });
  expect((await csvOf(api, {}))!.split('\r\n')[0]).toBe('Name,Amount');
  const lines = (await csvOf(api, { groupHeaders: true }))!.split('\r\n');
  expect(lines.slice(0, 3)).toEqual(['Person,Money', ',Total', 'Name,Amount']);
});

it('writes the hand-made merges to XLSX when mergeCells is on, and not when it is off', async () => {
  const api = mount({ mergedCells: [{ rowId: 1, colKey: 'name', rowSpan: 2, colSpan: 2 }] });
  const on = await xlsxOf(api, { mergeCells: true });
  expect(on!.text).toContain('<mergeCell ref="A2:B3"');
  const off = await xlsxOf(api, {});
  expect(off!.text).not.toContain('<mergeCell ');
});

it('writes the cell notes to XLSX when notes is on, and not when it is off', async () => {
  const api = mount({ cellNotes: [{ rowId: 1, colKey: 'name', text: 'Check this' }] });
  const on = await xlsxOf(api, { notes: true });
  expect(on!.text).toContain('xl/comments1.xml');
  const off = await xlsxOf(api, {});
  expect(off!.text).not.toContain('xl/comments1.xml');
});
