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
  Reflect.deleteProperty(document, 'elementFromPoint');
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
const task = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({ id, title: id.toUpperCase(), start, end, ...extra });
const rowsOf = (list: Array<Record<string, unknown>>) => list.map((d) => ({ id: d.id as string, data: d }));
const A = task('a', '2026-12-07', '2026-12-11', { who: 'Ann' });
const B = task('b', '2026-12-14', '2026-12-16');
const C = task('c', '2026-12-17', '2026-12-18');
const base = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps', resourceField: 'who', todayDate: '2026-12-07' };

const q = (sel: string) => host.querySelector<HTMLElement>(sel)!;
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const bar = (id: string) => q(`[data-gantt-bar="${id}"]`);
const pointer = (target: EventTarget, type: string, clientX: number, clientY = 0) =>
  act(() => void target.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true })));
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]');
const field = (name: string) => dialog()!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) =>
  act(() => {
    const el = field(name);
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
const submit = () => act(() => void dialog()!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));

describe('resizing a task', () => {
  const show = (extra: Record<string, unknown> = {}) => {
    const onResizeTask = vi.fn();
    const onShiftTask = vi.fn();
    mount(<GanttView rows={rowsOf([A, B])} {...base} onResizeTask={onResizeTask} onShiftTask={onShiftTask} {...extra} />);
    return { onResizeTask, onShiftTask };
  };

  it('raises the new end when the end edge is dragged, snapped to whole days', () => {
    const { onResizeTask, onShiftTask } = show();
    const before = parseFloat(bar('a').style.width);
    const grip = q('[data-gantt-bar="a"] [data-edge="end"]');
    pointer(grip, 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + 34 * 2 + 5);
    expect(parseFloat(bar('a').style.width)).toBe(before + 68);
    pointer(window, 'pointerup', 100 + 34 * 2 + 5);
    expect(onResizeTask).toHaveBeenCalledWith('a', '2026-12-07', '2026-12-13', 'end');
    expect(onShiftTask).not.toHaveBeenCalled();
    expect(parseFloat(bar('a').style.width)).toBe(before);
  });

  it('raises the new start when the start edge is dragged', () => {
    const { onResizeTask } = show();
    pointer(q('[data-gantt-bar="a"] [data-edge="start"]'), 'pointerdown', 100);
    pointer(window, 'pointerup', 66);
    expect(onResizeTask).toHaveBeenCalledWith('a', '2026-12-06', '2026-12-11', 'start');
  });

  it('snaps to a week at the month scale', () => {
    const { onResizeTask } = show();
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent === 'Month')!.click());
    pointer(q('[data-gantt-bar="a"] [data-edge="end"]'), 'pointerdown', 0);
    pointer(window, 'pointerup', 11 * 9);
    expect(onResizeTask).toHaveBeenCalledWith('a', '2026-12-07', '2026-12-18', 'end');
  });

  it('keeps an edge on a working day of the calendar', () => {
    const { onResizeTask } = show({ calendar: { workWeek: [1, 2, 3, 4, 5] } });
    pointer(q('[data-gantt-bar="a"] [data-edge="end"]'), 'pointerdown', 0);
    pointer(window, 'pointerup', 34);
    expect(onResizeTask).toHaveBeenCalledWith('a', '2026-12-07', '2026-12-14', 'end');
  });

  it('resizes with Alt and Shift and the arrows, the start with Ctrl as well', () => {
    const { onResizeTask } = show();
    key(bar('a'), 'ArrowRight', { altKey: true, shiftKey: true });
    key(bar('a'), 'ArrowLeft', { altKey: true, shiftKey: true, ctrlKey: true });
    expect(onResizeTask.mock.calls).toEqual([
      ['a', '2026-12-07', '2026-12-12', 'end'],
      ['a', '2026-12-06', '2026-12-11', 'start'],
    ]);
  });

  it('draws no edges and does not resize without the callback', () => {
    mount(<GanttView rows={rowsOf([A, B])} {...base} />);
    expect(all('[data-edge]')).toHaveLength(0);
    key(bar('a'), 'ArrowRight', { altKey: true, shiftKey: true });
  });
});

