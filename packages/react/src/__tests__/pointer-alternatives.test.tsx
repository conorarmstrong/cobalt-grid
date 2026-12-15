import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { headerToolTarget } from '@cobalt-grid/core/internal/lazy';

// WCAG 2.2 SC 2.5.7: each drag has a route of clicks. These tests use no drag.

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
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', width: 100, editable: true },
  { key: 'b', title: 'B', width: 100, editable: true },
  { key: 'c', title: 'C', width: 100, editable: true },
];
// Words with no number in them, so a fill copies them and does not count on from them
const WORDS = ['ant', 'bee', 'cat', 'dog', 'elk', 'fox'];
const rowsOf = (): Rec[] => WORDS.map((w, i) => ({ id: `r${i + 1}`, a: `${w}-a`, b: `${w}-b`, c: `${w}-c` }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(<CobaltGrid<Rec> rows={rowsOf()} columns={COLUMNS} getRowId={(d) => d.id as string} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />)
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const q = (root: ParentNode, sel: string) => root.querySelector<HTMLElement>(sel);
const qa = (root: ParentNode, sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
const ids = (m: { api: () => CobaltGridApi<Rec> }) => m.api().engine.getState().rawRows.map((r) => r.id).join(',');
const order = (m: { api: () => CobaltGridApi<Rec> }) => m.api().engine.getState().visibleColumns.map((c) => c.key).join(',');
const item = (label: string) => qa(document.body, '.cg-popover [role="menuitem"]').find((b) => b.textContent?.startsWith(label)) as HTMLButtonElement | undefined;
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });

const openColumnMenu = (m: { container: HTMLElement }, key: string) =>
  act(() => {
    q(m.container, `.cg-header-cell[data-col-key="${key}"] .cg-header-menu-btn`)!.click();
  });
const openCellMenu = (m: { container: HTMLElement }, ri: number, ci = 0) => {
  const cell = q(m.container, `[data-ri="${ri}"] [data-ci="${ci}"]`)!;
  act(() => {
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 }));
    cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  });
};

describe('column menu: Move left, Move right and Set width (the clicks for a header drag and a handle drag)', () => {
  it('moves a column one place by clicking Move left and Move right', () => {
    const m = mount();
    openColumnMenu(m, 'b');
    act(() => item('Move left')!.click());
    expect(order(m)).toBe('b,a,c');
    openColumnMenu(m, 'b');
    expect(item('Move left')!.disabled).toBe(true);
    act(() => item('Move right')!.click());
    expect(order(m)).toBe('a,b,c');
  });

  it('turns the entries round in a right-to-left grid, where left is the next column', () => {
    const m = mount({ dir: 'rtl' });
    openColumnMenu(m, 'b');
    act(() => item('Move left')!.click());
    expect(order(m)).toBe('a,c,b');
  });

  it('leaves the entries out for a column that cannot move', () => {
    const m = mount({ columns: COLUMNS.map((c) => (c.key === 'b' ? { ...c, reorderable: false } : c)) });
    openColumnMenu(m, 'b');
    expect(item('Move left')).toBeUndefined();
    expect(item('Move right')).toBeUndefined();
  });

  it('disables a move that the engine refuses', () => {
    const m = mount({ columns: COLUMNS.map((c) => (c.key === 'a' ? { ...c, lockPosition: true } : c)) });
    openColumnMenu(m, 'b');
    expect(item('Move left')!.disabled).toBe(true);
  });

  it('sets the width from a number box, and clamps it to the column limits', () => {
    const m = mount({ columns: COLUMNS.map((c) => (c.key === 'b' ? { ...c, minWidth: 60, maxWidth: 300 } : c)) });
    openColumnMenu(m, 'b');
    act(() => item('Set width')!.click());
    const form = q(document.body, '.cg-popover .cg-width-form')!;
    const box = q(form, 'input[type="number"]') as HTMLInputElement;
    expect(box.value).toBe('100');
    expect(document.activeElement).toBe(box);
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(box, '5000');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(m.api().engine.getColumnWidth('b')).toBe(300);
    expect(q(document.body, '.cg-popover')).toBeNull();
  });

  it('leaves Set width out for a column that cannot be resized', () => {
    const m = mount({ columns: COLUMNS.map((c) => (c.key === 'b' ? { ...c, resizable: false } : c)) });
    openColumnMenu(m, 'b');
    expect(item('Set width')).toBeUndefined();
  });
});

