import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CellRange, ColumnDef } from '@cobalt-grid/core';
import { createGestureHost, type GestureHost } from '../gestures/host.js';
import { edgeDepth, edgeSpeed, MAX_SPEED, scrollStep, signedSpeed } from '../gestures/auto-scroll.js';
import { fillHandleGesture } from '../gestures/fill-handle.js';
import { rangeDragGesture } from '../gestures/range-drag.js';
import { rowDragGesture } from '../gestures/row-drag.js';
import { rowResizeGesture } from '../gestures/row-resize.js';
import type { GestureSpec } from '../contracts/gesture.js';
import type { CellHit, GridViewCallbacks, ViewOptions } from '../contracts/view.js';
import { defaultViewOptions, fakeEngine, fakeView, testEnv } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', width: 100 },
  { key: 'b', title: 'B', width: 100 },
  { key: 'c', title: 'C', width: 100 },
  { key: 'd', title: 'D', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, a: i, b: i * 2, c: i * 3, d: i * 4 }));
const HEAD = 40;
const SIZE = { width: 400, height: 240 };

/** A pointer event for jsdom, which has no PointerEvent */
function pointer(type: string, x: number, y: number, init: Record<string, unknown> = {}, target?: Element): PointerEvent {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  Object.defineProperty(e, 'pointerType', { value: init.pointerType ?? 'mouse' });
  if (target) Object.defineProperty(e, 'target', { value: target });
  return e as unknown as PointerEvent;
}

const live: Array<() => void> = [];
afterEach(() => {
  for (const f of live.splice(0)) f();
  document.body.innerHTML = '';
});

function setup(specs: GestureSpec<Rec>[], extra: { options?: Partial<ViewOptions<Rec>>; callbacks?: Partial<GridViewCallbacks<Rec>> } = {}) {
  const engine = fakeEngine(ROWS, COLS);
  const env = testEnv();
  const view = fakeView<Rec>(engine, { rowHeight: 36, widths: [100, 100, 100, 100], width: SIZE.width, height: SIZE.height, headerHeight: HEAD });
  const root = view.dom.viewport;
  document.body.appendChild(root);
  root.getBoundingClientRect = () => new DOMRect(0, 0, SIZE.width, SIZE.height);
  const options = defaultViewOptions<Rec>({ fillHandle: 'fill', ...extra.options });
  const callbacks = { editDeps: () => ({}) as never, clipboard: () => ({}) as never, ...extra.callbacks } as GridViewCallbacks<Rec>;
  const host: GestureHost = createGestureHost<Rec>({ root, engine, view: () => view, options: () => options, callbacks: () => callbacks, specs: () => specs, raf: env.raf, caf: env.caf, now: env.now });
  live.push(() => host.destroy());
  /** The pointer is over this cell, as the view's own hit test finds it */
  const over = (ri: number, ci: number) => ({ x: ci * 100 + 50, y: HEAD + ri * 36 + 18 });
  const hitOf = (ri: number, ci: number, part: CellHit['part'] = 'cell'): CellHit => ({ ...view.pointToCell(over(ri, ci).x, over(ri, ci).y)!, part });
  const fire = (e: PointerEvent) => root.dispatchEvent(e);
  return { engine, env, view, root, host, over, hitOf, fire, options, callbacks };
}

describe('auto-scroll maths', () => {
  it('has no speed away from an edge and rises toward the top speed', () => {
    expect(edgeSpeed(0)).toBe(0);
    expect(edgeSpeed(-5)).toBe(0);
    expect(edgeSpeed(10)).toBeGreaterThan(edgeSpeed(5));
    expect(edgeSpeed(10000)).toBe(MAX_SPEED);
  });
  it('signs the depth by the edge it is near', () => {
    expect(edgeDepth(100, 0, 400)).toBe(0);
    expect(edgeDepth(10, 0, 400)).toBeLessThan(0);
    expect(edgeDepth(395, 0, 400)).toBeGreaterThan(0);
    expect(signedSpeed(-10)).toBeLessThan(0);
    expect(signedSpeed(10)).toBeGreaterThan(0);
  });
  it('scrolls both axes by the time a frame took, and less for a zoomed grid', () => {
    const area = { left: 0, right: 400, top: 40, bottom: 240 };
    expect(scrollStep(200, 140, area, 16)).toEqual({ dx: 0, dy: 0 });
    const down = scrollStep(200, 250, area, 100);
    expect(down.dy).toBeGreaterThan(0);
    expect(down.dx).toBe(0);
    expect(scrollStep(2, 140, area, 100).dx).toBeLessThan(0);
    expect(scrollStep(200, 250, area, 100, 2).dy).toBeCloseTo(scrollStep(200, 250, area, 100).dy / 2);
  });
});

