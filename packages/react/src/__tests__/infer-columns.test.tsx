import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; n: unknown; d: unknown; t: unknown };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

const columns = [
  { key: 'n', title: 'N' },
  { key: 'd', title: 'D' },
  { key: 't', title: 'T', dataType: 'text' as const },
];

function mount(rows: Rec[], infer: boolean | undefined) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  const draw = (r: Rec[]) => act(() => root.render(<CobaltGrid<Rec> rows={r} columns={columns} apiRef={apiRef} inferColumnTypes={infer} />));
  draw(rows);
  return { draw, api: () => apiRef.current! };
}
const types = (api: CobaltGridApi<Rec>) => api.state.columns.map((c) => c.dataType);

it('does nothing unless asked', () => {
  const { api } = mount([{ id: 1, n: 5, d: '2024-01-01', t: 1 }], undefined);
  expect(types(api())).toEqual([undefined, undefined, 'text']);
});

it('gives a type to columns without one, and leaves typed columns', () => {
  const { api } = mount([{ id: 1, n: 5, d: '2024-01-01', t: 1 }], true);
  expect(types(api())).toEqual(['number', 'date', 'text']);
});

it('waits for rows, and then keeps the answer when the data changes', () => {
  const { draw, api } = mount([], true);
  expect(types(api())).toEqual([undefined, undefined, 'text']);
  draw([{ id: 1, n: 5, d: '2024-01-01', t: 1 }]);
  expect(types(api())).toEqual(['number', 'date', 'text']);
  draw([{ id: 1, n: 'now text', d: 'x', t: 1 }]);
  expect(types(api())).toEqual(['number', 'date', 'text']);
});
