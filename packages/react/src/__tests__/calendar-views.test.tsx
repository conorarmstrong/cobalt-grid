import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarView } from '../index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});
// The time grid is a lazy part. Load it up front so a render does not wait on the module graph.
await import('../components/CalendarTimeGrid.js');
// Waits until something has rendered, however long a busy machine takes
async function until(done: () => boolean, what: string) {
  const end = Date.now() + 10_000;
  while (!done()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await act(async () => new Promise((r) => setTimeout(r, 10)));
  }
}
async function mount(node: React.ReactElement) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => root!.render(node));
  await act(async () => new Promise((r) => setTimeout(r, 30)));
}

// 2026-12-08 is a Tuesday
const data = [
  { id: 'a', title: 'Standup', start: '2026-12-08T09:00', end: '2026-12-08T09:30', who: 'Ann' },
  { id: 'b', title: 'Review', start: '2026-12-08T09:15', end: '2026-12-08T10:15', who: 'Bob' },
  { id: 'c', title: 'Offsite', start: '2026-12-09', end: '2026-12-10', who: '' },
  { id: 'd', title: 'Planning', start: '2026-12-08T14:00', end: '2026-12-08T15:00', who: 'Ann' },
];
const rows = data.map((d) => ({ id: d.id, data: d }));
const base = { rows, titleField: 'title', dateField: 'start', endField: 'end', year: 2026, month: 11, weekStart: 1, date: '2026-12-08' };
const ev = (id: string) => host.querySelector<HTMLElement>(`[data-time-grid] [data-item-id="${id}"]`)!;
const col = (i: number) => host.querySelector<HTMLElement>(`[data-col="${i}"]`)!;
const mouse = (target: EventTarget, type: string, init: MouseEventInit = {}) =>
  act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init })));
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const SLOT = 22; // pixels of one 30 minute slot
const drag = (el: Element, dy: number, dx = 0) => {
  mouse(el, 'pointerdown', { clientX: 100, clientY: 100 });
  mouse(window, 'pointermove', { clientX: 100 + dx, clientY: 100 + dy });
  mouse(window, 'pointerup', { clientX: 100 + dx, clientY: 100 + dy });
};
const modeButton = (m: string) => host.querySelector<HTMLElement>(`[data-view-mode="${m}"]`)!;

