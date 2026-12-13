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

describe('groupSelectsChildren', () => {
  function mountGrouped() {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={ROWS.map((r, i) => ({ ...r, team: i % 2 ? 'a' : 'b' }))}
          columns={[
            { key: 'name', title: 'Name', width: 120 },
            { key: 'team', title: 'Team', width: 100 },
          ]}
          getRowId={(d) => d.id as number}
          rowHeight={30}
          enableRowSelection
          groupSelectsChildren
          grouping={{ columns: ['team'], expandedGroups: {}, defaultExpanded: false }}
          onGridReady={(a) => (api = a)}
        />
      )
    );
    live.push({ root, container });
    return { container, api: () => api as CobaltGridApi<Rec> };
  }
  const groupBox = (c: HTMLElement, ri: number) => c.querySelector<HTMLInputElement>(`.cg-body [data-ri="${ri}"] input.cg-checkbox`) as HTMLInputElement;

  it('selects the rows of a collapsed group from its checkbox', () => {
    const m = mountGrouped();
    expect(groupBox(m.container, 0)).not.toBeNull();
    act(() => groupBox(m.container, 0).click());
    expect(m.api().engine.getState().selectedRowIds.size).toBe(6);
    expect(groupBox(m.container, 0).checked).toBe(true);
    expect(groupBox(m.container, 1).checked).toBe(false);
    act(() => groupBox(m.container, 0).click());
    expect(m.api().engine.getState().selectedRowIds.size).toBe(0);
  });

  it('shows a mixed box when only some are selected', () => {
    const m = mountGrouped();
    act(() => m.api().engine.toggleRowSelection(1, true));
    const box0 = [0, 1].map((i) => groupBox(m.container, i));
    expect(box0.some((b) => b.indeterminate)).toBe(true);
  });
});

describe('header select-all checkbox', () => {
  type Rec = Record<string, unknown>;

  beforeAll(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  describe('Header select-all checkbox', () => {
    it('is not checked when the selected rows are filtered out', () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      let api: CobaltGridApi<Rec> | null = null;
      const rows = [1, 2, 3, 4, 5].map((n) => ({ id: n, n }));
      act(() =>
        root.render(
          <CobaltGrid<Rec>
            rows={rows}
            columns={[{ key: 'n', title: 'N', dataType: 'number', width: 120 }]}
            getRowId={(d) => d.id as number}
            enableRowSelection
            onGridReady={(a) => {
              api = a;
            }}
          />
        )
      );
      act(() => api!.engine.setSelectedRowIds([1, 2, 3]));
      act(() => api!.engine.setFilters([{ colKey: 'n', operator: 'gt', value: '3' }]));
      expect(api!.engine.getState().filteredRowCount).toBe(2);
      const box = container.querySelector<HTMLInputElement>('.cg-header-row .cg-checkbox');
      expect(box).not.toBeNull();
      expect(box!.checked).toBe(false);
      act(() => root.unmount());
      container.remove();
    });
  });
});
