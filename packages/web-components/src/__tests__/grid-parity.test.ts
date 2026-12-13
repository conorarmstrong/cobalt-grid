import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { parseFloatingFilter } from '../filters';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

/** jsdom has no layout, so give the scroll viewport a size and a settable scroll position. */
function sizeViewport(el: CobaltGridElement, width: number, height: number) {
  const vp = el.shadowRoot!.querySelector(`${S.viewport}`) as HTMLElement;
  let top = 0;
  let left = 0;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => height });
  Object.defineProperty(vp, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) });
  Object.defineProperty(vp, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => (left = v) });
  const header = el.shadowRoot!.querySelector(S.header) as HTMLElement;
  Object.defineProperty(header, 'offsetHeight', { configurable: true, get: () => 38 });
  vp.dispatchEvent(new Event('scroll'));
  return {
    vp,
    scrollTo(t: number, l = 0) {
      top = t;
      left = l;
      vp.dispatchEvent(new Event('scroll'));
    },
  };
}

function makeColumns(n: number, extra: Partial<ColumnDef<Row>> = {}): ColumnDef<Row>[] {
  return Array.from({ length: n }, (_, i) => ({ key: `c${i}`, title: `Col ${i}`, width: 100, ...extra }));
}

function makeRows(n: number, cols = 3): Row[] {
  return Array.from({ length: n }, (_, r) => {
    const row: Row = { id: r };
    for (let c = 0; c < cols; c++) row[`c${c}`] = c === 0 ? r : `r${r}c${c}`;
    return row;
  });
}

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  return el;
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const bodyRows = (el: CobaltGridElement) => qa(el, `${S.body} ${S.row}`);
const rowIndexes = (el: CobaltGridElement) => bodyRows(el).map((r) => Number(r.dataset.ri));
const cell = (el: CobaltGridElement, ri: number, ci: number) =>
  q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const mouseDown = (target: HTMLElement, init: MouseEventInit = {}) =>
  target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...init }));

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('row virtualisation', () => {
  it('renders only the rows in view and recycles row elements while scrolling', () => {
    const el = mount({ height: '400px' });
    el.columns = makeColumns(3);
    el.rows = makeRows(10_000);
    const view = sizeViewport(el, 800, 400);

    const first = bodyRows(el);
    expect(first.length).toBeGreaterThan(5);
    expect(first.length).toBeLessThan(40);
    expect(rowIndexes(el)[0]).toBe(0);

    view.scrollTo(36 * 5000);
    const idx = rowIndexes(el);
    expect(idx[0]).toBeGreaterThan(4900);
    expect(idx[0]).toBeLessThan(5001);
    expect(idx).toContain(5000);
    // The same elements were reused, and the DOM did not grow
    const after = bodyRows(el);
    expect(after.filter((r) => first.includes(r)).length).toBeGreaterThan(0);
    expect(after.length).toBeLessThan(40);
    expect(q(el, `${S.body}`).style.height).toBe(`${36 * 10_000}px`);
    expect(cell(el, 5000, 0).textContent).toBe('5000');
  });

  it('keeps rows in index order in the DOM', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(2000, 2);
    const view = sizeViewport(el, 600, 300);
    for (const t of [0, 3600, 720, 18000]) {
      view.scrollTo(t);
      const idx = rowIndexes(el);
      expect(idx).toEqual([...idx].sort((a, b) => a - b));
    }
  });

  it('scales the scroll range for very tall grids and still reaches the last row', () => {
    const el = mount({ height: '400px' });
    el.columns = makeColumns(2);
    el.rows = Array.from({ length: 1_000_000 }, (_, i) => ({ id: i, c0: i, c1: 'x' }));
    const view = sizeViewport(el, 600, 400);

    // 1,000,000 x 36 px is 36M px, past the 10M px canvas cap
    expect(q(el, `${S.body}`).style.height).toBe('10000000px');
    expect(bodyRows(el).length).toBeLessThan(40);

    view.scrollTo(10_000_000 - (400 - 38));
    const idx = rowIndexes(el);
    expect(Math.max(...idx)).toBe(999_999);
    const last = bodyRows(el).find((r) => r.dataset.ri === '999999')!;
    expect(last.getAttribute('aria-rowindex')).toBe('1000001');
    expect(last.textContent).toContain('999999');

    view.scrollTo(5_000_000);
    const mid = rowIndexes(el);
    expect(mid[0]).toBeGreaterThan(400_000);
    expect(mid[0]).toBeLessThan(600_000);
  });

  it('scrollToRow moves the viewport', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(5000, 2);
    sizeViewport(el, 600, 300);
    el.scrollToRow(2500);
    expect(rowIndexes(el)).toContain(2500);
  });
});

describe('column virtualisation and pinning', () => {
  it('renders only the centre columns in view, plus every pinned column', () => {
    const el = mount();
    const cols = makeColumns(200);
    cols[0].pinned = 'left';
    cols[199].pinned = 'right';
    el.columns = cols;
    el.rows = makeRows(20, 200);
    const view = sizeViewport(el, 800, 300);

    const keys = () => qa(el, `${S.headerRow}:first-child [role="columnheader"]`).map((h) => h.dataset.colKey);
    expect(keys().length).toBeLessThan(25);
    expect(keys()).toContain('c0');
    expect(keys()).toContain('c199');
    expect(keys()).toContain('c1');
    expect(keys()).not.toContain('c100');
    expect(qa(el, `${S.row}[data-ri="0"] ${S.cell}`).length).toBe(keys().length);

    view.scrollTo(0, 100 * 100);
    expect(keys()).toContain('c0');
    expect(keys()).toContain('c199');
    expect(keys()).toContain('c101');
    expect(keys()).not.toContain('c1');
    expect(qa(el, `${S.row}[data-ri="0"] ${S.cell}${S.headerPinLeft}`).length).toBe(1);
    expect(qa(el, `${S.row}[data-ri="0"] ${S.cell}${S.headerPinRight}`).length).toBe(1);
  });

  it('pins and unpins through the engine and moves the column to the matching zone', () => {
    const el = mount();
    el.columns = makeColumns(4);
    el.rows = makeRows(3, 4);
    sizeViewport(el, 800, 300);
    el.gridEngine.setColumnPinned('c2', 'right');
    expect(q(el, `${S.headerRow} ${S.headerPinRight}[data-col-key="c2"]`)).toBeTruthy();
    el.gridEngine.setColumnPinned('c2', null);
    expect(q(el, `${S.headerRow} ${S.headerPinRight}[data-col-key="c2"]`)).toBeNull();
    expect(q(el, `${S.headerRow} ${S.headerPinCentre} [data-col-key="c2"]`)).toBeTruthy();
  });
});