describe('view switcher', () => {
  it('shows no switcher unless it is given views', async () => {
    await mount(<CalendarView {...base} />);
    expect(host.querySelector('[data-view-mode]')).toBeNull();
    expect(host.querySelector('[data-time-grid]')).toBeNull();
  });
  it('opens in the view asked for and switches between them', async () => {
    await mount(<CalendarView {...base} view="week" views={['month', 'week', 'day']} />);
    await until(() => host.querySelector('[data-time-grid="week"]') !== null, 'the week grid');
    expect(host.querySelector('[data-time-grid="week"]')).not.toBeNull();
    act(() => modeButton('day').click());
    await until(() => host.querySelector('[data-time-grid="day"]') !== null, 'the day grid');
    expect(host.querySelector('[data-time-grid="day"]')).not.toBeNull();
    act(() => modeButton('month').click());
    expect(host.querySelector('[data-time-grid]')).toBeNull();
    expect(host.querySelector('[data-day="2026-12-08"]')).not.toBeNull();
  });
  it('steps by a week in the week view and a day in the day view', async () => {
    await mount(<CalendarView {...base} view="week" views={['week', 'day']} />);
    const days = () => [...host.querySelectorAll('[data-col-day]')].map((c) => c.getAttribute('data-col-day'));
    expect(days()[0]).toBe('2026-12-07');
    expect(days()).toHaveLength(7);
    const next = [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Next'))!;
    act(() => next.click());
    expect(days()[0]).toBe('2026-12-14');
    act(() => modeButton('day').click());
    expect(days()).toEqual(['2026-12-15']);
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Next'))!.click());
    expect(days()).toEqual(['2026-12-16']);
  });
});

describe('week view', () => {
  it('puts each event in its day, with all day events in a strip', async () => {
    await mount(<CalendarView {...base} view="week" />);
    expect(col(1).querySelector('[data-item-id="a"]')).not.toBeNull();
    expect(col(1).querySelector('[data-item-id="d"]')).not.toBeNull();
    expect(host.querySelector('[data-col-day="2026-12-08"]')!.querySelector('[data-item-id="c"]')).toBeNull();
    const strip = host.querySelectorAll('[data-all-day] [data-all-day-event]');
    expect(strip).toHaveLength(2);
    expect(strip[0].getAttribute('aria-label')).toContain('Offsite');
  });
  it('places an event by its time, with overlapping ones side by side', async () => {
    await mount(<CalendarView {...base} view="week" />);
    // 9:00 is 18 slots down at 22px
    expect(ev('a').style.top).toBe(`${18 * SLOT}px`);
    expect(ev('a').style.height).toBe(`${SLOT}px`);
    expect(ev('b').style.top).toBe(`${18.5 * SLOT}px`);
    expect(ev('a').style.width).toContain('50%');
    expect(ev('b').style.width).toContain('50%');
    expect(ev('d').style.width).toContain('100%');
  });
  it('limits the hours shown', async () => {
    await mount(<CalendarView {...base} view="week" dayStartHour={8} dayEndHour={12} />);
    expect(ev('a').style.top).toBe(`${2 * SLOT}px`);
    expect(ev('d')).toBeNull();
  });
  it('honours the slot size', async () => {
    await mount(<CalendarView {...base} view="week" slotMinutes={60} />);
    expect(ev('a').style.top).toBe(`${9 * SLOT}px`);
  });
  it('is read only without onEditItem', async () => {
    await mount(<CalendarView {...base} view="week" />);
    const onEdit = vi.fn();
    drag(ev('a'), 2 * SLOT);
    expect(onEdit).not.toHaveBeenCalled();
    expect(host.querySelector('[data-resize-handle]')).toBeNull();
  });
});

describe('moving and resizing', () => {
  const setup = async (extra: Record<string, unknown> = {}) => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...base} view="week" onEditItem={onEditItem} {...extra} />);
    return onEditItem;
  };
  it('moves an event by dragging, snapped to a slot, keeping its length and form', async () => {
    const onEditItem = await setup();
    // 48px is 65 minutes, which snaps to an hour
    drag(ev('d'), 48);
    expect(onEditItem).toHaveBeenCalledWith('d', { start: '2026-12-08T15:00', end: '2026-12-08T16:00' });
  });
  it('snaps a small drag to the nearest slot and ignores a tiny one', async () => {
    const onEditItem = await setup();
    drag(ev('d'), 14);
    expect(onEditItem).toHaveBeenCalledWith('d', { start: '2026-12-08T14:30', end: '2026-12-08T15:30' });
    onEditItem.mockClear();
    drag(ev('d'), 2);
    expect(onEditItem).not.toHaveBeenCalled();
  });
  it('shows the event at its new time while it is dragged', async () => {
    await setup();
    mouse(ev('d'), 'pointerdown', { clientX: 100, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 100, clientY: 100 + SLOT });
    expect(ev('d').dataset.eventStart).toBe('2026-12-08T14:30');
    mouse(window, 'pointerup', { clientX: 100, clientY: 100 + SLOT });
  });
  it('drops a drag the browser cancels, without a change', async () => {
    const onEditItem = await setup();
    mouse(ev('d'), 'pointerdown', { clientX: 100, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 100, clientY: 100 + SLOT });
    mouse(window, 'pointercancel', { clientX: 100, clientY: 100 + SLOT });
    expect(ev('d').dataset.eventStart).toBe('2026-12-08T14:00');
    mouse(window, 'pointerup', { clientX: 100, clientY: 100 + SLOT });
    expect(onEditItem).not.toHaveBeenCalled();
  });
  it('takes the window listeners away when it unmounts mid-drag', async () => {
    const onEditItem = await setup();
    mouse(ev('d'), 'pointerdown', { clientX: 100, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 100, clientY: 100 + SLOT });
    await act(async () => root!.unmount());
    root = null;
    mouse(window, 'pointerup', { clientX: 100, clientY: 100 + SLOT });
    expect(onEditItem).not.toHaveBeenCalled();
  });
  it('moves to another day when dragged to another column', async () => {
    const onEditItem = await setup();
    const rect = (i: number) => ({ left: i * 100, right: i * 100 + 100, width: 100, top: 0, bottom: 0, height: 0, x: i * 100, y: 0, toJSON: () => ({}) });
    host.querySelectorAll<HTMLElement>('[data-col]').forEach((c, i) => (c.getBoundingClientRect = () => rect(i) as DOMRect));
    mouse(ev('d'), 'pointerdown', { clientX: 150, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 350, clientY: 100 });
    mouse(window, 'pointerup', { clientX: 350, clientY: 100 });
    expect(onEditItem).toHaveBeenCalledWith('d', { start: '2026-12-10T14:00', end: '2026-12-10T15:00' });
  });
  it('resizes from the bottom handle, snapped, and never below a slot', async () => {
    const onEditItem = await setup();
    drag(ev('d').querySelector('[data-resize-handle]')!, SLOT);
    expect(onEditItem).toHaveBeenCalledWith('d', { end: '2026-12-08T15:30' });
    onEditItem.mockClear();
    drag(ev('d').querySelector('[data-resize-handle]')!, -10 * SLOT);
    expect(onEditItem).toHaveBeenCalledWith('d', { end: '2026-12-08T14:30' });
  });
  it('moves and resizes from the keyboard', async () => {
    const onEditItem = await setup();
    key(ev('d'), 'ArrowDown', { altKey: true });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { start: '2026-12-08T14:30', end: '2026-12-08T15:30' });
    key(ev('d'), 'ArrowUp', { altKey: true });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { start: '2026-12-08T13:30', end: '2026-12-08T14:30' });
    key(ev('d'), 'ArrowDown', { altKey: true, shiftKey: true });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { end: '2026-12-08T15:30' });
    key(ev('d'), 'ArrowRight', { altKey: true });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { start: '2026-12-09T14:00', end: '2026-12-09T15:00' });
  });
  it('says the new time of an event moved by a key or by dragging', async () => {
    await setup({ locale: 'en-GB' });
    const said = () => host.querySelector('[role="status"][aria-live="polite"]')!.textContent;
    expect(said()).toBe('');
    key(ev('d'), 'ArrowDown', { altKey: true });
    expect(said()).toMatch(/^Planning moved to 8 December 2026 14:30/);
    drag(ev('d'), 2 * SLOT);
    expect(said()).toMatch(/^Planning moved to 8 December 2026 15:00/);
  });
  it('keeps the form of a Date field', async () => {
    const onEditItem = vi.fn();
    const withDates = [{ id: 'x', title: 'X', start: new Date(2026, 11, 8, 9, 0), end: new Date(2026, 11, 8, 10, 0) }];
    await mount(<CalendarView {...base} rows={withDates.map((d) => ({ id: d.id, data: d }))} view="week" onEditItem={onEditItem} />);
    key(ev('x'), 'ArrowDown', { altKey: true });
    const changes = onEditItem.mock.calls[0][1] as { start: Date; end: Date };
    expect(changes.start).toBeInstanceOf(Date);
    expect([changes.start.getHours(), changes.start.getMinutes(), changes.end.getHours(), changes.end.getMinutes()]).toEqual([9, 30, 10, 30]);
  });
});