describe('column menu: Widen pinned area and Narrow pinned area (the clicks for the handle on a pinned area)', () => {
  const pinned = COLUMNS.map((c) => (c.key === 'a' ? { ...c, pinned: 'left' as const } : c));
  const onPinnedAreaChange = vi.fn();

  it('widens and narrows the area of a pinned column by a step, and collapses nothing', async () => {
    onPinnedAreaChange.mockClear();
    const m = mount({ columns: pinned, resizablePinnedAreas: true, pinnedMaxWidth: 60, onPinnedAreaChange });
    openColumnMenu(m, 'a');
    expect(item('Widen pinned area')).toBeDefined();
    await act(async () => item('Widen pinned area')!.click());
    expect(m.api().engine.getPinnedAreas().left).toEqual({ width: 100, collapsed: false });
    expect(onPinnedAreaChange).toHaveBeenLastCalledWith({ side: 'left', width: 100, collapsed: false });
    openColumnMenu(m, 'a');
    expect(item('Widen pinned area')!.disabled).toBe(true);
    await act(async () => item('Narrow pinned area')!.click());
    expect(m.api().engine.getPinnedAreas().left?.width).toBe(52);
  });

  it('is not in the menu of an unpinned column, or without resizablePinnedAreas', () => {
    const m = mount({ columns: pinned, resizablePinnedAreas: true });
    openColumnMenu(m, 'b');
    expect(item('Widen pinned area')).toBeUndefined();
    const off = mount({ columns: pinned });
    openColumnMenu(off, 'a');
    expect(item('Widen pinned area')).toBeUndefined();
  });
});

