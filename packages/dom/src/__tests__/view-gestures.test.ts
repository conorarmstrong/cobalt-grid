import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { createGridView } from '../view.js';
import type { GestureRef, GestureSpec } from '../contracts/gesture.js';
import type { GridViewInput, SelectionMark } from '../contracts/view.js';
import { fillHandleGesture } from '../gestures/fill-handle.js';
import { rowDragGesture } from '../gestures/row-drag.js';
import { rowResizeGesture } from '../gestures/row-resize.js';
import { marksOfCell, selectionMarks } from '../features/selection-marks.js';
import { defaultViewOptions, fakeEngine, testEnv } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'team', title: 'Team', width: 100 },
];
const rows = (n: number): Rec[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i * 10, team: i % 2 ? 'B' : 'A' }));

const live: Array<() => void> = [];
afterEach(() => {
  for (const f of live.splice(0)) f();
  document.body.innerHTML = '';
});

function mount(opts: { options?: Parameters<typeof defaultViewOptions<Rec>>[0]; input?: Partial<GridViewInput<Rec>>; callbacks?: Partial<GridViewInput<Rec>['callbacks']> } = {}) {
  const engine = fakeEngine(rows(30), COLS);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const env = testEnv();
  const view = createGridView<Rec>(host, {
    engine,
    options: defaultViewOptions<Rec>({ initialSize: { width: 400, height: 200 }, ...opts.options }),
    listen: false,
    callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never, ...opts.callbacks },
    features: [],
    editors: [],
    gestures: [],
    keyHandlers: [],
    adoptCss: () => undefined,
    env,
    ...opts.input,
  });
  live.push(() => view.destroy());
  return { engine, host, view, env };
}

const cell = (host: HTMLElement, ri: number, ci: number) => host.querySelector<HTMLElement>(`.cg-row[data-ri="${ri}"] [data-ci="${ci}"]`)!;
const rowEl = (host: HTMLElement, ri: number) => host.querySelector<HTMLElement>(`.cg-row[data-ri="${ri}"]`)!;

function pointer(type: string, x: number, y: number, target?: Element, init: Record<string, unknown> = {}): PointerEvent {
  const e = new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, ...init });
  Object.defineProperty(e, 'pointerId', { value: 1 });
  Object.defineProperty(e, 'pointerType', { value: 'mouse' });
  if (target) Object.defineProperty(e, 'target', { value: target });
  return e as unknown as PointerEvent;
}

describe('selection marks', () => {
  const box = (over: Partial<SelectionMark> = {}): SelectionMark => ({ r0: 1, r1: 2, c0: 0, c1: 1, kind: 'h', color: '', label: '', ...over });

  it('puts the edges of a box on the cells that hold them', () => {
    const marks = [box({ label: 'Review' })];
    const first = marksOfCell(marks, 1, 0);
    expect(first).toHaveLength(1);
    expect(first[0].cls).toBe('cg-mark cg-mark-h cg-mark-top cg-mark-start');
    expect(first[0].children?.[0]).toMatchObject({ cls: 'cg-sr-only', text: 'Review' });
    expect(marksOfCell(marks, 2, 1)[0].cls).toBe('cg-mark cg-mark-h cg-mark-bottom cg-mark-end');
    expect(marksOfCell(marks, 1, 1)[0].children).toBeUndefined();
    expect(marksOfCell(marks, 0, 0)).toEqual([]);
    expect(marksOfCell(marks, 1, 2)).toEqual([]);
  });

  it('passes a colour as a custom property', () => {
    expect(marksOfCell([box({ color: '#f00' })], 1, 0)[0].style).toEqual({ '--cg-mark-color': '#f00' });
  });

  it('draws the boxes of the marks option, redraws them when it changes, and takes them off', () => {
    const { host, view } = mount({ input: { features: [selectionMarks<Rec>()] }, options: { marks: [box()] } });
    expect(host.querySelectorAll('.cg-mark-h')).toHaveLength(4);
    expect(cell(host, 1, 0).querySelector('.cg-mark')?.getAttribute('data-mark')).toBe('h');
    view.update({ options: defaultViewOptions<Rec>({ initialSize: { width: 400, height: 200 }, marks: [box({ r0: 3, r1: 3, c0: 2, c1: 2, kind: 'c' })] }) });
    expect(host.querySelectorAll('.cg-mark-h')).toHaveLength(0);
    expect(host.querySelectorAll('.cg-mark-c')).toHaveLength(1);
    view.update({ options: defaultViewOptions<Rec>({ initialSize: { width: 400, height: 200 }, marks: [] }) });
    expect(host.querySelector('.cg-mark')).toBeNull();
  });

  it('is not installed for a grid with no marks', () => {
    const { host } = mount({ input: { features: [selectionMarks<Rec>()] } });
    expect(host.querySelector('.cg-mark')).toBeNull();
  });
});