describe('the gesture host', () => {
  it('gives a press to the specs in priority order and the first session wins', () => {
    const calls: string[] = [];
    const mk = (id: string, priority: number, take: boolean): GestureSpec<Rec> => ({
      id,
      cssParts: [],
      priority,
      pointerTypes: ['mouse'],
      start: () => {
        calls.push(id);
        return take ? { autoScroll: false, move: () => undefined, end: () => undefined, cancel: () => undefined } : null;
      },
    });
    const t = setup([mk('hi', 90, false), mk('mid', 50, true), mk('lo', 10, true)]);
    expect(t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0))).toBe(true);
    expect(calls).toEqual(['hi', 'mid']);
    expect(t.host.active()).toBe(true);
  });

  it('ends a gesture as cancelled when the element that holds the pointer loses it', () => {
    const cancel = vi.fn();
    const spec: GestureSpec<Rec> = { id: 'x', cssParts: [], priority: 1, pointerTypes: ['mouse'], start: () => ({ autoScroll: false, move: () => undefined, end: () => undefined, cancel }) };
    const t = setup([spec]);
    const cell = document.createElement('div');
    t.root.appendChild(cell);
    t.host.press(pointer('pointerdown', 50, 60, {}, cell), t.hitOf(0, 0));
    expect(t.host.active()).toBe(true);
    const lost = new Event('lostpointercapture');
    Object.defineProperty(lost, 'pointerId', { value: 1 });
    cell.dispatchEvent(lost);
    expect(t.host.active()).toBe(false);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('skips specs for another pointer type, and a press on a control inside a framework cell', () => {
    const start = vi.fn(() => null);
    const t = setup([{ id: 'x', cssParts: [], priority: 1, pointerTypes: ['mouse'], start }]);
    t.host.press(pointer('pointerdown', 50, 60, { pointerType: 'touch' }), t.hitOf(0, 0));
    expect(start).not.toHaveBeenCalled();
    const button = document.createElement('button');
    t.host.press(pointer('pointerdown', 50, 60, {}, button), { ...t.hitOf(0, 0), part: 'slotContent' });
    expect(start).not.toHaveBeenCalled();
  });

  it('does not say the press is taken when the session lets the adapter handle it', () => {
    const t = setup([rangeDragGesture<Rec>({ press: false })]);
    expect(t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0))).toBe(false);
    expect(t.host.active()).toBe(true);
  });

  it('does not grow a range from an old active cell when the app stopped the press', () => {
    const t = setup([rangeDragGesture<Rec>({ press: false })]);
    t.engine.setActiveCell({ rowIndex: 5, colIndex: 0 });
    const before = t.engine.getState().selectionRanges;
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    t.fire(pointer('pointermove', 250, 100));
    t.fire(pointer('pointerup', 250, 100));
    expect(t.engine.getState().selectionRanges).toEqual(before);
    // and when the app did select the pressed cell, the drag grows from it
    t.engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    t.fire(pointer('pointermove', 250, 100));
    t.fire(pointer('pointerup', 250, 100));
    expect(t.engine.getState().selectionRanges.length).toBeGreaterThan(0);
  });

  it('removes its listeners when the pointer is released, and on cancel and Escape', () => {
    const calls: string[] = [];
    const spec: GestureSpec<Rec> = {
      id: 'x',
      cssParts: [],
      priority: 1,
      pointerTypes: ['mouse'],
      start: () => ({ autoScroll: false, move: () => void calls.push('move'), end: () => void calls.push('end'), cancel: () => void calls.push('cancel') }),
    };
    const t = setup([spec]);
    const add = vi.spyOn(t.root, 'addEventListener');
    const remove = vi.spyOn(t.root, 'removeEventListener');
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    expect(add.mock.calls.map((c) => c[0]).sort()).toEqual(['pointercancel', 'pointermove', 'pointerup']);
    t.fire(pointer('pointermove', 60, 70));
    t.fire(pointer('pointerup', 60, 70));
    expect(calls).toEqual(['move', 'end']);
    expect(remove.mock.calls.map((c) => c[0]).sort()).toEqual(['pointercancel', 'pointermove', 'pointerup']);
    t.fire(pointer('pointermove', 80, 90));
    expect(calls).toEqual(['move', 'end']);
    expect(t.host.active()).toBe(false);

    calls.length = 0;
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    t.fire(pointer('pointercancel', 50, 60));
    expect(calls).toEqual(['cancel']);
    t.fire(pointer('pointerup', 50, 60));
    expect(calls).toEqual(['cancel']);

    calls.length = 0;
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(calls).toEqual(['cancel']);
    expect(t.host.active()).toBe(false);
  });

  it('cancels a gesture that is running when the host is destroyed', () => {
    const cancel = vi.fn();
    const t = setup([{ id: 'x', cssParts: [], priority: 1, pointerTypes: ['mouse'], start: () => ({ autoScroll: true, move: () => undefined, end: () => undefined, cancel }) }]);
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    t.host.destroy();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(t.host.active()).toBe(false);
  });

  it('captures the pointer and lets it go again', () => {
    const t = setup([rangeDragGesture<Rec>({ press: true })]);
    const set = vi.fn();
    const release = vi.fn();
    t.root.setPointerCapture = set;
    t.root.hasPointerCapture = () => true;
    t.root.releasePointerCapture = release;
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    expect(set).toHaveBeenCalledWith(1);
    t.fire(pointer('pointerup', 50, 60));
    expect(release).toHaveBeenCalledWith(1);
  });

  it('captures the pointer on the element that was pressed, so the click that follows reaches it', () => {
    const t = setup([rangeDragGesture<Rec>({ press: true })]);
    const edge = document.createElement('span');
    t.root.appendChild(edge);
    const set = vi.fn();
    const onRoot = vi.fn();
    edge.setPointerCapture = set;
    t.root.setPointerCapture = onRoot;
    const ev = pointer('pointerdown', 50, 60);
    Object.defineProperty(ev, 'target', { value: edge });
    t.host.press(ev, t.hitOf(0, 0));
    expect(set).toHaveBeenCalledWith(1);
    expect(onRoot).not.toHaveBeenCalled();
    t.fire(pointer('pointerup', 50, 60));
  });

  it('does not capture the pointer for a press the page handles too, so the click that follows reaches the cell', () => {
    const t = setup([rangeDragGesture<Rec>({ press: false })]);
    const set = vi.fn();
    t.root.setPointerCapture = set;
    t.engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    // The press goes on to the page's own handlers, and the gesture still follows the pointer, on the document
    expect(t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0))).toBe(false);
    expect(set).not.toHaveBeenCalled();
    t.root.ownerDocument.dispatchEvent(pointer('pointermove', 250, 60 + 36 * 2));
    expect(t.engine.getState().selectionRanges.at(-1)).toMatchObject({ end: { rowIndex: 2, colIndex: 2 } });
    t.root.ownerDocument.dispatchEvent(pointer('pointerup', 250, 60 + 36 * 2));
    expect(t.host.active()).toBe(false);
  });

  it('scrolls the body while the pointer is past the bottom edge, and stops when it comes back', () => {
    const t = setup([rangeDragGesture<Rec>({ press: true })]);
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    t.fire(pointer('pointermove', 50, 300));
    t.env.advance(50);
    t.env.tick();
    expect(t.view.calls.some((c) => c.startsWith('scrollBy('))).toBe(true);
    expect(t.view.scroll.top).toBeGreaterThan(0);
    const before = t.view.calls.length;
    t.fire(pointer('pointermove', 50, 120));
    t.env.advance(50);
    t.env.tick();
    t.env.advance(50);
    t.env.tick();
    expect(t.view.calls.slice(before).filter((c) => c.startsWith('scrollBy(')).length).toBeLessThanOrEqual(1);
  });
});

