import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, expect, vi } from 'vitest';
import type { CellMutation, GridRow } from '@cobalt-grid/core';
import { GridEngine } from '@cobalt-grid/core';
import { FilterPanel } from '../components/grid/Menus.js';
import { createTranslator } from '../components/grid/locale.js';
import { de } from '../locales/de.js';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { describe, isElementMode, isStrictMode, it, mountElement, scope, translate } from '../../test-support/interaction-mount';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

// ---------- harness ----------

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

interface Mounted {
  container: HTMLDivElement;
  api: CobaltGridApi<Rec>;
  rerender: (next: Partial<Props>) => void;
  unmount: () => void;
}

const live: Array<{ root: Root; container: HTMLDivElement; done?: boolean }> = [];

afterEach(() => {
  for (const { root, container, done } of live.splice(0)) {
    if (!done) act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'pct', title: 'Pct', dataType: 'percent', width: 100, editable: true },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, editable: true },
  { key: 'ro', title: 'Locked', width: 100 },
];

const makeRows = (n = 5): Rec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: ['Alice', 'Bob', 'Carol', 'Dave', 'Eve'][i % 5] + (i >= 5 ? String(i) : ''),
    qty: [10, 30, 20, 50, 40][i % 5] + Math.floor(i / 5) * 100,
    pct: [0.1, 0.2, 0.3, 0.4, 0.5][i % 5],
    done: i % 2 === 1,
    ro: `r${i + 1}`,
  }));

function mount(props: Partial<Props> = {}): Mounted {
  if (isElementMode()) return mountElement(props, { rows: makeRows(), columns: COLUMNS }) as unknown as Mounted;
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current: Partial<Props> = props;
  const render = () => {
    const grid = (
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...current}
        onGridReady={(a) => {
          api = a;
          current.onGridReady?.(a);
        }}
      />
    );
    root.render(isStrictMode() ? <React.StrictMode>{grid}</React.StrictMode> : grid);
  };
  act(render);
  const entry: { root: Root; container: HTMLDivElement; done?: boolean } = { root, container };
  live.push(entry);
  return {
    container,
    get api() {
      return api as CobaltGridApi<Rec>;
    },
    rerender: (next) => {
      current = { ...current, ...next };
      act(render);
    },
    unmount: () => {
      entry.done = true;
      act(() => root.unmount());
    },
  };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => scope(root).querySelector<E>(translate(sel));
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E[] => Array.from(scope(root).querySelectorAll<E>(translate(sel)));