describe('ARIA grid semantics', () => {
  it('matches the React grid roles and indexes', () => {
    const el = mount();
    el.columns = makeColumns(3);
    el.rows = makeRows(5, 3);
    sizeViewport(el, 800, 300);
    // The viewport is the grid, as in the React grid
    const grid = q(el, `${S.viewport}`);
    expect(grid.getAttribute('role')).toBe('grid');
    expect(grid.getAttribute('aria-rowcount')).toBe('6');
    expect(grid.getAttribute('aria-colcount')).toBe('3');
    expect(grid.getAttribute('aria-multiselectable')).toBe('true');
    expect(grid.tabIndex).toBe(0);
    expect(q(el, '.toolbar').getAttribute('role')).toBe('toolbar');
    expect(qa(el, '[role="rowgroup"]').length).toBe(2);
    const headers = qa(el, '[role="columnheader"]');
    expect(headers.map((h) => h.getAttribute('aria-colindex'))).toEqual(['1', '2', '3']);
    expect(headers[0].getAttribute('aria-sort')).toBe('none');
    expect(q(el, `${S.headerRow}`).getAttribute('aria-rowindex')).toBe('1');
    expect(q(el, `${S.row}[data-ri="0"]`).getAttribute('aria-rowindex')).toBe('2');
    expect(q(el, `${S.row}[data-ri="4"]`).getAttribute('aria-rowindex')).toBe('6');
    expect(cell(el, 0, 2).getAttribute('role')).toBe('gridcell');
    expect(cell(el, 0, 2).getAttribute('aria-colindex')).toBe('3');

    headers[1].click();
    expect(qa(el, '[role="columnheader"]')[1].getAttribute('aria-sort')).toBe('ascending');
    qa(el, '[role="columnheader"]')[1].click();
    expect(qa(el, '[role="columnheader"]')[1].getAttribute('aria-sort')).toBe('descending');
    expect(q(el, '.sr-only').textContent).toContain('Col 1');
  });

  it('exposes the active cell through aria-activedescendant', () => {
    const el = mount();
    el.columns = makeColumns(3);
    el.rows = makeRows(5, 3);
    sizeViewport(el, 800, 300);
    mouseDown(cell(el, 2, 1));
    const active = cell(el, 2, 1);
    expect(active.getAttribute('aria-selected')).toBe('true');
    expect(q(el, `${S.viewport}`).getAttribute('aria-activedescendant')).toBe(active.id);
  });

  it('shows an empty message with a status role', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = [];
    sizeViewport(el, 800, 300);
    const overlay = q(el, '.overlay');
    expect(overlay.hidden).toBe(false);
    expect(overlay.getAttribute('role')).toBe('status');
    expect(overlay.textContent).toBe('No rows to show');
    el.rows = makeRows(3, 2);
    el.gridEngine.setQuickSearch('zzz');
    expect(q(el, '.overlay').textContent).toBe('No rows match the current filters');
  });
});

describe('column menu', () => {
  const openMenu = (el: CobaltGridElement, ci: number | string = 1) => {
    const heads = qa(el, '[role="columnheader"]');
    const head = typeof ci === 'string' ? heads.find((h) => h.dataset.colKey === ci)! : heads[ci];
    const btn = head.querySelector('[aria-haspopup="dialog"]') as HTMLElement;
    btn.click();
    return q(el, '.popover');
  };
  const item = (el: CobaltGridElement, label: string) =>
    qa(el, '.popover .mi').find((b) => b.textContent!.includes(label))!;

  it('sorts, pins, hides and autosizes', () => {
    const el = mount();
    el.columns = makeColumns(4);
    el.rows = makeRows(30, 4);
    sizeViewport(el, 800, 300);
    const events: string[] = [];
    el.addEventListener('cobalt-column-change', (e) => events.push((e as CustomEvent).detail.change));
    const sorts = vi.fn();
    el.addEventListener('cobalt-sort-change', sorts);

    const pop = openMenu(el);
    expect(pop.getAttribute('role')).toBe('dialog');
    expect(pop.getAttribute('aria-label')).toContain('Col 1');
    item(el, 'Sort descending').click();
    expect(el.gridEngine.getState().sortModel).toEqual([{ colKey: 'c1', direction: 'desc' }]);
    expect(sorts).toHaveBeenCalledTimes(1);
    expect(q(el, '.popover')).toBeNull();

    openMenu(el);
    item(el, 'Pin left').click();
    expect(el.gridEngine.getState().pinnedColumns.c1).toBe('left');
    expect(events).toContain('pin');

    openMenu(el, 'c0');
    item(el, 'Pin right').click();
    expect(el.gridEngine.getState().pinnedColumns.c1).toBe('left');
    expect(el.gridEngine.getState().pinnedColumns.c0).toBe('right');

    openMenu(el, 'c1');
    item(el, 'Unpin').click();
    expect(el.gridEngine.getState().pinnedColumns.c1).toBeNull();

    const before = el.gridEngine.getState().resolvedWidths.c2;
    openMenu(el, 'c2');
    item(el, 'Autosize this column').click();
    expect(el.gridEngine.getState().resolvedWidths.c2).not.toBe(before);
    expect(events).toContain('width');

    openMenu(el, 'c2');
    item(el, 'Hide column').click();
    expect(el.gridEngine.getState().hiddenColumns.has('c2')).toBe(true);
    expect(events).toContain('visibility');
    expect(qa(el, '[role="columnheader"]').map((h) => h.dataset.colKey)).not.toContain('c2');

    openMenu(el);
    item(el, 'Show all').click();
    expect(el.gridEngine.getState().hiddenColumns.size).toBe(0);
  });

  it('closes on Escape and returns focus to the grid', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(3, 2);
    sizeViewport(el, 800, 300);
    const pop = openMenu(el, 0);
    pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(q(el, '.popover')).toBeNull();
  });

  it('opens from the keyboard with Alt+ArrowDown', () => {
    const el = mount();
    el.columns = makeColumns(3);
    el.rows = makeRows(3, 3);
    sizeViewport(el, 800, 300);
    mouseDown(cell(el, 0, 2));
    press(el, 'ArrowDown', { altKey: true });
    expect(q(el, '.popover').getAttribute('aria-label')).toContain('Col 2');
  });

  it('lists columns in a panel and toggles their visibility', () => {
    const el = mount();
    el.columns = makeColumns(3);
    el.rows = makeRows(3, 3);
    sizeViewport(el, 800, 300);
    (qa(el, '.toolbar button').find((b) => b.textContent === 'Columns') as HTMLElement).click();
    const boxes = qa(el, '.popover input[type="checkbox"]') as HTMLInputElement[];
    expect(boxes).toHaveLength(3);
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().hiddenColumns.has('c1')).toBe(true);
  });
});

