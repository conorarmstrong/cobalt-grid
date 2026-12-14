import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { buildHeaderModel, createHeaderView, startColumnResize, type HeaderHooks, type HeaderRowSlot, type HeaderSlotHost, type HeaderViewOptions } from '../header.js';
import { compoundText, filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal/lazy';
import { headerFeatures } from '../header-features.js';

const text = { filterToText, parseFloatingFilter };
import { computeColumnLayout } from '../layout.js';

type Rec = Record<string, unknown>;
const t = (key: string) => key;

const cols = (): ColumnDef<Rec>[] => [
  { key: 'a', title: 'A', width: 100, pinned: 'left' },
  { key: 'b', title: 'B', width: 120, dataType: 'number', groupHeader: 'G' } as ColumnDef<Rec>,
  { key: 'c', title: 'C', width: 80, groupHeader: 'G' } as ColumnDef<Rec>,
  { key: 'd', title: 'D', width: 60, pinned: 'right' },
];

function setup(extra: Partial<HeaderViewOptions<Rec>> = {}, columns = cols(), select = false) {
  const engine = new GridEngine<Rec>({ columns, rows: [{ id: 1, a: 'x', b: 2, c: 3, d: 4 }, { id: 2, a: 'y', b: 1, c: 3, d: 4 }] });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const dragging = { current: null as string | null };
  const hooks: HeaderHooks<Rec> = {
    openMenu: vi.fn(),
    startResize: vi.fn(),
    autoSize: vi.fn(),
    toggleGroupBand: vi.fn(),
    draggingColumn: dragging,
  };
  const view = createHeaderView<Rec>(host);
  let floating = false;
  const draw = (over: Partial<HeaderViewOptions<Rec>> = {}) => {
    const state = engine.getState();
    const layout = computeColumnLayout(state, 150, false, select);
    view.update({
      state,
      layout,
      colStart: layout.leftCount,
      colEnd: layout.centerEnd,
      gridId: 'g',
      t,
      showFloatingFilters: floating,
      enableColumnMenu: true,
      collapsedGroups: {},
      focus: null,
      engine,
      rtl: false,
      hooks,
      features: headerFeatures as never,
      text,
      ...extra,
      ...over,
    });
  };
  draw();
  const unsub = engine.subscribe(() => draw({ showFloatingFilters: floating }));
  return {
    engine, host, view, hooks, dragging, draw,
    floating: (on: boolean) => {
      floating = on;
      draw({ showFloatingFilters: on });
    },
    stop: () => {
      unsub();
      view.destroy();
      host.remove();
    },
  };
}

let current: ReturnType<typeof setup> | null = null;
afterEach(() => {
  current?.stop();
  current = null;
});
const mk = (...a: Parameters<typeof setup>) => (current = setup(...a));
const cell = (host: HTMLElement, key: string) => host.querySelector<HTMLElement>(`[data-col-key="${key}"]`)!;
const fire = (el: Element, type: string, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));

