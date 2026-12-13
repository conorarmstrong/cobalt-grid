import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { preload } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

interface Mounted {
  container: HTMLDivElement;
  api: CobaltGridApi<Rec>;
  rerender: (next: Partial<Props>) => void;
}

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const ROWS: Rec[] = [
  { id: 1, a: 'x', n: 10, when: '2026-03-01T10:30', big: 9007199254740993n, obj: { k: 1 } },
  { id: 2, a: 'y', n: 30, when: '2026-03-02T08:00', big: 9007199254740992n, obj: [1, 2] },
  { id: 3, a: 'z', n: 20, when: '2026-03-01T07:15', big: 5n, obj: null },
];
const COLS: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', width: 100 },
  { key: 'n', title: 'N', dataType: 'number', width: 100 },
];

function mount(props: Partial<Props> = {}): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current: Partial<Props> = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLS}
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
    get api() {
      return api as CobaltGridApi<Rec>;
    },
    rerender: (next) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E[] => Array.from(root.querySelectorAll<E>(sel));
const header = (m: Mounted, key: string) => q(m.container, `.cg-header-cell[data-col-key="${key}"]`) as HTMLElement;
const state = (m: Mounted) => m.api.engine.getState();
const click = (el: Element, init: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  });
const dblclick = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  });
const mouse = (target: EventTarget, type: string, clientX: number) =>
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
  });
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  });

describe('features', () => {
  it('turns off sorting, resizing and moving for every column', () => {
    const m = mount({ features: { sorting: false, resizing: false, moving: false } });
    click(header(m, 'a'));
    expect(state(m).sortModel).toEqual([]);
    expect(q(header(m, 'a'), '.cg-resize-handle')).toBeNull();
    expect(header(m, 'a').getAttribute('draggable')).toBe('false');
  });

  it('wins over a column that asks for the feature', () => {
    const m = mount({ columns: [{ key: 'a', title: 'A', width: 100, sortable: true }], features: { sorting: false } });
    click(header(m, 'a'));
    expect(state(m).sortModel).toEqual([]);
  });

  it('leaves everything on by default', () => {
    const m = mount({ features: {} });
    click(header(m, 'a'));
    expect(state(m).sortModel).toHaveLength(1);
    expect(q(header(m, 'a'), '.cg-resize-handle')).not.toBeNull();
    expect(q(header(m, 'a'), '.cg-header-menu-btn')).not.toBeNull();
  });

  it('menus off removes the column menu button', () => {
    const m = mount({ features: { menus: false } });
    expect(q(m.container, '.cg-header-menu-btn')).toBeNull();
  });

  it('columnMenu off removes only the column menu button', () => {
    const m = mount({ features: { columnMenu: false } });
    expect(q(m.container, '.cg-header-menu-btn')).toBeNull();
    expect(q(header(m, 'a'), '.cg-resize-handle')).not.toBeNull();
  });

  it('filtering off hides the floating filters and marks columns unfilterable', () => {
    const m = mount({ showFloatingFilters: true, features: { filtering: false } });
    expect(q(m.container, '.cg-floating-filter-row')).toBeNull();
    expect(state(m).columns.every((c) => c.filterable === false)).toBe(true);
  });

  it('charts off removes the chart button', () => {
    const on = mount();
    expect(q(on.container, '[aria-label="Chart"], .cg-btn[title="Chart"]') ?? on.container.textContent?.includes('Chart')).toBeTruthy();
    const off = mount({ features: { charts: false } });
    expect(off.container.textContent?.includes('Chart')).toBe(false);
  });
});

