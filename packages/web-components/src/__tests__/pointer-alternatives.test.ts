import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement, type RowOptions } from '../index';
import { editingPart, extrasPart, menuPart, rowExtrasPart, selectionPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

// WCAG 2.2 SC 2.5.7: each drag has a route of clicks. These tests use no drag.

defineCobaltGridElement();
await Promise.all([editingPart.load(), extrasPart.load(), menuPart.load(), rowExtrasPart.load(), selectionPart.load()]);

type Row = Record<string, unknown>;

const columns = (extra: Partial<ColumnDef<Row>> = {}): ColumnDef<Row>[] => [
  { key: 'a', title: 'A', width: 100, editable: true, ...extra },
  { key: 'b', title: 'B', width: 100, editable: true },
  { key: 'c', title: 'C', width: 100, editable: true },
];
// Words with no number in them, so a fill copies them and does not count on from them
const WORDS = ['ant', 'bee', 'cat', 'dog', 'elk', 'fox'];
const data = (): Row[] => WORDS.map((w, i) => ({ id: i + 1, a: `${w}-a`, b: `${w}-b`, c: `${w}-c` }));

function mount(attrs: string[] = [], opts: { cols?: ColumnDef<Row>[]; options?: RowOptions<Row> } = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = opts.cols ?? columns();
  el.rows = data();
  if (opts.options) el.rowOptions = opts.options;
  return el;
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}, on?: Element) =>
  (on ?? q(el, '.grid')).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...init }));