describe('the header model', () => {
  it('holds a band row, the names and a floating filter row, with the zone classes of the React header', () => {
    const engine = new GridEngine<Rec>({ columns: cols(), rows: [] });
    const state = engine.getState();
    const layout = computeColumnLayout(state, 150, false, false);
    const model = buildHeaderModel<Rec>({ state, layout, colStart: 1, colEnd: 3, gridId: 'g', t, showFloatingFilters: true, enableColumnMenu: true, collapsedGroups: {}, focus: null, groupKeys: () => ['b', 'c'], select: null, features: headerFeatures as never, text });
    expect(model.rows.map((r) => r.key)).toEqual(['band0', 'header', 'filter']);
    const names = model.rows[1];
    expect(names.left.map((c) => c.cls)).toEqual(['cg-header-cell cg-pinned-left cg-pinned-left-last']);
    expect(names.center.map((c) => c.cls)).toEqual(['cg-header-cell cg-cell-center-zone cg-header-right', 'cg-header-cell cg-cell-center-zone']);
    expect(names.right.map((c) => c.cls)).toEqual(['cg-header-cell cg-pinned-right cg-pinned-right-first']);
    expect(names.center[0].style).toEqual({ width: '120px', 'inset-inline-start': '0' });
    expect(names.center[0].attrs.id).toBe('g-hdr-header-1');
    expect(model.rows[2].center[1].attrs['data-filter-col']).toBe('c');
  });

  it('marks cells a framework draws and keeps the order of a row that has them', () => {
    const engine = new GridEngine<Rec>({ columns: cols(), rows: [] });
    const state = engine.getState();
    const layout = computeColumnLayout(state, 150, false, false);
    const slots: HeaderSlotHost<Rec> = { wants: (kind, c) => kind === 'headerIcon' && c?.key === 'a', attach: vi.fn(), update: vi.fn(), detach: vi.fn(), flush: vi.fn() };
    const withIcon = [{ ...cols()[0], headerIcon: 'i' }, ...cols().slice(1)] as ColumnDef<Rec>[];
    const e2 = new GridEngine<Rec>({ columns: withIcon, rows: [] });
    const m = buildHeaderModel<Rec>({ state: e2.getState(), layout: computeColumnLayout(e2.getState(), 150, false, false), colStart: 1, colEnd: 3, gridId: 'g', t, showFloatingFilters: false, enableColumnMenu: true, collapsedGroups: {}, focus: null, groupKeys: () => [], select: null, slots });
    const row = m.rows.find((r) => r.key === 'header')!;
    expect(row.left[0].slotted).toBe(true);
    expect(row.left[0].attrs['data-cg-cell']).toBe('header|h:a');
    expect(row.ordered).toBe(true);
    expect(row.left[0].style.order).toBe('0');
    expect(row.centerOrder).toBe(1);
    expect(row.right[0].style.order).toBe('2');
    expect(m.rows[0].ordered).toBe(false);
    void state;
    void layout;
  });
});