describe('filters', () => {
  const statusColumns = (): ColumnDef<Row>[] => [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'status', title: 'Status', dataType: 'select', width: 120, options: [
      { label: 'Open', value: 'open' },
      { label: 'Done', value: 'done' },
      { label: 'Held', value: 'held' },
    ] },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 80 },
  ];
  const statusRows = (): Row[] => [
    { id: 1, name: 'Ann', status: 'open', qty: 5 },
    { id: 2, name: 'Bob', status: 'done', qty: 12 },
    { id: 3, name: 'Cat', status: 'held', qty: 30 },
    { id: 4, name: 'Dan', status: 'open', qty: 8 },
  ];
  const open = (el: CobaltGridElement, ci: number) =>
    (qa(el, '[role="columnheader"]')[ci].querySelector('[aria-haspopup="dialog"]') as HTMLElement).click();

  it('applies a condition filter from the column menu', () => {
    const el = mount();
    el.columns = statusColumns();
    el.rows = statusRows();
    sizeViewport(el, 800, 300);
    const changes = vi.fn();
    el.addEventListener('cobalt-filter-change', (e) => changes((e as CustomEvent).detail));

    open(el, 2);
    const select = q(el, '.popover select') as HTMLSelectElement;
    select.value = 'gt';
    select.dispatchEvent(new Event('change'));
    const input = q(el, '.popover input[type="number"]') as HTMLInputElement;
    input.value = '7';
    input.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().filters).toEqual([{ colKey: 'qty', operator: 'gt', value: '7' }]);
    expect(el.gridEngine.getState().filteredRowCount).toBe(3);
    expect(changes).toHaveBeenCalled();
    expect(changes.mock.calls.at(-1)![0].filters).toHaveLength(1);
    // The header shows the active filter
    expect(qa(el, '[role="columnheader"]')[2].querySelector(S.filterBtn)).toBeTruthy();
    expect((q(el, '.toolbar .actions button') as HTMLButtonElement).hidden).toBe(false);
  });

  it('offers a set filter with the distinct values and applies unchecked values', () => {
    const el = mount();
    el.columns = statusColumns();
    el.rows = statusRows();
    sizeViewport(el, 800, 300);
    open(el, 1);
    const tabs = qa(el, '.popover [role="tab"]');
    expect(tabs.map((t) => t.textContent)).toEqual(['Values', 'Condition']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    const labels = qa(el, '.popover .list .ck').map((l) => l.textContent);
    expect(labels).toEqual(['Done', 'Held', 'Open']);

    const boxes = () => qa(el, '.popover .list input') as HTMLInputElement[];
    const open0 = boxes().find((b) => b.parentElement!.textContent === 'Open')!;
    open0.checked = false;
    open0.dispatchEvent(new Event('change'));
    const filter = el.gridEngine.getState().filters[0];
    expect(filter.operator).toBe('in');
    expect((filter.value as string[]).sort()).toEqual(['done', 'held']);
    expect(el.gridEngine.getState().filteredRowCount).toBe(2);

    // Select all clears the filter again
    const all = q(el, '.popover .ck input') as HTMLInputElement;
    all.checked = true;
    all.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().filters).toHaveLength(0);
  });

  it('filters the value list by search text', () => {
    const el = mount();
    el.columns = statusColumns();
    el.rows = statusRows();
    sizeViewport(el, 800, 300);
    open(el, 1);
    const search = q(el, '.popover input[type="search"]') as HTMLInputElement;
    search.value = 'on';
    search.dispatchEvent(new Event('input'));
    expect(qa(el, '.popover .list .ck').map((l) => l.textContent)).toEqual(['Done']);
  });

  it('floating filters write quick-operator filters and follow external changes', () => {
    const el = mount({ 'floating-filters': '' });
    el.columns = statusColumns();
    el.rows = statusRows();
    sizeViewport(el, 800, 300);
    const inputs = qa(el, `${S.filterRow} input`) as HTMLInputElement[];
    expect(inputs).toHaveLength(2);
    expect(qa(el, `${S.filterRow} select`)).toHaveLength(1);

    const name = inputs[0];
    name.value = '^A';
    name.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().filters[0]).toEqual({ colKey: 'name', operator: 'startsWith', value: 'A' });
    // The input element survives the re-render, so typing keeps its focus
    expect(qa(el, `${S.filterRow} input`)[0]).toBe(name);

    const qty = inputs[1];
    qty.value = '>=8';
    qty.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().filters.find((f) => f.colKey === 'qty')).toEqual({ colKey: 'qty', operator: 'gte', value: '8' });

    const status = q(el, `${S.filterRow} select`) as HTMLSelectElement;
    status.value = 'done';
    status.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().filters.find((f) => f.colKey === 'status')).toEqual({ colKey: 'status', operator: 'in', value: ['done'] });

    el.gridEngine.clearFilters();
    expect((qa(el, `${S.filterRow} input`)[0] as HTMLInputElement).value).toBe('');
    expect((qa(el, `${S.filterRow} input`)[1] as HTMLInputElement).value).toBe('');
  });

  it('has a floating filter row only when asked for', () => {
    const el = mount();
    el.columns = statusColumns();
    el.rows = statusRows();
    sizeViewport(el, 800, 300);
    expect(q(el, `${S.filterRow}`)).toBeNull();
    el.setAttribute('floating-filters', '');
    expect(q(el, `${S.filterRow}`)).toBeTruthy();
    el.removeAttribute('floating-filters');
    expect(q(el, `${S.filterRow}`)).toBeNull();
  });
});