describe('moving by keyboard', () => {
  it('moves a task with the arrows, a week with Shift, and walks the bars', () => {
    const onShiftTask = vi.fn();
    mount(<GanttView rows={rowsOf([A, B])} {...base} onShiftTask={onShiftTask} />);
    expect(all('[data-gantt-bar]').filter((b) => b.tabIndex === 0)).toHaveLength(1);
    act(() => bar('a').focus());
    key(bar('a'), 'ArrowRight');
    key(bar('a'), 'ArrowLeft', { shiftKey: true });
    expect(onShiftTask.mock.calls).toEqual([['a', '2026-12-08', '2026-12-12'], ['a', '2026-11-30', '2026-12-04']]);
    key(bar('a'), 'ArrowDown');
    expect(document.activeElement).toBe(bar('b'));
    expect(bar('b').tabIndex).toBe(0);
    key(bar('b'), 'Home');
    expect(document.activeElement).toBe(bar('a'));
  });
});

describe('linking tasks', () => {
  const show = (rows: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) => {
    const onChangeLinks = vi.fn();
    mount(<GanttView rows={rowsOf(rows)} {...base} onChangeLinks={onChangeLinks} {...extra} />);
    return onChangeLinks;
  };
  const dragLink = (from: string, edge: 'start' | 'end', to: string, targetX: number) => {
    const target = bar(to);
    target.getBoundingClientRect = () => ({ left: 100, width: 100, top: 0, height: 20, right: 200, bottom: 20, x: 100, y: 0, toJSON: () => ({}) });
    Object.defineProperty(document, 'elementFromPoint', { value: () => target, configurable: true });
    pointer(q(`[data-from="${from}"][data-link-handle="${edge}"]`), 'pointerdown', 10, 10);
    pointer(window, 'pointermove', targetX, 30);
    pointer(window, 'pointerup', targetX, 30);
  };

  it('draws a handle at each end of a bar only when links can change', () => {
    show([A, B]);
    expect(all('[data-link-handle]')).toHaveLength(4);
    mount(<GanttView rows={rowsOf([A, B])} {...base} />);
    expect(all('[data-link-handle]')).toHaveLength(0);
  });

  it('adds a finish to start link by dragging from the end handle to the start of another bar', () => {
    const onChangeLinks = show([A, B, C]);
    dragLink('a', 'end', 'b', 110);
    expect(onChangeLinks).toHaveBeenCalledWith({ rowId: 'b', action: 'add', predecessorId: 'a', type: 'FS', links: [{ id: 'a', type: 'FS', lag: 0 }], value: 'a' });
  });

  it('picks the type from the ends it joins', () => {
    const types: string[] = [];
    for (const [from, x] of [['start', 110], ['end', 190], ['start', 190]] as const) {
      const onChangeLinks = show([A, B, C]);
      dragLink('a', from, 'b', x);
      types.push(onChangeLinks.mock.calls[0][0].type);
    }
    expect(types).toEqual(['SS', 'FF', 'SF']);
  });

  it('keeps the links the task has', () => {
    const onChangeLinks = show([A, { ...B, deps: ['cSS+2'] }, C]);
    dragLink('a', 'end', 'b', 110);
    expect(onChangeLinks.mock.calls[0][0]).toMatchObject({ value: 'cSS+2, a', links: [{ id: 'c', type: 'SS', lag: 2 }, { id: 'a', type: 'FS', lag: 0 }] });
  });

  it('refuses a loop with a message, and calls nothing', () => {
    const onChangeLinks = show([A, { ...B, deps: 'a' }, C]);
    dragLink('b', 'end', 'a', 110);
    expect(onChangeLinks).not.toHaveBeenCalled();
    const alert = q('[data-link-error]');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toBe('That link would make a loop: B → A → B');
  });

  it('refuses a link that is there already', () => {
    const onChangeLinks = show([A, { ...B, deps: 'a' }, C]);
    dragLink('a', 'end', 'b', 110);
    expect(onChangeLinks).not.toHaveBeenCalled();
    expect(q('[data-link-error]').textContent).toBe('Those two tasks are linked already');
  });

  it('opens the Link to box with L, lists the other tasks and links them', () => {
    const onChangeLinks = show([A, B, C]);
    act(() => bar('a').focus());
    key(bar('a'), 'l');
    expect(dialog()!.textContent).toContain('Link A to...');
    expect([...(field('task') as unknown as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['B', 'C']);
    expect([...(field('type') as unknown as HTMLSelectElement).options].map((o) => o.value)).toEqual(['FS', 'SS', 'FF', 'SF']);
    type('task', 'c');
    type('type', 'SS');
    submit();
    expect(onChangeLinks).toHaveBeenCalledWith({ rowId: 'c', action: 'add', predecessorId: 'a', type: 'SS', links: [{ id: 'a', type: 'SS', lag: 0 }], value: 'aSS' });
    expect(dialog()).toBeNull();
  });

  it('keeps the Link to box open with the message when the link makes a loop', () => {
    const onChangeLinks = show([A, { ...B, deps: 'a' }, C]);
    key(bar('b'), 'L');
    submit();
    expect(dialog()!.textContent).toContain('loop');
    expect(onChangeLinks).not.toHaveBeenCalled();
    key(dialog()!, 'Escape');
    expect(dialog()).toBeNull();
  });

  it('opens the Link to box when a handle is clicked without dragging', () => {
    show([A, B]);
    pointer(q('[data-from="a"][data-link-handle="end"]'), 'pointerdown', 10, 10);
    pointer(window, 'pointerup', 10, 10);
    expect(dialog()).not.toBeNull();
  });

  it('removes a link with Delete, and the links can be walked with the arrows', () => {
    const onChangeLinks = show([A, { ...B, deps: 'a' }, { ...C, deps: 'bFF+1' }]);
    const links = all('[data-link-item]');
    expect(links.map((g) => g.dataset.linkItem)).toEqual(['a>b', 'b>c']);
    expect(links.filter((g) => g.tabIndex === 0)).toHaveLength(1);
    expect(links[1].getAttribute('aria-label')).toBe('B to C, Finish to finish. Press Delete to remove it.');
    act(() => links[0].focus());
    key(links[0], 'ArrowDown');
    expect(document.activeElement).toBe(links[1]);
    key(links[1], 'Delete');
    expect(onChangeLinks).toHaveBeenCalledWith({ rowId: 'c', action: 'remove', predecessorId: 'b', type: 'FF', links: [], value: '' });
  });

  it('selects a link when it is pressed', () => {
    show([A, { ...B, deps: 'a' }]);
    pointer(q('[data-link-item="a>b"]'), 'pointerdown', 0);
    expect(q('[data-link="a>b"]').getAttribute('stroke')).toBe('var(--cg-accent, #6366f1)');
  });
});

describe('the task box', () => {
  const handlers = () => ({ onEditItem: vi.fn(), onCreateItem: vi.fn(), onDeleteItem: vi.fn() });
  const open = (id: string) => act(() => q(`[data-item-id="${id}"]`).click());
  const press = (text: string) => act(() => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes(text))!.click());
  const full = { ...base, groupField: 'group', ownerField: 'owner', progressField: 'pct' };

  it('shows the title, dates, phase, owner, progress, resources and links, as text', () => {
    mount(<GanttView rows={rowsOf([A, { ...B, deps: ['a'], who: [{ name: 'Bob', units: 0.5 }] }])} {...full} {...handlers()} />);
    open('b');
    expect(all('[role="dialog"] input, [role="dialog"] select').map((i) => (i as HTMLInputElement).name)).toEqual(['title', 'start', 'end', 'group', 'owner', 'pct', 'who', 'deps']);
    expect(field('deps').value).toBe('a');
    expect(field('who').value).toBe('Bob:50%');
  });

  it('raises the fields that changed, and keeps a list as a list', () => {
    const h = handlers();
    mount(<GanttView rows={rowsOf([A, { ...B, deps: ['a'] }])} {...full} {...h} />);
    open('b');
    type('title', 'Build it');
    type('deps', 'a, cSS');
    press('Save');
    expect(h.onEditItem.mock.calls).toEqual([['b', { title: 'Build it', deps: ['a', 'cSS'] }]]);
  });

  it('keeps open with a message when the links typed make a loop', () => {
    const h = handlers();
    mount(<GanttView rows={rowsOf([A, { ...B, deps: 'a' }, { ...C, deps: 'b' }])} {...full} {...h} />);
    open('a');
    type('deps', 'c');
    press('Save');
    expect(dialog()!.textContent).toContain('That link would make a loop: C → A → B → C');
    expect(h.onEditItem).not.toHaveBeenCalled();
    type('deps', '');
    press('Save');
    expect(dialog()).toBeNull();
    expect(h.onEditItem).not.toHaveBeenCalled();
  });

  it('opens from Enter on a bar and from a double click', () => {
    mount(<GanttView rows={rowsOf([A, B])} {...full} {...handlers()} />);
    key(bar('a'), 'Enter');
    expect(dialog()).not.toBeNull();
    key(dialog()!, 'Escape');
    act(() => void bar('b').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    expect(dialog()).not.toBeNull();
  });
});

describe('a drag and the view that goes', () => {
  it('raises nothing when the view is removed before the pointer is let go', () => {
    const onResizeTask = vi.fn();
    const onShiftTask = vi.fn();
    mount(<GanttView rows={rowsOf([A, B])} {...base} onResizeTask={onResizeTask} onShiftTask={onShiftTask} />);
    pointer(q('[data-gantt-bar="a"] [data-edge="end"]'), 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + 34 * 2);
    act(() => root!.unmount());
    root = null;
    pointer(window, 'pointerup', 100 + 34 * 2);
    expect(onResizeTask).not.toHaveBeenCalled();
    expect(onShiftTask).not.toHaveBeenCalled();
  });

  it('reads the latest rows when a link is dropped, so a link added meanwhile is kept', () => {
    const onChangeLinks = vi.fn();
    const rows = rowsOf([A, B, C]);
    mount(<GanttView rows={rows} {...base} onChangeLinks={onChangeLinks} />);
    const target = bar('b');
    target.getBoundingClientRect = () => ({ left: 100, width: 100, top: 0, height: 20, right: 200, bottom: 20, x: 100, y: 0, toJSON: () => ({}) });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target });
    pointer(q('[data-from="a"][data-link-handle="end"]'), 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 110, 30);
    mount(<GanttView rows={rowsOf([A, { ...B, deps: 'c' }, C])} {...base} onChangeLinks={onChangeLinks} />);
    pointer(window, 'pointerup', 110, 30);
    expect(onChangeLinks).toHaveBeenCalledTimes(1);
    expect(onChangeLinks.mock.calls[0][0]).toMatchObject({ rowId: 'b', value: 'c, a' });
  });
});

