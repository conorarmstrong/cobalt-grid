import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { selectedRowRanges } from '../components/grid/copyRows.js';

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
  vi.restoreAllMocks();
});

const ROWS: Rec[] = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i * 10 }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[
          { key: 'name', title: 'Name', width: 120 },
          { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
        ]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        enableRowSelection
        onGridReady={(a) => (api = a)}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return { api: () => api as CobaltGridApi<Rec> };
}

function stubClipboard() {
  const writeText = vi.fn(async (_t: string) => undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  return writeText;
}

describe('copy selected rows', () => {
  it('finds runs of selected rows', () => {
    const s = mount().api().engine.getState();
    const ranges = selectedRowRanges({ ...s, selectedRowIds: new Set([2, 3, 6]) });
    expect(ranges.map((r) => [r.start.rowIndex, r.end.rowIndex, r.end.colIndex])).toEqual([
      [1, 2, 1],
      [5, 5, 1],
    ]);
  });

  it('copies the selected rows in view order, with headers on request', async () => {
    const write = stubClipboard();
    const m = mount({ sortModel: [{ colKey: 'qty', direction: 'desc' }] });
    act(() => m.api().engine.setSelectedRowIds([2, 3, 6]));
    let ok = false;
    await act(async () => {
      ok = await m.api().copySelectedRows();
    });
    expect(ok).toBe(true);
    expect(write).toHaveBeenLastCalledWith('n6\t50\nn3\t20\nn2\t10');
    await act(async () => {
      await m.api().copySelectedRows({ headers: true });
    });
    expect(write).toHaveBeenLastCalledWith('Name\tQty\nn6\t50\nn3\t20\nn2\t10');
  });

  it('does nothing without a selection, and obeys onBeforeCopy', async () => {
    const write = stubClipboard();
    const m = mount({ onBeforeCopy: () => false });
    expect(await m.api().copySelectedRows()).toBe(false);
    act(() => m.api().engine.setSelectedRowIds([1]));
    let ok = true;
    await act(async () => {
      ok = await m.api().copySelectedRows();
    });
    expect(ok).toBe(false);
    expect(write).not.toHaveBeenCalled();
  });
});