describe('range drag', () => {
  it('selects the pressed cell and grows the range with the pointer when it makes the press itself', () => {
    const t = setup([rangeDragGesture<Rec>({ press: true })]);
    expect(t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0))).toBe(true);
    expect(t.engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
    t.fire(pointer('pointermove', 250, 60 + 36 * 2));
    expect(t.engine.getState().selectionRanges.at(-1)).toMatchObject({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 2 } });
    t.fire(pointer('pointerup', 250, 60 + 36 * 2));
    expect(t.engine.getState().selectionRanges).toHaveLength(1);
  });

  it('extends from the active cell with shift and adds a range with ctrl', () => {
    const t = setup([rangeDragGesture<Rec>({ press: true })]);
    t.engine.setActiveCell({ rowIndex: 1, colIndex: 1 });
    const h = t.hitOf(3, 3);
    t.host.press(pointer('pointerdown', 350, 60 + 36 * 3, { shiftKey: true }), h);
    t.fire(pointer('pointerup', 350, 60 + 36 * 3));
    expect(t.engine.getState().selectionRanges.at(-1)).toMatchObject({ start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 3, colIndex: 3 } });
    t.host.press(pointer('pointerdown', 50, 60, { ctrlKey: true }), t.hitOf(0, 0));
    t.fire(pointer('pointerup', 50, 60));
    expect(t.engine.getState().selectionRanges).toHaveLength(2);
  });

  it('follows the pointer from the active cell when the adapter does the press', () => {
    const t = setup([rangeDragGesture<Rec>({ press: false })]);
    t.engine.setActiveCell({ rowIndex: 2, colIndex: 0 });
    t.host.press(pointer('pointerdown', 50, 60 + 72), t.hitOf(2, 0));
    t.fire(pointer('pointermove', 150, 60 + 36 * 4));
    expect(t.engine.getState().selectionRanges.at(-1)).toMatchObject({ start: { rowIndex: 2, colIndex: 0 }, end: { rowIndex: 4, colIndex: 1 } });
  });

  it('clamps a pointer past the body to the last cell, and ignores other buttons and zones', () => {
    const t = setup([rangeDragGesture<Rec>({ press: true })]);
    t.host.press(pointer('pointerdown', 50, 60), t.hitOf(0, 0));
    t.fire(pointer('pointermove', 900, 900));
    expect(t.engine.getState().selectionRanges.at(-1)?.end.colIndex).toBe(3);
    t.fire(pointer('pointerup', 900, 900));
    expect(t.host.press(pointer('pointerdown', 50, 60, { button: 2 }), t.hitOf(0, 0))).toBe(false);
    expect(t.host.press(pointer('pointerdown', 50, 60), { ...t.hitOf(0, 0), zone: 'pinnedTop' })).toBe(false);
  });
});

