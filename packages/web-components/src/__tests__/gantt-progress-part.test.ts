/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

// 2026-12-07 is a Monday
const task = (id: string, start: string, end: string, extra: Row = {}) => ({ id, title: id.toUpperCase(), start, end, ...extra });
const COLUMNS = ['title', 'start', 'end', 'deps', 'pct', 'ms'].map((key) => ({ key, title: key, width: 100 }));
const VIEW = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps', progressField: 'pct', milestoneField: 'ms', todayDate: '2026-12-07' };
const ROWS = [task('a', '2026-12-07', '2026-12-11', { pct: 40 }), task('b', '2026-12-14', '2026-12-16', { pct: 0 }), task('m', '2026-12-17', '2026-12-17', { ms: true })];

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const shown = async (el: El) => vi.waitFor(() => expect(q(el, '.cg-gantt-scroll')).not.toBeNull(), { timeout: 8000 });
const key = (node: Element, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const pointer = (target: EventTarget, type: string, clientX: number) => target.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true, cancelable: true }));

const EVENTS = ['cobalt-gantt-shift', 'cobalt-gantt-resize', 'cobalt-gantt-link', 'cobalt-gantt-progress', 'cobalt-item-edit'];
async function run(view: Row = {}, attrs: Record<string, string> = {}) {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = ROWS.map((r) => ({ ...r }));
  const seen: Array<{ type: string; detail: Row }> = [];
  for (const type of EVENTS) el.addEventListener(type, (e) => seen.push({ type, detail: (e as CustomEvent).detail }));
  el.ganttView = { ...VIEW, ...view };
  await shown(el);
  return { el, seen };
}
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('setting the progress of a task', () => {
  it('raises cobalt-gantt-progress when the handle is dragged, snapped to 5, and puts the bar back', async () => {
    const { el, seen } = await run();
    const width = parseFloat(q(el, '[data-task-bar="a"]').style.width);
    const grip = q(el, '[data-progress-handle="a"]');
    expect(grip.getAttribute('aria-hidden')).toBe('true');
    pointer(grip, 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + width / 10);
    expect(q(el, '[data-task-bar="a"] .cg-gantt-fill').style.width).toBe('50%');
    pointer(window, 'pointerup', 100 + width / 10);
    expect(seen).toEqual([{ type: 'cobalt-gantt-progress', detail: { rowId: 'a', progress: 50 } }]);
    expect(q(el, '[data-task-bar="a"] .cg-gantt-fill').style.width).toBe('40%');
  });

  it('keeps the range from 0 to 100 and raises nothing for a drag that changes nothing', async () => {
    const { el, seen } = await run();
    pointer(q(el, '[data-progress-handle="a"]'), 'pointerdown', 100);
    pointer(window, 'pointerup', 103);
    pointer(q(el, '[data-progress-handle="a"]'), 'pointerdown', 100);
    pointer(window, 'pointerup', 5000);
    pointer(q(el, '[data-progress-handle="a"]'), 'pointerdown', 100);
    pointer(window, 'pointercancel', 200);
    expect(seen.map((s) => s.detail.progress)).toEqual([100]);
  });

  it('sets it by 10 with Alt and Up or Down Arrow, and announces it', async () => {
    vi.useFakeTimers();
    try {
      const { el, seen } = await run();
      const bar = q(el, '[data-task-bar="a"]');
      expect(bar.getAttribute('aria-keyshortcuts')).toContain('Alt+ArrowUp');
      key(bar, 'ArrowUp', { altKey: true });
      key(bar, 'ArrowDown', { altKey: true });
      vi.runAllTimers();
      expect(seen.map((s) => s.detail)).toEqual([{ rowId: 'a', progress: 50 }, { rowId: 'a', progress: 30 }]);
      expect(q(el, '[role="status"][aria-live="polite"]').textContent).toBe('A: 30% complete');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops at the ends, and Down Arrow with no Alt still walks the bars', async () => {
    const { el, seen } = await run();
    key(q(el, '[data-task-bar="b"]'), 'ArrowDown', { altKey: true });
    expect(seen).toEqual([]);
    const first = q(el, '[data-task-bar="a"]');
    first.focus();
    key(first, 'ArrowDown');
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-task-bar="b"]'));
  });

  it('has no handle on a milestone, and no key either', async () => {
    const { el, seen } = await run();
    expect(all(el, '[data-progress-handle]').map((h) => h.dataset.progressHandle)).toEqual(['a', 'b']);
    key(q(el, '[data-task-bar="m"]'), 'ArrowUp', { altKey: true });
    expect(seen).toEqual([]);
  });

  it('does nothing when allow.progress is false or the grid is read-only', async () => {
    const off = await run({ allow: { progress: false } });
    expect(all(off.el, '[data-progress-handle]')).toHaveLength(0);
    expect(q(off.el, '[data-task-bar="a"]').getAttribute('aria-keyshortcuts')).not.toContain('Alt+ArrowUp');
    key(q(off.el, '[data-task-bar="a"]'), 'ArrowUp', { altKey: true });
    expect(off.seen).toEqual([]);
    document.body.replaceChildren();
    const ro = await run({}, { 'read-only': '' });
    expect(all(ro.el, '[data-progress-handle]')).toHaveLength(0);
    key(q(ro.el, '[data-task-bar="a"]'), 'ArrowUp', { altKey: true });
    expect(ro.seen).toEqual([]);
  });
});

describe('allow beside the movable, resizable and linkable flags', () => {
  const move = (el: El) => key(q(el, '[data-task-bar="a"]'), 'ArrowRight');
  const resize = (el: El) => key(q(el, '[data-task-bar="a"]'), 'ArrowRight', { altKey: true, shiftKey: true });
  const link = (el: El) => key(q(el, '[data-task-bar="a"]'), 'l');

  it('turns off move, resize and link', async () => {
    const { el, seen } = await run({ allow: { move: false, resize: false, link: false } });
    move(el);
    resize(el);
    link(el);
    expect(seen).toEqual([]);
    expect(all(el, '[data-edge]')).toHaveLength(0);
    expect(q(el, '.cg-dlg')).toBeNull();
    expect(q(el, '[data-task-bar="a"]').hasAttribute('data-movable')).toBe(false);
  });

  it('lets allow win over the flag when both are set', async () => {
    const { el, seen } = await run({ movable: false, resizable: false, linkable: false, allow: { move: true, resize: true, link: true } });
    move(el);
    resize(el);
    expect(seen.map((s) => s.type)).toEqual(['cobalt-gantt-shift', 'cobalt-gantt-resize']);
    link(el);
    expect(q(el, '.cg-dlg')).not.toBeNull();
    const off = await run({ movable: true, resizable: true, linkable: true, allow: { move: false, resize: false, link: false } });
    move(off.el);
    resize(off.el);
    expect(off.seen).toEqual([]);
  });

  it('keeps the flags working when allow does not name the action', async () => {
    const { el, seen } = await run({ movable: false, resizable: false, allow: { progress: true } });
    move(el);
    resize(el);
    expect(seen).toEqual([]);
    expect(all(el, '[data-progress-handle]')).toHaveLength(2);
  });

  it('lets read-only turn off resize and link even when allow turns them on', async () => {
    const { el } = await run({ allow: { resize: true, link: true } }, { 'read-only': '' });
    expect(all(el, '[data-edge]')).toHaveLength(0);
    link(el);
    expect(q(el, '.cg-dlg')).toBeNull();
  });
});
