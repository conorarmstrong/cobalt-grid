import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { DetailGrid } from '../components/grid/detailGrid.js';
import type { DetailCache } from '../components/grid/detailRows.js';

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

async function mount(props: Partial<CobaltGridProps<Rec>>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  await act(async () => {
    root.render(<CobaltGrid<Rec> rows={[{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }]} columns={[{ key: 'name', title: 'Name', width: 120 }]} getRowId={(d) => d.id as string} rowHeight={30} {...props} />);
  });
  await act(async () => {
    await import('../components/grid/detailGrid.js');
    await new Promise((r) => setTimeout(r, 10));
  });
  return container;
}
const open = (c: HTMLElement, scope: string, ri: number) => act(() => (c.querySelector(`${scope} [data-ri="${ri}"] .cg-expand-btn`) as HTMLElement).click());
const headers = (el: Element) => [...el.querySelectorAll('.cg-header-cell')].map((h) => h.textContent);

describe('detailGrid', () => {
  it('draws a grid with its own columns under an open master row', async () => {
    const c = await mount({
      detailGrid: { columns: [{ key: 'item', title: 'Item', width: 100 }], getRows: (m) => [{ id: 1, item: `of ${String(m.id)}` }] },
    });
    expect(c.querySelector('.cg-detail-grid')).toBeNull();
    open(c, '.cg-body', 0);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const panel = c.querySelector('.cg-detail-grid') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(headers(panel)).toEqual(['Item']);
    expect(panel.textContent).toContain('of a');
  });

  it('nests a grid with other columns at the next level, and waits for a promise', async () => {
    const c = await mount({
      detailGrid: {
        columns: [{ key: 'order', title: 'Order', width: 100 }],
        getRows: async () => [{ id: 'o1', order: 'Order 1' }],
        detailGrid: { columns: [{ key: 'line', title: 'Line', width: 100 }], getRows: (m) => [{ id: 'l1', line: `line of ${String(m.id)}` }] },
      },
    });
    open(c, '.cg-body', 0);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const outer = c.querySelector('.cg-detail-grid') as HTMLElement;
    expect(headers(outer)[0]).toBe('Order');
    open(outer, '', 0);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const inner = outer.querySelector('.cg-detail-grid') as HTMLElement;
    expect(inner).not.toBeNull();
    expect(headers(inner)).toEqual(['Line']);
    expect(inner.textContent).toContain('line of o1');
  });

  it('lets renderDetailRow win', async () => {
    const c = await mount({
      detailGrid: { columns: [], getRows: () => [] },
      renderDetailRow: () => <div className="mine">mine</div>,
    });
    open(c, '.cg-body', 0);
    expect(c.querySelector('.mine')).not.toBeNull();
    expect(c.querySelector('.cg-detail-grid')).toBeNull();
  });
});

describe('detailGrid cache', () => {
  it('keeps the rows and the sort of a panel that is drawn again', async () => {
    const getRows = vi.fn(() => [{ id: 1, item: 'b' }, { id: 2, item: 'a' }]);
    const cache: DetailCache = new Map();
    const row = { id: 'a-detail', masterRowId: 'a', kind: 'detail', data: { id: 'a' } } as never;
    const config = { columns: [{ key: 'item', title: 'Item', width: 100 }], getRows };
    let api: CobaltGridApi<Rec> | null = null;
    const draw = async () => {
      const container = document.createElement('div');
      document.body.appendChild(container);
      const root = createRoot(container);
      await act(async () => {
        root.render(<DetailGrid config={{ ...config, gridProps: { onGridReady: (a: CobaltGridApi<Rec>) => void (api = a) } }} row={row} grid={CobaltGrid as never} cache={cache} />);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 10));
      });
      return { root, container };
    };
    const first = await draw();
    expect(getRows).toHaveBeenCalledTimes(1);
    act(() => (api as unknown as CobaltGridApi<Rec>).engine.setSortModel([{ colKey: 'item', direction: 'asc' }]));
    await act(async () => first.root.unmount());
    const second = await draw();
    live.push(second);
    expect(getRows).toHaveBeenCalledTimes(1);
    expect((api as unknown as CobaltGridApi<Rec>).engine.getState().sortModel).toEqual([{ colKey: 'item', direction: 'asc' }]);
    expect(second.container.textContent).toContain('a');
  });
});
