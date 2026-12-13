import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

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
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as unknown as Rec).clientWidth;
});

const ROWS: Rec[] = Array.from({ length: 120 }, (_, i) => ({ id: `r${i + 1}`, name: `n${i + 1}`, qty: 120 - i }));
const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', width: 90, dataType: 'number' as const },
];

async function mount(props: Partial<Props> = {}, rows = ROWS) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  await act(async () => {
    root.render(<CobaltGrid<Rec> rows={rows} columns={COLUMNS} getRowId={(d) => d.id as string} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  live.push({ root, container });
  return { container, root, api: () => api as CobaltGridApi<Rec>, rerender: (p: Partial<Props>) => act(async () => root.render(<CobaltGrid<Rec> rows={rows} columns={COLUMNS} getRowId={(d) => d.id as string} rowHeight={30} {...props} {...p} onGridReady={(a) => (api = a)} />)) };
}

function width(px: number) {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => px });
}

describe('cardView', () => {
  it('shows cards below the breakpoint and the table above it', async () => {
    width(400);
    const m = await mount({ cardView: true });
    // Only the cards in view are drawn
    expect(m.container.querySelectorAll('.cg-card').length).toBeGreaterThan(5);
    expect(m.container.querySelectorAll('.cg-card').length).toBeLessThan(30);
    expect(m.container.querySelector('.cg-cards-list')!.getAttribute('aria-rowcount')).toBe('120');
    expect((m.container.querySelector('.cg-main') as HTMLElement).style.display).toBe('none');
    expect(m.container.querySelector('.cg-card-title')?.textContent).toBe('n1');
    expect(m.container.querySelector('.cg-card-fields')?.textContent).toBe('Qty120');
  });

  it('shows the table when the grid is wide, and follows the breakpoint option', async () => {
    width(800);
    const wide = await mount({ cardView: true });
    expect(wide.container.querySelector('.cg-cards')).toBeNull();
    const narrow = await mount({ cardView: { breakpoint: 1000 } });
    expect(narrow.container.querySelector('.cg-cards')).not.toBeNull();
  });

  it('is the grid\'s own rows: sort and search change the cards', async () => {
    width(400);
    const m = await mount({ cardView: true });
    const select = m.container.querySelector<HTMLSelectElement>('.cg-cards-sort')!;
    await act(async () => {
      select.value = 'qty';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(m.api().engine.getState().sortModel[0]).toMatchObject({ colKey: 'qty', direction: 'asc' });
    expect(m.container.querySelector('.cg-card-title')?.textContent).toBe('n120');
    await act(async () => {
      m.container.querySelector<HTMLButtonElement>('.cg-cards-dir')!.click();
    });
    expect(m.container.querySelector('.cg-card-title')?.textContent).toBe('n1');
    await act(async () => m.api().engine.setQuickSearch('n7'));
    expect([...m.container.querySelectorAll('.cg-card-title')].map((e) => e.textContent)).toContain('n7');
    expect(m.container.querySelectorAll('.cg-card').length).toBeLessThan(15);
  });

  it('moves with the arrow keys and selects with Enter and Space', async () => {
    width(400);
    const m = await mount({ cardView: true, enableRowSelection: true });
    const cards = () => [...m.container.querySelectorAll<HTMLElement>('.cg-card')];
    expect(cards()[0].tabIndex).toBe(0);
    expect(cards()[1].tabIndex).toBe(-1);
    const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
    await key(cards()[0], 'ArrowDown');
    await act(async () => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(document.activeElement).toBe(cards()[1]);
    await key(cards()[1], 'Enter');
    expect([...m.api().engine.getState().selectedRowIds]).toEqual(['r2']);
    expect(cards()[1].getAttribute('aria-selected')).toBe('true');
    await key(cards()[1], ' ');
    expect(m.api().engine.getState().selectedRowIds.size).toBe(0);
    await key(cards()[1], 'End');
    await act(async () => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(cards().length).toBeLessThan(30);
    expect(cards()[cards().length - 1].getAttribute('aria-posinset')).toBe('120');
    expect(document.activeElement).toBe(cards()[cards().length - 1]);
  });

  it('draws the cards in view as the list scrolls, with spacers for the rest, and takes renderCard', async () => {
    width(400);
    const m = await mount({ cardView: { renderCard: ({ title }) => <b className="mine">{title}!</b> } });
    expect(m.container.querySelector('.mine')?.textContent).toBe('n1!');
    const list = m.container.querySelector<HTMLElement>('.cg-cards-list')!;
    expect(list.querySelector('.cg-cards-spacer')).not.toBeNull();
    // Cards are 96 + 8 tall by default, so 5200 pixels down is card 50
    await act(async () => {
      list.scrollTop = 5200;
      list.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    const at = [...m.container.querySelectorAll<HTMLElement>('.cg-card')].map((c) => Number(c.dataset.card));
    expect(at).toContain(50);
    expect(at).not.toContain(0);
    expect(at.length).toBeLessThan(30);
  });

  it('returns to the table when the option goes', async () => {
    width(400);
    const m = await mount({ cardView: true });
    expect(m.container.querySelector('.cg-cards')).not.toBeNull();
    await m.rerender({ cardView: false });
    expect(m.container.querySelector('.cg-cards')).toBeNull();
    expect((m.container.querySelector('.cg-main') as HTMLElement).style.display).not.toBe('none');
  });
});

describe('pageScroll', () => {
  function windowAt(scrollTop: number, inner = 300) {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: inner });
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('cg-viewport') ? -scrollTop : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
  }
  const visible = (c: HTMLElement) => [...c.querySelectorAll('.cg-body [data-ri]')].map((r) => Number((r as HTMLElement).dataset.ri));

  it('makes the grid as tall as its rows, and draws only the rows in the window', async () => {
    windowAt(0);
    const m = await mount({ pageScroll: true, height: 200 });
    const root = m.container.querySelector<HTMLElement>('.cg-root')!;
    expect(root).not.toBeNull();
    expect(m.container.querySelector('.cg-viewport')!.classList.contains('cg-paged')).toBe(true);
    expect((m.container.querySelector('.cg-body') as HTMLElement).style.height).toBe('3600px');
    const rows = visible(m.container);
    expect(rows[0]).toBe(0);
    expect(rows.length).toBeLessThan(40);
    expect(rows.length).toBeGreaterThan(8);
  });

  it('follows the scroll of the window and keeps the header under its top', async () => {
    const spy = windowAt(0);
    const m = await mount({ pageScroll: true });
    spy.mockRestore();
    windowAt(1500);
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, 30));
    });
    const rows = visible(m.container);
    expect(rows).toContain(50);
    expect(rows).not.toContain(0);
    expect(m.api().getScrollPosition().top).toBe(1500);
  });

  it('scrolls the window when the grid is told to scroll', async () => {
    windowAt(0);
    const m = await mount({ pageScroll: true });
    const by = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    act(() => m.api().scrollTo({ top: 600 }));
    expect(by).toHaveBeenCalledWith(0, 600);
  });

  it('puts the grid back when the option goes', async () => {
    windowAt(0);
    const m = await mount({ pageScroll: true });
    const view = m.container.querySelector<HTMLElement>('.cg-viewport')!;
    expect(Object.getOwnPropertyDescriptor(view, 'scrollTop')).toBeDefined();
    await m.rerender({ pageScroll: false });
    expect(Object.getOwnPropertyDescriptor(view, 'scrollTop')).toBeUndefined();
    expect(view.classList.contains('cg-paged')).toBe(false);
  });
});

