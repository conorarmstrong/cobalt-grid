import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { CobaltGrid, useCobaltGrid, type CobaltGridApi } from '../index.js';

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

describe('auto-inferred columns when columns prop is omitted', () => {
  it('generates typed columns from rows in CobaltGrid and applies defaultColumn', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    live.push(root);
    const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Record<string, unknown>> | null>;
    act(() =>
      root.render(
        <CobaltGrid
          rows={[
            { id: 1, firstName: 'Ada', score: 98, active: true },
            { id: 2, firstName: 'Grace', score: 99, active: false },
          ]}
          defaultColumn={{ editable: true }}
          apiRef={apiRef}
        />
      )
    );
    const cols = apiRef.current!.state.columns;
    expect(cols.map((c) => [c.key, c.title, c.dataType, c.editable])).toEqual([
      ['id', 'Id', 'number', true],
      ['firstName', 'First Name', undefined, true],
      ['score', 'Score', 'number', true],
      ['active', 'Active', 'boolean', true],
    ]);
    expect(el.textContent).toContain('First Name');
    expect(el.textContent).toContain('Ada');
  });

  it('handles empty rows gracefully and updates columns when rows arrive or schema changes', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    live.push(root);
    const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Record<string, unknown>> | null>;
    const draw = (r: Record<string, unknown>[], cols?: []) =>
      act(() => root.render(<CobaltGrid rows={r} columns={cols} apiRef={apiRef} />));

    draw([]);
    expect(apiRef.current!.state.columns).toEqual([]);

    draw([{ id: 1, name: 'Ada', joined: '2024-03-15' }]);
    expect(apiRef.current!.state.columns.map((c) => [c.key, c.dataType])).toEqual([
      ['id', 'number'],
      ['name', undefined],
      ['joined', 'date'],
    ]);

    // Explicit empty columns array also infers from rows
    draw([{ city: 'Tokyo', pop: 14_000_000 }], []);
    expect(apiRef.current!.state.columns.map((c) => [c.key, c.dataType])).toEqual([
      ['city', undefined],
      ['pop', 'number'],
    ]);
  });

  it('infers columns in useCobaltGrid when columns is omitted', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    live.push(root);
    let latestCols: Array<[string, string | undefined]> = [];

    function Probe({ rows }: { rows: Record<string, unknown>[] }) {
      const { state } = useCobaltGrid({ rows });
      latestCols = state.columns.map((c) => [c.key, c.dataType]);
      return null;
    }

    act(() => root.render(<Probe rows={[]} />));
    expect(latestCols).toEqual([]);

    act(() => root.render(<Probe rows={[{ title: 'Note', done: true }]} />));
    expect(latestCols).toEqual([
      ['title', undefined],
      ['done', 'boolean'],
    ]);
  });
});

it('keeps a typeless first sample, so later numbers do not change it', () => {
  const { draw, api } = mount([{ id: 1, n: 'abc', d: 'x', t: 1 }], true);
  expect(types(api())).toEqual([undefined, undefined, 'text']);
  draw([{ id: 1, n: 5, d: '2024-01-01', t: 1 }]);
  expect(types(api())).toEqual([undefined, undefined, 'text']);
});
