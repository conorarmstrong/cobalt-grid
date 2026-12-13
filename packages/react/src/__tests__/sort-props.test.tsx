import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { preload } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await preload('enterprise');
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const ROWS: Rec[] = [
  { id: 1, name: 'José', qty: 10, city: 'Cork', day: '2024-03-04', ok: true },
  { id: 2, name: 'Jose', qty: 30, city: 'Oslo', day: '2024-03-12', ok: false },
  { id: 3, name: 'Carol', qty: 20, city: 'Cork', day: '2024-04-01', ok: true },
  { id: 4, name: 'Dave', qty: 50, city: 'Rome', day: '2024-05-20', ok: false },
];
const cols = (over: Record<string, Partial<CobaltGridColumn<Rec>>> = {}): CobaltGridColumn<Rec>[] =>
  [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
    { key: 'city', title: 'City', width: 100 },
    { key: 'day', title: 'Day', dataType: 'date', width: 110 },
    { key: 'ok', title: 'Ok', dataType: 'boolean', width: 60 },
  ].map((c) => ({ ...c, ...(over[c.key] ?? {}) })) as CobaltGridColumn<Rec>[];

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={cols()}
        getRowId={(d) => d.id as number}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, get api() { return api as CobaltGridApi<Rec>; } };
}

const ids = (m: ReturnType<typeof mount>) => m.api.engine.getState().visibleRows.map((r) => r.id);

describe('sort props', () => {
  it('postSort reorders the rows and a new one replaces it', () => {
    const m = mount({ postSort: (rows) => [...rows].reverse() });
    expect(ids(m)).toEqual([4, 3, 2, 1]);
  });

  it('sortTypes name a comparator for a column sortType', () => {
    const byLast = (a: unknown, b: unknown) => String(a).slice(-1).localeCompare(String(b).slice(-1));
    const m = mount({ sortTypes: { last: byLast }, columns: cols({ name: { sortType: 'last' } }) });
    act(() => m.api.engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    expect(ids(m)).toEqual([2, 4, 1, 3]);
  });

  it('follows a change of postSort on a later render', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    let api: CobaltGridApi<Rec> | null = null;
    const render = (p: Partial<CobaltGridProps<Rec>>) =>
      act(() =>
        root.render(<CobaltGrid<Rec> rows={ROWS} columns={cols()} getRowId={(d) => d.id as number} {...p} onGridReady={(a) => void (api = a)} />)
      );
    const shown = () => (api as unknown as CobaltGridApi<Rec>).engine.getState().visibleRows.map((r) => r.id);
    render({});
    expect(shown()).toEqual([1, 2, 3, 4]);
    render({ postSort: (r) => [...r].reverse() });
    expect(shown()).toEqual([4, 3, 2, 1]);
    render({});
    expect(shown()).toEqual([1, 2, 3, 4]);
  });

  it('inline sortTypes and postSort do not set the engine again on every render', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    let api: CobaltGridApi<Rec> | null = null;
    const render = (suffix: string) =>
      act(() =>
        root.render(
          <CobaltGrid<Rec>
            rows={ROWS}
            columns={cols({ name: { sortType: 'last' } })}
            getRowId={(d) => d.id as number}
            sortTypes={{ last: (a, b) => String(a).slice(-1).localeCompare(String(b).slice(-1)) }}
            postSort={(r) => (suffix ? [...r].reverse() : r)}
            onGridReady={(a) => void (api = a)}
          />
        )
      );
    render('x');
    const engine = (api as unknown as CobaltGridApi<Rec>).engine;
    const spy = vi.spyOn(engine, 'setSortOptions');
    render('x');
    render('x');
    expect(spy).not.toHaveBeenCalled();
    act(() => engine.setSortModel([{ colKey: 'name', direction: 'asc' }]));
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([3, 1, 4, 2]);
  });
});