describe('alignedGrids', () => {
  it('shares columns and horizontal scroll between grids, and stops when they are let go', async () => {
    const wide = [
      { key: 'name', title: 'Name', width: 300 },
      { key: 'qty', title: 'Qty', width: 300 },
    ];
    const a = await mount({ columns: wide });
    const b = await mount({ columns: wide });
    await a.rerender({ alignedGrids: [b.api()] });
    await b.rerender({ alignedGrids: [a.api()] });
    await act(async () => void a.api().engine.setColumnWidth('qty', 410));
    expect(b.api().engine.getState().columnWidths.qty).toBe(410);
    await act(async () => void b.api().engine.setColumnHidden('name', true));
    expect(a.api().engine.getState().hiddenColumns.has('name')).toBe(true);

    const view = (m: typeof a) => m.container.querySelector<HTMLElement>('.cg-viewport')!;
    view(a).scrollLeft = 120;
    await act(async () => void view(a).dispatchEvent(new Event('scroll')));
    expect(view(b).scrollLeft).toBe(120);
    view(b).scrollLeft = 40;
    await act(async () => void view(b).dispatchEvent(new Event('scroll')));
    expect(view(a).scrollLeft).toBe(40);

    await a.rerender({ alignedGrids: undefined });
    await b.rerender({ alignedGrids: undefined });
    await act(async () => void a.api().engine.setColumnWidth('qty', 200));
    expect(b.api().engine.getState().columnWidths.qty).toBe(410);
  });

  it('ignores a grid that is not ready yet', async () => {
    const a = await mount({ alignedGrids: [null, undefined] });
    expect(a.container.querySelector('.cg-viewport')).not.toBeNull();
  });
});