const viewport = (m: Mounted): HTMLElement => q(m.container, '.cg-viewport') as HTMLElement;
const cell = (m: Mounted, ri: number, ci: number): HTMLElement => {
  const el = q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`);
  if (!el) throw new Error(`no cell ${ri},${ci}`);
  return el;
};
const header = (m: Mounted, key: string): HTMLElement => q(m.container, `.cg-header-cell[data-col-key="${key}"]`) as HTMLElement;
const state = (m: Mounted) => m.api.engine.getState();
const active = (m: Mounted) => {
  const a = state(m).activeCell;
  return a ? [a.rowIndex, a.colIndex] : null;
};
const data = (m: Mounted, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;

interface Mods {
  shift?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
}

function press(el: Element, key: string, mods: Mods = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    shiftKey: mods.shift,
    ctrlKey: mods.ctrl,
    metaKey: mods.meta,
    altKey: mods.alt,
  });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}

function mouse(el: Element, type: string, mods: Mods = {}, button = 0): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button,
        shiftKey: mods.shift,
        ctrlKey: mods.ctrl,
        metaKey: mods.meta,
      })
    );
  });
}

function clickCell(m: Mounted, ri: number, ci: number, mods: Mods = {}): void {
  const el = cell(m, ri, ci);
  mouse(el, 'mousedown', mods);
  act(() => {
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}

const editor = (m: Mounted): HTMLInputElement | null => q<HTMLInputElement>(m.container, '.cg-cell-editor');

/** Edit a cell through the keyboard and commit with the given key. */
function editCell(m: Mounted, ri: number, ci: number, text: string, commitKey: string = 'Enter'): void {
  clickCell(m, ri, ci);
  press(viewport(m), 'F2');
  const input = editor(m);
  if (!input) throw new Error('editor did not open');
  setValue(input, text);
  press(input, commitKey);
}

interface ClipboardStub {
  store: Record<string, string>;
  setData: (type: string, value: string) => void;
  getData: (type: string) => string;
}

function clipboardEvent(el: Element, type: 'copy' | 'cut' | 'paste', initial: Record<string, string> = {}): { ev: Event; cb: ClipboardStub } {
  const store: Record<string, string> = { ...initial };
  const cb: ClipboardStub = {
    store,
    setData: (t, v) => {
      store[t] = v;
    },
    getData: (t) => store[t] ?? '',
  };
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: cb });
  act(() => {
    el.dispatchEvent(ev);
  });
  return { ev, cb };
}

const rowOrder = (m: Mounted): Array<string | number> => state(m).visibleRows.map((r) => r.id);

// ==================== TESTS ====================

describe('CobaltGrid rendering and ARIA', () => {
  it('renders role grid, headers, rows and gridcells with correct counts', () => {
    const m = mount();
    const grid = q(m.container, '[role="grid"]') as HTMLElement;
    expect(grid).toBe(viewport(m));
    expect(grid.getAttribute('aria-rowcount')).toBe('6');
    expect(grid.getAttribute('aria-colcount')).toBe('5');
    expect(grid.getAttribute('aria-multiselectable')).toBe('true');
    expect(grid.tabIndex).toBe(0);
    const heads = qa(m.container, '[role="columnheader"]');
    expect(heads.map((h) => h.getAttribute('data-col-key'))).toEqual(['name', 'qty', 'pct', 'done', 'ro']);
    expect(heads.map((h) => h.getAttribute('aria-colindex'))).toEqual(['1', '2', '3', '4', '5']);
    expect(qa(m.container, '.cg-body [role="row"][data-ri]')).toHaveLength(5);
    expect(qa(m.container, '.cg-body [role="gridcell"]')).toHaveLength(25);
    expect(cell(m, 0, 0).textContent).toBe('Alice');
    expect(cell(m, 0, 1).textContent).toBe('10');
    expect(cell(m, 0, 2).textContent).toBe('10.0%');
    expect(q(cell(m, 1, 3), 'input[type="checkbox"]')).not.toBeNull();
    expect(qa(m.container, '.cg-body [role="row"]').map((r) => r.getAttribute('aria-rowindex'))).toEqual(['2', '3', '4', '5', '6']);
  });

  it('aria-rowcount follows the row count', () => {
    const m = mount({ rows: makeRows(12) });
    expect(viewport(m).getAttribute('aria-rowcount')).toBe('13');
    expect(qa(m.container, '.cg-body [role="row"][data-ri]').length).toBe(12);
  });

  it('aria-activedescendant is absent until a cell is active, then points at an existing selected cell', () => {
    const m = mount();
    expect(viewport(m).hasAttribute('aria-activedescendant')).toBe(false);
    clickCell(m, 2, 1);
    const id = viewport(m).getAttribute('aria-activedescendant') as string;
    expect(id).toBeTruthy();
    const target = document.getElementById(id);
    expect(target).not.toBeNull();
    expect(target).toBe(cell(m, 2, 1));
    expect(target?.getAttribute('role')).toBe('gridcell');
    expect(target?.getAttribute('aria-selected')).toBe('true');
    // exactly one element carries that id
    expect(qa(document.body, '[id]').filter((e) => e.id === id)).toHaveLength(1);
    press(viewport(m), 'ArrowRight');
    const id2 = viewport(m).getAttribute('aria-activedescendant') as string;
    expect(document.getElementById(id2)).toBe(cell(m, 2, 2));
  });

  it('aria-sort is none on sortable headers and absent on unsortable ones', () => {
    const cols = COLUMNS.map((c) => (c.key === 'ro' ? { ...c, sortable: false } : c));
    const m = mount({ columns: cols });
    expect(header(m, 'name').getAttribute('aria-sort')).toBe('none');
    expect(header(m, 'ro').hasAttribute('aria-sort')).toBe(false);
  });

  it('the active cell moves its aria-selected marker', () => {
    const m = mount();
    clickCell(m, 0, 0);
    expect(qa(m.container, '[aria-selected="true"][data-ci]')).toHaveLength(1);
    clickCell(m, 1, 1);
    const selected = qa(m.container, '[aria-selected="true"][data-ci]');
    expect(selected).toHaveLength(1);
    expect(selected[0]).toBe(cell(m, 1, 1));
  });

  it('onGridReady fires once with an api exposing engine, undo and imperative helpers', () => {
    const onReady = vi.fn();
    const m = mount({ onGridReady: onReady });
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(typeof m.api.undo).toBe('function');
    expect(typeof m.api.scrollToRow).toBe('function');
    expect(m.api.engine.getState().rawRows).toHaveLength(5);
    m.rerender({ rows: makeRows(3) });
    expect(onReady).toHaveBeenCalledTimes(1);
  });
});

describe('CobaltGrid overlays, locale and pinned rows', () => {
  it('shows the loading overlay and marks the grid busy', () => {
    const m = mount({ loading: true });
    const overlay = q(m.container, '.cg-overlay-loading') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.getAttribute('role')).toBe('status');
    expect(overlay.textContent).toContain('Loading');
    expect(viewport(m).getAttribute('aria-busy')).toBe('true');
    m.rerender({ loading: false });
    expect(q(m.container, '.cg-overlay-loading')).toBeNull();
    expect(viewport(m).hasAttribute('aria-busy')).toBe(false);
  });

  it('shows the empty overlay when there are no rows and hides it otherwise', () => {
    const m = mount({ rows: [] });
    const overlay = q(m.container, '.cg-overlay-empty') as HTMLElement;
    expect(overlay.textContent).toContain('No rows to show');
    expect(q(m.container, '.cg-overlay-loading')).toBeNull();
    const full = mount();
    expect(q(full.container, '.cg-overlay-empty')).toBeNull();
  });

  it('shows the no-matches overlay with a clear button when filters hide everything', () => {
    const m = mount();
    act(() => m.api.engine.setQuickSearch('zzzz-nothing'));
    const overlay = q(m.container, '.cg-overlay-empty') as HTMLElement;
    expect(overlay.textContent).toContain('No rows match the current filters');
    mouse(q(overlay, 'button') as HTMLElement, 'click');
    expect(state(m).quickSearch).toBe('');
    expect(q(m.container, '.cg-overlay-empty')).toBeNull();
    expect(state(m).visibleRows).toHaveLength(5);
  });

  it('does not show the empty overlay while loading', () => {
    const m = mount({ rows: [], loading: true });
    expect(q(m.container, '.cg-overlay-empty')).toBeNull();
    expect(q(m.container, '.cg-overlay-loading')).not.toBeNull();
  });

  it('localeText overrides appear in the UI', () => {
    const m = mount({
      rows: [],
      localeText: { searchPlaceholder: 'Zoek alles', noRows: 'Geen rijen', loading: 'Laden', clearFilters: 'Wis filters' },
    });
    const search = q<HTMLInputElement>(m.container, '.cg-search-input') as HTMLInputElement;
    expect(search.placeholder).toBe('Zoek alles');
    expect(search.getAttribute('aria-label')).toBe('Zoek alles');
    expect(q(m.container, '.cg-overlay-empty')?.textContent).toContain('Geen rijen');
    m.rerender({ loading: true, localeText: { loading: 'Laden' } });
    expect(q(m.container, '.cg-overlay-loading')?.textContent).toContain('Laden');
    // keys not overridden keep their defaults
    expect(qa(m.container, '.cg-toolbar button').some((b) => b.textContent?.includes('Columns'))).toBe(true);
  });

  it('localeText reaches header buttons and select-all checkbox labels', () => {
    const m = mount({ enableRowSelection: true, localeText: { selectAllRows: 'Alles kiezen', columnMenu: 'Kolommenu', selectRow: 'Rij kiezen' } });
    expect(q(m.container, 'input[aria-label="Alles kiezen"]')).not.toBeNull();
    expect(q(m.container, 'input[aria-label="Rij kiezen"]')).not.toBeNull();
    expect(q(header(m, 'name'), '.cg-header-menu-btn')?.getAttribute('aria-label')).toBe('Kolommenu: Name');
  });

  it('renders pinned top and bottom rows outside the scrolling body', () => {
    const m = mount({
      pinnedTopRows: [{ id: 'pt', name: 'TOP ROW', qty: 1 }],
      pinnedBottomRows: [{ id: 'pb', name: 'BOTTOM ROW', qty: 2 }, { id: 'pb2', name: 'BOTTOM TWO', qty: 3 }],
    });
    const top = qa(m.container, '.cg-row-pinned-top');
    const bottom = qa(m.container, '.cg-row-pinned-bottom');
    expect(top).toHaveLength(1);
    expect(top[0].textContent).toContain('TOP ROW');
    expect(bottom).toHaveLength(2);
    expect(bottom[1].textContent).toContain('BOTTOM TWO');
    expect(qa(m.container, '.cg-body .cg-row-pinned')).toHaveLength(0);
    // pinned rows are not part of the interactive row indexes
    expect(top[0].hasAttribute('data-ri')).toBe(false);
    expect(qa(m.container, '.cg-body [data-ri]')).toHaveLength(5);
    expect(state(m).visibleRows).toHaveLength(5);
  });

  it('pinned rows can be replaced through props', () => {
    const m = mount({ pinnedTopRows: [{ id: 'a', name: 'ONE' }] });
    m.rerender({ pinnedTopRows: [{ id: 'b', name: 'TWO' }] });
    expect(qa(m.container, '.cg-row-pinned-top').map((r) => r.textContent)).toEqual([expect.stringContaining('TWO')]);
  });

  it('status bar shows the row count and the quick-search box filters', () => {
    const m = mount();
    expect(q(m.container, '.cg-status-bar')?.textContent).toContain('Rows: 5');
    const search = q<HTMLInputElement>(m.container, '.cg-search-input') as HTMLInputElement;
    setValue(search, 'ali');
    expect(rowOrder(m)).toEqual([1]);
    expect(q(m.container, '.cg-status-bar')?.textContent).toContain('1 of 5');
    // the clear-filters chip appears and resets everything
    const chip = qa(m.container, '.cg-btn-chip')[0];
    expect(chip.textContent).toContain('Clear filters');
    mouse(chip, 'click');
    expect(search.value).toBe('');
    expect(state(m).visibleRows).toHaveLength(5);
  });
});

describe('CobaltGrid pointer selection', () => {
  it('click sets the active cell and a single-cell range', () => {
    const m = mount();
    clickCell(m, 2, 1);
    expect(active(m)).toEqual([2, 1]);
    expect(state(m).selectionRanges).toHaveLength(1);
    expect(state(m).activeCell?.rowId).toBe(3);
    expect(state(m).activeCell?.colKey).toBe('qty');
    expect(cell(m, 2, 1).classList.contains('cg-cell-active')).toBe(true);
    expect(cell(m, 2, 1).classList.contains('cg-cell-in-range')).toBe(true);
    expect(document.activeElement).toBe(viewport(m));
  });

  it('Shift+click makes a range from the active cell', () => {
    const m = mount();
    clickCell(m, 1, 1);
    clickCell(m, 3, 2, { shift: true });
    expect(state(m).selectionRanges).toHaveLength(1);
    const r = state(m).selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([1, 1, 3, 2]);
    expect(active(m)).toEqual([1, 1]);
    for (let ri = 1; ri <= 3; ri++) for (let ci = 1; ci <= 2; ci++) expect(cell(m, ri, ci).classList.contains('cg-cell-in-range')).toBe(true);
    expect(cell(m, 0, 1).classList.contains('cg-cell-in-range')).toBe(false);
    expect(cell(m, 4, 2).classList.contains('cg-cell-in-range')).toBe(false);
    expect(cell(m, 1, 1).classList.contains('cg-range-top')).toBe(true);
    expect(cell(m, 3, 2).classList.contains('cg-range-bottom')).toBe(true);
    // a second shift+click re-extends from the same anchor
    clickCell(m, 0, 0, { shift: true });
    const r2 = state(m).selectionRanges[0];
    expect([r2.start.rowIndex, r2.start.colIndex, r2.end.rowIndex, r2.end.colIndex]).toEqual([1, 1, 0, 0]);
  });

  it('Ctrl+click and Meta+click add further ranges', () => {
    const m = mount();
    clickCell(m, 0, 0);
    clickCell(m, 2, 2, { ctrl: true });
    expect(state(m).selectionRanges).toHaveLength(2);
    expect(active(m)).toEqual([2, 2]);
    clickCell(m, 4, 4, { meta: true });
    expect(state(m).selectionRanges).toHaveLength(3);
    expect(cell(m, 0, 0).classList.contains('cg-cell-in-range')).toBe(true);
    expect(cell(m, 4, 4).classList.contains('cg-cell-in-range')).toBe(true);
    // a plain click collapses back to one range
    clickCell(m, 1, 1);
    expect(state(m).selectionRanges).toHaveLength(1);
  });

  it('dragging from one cell to another selects the rectangle', () => {
    const m = mount();
    mouse(cell(m, 0, 0), 'mousedown');
    mouse(cell(m, 2, 1), 'mouseover');
    mouse(cell(m, 3, 3), 'mouseover');
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    const r = state(m).selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([0, 0, 3, 3]);
    // after mouseup, hovering no longer extends
    mouse(cell(m, 4, 4), 'mouseover');
    expect(state(m).selectionRanges[0].end.rowIndex).toBe(3);
  });

  it('right-click inside the selection keeps it; outside moves the active cell', () => {
    const m = mount();
    clickCell(m, 0, 0);
    clickCell(m, 2, 2, { shift: true });
    mouse(cell(m, 1, 1), 'mousedown', {}, 2);
    expect(state(m).selectionRanges).toHaveLength(1);
    expect(state(m).selectionRanges[0].end.rowIndex).toBe(2);
    mouse(cell(m, 4, 4), 'mousedown', {}, 2);
    expect(active(m)).toEqual([4, 4]);
  });

  it('onRowClicked receives the row and index', () => {
    const onRowClicked = vi.fn();
    const m = mount({ onRowClicked });
    clickCell(m, 3, 0);
    expect(onRowClicked).toHaveBeenCalledTimes(1);
    expect(onRowClicked.mock.calls[0][0].id).toBe(4);
    expect(onRowClicked.mock.calls[0][1]).toBe(3);
  });

  it('onRowClicked fires when the button is let go, and not when the press becomes a drag', () => {
    const onRowClicked = vi.fn();
    const m = mount({ onRowClicked });
    mouse(cell(m, 2, 0), 'mousedown', {});
    expect(onRowClicked).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(onRowClicked).toHaveBeenCalledTimes(1);
    // A press the browser turns into a drag sends dragstart and no mouseup
    mouse(cell(m, 3, 0), 'mousedown', {});
    act(() => {
      cell(m, 3, 0).dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(onRowClicked).toHaveBeenCalledTimes(1);
    // The next press is a click again
    clickCell(m, 4, 0);
    expect(onRowClicked).toHaveBeenCalledTimes(2);
    expect(onRowClicked.mock.calls[1][1]).toBe(4);
  });

  const release = (el: Element | Window = window) => act(() => { el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); });

  it('onRowClicked does not fire when the press became a range drag to another cell', () => {
    const onRowClicked = vi.fn();
    const m = mount({ onRowClicked });
    mouse(cell(m, 1, 0), 'mousedown', {});
    mouse(cell(m, 4, 0), 'mouseover');
    release(cell(m, 4, 0));
    expect(onRowClicked).not.toHaveBeenCalled();
    // A release on the pressed cell is a click
    mouse(cell(m, 2, 0), 'mousedown', {});
    release(cell(m, 2, 0));
    expect(onRowClicked).toHaveBeenCalledTimes(1);
  });

  it('onRowClicked still fires when a handler inside the grid stops the mouseup', () => {
    const onRowClicked = vi.fn();
    const m = mount({ onRowClicked });
    const stop = (e: Event) => e.stopPropagation();
    cell(m, 2, 0).addEventListener('mouseup', stop);
    mouse(cell(m, 2, 0), 'mousedown', {});
    release(cell(m, 2, 0));
    expect(onRowClicked).toHaveBeenCalledTimes(1);
  });

  it('onRowClicked fires with Shift and Ctrl and selectRowOnClick', () => {
    const onRowClicked = vi.fn();
    const m = mount({ onRowClicked, selectRowOnClick: true });
    clickCell(m, 1, 0);
    clickCell(m, 3, 0, { shift: true });
    clickCell(m, 4, 0, { ctrl: true });
    expect(onRowClicked.mock.calls.map((c) => c[1])).toEqual([1, 3, 4]);
  });

  it('onRowClicked reads the latest prop at release, and nothing fires once the grid has gone', () => {
    const first = vi.fn();
    const second = vi.fn();
    const m = mount({ onRowClicked: first });
    mouse(cell(m, 2, 0), 'mousedown', {});
    m.rerender({ onRowClicked: second });
    release();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    mouse(cell(m, 3, 0), 'mousedown', {});
    act(() => m.unmount());
    release();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('a press in one grid does not end the pending click of another', () => {
    const a = vi.fn();
    const b = vi.fn();
    const ma = mount({ onRowClicked: a });
    const mb = mount({ onRowClicked: b });
    mouse(cell(ma, 1, 0), 'mousedown', {});
    mouse(cell(mb, 2, 0), 'mousedown', {});
    release();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('onRowClicked fires for a touch tap, which sends the mouse events with no movement', () => {
    const onRowClicked = vi.fn();
    const m = mount({ onRowClicked });
    mouse(cell(m, 2, 0), 'mousedown', {});
    release(cell(m, 2, 0));
    mouse(cell(m, 2, 0), 'click');
    expect(onRowClicked).toHaveBeenCalledTimes(1);
  });

  it('shows aggregate stats for a multi-cell numeric selection', () => {
    const m = mount();
    clickCell(m, 0, 1);
    clickCell(m, 4, 1, { shift: true });
    const stats = q(m.container, '.cg-status-stats') as HTMLElement;
    expect(stats.textContent).toContain('Count 5');
    expect(stats.textContent).toContain('Sum 150');
    expect(stats.textContent).toContain('Avg 30');
    expect(stats.textContent).toContain('Min 10');
    expect(stats.textContent).toContain('Max 50');
  });
});

describe('CobaltGrid keyboard navigation', () => {
  it('arrow keys move the active cell and clamp at the edges', () => {
    const m = mount();
    clickCell(m, 2, 2);
    const vp = viewport(m);
    press(vp, 'ArrowUp');
    expect(active(m)).toEqual([1, 2]);
    press(vp, 'ArrowDown');
    press(vp, 'ArrowDown');
    expect(active(m)).toEqual([3, 2]);
    press(vp, 'ArrowLeft');
    expect(active(m)).toEqual([3, 1]);
    press(vp, 'ArrowRight');
    press(vp, 'ArrowRight');
    expect(active(m)).toEqual([3, 3]);
    clickCell(m, 0, 0);
    press(vp, 'ArrowUp');
    press(vp, 'ArrowLeft');
    expect(active(m)).toEqual([0, 0]);
    clickCell(m, 4, 4);
    press(vp, 'ArrowDown');
    press(vp, 'ArrowRight');
    expect(active(m)).toEqual([4, 4]);
  });

  it('arrow keys prevent the default scroll; unhandled keys do not', () => {
    const m = mount();
    clickCell(m, 1, 1);
    expect(press(viewport(m), 'ArrowDown').defaultPrevented).toBe(true);
    expect(press(viewport(m), 'Shift').defaultPrevented).toBe(false);
  });

  it('an arrow key with no active cell activates the first visible row', () => {
    const m = mount();
    expect(active(m)).toBeNull();
    press(viewport(m), 'ArrowDown');
    expect(active(m)).toEqual([0, 0]);
  });

  it('Shift+arrows extend the range from the anchor and keep the active cell', () => {
    const m = mount();
    clickCell(m, 1, 1);
    const vp = viewport(m);
    press(vp, 'ArrowDown', { shift: true });
    press(vp, 'ArrowDown', { shift: true });
    press(vp, 'ArrowRight', { shift: true });
    const r = state(m).selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([1, 1, 3, 2]);
    expect(active(m)).toEqual([1, 1]);
    press(vp, 'ArrowUp', { shift: true });
    expect(state(m).selectionRanges[0].end.rowIndex).toBe(2);
    // a plain arrow collapses the range and moves from the active cell
    press(vp, 'ArrowRight');
    expect(state(m).selectionRanges).toHaveLength(1);
    expect(active(m)).toEqual([1, 2]);
  });

  it('Ctrl+arrows jump to the edges', () => {
    const m = mount();
    clickCell(m, 2, 2);
    const vp = viewport(m);
    press(vp, 'ArrowUp', { ctrl: true });
    expect(active(m)).toEqual([0, 2]);
    press(vp, 'ArrowDown', { ctrl: true });
    expect(active(m)).toEqual([4, 2]);
    press(vp, 'ArrowLeft', { ctrl: true });
    expect(active(m)).toEqual([4, 0]);
    press(vp, 'ArrowRight', { meta: true });
    expect(active(m)).toEqual([4, 4]);
  });

  it('Home and End go to the row edges; Ctrl+Home and Ctrl+End to the grid corners', () => {
    const m = mount();
    clickCell(m, 2, 2);
    const vp = viewport(m);
    press(vp, 'Home');
    expect(active(m)).toEqual([2, 0]);
    press(vp, 'End');
    expect(active(m)).toEqual([2, 4]);
    press(vp, 'Home', { ctrl: true });
    expect(active(m)).toEqual([0, 0]);
    press(vp, 'End', { ctrl: true });
    expect(active(m)).toEqual([4, 4]);
    press(vp, 'Home', { shift: true });
    expect(state(m).selectionRanges[0].end.colIndex).toBe(0);
  });

  it('PageDown and PageUp move by a page and clamp', () => {
    const m = mount({ rows: makeRows(60) });
    clickCell(m, 0, 0);
    const vp = viewport(m);
    press(vp, 'PageDown');
    const first = (active(m) as number[])[0];
    expect(first).toBeGreaterThan(1);
    expect(first).toBe(10); // 420px body / 36px rows, minus one
    press(vp, 'PageDown');
    expect((active(m) as number[])[0]).toBe(20);
    press(vp, 'PageUp');
    expect((active(m) as number[])[0]).toBe(10);
    press(vp, 'PageUp');
    press(vp, 'PageUp');
    expect((active(m) as number[])[0]).toBe(0);
    clickCell(m, 4, 0);
    for (let i = 0; i < 8; i++) press(vp, 'PageDown');
    expect((active(m) as number[])[0]).toBe(59);
  });

  it('Tab and Shift+Tab move across cells and wrap across rows', () => {
    const m = mount();
    clickCell(m, 0, 3);
    const vp = viewport(m);
    expect(press(vp, 'Tab').defaultPrevented).toBe(true);
    expect(active(m)).toEqual([0, 4]);
    press(vp, 'Tab');
    expect(active(m)).toEqual([1, 0]);
    press(vp, 'Tab', { shift: true });
    expect(active(m)).toEqual([0, 4]);
    press(vp, 'Tab', { shift: true });
    expect(active(m)).toEqual([0, 3]);
  });

  it('Tab at the last cell and Shift+Tab at the first cell let focus leave the grid', () => {
    const m = mount();
    clickCell(m, 4, 4);
    expect(press(viewport(m), 'Tab').defaultPrevented).toBe(false);
    expect(active(m)).toEqual([4, 4]);
    clickCell(m, 0, 0);
    expect(press(viewport(m), 'Tab', { shift: true }).defaultPrevented).toBe(false);
    expect(active(m)).toEqual([0, 0]);
  });

  it('Ctrl+A selects the whole grid and keeps an active cell', () => {
    const m = mount();
    clickCell(m, 2, 2);
    const ev = press(viewport(m), 'a', { ctrl: true });
    expect(ev.defaultPrevented).toBe(true);
    const r = state(m).selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([0, 0, 4, 4]);
    expect(active(m)).toEqual([2, 2]);
    expect(qa(m.container, '.cg-body .cg-cell-in-range')).toHaveLength(25);
  });

  it('Ctrl+A with no active cell still selects everything', () => {
    const m = mount();
    press(viewport(m), 'a', { meta: true });
    expect(state(m).selectionRanges).toHaveLength(1);
    expect(state(m).selectionRanges[0].end.rowIndex).toBe(4);
    expect(active(m)).toEqual([0, 0]);
  });

  it('Escape collapses a multi-cell selection to the active cell', () => {
    const m = mount();
    clickCell(m, 1, 1);
    clickCell(m, 3, 3, { shift: true });
    press(viewport(m), 'Escape');
    const r = state(m).selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([1, 1, 1, 1]);
  });

  it('keys are ignored when the grid has no rows', () => {
    const m = mount({ rows: [] });
    expect(() => {
      press(viewport(m), 'ArrowDown');
      press(viewport(m), 'a', { ctrl: true });
      press(viewport(m), 'Enter');
    }).not.toThrow();
    expect(active(m)).toBeNull();
  });
});

describe('CobaltGrid editing', () => {
  it('Enter starts editing on an editable column and renders an input with the current value', () => {
    const m = mount();
    clickCell(m, 1, 0);
    press(viewport(m), 'Enter');
    expect(state(m).editingCell).toMatchObject({ rowIndex: 1, colIndex: 0, colKey: 'name' });
    const input = editor(m) as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('Bob');
    expect(cell(m, 1, 0).classList.contains('cg-cell-editing')).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it('F2 starts editing on an editable column', () => {
    const m = mount();
    clickCell(m, 0, 1);
    press(viewport(m), 'F2');
    expect(editor(m)?.value).toBe('10');
  });

  it('Enter and F2 do not start editing on a read-only column', () => {
    const m = mount();
    clickCell(m, 0, 4);
    press(viewport(m), 'F2');
    expect(state(m).editingCell).toBeNull();
    expect(active(m)).toEqual([0, 4]);
    press(viewport(m), 'Enter');
    expect(state(m).editingCell).toBeNull();
    expect(editor(m)).toBeNull();
    // Enter on a read-only cell moves down like a spreadsheet
    expect(active(m)).toEqual([1, 4]);
    press(viewport(m), 'Enter', { shift: true });
    expect(active(m)).toEqual([0, 4]);
  });

  it('boolean columns are toggled in place, never opened in an editor', () => {
    const m = mount();
    clickCell(m, 0, 3);
    press(viewport(m), 'F2');
    expect(state(m).editingCell).toBeNull();
    press(viewport(m), 'x');
    expect(state(m).editingCell).toBeNull();
  });

  it('typing a character starts editing with that character', () => {
    const m = mount();
    clickCell(m, 2, 0);
    const ev = press(viewport(m), 'Z');
    expect(ev.defaultPrevented).toBe(true);
    const input = editor(m) as HTMLInputElement;
    expect(input.value).toBe('Z');
    expect(state(m).editingCell?.rowIndex).toBe(2);
  });

  it('typing on a read-only cell does nothing and Ctrl+key combinations never start editing', () => {
    const m = mount();
    clickCell(m, 0, 4);
    expect(press(viewport(m), 'q').defaultPrevented).toBe(false);
    expect(editor(m)).toBeNull();
    clickCell(m, 0, 0);
    press(viewport(m), 'c', { ctrl: true });
    press(viewport(m), 'x', { alt: true });
    expect(editor(m)).toBeNull();
  });

  it('Enter commits and moves down; the value is written to the row data', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    editCell(m, 0, 0, 'Zed', 'Enter');
    expect(data(m, 1).name).toBe('Zed');
    expect(active(m)).toEqual([1, 0]);
    expect(state(m).editingCell).toBeNull();
    expect(editor(m)).toBeNull();
    expect(cell(m, 0, 0).textContent).toBe('Zed');
    expect(document.activeElement).toBe(viewport(m));
    expect(onChanged).toHaveBeenCalledTimes(1);
    const [changes, source] = onChanged.mock.calls[0] as [CellMutation[], string];
    expect(source).toBe('edit');
    expect(changes).toEqual([{ rowId: 1, colKey: 'name', before: 'Alice', after: 'Zed' }]);
  });

  it('Shift+Enter commits and moves up', () => {
    const m = mount();
    clickCell(m, 2, 0);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    setValue(input, 'Up');
    press(input, 'Enter', { shift: true });
    expect(data(m, 3).name).toBe('Up');
    expect(active(m)).toEqual([1, 0]);
  });

  it('Tab commits and moves right; Shift+Tab moves left', () => {
    const m = mount();
    editCell(m, 0, 0, 'TabbedName', 'Tab');
    expect(data(m, 1).name).toBe('TabbedName');
    expect(active(m)).toEqual([0, 1]);
    clickCell(m, 1, 2);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    setValue(input, '5%');
    press(input, 'Tab', { shift: true });
    expect(data(m, 2).pct).toBeCloseTo(0.05, 10);
    expect(active(m)).toEqual([1, 1]);
  });

  it('Escape cancels the edit and leaves the data alone', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    setValue(input, 'discard me');
    press(input, 'Escape');
    expect(data(m, 1).name).toBe('Alice');
    expect(state(m).editingCell).toBeNull();
    expect(editor(m)).toBeNull();
    expect(active(m)).toEqual([0, 0]);
    expect(onChanged).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(viewport(m));
  });

  it('typing the starting character, then Enter, commits that text', () => {
    const m = mount();
    clickCell(m, 3, 0);
    press(viewport(m), 'Q');
    const input = editor(m) as HTMLInputElement;
    press(input, 'Enter');
    expect(data(m, 4).name).toBe('Q');
  });

  it('committing an unchanged value does not fire callbacks or add an undo step', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(onChanged).not.toHaveBeenCalled();
    expect(m.api.canUndo).toBe(false);
  });

  it('double-click opens the editor on an editable cell', () => {
    const m = mount();
    mouse(cell(m, 1, 1), 'dblclick');
    expect(state(m).editingCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    expect(editor(m)?.value).toBe('30');
  });

  it('clicking another cell while editing closes the editor without committing the draft twice', () => {
    const m = mount();
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    expect(editor(m)).not.toBeNull();
    clickCell(m, 2, 2);
    expect(state(m).editingCell).toBeNull();
    expect(active(m)).toEqual([2, 2]);
  });

  describe('numeric coercion', () => {
    it('"1,234.5" becomes 1234.5 on a number column', () => {
      const m = mount();
      editCell(m, 0, 1, '1,234.5');
      expect(data(m, 1).qty).toBe(1234.5);
      expect(cell(m, 0, 1).textContent).toBe('1,234.5');
    });

    it('"12%" on a percent column becomes 0.12', () => {
      const m = mount();
      editCell(m, 0, 2, '12%');
      expect(data(m, 1).pct).toBe(0.12);
      expect(cell(m, 0, 2).textContent).toBe('12.0%');
    });

    it('a bare number on a percent column is a percentage', () => {
      const m = mount();
      editCell(m, 0, 2, '25');
      expect(data(m, 1).pct).toBe(0.25);
    });

    it('negative, decimal and exponent input on a number column', () => {
      const m = mount();
      editCell(m, 0, 1, '-42.5');
      expect(data(m, 1).qty).toBe(-42.5);
      editCell(m, 1, 1, '2e3');
      expect(data(m, 2).qty).toBe(2000);
    });

    it('an empty string clears a numeric cell to null', () => {
      const m = mount();
      editCell(m, 0, 1, '   ');
      expect(data(m, 1).qty).toBeNull();
    });

    it('text that is not a number is kept as typed on a number column', () => {
      const m = mount();
      editCell(m, 0, 1, 'n/a');
      expect(data(m, 1).qty).toBe('n/a');
    });

    it('number edits read the same text as paste', () => {
      const m = mount();
      editCell(m, 0, 1, '(1,234.50)');
      expect(data(m, 1).qty).toBe(-1234.5);
      editCell(m, 0, 1, '\u22123');
      expect(data(m, 1).qty).toBe(-3);
      editCell(m, 0, 1, '\u20b9100');
      expect(data(m, 1).qty).toBe(100);
    });

    it('non-finite number text is kept as typed', () => {
      const m = mount();
      for (const t of ['Infinity', '-Infinity', '1e309']) {
        editCell(m, 0, 1, t);
        expect(data(m, 1).qty).toBe(t);
      }
    });

    it('formula text is stored with references bound to row and column keys', () => {
      const m = mount();
      editCell(m, 0, 1, '=B2*2');
      expect(data(m, 1).qty).toBe('=[2|qty]*2');
    });

    it('"1.1%" on a percent column becomes exactly 0.011', () => {
      const m = mount();
      editCell(m, 0, 2, '1.1%');
      expect(data(m, 1).pct).toBe(0.011);
    });

    it('editing leaves the stored type of text columns alone', () => {
      const m = mount();
      editCell(m, 0, 0, '123');
      expect(data(m, 1).name).toBe('123');
    });
  });

  it('boolean checkbox toggles the value through the grid and records an undo step', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    const box = q<HTMLInputElement>(cell(m, 0, 3), 'input[type="checkbox"]') as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    act(() => box.click());
    expect(data(m, 1).done).toBe(true);
    expect(q<HTMLInputElement>(cell(m, 0, 3), 'input')?.checked).toBe(true);
    expect(onChanged).toHaveBeenCalledWith([{ rowId: 1, colKey: 'done', before: false, after: true }], 'toggle');
    act(() => (q<HTMLInputElement>(cell(m, 0, 3), 'input') as HTMLInputElement).click());
    expect(data(m, 1).done).toBe(false);
    clickCell(m, 0, 0);
    press(viewport(m), 'z', { ctrl: true });
    expect(data(m, 1).done).toBe(true);
  });

  it('Space toggles a focused editable boolean cell', () => {
    const m = mount();
    clickCell(m, 0, 3);
    press(viewport(m), ' ');
    expect(data(m, 1).done).toBe(true);
    press(viewport(m), ' ');
    expect(data(m, 1).done).toBe(false);
  });

  it('non-editable boolean cells render a disabled checkbox', () => {
    const cols = COLUMNS.map((c) => (c.key === 'done' ? { ...c, editable: false } : c));
    const m = mount({ columns: cols });
    expect((q<HTMLInputElement>(cell(m, 0, 3), 'input') as HTMLInputElement).disabled).toBe(true);
    clickCell(m, 0, 3);
    press(viewport(m), ' ');
    expect(data(m, 1).done).toBe(false);
  });

  it('editable as a function is evaluated per row', () => {
    const cols = COLUMNS.map((c) => (c.key === 'name' ? { ...c, editable: (r: GridRow<Rec>) => (r.data.qty as number) > 25 } : c));
    const m = mount({ columns: cols });
    clickCell(m, 0, 0); // qty 10 -> locked
    press(viewport(m), 'F2');
    expect(state(m).editingCell).toBeNull();
    clickCell(m, 1, 0); // qty 30 -> editable
    press(viewport(m), 'F2');
    expect(state(m).editingCell).not.toBeNull();
  });

  it('a cellEditor from the column definition replaces the default input', () => {
    const cols = COLUMNS.map((c) =>
      c.key === 'name'
        ? {
            ...c,
            cellEditor: (p: { commit: (v: unknown, move?: 'down') => void }) => (
              <button type="button" data-testid="custom-editor" onClick={() => p.commit('Custom', 'down')}>
                set
              </button>
            ),
          }
        : c
    );
    const m = mount({ columns: cols as CobaltGridColumn<Rec>[] });
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    const btn = q(m.container, '[data-testid="custom-editor"]') as HTMLElement;
    expect(btn).not.toBeNull();
    mouse(btn, 'click');
    expect(data(m, 1).name).toBe('Custom');
    expect(active(m)).toEqual([1, 0]);
  });
});

describe('CobaltGrid delete, undo and redo', () => {
  it('Delete clears every editable cell in the selection as a single undo step', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    clickCell(m, 0, 0);
    clickCell(m, 1, 4, { shift: true });
    expect(press(viewport(m), 'Delete').defaultPrevented).toBe(true);
    for (const id of [1, 2]) {
      expect(data(m, id).name).toBeNull();
      expect(data(m, id).qty).toBeNull();
      expect(data(m, id).pct).toBeNull();
      expect(data(m, id).done).toBe(false);
      expect(data(m, id).ro).toBe(`r${id}`); // read-only column untouched
    }
    expect(data(m, 3).name).toBe('Carol');
    expect(onChanged).toHaveBeenCalledTimes(1);
    const [changes, source] = onChanged.mock.calls[0] as [CellMutation[], string];
    expect(source).toBe('clear');
    // 3 text/number cells in each of 2 rows, plus the boolean column in each
    expect(changes.filter((c) => c.before !== c.after)).toHaveLength(7);
    expect(m.api.history.canUndo()).toBe(true);

    press(viewport(m), 'z', { ctrl: true });
    expect(data(m, 1)).toMatchObject({ name: 'Alice', qty: 10, pct: 0.1, done: false });
    expect(data(m, 2)).toMatchObject({ name: 'Bob', qty: 30, pct: 0.2, done: true });
    expect(m.api.history.canUndo()).toBe(false); // one step undid everything
    expect(onChanged).toHaveBeenCalledTimes(2);
    expect(onChanged.mock.calls[1][1]).toBe('undo');
  });

  // clearRanges skips a cell that already holds the cleared value, so a false boolean is not a change.
  it('Delete does not report a no-op change for a boolean that is already false', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    clickCell(m, 0, 3);
    press(viewport(m), 'Delete');
    expect(onChanged).not.toHaveBeenCalled();
    expect(m.api.canUndo).toBe(false);
  });

  it('Backspace also clears and the cleared cells render empty', () => {
    const m = mount();
    clickCell(m, 2, 0);
    press(viewport(m), 'Backspace');
    expect(data(m, 3).name).toBeNull();
    expect(cell(m, 2, 0).textContent).toBe('');
  });

  it('Delete on a read-only cell changes nothing and adds no undo step', () => {
    const m = mount();
    clickCell(m, 0, 4);
    press(viewport(m), 'Delete');
    expect(data(m, 1).ro).toBe('r1');
    expect(m.api.canUndo).toBe(false);
  });

  it('Ctrl+Z undoes, Ctrl+Y redoes, Ctrl+Shift+Z also redoes, Meta works too', () => {
    const m = mount();
    editCell(m, 0, 0, 'First');
    editCell(m, 1, 0, 'Second');
    const vp = viewport(m);
    press(vp, 'z', { ctrl: true });
    expect(data(m, 2).name).toBe('Bob');
    expect(data(m, 1).name).toBe('First');
    press(vp, 'z', { meta: true });
    expect(data(m, 1).name).toBe('Alice');
    press(vp, 'z', { ctrl: true }); // nothing left: harmless
    expect(data(m, 1).name).toBe('Alice');
    press(vp, 'y', { ctrl: true });
    expect(data(m, 1).name).toBe('First');
    press(vp, 'Z', { ctrl: true, shift: true });
    expect(data(m, 2).name).toBe('Second');
    press(vp, 'y', { ctrl: true }); // nothing left: harmless
    expect(data(m, 2).name).toBe('Second');
  });

  it('a new edit after an undo discards the redo branch', () => {
    const m = mount();
    editCell(m, 0, 0, 'One');
    press(viewport(m), 'z', { ctrl: true });
    expect(m.api.canRedo).toBe(true);
    editCell(m, 2, 0, 'Branch');
    expect(m.api.canRedo).toBe(false);
    press(viewport(m), 'y', { ctrl: true });
    expect(data(m, 1).name).toBe('Alice');
  });

  it('toolbar undo and redo buttons are disabled until there is history', () => {
    const m = mount();
    const undoBtn = q<HTMLButtonElement>(m.container, 'button[aria-label="Undo"]') as HTMLButtonElement;
    const redoBtn = q<HTMLButtonElement>(m.container, 'button[aria-label="Redo"]') as HTMLButtonElement;
    expect(undoBtn.disabled).toBe(true);
    expect(redoBtn.disabled).toBe(true);
    editCell(m, 0, 0, 'Changed');
    expect(undoBtn.disabled).toBe(false);
    mouse(undoBtn, 'click');
    expect(data(m, 1).name).toBe('Alice');
    expect(redoBtn.disabled).toBe(false);
    mouse(redoBtn, 'click');
    expect(data(m, 1).name).toBe('Changed');
  });

  it('undo and redo keys are ignored while an editor is open', () => {
    const m = mount();
    editCell(m, 0, 0, 'Done');
    clickCell(m, 1, 0);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    press(input, 'z', { ctrl: true });
    expect(data(m, 1).name).toBe('Done');
  });
});

describe('CobaltGrid clipboard', () => {
  it('copy puts the selected range on the clipboard as TSV and HTML', () => {
    const m = mount();
    clickCell(m, 0, 0);
    clickCell(m, 1, 1, { shift: true });
    const { ev, cb } = clipboardEvent(viewport(m), 'copy');
    expect(ev.defaultPrevented).toBe(true);
    expect(cb.store['text/plain']).toBe('Alice\t10\nBob\t30');
    expect(cb.store['text/html']).toBe('<table><tr><td>Alice</td><td>10</td></tr><tr><td>Bob</td><td>30</td></tr></table>');
    expect(data(m, 1).name).toBe('Alice');
  });

  it('copy escapes HTML in cell values', () => {
    const m = mount({ rows: [{ id: 1, name: '<b>&</b>', qty: 1 }] });
    clickCell(m, 0, 0);
    const { cb } = clipboardEvent(viewport(m), 'copy');
    expect(cb.store['text/html']).toContain('&lt;b&gt;&amp;&lt;/b&gt;');
  });

  it('copy with nothing selected leaves the event alone', () => {
    const m = mount();
    const { ev, cb } = clipboardEvent(viewport(m), 'copy');
    expect(ev.defaultPrevented).toBe(false);
    expect(cb.store['text/plain']).toBeUndefined();
  });

  it('cut copies then clears the range', () => {
    const m = mount();
    clickCell(m, 0, 1);
    clickCell(m, 1, 1, { shift: true });
    const { cb } = clipboardEvent(viewport(m), 'cut');
    expect(cb.store['text/plain']).toBe('10\n30');
    expect(data(m, 1).qty).toBeNull();
    expect(data(m, 2).qty).toBeNull();
    expect(data(m, 3).qty).toBe(20);
    press(viewport(m), 'z', { ctrl: true });
    expect(data(m, 1).qty).toBe(10);
    expect(data(m, 2).qty).toBe(30);
  });

  it('paste writes a TSV block starting at the active cell, coercing by column type', () => {
    const onChanged = vi.fn();
    const m = mount({ onCellValueChanged: onChanged });
    clickCell(m, 2, 0);
    const { ev } = clipboardEvent(viewport(m), 'paste', { 'text/plain': 'Xavier\t$1,500\t25%\nYolanda\t7\t0.5' });
    expect(ev.defaultPrevented).toBe(true);
    expect(data(m, 3)).toMatchObject({ name: 'Xavier', qty: 1500, pct: 0.25 });
    expect(data(m, 4)).toMatchObject({ name: 'Yolanda', qty: 7, pct: 0.5 });
    expect(data(m, 5).name).toBe('Eve');
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onChanged.mock.calls[0][1]).toBe('paste');
    expect((onChanged.mock.calls[0][0] as CellMutation[]).length).toBe(6);
    press(viewport(m), 'z', { ctrl: true });
    expect(data(m, 3)).toMatchObject({ name: 'Carol', qty: 20, pct: 0.3 });
    expect(data(m, 4).name).toBe('Dave');
  });

  it('paste skips read-only columns and stops at the grid edges', () => {
    const m = mount();
    clickCell(m, 4, 3);
    clipboardEvent(viewport(m), 'paste', { 'text/plain': 'yes\tNOPE\tspill\nextra row\t\t' });
    expect(data(m, 5).done).toBe(true);
    expect(data(m, 5).ro).toBe('r5');
    expect(state(m).rawRows).toHaveLength(5);
  });

  it('pasting a single value into a multi-cell range fills the whole range', () => {
    const m = mount();
    clickCell(m, 0, 0);
    clickCell(m, 2, 1, { shift: true });
    clipboardEvent(viewport(m), 'paste', { 'text/plain': '7' });
    for (const id of [1, 2, 3]) {
      expect(data(m, id).name).toBe('7');
      expect(data(m, id).qty).toBe(7);
    }
    expect(data(m, 4).qty).toBe(50);
    press(viewport(m), 'z', { ctrl: true });
    expect(data(m, 1).name).toBe('Alice');
    expect(data(m, 3).qty).toBe(20);
  });

  it('pasting a single value into a single cell sets only that cell', () => {
    const m = mount();
    clickCell(m, 1, 0);
    clipboardEvent(viewport(m), 'paste', { 'text/plain': 'Solo' });
    expect(data(m, 2).name).toBe('Solo');
    expect(data(m, 1).name).toBe('Alice');
    expect(data(m, 3).name).toBe('Carol');
  });

  it('paste with empty clipboard text or no selection is a no-op', () => {
    const m = mount();
    clickCell(m, 0, 0);
    clipboardEvent(viewport(m), 'paste', { 'text/plain': '' });
    expect(m.api.canUndo).toBe(false);
    const other = mount();
    clipboardEvent(viewport(other), 'paste', { 'text/plain': 'ignored' });
    expect(other.api.canUndo).toBe(false);
  });

  it('copy and paste inside an open editor are left to the browser', () => {
    const m = mount();
    clickCell(m, 0, 0);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    const { ev } = clipboardEvent(input, 'paste', { 'text/plain': 'inside editor' });
    expect(ev.defaultPrevented).toBe(false);
    expect(data(m, 1).name).toBe('Alice');
  });
});

describe('CobaltGrid header interactions', () => {
  it('click sorts ascending, then descending, then clears; aria-sort follows', () => {
    const m = mount();
    mouse(header(m, 'qty'), 'click');
    expect(header(m, 'qty').getAttribute('aria-sort')).toBe('ascending');
    expect(header(m, 'name').getAttribute('aria-sort')).toBe('none');
    expect(rowOrder(m)).toEqual([1, 3, 2, 5, 4]);
    expect(cell(m, 0, 0).textContent).toBe('Alice');
    expect(cell(m, 1, 0).textContent).toBe('Carol');
    expect(header(m, 'qty').classList.contains('cg-header-sorted')).toBe(true);
    mouse(header(m, 'qty'), 'click');
    expect(header(m, 'qty').getAttribute('aria-sort')).toBe('descending');
    expect(rowOrder(m)).toEqual([4, 5, 2, 3, 1]);
    mouse(header(m, 'qty'), 'click');
    expect(header(m, 'qty').getAttribute('aria-sort')).toBe('none');
    expect(rowOrder(m)).toEqual([1, 2, 3, 4, 5]);
  });

  it('clicking another header replaces the sort; Shift+click and Ctrl+click add to it', () => {
    const m = mount({ rows: [
      { id: 1, name: 'b', qty: 1 },
      { id: 2, name: 'a', qty: 2 },
      { id: 3, name: 'b', qty: 0 },
      { id: 4, name: 'a', qty: 1 },
    ] });
    mouse(header(m, 'name'), 'click');
    mouse(header(m, 'qty'), 'click');
    expect(state(m).sortModel.map((s) => s.colKey)).toEqual(['qty']);
    expect(header(m, 'name').getAttribute('aria-sort')).toBe('none');
    mouse(header(m, 'name'), 'click');
    mouse(header(m, 'qty'), 'click', { shift: true });
    expect(state(m).sortModel.map((s) => `${s.colKey}:${s.direction}`)).toEqual(['name:asc', 'qty:asc']);
    expect(header(m, 'name').getAttribute('aria-sort')).toBe('ascending');
    expect(header(m, 'qty').getAttribute('aria-sort')).toBe('ascending');
    expect(rowOrder(m)).toEqual([4, 2, 3, 1]);
    expect(qa(header(m, 'qty'), '.cg-sort-order').map((e) => e.textContent)).toEqual(['2']);
    expect(qa(header(m, 'name'), '.cg-sort-order').map((e) => e.textContent)).toEqual(['1']);
    mouse(header(m, 'qty'), 'click', { ctrl: true });
    expect(header(m, 'qty').getAttribute('aria-sort')).toBe('descending');
    expect(rowOrder(m)).toEqual([2, 4, 1, 3]);
    mouse(header(m, 'qty'), 'click', { meta: true });
    expect(state(m).sortModel.map((s) => s.colKey)).toEqual(['name']);
  });

  it('unsortable columns ignore header clicks', () => {
    const cols = COLUMNS.map((c) => (c.key === 'ro' ? { ...c, sortable: false } : c));
    const m = mount({ columns: cols });
    mouse(header(m, 'ro'), 'click');
    expect(state(m).sortModel).toEqual([]);
  });

  it('sorting keeps edits attached to the right rows', () => {
    const m = mount();
    mouse(header(m, 'qty'), 'click');
    editCell(m, 1, 0, 'Renamed'); // sorted row 1 is Carol (id 3)
    expect(data(m, 3).name).toBe('Renamed');
    expect(data(m, 2).name).toBe('Bob');
  });

  it('sort announcements reach the live region', () => {
    const m = mount();
    mouse(header(m, 'qty'), 'click');
    expect(q(m.container, '.cg-sr-only')?.textContent).toBe('Sorted by Qty ascending');
    mouse(header(m, 'qty'), 'click');
    mouse(header(m, 'qty'), 'click');
    expect(q(m.container, '.cg-sr-only')?.textContent).toBe('Sort cleared');
  });

  it('floating filters apply quick operators', () => {
    const m = mount({ showFloatingFilters: true });
    const inputs = qa<HTMLInputElement>(m.container, '.cg-floating-filter-input');
    expect(inputs.length).toBe(5);
    const qtyInput = q<HTMLInputElement>(m.container, 'input[aria-label="Filter Qty"]') as HTMLInputElement;
    setValue(qtyInput, '>25');
    expect(rowOrder(m)).toEqual([2, 4, 5]);
    expect(header(m, 'qty').querySelector('.cg-header-btn-active')).not.toBeNull();
    setValue(qtyInput, '20..40');
    expect(rowOrder(m)).toEqual([2, 3, 5]);
    const nameInput = q<HTMLInputElement>(m.container, 'input[aria-label="Filter Name"]') as HTMLInputElement;
    setValue(qtyInput, '');
    setValue(nameInput, '^c');
    expect(rowOrder(m)).toEqual([3]);
    setValue(nameInput, 'e$');
    expect(rowOrder(m)).toEqual([1, 4, 5]);
  });
});

describe('CobaltGrid row selection checkboxes', () => {
  it('select-all checkbox selects and clears every row and fires onSelectedRowIdsChange', () => {
    const onSel = vi.fn();
    const m = mount({ enableRowSelection: true, onSelectedRowIdsChange: onSel });
    expect(onSel).not.toHaveBeenCalled();
    const all = q<HTMLInputElement>(m.container, 'input[aria-label="Select all rows"]') as HTMLInputElement;
    expect(all.checked).toBe(false);
    act(() => all.click());
    expect(state(m).selectedRowIds.size).toBe(5);
    expect(all.checked).toBe(true);
    expect(onSel).toHaveBeenLastCalledWith([1, 2, 3, 4, 5]);
    for (const box of qa<HTMLInputElement>(m.container, '.cg-body input[aria-label="Select row"]')) expect(box.checked).toBe(true);
    expect(qa(m.container, '.cg-row-selected')).toHaveLength(5);
    expect(q(m.container, '.cg-status-bar')?.textContent).toContain('Selected: 5');
    act(() => all.click());
    expect(state(m).selectedRowIds.size).toBe(0);
    expect(onSel).toHaveBeenLastCalledWith([]);
    expect(all.checked).toBe(false);
  });

  it('the select-all checkbox is indeterminate for a partial selection and respects filters', () => {
    const m = mount({ enableRowSelection: true });
    const all = q<HTMLInputElement>(m.container, 'input[aria-label="Select all rows"]') as HTMLInputElement;
    act(() => (qa<HTMLInputElement>(m.container, '.cg-body input[aria-label="Select row"]')[0]).click());
    expect(all.indeterminate).toBe(true);
    expect(all.checked).toBe(false);
    act(() => m.api.engine.setQuickSearch('o'));
    // visible rows are Bob, Carol: select all selects only the filtered rows
    act(() => all.click());
    expect([...state(m).selectedRowIds].sort()).toEqual([2, 3]);
  });

  it('row checkbox click toggles one row and Shift+click selects the range from the last click', () => {
    const onSel = vi.fn();
    const m = mount({ enableRowSelection: true, rows: makeRows(8), onSelectedRowIdsChange: onSel });
    const boxes = () => qa<HTMLInputElement>(m.container, '.cg-body input[aria-label="Select row"]');
    const byRow = (ri: number) => q<HTMLInputElement>(m.container, `.cg-body [data-ri="${ri}"] input[aria-label="Select row"]`) as HTMLInputElement;
    expect(boxes()).toHaveLength(8);
    act(() => byRow(1).click());
    expect([...state(m).selectedRowIds]).toEqual([2]);
    act(() => {
      byRow(4).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    });
    expect([...state(m).selectedRowIds].sort()).toEqual([2, 3, 4, 5]);
    expect(byRow(3).checked).toBe(true);
    expect(byRow(5).checked).toBe(false);
    expect(onSel).toHaveBeenLastCalledWith(expect.arrayContaining([2, 3, 4, 5]));
    // Shift range upward from the last clicked row, adding to the existing selection
    act(() => {
      byRow(0).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }));
    });
    expect([...state(m).selectedRowIds].sort()).toEqual([1, 2, 3, 4, 5]);
    // plain click toggles a single row off again
    act(() => byRow(2).click());
    expect(state(m).selectedRowIds.has(3)).toBe(false);
    expect(state(m).selectedRowIds.size).toBe(4);
  });

  it('Space toggles the active row when selection is enabled', () => {
    const m = mount({ enableRowSelection: true, columns: COLUMNS.filter((c) => c.key !== 'done') });
    clickCell(m, 1, 0);
    press(viewport(m), ' ');
    expect([...state(m).selectedRowIds]).toEqual([2]);
  });

  it('the first checkbox column shifts cell column indexes not at all', () => {
    const m = mount({ enableRowSelection: true });
    expect(cell(m, 0, 0).textContent).toBe('Alice');
    expect(viewport(m).getAttribute('aria-colcount')).toBe('5');
  });
});

describe('CobaltGrid grouping', () => {
  const GROUP_ROWS: Rec[] = [
    { id: 1, name: 'a1', team: 'A', qty: 1 },
    { id: 2, name: 'a2', team: 'A', qty: 2 },
    { id: 3, name: 'b1', team: 'B', qty: 3 },
    { id: 4, name: 'b2', team: 'B', qty: 4 },
    { id: 5, name: 'b3', team: 'B', qty: 5 },
  ];
  const GROUP_COLS: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'team', title: 'Team', width: 100 },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
  ];

  it('renders group rows with label and count, and toggles them open and closed', () => {
    const m = mount({ rows: GROUP_ROWS, columns: GROUP_COLS, grouping: { columns: ['team'] } });
    const groups = qa(m.container, '.cg-row-group');
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => q(g, '.cg-group-value')?.textContent)).toEqual(['A', 'B']);
    expect(groups.map((g) => q(g, '.cg-group-count')?.textContent)).toEqual(['2', '3']);
    expect(groups[0].getAttribute('aria-expanded')).toBe('true');
    expect(state(m).visibleRows).toHaveLength(7);
    expect(qa(m.container, '.cg-body [data-ri]')).toHaveLength(7);

    mouse(q(groups[0], '.cg-group-overlay-inner') as HTMLElement, 'click');
    expect(state(m).visibleRows).toHaveLength(5);
    expect(qa(m.container, '.cg-row-group')[0].getAttribute('aria-expanded')).toBe('false');
    expect(qa(m.container, '.cg-body [data-ri]')).toHaveLength(5);

    mouse(q(qa(m.container, '.cg-row-group')[0], '.cg-group-overlay-inner') as HTMLElement, 'click');
    expect(state(m).visibleRows).toHaveLength(7);
  });

  it('uses role treegrid with the expand button in a gridcell when grouped, and role grid otherwise', () => {
    const m = mount({ rows: GROUP_ROWS, columns: GROUP_COLS, grouping: { columns: ['team'] } });
    expect(viewport(m).getAttribute('role')).toBe('treegrid');
    const overlay = q(qa(m.container, '.cg-row-group')[0], '.cg-group-overlay') as HTMLElement;
    expect(overlay.getAttribute('role')).toBe('gridcell');
    expect(q(overlay, 'button[aria-expanded]')).not.toBeNull();
    const plain = mount({ rows: GROUP_ROWS, columns: GROUP_COLS });
    expect(viewport(plain).getAttribute('role')).toBe('grid');
  });

  it('uses role treegrid when a pivot has row groups, because its group rows carry aria-expanded', () => {
    const m = mount({ rows: GROUP_ROWS, columns: GROUP_COLS });
    expect(viewport(m).getAttribute('role')).toBe('grid');
    act(() => m.api.engine.setPivot({ enabled: true, rowGroupColumns: ['team', 'name'], valueColumns: [{ colKey: 'qty', aggFunc: 'sum' }], rowSubtotals: 'top' }));
    expect(viewport(m).getAttribute('role')).toBe('treegrid');
    expect(qa(m.container, '[role="row"][aria-expanded]').length).toBeGreaterThan(0);
    act(() => m.api.engine.setPivot({ enabled: false }));
    expect(viewport(m).getAttribute('role')).toBe('grid');
  });

  it('Enter on a group row toggles it and double-click toggles it', () => {
    const m = mount({ rows: GROUP_ROWS, columns: GROUP_COLS, grouping: { columns: ['team'] } });
    clickCell(m, 0, 0);
    press(viewport(m), 'Enter');
    expect(state(m).visibleRows).toHaveLength(5);
    mouse(cell(m, 0, 0), 'dblclick');
    expect(state(m).visibleRows).toHaveLength(7);
  });

  it('group rows are never editable and typing on them does nothing', () => {
    const cols = GROUP_COLS.map((c) => ({ ...c, editable: true }));
    const m = mount({ rows: GROUP_ROWS, columns: cols, grouping: { columns: ['team'] } });
    clickCell(m, 0, 2);
    press(viewport(m), 'x');
    expect(state(m).editingCell).toBeNull();
    press(viewport(m), 'Delete');
    expect(m.api.canUndo).toBe(false);
  });

  it('defaultExpanded false starts collapsed', () => {
    const m = mount({ rows: GROUP_ROWS, columns: GROUP_COLS, grouping: { columns: ['team'], defaultExpanded: false } });
    expect(qa(m.container, '.cg-row-group')).toHaveLength(2);
    expect(state(m).visibleRows).toHaveLength(2);
  });

  it('select-all does not select group rows', () => {
    const m = mount({ rows: GROUP_ROWS, columns: GROUP_COLS, grouping: { columns: ['team'] }, enableRowSelection: true });
    act(() => (q<HTMLInputElement>(m.container, 'input[aria-label="Select all rows"]') as HTMLInputElement).click());
    expect(state(m).selectedRowIds.size).toBe(5);
    expect(qa(m.container, '.cg-row-group input[type="checkbox"]')).toHaveLength(0);
  });
});

describe('CobaltGrid validation', () => {
  const validated = (): CobaltGridColumn<Rec>[] =>
    COLUMNS.map((c) =>
      c.key === 'qty'
        ? { ...c, validators: [(v: unknown) => (typeof v === 'number' && v >= 0) || 'Qty must be zero or more'] }
        : c
    );

  it('marks a cell invalid after an edit makes it fail, with the message as its title', () => {
    const m = mount({ columns: validated() });
    editCell(m, 0, 1, '-5');
    const c = cell(m, 0, 1);
    expect(c.classList.contains('cg-cell-invalid')).toBe(true);
    expect(c.getAttribute('aria-invalid')).toBe('true');
    expect(c.getAttribute('title')).toBe('Qty must be zero or more');
    expect(cell(m, 1, 1).classList.contains('cg-cell-invalid')).toBe(false);
    expect(Object.keys(state(m).validationErrors)).toHaveLength(1);
    editCell(m, 0, 1, '5');
    expect(cell(m, 0, 1).classList.contains('cg-cell-invalid')).toBe(false);
    expect(Object.keys(state(m).validationErrors)).toHaveLength(0);
  });

  it('undo re-validates', () => {
    const m = mount({ columns: validated() });
    editCell(m, 0, 1, '-5');
    expect(cell(m, 0, 1).classList.contains('cg-cell-invalid')).toBe(true);
    press(viewport(m), 'z', { ctrl: true });
    expect(cell(m, 0, 1).classList.contains('cg-cell-invalid')).toBe(false);
  });

  it('warning severity renders as a warning, not an error', () => {
    const cols = COLUMNS.map((c) =>
      c.key === 'qty'
        ? { ...c, validators: [(v: unknown) => ({ valid: (v as number) < 100, message: 'big', severity: 'warning' as const })] }
        : c
    );
    const m = mount({ columns: cols });
    editCell(m, 0, 1, '500');
    expect(cell(m, 0, 1).classList.contains('cg-cell-warning')).toBe(true);
    expect(cell(m, 0, 1).classList.contains('cg-cell-invalid')).toBe(false);
    expect(cell(m, 0, 1).hasAttribute('aria-invalid')).toBe(false);
  });

  // Validation runs on mount, and again when rows or columns change.
  it('marks cells that are invalid in the initial data', () => {
    const rows = makeRows();
    rows[1].qty = -1;
    const m = mount({ columns: validated(), rows });
    expect(cell(m, 1, 1).classList.contains('cg-cell-invalid')).toBe(true);
  });
});

describe('CobaltGrid popovers (column menu)', () => {
  const popover = (): HTMLElement | null => q(document.body, '.cg-popover');
  const menuItem = (label: string): HTMLElement | undefined =>
    qa(document.body, '.cg-popover [role="menuitem"]').find((b) => b.textContent?.includes(label));

  it('opens from the header menu button into a portal on document.body', () => {
    const m = mount();
    expect(popover()).toBeNull();
    const btn = q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement;
    expect(btn.getAttribute('aria-haspopup')).toBe('dialog');
    mouse(btn, 'click');
    const pop = popover() as HTMLElement;
    expect(pop).not.toBeNull();
    expect(pop.getAttribute('role')).toBe('dialog');
    expect(pop.getAttribute('aria-label')).toBe('Qty');
    expect(m.container.contains(pop)).toBe(false);
    expect(document.body.contains(pop)).toBe(true);
    expect(sortLabels()).toEqual(['Sort ascending', 'Sort descending']);
    // opening the menu did not sort the column (the click is stopped at the button)
    expect(state(m).sortModel).toEqual([]);
  });

  function sortLabels(): string[] {
    return qa(document.body, '.cg-popover [role="menuitem"]')
      .map((b) => b.textContent ?? '')
      .filter((t) => t.startsWith('Sort'));
  }

  it('"Sort descending" sorts the column and closes the menu', () => {
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(menuItem('Sort descending') as HTMLElement, 'click');
    expect(state(m).sortModel).toEqual([{ colKey: 'qty', direction: 'desc' }]);
    expect(rowOrder(m)).toEqual([4, 5, 2, 3, 1]);
    expect(header(m, 'qty').getAttribute('aria-sort')).toBe('descending');
    expect(popover()).toBeNull();
  });

  it('shows the active sort as checked and offers Clear sort', () => {
    const m = mount();
    act(() => m.api.engine.setSortModel([{ colKey: 'qty', direction: 'asc' }]));
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    expect(menuItem('Clear sort')).toBeDefined();
    mouse(menuItem('Clear sort') as HTMLElement, 'click');
    expect(state(m).sortModel).toEqual([]);
  });

  it('pins, hides and groups from the menu', () => {
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(menuItem('Pin left') as HTMLElement, 'click');
    expect(state(m).pinnedColumns.qty).toBe('left');
    expect(state(m).visibleColumns.map((c) => c.key)[0]).toBe('qty');
    expect(header(m, 'qty').classList.contains('cg-pinned-left')).toBe(true);
    mouse(q(header(m, 'name'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(menuItem('Hide column') as HTMLElement, 'click');
    expect(state(m).hiddenColumns.has('name')).toBe(true);
    expect(header(m, 'name')).toBeNull();
    expect(viewport(m).getAttribute('aria-colcount')).toBe('4');
    mouse(q(header(m, 'ro'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(menuItem('Group by') as HTMLElement, 'click');
    expect(state(m).grouping.columns).toEqual(['ro']);
  });

  it('Escape closes the popover', () => {
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    expect(popover()).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(popover()).toBeNull();
  });

  it('Escape returns focus to a toolbar button that never took focus on click (Safari)', () => {
    const m = mount();
    const btn = qa(m.container, '.cg-toolbar button').find((b) => b.textContent?.includes('Columns')) as HTMLElement;
    mouse(btn, 'click');
    expect(popover()).not.toBeNull();
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(popover()).toBeNull();
    expect(document.activeElement).toBe(btn);
  });

  it('an outside mousedown closes the popover', () => {
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(document.body, 'mousedown');
    expect(popover()).toBeNull();
  });

  it('right-clicking a header opens the same menu', () => {
    const m = mount();
    mouse(header(m, 'name'), 'contextmenu', {}, 2);
    expect(popover()).not.toBeNull();
    expect(menuItem('Sort ascending')).toBeDefined();
  });

  it('suppressMenu hides the menu button and enableColumnMenu false hides every button', () => {
    const cols = COLUMNS.map((c) => (c.key === 'ro' ? { ...c, suppressMenu: true } : c));
    const m = mount({ columns: cols });
    expect(q(header(m, 'ro'), '.cg-header-menu-btn')).toBeNull();
    expect(q(header(m, 'name'), '.cg-header-menu-btn')).not.toBeNull();
    const off = mount({ enableColumnMenu: false });
    expect(qa(off.container, '.cg-header-menu-btn')).toHaveLength(0);
  });

  it('the filter tab applies a condition filter after the 160 ms debounce', () => {
    vi.useFakeTimers();
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    const filterTab = qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement;
    expect(filterTab).toBeDefined();
    mouse(filterTab, 'click');

    const op = q<HTMLSelectElement>(document.body, '.cg-popover select[aria-label="Condition"]') as HTMLSelectElement;
    expect(op).not.toBeNull();
    setValue(op, 'gt');
    const input = q<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]') as HTMLInputElement;
    expect(input.type).toBe('number');
    setValue(input, '25');

    // nothing applied yet
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(state(m).filters).toEqual([]);
    expect(rowOrder(m)).toEqual([1, 2, 3, 4, 5]);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(state(m).filters).toEqual([{ colKey: 'qty', operator: 'gt', value: '25' }]);
    expect(rowOrder(m)).toEqual([2, 4, 5]);
    // the header shows a filter indicator
    expect(q(header(m, 'qty'), '.cg-header-btn-active')).not.toBeNull();

    // clearing the value removes the filter after the debounce
    setValue(input, '');
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(state(m).filters).toEqual([]);
    expect(rowOrder(m)).toEqual([1, 2, 3, 4, 5]);
  });

  it('typing quickly applies once, with the final value', () => {
    vi.useFakeTimers();
    const m = mount();
    mouse(q(header(m, 'name'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement, 'click');
    const input = q<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]') as HTMLInputElement;
    const spy = vi.spyOn(m.api.engine, 'setColumnFilter');
    setValue(input, 'a');
    act(() => {
      vi.advanceTimersByTime(50);
    });
    setValue(input, 'al');
    act(() => {
      vi.advanceTimersByTime(50);
    });
    setValue(input, 'ali');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(state(m).filters).toEqual([{ colKey: 'name', operator: 'contains', value: 'ali' }]);
    expect(rowOrder(m)).toEqual([1]);
  });

  it('a "between" condition needs both values before it applies', () => {
    vi.useFakeTimers();
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement, 'click');
    setValue(q<HTMLSelectElement>(document.body, '.cg-popover select[aria-label="Condition"]') as HTMLSelectElement, 'between');
    setValue(q<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]') as HTMLInputElement, '20');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(state(m).filters).toEqual([]);
    setValue(q<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Between"]') as HTMLInputElement, '40');
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(state(m).filters).toEqual([{ colKey: 'qty', operator: 'between', value: '20', valueTo: '40' }]);
    expect(rowOrder(m)).toEqual([2, 3, 5]);
  });

  it('the Values tab lists distinct values and unchecking one filters it out', () => {
    const m = mount({ rows: [{ id: 1, name: 'x' }, { id: 2, name: 'y' }, { id: 3, name: 'x' }], columns: [{ key: 'name', title: 'Name', width: 120, filterType: 'set' }] });
    mouse(q(header(m, 'name'), '.cg-header-menu-btn') as HTMLElement, 'click');
    mouse(qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement, 'click');
    const labels = qa(document.body, '.cg-popover .cg-check-list .cg-check-label').map((l) => l.textContent);
    expect(labels).toEqual(['x', 'y']);
    const boxes = qa<HTMLInputElement>(document.body, '.cg-popover .cg-check-list input[type="checkbox"]');
    expect(boxes.map((b) => b.checked)).toEqual([true, true]);
    act(() => boxes[1].click());
    expect(state(m).filters).toEqual([{ colKey: 'name', operator: 'in', value: ['x'] }]);
    expect(rowOrder(m)).toEqual([1, 3]);
  });

  it('the Columns toolbar panel hides and shows columns', () => {
    const m = mount();
    const btn = qa(m.container, '.cg-toolbar button').find((b) => b.textContent?.includes('Columns')) as HTMLElement;
    expect(btn.textContent).toContain('5/5');
    mouse(btn, 'click');
    const boxes = qa<HTMLInputElement>(document.body, '.cg-popover .cg-check-list input[type="checkbox"]');
    expect(boxes).toHaveLength(5);
    act(() => boxes[1].click());
    expect(state(m).hiddenColumns.has('qty')).toBe(true);
    expect(header(m, 'qty')).toBeNull();
    expect(btn.textContent).toContain('4/5');
    act(() => (qa<HTMLInputElement>(document.body, '.cg-popover .cg-check-list input[type="checkbox"]')[1]).click());
    expect(header(m, 'qty')).not.toBeNull();
  });

  it('the body context menu opens with a copy entry', () => {
    const m = mount();
    mouse(cell(m, 1, 1), 'contextmenu', {}, 2);
    const labels = qa(document.body, '.cg-popover [role="menuitem"]').map((b) => b.textContent ?? '');
    expect(labels.some((t) => t.startsWith('Copy'))).toBe(true);
    expect(labels.some((t) => t.startsWith('Clear cells'))).toBe(true);
  });
});

describe('CobaltGrid props synchronisation', () => {
  it('replacing the rows prop updates the grid', () => {
    const m = mount();
    m.rerender({ rows: [{ id: 99, name: 'Neo', qty: 1 }] });
    expect(state(m).rawRows).toHaveLength(1);
    expect(cell(m, 0, 0).textContent).toBe('Neo');
    expect(viewport(m).getAttribute('aria-rowcount')).toBe('2');
  });

  it('replacing the columns prop updates headers and keeps rows', () => {
    const m = mount();
    m.rerender({ columns: COLUMNS.slice(0, 2) });
    expect(qa(m.container, '[role="columnheader"]')).toHaveLength(2);
    expect(viewport(m).getAttribute('aria-colcount')).toBe('2');
    expect(state(m).rawRows).toHaveLength(5);
  });

  it('theme class and height are applied to the root', () => {
    const m = mount({ theme: 'alpine', height: 321 });
    const root = q(m.container, '.cg-root') as HTMLElement;
    expect(root.classList.contains('cg-theme-alpine')).toBe(true);
    expect(root.style.height).toBe('321px');
  });

  it('unmounting removes listeners and portals cleanly', () => {
    const m = mount();
    mouse(q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement, 'click');
    expect(q(document.body, '.cg-popover')).not.toBeNull();
    m.unmount();
    expect(q(document.body, '.cg-popover')).toBeNull();
    expect(m.container.innerHTML).toBe('');
  });
});

describe('CobaltGrid header keyboard focus', () => {
  const activeId = (m: Mounted) => viewport(m).getAttribute('aria-activedescendant');
  const toHeader = (m: Mounted, ci = 1) => {
    clickCell(m, 0, ci);
    press(viewport(m), 'ArrowUp');
  };
  const liveText = (m: Mounted) => q(m.container, '.cg-sr-only')?.textContent;
  const BANDED: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100, groupHeader: 'Figures' },
    { key: 'pct', title: 'Pct', dataType: 'percent', width: 100, groupHeader: 'Figures' },
  ];

  it('arrow up from the first row focuses the header cell, arrow down returns', () => {
    const m = mount();
    toHeader(m);
    expect(activeId(m)).toBe(header(m, 'qty').id);
    expect(header(m, 'qty').classList.contains('cg-header-focused')).toBe(true);
    press(viewport(m), 'ArrowRight');
    expect(activeId(m)).toBe(header(m, 'pct').id);
    press(viewport(m), 'End');
    expect(activeId(m)).toBe(header(m, 'ro').id);
    press(viewport(m), 'Home');
    expect(activeId(m)).toBe(header(m, 'name').id);
    press(viewport(m), 'ArrowDown');
    expect(active(m)).toEqual([0, 0]);
    expect(activeId(m)).toBe(q(m.container, '.cg-cell-active')?.id);
  });

  it('arrow up does not enter the header from lower rows or with Shift', () => {
    const m = mount();
    clickCell(m, 1, 1);
    press(viewport(m), 'ArrowUp');
    expect(active(m)).toEqual([0, 1]);
    press(viewport(m), 'ArrowUp', { shift: true });
    expect(activeId(m)).toBe(q(m.container, '.cg-cell-active')?.id);
  });

  it('Enter and Space sort, Shift adds a column to the sort and the change is announced', () => {
    const m = mount();
    toHeader(m);
    press(viewport(m), 'Enter');
    expect(state(m).sortModel).toEqual([{ colKey: 'qty', direction: 'asc' }]);
    expect(liveText(m)).toBe('Sorted by Qty ascending');
    press(viewport(m), ' ');
    expect(state(m).sortModel).toEqual([{ colKey: 'qty', direction: 'desc' }]);
    press(viewport(m), 'ArrowLeft');
    press(viewport(m), 'Enter', { shift: true });
    expect(state(m).sortModel.map((s) => s.colKey)).toEqual(['qty', 'name']);
    expect(activeId(m)).toBe(header(m, 'name').id);
  });

  it('keys do not edit or clear the hidden active cell', () => {
    const m = mount();
    toHeader(m, 0);
    press(viewport(m), 'F2');
    press(viewport(m), 'a');
    press(viewport(m), 'Delete');
    expect(state(m).editingCell).toBeNull();
    expect(data(m, 1).name).toBe('Alice');
  });

  it('Alt + Shift + arrows resize and announce the width', () => {
    const m = mount();
    toHeader(m);
    press(viewport(m), 'ArrowRight', { alt: true, shift: true });
    expect(state(m).columnWidths['qty']).toBe(110);
    expect(liveText(m)).toBe('Qty width 110 pixels');
    press(viewport(m), 'ArrowLeft', { alt: true, shift: true });
    press(viewport(m), 'ArrowLeft', { alt: true, shift: true });
    expect(state(m).columnWidths['qty']).toBe(90);
  });

  it('resizing is limited by minWidth and ignored when resizable is false', () => {
    const m = mount({
      columns: [
        { key: 'name', title: 'Name', width: 120, minWidth: 115 },
        { key: 'qty', title: 'Qty', width: 100, resizable: false },
      ],
    });
    toHeader(m, 0);
    press(viewport(m), 'ArrowLeft', { alt: true, shift: true });
    expect(state(m).columnWidths['name']).toBe(115);
    press(viewport(m), 'ArrowRight');
    press(viewport(m), 'ArrowRight', { alt: true, shift: true });
    expect(state(m).columnWidths['qty']).toBe(100);
  });

  it('Ctrl + Shift + arrows move the column and announce its position', () => {
    const m = mount();
    toHeader(m);
    press(viewport(m), 'ArrowRight', { ctrl: true, shift: true });
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['name', 'pct', 'qty', 'done', 'ro']);
    expect(liveText(m)).toBe('Moved Qty to position 3');
    expect(activeId(m)).toBe(header(m, 'qty').id);
    press(viewport(m), 'ArrowLeft', { meta: true, shift: true });
    press(viewport(m), 'ArrowLeft', { meta: true, shift: true });
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['qty', 'name', 'pct', 'done', 'ro']);
    press(viewport(m), 'ArrowLeft', { ctrl: true, shift: true });
    expect(state(m).visibleColumns[0].key).toBe('qty');
  });

  it('reorderable false stops the move', () => {
    const m = mount({ columns: [{ ...COLUMNS[0], reorderable: false }, COLUMNS[1]] });
    toHeader(m, 0);
    press(viewport(m), 'ArrowRight', { ctrl: true, shift: true });
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['name', 'qty']);
  });

  it('Alt + Down and Shift + F10 open the column menu', () => {
    const m = mount();
    toHeader(m);
    press(viewport(m), 'ArrowDown', { alt: true });
    expect(q(document.body, '.cg-popover')).not.toBeNull();
    press(q(document.body, '.cg-popover') as HTMLElement, 'Escape');
    expect(q(document.body, '.cg-popover')).toBeNull();
    press(viewport(m), 'F10', { shift: true });
    expect(q(document.body, '.cg-popover')).not.toBeNull();
  });

  it('the menu stays closed when enableColumnMenu is off', () => {
    const m = mount({ enableColumnMenu: false });
    toHeader(m);
    press(viewport(m), 'ContextMenu');
    expect(q(document.body, '.cg-popover')).toBeNull();
  });

  it('Tab leaves the grid and hands focus back to the cells', () => {
    const m = mount();
    toHeader(m);
    const ev = press(viewport(m), 'Tab');
    expect(ev.defaultPrevented).toBe(false);
    expect(activeId(m)).toBe(q(m.container, '.cg-cell-active')?.id);
  });

  it('column group bands sit above the header and Enter collapses them', () => {
    const m = mount({ columns: BANDED });
    toHeader(m, 1);
    press(viewport(m), 'ArrowUp');
    const band = q(m.container, '.cg-header-band[aria-expanded]') as HTMLElement;
    expect(activeId(m)).toBe(band.id);
    press(viewport(m), 'ArrowRight');
    expect(activeId(m)).toBe(band.id);
    press(viewport(m), 'Home');
    expect(activeId(m)).not.toBe(band.id);
    press(viewport(m), 'End');
    expect(activeId(m)).toBe(band.id);
    press(viewport(m), 'Enter');
    expect(band.getAttribute('aria-expanded')).toBe('false');
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['name', 'qty']);
    expect(liveText(m)).toBe('Figures collapsed');
    press(viewport(m), ' ');
    expect(liveText(m)).toBe('Figures expanded');
    press(viewport(m), 'ArrowDown');
    expect(activeId(m)).toBe(header(m, 'qty').id);
  });

  it('the floating filter row is the last stop before the body', () => {
    const m = mount({ showFloatingFilters: true });
    toHeader(m);
    const cellEl = q(m.container, '[data-filter-col="qty"]') as HTMLElement;
    expect(activeId(m)).toBe(cellEl.id);
    expect(cellEl.getAttribute('role')).toBe('gridcell');
    press(viewport(m), 'ArrowUp');
    expect(activeId(m)).toBe(header(m, 'qty').id);
    press(viewport(m), 'ArrowDown');
    press(viewport(m), 'ArrowDown');
    expect(active(m)).toEqual([0, 1]);
  });

  it('Enter focuses the floating filter input and Escape comes back', () => {
    const m = mount({ showFloatingFilters: true });
    toHeader(m);
    press(viewport(m), 'Enter');
    const input = q<HTMLInputElement>(m.container, 'input[aria-label="Filter Qty"]') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    setValue(input, '>25');
    press(input, 'ArrowUp');
    expect(document.activeElement).toBe(input);
    press(input, 'Escape');
    expect(document.activeElement).toBe(viewport(m));
    expect(activeId(m)).toBe((q(m.container, '[data-filter-col="qty"]') as HTMLElement).id);
    expect(rowOrder(m)).toEqual([2, 4, 5]);
  });

  it('Escape leaves the header for the active cell', () => {
    const m = mount();
    toHeader(m);
    press(viewport(m), 'Escape');
    expect(qa(m.container, '.cg-header-focused')).toHaveLength(0);
    expect(activeId(m)).toBe(q(m.container, '.cg-cell-active')?.id);
  });

  it('band focus stays on its band when the first column of the band moves', () => {
    const m = mount({ columns: BANDED });
    toHeader(m);
    press(viewport(m), 'ArrowUp');
    act(() => m.api.engine.moveColumn('qty', 'pct', 'after'));
    const band = activeId(m);
    expect(document.getElementById(band!)?.textContent).toContain('Figures');
    press(viewport(m), 'ArrowRight');
    expect(activeId(m)).toBe(band);
  });

  it('a body click clears header focus', () => {
    const m = mount();
    toHeader(m);
    clickCell(m, 2, 2);
    expect(activeId(m)).toBe(q(m.container, '.cg-cell-active')?.id);
    expect(qa(m.container, '.cg-header-focused')).toHaveLength(0);
  });
});

describe('row lifecycle', () => {
  it('onRowsChanged reports engine adds, removes and moves with their source', () => {
    const onRowsChanged = vi.fn();
    const m = mount({ onRowsChanged });
    act(() => {
      m.api.engine.addRow({ id: 99, name: 'Zed' }, undefined, 'server');
    });
    expect(onRowsChanged).toHaveBeenCalledTimes(1);
    expect(onRowsChanged.mock.calls[0][0].source).toBe('server');
    expect(onRowsChanged.mock.calls[0][0].added[0].row.id).toBe(99);
    act(() => {
      m.api.engine.removeRows([1]);
      m.api.engine.moveRow(2, 3);
    });
    expect(onRowsChanged).toHaveBeenCalledTimes(3);
    expect(onRowsChanged.mock.calls[1][0].removed[0].row.id).toBe(1);
    expect(onRowsChanged.mock.calls[2][0].moved[0].rowId).toBe(2);
  });

  it('uses the latest onRowsChanged callback', () => {
    const first = vi.fn();
    const second = vi.fn();
    const m = mount({ onRowsChanged: first });
    m.rerender({ onRowsChanged: second });
    act(() => {
      m.api.engine.addRow({ id: 50, name: 'New' });
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('replaceRowId keeps undo history and the audit log on the same row', () => {
    const m = mount();
    act(() => {
      m.api.commitCellEdit(2, 'name', 'Robert');
    });
    expect(m.api.audit.getLog()[0].changes[0].rowId).toBe(2);
    act(() => {
      m.api.engine.replaceRowId(2, 'srv-2');
    });
    expect(m.api.audit.getLog()[0].changes[0].rowId).toBe('srv-2');
    act(() => {
      m.api.undo();
    });
    expect((m.api.engine.getRowById('srv-2') as GridRow<Rec>).data.name).toBe('Bob');
  });

  it('strictRowKeys flows through to the engine', () => {
    expect(() => mount({ strictRowKeys: true, getRowId: undefined, rows: [{ name: 'no id' }] })).toThrow(
      /no key/
    );
  });
});

describe('CobaltGrid selection and viewport follow the row', () => {
  it('keeps the active cell on its record when rows arrive above it', () => {
    const m = mount();
    act(() => {
      m.api.engine.setActiveCell({ rowIndex: 2, colIndex: 1 });
    });
    act(() => {
      m.api.engine.applyTransaction({ add: [{ id: 90, name: 'Top' }], addIndex: 0 });
    });
    expect(active(m)).toEqual([3, 1]);
    expect(state(m).activeCell?.rowId).toBe(3);
  });

  it('closes the editor when its row is removed', () => {
    const m = mount();
    act(() => {
      m.api.startEditing(1, 0);
    });
    expect(state(m).editingCell?.rowId).toBe(2);
    act(() => {
      m.api.engine.applyTransaction({ remove: [2] });
    });
    expect(state(m).editingCell).toBeNull();
  });

  it('holds the top visible row in place when rows are inserted or removed above', () => {
    const m = mount({ rows: makeRows(200) });
    const el = viewport(m);
    const virt = m.api.engine.getVirtualizer();
    const top = virt.getRowOffset(50) + 7;
    act(() => {
      el.scrollTop = top;
      el.dispatchEvent(new Event('scroll'));
    });
    const h = virt.getRowHeight(0);
    act(() => {
      m.api.engine.applyTransaction({
        add: [
          { id: 901, name: 'a' },
          { id: 902, name: 'b' },
          { id: 903, name: 'c' },
        ],
        addIndex: 0,
      });
    });
    expect(el.scrollTop).toBe(top + 3 * h);
    act(() => {
      m.api.engine.applyTransaction({ remove: [901, 902, 903, 1, 2] });
    });
    expect(el.scrollTop).toBe(top - 2 * h);
  });

  it('does not move the scroll position at the top or after a sort', () => {
    const m = mount({ rows: makeRows(200) });
    const el = viewport(m);
    act(() => {
      m.api.engine.applyTransaction({ add: [{ id: 901, name: 'a' }], addIndex: 0 });
    });
    expect(el.scrollTop).toBe(0);
    const top = m.api.engine.getVirtualizer().getRowOffset(40);
    act(() => {
      el.scrollTop = top;
      el.dispatchEvent(new Event('scroll'));
    });
    act(() => {
      m.api.engine.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    });
    expect(el.scrollTop).toBe(top);
  });
});

describe('percent entry', () => {
  it('a bare number typed into a percent cell is a percentage', () => {
    const m = mount();
    editCell(m, 0, 2, '12.5');
    expect(data(m, 1).pct).toBe(0.125);
    editCell(m, 1, 2, '12.5%');
    expect(data(m, 2).pct).toBe(0.125);
    editCell(m, 2, 2, '-3');
    expect(data(m, 3).pct).toBe(-0.03);
  });

  it('a number below 1 is the fraction, unless it has a percent sign', () => {
    const m = mount();
    editCell(m, 0, 2, '0.125');
    expect(data(m, 1).pct).toBe(0.125);
    editCell(m, 1, 2, '0.5%');
    expect(data(m, 2).pct).toBe(0.005);
    editCell(m, 2, 2, '-.25');
    expect(data(m, 3).pct).toBe(-0.25);
    editCell(m, 0, 2, '1');
    expect(data(m, 1).pct).toBe(0.01);
  });

  it('the editor opens on the percentage and Enter keeps every value exact', () => {
    const values = [0.125, 0.1234567, 1 / 3, 0.07, 0.1 + 0.2, 1e-7, 2, 0, -0.5, 0.011, 0.005, -0.0025];
    const m = mount({ rows: values.map((pct, i) => ({ id: i + 1, name: 'n', qty: 1, pct })) });
    values.forEach((v, i) => {
      clickCell(m, i, 2);
      press(viewport(m), 'F2');
      press(editor(m) as HTMLInputElement, 'Enter');
      expect(data(m, i + 1).pct, String(v)).toBe(v);
    });
    clickCell(m, 0, 2);
    press(viewport(m), 'F2');
    expect((editor(m) as HTMLInputElement).value).toBe('12.5%');
  });

  it('the editor follows the column locale', () => {
    const cols = COLUMNS.map((c) => (c.key === 'pct' ? { ...c, locale: 'de-DE' } : c));
    const m = mount({ columns: cols, rows: [{ id: 1, name: 'a', qty: 1, pct: 0.125 }] });
    clickCell(m, 0, 2);
    press(viewport(m), 'F2');
    const input = editor(m) as HTMLInputElement;
    expect(input.value).toBe('12,5%');
    press(input, 'Enter');
    expect(data(m, 1).pct).toBe(0.125);
  });

  it('the formula bar shows the percentage and commits it unchanged', () => {
    const m = mount({ showFormulaBar: true, rows: [{ id: 1, name: 'a', qty: 1, pct: 0.125 }] });
    clickCell(m, 0, 2);
    const bar = q<HTMLInputElement>(m.container, '.cg-formula-input') as HTMLInputElement;
    expect(bar.value).toBe('12.5%');
    press(bar, 'Enter');
    expect(data(m, 1).pct).toBe(0.125);
    setValue(bar, '40');
    press(bar, 'Enter');
    expect(data(m, 1).pct).toBe(0.4);
  });

  it('the formula bar keeps boolean text it cannot read', () => {
    const m = mount({ showFormulaBar: true, rows: [{ id: 1, name: 'a', qty: 1, pct: 0.1, done: true }] });
    clickCell(m, 0, 3);
    const bar = q<HTMLInputElement>(m.container, '.cg-formula-input') as HTMLInputElement;
    for (const [text, stored] of [['maybe', 'maybe'], ['2', '2'], ['on', true], ['false', false], ['Yes', true]] as const) {
      setValue(bar, text);
      press(bar, 'Enter');
      expect(data(m, 1).done).toBe(stored);
    }
  });

  it('copy and paste inside a percent column is exact', () => {
    const values = [0.125, 0.1234567, 1 / 3, 0.07];
    const m = mount({ rows: values.map((pct, i) => ({ id: i + 1, name: 'n', qty: 1, pct })) });
    clickCell(m, 0, 2);
    clickCell(m, 3, 2, { shift: true });
    const { cb } = clipboardEvent(viewport(m), 'copy');
    const target = mount({ rows: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, name: 'n', qty: 1, pct: 0 })) });
    clickCell(target, 4, 2);
    clipboardEvent(viewport(target), 'paste', { 'text/plain': cb.store['text/plain'] });
    values.forEach((v, i) => expect(data(target, i + 5).pct, String(v)).toBe(v));
  });
});

describe('filters that do nothing say so', () => {
  it('the floating filter is marked invalid, in the grid language, and clears when fixed', () => {
    const m = mount({ showFloatingFilters: true, localeText: de });
    const input = q<HTMLInputElement>(m.container, '.cg-floating-filter-input') as HTMLInputElement;
    expect(input.hasAttribute('aria-invalid')).toBe(false);
    act(() => m.api.engine.setColumnFilter({ colKey: 'name', operator: 'regex', value: '(a+)+$' }));
    const flagged = qa<HTMLInputElement>(m.container, '.cg-floating-filter-input.cg-invalid');
    expect(flagged).toHaveLength(1);
    expect(flagged[0].getAttribute('aria-invalid')).toBe('true');
    expect(flagged[0].title).toBe(de.filterProblemRegexUnsafe);
    act(() => m.api.engine.setColumnFilter({ colKey: 'name', operator: 'regex', value: '^a' }));
    expect(qa(m.container, '.cg-invalid')).toHaveLength(0);
  });

  it('the condition panel shows why a pattern is not used and reads percent boxes as percentages', () => {
    vi.useFakeTimers();
    const engine = new GridEngine<Rec>({
      rows: makeRows(),
      columns: COLUMNS,
      getRowId: (d) => d.id as number,
    });
    const t = createTranslator();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    live.push({ root, container: host });
    const render = (colKey: string) =>
      act(() =>
        root.render(
          <FilterPanel<Rec>
            key={colKey}
            column={COLUMNS.find((c) => c.key === colKey) as CobaltGridColumn<Rec>}
            engine={engine}
            state={engine.getState()}
            t={t}
          />
        )
      );
    render('name');
    const select = q<HTMLSelectElement>(host, 'select') as HTMLSelectElement;
    setValue(select, 'regex');
    setValue(q<HTMLInputElement>(host, 'input') as HTMLInputElement, '(a+)+$');
    expect(q(host, '.cg-filter-error')?.textContent).toBe(t('filterProblemRegexUnsafe'));
    expect(q(host, 'input')?.getAttribute('aria-invalid')).toBe('true');
    act(() => vi.advanceTimersByTime(200));
    expect(engine.getFilterProblems()).toHaveLength(1);
    setValue(q<HTMLInputElement>(host, 'input') as HTMLInputElement, '^a');
    expect(q(host, '.cg-filter-error')).toBeNull();

    engine.setColumnFilter(null, 'name');
    render('pct');
    setValue(q<HTMLSelectElement>(host, 'select') as HTMLSelectElement, 'gt');
    setValue(q<HTMLInputElement>(host, 'input') as HTMLInputElement, '25');
    act(() => vi.advanceTimersByTime(200));
    expect(engine.getState().filters).toEqual([{ colKey: 'pct', operator: 'gt', value: 0.25 }]);
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([3, 4, 5]);
  });
});

describe('grid interaction fixes', () => {
  type Rec = Record<string, unknown>;
  type Props = CobaltGridProps<Rec>;

  // ---------- harness ----------

  beforeAll(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  interface Mounted {
    container: HTMLDivElement;
    api: CobaltGridApi<Rec>;
    rerender: (next: Partial<Props>) => void;
    unmount: () => void;
  }

  const live: Array<{ root: Root; container: HTMLDivElement; done?: boolean }> = [];

  afterEach(() => {
    for (const { root, container, done } of live.splice(0)) {
      if (!done) act(() => root.unmount());
      container.remove();
    }
    document.body.innerHTML = '';
    vi.useRealTimers();
  });

  const COLUMNS: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120, editable: true },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
    { key: 'pct', title: 'Pct', dataType: 'percent', width: 100, editable: true },
    { key: 'done', title: 'Done', dataType: 'boolean', width: 80, editable: true },
    { key: 'ro', title: 'Locked', width: 100 },
  ];

  const makeRows = (n = 5): Rec[] =>
    Array.from({ length: n }, (_, i) => ({
      id: i + 1,
      name: ['Alice', 'Bob', 'Carol', 'Dave', 'Eve'][i % 5] + (i >= 5 ? String(i) : ''),
      qty: [10, 30, 20, 50, 40][i % 5] + Math.floor(i / 5) * 100,
      pct: [0.1, 0.2, 0.3, 0.4, 0.5][i % 5],
      done: i % 2 === 1,
      ro: `r${i + 1}`,
    }));

  function mount(props: Partial<Props> = {}): Mounted {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    let current: Partial<Props> = props;
    const render = () =>
      root.render(
        <CobaltGrid<Rec>
          rows={makeRows()}
          columns={COLUMNS}
          getRowId={(d) => d.id as number}
          {...current}
          onGridReady={(a) => {
            api = a;
            current.onGridReady?.(a);
          }}
        />
      );
    act(render);
    const entry: { root: Root; container: HTMLDivElement; done?: boolean } = { root, container };
    live.push(entry);
    return {
      container,
      get api() {
        return api as CobaltGridApi<Rec>;
      },
      rerender: (next) => {
        current = { ...current, ...next };
        act(render);
      },
      unmount: () => {
        entry.done = true;
        act(() => root.unmount());
      },
    };
  }

  const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
  const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E[] => Array.from(root.querySelectorAll<E>(sel));

  const viewport = (m: Mounted): HTMLElement => q(m.container, '.cg-viewport') as HTMLElement;
  const cell = (m: Mounted, ri: number, ci: number): HTMLElement => {
    const el = q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`);
    if (!el) throw new Error(`no cell ${ri},${ci}`);
    return el;
  };
  const data = (m: Mounted, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;

  interface Mods {
    shift?: boolean;
    ctrl?: boolean;
    meta?: boolean;
    alt?: boolean;
  }

  function press(el: Element, key: string, mods: Mods = {}): KeyboardEvent {
    const ev = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      shiftKey: mods.shift,
      ctrlKey: mods.ctrl,
      metaKey: mods.meta,
      altKey: mods.alt,
    });
    act(() => {
      el.dispatchEvent(ev);
    });
    return ev;
  }

  function mouse(el: Element, type: string, mods: Mods = {}, button = 0): void {
    act(() => {
      el.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button,
          shiftKey: mods.shift,
          ctrlKey: mods.ctrl,
          metaKey: mods.meta,
        })
      );
    });
  }

  function clickCell(m: Mounted, ri: number, ci: number, mods: Mods = {}): void {
    const el = cell(m, ri, ci);
    mouse(el, 'mousedown', mods);
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
  }

  function setValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set as (v: string) => void;
    act(() => {
      setter.call(el, value);
      el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
    });
  }


  const formulaInput = (m: Mounted) => q<HTMLInputElement>(m.container, '.cg-formula-input') as HTMLInputElement;

  describe('audit react grid', () => {
    it('formula bar does not write to a non-editable column', () => {
      const m = mount({ showFormulaBar: true });
      clickCell(m, 0, 4);
      setValue(formulaInput(m), '999');
      press(formulaInput(m), 'Enter');
      expect(data(m, 1).ro).toBe('r1');
    });

    it('formula bar respects a function editable that returns false', () => {
      const cols = [{ key: 'name', title: 'Name', width: 120, editable: () => false }] as CobaltGridColumn<Rec>[];
      const m = mount({ showFormulaBar: true, columns: cols });
      clickCell(m, 0, 0);
      setValue(formulaInput(m), 'Zed');
      press(formulaInput(m), 'Enter');
      expect(data(m, 1).name).toBe('Alice');
    });

    it('context-menu Cut keeps cells when the clipboard write fails', async () => {
      const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
      try {
        const m = mount();
        clickCell(m, 1, 0);
        mouse(cell(m, 1, 0), 'contextmenu', {}, 2);
        const cut = qa(document.body, '.cg-popover [role="menuitem"]').find((b) => (b.textContent ?? '').startsWith('Cut')) as HTMLElement;
        act(() => cut.click());
        await act(async () => {});
        expect(data(m, 2).name).toBe('Bob');
      } finally {
        if (original) Object.defineProperty(navigator, 'clipboard', original);
        else delete (navigator as unknown as Record<string, unknown>).clipboard;
      }
    });

    it('single-value paste fill keeps a value containing a tab intact', () => {
      const m = mount();
      act(() => m.api.engine.updateCells([{ rowId: 1, colKey: 'name', value: 'a\tb' }]));
      clickCell(m, 0, 0);
      const vp = viewport(m);
      const copy = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
      const store: Record<string, string> = {};
      copy.clipboardData = { setData: (k: string, v: string) => (store[k] = v), getData: (k: string) => store[k] ?? '' };
      act(() => {
        vp.dispatchEvent(copy);
      });
      expect(store['text/plain']).toBe('"a\tb"');
      clickCell(m, 1, 0);
      clickCell(m, 2, 0, { shift: true });
      const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
      paste.clipboardData = { getData: () => store['text/plain'] };
      act(() => {
        vp.dispatchEvent(paste);
      });
      expect(data(m, 2).name).toBe('a\tb');
      expect(data(m, 3).name).toBe('a\tb');
    });
  });
});