describe('drawing the header', () => {
  it('draws the rows, the cells and their parts, and keeps its nodes between draws', () => {
    const m = mk();
    const rows = [...m.host.children].map((r) => r.className);
    expect(rows).toEqual(['cg-header-row cg-header-row-bands', 'cg-header-row']);
    const b = cell(m.host, 'b');
    expect(b.className).toBe('cg-header-cell cg-cell-center-zone cg-header-right');
    expect(b.getAttribute('aria-sort')).toBe('none');
    expect(b.querySelector('.cg-header-label')!.textContent).toBe('B');
    expect(b.querySelector('.cg-header-menu-btn')).not.toBeNull();
    expect(b.querySelector('.cg-resize-handle')).not.toBeNull();
    m.engine.setSortModel([{ colKey: 'b', direction: 'asc' }]);
    expect(cell(m.host, 'b')).toBe(b);
    expect(b.getAttribute('aria-sort')).toBe('ascending');
    expect(b.querySelector('.cg-sort-indicator')).not.toBeNull();
    expect(b.classList.contains('cg-header-sorted')).toBe(true);
  });

  it('sorts on a click, adds on a shift click and shows the order number', () => {
    const m = mk();
    fire(cell(m.host, 'b'), 'click');
    expect(m.engine.getState().sortModel).toEqual([{ colKey: 'b', direction: 'asc' }]);
    fire(cell(m.host, 'c'), 'click', { shiftKey: true });
    expect(m.engine.getState().sortModel.map((s) => s.colKey)).toEqual(['b', 'c']);
    expect(cell(m.host, 'c').querySelector('.cg-sort-order')!.textContent).toBe('2');
  });

  it('opens the menu from the button and the right click, and the filter tab from the filter button', () => {
    const m = mk();
    fire(cell(m.host, 'b').querySelector('.cg-header-menu-btn')!, 'click');
    expect(m.hooks.openMenu).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'b' }), expect.anything(), 'general');
    expect(m.engine.getState().sortModel).toEqual([]);
    m.engine.setColumnFilter({ colKey: 'b', operator: 'gt', value: 1 }, 'b');
    fire(cell(m.host, 'b').querySelector('.cg-header-btn-active')!, 'click');
    expect(m.hooks.openMenu).toHaveBeenLastCalledWith(expect.objectContaining({ key: 'b' }), expect.anything(), 'filter');
    fire(cell(m.host, 'c'), 'contextmenu', { clientX: 7, clientY: 9 });
    const call = (m.hooks.openMenu as ReturnType<typeof vi.fn>).mock.calls.at(-1)!;
    expect([call[0].key, call[1].x, call[1].y, call[2]]).toEqual(['c', 7, 9, 'general']);
  });

  it('collapses a group header from a click and reports its columns', () => {
    const m = mk();
    const band = m.host.querySelector<HTMLElement>('[data-band="0:1"]')!;
    expect(band.getAttribute('aria-expanded')).toBe('true');
    expect(band.getAttribute('aria-colspan')).toBe('2');
    fire(band, 'click');
    expect(m.hooks.toggleGroupBand).toHaveBeenCalledWith('G', ['b', 'c']);
  });

  it('hands a press on the resize handle to the app and autosizes on a double click', () => {
    const m = mk();
    fire(cell(m.host, 'c').querySelector('.cg-resize-handle')!, 'mousedown');
    expect(m.hooks.startResize).toHaveBeenCalledWith(expect.anything(), 2);
    fire(cell(m.host, 'c').querySelector('.cg-resize-handle')!, 'dblclick');
    expect(m.hooks.autoSize).toHaveBeenCalledWith('c');
  });

  it('moves a column by drag and drop, and marks the side it would land on', () => {
    const m = mk();
    const from = cell(m.host, 'b');
    const to = cell(m.host, 'c');
    to.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 10, height: 10, x: 0, y: 0, toJSON: () => ({}) });
    fire(from, 'dragstart');
    expect(m.dragging.current).toBe('b');
    fire(to, 'dragover', { clientX: 90 });
    expect(cell(m.host, 'c').classList.contains('cg-drop-after')).toBe(true);
    fire(to, 'drop', { clientX: 90 });
    expect(m.engine.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'c', 'b', 'd']);
    expect(m.dragging.current).toBeNull();
    expect(cell(m.host, 'c').classList.contains('cg-drop-after')).toBe(false);
  });

  it('writes floating filters, follows outside changes and clears with the button', () => {
    const m = mk();
    m.floating(true);
    const input = cell(m.host, 'a').closest('.cg-header-row')!.nextElementSibling!.querySelector<HTMLInputElement>('[data-filter-col="a"] input')!;
    input.value = '^x';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(m.engine.getState().filters).toEqual([{ colKey: 'a', operator: 'startsWith', value: 'x' }]);
    expect(m.host.querySelector('[data-filter-col="a"] input')).toBe(input);
    expect(input.value).toBe('^x');
    m.engine.setColumnFilter({ colKey: 'a', operator: 'contains', value: 'zz' }, 'a');
    expect(input.value).toBe('zz');
    fire(m.host.querySelector('[data-filter-col="a"] .cg-clear-btn')!, 'click');
    expect(m.engine.getState().filters).toEqual([]);
    expect(input.value).toBe('');
  });

  it('shows a filter the box cannot edit as read-only text', () => {
    // The element's header part teaches the box to read AND and OR, so this is the box as the first load has it
    const had = { parse: compoundText.parse, write: compoundText.write };
    compoundText.parse = undefined;
    compoundText.write = undefined;
    try {
      const m = mk();
      m.floating(true);
      m.engine.setColumnFilter({ colKey: 'b', operator: 'gt', value: 1, extraConditions: [{ operator: 'lt', value: 9 }] } as never, 'b');
      const box = m.host.querySelector<HTMLInputElement>('[data-filter-col="b"] input')!;
      expect(box.readOnly).toBe(true);
      expect(box.value).not.toBe('');
    } finally {
      Object.assign(compoundText, had);
    }
  });

  it('draws the select-all box and applies it', () => {
    const m = mk({}, cols(), true);
    const box = m.host.querySelector<HTMLInputElement>('.cg-header-row:last-child .cg-cell-util input')!;
    expect(box.getAttribute('aria-label')).toBe('selectAllRows');
    box.click();
    expect(m.engine.getState().selectedRowIds.size).toBe(2);
    expect(m.host.querySelector<HTMLInputElement>('.cg-header-row:last-child .cg-cell-util input')!.checked).toBe(true);
  });

  it('paints focus on the cell and removes every node when destroyed', () => {
    const m = mk();
    m.draw({ focus: { level: 'header', ci: 1 } });
    expect(cell(m.host, 'b').classList.contains('cg-header-focused')).toBe(true);
    m.draw({ focus: null });
    expect(cell(m.host, 'b').classList.contains('cg-header-focused')).toBe(false);
    m.view.destroy();
    expect(m.host.childNodes).toHaveLength(0);
    m.host.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(m.engine.getState().sortModel).toEqual([]);
  });
});

