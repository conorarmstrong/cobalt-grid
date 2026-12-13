import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { visibleColumnRange } from '../components/grid/scrollEvents.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    cb(0);
    return 0;
  });
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />
    )
  );
  live.push({ root, container });
  const vp = container.querySelector('.cg-viewport') as HTMLElement;
  return { container, vp, api: () => api as CobaltGridApi<Rec> };
}

describe('scroll events', () => {
  it('fires onFirstDataRendered once, with the row count', () => {
    const fn = vi.fn();
    const m = mount({ onFirstDataRendered: fn });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0]).toEqual({ rowCount: 300 });
    act(() => m.api().engine.setQuickSearch('n1'));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('fires onBodyScroll with the position and direction', () => {
    const fn = vi.fn();
    const m = mount({ onBodyScroll: fn });
    expect(fn).not.toHaveBeenCalled();
    act(() => {
      m.vp.scrollTop = 120;
      m.vp.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0]).toEqual({ top: 120, left: 0, direction: { vertical: 'down', horizontal: null } });
    act(() => {
      m.vp.scrollTop = 60;
      m.vp.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    expect(fn.mock.calls[1][0].direction.vertical).toBe('up');
  });

  it('fires onViewportChanged when the rows in view change', () => {
    const fn = vi.fn();
    const m = mount({ onViewportChanged: fn });
    const before = fn.mock.calls.length;
    act(() => {
      m.vp.scrollTop = 3000;
      m.vp.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    expect(fn.mock.calls.length).toBeGreaterThan(before);
    const last = fn.mock.calls[fn.mock.calls.length - 1][0];
    expect(last.firstRow).toBe(100);
    expect(last.firstColumn).toBe(0);
  });

  it('does not report the top rows again when the layout changes while scrolled down', () => {
    const fn = vi.fn();
    const m = mount({ onViewportChanged: fn });
    act(() => {
      m.vp.scrollTop = 3000;
      m.vp.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    fn.mockClear();
    act(() => m.api().engine.setColumnWidth('name', 260));
    expect(fn.mock.calls.filter((c) => c[0].firstRow === 0)).toEqual([]);
  });

  it('reports the first viewport once, with the rows the view draws', () => {
    const fn = vi.fn();
    mount({ onViewportChanged: fn });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn.mock.calls[0][0].firstRow).toBe(0);
  });

  it('reads and sets the scroll position', () => {
    const m = mount();
    act(() => m.api().scrollTo({ top: 450 }));
    expect(m.vp.scrollTop).toBe(450);
    expect(m.api().getScrollPosition()).toEqual({ top: 450, left: 0 });
    act(() => m.api().scrollTo({ top: -5 }));
    expect(m.api().getScrollPosition().top).toBe(0);
  });
});

describe('visibleColumnRange', () => {
  const layout = {
    columns: [0, 1, 2, 3, 4].map((i) => ({ key: `c${i}` })),
    widths: [100, 100, 100, 100, 100],
    centerOffsets: [0, 100, 200, 300, 400],
    leftCount: 0,
    centerEnd: 5,
    leading: 0,
    leftWidth: 0,
    trailing: 0,
    rightWidth: 0,
  } as never;
  it('finds the columns in the middle section', () => {
    expect(visibleColumnRange(layout, 0, 250)).toEqual([0, 2]);
    expect(visibleColumnRange(layout, 150, 250)).toEqual([1, 3]);
  });
});
