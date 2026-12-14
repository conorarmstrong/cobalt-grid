import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { attachColumnDragActions } from '../gestures/column-drag-actions.js';
import { COLUMN_DRAG_MIME } from '../gestures/column-reorder.js';
import { buildMarks, createStore } from '../selection-tools.js';
import { createFindController } from '../find-controller.js';

type Rec = Record<string, unknown>;

const stops: Array<() => void> = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
  document.body.innerHTML = '';
});

function drag(escape: boolean, steps: Array<[string, Record<string, unknown>?]> = []) {
  const engine = new GridEngine<Rec>({
    columns: [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
    ],
    rows: [{ id: 1, a: 1, b: 2 }],
  });
  const root = document.createElement('div');
  root.innerHTML = '<div class="cg-viewport"><div class="cg-header-cell" data-col-key="b"></div></div>';
  document.body.appendChild(root);
  root.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
  stops.push(attachColumnDragActions({ root, engine, dragToPin: false, dragToHide: true, rtl: false }));
  const head = root.querySelector('.cg-header-cell')!;
  const fire = (target: EventTarget, type: string, init: Record<string, unknown> = {}) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: { dropEffect: 'none', types: [COLUMN_DRAG_MIME] }, clientX: 900, clientY: 900, ...init });
    target.dispatchEvent(e);
  };
  fire(head, 'dragstart');
  for (const [type, init] of steps) fire(type === 'drop' || type === 'dragover' ? document.body : head, type, init);
  if (escape) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  fire(head, 'dragend');
  return engine.getState().hiddenColumns.has('b');
}

describe('dragging a header out of the grid', () => {
  it('hides the column when it is dropped outside', () => {
    expect(drag(false)).toBe(true);
  });

  it('keeps the column when the drag was cancelled with Escape', () => {
    expect(drag(true)).toBe(false);
  });
});

describe('a drag that no key event reaches', () => {
  const over: [string, Record<string, unknown>] = ['dragover', { dataTransfer: { dropEffect: 'none', types: [COLUMN_DRAG_MIME] } }];
  it('keeps the column when the page took it and no drop came', () => {
    expect(drag(false, [over])).toBe(false);
  });

  it('hides the column when the page took it and it was dropped', () => {
    expect(drag(false, [over, ['drop', {}]])).toBe(true);
  });

  it('hides the column when the drag left the window, where a cancel cannot be told from a drop', () => {
    expect(drag(false, [over, ['dragleave', { relatedTarget: null, clientX: 0, clientY: 50 }]])).toBe(true);
  });

  it('leaves a drag that the app already accepted to the app', () => {
    const engine = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }], rows: [{ id: 1, a: 1, b: 2 }] });
    const root = document.createElement('div');
    root.innerHTML = '<div class="cg-viewport"><div class="cg-header-cell" data-col-key="b"></div></div>';
    document.body.appendChild(root);
    root.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
    stops.push(attachColumnDragActions({ root, engine, dragToPin: false, dragToHide: true, rtl: false }));
    const zone = document.createElement('div');
    document.body.appendChild(zone);
    zone.addEventListener('dragover', (e) => e.preventDefault());
    const head = root.querySelector('.cg-header-cell')!;
    const fire = (t: EventTarget, type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { dataTransfer: { dropEffect: type === 'dragend' ? 'move' : 'none', types: [COLUMN_DRAG_MIME] }, clientX: 900, clientY: 900 });
      t.dispatchEvent(e);
    };
    fire(head, 'dragstart');
    fire(zone, 'dragover');
    fire(zone, 'drop');
    fire(head, 'dragend');
    expect(engine.getState().hiddenColumns.has('b')).toBe(false);
  });
});