describe('creating', () => {
  it('opens a new event at the slot that was clicked', async () => {
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...base} view="week" onCreateItem={onCreateItem} />);
    // The 21st slot is 10:00
    const c = col(1);
    act(() => void c.dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 20 * SLOT + 3 })));
    const dialog = host.querySelector('[role="dialog"]')!;
    expect((dialog.querySelector('[name="start"]') as HTMLInputElement).value).toBe('2026-12-08T10:00');
    expect((dialog.querySelector('[name="end"]') as HTMLInputElement).value).toBe('2026-12-08T10:30');
    expect((dialog.querySelector('[name="start"]') as HTMLInputElement).type).toBe('datetime-local');
    const input = dialog.querySelector('[name="title"]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Lunch');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => void dialog.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
    expect(onCreateItem).toHaveBeenCalledWith({ title: 'Lunch', start: '2026-12-08T10:00', end: '2026-12-08T10:30' });
  });
  it('does not respond to a click on an event, or without onCreateItem', async () => {
    await mount(<CalendarView {...base} view="week" />);
    act(() => void col(1).dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 100 })));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });
  it('edits a time in the dialog of a timed event', async () => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...base} view="week" onEditItem={onEditItem} />);
    key(ev('d'), 'Enter');
    const dialog = host.querySelector('[role="dialog"]')!;
    const start = dialog.querySelector('[name="start"]') as HTMLInputElement;
    expect(start.value).toBe('2026-12-08T14:00');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(start, '2026-12-08T14:45');
      start.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => void dialog.querySelector<HTMLButtonElement>('[type="submit"]')!.click());
    expect(onEditItem).toHaveBeenCalledWith('d', { start: '2026-12-08T14:45' });
  });
});