describe('framework slots', () => {
  const withIcon = () => [{ ...cols()[0], headerIcon: 'i' }, ...cols().slice(1)] as ColumnDef<Rec>[];
  function store() {
    const attached: HeaderRowSlot<Rec>[] = [];
    const host: HeaderSlotHost<Rec> = {
      wants: (kind) => kind === 'headerIcon',
      attach: vi.fn((s) => attached.push(s)),
      update: vi.fn(),
      detach: vi.fn(),
      flush: vi.fn(),
    };
    return { attached, host };
  }

  it('makes one portal target for the pinned cells of a row and leaves the others to the renderer', () => {
    const s = store();
    const m = mk({ slots: s.host }, withIcon());
    expect(s.attached).toHaveLength(1);
    expect(s.attached[0].zone).toBe('pinned');
    expect(s.attached[0].cells.map((c) => c.key)).toEqual(['a']);
    expect(s.attached[0].host.parentElement!.className).toBe('cg-header-row');
    expect(cell(m.host, 'a')).toBeNull();
    expect(cell(m.host, 'b')).not.toBeNull();
    expect(s.host.flush).toHaveBeenCalled();
  });

  it('finds the cell of a framework-drawn element from the mark and sorts on its click', () => {
    const s = store();
    const m = mk({ slots: s.host }, withIcon());
    const [slot] = s.attached;
    const cellEl = document.createElement('div');
    for (const [k, v] of Object.entries(slot.cells[0].attrs)) if (v !== null) cellEl.setAttribute(k, v);
    const inner = document.createElement('span');
    cellEl.appendChild(inner);
    slot.host.appendChild(cellEl);
    fire(inner, 'click');
    expect(m.engine.getState().sortModel).toEqual([{ colKey: 'a', direction: 'asc' }]);
    // A button inside the cell has its own click
    const btn = document.createElement('button');
    cellEl.appendChild(btn);
    fire(btn, 'click');
    expect(m.engine.getState().sortModel).toEqual([{ colKey: 'a', direction: 'asc' }]);
  });

  it('detaches its targets when the cells no longer need the framework and when destroyed', () => {
    const s = store();
    const m = mk({ slots: s.host }, withIcon());
    m.draw({ state: new GridEngine<Rec>({ columns: cols(), rows: [] }).getState(), layout: computeColumnLayout(new GridEngine<Rec>({ columns: cols(), rows: [] }).getState(), 150, false, false) });
    m.view.destroy();
    expect(s.host.detach).toHaveBeenCalled();
  });
});

describe('column resize gesture', () => {
  it('follows the pointer, divides by the drawn scale and inverts at the end edge', () => {
    const engine = new GridEngine<Rec>({ columns: cols(), rows: [] });
    const vp = document.createElement('div');
    const col = engine.getState().columns[1];
    const end = vi.fn();
    startColumnResize(new MouseEvent('mousedown', { clientX: 100, cancelable: true }), { engine, col, width: 120, rtl: false, viewport: vp, end });
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 130 }));
    expect(engine.getColumnWidth('b')).toBe(150);
    document.dispatchEvent(new MouseEvent('mouseup'));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 200 }));
    expect(engine.getColumnWidth('b')).toBe(150);
    expect(end).toHaveBeenCalledTimes(1);
    startColumnResize(new MouseEvent('mousedown', { clientX: 100, cancelable: true }), { engine, col, width: 120, rtl: false, rightPinned: true, viewport: vp });
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 130 }));
    expect(engine.getColumnWidth('b')).toBe(90);
    document.dispatchEvent(new MouseEvent('mouseup'));
    startColumnResize(new MouseEvent('mousedown', { clientX: 100, cancelable: true }), { engine, col, width: 120, rtl: true, viewport: vp });
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 70 }));
    expect(engine.getColumnWidth('b')).toBe(150);
    document.dispatchEvent(new MouseEvent('mouseup'));
  });
});