describe('pagination controls', () => {
  it('pages through rows and raises cobalt-page-change', () => {
    const el = mount({ pagination: '', 'page-size': '25' });
    el.columns = makeColumns(2);
    el.rows = makeRows(60, 2);
    sizeViewport(el, 800, 2000);
    const pager = q(el, '.pager');
    expect(pager.hidden).toBe(false);
    expect(pager.getAttribute('role')).toBe('navigation');
    expect(pager.textContent).toContain('Page 1 of 3');
    expect(rowIndexes(el).length).toBe(25);
    const events: Array<Record<string, number>> = [];
    el.addEventListener('cobalt-page-change', (e) => events.push((e as CustomEvent).detail));

    const btn = (label: string) => qa(el, '.pager button').find((b) => b.getAttribute('aria-label') === label) as HTMLButtonElement;
    expect(btn('First page').disabled).toBe(true);
    btn('Next page').click();
    expect(el.gridEngine.getState().pagination.pageIndex).toBe(1);
    expect(q(el, '.pager').textContent).toContain('Page 2 of 3');
    expect(cell(el, 0, 0).textContent).toBe('25');
    btn('Last page').click();
    expect(el.gridEngine.getState().pagination.pageIndex).toBe(2);
    expect(rowIndexes(el).length).toBe(10);
    expect(btn('Next page').disabled).toBe(true);
    btn('Previous page').click();
    btn('First page').click();
    expect(events.map((e) => e.pageIndex)).toEqual([1, 2, 1, 0]);

    const size = q(el, '.pager select') as HTMLSelectElement;
    size.value = '50';
    size.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().pagination.pageSize).toBe(50);
    expect(events.at(-1)!.pageSize).toBe(50);
    expect(q(el, '.pager').textContent).toContain('Page 1 of 2');
  });

  it('is hidden when pagination is off', () => {
    const el = mount();
    el.columns = makeColumns(1);
    el.rows = makeRows(5, 1);
    expect(q(el, '.pager').hidden).toBe(true);
  });
});

describe('range selection, keyboard and copy', () => {
  const setup = () => {
    const el = mount();
    el.columns = makeColumns(4);
    el.rows = makeRows(200, 4);
    const view = sizeViewport(el, 800, 300);
    return { el, view };
  };

  it('selects with the mouse and extends with shift and drag', () => {
    const { el } = setup();
    const events = vi.fn();
    el.addEventListener('cobalt-selection-change', (e) => events((e as CustomEvent).detail));
    mouseDown(cell(el, 1, 1));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    mouseDown(cell(el, 3, 2), { shiftKey: true });
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    const range = el.gridEngine.getState().selectionRanges[0];
    expect(range.start).toMatchObject({ rowIndex: 1, colIndex: 1 });
    expect(range.end).toMatchObject({ rowIndex: 3, colIndex: 2 });
    expect(qa(el, `${S.cell}${S.selected}`).length).toBe(6);
    expect(qa(el, `${S.cell}${S.active}`).length).toBe(1);
    expect(q(el, '.status').textContent).toContain('Selected: 6');
    expect(events).toHaveBeenCalled();

    // Drag
    mouseDown(cell(el, 5, 0));
    cell(el, 7, 1).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(qa(el, `${S.cell}${S.selected}`).length).toBe(6);
    // After the drag ends, hovering does not extend
    cell(el, 9, 3).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    expect(qa(el, `${S.cell}${S.selected}`).length).toBe(6);
  });

  it('moves with the arrow keys, extends with shift and jumps with ctrl', () => {
    const { el } = setup();
    mouseDown(cell(el, 0, 0));
    press(el, 'ArrowDown');
    press(el, 'ArrowRight');
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    press(el, 'ArrowDown', { shiftKey: true });
    press(el, 'ArrowDown', { shiftKey: true });
    const r = el.gridEngine.getState().selectionRanges[0];
    expect(r.end.rowIndex).toBe(3);
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    press(el, 'ArrowDown', { ctrlKey: true });
    expect(el.gridEngine.getState().activeCell!.rowIndex).toBe(199);
    press(el, 'Home');
    expect(el.gridEngine.getState().activeCell!.colIndex).toBe(0);
    press(el, 'End');
    expect(el.gridEngine.getState().activeCell!.colIndex).toBe(3);
    press(el, 'ArrowRight');
    expect(el.gridEngine.getState().activeCell!.colIndex).toBe(3);
    press(el, 'ArrowUp', { ctrlKey: true });
    expect(el.gridEngine.getState().activeCell!.rowIndex).toBe(0);
    press(el, 'PageDown');
    expect(el.gridEngine.getState().activeCell!.rowIndex).toBeGreaterThan(3);
    press(el, 'Tab');
    expect(el.gridEngine.getState().activeCell!.colIndex).toBe(0);
  });

  it('scrolls to keep the active cell in view', () => {
    const { el, view } = setup();
    mouseDown(cell(el, 0, 0));
    press(el, 'ArrowDown', { ctrlKey: true });
    expect(view.vp.scrollTop).toBeGreaterThan(36 * 150);
    expect(rowIndexes(el)).toContain(199);
    expect(cell(el, 199, 0).classList.contains(S.active.slice(1))).toBe(true);
  });

  it('selects everything with Ctrl+A', () => {
    const { el } = setup();
    press(el, 'a', { ctrlKey: true });
    const r = el.gridEngine.getState().selectionRanges[0];
    expect(r.end).toMatchObject({ rowIndex: 199, colIndex: 3 });
  });

  it('puts the range on the clipboard as TSV and HTML, and raises cobalt-copy', () => {
    const { el } = setup();
    mouseDown(cell(el, 1, 0));
    press(el, 'ArrowDown', { shiftKey: true });
    press(el, 'ArrowRight', { shiftKey: true });
    const data: Record<string, string> = {};
    const evt = new Event('copy', { bubbles: true, cancelable: true }) as ClipboardEvent;
    Object.defineProperty(evt, 'clipboardData', { value: { setData: (k: string, v: string) => (data[k] = v) } });
    const copied = vi.fn();
    el.addEventListener('cobalt-copy', (e) => copied((e as CustomEvent).detail));
    q(el, '.grid').dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);
    expect(data['text/plain']).toBe('1\tr1c1\n2\tr2c1');
    expect(data['text/html']).toContain('<td>r2c1</td>');
    expect(copied).toHaveBeenCalledWith({ text: '1\tr1c1\n2\tr2c1', rows: 2, columns: 2 });
    expect(el.copySelection()).toBe('1\tr1c1\n2\tr2c1');
    expect(el.copySelection(true)).toBe('Col 0\tCol 1\n1\tr1c1\n2\tr2c1');
  });

  it('copies evaluated formula values', () => {
    const el = mount();
    el.columns = [
      { key: 'a', title: 'A', dataType: 'number' },
      { key: 'b', title: 'B', dataType: 'number' },
    ];
    el.rows = [{ id: 1, a: 2, b: '=A1*10' }];
    sizeViewport(el, 800, 300);
    mouseDown(cell(el, 0, 0));
    press(el, 'ArrowRight', { shiftKey: true });
    expect(el.copySelection()).toBe('2\t20');
  });

  it('starts editing with Enter or by typing, commits with Enter and cancels with Escape', () => {
    const el = mount({ editable: '' });
    el.columns = makeColumns(2);
    el.rows = [{ id: 'a', c0: 'one', c1: 'two' }];
    sizeViewport(el, 800, 300);
    const edits = vi.fn();
    el.addEventListener('cobalt-cell-edit', (e) => edits((e as CustomEvent).detail));

    mouseDown(cell(el, 0, 0));
    press(el, 'Enter');
    let input = q(el, `input${S.cellInput}`) as HTMLInputElement;
    expect(input.value).toBe('one');
    input.value = 'uno';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(edits).toHaveBeenCalledWith({ rowId: 'a', colKey: 'c0', value: 'uno' });
    expect(q(el, `input${S.cellInput}`)).toBeNull();

    mouseDown(cell(el, 0, 1));
    press(el, 'x');
    input = q(el, `input${S.cellInput}`) as HTMLInputElement;
    expect(input.value).toBe('x');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(q(el, `input${S.cellInput}`)).toBeNull();
    expect(edits).toHaveBeenCalledTimes(1);
    expect(cell(el, 0, 1).textContent).toBe('two');
  });

  it('does not edit when the grid is not editable', () => {
    const el = mount();
    el.columns = makeColumns(1);
    el.rows = makeRows(2, 1);
    sizeViewport(el, 800, 300);
    mouseDown(cell(el, 0, 0));
    press(el, 'Enter');
    expect(q(el, `input${S.cellInput}`)).toBeNull();
  });
});