describe('a header drag without dragToHide', () => {
  function setup(opts: { dragToHide: boolean; outside?: () => void }) {
    const engine = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }], rows: [{ id: 1, a: 1, b: 2 }] });
    const root = document.createElement('div');
    root.innerHTML = '<div class="cg-viewport"><div class="cg-header-cell" data-col-key="b"></div></div>';
    document.body.appendChild(root);
    root.getBoundingClientRect = () => new DOMRect(0, 0, 400, 300);
    stops.push(attachColumnDragActions({ root, engine, dragToPin: false, dragToHide: opts.dragToHide, rtl: false, hooks: { current: { onColumnDragOutside: opts.outside } } }));
    const head = root.querySelector('.cg-header-cell')!;
    const fire = (t: EventTarget, type: string, types: string[] = [COLUMN_DRAG_MIME], effect = 'none') => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { dataTransfer: { dropEffect: effect, types }, clientX: 900, clientY: 900 });
      t.dispatchEvent(e);
      return e;
    };
    return { head, fire };
  }

  it('does not report an Escape, which gives no key event, as a drop outside', () => {
    const outside = vi.fn();
    const { head, fire } = setup({ dragToHide: false, outside });
    fire(head, 'dragstart');
    fire(document.body, 'dragover');
    fire(head, 'dragend');
    expect(outside).not.toHaveBeenCalled();
  });

  it('reports a real drop outside', () => {
    const outside = vi.fn();
    const { head, fire } = setup({ dragToHide: false, outside });
    fire(head, 'dragstart');
    fire(document.body, 'dragover');
    fire(document.body, 'drop');
    fire(head, 'dragend');
    expect(outside).toHaveBeenCalledTimes(1);
  });

  it('leaves a drag of something else alone after a header drag whose end never came', () => {
    const { head, fire } = setup({ dragToHide: true });
    fire(head, 'dragstart');
    const over = fire(document.body, 'dragover', ['Files']);
    expect(over.defaultPrevented).toBe(false);
    const drop = fire(document.body, 'drop', ['Files']);
    expect(drop.defaultPrevented).toBe(false);
  });
});

describe('selection tools', () => {
  it('cancels a preview that a new one replaces', () => {
    const store = createStore(
      () => undefined,
      () => undefined,
      () => () => 'cancelled'
    );
    const cancelFirst = vi.fn();
    store.ask([], () => undefined, cancelFirst);
    const cancelSecond = vi.fn();
    store.ask([], () => undefined, cancelSecond);
    expect(cancelFirst).toHaveBeenCalledTimes(1);
    expect(cancelSecond).not.toHaveBeenCalled();
  });

  it('keeps a highlight colour that is a variable or a mix, and drops one that loads a file', () => {
    const state = { visibleRows: [{ id: 1 }], visibleColumns: [{ key: 'a' }] } as never;
    const colourOf = (color: string) =>
      buildMarks(state, [{ id: 'h', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }, color }], null, undefined)[0].color;
    expect(colourOf('var(--brand)')).toBe('var(--brand)');
    expect(colourOf('color-mix(in srgb, red 40%, white)')).toBe('color-mix(in srgb, red 40%, white)');
    expect(colourOf('#3366ff')).toBe('#3366ff');
    expect(colourOf('url(https://example.test/x)')).toBe('');
    expect(colourOf('color-mix(in srgb, url(https://example.test/x), white)')).toBe('');
    expect(colourOf('var(--a); } body { x: y')).toBe('');
  });
});

describe('find controller', () => {
  const make = () => {
    const engine = new GridEngine<Rec>({
      columns: [{ key: 'a', title: 'A' }],
      rows: Array.from({ length: 50 }, (_, i) => ({ id: i, a: `row ${i}` })),
    });
    const live = {
      enabled: true,
      engine,
      stateRef: { get current() { return engine.getState(); } },
      getValue: () => '',
      scrollToCell: () => undefined,
      focus: () => undefined,
    };
    return createFindController<Rec>(() => live);
  };

  it('settles a search that is waiting when the controller is disposed', async () => {
    const c = make();
    const pending = c.find('row');
    c.dispose();
    await expect(Promise.race([pending, new Promise((r) => setTimeout(() => r('hung'), 200))])).resolves.toBe(0);
  });

  it('opens on the key F of a layout that has no Latin f', () => {
    const c = make();
    const event = (init: Record<string, unknown>) => ({ key: 'f', code: 'KeyF', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, preventDefault: vi.fn(), ...init });
    expect(c.onKeyDown(event({ key: 'а' }))).toBe(true);
    expect(c.onKeyDown(event({}))).toBe(true);
    expect(c.onKeyDown(event({ key: 'u', code: 'KeyF' }))).toBe(false);
    expect(c.onKeyDown(event({ key: 'g', code: 'KeyG' }))).toBe(false);
  });

  it('does not mark the cells again when a data change was waiting as the bar closed', async () => {
    vi.useFakeTimers();
    try {
      const c = make();
      void c.find('row');
      await vi.advanceTimersByTimeAsync(50);
      const cancel = c.versionChanged();
      c.snapshot().closeFind();
      await vi.advanceTimersByTimeAsync(500);
      expect(c.snapshot().open).toBe(false);
      expect(c.snapshot().highlight).toBeNull();
      cancel();
      c.dispose();
    } finally {
      vi.useRealTimers();
    }
  });
});