describe('moving a task that has no end', () => {
  it('keeps a milestone a milestone and makes no end for a task that had none', () => {
    const onShiftTask = vi.fn();
    mount(<GanttView rows={rowsOf([{ id: 'm', title: 'M', start: '2026-12-07', ms: true }, { id: 'n', title: 'N', start: '2026-12-07' }])} {...base} milestoneField="ms" onShiftTask={onShiftTask} />);
    key(bar('m'), 'ArrowRight');
    key(bar('n'), 'ArrowRight');
    expect(onShiftTask).toHaveBeenNthCalledWith(1, 'm', '2026-12-08', '2026-12-08');
    expect(onShiftTask).toHaveBeenNthCalledWith(2, 'n', '2026-12-08', undefined);
  });
});

describe('saying a move to a screen reader', () => {
  const said = () => host.querySelector<HTMLElement>('[role="status"][aria-live="polite"]')!.textContent;
  const later = () => act(() => void vi.advanceTimersByTime(300));
  afterEach(() => vi.useRealTimers());

  it('says the new dates of a bar moved by a key, in the language of the grid', () => {
    vi.useFakeTimers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} locale="en-GB" onShiftTask={vi.fn()} />);
    key(bar('a'), 'ArrowRight');
    expect(said()).toBe('');
    later();
    expect(said()).toBe('A moved to 8 December to 12 December');
  });

  it('says only the last of keys pressed in a row', () => {
    vi.useFakeTimers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} locale="en-GB" onShiftTask={vi.fn()} />);
    key(bar('a'), 'ArrowRight');
    key(bar('a'), 'ArrowLeft');
    later();
    expect(said()).toBe('A moved to 6 December to 10 December');
  });

  it('says a resize by key, in the locale of the grid', () => {
    vi.useFakeTimers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} locale="de-DE" onResizeTask={vi.fn()} />);
    key(bar('a'), 'ArrowRight', { altKey: true, shiftKey: true });
    later();
    expect(said()).toBe('A now runs 7. Dezember to 12. Dezember');
  });

  it('says the move of a shift button', () => {
    vi.useFakeTimers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} locale="en-GB" onShiftTask={vi.fn()} />);
    act(() => void q('[data-gantt-bar="a"] [aria-label="Shift 1 day later"]').click());
    later();
    expect(said()).toBe('A moved to 8 December to 12 December');
  });

  it('says nothing when the task cannot be moved', () => {
    vi.useFakeTimers();
    mount(<GanttView rows={rowsOf([A, B])} {...base} locale="en-GB" />);
    key(bar('a'), 'ArrowRight');
    later();
    expect(said()).toBe('');
  });
});