describe('columnResizeMode', () => {
  const drag = (m: Mounted, to: number) => {
    const handle = q(header(m, 'a'), '.cg-resize-handle') as HTMLElement;
    mouse(handle, 'mousedown', 100);
    mouse(window, 'mousemove', to);
  };

  it('live changes the width while dragging', async () => {
    const m = mount();
    drag(m, 140);
    await act(async () => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(state(m).columnWidths.a).toBe(140);
    expect(q(m.container, '.cg-resize-guide')).toBeNull();
    mouse(window, 'mouseup', 140);
  });

  it('onRelease draws a guide and sets the width on release', async () => {
    const m = mount({ columnResizeMode: 'onRelease' });
    drag(m, 140);
    await act(async () => new Promise((r) => requestAnimationFrame(() => r(null))));
    expect(q(m.container, '.cg-resize-guide')).not.toBeNull();
    expect(state(m).columnWidths.a).toBe(100);
    mouse(window, 'mouseup', 140);
    expect(state(m).columnWidths.a).toBe(140);
    expect(q(m.container, '.cg-resize-guide')).toBeNull();
  });

  it('keeps the guide inside the column limits', () => {
    const m = mount({ columnResizeMode: 'onRelease', columns: [{ key: 'a', title: 'A', width: 100, maxWidth: 120 }, COLS[1]] });
    drag(m, 400);
    const guide = q(m.container, '.cg-resize-guide') as HTMLElement;
    expect(parseFloat(guide.style.left)).toBeCloseTo(120, 0);
    mouse(window, 'mouseup', 400);
    expect(state(m).columnWidths.a).toBe(120);
  });
});

describe('rowSelectColumn and rowDragColumn', () => {
  it('sets the widths and moves the cells that follow', () => {
    const m = mount({ enableRowSelection: true, enableRowDrag: true, rowSelectColumn: { width: 60 }, rowDragColumn: { width: 40 }, columns: [{ ...COLS[0], pinned: 'left' }, COLS[1]] });
    const util = qa(m.container, '.cg-header-row .cg-cell-util');
    expect(util[0].style.width).toBe('40px');
    expect(util[1].style.width).toBe('60px');
    expect(util[1].style.insetInlineStart).toBe('40px');
    const first = qa(m.container, '.cg-header-row .cg-header-cell').find((e) => e.dataset.colKey === 'a') as HTMLElement;
    expect(first.style.insetInlineStart).toBe('100px');
  });

  it('keeps the default widths', () => {
    const m = mount({ enableRowSelection: true, enableRowDrag: true });
    const util = qa(m.container, '.cg-header-row .cg-cell-util');
    expect(util[0].style.width).toBe('30px');
    expect(util[1].style.width).toBe('38px');
  });

  it('draws the checkbox cell and the handle with your own render', () => {
    const m = mount({
      enableRowSelection: true,
      enableRowDrag: true,
      rowSelectColumn: {
        render: ({ row, selected, toggle }) => (
          <button className="my-pick" onClick={() => toggle()}>
            {String(row.id)}:{selected ? 'on' : 'off'}
          </button>
        ),
      },
      rowDragColumn: { render: ({ draggable, handle }) => <span className="my-grip">{draggable ? 'grab' : 'no'}{handle}</span> },
    });
    const picks = qa(m.container, '.my-pick');
    expect(picks[0].textContent).toBe('1:off');
    expect(q(m.container, '.my-grip')?.textContent).toBe('grab');
    click(picks[0]);
    expect(qa(m.container, '.my-pick')[0].textContent).toBe('1:on');
    expect(state(m).selectedRowIds.size).toBe(1);
  });

  it('places the columns at the end edge, after the right pinned columns', () => {
    const m = mount({
      enableRowSelection: true,
      enableRowDrag: true,
      rowSelectColumn: { width: 60, position: 'right' },
      rowDragColumn: { width: 40, position: 'right' },
      columns: [COLS[0], { ...COLS[1], pinned: 'right' }],
    });
    const util = qa(m.container, '.cg-header-row .cg-cell-util');
    // Checkbox column next to the columns, the handle at the very edge
    expect(util[0].style.insetInlineEnd).toBe('40px');
    expect(util[0].style.width).toBe('60px');
    expect(parseFloat(util[1].style.insetInlineEnd)).toBe(0);
    expect(util.every((e) => e.classList.contains('cg-pinned-right'))).toBe(true);
    const pinned = qa(m.container, '.cg-header-row .cg-header-cell').find((e) => e.dataset.colKey === 'n') as HTMLElement;
    expect(pinned.style.insetInlineEnd).toBe('100px');
    const row = q(m.container, '.cg-row[aria-rowindex]') as HTMLElement;
    expect(row.style.width).toBe('300px');
    // No room taken at the start edge
    const a = qa(m.container, '.cg-header-row .cg-header-cell').find((e) => e.dataset.colKey === 'a') as HTMLElement;
    expect(parseFloat(a.style.insetInlineStart)).toBe(0);
    expect(qa(m.container, '.cg-row .cg-cell-util.cg-pinned-right').length).toBeGreaterThan(0);
  });

  it('keeps one column at each edge and works in right-to-left', () => {
    const m = mount({ enableRowSelection: true, enableRowDrag: true, rowSelectColumn: { position: 'right' }, direction: 'rtl' });
    const header = qa(m.container, '.cg-header-row .cg-cell-util');
    const drag = header.find((e) => e.style.insetInlineStart !== '' && parseFloat(e.style.insetInlineStart) === 0);
    const select = header.find((e) => e.style.insetInlineEnd !== '' && parseFloat(e.style.insetInlineEnd) === 0);
    expect(drag).toBeTruthy();
    expect(select).toBeTruthy();
    expect(select?.querySelector('input.cg-checkbox')).not.toBeNull();
  });

  it('draws the select column header with renderHeader', () => {
    const m = mount({
      enableRowSelection: true,
      rowSelectColumn: {
        renderHeader: ({ allSelected, selectAll }) => (
          <button className="my-all" onClick={() => selectAll(!allSelected)}>
            {allSelected ? 'all' : 'some'}
          </button>
        ),
      },
    });
    const btn = () => q(m.container, '.my-all') as HTMLElement;
    expect(btn().textContent).toBe('some');
    expect(q(m.container, '.cg-header-row input.cg-checkbox')).toBeNull();
    click(btn());
    expect(state(m).selectedRowIds.size).toBe(3);
    expect(btn().textContent).toBe('all');
  });
});

describe('header icons and buttons', () => {
  it('draws an icon before the title', () => {
    const m = mount({ columns: [{ key: 'a', title: 'A', width: 100, headerIcon: <i className="my-icon" /> }, COLS[1]] });
    const cell = header(m, 'a');
    expect(q(cell, '.cg-header-icon .my-icon')).not.toBeNull();
    expect(q(header(m, 'n'), '.cg-header-icon')).toBeNull();
  });

  it('runs a tool button without sorting, and can hide it per column', () => {
    const onClick = vi.fn();
    const m = mount({
      columns: [
        { key: 'a', title: 'A', width: 100, headerButtons: [{ key: 'help', icon: '?', label: 'Help', onClick }] },
        { key: 'n', title: 'N', width: 100, headerButtons: [{ key: 'help', icon: '?', label: 'Help', onClick, hidden: () => true }] },
      ],
    });
    const btn = q(header(m, 'a'), '.cg-header-tool') as HTMLElement;
    expect(btn.getAttribute('aria-label')).toBe('Help: A');
    click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].column.key).toBe('a');
    expect(state(m).sortModel).toEqual([]);
    expect(q(header(m, 'n'), '.cg-header-tool')).toBeNull();
  });
});