describe('fill handle', () => {
  const range = (r0: number, c0: number, r1: number, c1: number): CellRange => ({ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } });

  it('grows the selection down, and on release asks the adapter to fill from the old block', () => {
    const onFill = vi.fn();
    const t = setup([fillHandleGesture<Rec>()], { callbacks: { onFill } });
    t.engine.setSelectionRanges([range(1, 1, 1, 2)]);
    expect(t.host.press(pointer('pointerdown', 150, 60 + 36), t.hitOf(1, 2, 'fillHandle'))).toBe(true);
    t.fire(pointer('pointermove', 250, 60 + 36 * 4));
    expect(t.engine.getState().selectionRanges).toMatchObject([range(1, 1, 4, 2)]);
    t.fire(pointer('pointerup', 250, 60 + 36 * 4));
    expect(onFill).toHaveBeenCalledTimes(1);
    expect(onFill.mock.calls[0][0]).toMatchObject(range(1, 1, 1, 2));
    expect(onFill.mock.calls[0][1]).toMatchObject(range(1, 1, 4, 2));
  });

  it('grows along the axis the pointer is further from, and revert puts the old selection back', () => {
    const onFill = vi.fn();
    const t = setup([fillHandleGesture<Rec>()], { callbacks: { onFill } });
    t.engine.setSelectionRanges([range(1, 0, 2, 0)]);
    t.host.press(pointer('pointerdown', 50, 100), t.hitOf(2, 0, 'fillHandle'));
    t.fire(pointer('pointermove', 350, 60 + 72));
    expect(t.engine.getState().selectionRanges).toMatchObject([range(1, 0, 2, 3)]);
    t.fire(pointer('pointerup', 350, 60 + 72));
    onFill.mock.calls[0][2]();
    expect(t.engine.getState().selectionRanges).toMatchObject([range(1, 0, 2, 0)]);
  });

  it('fills nothing when the pointer comes back to the source, and Escape restores the selection', () => {
    const onFill = vi.fn();
    const t = setup([fillHandleGesture<Rec>()], { callbacks: { onFill } });
    t.engine.setSelectionRanges([range(1, 1, 1, 1)]);
    t.host.press(pointer('pointerdown', 150, 100), t.hitOf(1, 1, 'fillHandle'));
    t.fire(pointer('pointermove', 150, 60 + 36 * 3));
    t.fire(pointer('pointermove', 150, 60 + 36));
    t.fire(pointer('pointerup', 150, 60 + 36));
    expect(onFill).not.toHaveBeenCalled();
    t.host.press(pointer('pointerdown', 150, 100), t.hitOf(1, 1, 'fillHandle'));
    t.fire(pointer('pointermove', 150, 60 + 36 * 3));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(t.engine.getState().selectionRanges).toMatchObject([range(1, 1, 1, 1)]);
    expect(onFill).not.toHaveBeenCalled();
  });

  it('does nothing when the grid has no fill handle, and a range handle grows the range and fills nothing', () => {
    const onFill = vi.fn();
    const off = setup([fillHandleGesture<Rec>()], { options: { fillHandle: false }, callbacks: { onFill } });
    off.engine.setSelectionRanges([range(1, 1, 1, 1)]);
    expect(off.host.press(pointer('pointerdown', 150, 100), off.hitOf(1, 1, 'fillHandle'))).toBe(false);
    off.host.destroy();
    const t = setup([fillHandleGesture<Rec>()], { options: { fillHandle: 'range' }, callbacks: { onFill } });
    t.engine.setActiveCell({ rowIndex: 1, colIndex: 1 });
    t.host.press(pointer('pointerdown', 150, 100), t.hitOf(1, 1, 'fillHandle'));
    t.fire(pointer('pointermove', 250, 60 + 36 * 3));
    t.fire(pointer('pointerup', 250, 60 + 36 * 3));
    expect(t.engine.getState().selectionRanges.at(-1)).toMatchObject({ end: { rowIndex: 3, colIndex: 2 } });
    expect(onFill).not.toHaveBeenCalled();
  });
});