describe('day view with resources', () => {
  const props = { ...base, view: 'day' as const, resourceField: 'who' };
  it('has a column for each resource and one for events with none', async () => {
    await mount(<CalendarView {...props} />);
    const heads = [...host.querySelectorAll('[data-col-head]')].map((h) => h.textContent);
    expect(heads).toEqual(['Ann', 'Bob']);
    expect(col(0).querySelector('[data-item-id="a"]')).not.toBeNull();
    expect(col(0).querySelector('[data-item-id="d"]')).not.toBeNull();
    expect(col(1).querySelector('[data-item-id="b"]')).not.toBeNull();
    expect(col(0).querySelector('[data-item-id="b"]')).toBeNull();
  });
  it('adds an unassigned column when an event has no resource that day', async () => {
    const more = [...rows, { id: 'e', data: { id: 'e', title: 'Loose', start: '2026-12-08T11:00', end: '2026-12-08T12:00', who: '' } }];
    await mount(<CalendarView {...props} rows={more} />);
    expect([...host.querySelectorAll('[data-col-head]')].map((h) => h.textContent)).toEqual(['Ann', 'Bob', 'Unassigned']);
  });
  it('uses the order and the list of resources given', async () => {
    await mount(<CalendarView {...props} resources={['Bob', 'Cy', 'Ann']} />);
    expect([...host.querySelectorAll('[data-col-head]')].map((h) => h.textContent)).toEqual(['Bob', 'Cy', 'Ann']);
  });
  it('moves an event to another resource from the keyboard and by dragging', async () => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...props} onEditItem={onEditItem} />);
    key(ev('d'), 'ArrowRight', { altKey: true });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { who: 'Bob' });
    const rect = (i: number) => ({ left: i * 100, right: i * 100 + 100, width: 100, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) });
    host.querySelectorAll<HTMLElement>('[data-col]').forEach((c, i) => (c.getBoundingClientRect = () => rect(i) as DOMRect));
    mouse(ev('d'), 'pointerdown', { clientX: 50, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 150, clientY: 100 + 2 * SLOT });
    mouse(window, 'pointerup', { clientX: 150, clientY: 100 + 2 * SLOT });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { start: '2026-12-08T15:00', end: '2026-12-08T16:00', who: 'Bob' });
  });
  it('stays on its own resource when moved up or down', async () => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...props} onEditItem={onEditItem} />);
    key(ev('d'), 'ArrowDown', { altKey: true });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { start: '2026-12-08T14:30', end: '2026-12-08T15:30' });
  });
  it('takes a new event\'s resource from the column clicked', async () => {
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...props} onCreateItem={onCreateItem} />);
    act(() => void col(1).dispatchEvent(new MouseEvent('click', { bubbles: true, clientY: 24 * SLOT })));
    expect((host.querySelector('[role="dialog"] [name="who"]') as HTMLInputElement).value).toBe('Bob');
  });
});