describe('events', () => {
  it('raises cell and row click events', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(3, 2);
    sizeViewport(el, 800, 300);
    const cellClick = vi.fn();
    const rowClick = vi.fn();
    el.addEventListener('cobalt-cell-click', (e) => cellClick((e as CustomEvent).detail));
    el.addEventListener('cobalt-row-click', (e) => rowClick((e as CustomEvent).detail));
    cell(el, 1, 1).click();
    expect(cellClick).toHaveBeenCalledWith({ rowId: 1, rowIndex: 1, colKey: 'c1', colIndex: 1, value: 'r1c1' });
    expect(rowClick.mock.calls[0][0].rowId).toBe(1);
    const dbl = vi.fn();
    el.addEventListener('cobalt-row-dblclick', (e) => dbl((e as CustomEvent).detail));
    cell(el, 2, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(dbl).toHaveBeenCalledWith({ rowId: 2, row: expect.objectContaining({ id: 2 }), rowIndex: 2 });
  });

  it('raises cobalt-scroll', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(500, 2);
    const view = sizeViewport(el, 800, 300);
    const scroll = vi.fn();
    el.addEventListener('cobalt-scroll', (e) => scroll((e as CustomEvent).detail));
    view.scrollTo(720);
    expect(scroll).toHaveBeenCalledWith({ scrollTop: 720, scrollLeft: 0 });
  });

  it('raises cobalt-sort-change for engine sorts too, once each', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(5, 2);
    const spy = vi.fn();
    el.addEventListener('cobalt-sort-change', spy);
    el.gridEngine.setSortModel([{ colKey: 'c1', direction: 'asc' }]);
    expect(spy).toHaveBeenCalledTimes(1);
    el.setQuickSearch('r1');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not raise change events for the first render', () => {
    const spy = vi.fn();
    const el = document.createElement('cobalt-grid');
    for (const n of ['sort', 'filter', 'page', 'selection', 'column']) el.addEventListener(`cobalt-${n}-change`, spy);
    document.body.appendChild(el);
    expect(spy).not.toHaveBeenCalled();
  });

  it('resizes a column from its handle', () => {
    const el = mount();
    el.columns = makeColumns(2);
    el.rows = makeRows(2, 2);
    sizeViewport(el, 800, 300);
    const handle = q(el, `[data-col-key="c0"] ${S.resizer}`);
    handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 100 }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160 }));
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(el.gridEngine.getState().columnWidths.c0).toBe(160);
    expect(q(el, '[data-col-key="c0"]').style.width).toBe('160px');
  });
});

