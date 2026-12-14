/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

const ROWS = Array.from({ length: 120 }, (_, i) => ({ id: `r${i + 1}`, name: `n${i + 1}`, qty: 120 - i }));
const COLUMNS = [
  { key: 'name', title: 'Name', width: 300 },
  { key: 'qty', title: 'Qty', width: 300, dataType: 'number' as const },
];

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = ROWS;
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const cssOf = (el: Element) => [...el.shadowRoot!.querySelectorAll('style')].map((s) => s.textContent).join('') + ((el.shadowRoot as any).adoptedStyleSheets ?? []).map((s: CSSStyleSheet) => [...s.cssRules].map((r) => r.cssText).join('')).join('');
const flush = (ms = 40) => new Promise<void>((r) => setTimeout(r, ms));
const width = (px: number) => Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => px });
afterEach(() => {
  document.body.replaceChildren();
  delete (HTMLElement.prototype as unknown as Row).clientWidth;
  vi.restoreAllMocks();
});

describe('cardView', () => {
  it('shows the cards of the grid\'s own rows under the breakpoint, and the table over it', async () => {
    width(400);
    const el = mount();
    el.cardView = true;
    await vi.waitFor(() => expect(all(el, '.cg-card').length).toBeGreaterThan(5));
    expect(all(el, '.cg-card').length).toBeLessThan(30);
    expect(q(el, '.cg-cards-list').getAttribute('aria-rowcount')).toBe('120');
    expect(q(el, '.grid').style.display).toBe('none');
    expect(q(el, '.cg-card-title').textContent).toBe('n1');
    expect(q(el, '.cg-card-fields').textContent).toBe('Qty120');
    // Wide enough: no cards
    el.cardView = { breakpoint: 300 };
    await vi.waitFor(() => expect(q(el, '.cg-cards')).toBeNull());
    expect(q(el, '.grid').style.display).toBe('');
  });

  it('takes the breakpoint from the attribute, and goes when the attribute does', async () => {
    width(400);
    const el = mount({ 'card-view': '500' });
    await vi.waitFor(() => expect(q(el, '.cg-cards')).not.toBeNull());
    el.setAttribute('card-view', '300');
    await vi.waitFor(() => expect(q(el, '.cg-cards')).toBeNull());
    el.removeAttribute('card-view');
    el.cardView = false;
    await flush();
    expect(q(el, '.cg-cards')).toBeNull();
  });

  it('draws the cards again when the list is sized after the first draw, as WebKit does', async () => {
    width(400);
    let height = 30000;
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => height });
    const watchers: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { watchers.push(cb); } observe() {} disconnect() {} });
    try {
      const el = mount();
      el.cardView = true;
      await vi.waitFor(() => expect(all(el, '.cg-card').length).toBeGreaterThan(100));
      height = 300;
      for (const cb of watchers) cb();
      expect(all(el, '.cg-card').length).toBeLessThan(30);
    } finally {
      delete (HTMLElement.prototype as unknown as Row).clientHeight;
      vi.unstubAllGlobals();
    }
  });

  it('sorts and searches through the grid, so the cards follow', async () => {
    width(400);
    const el = mount();
    el.cardView = true;
    await vi.waitFor(() => expect(q(el, '.cg-cards-sort')).not.toBeNull());
    const select = q(el, '.cg-cards-sort') as HTMLSelectElement;
    select.value = 'qty';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el.gridEngine.getState().sortModel[0]).toMatchObject({ colKey: 'qty', direction: 'asc' });
    await vi.waitFor(() => expect(q(el, '.cg-card-title').textContent).toBe('n120'));
    q(el, '.cg-cards-dir').click();
    await vi.waitFor(() => expect(q(el, '.cg-card-title').textContent).toBe('n1'));
    el.gridEngine.setQuickSearch('n7');
    await vi.waitFor(() => expect(all(el, '.cg-card-title').map((e) => e.textContent)).toContain('n7'));
    expect(all(el, '.cg-card').length).toBeLessThan(15);
  });

  it('moves with the arrow keys and selects with Enter and Space', async () => {
    width(400);
    const el = mount({ 'row-selection': '' });
    el.cardView = true;
    await vi.waitFor(() => expect(all(el, '.cg-card').length).toBeGreaterThan(2));
    const cards = () => all(el, '.cg-card');
    expect(cards()[0].tabIndex).toBe(0);
    expect(cards()[1].tabIndex).toBe(-1);
    const key = (c: Element, k: string) => c.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key(cards()[0], 'ArrowDown');
    expect(el.shadowRoot!.activeElement).toBe(cards()[1]);
    key(cards()[1], 'Enter');
    await vi.waitFor(() => expect([...el.gridEngine.getState().selectedRowIds]).toEqual(['r2']));
    expect(cards()[1].getAttribute('aria-selected')).toBe('true');
    key(cards()[1], ' ');
    await vi.waitFor(() => expect(el.gridEngine.getState().selectedRowIds.size).toBe(0));
    key(cards()[1], 'End');
    expect(cards().length).toBeLessThan(30);
    expect(cards()[cards().length - 1].getAttribute('aria-posinset')).toBe('120');
    expect(el.shadowRoot!.activeElement).toBe(cards()[cards().length - 1]);
  });

  it('draws only the cards in view as the list scrolls, with spacers for the rest, and takes renderCard', async () => {
    width(400);
    const el = mount();
    const cleanup = vi.fn();
    el.cardView = { renderCard: ({ title }: { title: string }, host: HTMLElement) => ((host.innerHTML = `<b class="mine">${title}!</b>`), cleanup) };
    await vi.waitFor(() => expect(q(el, '.mine')).not.toBeNull());
    expect(q(el, '.mine').textContent).toBe('n1!');
    const list = q(el, '.cg-cards-list');
    expect(list.querySelector('.cg-cards-spacer')).not.toBeNull();
    // Cards are 96 + 8 tall by default, so 5200 pixels down is card 50
    list.scrollTop = 5200;
    list.dispatchEvent(new Event('scroll'));
    const at = () => all(el, '.cg-card').map((c) => Number(c.dataset.card));
    expect(at()).toContain(50);
    expect(at()).not.toContain(0);
    expect(at().length).toBeLessThan(30);
    expect(cleanup).toHaveBeenCalled();
  });

  it('leaves the table alone while the grid is wide', async () => {
    width(800);
    const el = mount();
    el.cardView = true;
    await flush();
    expect(q(el, '.cg-cards')).toBeNull();
  });
});