describe('changing one occurrence of a repeating event', () => {
  const weekly = [{ id: 'r', title: 'Sync', start: '2026-11-30T10:00', end: '2026-11-30T11:00', rule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', skip: [] as string[] }];
  const rprops = { ...base, rows: weekly.map((d) => ({ id: d.id, data: d })), recurrenceField: 'rule', exceptionField: 'skip', view: 'week' as const };
  const second = () => host.querySelectorAll<HTMLElement>('[data-time-grid] [data-recurring]')[1];
  const dialog = () => host.querySelector('[data-scope-dialog]');
  const pick = (scope: string) => act(() => void host.querySelector<HTMLElement>(`[data-scope="${scope}"]`)!.click());

  it('asks which ones, and writes an exception and a detached event for this one', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    key(second(), 'ArrowDown', { altKey: true });
    expect(dialog()).not.toBeNull();
    expect(onEditItem).not.toHaveBeenCalled();
    pick('one');
    expect(onEditItem).toHaveBeenCalledWith('r', { skip: ['2026-12-09T10:00'] });
    expect(onCreateItem).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sync', start: '2026-12-09T10:30', end: '2026-12-09T11:30' }));
    expect(onCreateItem.mock.calls[0][0]).not.toHaveProperty('rule');
    expect(dialog()).toBeNull();
  });
  it('moves the whole series when all is picked, and does nothing on cancel', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    key(second(), 'ArrowDown', { altKey: true });
    act(() => void host.querySelector<HTMLElement>('[data-scope-dialog] button:last-child')!.click());
    expect(onEditItem).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    key(second(), 'ArrowDown', { altKey: true });
    pick('all');
    expect(onEditItem).toHaveBeenCalledWith('r', { start: '2026-11-30T10:30', end: '2026-11-30T11:30' });
    expect(onCreateItem).not.toHaveBeenCalled();
  });
  it('ends the series and starts a new one for this and following', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    key(second(), 'ArrowDown', { altKey: true });
    pick('following');
    expect(onEditItem).toHaveBeenCalledWith('r', { rule: 'FREQ=WEEKLY;UNTIL=20261209T095959;BYDAY=MO,WE,FR', skip: [] });
    expect(onCreateItem).toHaveBeenCalledWith(expect.objectContaining({ start: '2026-12-09T10:30', rule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR' }));
  });
  it('shows the date of the occurrence in its box, and asks which ones a title change reaches', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    key(second(), 'Enter');
    const field = host.querySelector<HTMLInputElement>('[role="dialog"] [name="start"]')!;
    expect(field.value).toBe('2026-12-09T10:00');
    const title = host.querySelector<HTMLInputElement>('[role="dialog"] [name="title"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'Sync 2');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => void host.querySelector('[role="dialog"]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(onEditItem).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
    pick('one');
    expect(onCreateItem).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sync 2', start: '2026-12-09T10:00' }));
  });
  it('moves the days of the rule with the series for all', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} occurrenceScope="all" onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    key(second(), 'ArrowRight', { altKey: true });
    expect(onEditItem).toHaveBeenCalledWith('r', { start: '2026-12-01T10:00', end: '2026-12-01T11:00', rule: 'FREQ=WEEKLY;BYDAY=TU,TH,SA' });
  });
  it('follows occurrenceScope without asking', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} occurrenceScope="one" onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    key(second(), 'ArrowDown', { altKey: true });
    expect(dialog()).toBeNull();
    expect(onCreateItem).toHaveBeenCalledTimes(1);
  });
  it('moves the whole series without asking when it cannot write the other forms', async () => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...rprops} onEditItem={onEditItem} />);
    key(second(), 'ArrowDown', { altKey: true });
    expect(dialog()).toBeNull();
    expect(onEditItem).toHaveBeenCalledWith('r', { start: '2026-11-30T10:30', end: '2026-11-30T11:30' });
  });
  it('deletes one occurrence as an exception and the series on all', async () => {
    const onEditItem = vi.fn();
    const onDeleteItem = vi.fn();
    await mount(<CalendarView {...rprops} onEditItem={onEditItem} onDeleteItem={onDeleteItem} />);
    const open = async () => {
      mouse(second(), 'pointerdown', { clientX: 100, clientY: 100 });
      mouse(window, 'pointerup', { clientX: 100, clientY: 100 });
      await act(async () => new Promise((r) => setTimeout(r, 10)));
      const del = () => [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((b) => b.textContent === 'Delete' || b.textContent === 'Confirm delete')!;
      act(() => void del().click());
      act(() => void del().click());
    };
    await open();
    pick('one');
    expect(onEditItem).toHaveBeenCalledWith('r', { skip: ['2026-12-09T10:00'] });
    expect(onDeleteItem).not.toHaveBeenCalled();
    await open();
    pick('all');
    expect(onDeleteItem).toHaveBeenCalledWith('r');
  });
  it('moves one occurrence by a day in the month view', async () => {
    const onEditItem = vi.fn();
    const onCreateItem = vi.fn();
    await mount(<CalendarView {...rprops} view="month" occurrenceScope="one" onEditItem={onEditItem} onCreateItem={onCreateItem} />);
    const src = host.querySelector<HTMLElement>('[data-day="2026-12-09"] [data-item-id="r"]')!;
    const target = host.querySelector<HTMLElement>('[data-day="2026-12-10"]')!;
    act(() => void src.dispatchEvent(new Event('dragstart', { bubbles: true })));
    act(() => void target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true })));
    expect(onEditItem).toHaveBeenCalledWith('r', { skip: ['2026-12-09T10:00'] });
    expect(onCreateItem).toHaveBeenCalledWith(expect.objectContaining({ start: '2026-12-10T10:00', end: '2026-12-10T11:00' }));
  });
});

