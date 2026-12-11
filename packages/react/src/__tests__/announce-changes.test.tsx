import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  vi.useRealTimers();
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100, editable: true },
];
const ROWS: Rec[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i }));

function mount() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} onGridReady={(a) => (api = a)} />)
  );
  live.push({ root, container });
  const live_ = () => (container.querySelector('.cg-sr-only[aria-live]') as HTMLElement).textContent?.replace('​', '');
  return { api: () => api as CobaltGridApi<Rec>, said: live_ };
}

describe('announcements for edits and selection', () => {
  it('says what one edit set a cell to, then undo', () => {
    const m = mount();
    act(() => void m.api().commitCellEdit(1, 'name', 'Zed'));
    expect(m.said()).toBe('Name set to Zed');
    act(() => m.api().undo());
    expect(m.said()).toBe('Undone');
    act(() => m.api().redo());
    expect(m.said()).toBe('Redone');
  });

  it('says how many cells a batch changed', () => {
    const m = mount();
    act(() =>
      void m.api().commitCellEdits(
        [
          { rowId: 1, colKey: 'name', value: 'a' },
          { rowId: 2, colKey: 'name', value: 'b' },
        ],
        'Edit'
      )
    );
    expect(m.said()).toBe('2 cells changed');
  });

  it('says the size of a selection after a pause', () => {
    vi.useFakeTimers();
    const m = mount();
    act(() => {
      m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
      m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }]);
    });
    expect(m.said()).toBe('');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.said()).toBe('6 cells selected, 3 by 2');
  });
});
