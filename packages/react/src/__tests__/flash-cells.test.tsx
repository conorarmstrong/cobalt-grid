import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; qty: number };
const live: Root[] = [];
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.useRealTimers();
});
const rows: Rec[] = [
  { id: 1, name: 'a', qty: 1 },
  { id: 2, name: 'b', qty: 2 },
];

function mount() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        apiRef={apiRef}
        getRowId={(r) => r.id}
        columns={[
          { key: 'name', title: 'Name' },
          { key: 'qty', title: 'Qty', dataType: 'number' },
        ]}
      />
    )
  );
  return { el, api: apiRef.current! };
}

it('flashes the chosen cells for the duration, then stops', () => {
  const { el, api } = mount();
  expect(el.querySelectorAll('.cg-flash').length).toBe(0);
  act(() => api.flashCells([{ rowId: 2, colKey: 'qty' }], { duration: 500, tone: 'up' }));
  const flashes = el.querySelectorAll<HTMLElement>('.cg-flash');
  expect(flashes.length).toBe(1);
  expect(flashes[0].classList.contains('cg-flash-up')).toBe(true);
  expect(flashes[0].style.animationDuration).toBe('500ms');
  expect(flashes[0].parentElement?.textContent).toBe('2');
  act(() => void vi.advanceTimersByTime(499));
  expect(el.querySelectorAll('.cg-flash').length).toBe(1);
  act(() => void vi.advanceTimersByTime(2));
  expect(el.querySelectorAll('.cg-flash').length).toBe(0);
});

it('a second flash on the same cell restarts it and keeps it for its own duration', () => {
  const { el, api } = mount();
  act(() => api.flashCells([{ rowId: 1, colKey: 'name' }], { duration: 300 }));
  act(() => void vi.advanceTimersByTime(200));
  act(() => api.flashCells([{ rowId: 1, colKey: 'name' }], { duration: 300 }));
  act(() => void vi.advanceTimersByTime(150));
  expect(el.querySelectorAll('.cg-flash').length).toBe(1);
  act(() => void vi.advanceTimersByTime(200));
  expect(el.querySelectorAll('.cg-flash').length).toBe(0);
});

it('ignores unknown cells and clamps the duration', () => {
  const { el, api } = mount();
  act(() => api.flashCells([{ rowId: 99, colKey: 'qty' }, { rowId: 1, colKey: 'nope' }], { duration: -5 }));
  expect(el.querySelectorAll('.cg-flash').length).toBe(0);
  act(() => api.flashCells([{ rowId: 1, colKey: 'name' }], { duration: Number.NaN }));
  expect(el.querySelector<HTMLElement>('.cg-flash')?.style.animationDuration).toBe('900ms');
});