describe('page-scroll', () => {
  function windowAt(scrollTop: number, inner = 300) {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: inner });
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = this.classList.contains('cg-viewport') ? -scrollTop : 0;
      return { top, bottom: top, left: 0, right: 0, width: 0, height: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
    });
  }
  const visible = (el: Element) => all(el, '.cg-body [data-ri]').map((r) => Number(r.dataset.ri));

  it('makes the grid as tall as its rows and draws only the rows in the window', async () => {
    windowAt(0);
    const el = mount({ 'page-scroll': '', height: '200px', 'row-height': '30' });
    await vi.waitFor(() => expect(q(el, S.viewport).classList.contains('cg-paged')).toBe(true));
    await vi.waitFor(() => expect(visible(el).length).toBeGreaterThan(8));
    expect(visible(el)[0]).toBe(0);
    expect(visible(el).length).toBeLessThan(40);
    expect(q(el, '.cg-body').style.height).toBe('3600px');
    expect(cssOf(el)).toContain('.wrap:has(.cg-paged)');
  });

  it('follows the scroll of the window, and puts the grid back when the attribute goes', async () => {
    const spy = windowAt(0);
    const el = mount({ 'page-scroll': '', 'row-height': '30' });
    await vi.waitFor(() => expect(q(el, S.viewport).classList.contains('cg-paged')).toBe(true));
    spy.mockRestore();
    windowAt(1500);
    window.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(visible(el)).toContain(50));
    expect(visible(el)).not.toContain(0);
    expect(q(el, S.viewport).scrollTop).toBe(1500);
    el.removeAttribute('page-scroll');
    await vi.waitFor(() => expect(q(el, S.viewport).classList.contains('cg-paged')).toBe(false));
    expect(Object.getOwnPropertyDescriptor(q(el, S.viewport), 'scrollTop')).toBeUndefined();
  });

  it('scrolls the window when the grid is told to scroll', async () => {
    windowAt(0);
    const el = mount({ 'page-scroll': '' });
    await vi.waitFor(() => expect(q(el, S.viewport).classList.contains('cg-paged')).toBe(true));
    const by = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    q(el, S.viewport).scrollTop = 600;
    expect(by).toHaveBeenCalledWith(0, 600);
  });
});

describe('alignedGrids', () => {
  it('shares column layout and sideways scroll between grids, and stops when they are let go', async () => {
    const a = mount();
    const b = mount();
    a.alignedGrids = [b];
    b.alignedGrids = [a];
    await flush();
    a.gridEngine.setColumnWidth('qty', 410);
    expect(b.gridEngine.getState().columnWidths.qty).toBe(410);
    b.gridEngine.setColumnHidden('name', true);
    expect(a.gridEngine.getState().hiddenColumns.has('name')).toBe(true);

    const va = q(a, S.viewport);
    const vb = q(b, S.viewport);
    va.scrollLeft = 120;
    va.dispatchEvent(new Event('scroll'));
    expect(vb.scrollLeft).toBe(120);
    vb.scrollLeft = 40;
    vb.dispatchEvent(new Event('scroll'));
    expect(va.scrollLeft).toBe(40);

    a.alignedGrids = undefined;
    b.alignedGrids = undefined;
    await flush();
    a.gridEngine.setColumnWidth('qty', 200);
    expect(b.gridEngine.getState().columnWidths.qty).toBe(410);
  });

  it('ignores a grid that is not there yet, and takes an object with an engine and a scroll', async () => {
    const a = mount();
    const moved: number[] = [];
    const other = mount();
    a.alignedGrids = [null, undefined, { engine: other.gridEngine, getScrollPosition: () => ({ left: 0 }), scrollTo: ({ left }: { left: number }) => moved.push(left) }];
    await flush();
    q(a, S.viewport).scrollLeft = 30;
    q(a, S.viewport).dispatchEvent(new Event('scroll'));
    expect(moved).toEqual([30]);
  });
});
