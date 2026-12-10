import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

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

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'label', title: 'Label', width: 120, editable: true },
  { key: 'size', title: 'Size', dataType: 'number', width: 100, editable: true, aggFunc: 'sum' },
];
const ROWS: Rec[] = [
  { id: 'a', parent: null, label: 'A', size: 100 },
  { id: 'b', parent: 'a', label: 'B', size: 1 },
  { id: 'c', parent: 'a', label: 'C', size: 2 },
];

function mount(aggregate: boolean) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as string}
        treeData={{ enabled: true, aggregate, idField: 'id', parentIdField: 'parent' }}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { api: api as unknown as CobaltGridApi<Rec> };
}

describe('tree aggregate cells', () => {
  it('cannot be edited on a parent row', () => {
    const m = mount(true);
    expect(m.api.engine.getState().visibleRows[0].id).toBe('a');
    act(() => m.api.startEditing(0, 1));
    expect(m.api.engine.getState().editingCell).toBeNull();
  });

  it('other columns on the parent row stay editable', () => {
    const m = mount(true);
    act(() => m.api.startEditing(0, 0));
    expect(m.api.engine.getState().editingCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('leaf cells stay editable', () => {
    const m = mount(true);
    act(() => m.api.startEditing(1, 1));
    expect(m.api.engine.getState().editingCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });

  it('parent cells stay editable when aggregation is off', () => {
    const m = mount(false);
    act(() => m.api.startEditing(0, 1));
    expect(m.api.engine.getState().editingCell).toMatchObject({ rowIndex: 0, colIndex: 1 });
  });
});

describe('tree aggregate cells and bulk writes', () => {
  const pos = (rowIndex: number, colIndex: number) => ({ rowIndex, colIndex });
  const sizeOf = (api: CobaltGridApi<Rec>, id: string) => (api.engine.getRowById(id)?.data as Rec).size;

  it('clearRanges skips the aggregate cell on a parent row', () => {
    const m = mount(true);
    act(() => m.api.clearRanges([{ start: pos(0, 0), end: pos(2, 1) }]));
    expect(sizeOf(m.api, 'a')).toBe(100);
    expect(sizeOf(m.api, 'b')).toBeNull();
  });

  it('paste skips the aggregate cell on a parent row', () => {
    const m = mount(true);
    act(() => m.api.pasteTSVAt(0, 0, 'X\t7\nY\t8'));
    expect(sizeOf(m.api, 'a')).toBe(100);
    expect(sizeOf(m.api, 'b')).toBe(8);
  });
});
