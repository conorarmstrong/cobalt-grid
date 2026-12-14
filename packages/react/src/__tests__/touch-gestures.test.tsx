import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { touchPart } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom refuses the `view: window` the grid gives its synthetic mouse events, because the test global is not its Window
  const Real = globalThis.MouseEvent;
  globalThis.MouseEvent = class extends Real {
    constructor(type: string, init: MouseEventInit = {}) {
      super(type, { ...init, view: null });
    }
  } as typeof MouseEvent;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  vi.useRealTimers();
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  delete (document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint;
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
  { key: 'team', title: 'Team', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i, team: 't' }));

async function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />)
  );
  live.push({ root, container });
  await act(async () => {
    await touchPart.load();
  });
  const vp = container.querySelector('.cg-viewport') as HTMLElement;
  const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;
  vp.getBoundingClientRect = () => rect(0, 0, 400, 300);
  (container.querySelector('.cg-root') as HTMLElement).getBoundingClientRect = () => rect(0, 0, 400, 340);
  return { api: () => api as CobaltGridApi<Rec>, container, vp, rect };
}

function pointer(target: EventTarget, type: string, x: number, y: number) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 });
  act(() => void target.dispatchEvent(e));
}

const cellOf = (c: HTMLElement, ri: number, ci = 0) => c.querySelector<HTMLElement>(`.cg-body .cg-row[data-ri="${ri}"] [data-ci="${ci}"]`)!;

describe('swipe actions', () => {
  it('reveals buttons for the swipe direction and runs one', async () => {
    const onAction = vi.fn();
    const other = vi.fn();
    const g = await mount({
      swipeActions: {
        left: [
          { key: 'del', label: 'Delete', tone: 'danger', onAction },
          { key: 'hide', label: 'Hidden', visible: () => false, onAction: other },
        ],
        right: [{ key: 'star', label: 'Star', onAction: other }],
      },
    });
    expect(g.container.querySelector('.cg-root')!.classList.contains('cg-swipe-on')).toBe(true);
    const cell = cellOf(g.container, 2);
    pointer(cell, 'pointerdown', 300, 80);
    pointer(window, 'pointermove', 250, 82);
    pointer(window, 'pointermove', 150, 82);
    const panel = g.container.querySelector<HTMLElement>('.cg-swipe-actions')!;
    expect(panel.classList.contains('cg-swipe-left')).toBe(true);
    const buttons = panel.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.textContent).toBe('Delete');
    expect(buttons[0]!.classList.contains('cg-swipe-btn-danger')).toBe(true);
    pointer(window, 'pointerup', 150, 82);
    // Past 40 percent: it stays open at full width
    expect(g.container.querySelector('.cg-swipe-actions')).not.toBeNull();
    act(() => buttons[0]!.click());
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]![0]).toMatchObject({ rowIndex: 2, row: { id: 3 } });
    expect(g.container.querySelector('.cg-swipe-actions')).toBeNull();
    expect(other).not.toHaveBeenCalled();
  });

  it('closes when the swipe is short', async () => {
    const g = await mount({ swipeActions: { left: [{ key: 'a', label: 'A', onAction: vi.fn() }] } });
    pointer(cellOf(g.container, 1), 'pointerdown', 300, 50);
    pointer(window, 'pointermove', 285, 50);
    expect(g.container.querySelector('.cg-swipe-actions')).not.toBeNull();
    pointer(window, 'pointerup', 285, 50);
    expect(g.container.querySelector('.cg-swipe-actions')).toBeNull();
  });

  it('uses the other list for a swipe to the right, and closes on a press elsewhere', async () => {
    const g = await mount({ swipeActions: { right: [{ key: 's', label: 'Star', onAction: vi.fn() }] } });
    pointer(cellOf(g.container, 0), 'pointerdown', 100, 20);
    pointer(window, 'pointermove', 200, 20);
    pointer(window, 'pointerup', 260, 20);
    const panel = g.container.querySelector('.cg-swipe-actions')!;
    expect(panel.classList.contains('cg-swipe-right')).toBe(true);
    pointer(cellOf(g.container, 4), 'pointerdown', 50, 140);
    expect(g.container.querySelector('.cg-swipe-actions')).toBeNull();
  });

  it('does nothing without swipeActions', async () => {
    const g = await mount();
    pointer(cellOf(g.container, 1), 'pointerdown', 300, 50);
    pointer(window, 'pointermove', 100, 50);
    pointer(window, 'pointerup', 100, 50);
    expect(g.container.querySelector('.cg-swipe-actions')).toBeNull();
  });
});