describe('row resize', () => {
  const rowEl = (t: ReturnType<typeof setup>) => t.hitOf(1, 0, 'rowResizeEdge').rowEl;

  it('follows the pointer and sets the height on release', () => {
    const onRowResized = vi.fn();
    const t = setup([rowResizeGesture<Rec>()], { callbacks: { onRowResized } });
    const el = rowEl(t);
    expect(t.host.press(pointer('pointerdown', 50, 100), t.hitOf(1, 0, 'rowResizeEdge'))).toBe(true);
    t.fire(pointer('pointermove', 50, 100 + 24));
    expect(el.style.height).toBe('60px');
    t.fire(pointer('pointerup', 50, 100 + 24));
    expect(t.engine.getRowHeightOverrides().get(2)).toBe(60);
    expect(onRowResized).toHaveBeenCalledWith({ rowId: 2, height: 60 });
  });

  it('keeps a height within the limits', () => {
    const t = setup([rowResizeGesture<Rec>()]);
    t.host.press(pointer('pointerdown', 50, 100), t.hitOf(1, 0, 'rowResizeEdge'));
    t.fire(pointer('pointerup', 50, 100 - 500));
    expect(t.engine.getRowHeightOverrides().get(2)).toBe(16);
    t.host.press(pointer('pointerdown', 50, 100), { ...t.hitOf(1, 0, 'rowResizeEdge'), ri: 1, rowId: 2 });
    t.fire(pointer('pointerup', 50, 100 + 5000));
    expect(t.engine.getRowHeightOverrides().get(2)).toBe(800);
  });

  it('puts the row back when the drag is cancelled', () => {
    const onRowResized = vi.fn();
    const t = setup([rowResizeGesture<Rec>()], { callbacks: { onRowResized } });
    const el = rowEl(t);
    el.style.height = '36px';
    t.host.press(pointer('pointerdown', 50, 100), t.hitOf(1, 0, 'rowResizeEdge'));
    t.fire(pointer('pointermove', 50, 140));
    expect(el.style.height).not.toBe('36px');
    t.fire(pointer('pointercancel', 50, 140));
    expect(el.style.height).toBe('36px');
    expect(t.engine.getRowHeightOverrides().size).toBe(0);
    expect(onRowResized).not.toHaveBeenCalled();
  });

  it('only starts on the edge and with the primary button', () => {
    const t = setup([rowResizeGesture<Rec>()]);
    expect(t.host.press(pointer('pointerdown', 50, 100), t.hitOf(1, 0))).toBe(false);
    expect(t.host.press(pointer('pointerdown', 50, 100, { button: 2 }), t.hitOf(1, 0, 'rowResizeEdge'))).toBe(false);
  });
});

