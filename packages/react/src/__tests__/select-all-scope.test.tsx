import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `n${i + 1}` }));

function mount(scope?: 'page' | 'all' | 'filtered') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[{ key: 'name', title: 'Name', width: 120 }]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        enableRowSelection
        selectAllScope={scope}
        pagination={{ enabled: true, pageIndex: 0, pageSize: 5 }}
        onGridReady={(a) => (api = a)}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const box = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[aria-label="Select all rows"]') as HTMLInputElement;

describe('selectAllScope', () => {
  it('selects every page by default', () => {
    const m = mount();
    act(() => box(m.container).click());
    expect(m.api().engine.getState().selectedRowIds.size).toBe(12);
    expect(box(m.container).checked).toBe(true);
  });

  it('selects only the page shown, and checks the box for it', () => {
    const m = mount('page');
    act(() => box(m.container).click());
    expect(m.api().engine.getState().selectedRowIds.size).toBe(5);
    expect(box(m.container).checked).toBe(true);
    expect(box(m.container).indeterminate).toBe(false);
  });
});
