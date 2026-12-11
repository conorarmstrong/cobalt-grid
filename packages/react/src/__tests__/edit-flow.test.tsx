import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
];
const makeRows = (): Rec[] => [
  { id: 1, name: 'Alice', qty: 10 },
  { id: 2, name: 'Bob', qty: 20 },
];

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        onGridReady={(a) => {
          api = a;
        }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return {
    container,
    get api() {
      return api as unknown as CobaltGridApi<Rec>;
    },
  };
}
const data = (m: ReturnType<typeof mount>, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;
const edit = (m: ReturnType<typeof mount>, id: number, key: string, value: unknown) =>
  act(() => void m.api.commitCellEdit(id, key, value));

describe('onCellEditRequest', () => {
  it('reports the change and leaves the data alone', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    edit(m, 1, 'name', 'Zed');
    expect(data(m, 1).name).toBe('Alice');
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    const { changes, source } = onCellEditRequest.mock.calls[0][0];
    expect(source).toBe('edit');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ oldValue: 'Alice', newValue: 'Zed' });
    expect(changes[0].row.id).toBe(1);
    expect(changes[0].column.key).toBe('name');
    expect(m.api.canUndo).toBe(false);
  });

  it('sends a paste as one request', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    act(() => void m.api.pasteTSVAt(0, 0, 'A\t1\nB\t2'));
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onCellEditRequest.mock.calls[0][0].changes).toHaveLength(4);
    expect(data(m, 2).name).toBe('Bob');
  });

  it('still asks onBeforeCellChange first', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest, onBeforeCellChange: () => false });
    edit(m, 1, 'name', 'Zed');
    expect(onCellEditRequest).not.toHaveBeenCalled();
  });
});

describe('holdEdits', () => {
  it('keeps edits as one undo step each, and marks the cells', () => {
    const m = mount({ holdEdits: true });
    edit(m, 1, 'name', 'Zed');
    expect(data(m, 1).name).toBe('Zed');
    expect(m.api.heldEdits.count).toBe(1);
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(1);
    const [h] = m.api.getHeldEdits();
    expect(h).toMatchObject({ rowId: 1, colKey: 'name', oldValue: 'Alice', newValue: 'Zed' });
    edit(m, 1, 'name', 'Yan');
    expect(m.api.getHeldEdits()[0]).toMatchObject({ oldValue: 'Alice', newValue: 'Yan' });
  });

  it('drops the mark when an edit goes back to the old value, or is undone', () => {
    const m = mount({ holdEdits: true });
    edit(m, 1, 'name', 'Zed');
    edit(m, 1, 'name', 'Alice');
    expect(m.api.heldEdits.count).toBe(0);
    edit(m, 2, 'qty', 5);
    expect(m.api.heldEdits.count).toBe(1);
    act(() => m.api.undo());
    expect(m.api.heldEdits.count).toBe(0);
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(0);
  });

  it('reverts every held cell as one undo step', () => {
    const m = mount({ holdEdits: true });
    edit(m, 1, 'name', 'Zed');
    edit(m, 2, 'qty', 5);
    act(() => m.api.revertEdits());
    expect(data(m, 1).name).toBe('Alice');
    expect(data(m, 2).qty).toBe(20);
    expect(m.api.heldEdits.count).toBe(0);
    act(() => m.api.undo());
    expect(data(m, 1).name).toBe('Zed');
    expect(data(m, 2).qty).toBe(5);
    expect(m.api.heldEdits.count).toBe(2);
  });

  it('revert goes through onBeforeCellChange', () => {
    const m = mount({ holdEdits: true, onBeforeCellChange: ({ source }) => (source === 'revert' ? false : undefined) });
    edit(m, 1, 'name', 'Zed');
    act(() => m.api.revertEdits());
    expect(data(m, 1).name).toBe('Zed');
    expect(m.api.heldEdits.count).toBe(1);
  });

  it('saves, and clears the marks', async () => {
    const onSaveEdits = vi.fn().mockResolvedValue(undefined);
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    let ok = false;
    await act(async () => {
      ok = await m.api.saveEdits();
    });
    expect(ok).toBe(true);
    expect(onSaveEdits.mock.calls[0][0].changes).toHaveLength(1);
    expect(m.api.heldEdits.count).toBe(0);
    expect(data(m, 1).name).toBe('Zed');
  });

  it('keeps the edits held when a save fails, and again when it throws', async () => {
    const onSaveEdits = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(false);
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    for (let i = 0; i < 2; i++) {
      let ok = true;
      await act(async () => {
        ok = await m.api.saveEdits();
      });
      expect(ok).toBe(false);
      expect(m.api.heldEdits).toMatchObject({ count: 1, failed: true, saving: false });
    }
  });

  it('shows the unsaved bar with working buttons', async () => {
    const onSaveEdits = vi.fn();
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    await act(async () => {
      await Promise.resolve();
    });
    const bar = m.container.querySelector('.cg-held-bar') as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.textContent).toContain('1');
    const buttons = bar.querySelectorAll('button');
    await act(async () => {
      buttons[0].click();
    });
    expect(onSaveEdits).toHaveBeenCalledTimes(1);
    expect(m.container.querySelector('.cg-held-bar')).toBeNull();
  });
});