const order = (el: CobaltGridElement) => el.gridEngine.getState().visibleColumns.map((c) => c.key).join(',');
const ids = (el: CobaltGridElement) => el.gridEngine.getState().rawRows.map((r) => r.id).join(',');
const item = (el: CobaltGridElement, label: string) => qa(el, '.popover .mi').find((b) => b.textContent!.includes(label));
const openColumnMenu = (el: CobaltGridElement, key: string) => {
  qa(el, '[role="columnheader"]').find((h) => h.dataset.colKey === key)!.querySelector<HTMLElement>('[aria-haspopup="dialog"]')!.click();
  return q(el, '.popover');
};
const openCellMenu = async (el: CobaltGridElement, ri: number, ci = 0) => {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
  await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
};

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('element column menu: Move left, Move right and Set width', () => {
  it('moves a column one place by clicking, and leaves out a move that cannot be made', () => {
    const el = mount();
    openColumnMenu(el, 'b');
    expect(item(el, 'Move left')).toBeDefined();
    item(el, 'Move left')!.click();
    expect(order(el)).toBe('b,a,c');
    openColumnMenu(el, 'b');
    expect(item(el, 'Move left')).toBeUndefined();
    item(el, 'Move right')!.click();
    expect(order(el)).toBe('a,b,c');
  });

  it('leaves the entries out for a column that cannot move', () => {
    const el = mount([], { cols: columns({ reorderable: false }) });
    openColumnMenu(el, 'a');
    expect(item(el, 'Move left')).toBeUndefined();
    expect(item(el, 'Move right')).toBeUndefined();
  });

  it('turns the entries round in a right-to-left grid', () => {
    const el = mount();
    el.setAttribute('dir', 'rtl');
    openColumnMenu(el, 'b');
    item(el, 'Move left')!.click();
    expect(order(el)).toBe('a,c,b');
  });

  it('sets the width from a number box, within the column limits', () => {
    const el = mount([], { cols: columns({ minWidth: 60, maxWidth: 300 }) });
    openColumnMenu(el, 'a');
    item(el, 'Set width')!.click();
    const input = q(el, '.popover form input[type="number"]') as HTMLInputElement;
    expect(input.value).toBe('100');
    expect(input.getAttribute('min')).toBe('60');
    input.value = '5000';
    q(el, '.popover form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(el.gridEngine.getColumnWidth('a')).toBe(300);
    expect(q(el, '.popover')).toBeNull();
  });

  it('leaves Set width out for a column that cannot be resized', () => {
    const el = mount([], { cols: columns({ resizable: false }) });
    openColumnMenu(el, 'a');
    expect(item(el, 'Set width')).toBeUndefined();
  });
});

describe('element column menu: Widen pinned area and Narrow pinned area', () => {
  it('moves the edge of the area of a pinned column by a step, with resizable-pinned-areas', async () => {
    const el = mount(['resizable-pinned-areas'], { cols: columns({ pinned: 'left' }) });
    el.pinnedMaxWidth = 60;
    // The handles are drawn once the pinned areas code has loaded, and so the area has a size
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter').length).toBe(1));
    openColumnMenu(el, 'a');
    expect(item(el, 'Widen pinned area')).toBeDefined();
    item(el, 'Widen pinned area')!.click();
    await vi.waitFor(() => expect(el.gridEngine.getPinnedAreas().left).toEqual({ width: 100, collapsed: false }));
    openColumnMenu(el, 'a');
    expect(item(el, 'Widen pinned area')).toBeUndefined();
    item(el, 'Narrow pinned area')!.click();
    await vi.waitFor(() => expect(el.gridEngine.getPinnedAreas().left?.width).toBe(52));
  });

  it('is not in the menu of an unpinned column, or without the attribute', () => {
    const el = mount(['resizable-pinned-areas'], { cols: columns({ pinned: 'left' }) });
    openColumnMenu(el, 'b');
    expect(item(el, 'Widen pinned area')).toBeUndefined();
    const off = mount([], { cols: columns({ pinned: 'left' }) });
    openColumnMenu(off, 'a');
    expect(item(off, 'Widen pinned area')).toBeUndefined();
  });
});

describe('element cell menu: Fill, Move row, Row height and Refresh', () => {
  it('fills down and left from the selection, and offers none for one cell or with no-fill-handle', async () => {
    const el = mount(['context-menu', 'editable']);
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }]);
    await openCellMenu(el, 0, 0);
    for (const label of ['Fill down', 'Fill up', 'Fill right', 'Fill left']) expect(item(el, label)).toBeDefined();
    item(el, 'Fill down')!.click();
    expect(el.gridEngine.getState().rawRows.slice(0, 3).map((r) => `${(r.data as Row).a},${(r.data as Row).b}`)).toEqual(['ant-a,ant-b', 'ant-a,ant-b', 'ant-a,ant-b']);
    el.undo();
    expect(el.gridEngine.getState().rawRows[1].data).toMatchObject({ a: 'bee-a', b: 'bee-b' });
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 2 } }]);
    await openCellMenu(el, 1, 0);
    expect(item(el, 'Fill down')).toBeUndefined();
    item(el, 'Fill left')!.click();
    expect(el.gridEngine.getState().rawRows[1].data).toMatchObject({ a: 'bee-c', b: 'bee-c', c: 'bee-c' });

    const one = mount(['context-menu', 'editable']);
    await openCellMenu(one, 0, 0);
    expect(item(one, 'Fill down')).toBeUndefined();
    const off = mount(['context-menu', 'editable', 'no-fill-handle']);
    off.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
    await openCellMenu(off, 0, 0);
    expect(item(off, 'Fill down')).toBeUndefined();
  });

  it('moves a row with enableRowDrag alone, and skips a locked row', async () => {
    const el = mount(['context-menu'], { options: { enableRowDrag: true } });
    await openCellMenu(el, 1, 1);
    expect(item(el, 'Cut rows')).toBeUndefined();
    item(el, 'Move row down')!.click();
    expect(ids(el)).toBe('1,3,2,4,5,6');
    const locked = mount(['context-menu'], { options: { enableRowDrag: true, isRowLocked: (r) => r.id === 1 } });
    await openCellMenu(locked, 1, 1);
    expect(item(locked, 'Move row up')!.getAttribute('aria-disabled')).toBe('true');
    expect(item(locked, 'Move row down')!.getAttribute('aria-disabled')).toBeNull();
  });

  it('steps the active row from the keyboard with enableRowDrag alone', () => {
    const el = mount([], { options: { enableRowDrag: true } });
    el.gridEngine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    press(el, 'ArrowDown', { altKey: true, shiftKey: true }, q(el, S.viewport));
    expect(ids(el)).toBe('1,3,2,4,5,6');
  });

  it('has no row move entries without row drag or row actions', async () => {
    const el = mount(['context-menu']);
    await openCellMenu(el, 1, 1);
    expect(item(el, 'Move row up')).toBeUndefined();
  });

  it('makes a row taller and shorter and resets it, with row-resize', async () => {
    const el = mount(['context-menu', 'row-resize']);
    const resized: unknown[] = [];
    el.addEventListener('cobalt-row-resized', (e) => resized.push((e as CustomEvent).detail));
    await openCellMenu(el, 1, 1);
    expect(item(el, 'Reset row height')).toBeUndefined();
    const base = el.gridEngine.getVirtualizer().getRowHeight(1) - el.gridEngine.getRowSpacing();
    item(el, 'Make row taller')!.click();
    expect(el.gridEngine.getRowHeightOverrides().get(2)).toBe(base + 10);
    expect(resized.at(-1)).toEqual({ rowId: 2, height: base + 10 });
    await openCellMenu(el, 1, 1);
    item(el, 'Reset row height')!.click();
    expect(el.gridEngine.getRowHeightOverrides().has(2)).toBe(false);
    expect(resized.at(-1)).toEqual({ rowId: 2, height: null });
    const none = mount(['context-menu']);
    await openCellMenu(none, 1, 1);
    expect(item(none, 'Make row taller')).toBeUndefined();
  });

  it('refreshes from the menu with onRefresh or pull-to-refresh, and fires cobalt-refresh', async () => {
    const el = mount(['context-menu']);
    await openCellMenu(el, 1, 1);
    expect(item(el, 'Refresh')).toBeUndefined();
    const own = vi.fn();
    el.onRefresh = own;
    const seen = vi.fn();
    el.addEventListener('cobalt-refresh', seen);
    await openCellMenu(el, 1, 1);
    item(el, 'Refresh')!.click();
    expect(own).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledTimes(1);
    const attr = mount(['context-menu', 'pull-to-refresh']);
    const heard = vi.fn();
    attr.addEventListener('cobalt-refresh', heard);
    await openCellMenu(attr, 1, 1);
    item(attr, 'Refresh')!.click();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('element header buttons are reached from the keyboard', () => {
  const buttons = (tool: ReturnType<typeof vi.fn>) => [
    { key: 'help', label: 'Help', icon: '?', onClick: tool },
    { key: 'more', label: 'More', icon: '+', onClick: tool },
  ];
  const gridWith = async (tool: ReturnType<typeof vi.fn>) => {
    const el = mount([], { cols: [columns()[0], { ...columns()[1], headerButtons: buttons(tool) } as never, columns()[2]] });
    await vi.waitFor(() => expect(qa(el, '.cg-header-tool').length).toBe(2));
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 1 });
    // The header code loads on the first press. Pressing goes up through the row of floating filters to the header row.
    const onHeader = () => q(el, S.viewport).getAttribute('aria-activedescendant') === qa(el, '[role="columnheader"]').find((h) => h.dataset.colKey === 'b')?.id;
    await vi.waitFor(() => {
      press(el, 'ArrowUp', {}, q(el, S.viewport));
      expect(onHeader()).toBe(true);
    });
    return el;
  };

  it('moves focus into the first button with F2, between buttons with the arrows, and back with Escape', async () => {
    const tool = vi.fn();
    const el = await gridWith(tool);
    press(el, 'F2');
    const [first, second] = qa(el, '.cg-header-tool');
    expect(el.shadowRoot!.activeElement).toBe(first);
    press(el, 'ArrowRight', {}, first);
    expect(el.shadowRoot!.activeElement).toBe(second);
    press(el, 'Home', {}, second);
    expect(el.shadowRoot!.activeElement).toBe(first);
    press(el, 'End', {}, first);
    expect(el.shadowRoot!.activeElement).toBe(second);
    press(el, 'Escape', {}, second);
    expect(el.shadowRoot!.activeElement).toBe(q(el, S.viewport));
    // The header cell is still the focused one
    press(el, 'ArrowRight');
    expect(q(el, S.viewport).getAttribute('aria-activedescendant')).toBe(qa(el, '[role="columnheader"]').find((h) => h.dataset.colKey === 'c')!.id);
  });

  it('leaves Enter and Space on a button to the button, so the cells take neither', async () => {
    const tool = vi.fn();
    const el = await gridWith(tool);
    press(el, 'F2');
    const first = qa(el, '.cg-header-tool')[0];
    const before = el.gridEngine.getState().activeCell;
    for (const key of ['Enter', ' ']) {
      const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true });
      first.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
    }
    expect(el.gridEngine.getState().activeCell).toEqual(before);
    expect(el.gridEngine.getState().editingCell).toBeNull();
    first.click();
    expect(tool).toHaveBeenCalledTimes(1);
  });

  it('keeps the buttons out of the tab order, and F2 does nothing in a cell with none', async () => {
    const el = await gridWith(vi.fn());
    for (const b of qa(el, '.cg-header-tool')) expect(b.tabIndex).toBe(-1);
    press(el, 'ArrowLeft');
    press(el, 'F2');
    expect(el.shadowRoot!.activeElement?.closest('.cg-header-tool') ?? null).toBeNull();
  });
});

describe('element cell menu: Select to here', () => {
  const range = (el: CobaltGridElement) => {
    const s = el.gridEngine.getState();
    const r = s.selectionRanges[s.selectionRanges.length - 1];
    return `${r.start.rowIndex},${r.start.colIndex}-${r.end.rowIndex},${r.end.colIndex}`;
  };

  it('extends the range from the first cell to the cell the menu opened on, though opening it selects that cell', async () => {
    const el = mount(['context-menu']);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    await openCellMenu(el, 3, 2);
    expect(item(el, 'Select to here')).toBeDefined();
    item(el, 'Select to here')!.click();
    expect(range(el)).toBe('0,0-3,2');
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('extends a range the menu opens inside, and is left out when it would change nothing', async () => {
    const el = mount(['context-menu']);
    el.gridEngine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 4, colIndex: 2 } }]);
    await openCellMenu(el, 2, 1);
    item(el, 'Select to here')!.click();
    expect(range(el)).toBe('1,0-2,1');
    const one = mount(['context-menu']);
    one.gridEngine.setActiveCell({ rowIndex: 2, colIndex: 1 });
    await openCellMenu(one, 2, 1);
    expect(item(one, 'Select to here')).toBeUndefined();
  });
});