describe('themes and locale', () => {
  it('ships all seven themes, five of them as a part', async () => {
    const el = mount();
    const { LATE_THEME_CSS } = await import('../themes');
    const css = q(el, 'style').textContent! + LATE_THEME_CSS;
    for (const t of ['alpine', 'midnight', 'paper', 'liquid-glass', 'compact-terminal', 'high-contrast']) {
      expect(css).toContain(`:host([theme="${t}"])`);
    }
    expect(css).toContain('--cg-accent');
    expect(css).toMatch(/:host\{[^}]*--cg-bg:#0b0d12/);
  });

  it('uses 28px rows for compact-terminal and honours row-height', () => {
    const el = mount({ theme: 'compact-terminal' });
    el.columns = makeColumns(1);
    el.rows = makeRows(5, 1);
    sizeViewport(el, 800, 300);
    expect(q(el, `${S.row}`).style.height).toBe('28px');
    el.setAttribute('row-height', '44');
    expect(q(el, `${S.row}`).style.height).toBe('44px');
  });

  it('keeps the legacy variable names working from outside', () => {
    const el = mount();
    const css = q(el, 'style').textContent!;
    expect(css).toContain('--cg-header-bg:var(--cg-header,');
    expect(css).toContain('--cg-text-muted:var(--cg-muted,');
    expect(css).toContain('--cg-row-hover:var(--cg-hover,');
  });

  it('translates through localeText', () => {
    const el = mount({ pagination: '' });
    el.columns = makeColumns(2);
    el.rows = makeRows(5, 2);
    sizeViewport(el, 800, 300);
    expect((q(el, '.toolbar input') as HTMLInputElement).placeholder).toBe('Search all columns');
    el.localeText = { searchPlaceholder: 'Alle Spalten durchsuchen', columns: 'Spalten', page: 'Seite', of: 'von', noRows: 'Keine Zeilen' };
    expect((q(el, '.toolbar input') as HTMLInputElement).placeholder).toBe('Alle Spalten durchsuchen');
    expect(qa(el, '.toolbar button').some((b) => b.textContent === 'Spalten')).toBe(true);
    expect(q(el, '.pager').textContent).toContain('Seite 1 von 1');
    expect(el.localeText?.columns).toBe('Spalten');
  });
});

describe('grouping', () => {
  it('draws group rows with a toggle that expands and collapses', () => {
    const el = mount();
    el.columns = [
      { key: 'team', title: 'Team', width: 120 },
      { key: 'n', title: 'N', width: 80, dataType: 'number' },
    ];
    el.rows = [
      { id: 1, team: 'A', n: 1 },
      { id: 2, team: 'A', n: 2 },
      { id: 3, team: 'B', n: 3 },
    ];
    sizeViewport(el, 800, 300);
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    const groups = qa(el, `${S.row}${S.groupRow}`);
    expect(groups.length).toBe(2);
    expect(groups[0].getAttribute('aria-expanded')).toBe('true');
    const oldRows = () => qa(el, `${S.body} ${S.row}`);
    const before = oldRows().length;
    (groups[0].querySelector(`${S.toggle}`) as HTMLElement).click();
    expect(oldRows().length).toBe(before - 2);
    expect(qa(el, `${S.row}${S.groupRow}`)[0].getAttribute('aria-expanded')).toBe('false');
  });

  it('raises cobalt-group-close and cobalt-group-open with the key and level', () => {
    const el = mount();
    el.columns = [
      { key: 'team', title: 'Team', width: 120 },
      { key: 'n', title: 'N', width: 80, dataType: 'number' },
    ];
    el.rows = [
      { id: 1, team: 'A', n: 1 },
      { id: 3, team: 'B', n: 3 },
    ];
    sizeViewport(el, 800, 300);
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    const seen: Array<[string, unknown]> = [];
    for (const type of ['cobalt-group-close', 'cobalt-group-open']) {
      el.addEventListener(type, (e) => seen.push([type, (e as CustomEvent).detail]));
    }
    const toggle = () => (qa(el, `${S.row}${S.groupRow}`)[0].querySelector(`${S.toggle}`) as HTMLElement).click();
    toggle();
    toggle();
    expect(seen).toEqual([
      ['cobalt-group-close', { groupKey: 'team=A', level: 0 }],
      ['cobalt-group-open', { groupKey: 'team=A', level: 0 }],
    ]);
  });
});

describe('column filter event', () => {
  it('raises cobalt-column-filter-change for the one column that changed', () => {
    const el = mount();
    el.columns = makeColumns(3);
    el.rows = makeRows(5, 3);
    sizeViewport(el, 800, 300);
    const seen: unknown[] = [];
    el.addEventListener('cobalt-column-filter-change', (e) => seen.push((e as CustomEvent).detail));
    const a = { colKey: 'c1', operator: 'contains' as const, value: 'r1' };
    el.gridEngine.setColumnFilter(a);
    el.gridEngine.setColumnFilter({ colKey: 'c2', operator: 'contains', value: 'x' });
    el.gridEngine.setColumnFilter(null, 'c1');
    expect(seen).toEqual([
      { colKey: 'c1', filter: a },
      { colKey: 'c2', filter: { colKey: 'c2', operator: 'contains', value: 'x' } },
      { colKey: 'c1', filter: null },
    ]);
  });
});

describe('audit fixes', () => {
  defineCobaltGridElement();

  const mount = (html: string, attrs: Record<string, string> = {}) => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.innerHTML = html;
    document.body.appendChild(el);
    return el;
  };

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  describe('audit: web-components', () => {
    it('unrelated attribute changes keep runtime search state', () => {
      const el = mount('', { 'quick-search': 'x' });
      expect(el.gridEngine.getState().quickSearch).toBe('x');
      el.gridEngine.setQuickSearch('y');
      el.setAttribute('theme', 'alpine');
      el.setAttribute('height', '300');
      document.body.appendChild(el);
      expect(el.gridEngine.getState().quickSearch).toBe('y');
    });

    it('unrelated attribute changes keep runtime pagination state', () => {
      const el = mount('');
      el.gridEngine.setPagination({ enabled: true, pageSize: 10 });
      el.setAttribute('theme', 'alpine');
      const p = el.gridEngine.getState().pagination;
      expect(p.enabled).toBe(true);
      expect(p.pageSize).toBe(10);
    });

    it('changing a synced attribute is still applied', () => {
      const el = mount('', { 'quick-search': 'x' });
      el.setAttribute('quick-search', 'z');
      expect(el.gridEngine.getState().quickSearch).toBe('z');
      el.setAttribute('pagination', '');
      el.setAttribute('page-size', '5');
      const p = el.gridEngine.getState().pagination;
      expect(p.enabled).toBe(true);
      expect(p.pageSize).toBe(5);
    });

    it('empty number and currency cells stay empty', () => {
      const el = mount(`<table><thead><tr><th data-key="n" data-type="number">N</th><th data-key="c" data-type="currency">C</th></tr></thead>
      <tbody><tr><td></td><td>$5</td></tr><tr><td>3</td></tr></tbody></table>`);
      const rows = el.rows.map((r) => r.data as Record<string, unknown>);
      expect(rows[0].n).toBe('');
      expect(rows[0].c).toBe(5);
      expect(rows[1].n).toBe(3);
      expect(rows[1].c).toBe('');
    });

    it('header row without thead is not imported as data', () => {
      const el = mount(`<table><tr><th>Name</th><th>Qty</th></tr><tr><td>A</td><td>1</td></tr></table>`);
      expect(el.columns).toHaveLength(2);
      expect(el.rows).toHaveLength(1);
      expect((el.rows[0].data as Record<string, unknown>).name).toBe('A');
    });

    const editCell = (el: CobaltGridElement, value: string) => {
      const td = el.shadowRoot!.querySelector('[role="gridcell"]') as HTMLElement;
      td.dispatchEvent(new Event('dblclick', { bubbles: true }));
      const inp = el.shadowRoot!.querySelector(`input${S.cellInput}`) as HTMLInputElement;
      inp.value = value;
      inp.dispatchEvent(new Event('blur'));
    };
    const one = (type: string, v: string) =>
      mount(
        `<table><thead><tr><th data-key="v" data-type="${type}">V</th></tr></thead><tbody><tr data-id="r"><td>${v}</td></tr></tbody></table>`,
        { editable: '' }
      );

    it('editing a boolean column stores a boolean', () => {
      const el = one('boolean', 'x');
      el.rows = [{ id: 'r', data: { v: true } } as never];
      // A boolean cell is a box that toggles, and never opens a text editor
      el.shadowRoot!.querySelector<HTMLInputElement>('[role="gridcell"] input.cg-checkbox')!.click();
      expect((el.rows[0].data as Record<string, unknown>).v).toBe(false);
    });

    it('editing percent, progress and rating columns stores numbers', () => {
      for (const t of ['percent', 'progress', 'rating']) {
        document.body.innerHTML = '';
        const el = one(t, '1');
        editCell(el, '4');
        // A number typed into a percent column is a percentage, so 4 is stored as 0.04
        expect((el.rows[0].data as Record<string, unknown>).v, t).toBe(t === 'percent' ? 0.04 : 4);
      }
    });

    it('blur without a change fires no edit event', () => {
      const el = one('text', 'same');
      const spy = vi.fn();
      el.addEventListener('cobalt-cell-edit', spy);
      editCell(el, 'same');
      expect(spy).not.toHaveBeenCalled();
    });

    it('src change rebuilds auto-derived columns', async () => {
      const payloads: Record<string, unknown> = {
        '/a.json': [{ name: 'A', age: 1 }],
        '/b.json': [{ city: 'X', pop: 2 }],
      };
      vi.stubGlobal('fetch', async (u: string) => ({ json: async () => payloads[u] }));
      const el = mount('');
      await el.loadFromUrl('/a.json');
      await el.loadFromUrl('/b.json');
      expect(el.columns.map((c) => c.key)).toEqual(['city', 'pop']);
    });
  });
});

