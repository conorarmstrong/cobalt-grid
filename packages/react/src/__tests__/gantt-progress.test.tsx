import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GanttView } from '../index';

vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});
function mount(node: React.ReactElement) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(node));
}

// 2026-12-07 is a Monday
const rowsOf = (list: Array<Record<string, unknown>>) => list.map((d) => ({ id: d.id as string, data: d }));
const A = { id: 'a', title: 'A', start: '2026-12-07', end: '2026-12-11', done: 40 };
const B = { id: 'b', title: 'B', start: '2026-12-14', end: '2026-12-16', done: 0 };
const M = { id: 'm', title: 'M', start: '2026-12-17', end: '2026-12-17', ms: true, done: 0 };
const base = { titleField: 'title', startField: 'start', endField: 'end', progressField: 'done', milestoneField: 'ms', todayDate: '2026-12-07' };

const q = (sel: string) => host.querySelector<HTMLElement>(sel)!;
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const bar = (id: string) => q(`[data-gantt-bar="${id}"]`);
const handle = (id: string) => q(`[data-progress-handle="${id}"]`);
const pointer = (target: EventTarget, type: string, clientX: number) => act(() => void target.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true, cancelable: true })));
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));

describe('setting the progress of a task', () => {
  it('raises the percentage when the handle is dragged, snapped to 5', () => {
    const onProgressTask = vi.fn();
    const onShiftTask = vi.fn();
    mount(<GanttView rows={rowsOf([A, B])} {...base} onProgressTask={onProgressTask} onShiftTask={onShiftTask} />);
    const tenth = parseFloat(bar('a').style.width) / 10;
    pointer(handle('a'), 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + tenth);
    pointer(window, 'pointerup', 100 + tenth);
    expect(onProgressTask).toHaveBeenCalledWith('a', 50);
    expect(onShiftTask).not.toHaveBeenCalled();
    onProgressTask.mockClear();
    pointer(handle('a'), 'pointerdown', 100);
    pointer(window, 'pointerup', 100 + tenth * 1.2);
    expect(onProgressTask).toHaveBeenCalledWith('a', 50);
    pointer(handle('a'), 'pointerdown', 100);
    pointer(window, 'pointerup', 100 - 900);
    expect(onProgressTask).toHaveBeenLastCalledWith('a', 0);
  });

  it('does not call back for a drag that does not change it, or for a cancelled one', () => {
    const onProgressTask = vi.fn();
    mount(<GanttView rows={rowsOf([A])} {...base} onProgressTask={onProgressTask} />);
    pointer(handle('a'), 'pointerdown', 100);
    pointer(window, 'pointerup', 103);
    pointer(handle('a'), 'pointerdown', 100);
    pointer(window, 'pointercancel', 300);
    expect(onProgressTask).not.toHaveBeenCalled();
  });

  it('sets it by 10 with Alt and Up or Down Arrow, and says so', () => {
    const onProgressTask = vi.fn();
    mount(<GanttView rows={rowsOf([A, B])} {...base} onProgressTask={onProgressTask} />);
    key(bar('a'), 'ArrowUp', { altKey: true });
    key(bar('a'), 'ArrowDown', { altKey: true });
    expect(onProgressTask.mock.calls).toEqual([['a', 50], ['a', 30]]);
    expect(q('[role="status"][aria-live="polite"]').textContent).toBe('A: 30% complete');
    expect(bar('a').getAttribute('aria-keyshortcuts')).toContain('Alt+ArrowUp');
  });

  it('stops at 0 and 100 and keeps the plain arrows for walking the bars', () => {
    const onProgressTask = vi.fn();
    mount(<GanttView rows={rowsOf([A, B])} {...base} onProgressTask={onProgressTask} />);
    key(bar('b'), 'ArrowDown', { altKey: true });
    expect(onProgressTask).not.toHaveBeenCalled();
    act(() => bar('a').focus());
    key(bar('a'), 'ArrowDown');
    expect(document.activeElement).toBe(bar('b'));
  });

  it('has no handle or key without the callback, on a milestone, or when allow turns it off', () => {
    const onProgressTask = vi.fn();
    mount(<GanttView rows={rowsOf([A])} {...base} />);
    expect(all('[data-progress-handle]')).toHaveLength(0);
    mount(<GanttView rows={rowsOf([A, M])} {...base} onProgressTask={onProgressTask} />);
    expect(all('[data-progress-handle]').map((h) => h.dataset.progressHandle)).toEqual(['a']);
    key(q('[data-gantt-bar="m"]'), 'ArrowUp', { altKey: true });
    expect(onProgressTask).not.toHaveBeenCalled();
    mount(<GanttView rows={rowsOf([A])} {...base} onProgressTask={onProgressTask} allow={{ progress: false }} />);
    expect(all('[data-progress-handle]')).toHaveLength(0);
    key(bar('a'), 'ArrowUp', { altKey: true });
    expect(onProgressTask).not.toHaveBeenCalled();
  });
});

describe('the allow prop', () => {
  const handlers = () => ({
    onShiftTask: vi.fn(),
    onResizeTask: vi.fn(),
    onChangeLinks: vi.fn(),
    onProgressTask: vi.fn(),
    onEditItem: vi.fn(),
    onCreateItem: vi.fn(),
    onDeleteItem: vi.fn(),
  });

  it('leaves every action on that is not false', () => {
    const h = handlers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} {...h} allow={{}} />);
    key(bar('a'), 'ArrowRight');
    key(bar('a'), 'ArrowRight', { altKey: true, shiftKey: true });
    key(bar('a'), 'ArrowUp', { altKey: true });
    key(bar('a'), 'Enter');
    expect(h.onShiftTask).toHaveBeenCalled();
    expect(h.onResizeTask).toHaveBeenCalled();
    expect(h.onProgressTask).toHaveBeenCalled();
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(all('[data-edge]').length).toBeGreaterThan(0);
    expect(all('[data-link-handle]').length).toBeGreaterThan(0);
  });

  it('turns off the action of each callback that is false', () => {
    const h = handlers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} {...h} allow={{ move: false, resize: false, link: false, progress: false, edit: false, create: false, delete: false }} />);
    key(bar('a'), 'ArrowRight');
    key(bar('a'), 'ArrowRight', { altKey: true, shiftKey: true });
    key(bar('a'), 'ArrowUp', { altKey: true });
    key(bar('a'), 'Enter');
    key(bar('a'), 'l');
    expect(Object.values(h).flatMap((f) => f.mock.calls)).toEqual([]);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(all('[data-edge], [data-link-handle], [data-progress-handle]')).toHaveLength(0);
    expect(host.textContent).not.toContain('+ Add');
  });

  it('turns off one action and leaves the rest', () => {
    const h = handlers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} {...h} allow={{ resize: false }} />);
    key(bar('a'), 'ArrowRight');
    key(bar('a'), 'ArrowRight', { altKey: true, shiftKey: true });
    expect(h.onShiftTask).toHaveBeenCalledTimes(1);
    expect(h.onResizeTask).not.toHaveBeenCalled();
  });

  it('does not give a callback to an action that has none', () => {
    mount(<GanttView rows={rowsOf([A])} {...base} allow={{ move: true, progress: true }} />);
    expect(all('[data-progress-handle]')).toHaveLength(0);
  });
});