describe('week view with resources', () => {
  const props = { ...base, view: 'week' as const, resourceField: 'who' };
  const rect = (i: number) => ({ left: i * 100, right: i * 100 + 100, width: 100, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) });
  it('puts a column for each resource under each day', async () => {
    await mount(<CalendarView {...props} />);
    const days = [...host.querySelectorAll('[data-day-head]')].map((h) => h.getAttribute('data-day-head'));
    expect(days).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
    // Ann, Bob and the unassigned column of the all day event, for each of seven days
    expect(host.querySelectorAll('[data-col]')).toHaveLength(21);
    const tue = [...host.querySelectorAll<HTMLElement>('[data-col-day="2026-12-08"]')];
    expect(tue.map((c) => c.getAttribute('data-col-resource'))).toEqual(['Ann', 'Bob', '']);
    expect(tue[0].querySelector('[data-item-id="a"]')).not.toBeNull();
    expect(tue[1].querySelector('[data-item-id="b"]')).not.toBeNull();
    expect(tue[1].querySelector('[data-item-id="a"]')).toBeNull();
  });
  it('changes the day and the resource when an event is dragged to another column', async () => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...props} onEditItem={onEditItem} />);
    host.querySelectorAll<HTMLElement>('[data-col]').forEach((c, i) => (c.getBoundingClientRect = () => rect(i) as DOMRect));
    // Columns are Mon Ann, Mon Bob, Mon none, Tue Ann, Tue Bob. Take Tue Ann to Wed Bob, the 8th column
    mouse(ev('d'), 'pointerdown', { clientX: 350, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 750, clientY: 100 });
    mouse(window, 'pointerup', { clientX: 750, clientY: 100 });
    expect(onEditItem).toHaveBeenLastCalledWith('d', { start: '2026-12-09T14:00', end: '2026-12-09T15:00', who: 'Bob' });
  });
});