describe('the checkbox column', () => {
  defineCobaltGridElement();
  type Row = Record<string, unknown>;
  const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

  function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    document.body.appendChild(el);
    return el;
  }
  const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
  afterEach(() => (document.body.innerHTML = ''));

  const columns = [
    { key: 'g', title: 'G', width: 100, editable: true },
    { key: 'n', title: 'N', width: 100, editable: true },
  ];

  describe('the checkbox column', () => {
    it('draws one box a row when rows turn into groups, and one in a pinned row', async () => {
      const el = mount({ 'row-selection': '' });
      el.columns = columns;
      el.rows = [1, 2, 3].map((id) => ({ id, g: 'a', n: id }));
      await vi.waitFor(() => expect(qa(el, `${S.body} ${S.rowSelect}`)).toHaveLength(3), { timeout: 5000 });
      el.engine.setPinnedTopRows([{ id: 'p', g: 'p', n: 0 }]);
      el.engine.setGrouping({ columns: ['g'] });
      await tick(20);
      for (const row of qa(el, `${S.body} ${S.row}, ${S.pinnedBody} ${S.row}`)) {
        expect(row.querySelectorAll(`:scope > ${S.rowSelect}`)).toHaveLength(1);
      }
      expect(qa(el, `${S.pinnedBody} ${S.rowSelect}`).length).toBeGreaterThan(0);
    });
  });

  it('a merged cell is drawn while any of its rows is in view', async () => {
    const el = mount();
    el.autoMergeColumns = ['g'];
    el.columns = columns;
    el.rows = Array.from({ length: 300 }, (_, i) => ({ id: i, g: 'same', n: i }));
    const vp = el.shadowRoot!.querySelector(`${S.viewport}`) as HTMLElement;
    Object.defineProperty(vp, 'clientWidth', { value: 600 });
    Object.defineProperty(vp, 'clientHeight', { value: 300 });
    let top = 0;
    Object.defineProperty(vp, 'scrollTop', { get: () => top, set: (v) => (top = v) });
    top = 4000;
    vp.dispatchEvent(new Event('scroll'));
    await tick(20);
    const rows = qa(el, `${S.body} ${S.row}`).map((r) => Number(r.dataset.ri)).sort((a, b) => a - b);
    expect(rows[0]).toBe(0);
    expect(rows[1]).toBeGreaterThan(50);
    expect(rows.length).toBeLessThan(60);
  });

  it('a server-side source that takes edits can be pasted into', async () => {
    const updateRows = vi.fn(async () => undefined);
    const el = mount({ editable: '' });
    el.columns = columns;
    el.serverSide = { getRows: async () => ({ rows: [{ id: 1, g: 'a', n: 1 }], totalRows: 1 }), updateRows };
    await vi.waitFor(() => expect((el as never as { edit: unknown }).edit).toBeTruthy(), { timeout: 5000 });
    await vi.waitFor(() => expect(el.engine.getState().visibleRows[0]?.data?.g).toBe('a'));
    el.engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.assign(e, { clipboardData: { getData: () => 'pasted' } });
    el.shadowRoot!.querySelector('.grid')!.dispatchEvent(e);
    await tick();
    expect(el.engine.getState().visibleRows[0].data.g).toBe('pasted');
    expect(updateRows).toHaveBeenCalledTimes(1);
  });

  it('lets go of mounted cells when it leaves the page, and draws them again when it comes back', async () => {
    const mountCell = vi.fn((host: HTMLElement) => void (host.textContent = 'x'));
    const unmountCell = vi.fn();
    const el = mount();
    el.columns = [{ key: 'g', title: 'G', mountCell, unmountCell }] as never;
    el.rows = [{ id: 1, g: 'a' }];
    await vi.waitFor(() => expect(mountCell).toHaveBeenCalled(), { timeout: 5000 });
    el.remove();
    expect(unmountCell).toHaveBeenCalledTimes(1);
    const before = mountCell.mock.calls.length;
    document.body.appendChild(el);
    expect(mountCell.mock.calls.length).toBeGreaterThan(before);
  });

  it('reports the selection when a selected row is removed', async () => {
    const el = mount({ 'row-selection': '' });
    el.columns = columns;
    el.rows = [{ id: 1, g: 'a', n: 1 }, { id: 2, g: 'b', n: 2 }];
    el.selectedRowIds = [1, 2];
    const seen: unknown[] = [];
    el.addEventListener('cobalt-row-selection-change', (e) => seen.push((e as CustomEvent).detail.selectedRowIds));
    el.engine.removeRows([1]);
    expect(seen.at(-1)).toEqual([2]);
  });

  it('counts a master row once when its detail panel is in the range', async () => {
    const el = mount();
    el.columns = columns;
    el.renderDetailRow = () => 'd';
    el.rows = [{ id: 1, g: 'a', n: 5 }, { id: 2, g: 'b', n: 7 }];
    el.engine.toggleMasterRowExpanded(1);
    el.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 2, colIndex: 1 } }]);
    expect(el.shadowRoot!.textContent).toContain('Sum: 12');
  });

  it('leaves a column out of every file when it is not exportable', () => {
    const el = mount();
    el.columns = [columns[0], { ...columns[1], exportable: false }];
    el.rows = [{ id: 1, g: 'a', n: 'secret' }];
    expect(el.exportCSV()).not.toContain('secret');
    expect(el.exportJSON()).not.toContain('secret');
  });

  it('reads a floating filter on a date and time column as dates', () => {
    expect(parseFloatingFilter('>2024-01-01', { key: 'd', title: 'D', dataType: 'datetime' })).toMatchObject({ operator: 'gt' });
    expect(parseFloatingFilter('>5', { key: 'b', title: 'B', dataType: 'bigint' })).toMatchObject({ operator: 'gt' });
  });
});