describe('pull to refresh', () => {
  const touch = (target: EventTarget, type: string, y: number) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientX: 100, clientY: y }] });
    act(() => void target.dispatchEvent(e));
    return e;
  };

  it('refreshes after a long pull at the top and shows a busy mark until it settles', async () => {
    let finish!: () => void;
    const onRefresh = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const g = await mount({ onRefresh });
    touch(g.vp, 'touchstart', 10);
    const move = touch(g.vp, 'touchmove', 40);
    expect(move.defaultPrevented).toBe(true);
    expect(g.container.querySelector('.cg-pull-refresh')!.textContent).toBe('Pull to refresh');
    touch(g.vp, 'touchmove', 200);
    expect(g.container.querySelector('.cg-pull-refresh')!.textContent).toBe('Release to refresh');
    touch(g.vp, 'touchend', 200);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    const bar = g.container.querySelector('.cg-pull-refresh')!;
    expect(bar.textContent).toBe('Refreshing');
    expect(bar.getAttribute('aria-busy')).toBe('true');
    await act(async () => finish());
    expect(g.container.querySelector('.cg-pull-refresh')).toBeNull();
  });

  it('does not refresh on a short pull, or when the sheet is scrolled', async () => {
    const onRefresh = vi.fn();
    const g = await mount({ onRefresh });
    touch(g.vp, 'touchstart', 10);
    touch(g.vp, 'touchmove', 50);
    touch(g.vp, 'touchend', 50);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(g.container.querySelector('.cg-pull-refresh')).toBeNull();
    g.vp.scrollTop = 40;
    touch(g.vp, 'touchstart', 10);
    const move = touch(g.vp, 'touchmove', 300);
    touch(g.vp, 'touchend', 300);
    expect(move.defaultPrevented).toBe(false);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('stops showing the busy mark when a refresh never settles', async () => {
    const g = await mount({ onRefresh: () => new Promise<void>(() => undefined) });
    vi.useFakeTimers();
    touch(g.vp, 'touchstart', 10);
    touch(g.vp, 'touchmove', 40);
    touch(g.vp, 'touchmove', 200);
    touch(g.vp, 'touchend', 200);
    expect(g.container.querySelector('.cg-pull-refresh')!.textContent).toBe('Refreshing');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(g.container.querySelector('.cg-pull-refresh')).toBeNull();
  });

  it('survives a refresh that throws', async () => {
    const g = await mount({
      onRefresh: () => {
        throw new Error('no');
      },
    });
    touch(g.vp, 'touchstart', 10);
    touch(g.vp, 'touchmove', 300);
    touch(g.vp, 'touchend', 300);
    expect(g.container.querySelector('.cg-pull-refresh')).toBeNull();
  });
});