describe('row drag and row resize in the rows', () => {
  it('draws a handle in each row that can be dragged, and none in a row that cannot', () => {
    const { host } = mount({ options: { rowDrag: true, rowDraggable: (r: GridRow<Rec>) => r.id !== 2 } });
    const h0 = rowEl(host, 0).querySelector<HTMLElement>('.cg-drag-handle')!;
    expect(h0.getAttribute('draggable')).toBe('true');
    expect(h0.getAttribute('title')).toBe('dragRow');
    expect(h0.querySelector('svg.cg-icon')).not.toBeNull();
    const h1 = rowEl(host, 1).querySelector<HTMLElement>('.cg-cell-util')!;
    expect(h1.classList.contains('cg-drag-handle')).toBe(false);
    expect(h1.getAttribute('draggable')).toBe('false');
    expect(h1.hasAttribute('title')).toBe(false);
  });

  it('makes the row the handle when the whole row drags', () => {
    const { host } = mount({ options: { rowDrag: true, dragWholeRow: true } });
    expect(rowEl(host, 0).getAttribute('draggable')).toBe('true');
    expect(rowEl(host, 0).querySelector('.cg-drag-handle')?.getAttribute('draggable')).toBe('false');
  });

  it('marks the row a drag is over, and where a drop would land', () => {
    const { host, view } = mount({ options: { rowDrag: true, dragOverRowId: 2 } });
    expect(rowEl(host, 1).classList.contains('cg-row-drag-over')).toBe(true);
    view.update({ options: defaultViewOptions<Rec>({ initialSize: { width: 400, height: 200 }, rowDrag: true, dropMark: { id: 3, position: 'after' } }) });
    expect(rowEl(host, 1).classList.contains('cg-row-drag-over')).toBe(false);
    expect(rowEl(host, 2).classList.contains('cg-row-drop-after')).toBe(true);
  });

  it('draws the resize edge before the cells of each row, and takes it off', () => {
    const { host, view } = mount({ options: { rowResize: true } });
    const anchor = rowEl(host, 0).firstElementChild!;
    expect(anchor.className).toBe('cg-row-resize-anchor');
    expect(anchor.querySelector('.cg-row-resize')?.getAttribute('data-cg-part')).toBe('rowResizeEdge');
    expect(anchor.querySelector('.cg-row-resize')?.getAttribute('title')).toBe('resizeRow');
    view.update({ options: defaultViewOptions<Rec>({ initialSize: { width: 400, height: 200 } }) });
    expect(host.querySelector('.cg-row-resize-anchor')).toBeNull();
  });
});