describe('cobalt-grid custom element', () => {
  describe('Stage 6 — @cobalt-grid/web-components (<cobalt-grid> Custom Element)', () => {
    it('registers <cobalt-grid> and hydrates declarative HTML <table> for HTMX progressive enhancement', async () => {
      defineCobaltGridElement();
      const el = document.createElement('cobalt-grid') as CobaltGridElement;
      el.setAttribute('theme', 'alpine');
      el.setAttribute('editable', '');
      el.innerHTML = `
      <table>
        <thead>
          <tr>
            <th data-key="product">Product</th>
            <th data-key="price" data-type="currency">Price</th>
          </tr>
        </thead>
        <tbody>
          <tr data-id="p1"><td>Alpha</td><td>$120</td></tr>
          <tr data-id="p2"><td>Beta</td><td>$250</td></tr>
        </tbody>
      </table>
    `;
      document.body.appendChild(el);

      expect(el.columns).toHaveLength(2);
      expect(el.rows).toHaveLength(2);
      expect(el.shadowRoot?.textContent).toContain('Alpha');
      expect(el.shadowRoot?.textContent).toContain('$250.00');

      const sortSpy = vi.fn();
      el.addEventListener('cobalt-sort-change', sortSpy);
      const th = el.shadowRoot?.querySelector('[role="columnheader"]');
      th?.click();
      expect(sortSpy).toHaveBeenCalledTimes(1);

      expect(el.exportCSV()).toContain('Product,Price');
      expect((await el.exportXLSX()).length).toBeGreaterThan(400);
      expect((await el.exportPDF()).length).toBeGreaterThan(200);

      // Verify search input DOM node is preserved across re-renders (no focus loss!)
      const searchBefore = el.shadowRoot?.querySelector('input[type="search"]') as HTMLInputElement;
      el.setQuickSearch('Beta');
      const searchAfter = el.shadowRoot?.querySelector('input[type="search"]') as HTMLInputElement;
      expect(searchAfter).toBe(searchBefore);
      expect(el.shadowRoot?.textContent).toContain('Beta');
      expect(el.shadowRoot?.textContent).not.toContain('Alpha');

      document.body.removeChild(el);
    });

    it('evaluates Excel formulas inside <cobalt-grid> for Vanilla/Angular/Vue/Svelte apps', () => {
      const el = document.createElement('cobalt-grid') as CobaltGridElement;
      document.body.appendChild(el);
      el.columns = [
        { key: 'a', title: 'A', dataType: 'number' },
        { key: 'b', title: 'B', dataType: 'number' },
        { key: 'sum', title: 'Sum', dataType: 'number' },
      ];
      el.rows = [{ id: '1', a: 15, b: 27, sum: '=A1+B1' }];

      expect(el.shadowRoot?.textContent).toContain('42');
      document.body.removeChild(el);
    });

    it('fires cobalt-rows-changed for row adds, removes and key swaps, and stops when detached', () => {
      const el = document.createElement('cobalt-grid') as CobaltGridElement;
      document.body.appendChild(el);
      el.columns = [{ key: 'a', title: 'A' }];
      el.rows = [{ id: 'r1', a: 1 }];
      const spy = vi.fn();
      el.addEventListener('cobalt-rows-changed', (e) => spy((e as CustomEvent).detail));

      el.gridEngine.addRow({ id: 'r2', a: 2 }, undefined, 'server');
      el.gridEngine.replaceRowId('r2', 'r3');
      el.gridEngine.removeRows(['r1']);
      expect(spy).toHaveBeenCalledTimes(3);
      expect(spy.mock.calls[0][0].source).toBe('server');
      expect(spy.mock.calls[0][0].added[0].row.id).toBe('r2');
      expect(spy.mock.calls[1][0].replaced).toEqual([{ oldId: 'r2', newId: 'r3' }]);
      expect(spy.mock.calls[2][0].removed[0].row.id).toBe('r1');

      document.body.removeChild(el);
      el.gridEngine.addRow({ id: 'r4', a: 4 });
      expect(spy).toHaveBeenCalledTimes(3);
    });
  });
});