describe('row drag', () => {
  const dragEvent = (type: string, target: Element): DragEvent => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: target });
    return e as unknown as DragEvent;
  };
  const handle = () => {
    const el = document.createElement('div');
    el.className = 'cg-cell cg-drag-handle';
    return el;
  };

  it('hands a drag that starts on a handle to the adapter, and tells it when the drag ends', () => {
    const h = { canDrag: vi.fn(() => true), start: vi.fn(), over: vi.fn(), drop: vi.fn(), end: vi.fn() };
    const t = setup([rowDragGesture<Rec>()], { callbacks: { rowDrag: h } });
    const e = dragEvent('dragstart', handle());
    expect(t.host.dragStart(e, t.hitOf(2, 0))).toBe(true);
    expect(h.start).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }), e);
    t.root.dispatchEvent(new Event('dragend'));
    expect(h.end).toHaveBeenCalledTimes(1);
    t.root.dispatchEvent(new Event('dragend'));
    expect(h.end).toHaveBeenCalledTimes(1);
  });

  it('hears the end of a drag on the document, once, even when a drag started before the last one ended', () => {
    const h = { canDrag: vi.fn(() => true), start: vi.fn(), over: vi.fn(), drop: vi.fn(), end: vi.fn() };
    const t = setup([rowDragGesture<Rec>()], { callbacks: { rowDrag: h } });
    t.host.dragStart(dragEvent('dragstart', handle()), t.hitOf(2, 0));
    t.host.dragStart(dragEvent('dragstart', handle()), t.hitOf(3, 0));
    document.dispatchEvent(new Event('dragend'));
    expect(h.end).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('dragend'));
    expect(h.end).toHaveBeenCalledTimes(1);
  });

  it('leaves a drag that starts elsewhere, a row that may not move, and a grid with no row drag', () => {
    const h = { canDrag: vi.fn(() => false), start: vi.fn(), over: vi.fn(), drop: vi.fn(), end: vi.fn() };
    const t = setup([rowDragGesture<Rec>()], { callbacks: { rowDrag: h } });
    expect(t.host.dragStart(dragEvent('dragstart', document.createElement('span')), t.hitOf(0, 0))).toBe(false);
    expect(t.host.dragStart(dragEvent('dragstart', handle()), t.hitOf(0, 0))).toBe(false);
    expect(h.start).not.toHaveBeenCalled();
    const none = setup([rowDragGesture<Rec>()]);
    expect(none.host.dragStart(dragEvent('dragstart', handle()), none.hitOf(0, 0))).toBe(false);
  });

  it('starts from the row itself when the whole row is the handle', () => {
    const h = { canDrag: () => true, start: vi.fn(), over: vi.fn(), drop: vi.fn(), end: vi.fn() };
    const t = setup([rowDragGesture<Rec>()], { options: { dragWholeRow: true }, callbacks: { rowDrag: h } });
    const hit = t.hitOf(1, 0);
    hit.rowEl.setAttribute('draggable', 'true');
    expect(t.host.dragStart(dragEvent('dragstart', document.createElement('span')), hit)).toBe(true);
  });

  it('takes a drag over and a drop only when the adapter accepted them', () => {
    const accept = (e: DragEvent) => e.preventDefault();
    const h = { canDrag: () => true, start: vi.fn(), over: vi.fn(accept), drop: vi.fn(accept), end: vi.fn() };
    const t = setup([rowDragGesture<Rec>()], { callbacks: { rowDrag: h } });
    const over = dragEvent('dragover', document.createElement('div'));
    expect(t.host.dragOver(over, t.hitOf(0, 0))).toBe(true);
    expect(t.host.drop(dragEvent('drop', document.createElement('div')), t.hitOf(0, 0))).toBe(true);
    h.over.mockImplementation(() => undefined);
    expect(t.host.dragOver(dragEvent('dragover', document.createElement('div')), t.hitOf(0, 0))).toBe(false);
  });
});