describe('a decorator host', () => {
  const host = (dec: NonNullable<HeaderSlotHost<Rec>['decorate']>, wants: HeaderSlotHost<Rec>['wants'] = () => true): HeaderSlotHost<Rec> => ({
    wants,
    attach: vi.fn(),
    update: vi.fn(),
    detach: vi.fn(),
    flush: vi.fn(),
    decorate: dec,
  });

  it('adds nodes to the cells the renderer draws, in place of taking them over, and takes no portal target', () => {
    const icon = document.createElement('i');
    const btn = document.createElement('button');
    const slots = host({ name: (m) => (m.col.key === 'a' ? { icon, buttons: [btn] } : null), filter: () => null });
    const x = mk({ slots }, [{ key: 'a', title: 'A', width: 100, headerIcon: 'x', headerButtons: [{ key: 'k', label: 'K' }] } as never, { key: 'b', title: 'B', width: 100 }]);
    const a = cell(x.host, 'a');
    expect(Array.from(a.children).map((c) => c.className || c.tagName)).toEqual(['I', 'cg-header-label', 'BUTTON', 'cg-header-btn cg-header-menu-btn', 'cg-resize-handle']);
    expect(a.querySelector('i')).toBe(icon);
    expect(cell(x.host, 'b').querySelector('i')).toBeNull();
    expect(slots.attach).not.toHaveBeenCalled();
    // The nodes stay put while the header draws again
    x.engine.toggleSort('a', false);
    expect(a.querySelector('i')).toBe(icon);
    expect(a.querySelector('button')).toBe(btn);
  });

  it('puts the label content in the title span, and puts the text back when it goes', () => {
    const mine = document.createElement('b');
    mine.textContent = 'mine';
    let on = true;
    const x = mk({ slots: host({ name: (m) => (on && m.col.key === 'a' ? { label: mine } : null), filter: () => null }) });
    expect(cell(x.host, 'a').querySelector('.cg-header-label b')).toBe(mine);
    on = false;
    x.draw();
    x.engine.toggleSort('a', false);
    expect(cell(x.host, 'a').querySelector('.cg-header-label')!.textContent).toBe('A');
    expect(cell(x.host, 'a').querySelector('b')).toBeNull();
  });

  it('lets a decorator hold a floating filter cell, and reads input only from the box the renderer drew', () => {
    const wrap = document.createElement('div');
    const own = document.createElement('input');
    own.className = 'own';
    wrap.append(own);
    const x = mk({ slots: host({ name: () => null, filter: (m, _el, drawn) => (m.col.key === 'a' ? (wrap.prepend(...drawn), [wrap]) : null) }, (kind) => kind !== 'floatingFilter') });
    x.floating(true);
    const filterCell = x.host.querySelector<HTMLElement>('[data-filter-col="a"]')!;
    const box = filterCell.querySelector<HTMLInputElement>('.cg-floating-filter-input')!;
    expect(box.parentElement!.parentElement).toBe(wrap);
    // The box the renderer drew filters. The field that is the app's does not.
    own.value = 'zzz';
    own.dispatchEvent(new Event('input', { bubbles: true }));
    expect(x.engine.getState().filters).toEqual([]);
    box.value = 'x';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(x.engine.getState().filters).toHaveLength(1);
    // And the box is the same node after the header draws again, so typing keeps its focus
    x.engine.toggleSort('b', false);
    expect(filterCell.querySelector('.cg-floating-filter-input')).toBe(box);
  });

  it('tells the decorator when a cell goes', () => {
    const release = vi.fn();
    const x = mk({ slots: host({ name: () => null, filter: () => null, release }) });
    const a = cell(x.host, 'a');
    x.view.destroy();
    expect(release).toHaveBeenCalledWith(a);
  });
});

describe('a box the grid put in the header', () => {
  it('stays, with its focus, when the header is drawn again', () => {
    const m = mk();
    const box = document.createElement('input');
    box.className = 'cg-header-rename';
    m.host.appendChild(box);
    box.focus();
    m.view.refresh();
    m.draw({ showFloatingFilters: true });
    expect(box.parentNode).toBe(m.host);
    expect(m.host.lastElementChild).toBe(box);
    expect(document.activeElement).toBe(box);
  });
});
