import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';
import { drainParts } from './drain-parts';

// Every test loads the element again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });

type Row = Record<string, unknown>;
let tag = 0;

beforeAll(() => {
  // jsdom refuses the `view: window` the touch code gives its synthetic mouse events, because the test global is not its Window
  const Real = globalThis.MouseEvent;
  globalThis.MouseEvent = class extends Real {
    constructor(type: string, init: MouseEventInit = {}) {
      super(type, { ...init, view: null });
    }
  } as typeof MouseEvent;
});

/** A part downloads on its own schedule, which is slower while other tests run */
const until = (fn: () => void) => vi.waitFor(fn, { timeout: 8000 });

const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;

/** New modules, so the touch code has not loaded, as on a page's first load. `coarse` makes the device report a finger. */
async function fresh(attrs: Record<string, string> = {}, coarse = false) {
  vi.resetModules();
  if (coarse) (globalThis as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: true });
  const lib = await import('../index');
  await import('@cobalt-grid/dom/late-all');
  const parts = await import('../parts');
  lastParts = parts;
  const name = `touch-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const el = document.createElement(name) as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 100 }];
  el.rows = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, a: i, b: `r${i}` }));
  const vp = el.shadowRoot!.querySelector(S.viewport) as HTMLElement;
  Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 400 });
  Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
  vp.getBoundingClientRect = () => rect(0, 0, 400, 300);
  const wrap = el.shadowRoot!.querySelector('.wrap') as HTMLElement;
  wrap.getBoundingClientRect = () => rect(0, 0, 400, 340);
  vp.dispatchEvent(new Event('scroll'));
  // The touch gate listens for the first finger once the selection module is in, so a pointer sent before then goes nowhere
  await parts.selectionPart.load();
  await new Promise((r) => setTimeout(r, 0));
  return { el, vp, wrap };
}

let lastParts: object | null = null;

afterEach(async () => {
  vi.useRealTimers();
  delete (globalThis as unknown as { matchMedia?: unknown }).matchMedia;
  document.body.innerHTML = '';
  await drainParts(lastParts);
});

function pointer(target: EventTarget, type: string, x: number, y: number, pointerType = 'touch') {
  const e = new Event(type, { bubbles: true, cancelable: true, composed: true });
  Object.assign(e, { pointerType, pointerId: 1, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 });
  target.dispatchEvent(e);
}

const cellOf = (el: Element, ri: number, ci = 0) => el.shadowRoot!.querySelector<HTMLElement>(`${S.body} .cg-row[data-ri="${ri}"] [data-ci="${ci}"]`)!;
const loaded = (wrap: HTMLElement) => wrap.classList.contains('cg-root');

describe('when the touch code loads', () => {
  it('stays out of a grid on a device with no touch screen', async () => {
    const { wrap } = await fresh();
    await new Promise((r) => setTimeout(r, 30));
    expect(loaded(wrap)).toBe(false);
  });

  it('loads on a device with a touch screen', async () => {
    const { wrap } = await fresh({}, true);
    await until(() => expect(loaded(wrap)).toBe(true));
  });

  it('loads with the first finger or pen, and not with the mouse', async () => {
    const { el, vp, wrap } = await fresh();
    pointer(cellOf(el, 0), 'pointerdown', 20, 40, 'mouse');
    await new Promise((r) => setTimeout(r, 30));
    expect(loaded(wrap)).toBe(false);
    pointer(vp, 'pointerdown', 20, 40, 'pen');
    await until(() => expect(loaded(wrap)).toBe(true));
  });

  it('loads when swipeActions or onRefresh is set, or the pull-to-refresh attribute is on', async () => {
    const a = await fresh();
    a.el.swipeActions = { left: [{ key: 'x', label: 'X' }] };
    await until(() => expect(a.wrap.classList.contains('cg-swipe-on')).toBe(true));
    a.el.swipeActions = undefined;
    expect(a.el.swipeActions).toBeUndefined();
    await until(() => expect(a.wrap.classList.contains('cg-swipe-on')).toBe(false));
    const b = await fresh();
    b.el.onRefresh = () => undefined;
    await until(() => expect(loaded(b.wrap)).toBe(true));
    const c = await fresh({ 'pull-to-refresh': '' });
    await until(() => expect(loaded(c.wrap)).toBe(true));
  });

  it('takes the gestures away when the element leaves the page', async () => {
    const { el, wrap } = await fresh({}, true);
    await until(() => expect(loaded(wrap)).toBe(true));
    el.remove();
    expect(loaded(wrap)).toBe(false);
  });
});

describe('swipe actions', () => {
  it('reveals the buttons of a swipe, runs the action and fires cobalt-swipe-action', async () => {
    const onAction = vi.fn();
    const { el, wrap } = await fresh();
    el.swipeActions = { left: [{ key: 'del', label: 'Delete', tone: 'danger', onAction }, { key: 'no', label: 'No', visible: () => false }], right: [{ key: 'star', label: 'Star' }] };
    await until(() => expect(wrap.classList.contains('cg-swipe-on')).toBe(true));
    const seen: Array<Record<string, unknown>> = [];
    el.addEventListener('cobalt-swipe-action', (e) => seen.push((e as CustomEvent).detail));
    pointer(cellOf(el, 2), 'pointerdown', 300, 80);
    pointer(window, 'pointermove', 250, 82);
    pointer(window, 'pointermove', 150, 82);
    const panel = el.shadowRoot!.querySelector<HTMLElement>('.cg-swipe-actions')!;
    expect(panel.classList.contains('cg-swipe-left')).toBe(true);
    const buttons = panel.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.classList.contains('cg-swipe-btn-danger')).toBe(true);
    pointer(window, 'pointerup', 150, 82);
    expect(el.shadowRoot!.querySelector('.cg-swipe-actions')).not.toBeNull();
    // A press on the button must not close the panel before the click
    pointer(buttons[0]!, 'pointerdown', 380, 80);
    buttons[0]!.click();
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]![0]).toMatchObject({ rowIndex: 2, row: { id: 3 } });
    expect(seen).toEqual([{ key: 'del', rowId: 3, row: { id: 3, a: 2, b: 'r2' }, rowIndex: 2 }]);
    expect(el.shadowRoot!.querySelector('.cg-swipe-actions')).toBeNull();
  });

  it('uses the right list for a swipe to the right, and closes on a press elsewhere', async () => {
    const { el, wrap } = await fresh();
    el.swipeActions = { right: [{ key: 's', label: 'Star' }] };
    await until(() => expect(wrap.classList.contains('cg-swipe-on')).toBe(true));
    pointer(cellOf(el, 0), 'pointerdown', 100, 20);
    pointer(window, 'pointermove', 200, 20);
    pointer(window, 'pointerup', 260, 20);
    expect(el.shadowRoot!.querySelector('.cg-swipe-actions')!.classList.contains('cg-swipe-right')).toBe(true);
    pointer(cellOf(el, 4), 'pointerdown', 50, 140);
    expect(el.shadowRoot!.querySelector('.cg-swipe-actions')).toBeNull();
  });

  it('closes a short swipe', async () => {
    const { el, wrap } = await fresh();
    el.swipeActions = { left: [{ key: 'a', label: 'A' }] };
    await until(() => expect(wrap.classList.contains('cg-swipe-on')).toBe(true));
    pointer(cellOf(el, 1), 'pointerdown', 300, 50);
    pointer(window, 'pointermove', 285, 50);
    pointer(window, 'pointerup', 285, 50);
    expect(el.shadowRoot!.querySelector('.cg-swipe-actions')).toBeNull();
  });
});

describe('pull to refresh', () => {
  const touch = (target: EventTarget, type: string, y: number) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientX: 100, clientY: y }] });
    target.dispatchEvent(e);
    return e;
  };

  it('calls onRefresh and fires cobalt-refresh, and the busy mark stays until both have settled', async () => {
    let finish!: () => void;
    const onRefresh = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const { el, vp } = await fresh();
    el.onRefresh = onRefresh;
    expect(el.onRefresh).toBe(onRefresh);
    let wait!: () => void;
    el.addEventListener('cobalt-refresh', (e) => (e as CustomEvent).detail.waitUntil(new Promise<void>((r) => (wait = r))));
    await until(() => expect(el.shadowRoot!.querySelector('.wrap')!.classList.contains('cg-root')).toBe(true));
    touch(vp, 'touchstart', 10);
    expect(touch(vp, 'touchmove', 40).defaultPrevented).toBe(true);
    expect(el.shadowRoot!.querySelector('.cg-pull-refresh')!.textContent).toBe('Pull to refresh');
    touch(vp, 'touchmove', 200);
    expect(el.shadowRoot!.querySelector('.cg-pull-refresh')!.textContent).toBe('Release to refresh');
    touch(vp, 'touchend', 200);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector('.cg-pull-refresh')!.getAttribute('aria-busy')).toBe('true');
    finish();
    await new Promise((r) => setTimeout(r, 10));
    expect(el.shadowRoot!.querySelector('.cg-pull-refresh')).not.toBeNull();
    wait();
    await until(() => expect(el.shadowRoot!.querySelector('.cg-pull-refresh')).toBeNull());
  });

  it('works from the attribute alone, and not on a short pull', async () => {
    const { el, vp } = await fresh({ 'pull-to-refresh': '' });
    const fired = vi.fn();
    el.addEventListener('cobalt-refresh', fired);
    await until(() => expect(el.shadowRoot!.querySelector('.wrap')!.classList.contains('cg-root')).toBe(true));
    touch(vp, 'touchstart', 10);
    touch(vp, 'touchmove', 50);
    touch(vp, 'touchend', 50);
    expect(fired).not.toHaveBeenCalled();
    touch(vp, 'touchstart', 10);
    touch(vp, 'touchmove', 300);
    touch(vp, 'touchend', 300);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('does nothing without the option', async () => {
    const { el, vp } = await fresh({}, true);
    await until(() => expect(el.shadowRoot!.querySelector('.wrap')!.classList.contains('cg-root')).toBe(true));
    touch(vp, 'touchstart', 10);
    expect(touch(vp, 'touchmove', 300).defaultPrevented).toBe(false);
    expect(el.shadowRoot!.querySelector('.cg-pull-refresh')).toBeNull();
  });
});

describe('long press and the selection handles', () => {
  it('a long press on a cell sends the context menu event for it', async () => {
    const { el, wrap } = await fresh({}, true);
    await until(() => expect(loaded(wrap)).toBe(true));
    vi.useFakeTimers();
    const cell = cellOf(el, 1);
    const menu = vi.fn();
    cell.addEventListener('contextmenu', menu);
    pointer(cell, 'pointerdown', 50, 45);
    vi.advanceTimersByTime(500);
    expect(menu).toHaveBeenCalledTimes(1);
    pointer(window, 'pointerup', 50, 45);
  });

  it('a short press does not', async () => {
    const { el, wrap } = await fresh({}, true);
    await until(() => expect(loaded(wrap)).toBe(true));
    vi.useFakeTimers();
    const cell = cellOf(el, 1);
    const menu = vi.fn();
    cell.addEventListener('contextmenu', menu);
    pointer(cell, 'pointerdown', 50, 45);
    vi.advanceTimersByTime(100);
    pointer(window, 'pointerup', 50, 45);
    vi.advanceTimersByTime(500);
    expect(menu).not.toHaveBeenCalled();
  });

  it('shows two handles on the selection after a touch, and takes them away for the mouse', async () => {
    const { el, wrap } = await fresh({}, true);
    await until(() => expect(loaded(wrap)).toBe(true));
    const handles = () => el.shadowRoot!.querySelectorAll('.cg-touch-handle');
    pointer(cellOf(el, 1), 'pointerdown', 50, 45);
    pointer(window, 'pointerup', 50, 45);
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }]);
    expect(wrap.classList.contains('cg-touch')).toBe(true);
    expect(handles()).toHaveLength(2);
    expect((handles()[0] as HTMLElement).dataset.touchHandle).toBe('start');
    pointer(cellOf(el, 1), 'pointerdown', 50, 45, 'mouse');
    expect(wrap.classList.contains('cg-touch')).toBe(false);
    expect(handles()).toHaveLength(0);
  });

  it('dragging the end handle grows the selection', async () => {
    const { el, wrap } = await fresh({}, true);
    await until(() => expect(loaded(wrap)).toBe(true));
    pointer(cellOf(el, 1), 'pointerdown', 50, 45);
    pointer(window, 'pointerup', 50, 45);
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
    const handle = el.shadowRoot!.querySelector<HTMLElement>('[data-touch-handle="end"]')!;
    const root = el.shadowRoot as unknown as { elementsFromPoint?: (x: number, y: number) => Element[] };
    root.elementsFromPoint = () => [cellOf(el, 3, 1)];
    pointer(handle, 'pointerdown', 100, 60);
    pointer(window, 'pointermove', 150, 110);
    pointer(window, 'pointerup', 150, 110);
    const r = el.gridEngine.getState().selectionRanges.at(-1)!;
    expect([r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]).toEqual([1, 0, 3, 1]);
  });
});