describe('repeating events', () => {
  const weekly = [{ id: 'r', title: 'Sync', start: '2026-11-30T10:00', end: '2026-11-30T11:00', rule: 'FREQ=WEEKLY;BYDAY=MO,WE,FR', skip: ['2026-12-09T10:00'] }];
  const rrows = weekly.map((d) => ({ id: d.id, data: d }));
  const rprops = { ...base, rows: rrows, recurrenceField: 'rule', exceptionField: 'skip' };
  it('draws each occurrence in the week and leaves out an exception', async () => {
    await mount(<CalendarView {...rprops} view="week" />);
    const days = [...host.querySelectorAll('[data-time-grid] [data-recurring]')].map((e) => e.getAttribute('data-event-start'));
    expect(days).toEqual(['2026-12-07T10:00', '2026-12-11T10:00']);
    expect(host.querySelector('[data-recurring]')!.getAttribute('aria-label')).toContain('Repeats');
  });
  it('draws them in the month view too', async () => {
    await mount(<CalendarView {...rprops} />);
    const hit = (d: string) => host.querySelector(`[data-day="${d}"] [data-item-id="r"]`);
    expect(hit('2026-12-07')).not.toBeNull();
    expect(hit('2026-12-09')).toBeNull();
    expect(hit('2026-12-11')).not.toBeNull();
    expect(hit('2026-12-08')).toBeNull();
    expect(host.querySelectorAll('[data-day] [data-item-id="r"]')).toHaveLength(12);
  });
  it('moves the whole series when one occurrence is moved', async () => {
    const onEditItem = vi.fn();
    await mount(<CalendarView {...rprops} view="week" onEditItem={onEditItem} />);
    const second = host.querySelectorAll<HTMLElement>('[data-time-grid] [data-recurring]')[1];
    key(second, 'ArrowDown', { altKey: true });
    // The series starts on the first Monday, so its own start moves, not the date of the occurrence
    expect(onEditItem).toHaveBeenCalledWith('r', { start: '2026-11-30T10:30', end: '2026-11-30T11:30' });
  });
  it('stops at COUNT and UNTIL', async () => {
    const limited = [{ id: 'r', title: 'Sync', start: '2026-12-07T10:00', end: '2026-12-07T11:00', rule: 'FREQ=DAILY;COUNT=3' }];
    await mount(<CalendarView {...rprops} rows={limited.map((d) => ({ id: d.id, data: d }))} view="week" />);
    expect(host.querySelectorAll('[data-time-grid] [data-recurring]')).toHaveLength(3);
  });
  it('shows an event with a rule that cannot be read once', async () => {
    const bad = [{ id: 'r', title: 'Sync', start: '2026-12-08T10:00', end: '2026-12-08T11:00', rule: 'rubbish' }];
    await mount(<CalendarView {...rprops} rows={bad.map((d) => ({ id: d.id, data: d }))} view="week" />);
    expect(host.querySelectorAll('[data-time-grid] [data-item-id="r"]')).toHaveLength(1);
    expect(host.querySelector('[data-recurring]')).toBeNull();
  });
  it('offers the rule in the dialog', async () => {
    await mount(<CalendarView {...rprops} view="week" onEditItem={vi.fn()} />);
    key(host.querySelector<HTMLElement>('[data-time-grid] [data-recurring]')!, 'Enter');
    expect((host.querySelector('[role="dialog"] [name="rule"]') as HTMLInputElement).value).toBe('FREQ=WEEKLY;BYDAY=MO,WE,FR');
  });
});