describe('groupHeaders', () => {
  const GCOLS: CobaltGridColumn<Rec>[] = [
    { key: 'a', title: 'A', width: 100, groupHeader: 'Left' },
    { key: 'n', title: 'N', width: 100, groupHeader: 'Left' },
    { key: 'id', title: 'Id', width: 100 },
  ];
  const band = (m: Mounted) => q(m.container, '.cg-header-band:not(.cg-header-band-empty)') as HTMLElement;

  it('draws an icon, and reports a click and the right click', () => {
    const onClick = vi.fn();
    const onContextMenu = vi.fn();
    const m = mount({ columns: GCOLS, groupHeaders: { icon: (g) => <i className="my-g">{g.level}</i>, onClick, onContextMenu } });
    expect(q(band(m), '.cg-header-icon .my-g')?.textContent).toBe('0');
    click(band(m));
    expect(onClick.mock.calls[0][0]).toMatchObject({ name: 'Left', key: 'Left', level: 0, collapsible: true });
    // the click still closes the group
    expect(state(m).hiddenColumns.size).toBe(1);
    act(() => {
      band(m).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    expect(onContextMenu).toHaveBeenCalledTimes(1);
  });

  it('uses your own component and leaves its buttons alone', () => {
    const inner = vi.fn();
    const m = mount({
      columns: GCOLS,
      groupHeaders: { render: (g) => <button className="my-band" onClick={inner}>{g.name}{g.chevron}</button> },
    });
    expect(q(band(m), '.my-band')?.textContent).toBe('Left');
    click(q(band(m), '.my-band') as HTMLElement);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(state(m).hiddenColumns.size).toBe(0);
  });

  it('does not rename without rename on', () => {
    const m = mount({ columns: GCOLS });
    dblclick(band(m));
    expect(q(m.container, '.cg-header-rename')).toBeNull();
  });

  it('renames on double click and keeps the name', () => {
    const onRename = vi.fn();
    const m = mount({ columns: GCOLS, groupHeaders: { rename: true, onRename } });
    dblclick(band(m));
    const input = q<HTMLInputElement>(m.container, '.cg-header-rename') as HTMLInputElement;
    expect(input.value).toBe('Left');
    input.value = 'Mine';
    key(input, 'Enter');
    expect(band(m).textContent).toBe('Mine');
    expect(onRename).toHaveBeenCalledWith({ key: 'Left', level: 0, name: 'Mine', previousName: 'Left' });
    // an empty name brings the original back
    dblclick(band(m));
    const again = q<HTMLInputElement>(m.container, '.cg-header-rename') as HTMLInputElement;
    again.value = '  ';
    key(again, 'Enter');
    expect(band(m).textContent).toBe('Left');
  });

  it('Escape leaves the name as it was', () => {
    const onRename = vi.fn();
    const m = mount({ columns: GCOLS, groupHeaders: { rename: true, onRename } });
    dblclick(band(m));
    const input = q<HTMLInputElement>(m.container, '.cg-header-rename') as HTMLInputElement;
    input.value = 'Nope';
    key(input, 'Escape');
    expect(band(m).textContent).toBe('Left');
    expect(onRename).not.toHaveBeenCalled();
  });

  it('shows names you own, and F2 on a focused group header edits', () => {
    const m = mount({ columns: GCOLS, groupHeaders: { rename: true, names: { Left: 'Owned' } } });
    expect(band(m).textContent).toBe('Owned');
    const grid = q(m.container, '.cg-viewport') as HTMLElement;
    act(() => {
      (q(m.container, '.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    key(grid, 'ArrowUp');
    key(grid, 'ArrowUp');
    key(grid, 'F2');
    expect(q(m.container, '.cg-header-rename')).not.toBeNull();
  });
});

describe('longText', () => {
  const LONG = 'one two three four five six seven eight nine ten';
  const LCOLS: CobaltGridColumn<Rec>[] = [{ key: 'a', title: 'A', width: 100, longText: true, editable: true }, COLS[1]];

  it('opens a reader with the whole text and closes it', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: LCOLS, rows: [{ id: 1, a: LONG, n: 1 }] });
    const btn = q(m.container, '.cg-readmore-btn') as HTMLElement;
    expect(btn.getAttribute('aria-label')).toBe('Show all text: A');
    click(btn);
    await act(async () => {});
    const text = document.querySelector('.cg-reader-text') as HTMLElement;
    expect(text.textContent).toBe(LONG);
    expect(document.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('A');
    click(Array.from(document.querySelectorAll('.cg-reader button')).find((b) => b.textContent === 'Close') as HTMLElement);
    expect(document.querySelector('.cg-reader-text')).toBeNull();
  });

  it('Edit opens the large text pop-up editor', async () => {
    await act(async () => preload('menus', 'editors'));
    const m = mount({ columns: LCOLS, rows: [{ id: 1, a: LONG, n: 1 }] });
    click(q(m.container, '.cg-readmore-btn') as HTMLElement);
    await act(async () => {});
    click(Array.from(document.querySelectorAll('.cg-reader button')).find((b) => b.textContent === 'Edit') as HTMLElement);
    await act(async () => {});
    expect(state(m).editingCell).not.toBeNull();
    expect(document.querySelector('textarea.cg-editor-textarea')).not.toBeNull();
  });

  it('has no Edit button when the cell is read only', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: [{ key: 'a', title: 'A', width: 100, longText: true }], rows: [{ id: 1, a: LONG }] });
    click(q(m.container, '.cg-readmore-btn') as HTMLElement);
    await act(async () => {});
    expect(Array.from(document.querySelectorAll('.cg-reader button')).map((b) => b.textContent)).toEqual(['Close']);
  });

  it('Alt and Enter opens the reader from the keyboard', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: LCOLS, rows: [{ id: 1, a: LONG, n: 1 }] });
    act(() => m.api.engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    key(q(m.container, '.cg-viewport') as HTMLElement, 'Enter', { altKey: true });
    await act(async () => {});
    expect(document.querySelector('.cg-reader-text')?.textContent).toBe(LONG);
  });

  it('draws no button for other columns', () => {
    const m = mount({ columns: COLS });
    expect(q(m.container, '.cg-readmore-btn')).toBeNull();
  });
});
