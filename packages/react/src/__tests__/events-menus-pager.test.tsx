import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridEngine } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { pageWindow } from '../components/grid/Pager.js';
import { rowsThatFit } from '../hooks/usePagerSize.js';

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
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: `n${i}`,
  team: i % 2 ? 'red' : 'blue',
  qty: i * 3,
}));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...current}
        onGridReady={(a) => {
          api = a;
        }}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    get api(): CobaltGridApi<Rec> {
      return api as CobaltGridApi<Rec>;
    },
    get engine(): GridEngine<Rec> {
      return (api as CobaltGridApi<Rec>).engine;
    },
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

const q = (root: ParentNode, sel: string) => root.querySelector<HTMLElement>(sel);
const qa = (root: ParentNode, sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
const cell = (m: { container: HTMLElement }, ri: number, ci: number) =>
  q(m.container, `[data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const header = (m: { container: HTMLElement }, key: string) => q(m.container, `[data-col-key="${key}"]`) as HTMLElement;
const fire = (el: Element, type: string, init: MouseEventInit & KeyboardEventInit = {}) => {
  const e = type.startsWith('key') ? new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }) : new MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(e);
  });
  return e;
};

describe('cell events', () => {
  it('sends row, column, indexes, value and the native event', () => {
    const onCellClick = vi.fn();
    const onCellDoubleClick = vi.fn();
    const onCellContextMenu = vi.fn();
    const m = mount({ onCellClick, onCellDoubleClick, onCellContextMenu });
    const c = cell(m, 2, 2);
    const e = fire(c, 'click');
    expect(onCellClick).toHaveBeenCalledTimes(1);
    const p = onCellClick.mock.calls[0][0];
    expect(p.rowIndex).toBe(2);
    expect(p.colIndex).toBe(2);
    expect(p.row.id).toBe(3);
    expect(p.column.key).toBe('qty');
    expect(p.value).toBe(6);
    expect(p.event).toBe(e);
    fire(c, 'dblclick');
    expect(onCellDoubleClick).toHaveBeenCalledTimes(1);
    fire(c, 'contextmenu');
    expect(onCellContextMenu).toHaveBeenCalledTimes(1);
    expect(onCellContextMenu.mock.calls[0][0].value).toBe(6);
  });

  it('adds listeners to the grid only for events the app handles', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'addEventListener');
    const types = () =>
      spy.mock.calls
        .filter((_c, i) => (spy.mock.contexts[i] as HTMLElement).classList?.contains('cg-viewport'))
        .map(([t]) => t as string);
    mount({});
    const bare = types();
    spy.mockClear();
    mount({ onCellClick: () => undefined });
    const count = (list: string[], type: string) => list.filter((t) => t === type).length;
    const now = types();
    expect(count(now, 'click') - count(bare, 'click')).toBe(1);
    for (const t of ['dblclick', 'contextmenu', 'mouseover', 'keydown']) expect(count(now, t)).toBe(count(bare, t));
    spy.mockRestore();
  });

  it('sends mouse enter once per cell and leave when the pointer moves on', () => {
    const onCellMouseEnter = vi.fn();
    const onCellMouseLeave = vi.fn();
    const m = mount({ onCellMouseEnter, onCellMouseLeave });
    fire(cell(m, 0, 0), 'mouseover');
    fire(cell(m, 0, 0), 'mouseover');
    expect(onCellMouseEnter).toHaveBeenCalledTimes(1);
    fire(cell(m, 0, 1), 'mouseover');
    expect(onCellMouseLeave).toHaveBeenCalledTimes(1);
    expect(onCellMouseLeave.mock.calls[0][0].colIndex).toBe(0);
    expect(onCellMouseEnter).toHaveBeenCalledTimes(2);
    fire(q(m.container, '.cg-viewport') as HTMLElement, 'mouseleave');
    expect(onCellMouseLeave).toHaveBeenCalledTimes(2);
    expect(onCellMouseLeave.mock.calls[1][0].colIndex).toBe(1);
  });

  it('runs onCellKeyDown before the grid, and preventDefault stops the grid key', () => {
    let prevent = false;
    const onCellKeyDown = vi.fn((p: { event: KeyboardEvent }) => {
      if (prevent) p.event.preventDefault();
    });
    const m = mount({ onCellKeyDown });
    const viewport = q(m.container, '.cg-viewport') as HTMLElement;
    act(() => m.engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    fire(viewport, 'keydown', { key: 'ArrowDown' });
    expect(m.engine.getState().activeCell?.rowIndex).toBe(2);
    const p = onCellKeyDown.mock.calls[0][0];
    expect(p.rowIndex).toBe(1);
    expect(p.column.key).toBe('name');
    expect(p.value).toBe('n1');
    prevent = true;
    fire(viewport, 'keydown', { key: 'ArrowDown' });
    expect(onCellKeyDown).toHaveBeenCalledTimes(2);
    expect(m.engine.getState().activeCell?.rowIndex).toBe(2);
  });
});

describe('header and group events', () => {
  it('sends header click and context menu with the column', () => {
    const onHeaderClick = vi.fn();
    const onHeaderContextMenu = vi.fn();
    const m = mount({ onHeaderClick, onHeaderContextMenu });
    fire(header(m, 'qty'), 'click');
    expect(onHeaderClick.mock.calls[0][0].column.key).toBe('qty');
    expect(onHeaderClick.mock.calls[0][0].colIndex).toBe(2);
    // the grid's own sort still runs
    expect(m.engine.getState().sortModel[0]?.colKey).toBe('qty');
    fire(header(m, 'team'), 'contextmenu');
    expect(onHeaderContextMenu.mock.calls[0][0].column.key).toBe('team');
    // the menu button is not a header click
    fire(q(header(m, 'name'), '.cg-header-menu-btn') as HTMLElement, 'click');
    expect(onHeaderClick).toHaveBeenCalledTimes(1);
  });

  it('sends group clicks for a group row', () => {
    const onGroupClick = vi.fn();
    const m = mount({ onGroupClick, grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true } });
    const groupRow = q(m.container, '.cg-row-group') as HTMLElement;
    fire(q(groupRow, '.cg-group-label') as HTMLElement, 'click');
    const p = onGroupClick.mock.calls[0][0];
    expect(p.groupField).toBe('team');
    expect(p.expanded).toBe(true);
    expect(p.row.kind).toBe('group');
  });
});

describe('column events', () => {
  it('does not fire on mount', () => {
    const fns = { onColumnMoved: vi.fn(), onColumnResized: vi.fn(), onColumnPinned: vi.fn(), onColumnVisibilityChanged: vi.fn() };
    mount(fns);
    for (const f of Object.values(fns)) expect(f).not.toHaveBeenCalled();
  });

  it('reports a move with its indexes', () => {
    const onColumnMoved = vi.fn();
    const m = mount({ onColumnMoved });
    act(() => m.engine.moveColumn('name', 'qty', 'after'));
    expect(onColumnMoved).toHaveBeenCalledTimes(1);
    expect(onColumnMoved).toHaveBeenCalledWith({ colKey: 'name', fromIndex: 0, toIndex: 2 });
    act(() => m.engine.moveColumn('name', 'team', 'before'));
    expect(onColumnMoved).toHaveBeenLastCalledWith({ colKey: 'name', fromIndex: 2, toIndex: 0 });
  });

  it('reports a width change from the API as finished', () => {
    const onColumnResized = vi.fn();
    const m = mount({ onColumnResized });
    act(() => m.engine.setColumnWidth('team', 222));
    expect(onColumnResized).toHaveBeenCalledTimes(1);
    expect(onColumnResized).toHaveBeenCalledWith({ colKey: 'team', width: 222, finished: true });
  });

  it('reports pins and visibility from any cause', () => {
    const onColumnPinned = vi.fn();
    const onColumnVisibilityChanged = vi.fn();
    const m = mount({ onColumnPinned, onColumnVisibilityChanged });
    act(() => m.engine.setColumnPinned('qty', 'right'));
    expect(onColumnPinned).toHaveBeenCalledWith({ colKey: 'qty', pinned: 'right' });
    act(() => m.engine.setColumnPinned('qty', null));
    expect(onColumnPinned).toHaveBeenLastCalledWith({ colKey: 'qty', pinned: null });
    act(() => m.engine.setColumnHidden('team', true));
    expect(onColumnVisibilityChanged).toHaveBeenCalledWith({ colKey: 'team', visible: false });
    act(() => m.engine.setColumnHidden('team', false));
    expect(onColumnVisibilityChanged).toHaveBeenLastCalledWith({ colKey: 'team', visible: true });
    expect(onColumnPinned).toHaveBeenCalledTimes(2);
  });

  it('reports nothing for a move a controlled parent refuses', () => {
    const onColumnMoved = vi.fn();
    const m = mount({ onColumnMoved, columnState: { columnOrder: ['name', 'team', 'qty'] }, onColumnStateChange: vi.fn() });
    act(() => m.engine.moveColumn('qty', 'name', 'before'));
    expect(m.engine.getState().columnOrder).toEqual(['name', 'team', 'qty']);
    expect(onColumnMoved).not.toHaveBeenCalled();
  });

  it('sends finished once at the end of a drag', () => {
    const onColumnResized = vi.fn();
    const m = mount({ onColumnResized });
    const handle = q(header(m, 'name'), '.cg-resize-handle') as HTMLElement;
    fire(handle, 'mousedown', { clientX: 100 });
    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 140 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: 140 }));
    });
    const finished = onColumnResized.mock.calls.filter(([e]) => e.finished);
    expect(finished).toHaveLength(1);
    expect(onColumnResized.mock.calls.every(([e]) => e.colKey === 'name')).toBe(true);
    expect(onColumnResized.mock.calls[onColumnResized.mock.calls.length - 1][0].finished).toBe(true);
  });
});

describe('controlled cell selection', () => {
  it('follows activeCell and reports user changes by row id and column key', () => {
    const onActiveCellChange = vi.fn();
    const m = mount({ activeCell: { rowId: 3, colKey: 'team' }, onActiveCellChange });
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 1 });
    fire(cell(m, 4, 0), 'mousedown', { button: 0 });
    fire(cell(m, 4, 0), 'mouseup');
    expect(onActiveCellChange).toHaveBeenCalledWith({ rowId: 5, colKey: 'name' });
    // the parent did not accept it, so the grid is put back
    expect(m.engine.getState().activeCell).toMatchObject({ rowId: 3, colKey: 'team' });
    m.rerender({ activeCell: { rowId: 5, colKey: 'name' } });
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 4, colIndex: 0 });
  });

  it('keeps the cell on its row when the order changes', () => {
    const onActiveCellChange = vi.fn();
    const m = mount({ activeCell: { rowId: 3, colKey: 'qty' }, onActiveCellChange });
    act(() => m.engine.setSortModel([{ colKey: 'qty', direction: 'desc' }]));
    expect(onActiveCellChange).not.toHaveBeenCalled();
    expect(m.engine.getState().activeCell).toMatchObject({ rowId: 3, colKey: 'qty', rowIndex: 27 });
  });

  it('controls the selected ranges', () => {
    const onCellSelectionChange = vi.fn();
    const sel = [{ start: { rowId: 2, colKey: 'name' }, end: { rowId: 4, colKey: 'qty' } }];
    const m = mount({ cellSelection: sel, onCellSelectionChange });
    const r = m.engine.getState().selectionRanges[0];
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([1, 0, 3, 2]);
    act(() => m.engine.setActiveCell({ rowIndex: 7, colIndex: 1 }));
    expect(onCellSelectionChange).toHaveBeenCalledWith([{ start: { rowId: 8, colKey: 'team' }, end: { rowId: 8, colKey: 'team' } }]);
    const back = m.engine.getState().selectionRanges[0];
    expect(back.start.rowId).toBe(2);
  });

  it('with only the callback, the grid owns the state and still reports', () => {
    const onActiveCellChange = vi.fn();
    const m = mount({ onActiveCellChange });
    act(() => m.engine.setActiveCell({ rowIndex: 1, colIndex: 1 }));
    expect(onActiveCellChange).toHaveBeenCalledWith({ rowId: 2, colKey: 'team' });
    expect(m.engine.getState().activeCell?.rowIndex).toBe(1);
  });

  it('clears a cell whose row is not shown', () => {
    const m = mount({ activeCell: { rowId: 999, colKey: 'name' }, onActiveCellChange: vi.fn() });
    expect(m.engine.getState().activeCell).toBeNull();
  });
});

describe('menus', () => {
  const openContext = (m: { container: HTMLElement }) => fire(cell(m, 1, 1), 'contextmenu', { clientX: 20, clientY: 20 });
  const items = () => qa(document.body, '.cg-popover [role="menuitem"]');
  const labels = () => items().map((b) => b.textContent);

  it('passes every default with a stable key and uses the returned list', () => {
    const seen: Array<string | undefined> = [];
    const m = mount({
      contextMenuItems: (_p, defaults) => {
        seen.push(...defaults.map((d) => d.key));
        return defaults.filter((d) => d.key !== 'chartRange' && d.key !== 'copy');
      },
    });
    openContext(m);
    expect(seen).toEqual(
      expect.arrayContaining(['copy', 'copyWithHeaders', 'cut', 'paste', 'clearCells', 'insertRowAbove', 'insertRowBelow', 'deleteRows', 'chartRange', 'exportXlsx', 'exportCsv'])
    );
    expect(labels().some((l) => l?.includes('Chart'))).toBe(false);
    expect(labels()[0]).toContain('Copy with headers');
  });

  it('keys the swipe entries by side when both sides share a key', () => {
    let swipeItems: Array<{ key?: string }> = [];
    const m = mount({
      swipeActions: { left: [{ key: 'x', label: 'Left X' }], right: [{ key: 'x', label: 'Right X' }] },
      contextMenuItems: (_p, defaults) => {
        const entry = defaults.find((d) => d.key === 'swipeActions') as { items?: Array<{ key?: string }> } | undefined;
        swipeItems = entry?.items ?? [];
        return defaults;
      },
    });
    openContext(m);
    expect(swipeItems).toHaveLength(2);
    expect(new Set(swipeItems.map((i) => i.key)).size).toBe(2);
  });

  it('appends an entry returned after the defaults', () => {
    const m = mount({ contextMenuItems: (_p, defaults) => [...defaults, { label: 'Mine', onSelect: () => undefined }] });
    openContext(m);
    expect(labels()[labels().length - 1]).toBe('Mine');
  });

  it('gives the column menu defaults with keys', () => {
    const keys: Array<string | undefined> = [];
    const m = mount({
      columnMenuItems: (p, defaults) => {
        keys.push(...defaults.map((d) => d.key));
        expect(p.column.key).toBe('qty');
        expect(p.colIndex).toBe(2);
        return [...defaults.filter((d) => d.key !== 'hideColumn'), { label: 'Extra', onSelect: () => undefined }];
      },
    });
    act(() => {
      (q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement).click();
    });
    expect(keys).toEqual(expect.arrayContaining(['sortAsc', 'sortDesc', 'pinLeft', 'pinRight', 'autosizeColumn', 'autosizeAll', 'hideColumn']));
    expect(labels()).toContain('Extra');
    expect(labels()).not.toContain('Hide column');
  });

  const withSub = (dir: 'ltr' | 'rtl') =>
    mount({
      dir,
      contextMenuItems: (_p, d) => [
        { key: 'more', label: 'More', items: [{ key: 'one', label: 'One', onSelect: onOne }, { label: 'Two', onSelect: () => undefined }] },
        ...d,
      ],
    });
  const onOne = vi.fn();

  it('opens a submenu with Right and closes it with Left, and mirrors in RTL', () => {
    for (const [dir, open, close] of [['ltr', 'ArrowRight', 'ArrowLeft'], ['rtl', 'ArrowLeft', 'ArrowRight']] as const) {
      const m = withSub(dir);
      openContext(m);
      const parent = items()[0];
      expect(parent.getAttribute('aria-haspopup')).toBe('menu');
      expect(parent.getAttribute('aria-expanded')).toBe('false');
      act(() => parent.focus());
      fire(parent, 'keydown', { key: close });
      expect(q(document.body, '.cg-submenu')).toBeNull();
      fire(parent, 'keydown', { key: open });
      const sub = q(document.body, '.cg-submenu [role="menu"]') as HTMLElement;
      expect(sub).not.toBeNull();
      expect(parent.getAttribute('aria-expanded')).toBe('true');
      expect(sub.getAttribute('aria-labelledby')).toBe(parent.id);
      const first = q(sub, '[role="menuitem"]') as HTMLElement;
      expect(document.activeElement).toBe(first);
      fire(first, 'keydown', { key: 'ArrowDown' });
      expect(document.activeElement?.textContent).toBe('Two');
      fire(document.activeElement as Element, 'keydown', { key: close });
      expect(q(document.body, '.cg-submenu')).toBeNull();
      expect(document.activeElement).toBe(parent);
      // Escape closes the submenu alone
      fire(parent, 'keydown', { key: open });
      fire(document.activeElement as Element, 'keydown', { key: 'Escape' });
      expect(q(document.body, '.cg-submenu')).toBeNull();
      expect(q(document.body, '.cg-popover')).not.toBeNull();
      fire(parent, 'keydown', { key: 'Escape' });
      expect(q(document.body, '.cg-popover')).toBeNull();
    }
  });

  it('runs a submenu entry and closes the whole menu', () => {
    const m = withSub('ltr');
    openContext(m);
    act(() => items()[0].click());
    const one = q(document.body, '.cg-submenu [role="menuitem"]') as HTMLElement;
    act(() => one.click());
    expect(onOne).toHaveBeenCalledTimes(1);
    expect(q(document.body, '.cg-popover')).toBeNull();
  });

  it('drops separators left at the edges or doubled by removed entries', () => {
    const m = mount({ contextMenuItems: (_p, d) => d.filter((x) => x.kind === 'separator' || x.key === 'copy') });
    openContext(m);
    expect(qa(document.body, '.cg-popover [role="separator"]')).toHaveLength(0);
  });
});

describe('overlays and loading cells', () => {
  it('calls renderOverlay with the kind and the built-in node', () => {
    const kinds: string[] = [];
    const m = mount({
      rows: [],
      renderOverlay: ({ kind, defaultNode }) => {
        kinds.push(kind);
        return kind === 'empty' ? <b className="mine">Nothing here</b> : defaultNode;
      },
    });
    expect(kinds).toContain('empty');
    expect(q(m.container, '.cg-overlay .mine')?.textContent).toBe('Nothing here');
  });

  it('shows the built-in no matches message with a Clear filters button', () => {
    const m = mount({ quickSearch: 'zzzz-nothing' });
    const overlay = q(m.container, '.cg-overlay-empty') as HTMLElement;
    expect(overlay.textContent).toContain('No rows match the current filters');
    expect(q(overlay, 'button')?.textContent).toBe('Clear filters');
  });

  it('gives noMatches to renderOverlay when filters hide every row', () => {
    const kinds: string[] = [];
    mount({ quickSearch: 'zzzz-nothing', renderOverlay: ({ kind, defaultNode }) => (kinds.push(kind), defaultNode) });
    expect(kinds).toContain('noMatches');
  });

  it('shows loading in the same slot, and null shows nothing', () => {
    const m = mount({ loading: true, renderOverlay: ({ kind, defaultNode }) => (kind === 'loading' ? <i className="mine">Wait</i> : defaultNode) });
    expect(q(m.container, '.cg-overlay-loading .mine')).not.toBeNull();
    m.rerender({ renderOverlay: () => null });
    expect(q(m.container, '.cg-overlay-loading')).toBeNull();
  });

  it('draws renderLoadingCell in cells of rows still loading', async () => {
    const getRows = vi.fn((req: { startRow: number }) =>
      req.startRow === 0
        ? Promise.resolve({ rows: ROWS.slice(0, 5), totalRows: 200 })
        : new Promise<never>(() => undefined)
    );
    const m = mount({
      serverSide: { getRows: getRows as never, blockSize: 5 },
      renderLoadingCell: ({ rowIndex, column }) => <i className="mine">{`${rowIndex}:${column.key}`}</i>,
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 120));
    });
    const mine = qa(m.container, '.cg-row-loading .mine');
    expect(mine.length).toBeGreaterThan(0);
    expect(mine[0].textContent).toMatch(/^\d+:name$/);
    expect(q(m.container, '.cg-row-loading .cg-skeleton')).toBeNull();
  });
});

describe('pager', () => {
  const paged = { pagination: { enabled: true, pageSize: 10, pageIndex: 0 } };
  const select = (m: { container: HTMLElement }) => q(m.container, '.cg-page-size select') as HTMLSelectElement;

  it('pageWindow keeps its length and marks gaps', () => {
    expect(pageWindow(0, 5)).toEqual([0, 1, 2, 3, 4]);
    expect(pageWindow(0, 20)).toEqual([0, 1, 2, 3, 4, 'gap', 19]);
    expect(pageWindow(10, 20)).toEqual([0, 'gap', 9, 10, 11, 'gap', 19]);
    expect(pageWindow(19, 20)).toEqual([0, 'gap', 15, 16, 17, 18, 19]);
  });

  it('keeps the default sizes without pageSizes', () => {
    const m = mount({ ...paged });
    expect(qa(select(m), 'option').map((o) => o.value)).toEqual(['10', '25', '50', '100', '250', '500'].sort((a, b) => Number(a) - Number(b)));
  });

  it('offers pageSizes, and All shows every row', () => {
    const m = mount({ ...paged, pageSizes: [10, 20, 'all'] });
    expect(qa(select(m), 'option').map((o) => o.textContent)).toEqual(['10', '20', 'All']);
    act(() => {
      select(m).value = 'all';
      select(m).dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(m.engine.getState().pagination.pageSize).toBe(30);
    expect(m.engine.getState().pageCount).toBe(1);
    expect(select(m).value).toBe('all');
    // the size follows the rows as they are filtered
    act(() => m.engine.setQuickSearch('n1'));
    expect(m.engine.getState().pagination.pageSize).toBe(m.engine.getState().filteredRowCount);
    expect(select(m).value).toBe('all');
    act(() => m.engine.setPageSize(10));
    expect(select(m).value).toBe('10');
  });

  it('shows numbered buttons with the current page marked', () => {
    const m = mount({ ...paged, pageButtons: true, pagination: { enabled: true, pageSize: 2, pageIndex: 7 } });
    const nums = qa(m.container, '.cg-page-btn');
    expect(nums.map((b) => b.textContent)).toEqual(['1', '7', '8', '9', '15']);
    expect(qa(m.container, '.cg-page-gap')).toHaveLength(2);
    const current = nums.filter((b) => b.getAttribute('aria-current') === 'page');
    expect(current.map((b) => b.textContent)).toEqual(['8']);
    expect(nums[0].getAttribute('aria-label')).toBe('Go to page 1');
    act(() => nums[0].click());
    expect(m.engine.getState().pagination.pageIndex).toBe(0);
  });

  it('replaces the pager with renderPager', () => {
    const m = mount({
      ...paged,
      pageSizes: [10, 'all'],
      renderPager: (p) => (
        <button className="mine" onClick={() => p.setPageIndex(p.pageIndex + 1)}>
          {`${p.pageIndex + 1}/${p.pageCount}/${p.rowCount}/${p.pageSizes.join(',')}`}
        </button>
      ),
    });
    expect(q(m.container, '.cg-pagination')).toBeNull();
    const b = q(m.container, '.mine') as HTMLElement;
    expect(b.textContent).toBe('1/3/30/10,all');
    act(() => b.click());
    expect(m.engine.getState().pagination.pageIndex).toBe(1);
  });

  it('rowsThatFit counts whole rows and never less than one', () => {
    expect(rowsThatFit(400, 36)).toBe(11);
    expect(rowsThatFit(10, 36)).toBe(1);
  });

  it('autoPageSize follows the rows that fit and ignores scrolling', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const m = mount({ ...paged, autoPageSize: true, showToolbar: false, rowHeight: 20 });
    const size = m.engine.getState().pagination.pageSize;
    expect(size).toBeGreaterThan(1);
    // jsdom has no layout, so the header and footer measure 0 and 300px holds 15 rows of 20px
    expect(size).toBe(15);
    expect(select(m)).toBeNull();
    const viewport = q(m.container, '.cg-viewport') as HTMLElement;
    viewport.scrollTop = 50;
    fire(viewport, 'scroll');
    expect(m.engine.getState().pagination.pageSize).toBe(size);
    spy.mockRestore();
  });
});

describe('filter and group events', () => {
  it('does not fire on mount', () => {
    const fns = { onFilterOpened: vi.fn(), onFilterClosed: vi.fn(), onColumnFilterChanged: vi.fn(), onGroupOpened: vi.fn(), onGroupClosed: vi.fn() };
    mount(fns);
    for (const f of Object.values(fns)) expect(f).not.toHaveBeenCalled();
  });

  it('reports one column when its filter is set, changed and cleared', () => {
    const onColumnFilterChanged = vi.fn();
    const m = mount({ onColumnFilterChanged });
    act(() => m.engine.setColumnFilter({ colKey: 'team', operator: 'equals', value: 'red' }));
    expect(onColumnFilterChanged).toHaveBeenLastCalledWith({ colKey: 'team', filter: { colKey: 'team', operator: 'equals', value: 'red' } });
    act(() => m.engine.setColumnFilter({ colKey: 'qty', operator: 'greaterThan', value: 3 }));
    // team did not change
    expect(onColumnFilterChanged).toHaveBeenCalledTimes(2);
    expect(onColumnFilterChanged.mock.calls[1][0].colKey).toBe('qty');
    act(() => m.engine.setColumnFilter(null, 'team'));
    expect(onColumnFilterChanged).toHaveBeenLastCalledWith({ colKey: 'team', filter: null });
    expect(onColumnFilterChanged).toHaveBeenCalledTimes(3);
  });

  it('reports the filter box opening and closing', () => {
    const onFilterOpened = vi.fn();
    const onFilterClosed = vi.fn();
    const m = mount({ onFilterOpened, onFilterClosed });
    // The general tab is not the filter box
    act(() => {
      (q(header(m, 'qty'), '.cg-header-menu-btn') as HTMLElement).click();
    });
    expect(onFilterOpened).not.toHaveBeenCalled();
    const tab = qa(document.body, '.cg-popover [role="tab"]').find((t) => t.getAttribute('aria-label') === 'Filter') as HTMLElement;
    act(() => tab.click());
    expect(onFilterOpened).toHaveBeenCalledWith({ ui: 'columnMenu', colKey: 'qty' });
    expect(onFilterClosed).not.toHaveBeenCalled();
    fire(document.body, 'keydown', { key: 'Escape' });
    expect(onFilterClosed).toHaveBeenCalledWith({ ui: 'columnMenu', colKey: 'qty' });
  });

  it('reports the side bar filters panel opening and closing', () => {
    const onFilterOpened = vi.fn();
    const onFilterClosed = vi.fn();
    const m = mount({ onFilterOpened, onFilterClosed, sideBar: { open: 'filters' } });
    expect(onFilterOpened).toHaveBeenCalledWith({ ui: 'sideBar' });
    act(() => (m.api as unknown as { closeSideBar: () => void }).closeSideBar());
    expect(onFilterClosed).toHaveBeenCalledWith({ ui: 'sideBar' });
  });

  it('reports groups closed by expandToLevel', () => {
    const onGroupClosed = vi.fn();
    const m = mount({ onGroupClosed, grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true } });
    act(() => m.engine.expandToLevel(0));
    expect(onGroupClosed).toHaveBeenCalledTimes(2);
    expect(onGroupClosed.mock.calls[0][0].level).toBe(0);
  });

  it('reports a group opening and closing with its key and level', () => {
    const onGroupOpened = vi.fn();
    const onGroupClosed = vi.fn();
    const m = mount({ onGroupOpened, onGroupClosed, grouping: { columns: ['team', 'name'], expandedGroups: {}, defaultExpanded: true } });
    const key = m.engine.getState().visibleRows.find((r) => r.kind === 'group' && r.depth === 1)?.groupKey as string;
    act(() => m.engine.toggleGroupExpanded(key));
    expect(onGroupClosed).toHaveBeenCalledWith({ groupKey: key, level: 1 });
    act(() => m.engine.toggleGroupExpanded(key));
    expect(onGroupOpened).toHaveBeenCalledWith({ groupKey: key, level: 1 });
    // A click on the group row is the same toggle
    const first = q(m.container, '.cg-row-group .cg-group-label') as HTMLElement;
    fire(first, 'click');
    expect(onGroupClosed).toHaveBeenCalledTimes(2);
    expect(onGroupClosed.mock.calls[1][0].level).toBe(0);
  });

  it('sends nothing when the grouping columns change', () => {
    const onGroupOpened = vi.fn();
    const onGroupClosed = vi.fn();
    const m = mount({ onGroupOpened, onGroupClosed, grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true } });
    act(() => m.engine.setGrouping({ columns: ['name'], expandedGroups: {} }));
    expect(onGroupOpened).not.toHaveBeenCalled();
    expect(onGroupClosed).not.toHaveBeenCalled();
  });
});

describe('cell positions', () => {
  const place = (m: { container: HTMLElement }, box: { left: number; top: number; width: number }) => {
    const el = q(m.container, '.cg-viewport') as HTMLElement;
    el.getBoundingClientRect = () => new DOMRect(box.left, box.top, box.width, 400);
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: box.width });
    return el;
  };

  it('finds the box of a cell by row id or by index, drawn or not', () => {
    const m = mount();
    place(m, { left: 100, top: 50, width: 400 });
    // Row id 3 is index 2, and team is the second column, after name at 120px
    const box = m.api.getCellRect({ rowId: 3, colKey: 'team' });
    expect([box?.x, box?.y, box?.width, box?.height]).toEqual([220, 122, 100, 36]);
    expect(m.api.getCellRect({ rowIndex: 2, colKey: 'team' })).toEqual(box);
    // Row index 28 is far below the rows that are drawn
    expect(cell(m, 28, 0)).toBeNull();
    expect(m.api.getCellRect({ rowIndex: 28, colKey: 'name' })?.y).toBe(50 + 28 * 36);
    expect(m.api.getCellRect({ rowId: 999, colKey: 'name' })).toBeNull();
    expect(m.api.getCellRect({ rowId: 1, colKey: 'nope' })).toBeNull();
  });

  it('finds the cell under a point, following the scroll', () => {
    const m = mount();
    const el = place(m, { left: 100, top: 50, width: 400 });
    expect(m.api.getCellAtPoint(230, 130)).toEqual({ rowId: 3, colKey: 'team', rowIndex: 2, colIndex: 1 });
    // Left of, above and below the grid, and past the last column
    expect(m.api.getCellAtPoint(90, 130)).toBeNull();
    expect(m.api.getCellAtPoint(230, 40)).toBeNull();
    expect(m.api.getCellAtPoint(480, 130)).toBeNull();
    el.scrollTop = 900;
    expect(m.api.getCellAtPoint(230, 60)).toEqual({ rowId: 26, colKey: 'team', rowIndex: 25, colIndex: 1 });
    expect(m.api.getCellRect({ rowIndex: 25, colKey: 'team' })?.y).toBe(50);
  });

  it('has no cell in a detail row or a full-width row', () => {
    const m = mount({
      rows: ROWS.slice(0, 4),
      isFullWidthRow: (r) => r.id === 2,
      renderFullWidthRow: () => <div>full</div>,
    });
    place(m, { left: 0, top: 0, width: 400 });
    expect(m.api.getCellRect({ rowId: 2, colKey: 'name' })).toBeNull();
    expect(m.api.getCellAtPoint(10, 40)).toBeNull();
    expect(m.api.getCellAtPoint(10, 80)?.rowId).toBe(3);
  });

  it('follows a row the user resized', () => {
    const m = mount();
    place(m, { left: 0, top: 0, width: 400 });
    act(() => {
      m.engine.setRowHeight(2, 100);
    });
    expect(m.api.getCellRect({ rowId: 2, colKey: 'name' })?.height).toBe(100);
    expect(m.api.getCellRect({ rowId: 3, colKey: 'name' })?.y).toBe(136);
    expect(m.api.getCellAtPoint(10, 120)?.rowId).toBe(2);
  });

  it('returns a point past the last row as null', () => {
    const m = mount({ rows: ROWS.slice(0, 2) });
    place(m, { left: 0, top: 0, width: 400 });
    expect(m.api.getCellAtPoint(10, 10)?.rowIndex).toBe(0);
    expect(m.api.getCellAtPoint(10, 200)).toBeNull();
  });

  it('counts from the right in right to left, and keeps pinned columns in place', () => {
    const m = mount({ dir: 'rtl' });
    place(m, { left: 100, top: 0, width: 400 });
    // The first column is at the right edge
    expect(m.api.getCellRect({ rowIndex: 0, colKey: 'name' })?.x).toBe(380);
    expect(m.api.getCellAtPoint(450, 10)?.colKey).toBe('name');
    expect(m.api.getCellAtPoint(300, 10)?.colKey).toBe('team');
  });

  it('puts a column pinned right at the end edge when the columns are wider than the grid', () => {
    const m = mount();
    act(() => m.engine.setColumnPinned('name', 'right'));
    const el = place(m, { left: 0, top: 0, width: 200 });
    // Columns are team 100, qty 100, name 120. Name stays at the end edge: 200 - 120.
    expect(m.api.getCellRect({ rowIndex: 0, colKey: 'name' })?.x).toBe(80);
    el.scrollLeft = 0;
    expect(m.api.getCellAtPoint(150, 10)?.colKey).toBe('name');
    expect(m.api.getCellAtPoint(30, 10)?.colKey).toBe('team');
  });
});