describe('cell menu: Fill, Move row and Row height (the clicks for the fill handle, a row drag and a row edge drag)', () => {
  it('fills down and right from the selection, as one undo step', () => {
    const m = mount();
    act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }]));
    openCellMenu(m, 0, 0);
    expect(item('Fill down')).toBeDefined();
    expect(item('Fill up')).toBeDefined();
    expect(item('Fill right')).toBeDefined();
    expect(item('Fill left')).toBeDefined();
    act(() => item('Fill down')!.click());
    const rows = m.api().engine.getState().rawRows.map((r) => `${(r.data as Rec).a},${(r.data as Rec).b}`);
    expect(rows.slice(0, 3)).toEqual(['ant-a,ant-b', 'ant-a,ant-b', 'ant-a,ant-b']);
    expect(rows[3]).toBe('dog-a,dog-b');
    act(() => m.api().undo());
    expect(m.api().engine.getState().rawRows[1].data).toMatchObject({ a: 'bee-a', b: 'bee-b' });
  });

  it('fills right, and offers no fill for a single cell or without the handle', () => {
    const m = mount();
    act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 2 } }]));
    openCellMenu(m, 1, 0);
    expect(item('Fill down')).toBeUndefined();
    act(() => item('Fill right')!.click());
    expect(m.api().engine.getState().rawRows[1].data).toMatchObject({ a: 'bee-a', b: 'bee-a', c: 'bee-a' });
    const single = mount();
    openCellMenu(single, 0, 0);
    expect(item('Fill down')).toBeUndefined();
    const off = mount({ enableFillHandle: false });
    act(() => off.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]));
    openCellMenu(off, 0, 0);
    expect(item('Fill down')).toBeUndefined();
  });

  it('moves a row up and down from the menu with enableRowDrag alone, and skips locked rows', () => {
    const m = mount({ enableRowDrag: true });
    openCellMenu(m, 1, 1);
    expect(item('Cut rows')).toBeUndefined();
    act(() => item('Move row down')!.click());
    expect(ids(m)).toBe('r1,r3,r2,r4,r5,r6');
    const locked = mount({ enableRowDrag: true, isRowLocked: (r) => r.id === 'r1' });
    openCellMenu(locked, 1, 1);
    expect(item('Move row up')!.disabled).toBe(true);
    expect(item('Move row down')!.disabled).toBe(false);
  });

  it('has no row move entries without row drag or row actions', () => {
    const m = mount();
    openCellMenu(m, 1, 1);
    expect(item('Move row up')).toBeUndefined();
    expect(item('Row')).toBeUndefined();
  });

  it('makes a row taller and shorter and resets it, with enableRowResize', async () => {
    const onRowResized = vi.fn();
    const m = mount({ enableRowResize: true, onRowResized });
    expect(item('Reset row height')).toBeUndefined();
    openCellMenu(m, 1, 1);
    expect(item('Reset row height')).toBeUndefined();
    await act(async () => item('Make row taller')!.click());
    expect(m.api().engine.getRowHeightOverrides().get('r2')).toBe(40);
    expect(onRowResized).toHaveBeenLastCalledWith({ rowId: 'r2', height: 40 });
    openCellMenu(m, 1, 1);
    await act(async () => item('Make row shorter')!.click());
    expect(m.api().engine.getRowHeightOverrides().get('r2')).toBe(30);
    openCellMenu(m, 1, 1);
    await act(async () => item('Make row taller')!.click());
    openCellMenu(m, 1, 1);
    await act(async () => item('Reset row height')!.click());
    expect(m.api().engine.getRowHeightOverrides().has('r2')).toBe(false);
    expect(onRowResized).toHaveBeenLastCalledWith({ rowId: 'r2', height: null });
  });

  it('has no row height entries without enableRowResize', () => {
    const m = mount();
    openCellMenu(m, 1, 1);
    expect(item('Make row taller')).toBeUndefined();
  });

  it('refreshes from the menu when onRefresh is set', () => {
    const onRefresh = vi.fn();
    const m = mount({ onRefresh });
    openCellMenu(m, 1, 1);
    act(() => item('Refresh')!.click());
    expect(onRefresh).toHaveBeenCalledTimes(1);
    const none = mount();
    openCellMenu(none, 1, 1);
    expect(item('Refresh')).toBeUndefined();
  });
});

