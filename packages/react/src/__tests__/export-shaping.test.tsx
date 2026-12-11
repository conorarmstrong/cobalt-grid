import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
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