describe('row lift and header pin or hide', () => {
  it('holding a row with rowDragEntireRow lifts it, and a drop moves it', async () => {
    const g = await mount({ enableRowDrag: true, rowDragEntireRow: true });
    vi.useFakeTimers();
    const from = cellOf(g.container, 1);
    const to = cellOf(g.container, 4);
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [to];
    pointer(from, 'pointerdown', 50, 45);
    act(() => void vi.advanceTimersByTime(500));
    expect(document.querySelector('.cg-touch-ghost')).not.toBeNull();
    pointer(window, 'pointermove', 50, 130);
    pointer(window, 'pointerup', 50, 130);
    expect(document.querySelector('.cg-touch-ghost')).toBeNull();
    const ids = g.api().state.visibleRows.map((r) => r.id);
    expect(ids.indexOf(2)).toBe(4);
  });

  it('holding a row and letting go without moving still opens the menu', async () => {
    const onMenu = vi.fn();
    const g = await mount({ enableRowDrag: true, rowDragEntireRow: true });
    vi.useFakeTimers();
    const cell = cellOf(g.container, 1);
    cell.addEventListener('contextmenu', onMenu);
    pointer(cell, 'pointerdown', 50, 45);
    act(() => void vi.advanceTimersByTime(500));
    pointer(window, 'pointerup', 50, 45);
    expect(onMenu).toHaveBeenCalled();
    expect(g.api().state.visibleRows.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  const header = (c: HTMLElement, key: string) => {
    const el = c.querySelector<HTMLElement>(`.cg-header-cell[data-col-key="${key}"]`)!;
    const left = { name: 0, qty: 120, team: 220 }[key]!;
    el.getBoundingClientRect = () => ({ left, top: 0, width: 100, height: 30, right: left + 100, bottom: 30, x: left, y: 0, toJSON() {} }) as DOMRect;
    return el;
  };

  it('holding a header and dragging to the start edge pins it', async () => {
    const g = await mount({ dragToPin: true });
    vi.useFakeTimers();
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [];
    pointer(header(g.container, 'qty'), 'pointerdown', 180, 15);
    act(() => void vi.advanceTimersByTime(500));
    pointer(window, 'pointermove', 100, 15);
    pointer(window, 'pointermove', 12, 15);
    expect(g.container.querySelector('.cg-root')!.classList.contains('cg-drag-pin-start')).toBe(true);
    pointer(window, 'pointerup', 12, 15);
    expect(g.api().state.pinnedColumns.qty).toBe('left');
    expect(g.container.querySelector('.cg-root')!.classList.contains('cg-drag-pin-start')).toBe(false);
  });

  it('pins to the end edge, and not without dragToPin', async () => {
    const g = await mount({ dragToPin: true });
    vi.useFakeTimers();
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [];
    pointer(header(g.container, 'name'), 'pointerdown', 40, 15);
    act(() => void vi.advanceTimersByTime(500));
    pointer(window, 'pointermove', 200, 15);
    pointer(window, 'pointermove', 392, 15);
    pointer(window, 'pointerup', 392, 15);
    expect(g.api().state.pinnedColumns.name).toBe('right');
    vi.useRealTimers();
    const off = await mount({});
    vi.useFakeTimers();
    pointer(header(off.container, 'team'), 'pointerdown', 260, 15);
    act(() => void vi.advanceTimersByTime(500));
    pointer(window, 'pointermove', 380, 15);
    pointer(window, 'pointermove', 395, 15);
    pointer(window, 'pointerup', 395, 15);
    expect(off.api().state.pinnedColumns.team).toBeUndefined();
  });

  it('dropping a held header outside the grid hides it with dragToHide', async () => {
    const g = await mount({ dragToHide: true });
    vi.useFakeTimers();
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [];
    pointer(header(g.container, 'team'), 'pointerdown', 260, 15);
    act(() => void vi.advanceTimersByTime(500));
    pointer(window, 'pointermove', 260, 200);
    pointer(window, 'pointermove', 260, 600);
    pointer(window, 'pointerup', 260, 600);
    expect(g.api().state.visibleColumns.map((c) => c.key)).toEqual(['name', 'qty']);
  });
});

describe('swipe actions from the cell menu', () => {
  const openMenu = async (c: HTMLElement, ri: number, how: 'right' | 'key' = 'right') => {
    const cell = cellOf(c, ri);
    if (how === 'right') {
      act(() => {
        cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 }));
        cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
      });
    } else {
      act(() => {
        cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      });
      act(() => void c.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })));
    }
    await vi.waitFor(() => expect(document.querySelector('.cg-popover [role="menuitem"]')).not.toBeNull());
  };
  const items = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
  const parent = () => items().find((b) => b.textContent === 'Row actions')!;

  it('lists the actions of both sides in a Row actions group, with the danger tone, and runs one', async () => {
    const del = vi.fn();
    const g = await mount({
      swipeActions: {
        left: [{ key: 'del', label: 'Delete it', tone: 'danger', onAction: del }, { key: 'no', label: 'Hidden', visible: () => false }],
        right: [{ key: 'star', label: 'Star it' }],
      },
    });
    await openMenu(g.container, 2, 'key');
    act(() => parent().click());
    const labels = items().map((b) => b.textContent);
    expect(labels).toContain('Delete it');
    expect(labels).toContain('Star it');
    expect(labels).not.toContain('Hidden');
    const btn = items().find((b) => b.textContent === 'Delete it')!;
    expect(btn.classList.contains('cg-menu-item-danger')).toBe(true);
    act(() => btn.click());
    expect(del).toHaveBeenCalledTimes(1);
    expect(del.mock.calls[0]![0]).toMatchObject({ rowIndex: 2, row: { id: 3 } });
  });

  it('is not in the menu without swipeActions', async () => {
    const g = await mount();
    await openMenu(g.container, 1);
    expect(parent()).toBeUndefined();
  });
});