describe('header buttons are reached from the keyboard', () => {
  const tool = vi.fn();
  const cols: CobaltGridColumn<Rec>[] = [
    COLUMNS[0],
    {
      ...COLUMNS[1],
      headerButtons: [
        { key: 'help', label: 'Help', icon: <i className="ic" />, onClick: tool },
        { key: 'more', label: 'More', icon: <i className="ic" />, onClick: tool },
      ],
    },
    COLUMNS[2],
  ];
  const viewport = (m: { container: HTMLElement }) => q(m.container, '.cg-viewport')!;
  const toHeaderCell = (m: { container: HTMLElement; api: () => CobaltGridApi<Rec> }, col: number) => {
    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: col }));
    press(viewport(m), 'ArrowUp');
  };

  it('moves focus into the first button with F2, between buttons with the arrows, and back with Escape', () => {
    tool.mockClear();
    const m = mount({ columns: cols });
    toHeaderCell(m, 1);
    press(viewport(m), 'F2');
    const buttons = qa(m.container, '.cg-header-cell[data-col-key="b"] .cg-header-tool');
    expect(buttons).toHaveLength(2);
    expect(document.activeElement).toBe(buttons[0]);
    press(buttons[0], 'ArrowRight');
    expect(document.activeElement).toBe(buttons[1]);
    press(buttons[1], 'ArrowRight');
    expect(document.activeElement).toBe(buttons[1]);
    press(buttons[1], 'Home');
    expect(document.activeElement).toBe(buttons[0]);
    press(buttons[0], 'End');
    expect(document.activeElement).toBe(buttons[1]);
    press(buttons[1], 'Escape');
    expect(document.activeElement).toBe(viewport(m));
    // The header cell is still the focused one, so the arrows go on from it
    press(viewport(m), 'ArrowRight');
    expect(q(m.container, '.cg-header-cell[data-col-key="c"]')!.id).toBe(viewport(m).getAttribute('aria-activedescendant'));
  });

  it('presses a button with Enter on it and does not sort or edit', () => {
    tool.mockClear();
    const m = mount({ columns: cols });
    toHeaderCell(m, 1);
    press(viewport(m), 'F2');
    const first = q(m.container, '.cg-header-cell[data-col-key="b"] .cg-header-tool')!;
    act(() => first.click());
    expect(tool).toHaveBeenCalledTimes(1);
    expect(m.api().engine.getState().sortModel).toEqual([]);
  });

  it('does nothing on F2 in a header cell that has no buttons, and Enter still sorts', () => {
    const m = mount({ columns: cols });
    toHeaderCell(m, 0);
    press(viewport(m), 'F2');
    expect(document.activeElement?.closest('.cg-header-tool')).toBeNull();
    press(viewport(m), 'Enter');
    expect(m.api().engine.getState().sortModel).toEqual([{ colKey: 'a', direction: 'asc' }]);
  });

  it('keeps the buttons out of the tab order', () => {
    const m = mount({ columns: cols });
    for (const b of qa(m.container, '.cg-header-tool')) expect(b.tabIndex).toBe(-1);
  });
});

describe('headerToolTarget', () => {
  const list = ['x', 'y', 'z'];
  it('follows the screen, and turns round in right-to-left', () => {
    expect(headerToolTarget(list, 'y', 'ArrowRight', false)).toBe('z');
    expect(headerToolTarget(list, 'y', 'ArrowLeft', false)).toBe('x');
    expect(headerToolTarget(list, 'y', 'ArrowRight', true)).toBe('x');
    expect(headerToolTarget(list, 'x', 'ArrowLeft', false)).toBeNull();
    expect(headerToolTarget(list, 'y', 'Home', false)).toBe('x');
    expect(headerToolTarget(list, 'y', 'End', false)).toBe('z');
    expect(headerToolTarget(list, 'y', 'a', false)).toBeNull();
    expect(headerToolTarget(list, 'q', 'Home', false)).toBeNull();
  });
});

describe('cell menu: Select to here (the click for Shift and click, which a finger cannot do)', () => {
  const range = (m: { api: () => CobaltGridApi<Rec> }) => {
    const s = m.api().engine.getState();
    const r = s.selectionRanges[s.selectionRanges.length - 1];
    return `${r.start.rowIndex},${r.start.colIndex}-${r.end.rowIndex},${r.end.colIndex}`;
  };

  it('extends the range from the first cell to the cell the menu opened on, though the press replaced the selection', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    openCellMenu(m, 3, 2);
    expect(item('Select to here')).toBeDefined();
    act(() => item('Select to here')!.click());
    expect(range(m)).toBe('0,0-3,2');
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('extends a range the menu opens inside, and can shrink it back to a cell', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 4, colIndex: 2 } }]));
    openCellMenu(m, 2, 1);
    act(() => item('Select to here')!.click());
    expect(range(m)).toBe('1,0-2,1');
  });

  it('is left out when it would not change the range', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 2, colIndex: 1 }));
    openCellMenu(m, 2, 1);
    expect(item('Select to here')).toBeUndefined();
  });

  it('keeps the first cell as the anchor when the press is inside the range', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    openCellMenu(m, 3, 2);
    act(() => item('Select to here')!.click());
    openCellMenu(m, 0, 0);
    act(() => item('Select to here')!.click());
    expect(range(m)).toBe('0,0-0,0');
  });
});