describe('gestures through the view', () => {
  it('runs a fill from a press on the handle, and removes the move listeners afterwards', () => {
    const onFill = vi.fn();
    const { host, engine, view } = mount({ input: { gestures: [fillHandleGesture<Rec>()] }, options: { fillHandle: 'fill' }, callbacks: { onFill } });
    engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
    view.flush();
    const handle = host.querySelector<HTMLElement>('[data-cg-part="fillHandle"]')!;
    expect(handle).not.toBeNull();
    const remove = vi.spyOn(host, 'removeEventListener');
    expect(view.dispatch('pointerdown', pointer('pointerdown', 10, 80, handle))).toBe(true);
    const y = view.viewport().headerHeight + 36 * 3 + 10;
    host.dispatchEvent(pointer('pointermove', 10, y));
    host.dispatchEvent(pointer('pointerup', 10, y));
    expect(onFill).toHaveBeenCalledTimes(1);
    expect(onFill.mock.calls[0][1]).toMatchObject({ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 3, colIndex: 0 } });
    expect(remove.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['pointermove', 'pointerup', 'pointercancel']));
  });

  it('takes gestures an adapter adds after the view was made, and loads a reference when it is needed', async () => {
    const onRowResized = vi.fn();
    const { host, engine, view } = mount({ options: { rowResize: true }, callbacks: { onRowResized } });
    const edge = rowEl(host, 0).querySelector<HTMLElement>('.cg-row-resize')!;
    expect(view.dispatch('pointerdown', pointer('pointerdown', 5, 70, edge))).toBe(false);
    const load = vi.fn(() => Promise.resolve(rowResizeGesture<Rec>()));
    const ref: GestureRef<Rec> = { id: 'rowResize', part: 'gestures', needed: (o) => Boolean(o.rowResize), load };
    view.update({ gestures: [ref] });
    view.flush();
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(view.dispatch('pointerdown', pointer('pointerdown', 5, 70, edge))).toBe(true);
    host.dispatchEvent(pointer('pointerup', 5, 90));
    expect(engine.getRowHeightOverrides().get(1)).toBe(56);
  });

  it('sets a row height from a press on its edge', () => {
    const onRowResized = vi.fn();
    const { host, engine, view } = mount({ input: { gestures: [rowResizeGesture<Rec>()] }, options: { rowResize: true }, callbacks: { onRowResized } });
    const edge = rowEl(host, 0).querySelector<HTMLElement>('.cg-row-resize')!;
    expect(view.dispatch('pointerdown', pointer('pointerdown', 5, 70, edge))).toBe(true);
    host.dispatchEvent(pointer('pointerup', 5, 70 + 20));
    expect(engine.getRowHeightOverrides().get(1)).toBe(56);
    expect(onRowResized).toHaveBeenCalledWith({ rowId: 1, height: 56 });
    expect(rowEl(host, 0).style.height).toBe('56px');
  });

  it('hands a handle drag to the adapter through dispatch', () => {
    const rowDrag = { canDrag: () => true, start: vi.fn(), over: vi.fn(), drop: vi.fn(), end: vi.fn() };
    const { host, view } = mount({ input: { gestures: [rowDragGesture<Rec>()] }, options: { rowDrag: true }, callbacks: { rowDrag } });
    const handle = rowEl(host, 2).querySelector<HTMLElement>('.cg-drag-handle')!;
    const e = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'target', { value: handle });
    expect(view.dispatch('dragstart', e)).toBe(true);
    expect(rowDrag.start).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }), e);
  });

  it('loads a gesture reference when the grid needs it, and not before', async () => {
    const spec = fillHandleGesture<Rec>();
    const load = vi.fn(() => Promise.resolve(spec));
    let wanted = false;
    const ref: GestureRef<Rec> = { id: 'fillHandle', part: 'fill', needed: () => wanted, load };
    const { host, engine, view } = mount({ input: { gestures: [ref] }, options: { fillHandle: 'fill' } });
    engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
    view.flush();
    const handle = host.querySelector<HTMLElement>('[data-cg-part="fillHandle"]')!;
    expect(load).not.toHaveBeenCalled();
    expect(view.dispatch('pointerdown', pointer('pointerdown', 10, 80, handle))).toBe(false);
    wanted = true;
    view.invalidate(2);
    view.flush();
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    expect(view.dispatch('pointerdown', pointer('pointerdown', 10, 80, handle))).toBe(true);
  });

  it('cancels the gesture and takes its listeners off when the view is destroyed', () => {
    const cancel = vi.fn();
    const spec: GestureSpec<Rec> = { id: 'x', cssParts: [], priority: 1, pointerTypes: ['mouse'], start: () => ({ autoScroll: false, move: () => undefined, end: () => undefined, cancel }) };
    const { host, view } = mount({ input: { gestures: [spec] } });
    view.dispatch('pointerdown', pointer('pointerdown', 10, 60, cell(host, 0, 0)));
    const move = vi.spyOn(host, 'removeEventListener');
    view.destroy();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(move.mock.calls.map((c) => c[0])).toContain('pointermove');
  });
});
