/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;
type Rec = Record<string, unknown>;

// 2026-12-08 is a Tuesday
const COLUMNS = [
  { key: 'title', title: 'Title', width: 120 },
  { key: 'start', title: 'Start', width: 100 },
  { key: 'end', title: 'End', width: 100 },
  { key: 'who', title: 'Who', width: 100 },
  { key: 'rule', title: 'Rule', width: 100 },
  { key: 'skip', title: 'Skip', width: 100 },
];
const ROWS = [
  { id: 'a', title: 'Standup', start: '2026-12-08T09:00', end: '2026-12-08T09:30', who: 'Ann' },
  { id: 'b', title: 'Review', start: '2026-12-08T09:15', end: '2026-12-08T10:15', who: 'Bob' },
  { id: 'c', title: 'Offsite', start: '2026-12-09', end: '2026-12-10', who: '' },
  { id: 'd', title: 'Planning', start: '2026-12-08T14:00', end: '2026-12-08T15:00', who: 'Ann' },
  { id: 'e', title: 'Someday', start: null, end: null, who: '' },
];
const VIEW = { titleField: 'title', dateField: 'start', endField: 'end', year: 2026, month: 11, weekStart: 1, date: '2026-12-08' };

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const key = (node: Element, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const mouse = (target: EventTarget, type: string, init: MouseEventInit = {}) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));
const ev = (el: El, id: string) => q(el, `[data-time-grid] [data-item-id="${id}"]`)!;
const col = (el: El, i: number) => q(el, `[data-col="${i}"]`)!;
const SLOT = 22;
const drag = (node: Element, dy: number, dx = 0) => {
  mouse(node, 'pointerdown', { clientX: 100, clientY: 100 });
  mouse(window, 'pointermove', { clientX: 100 + dx, clientY: 100 + dy });
  mouse(window, 'pointerup', { clientX: 100 + dx, clientY: 100 + dy });
};
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function mount(extra: Rec = {}, opts: { rows?: Rec[]; attrs?: Record<string, string>; ready?: string } = {}): Promise<{ el: El; log: Array<[string, Rec]> }> {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(opts.attrs ?? {})) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = opts.rows ?? ROWS;
  const log: Array<[string, Rec]> = [];
  for (const n of ['cobalt-item-edit', 'cobalt-item-create', 'cobalt-item-delete']) el.addEventListener(n, (e) => log.push([n, (e as CustomEvent).detail]));
  el.calendarView = { ...VIEW, ...extra };
  await until(() => expect(q(el, opts.ready ?? '.cg-cal')).not.toBeNull());
  return { el, log };
}
const dayCell = (el: El, d: string) => q(el, `[data-day="${d}"]`)!;
const wait = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));

describe('calendarView month', () => {
  it('draws the month with the week starting on the day asked, and the events on the days they cover', async () => {
    const { el } = await mount();
    expect(q(el, '.cg-cal-title')!.textContent).toBe('December 2026');
    expect(all(el, '.cg-cal-days div').map((d) => d.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(all(el, '.cg-cal-day[data-day]')).toHaveLength(31);
    expect(dayCell(el, '2026-12-08').querySelectorAll('.cg-cal-ev')).toHaveLength(3);
    // The two day event is drawn on both days, named on the first
    expect(dayCell(el, '2026-12-09').querySelector('.cg-cal-ev')!.textContent).toBe('Offsite');
    expect(dayCell(el, '2026-12-10').querySelector('.cg-cal-ev')!.textContent).toBe('');
    expect(q(el, '.wrap')!.classList.contains('cg-board-mode')).toBe(true);
  });

  it('lists the events with no date apart', async () => {
    const { el } = await mount();
    expect(q(el, '.cg-cal-undated')!.textContent).toContain('Someday');
  });

  it('steps by a month, and shows no switcher unless it is given views', async () => {
    const { el } = await mount();
    expect(q(el, '[data-view-mode]')).toBeNull();
    all(el, '.cg-cal-tools .btn').find((b) => b.textContent?.includes('Next'))!.click();
    expect(q(el, '.cg-cal-title')!.textContent).toBe('January 2027');
  });

  it('moves an event a day by dragging it to another day, keeping the form of its date', async () => {
    const { el, log } = await mount();
    const node = dayCell(el, '2026-12-09').querySelector<HTMLElement>('.cg-cal-ev')!;
    expect(node.draggable).toBe(true);
    node.dispatchEvent(new Event('dragstart', { bubbles: true }));
    const target = dayCell(el, '2026-12-15');
    target.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'c', changes: { start: '2026-12-15', end: '2026-12-16' } }]]);
  });

  it('moves an event by Alt and an arrow key, and puts a card with no date on the day it is dropped on', async () => {
    const { el, log } = await mount();
    const node = dayCell(el, '2026-12-09').querySelector<HTMLElement>('.cg-cal-ev')!;
    key(node, 'ArrowDown', { altKey: true });
    key(node, 'ArrowLeft', { altKey: true });
    expect(log.map((l) => l[1].changes)).toEqual([{ start: '2026-12-16', end: '2026-12-17' }, { start: '2026-12-08', end: '2026-12-09' }]);
    await until(() => expect(q(el, '.cg-board-live')!.textContent).toContain('Offsite moved to'));
    const loose = q(el, '.cg-cal-undated [data-item-id="e"]')!;
    loose.dispatchEvent(new Event('dragstart', { bubbles: true }));
    const target = dayCell(el, '2026-12-20');
    target.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    expect(log.at(-1)).toEqual(['cobalt-item-edit', { rowId: 'e', changes: { start: '2026-12-20' } }]);
  });

  it('adds an event from a day, and opens an event with Enter, and writes only what changed', async () => {
    const { el, log } = await mount();
    (dayCell(el, '2026-12-03').querySelector('.cg-cal-plus') as HTMLElement).click();
    let dlg = q(el, '[role="dialog"]')!;
    expect(dlg.querySelector('.cg-dlg-h')!.textContent).toBe('Add item');
    const set = (name: string, v: string) => {
      const i = dlg.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      i.value = v;
      i.dispatchEvent(new Event('input'));
    };
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(dlg.querySelector('.cg-dlg-err')!.textContent).toBe('Title is needed');
    set('title', 'Dentist');
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(log).toEqual([['cobalt-item-create', { values: { title: 'Dentist', start: '2026-12-03', end: '2026-12-03' } }]]);
    key(dayCell(el, '2026-12-09').querySelector('.cg-cal-ev')!, 'Enter');
    dlg = q(el, '[role="dialog"]')!;
    set('end', '2026-12-12');
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(log.at(-1)).toEqual(['cobalt-item-edit', { rowId: 'c', changes: { end: '2026-12-12' } }]);
    key(dayCell(el, '2026-12-09').querySelector('.cg-cal-ev')!, 'Enter');
    dlg = q(el, '[role="dialog"]')!;
    set('start', '2026-12-30');
    dlg.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    expect(dlg.querySelector('.cg-dlg-err')!.textContent).toBe('The end is before the start');
  });

  it('offers nothing the options and read-only turn off', async () => {
    const { el, log } = await mount({ allow: { create: false, edit: false, delete: false } });
    expect(q(el, '.cg-cal-plus')).toBeNull();
    const node = dayCell(el, '2026-12-09').querySelector<HTMLElement>('.cg-cal-ev')!;
    expect(node.draggable).toBe(false);
    key(node, 'ArrowDown', { altKey: true });
    expect(log).toEqual([]);
    const ro = await mount({}, { attrs: { 'read-only': '' } });
    expect(q(ro.el, '.cg-cal-plus')).toBeNull();
  });

  it('turns Alt and the arrows round in right-to-left text', async () => {
    const { el, log } = await mount({}, { attrs: { dir: 'rtl' } });
    key(dayCell(el, '2026-12-09').querySelector('.cg-cal-ev')!, 'ArrowRight', { altKey: true });
    expect(log[0][1].changes).toEqual({ start: '2026-12-08', end: '2026-12-09' });
  });
});

describe('calendarView switcher, week and day', () => {
  it('opens in the view asked for, switches between them and steps by a week or a day', async () => {
    const { el } = await mount({ view: 'week', views: ['month', 'week', 'day'] }, { ready: '[data-time-grid]' });
    expect(q(el, '[data-view-mode="week"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(q(el, '.cg-cal-title')!.textContent).toBe('December 7, 2026 - December 13, 2026');
    all(el, '.cg-cal-tools .btn').find((b) => b.textContent?.includes('Next'))!.click();
    expect(q(el, '.cg-cal-title')!.textContent).toBe('December 14, 2026 - December 20, 2026');
    q(el, '[data-view-mode="day"]')!.click();
    await until(() => expect(q(el, '[data-time-grid="day"]')).not.toBeNull());
    all(el, '.cg-cal-tools .btn').find((b) => b.textContent?.includes('Next'))!.click();
    expect(q(el, '.cg-cal-title')!.textContent).toBe('December 16, 2026');
    q(el, '[data-view-mode="month"]')!.click();
    expect(q(el, '.cg-cal-title')!.textContent).toBe('December 2026');
  });

  it('puts each event in its day, all day ones in a strip, and overlapping ones side by side', async () => {
    const { el } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    expect(q(el, '[data-all-day]')!.textContent).toContain('Offsite');
    expect(col(el, 1).querySelectorAll('[data-item-id]')).toHaveLength(3);
    const a = ev(el, 'a');
    const b = ev(el, 'b');
    expect(a.style.width).toBe('calc(50% - 3px)');
    expect(a.style.insetInlineStart).not.toBe(b.style.insetInlineStart);
    // 09:00 at 22 pixels for 30 minutes
    expect(a.style.top).toBe(`${18 * SLOT}px`);
    expect(a.style.height).toBe(`${SLOT}px`);
    // The name is what is drawn, and then the day and the rest
    expect(a.textContent).toBe('Standup, December 8, 2026 9:00 AM - 9:30 AM');
  });

  it('limits the hours and honours the slot size', async () => {
    const { el } = await mount({ view: 'week', dayStartHour: 8, dayEndHour: 12, slotMinutes: 60 }, { ready: '[data-time-grid]' });
    expect(col(el, 1).style.height).toBe(`${4 * SLOT}px`);
    expect(q(el, '[data-time-grid] [data-item-id="d"]')).toBeNull();
  });

  it('moves an event by dragging, snapped to a slot, keeping its length and form', async () => {
    const { el, log } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    drag(ev(el, 'd'), SLOT * 2);
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'd', changes: { start: '2026-12-08T15:00', end: '2026-12-08T16:00' } }]]);
  });

  it('ignores a tiny drag and opens the box instead, and drops a cancelled drag', async () => {
    const { el, log } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    drag(ev(el, 'd'), 1);
    expect(log).toEqual([]);
    expect(q(el, '[role="dialog"]')).not.toBeNull();
    key(q(el, '[role="dialog"]')!, 'Escape');
    mouse(ev(el, 'd'), 'pointerdown', { clientX: 1, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 1, clientY: 200 });
    window.dispatchEvent(new Event('pointercancel'));
    mouse(window, 'pointerup');
    expect(log).toEqual([]);
  });

  it('shows the event at its new time while it is dragged', async () => {
    const { el } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    mouse(ev(el, 'd'), 'pointerdown', { clientX: 100, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 100, clientY: 100 + SLOT });
    expect(ev(el, 'd').dataset.eventStart).toBe('2026-12-08T14:30');
    mouse(window, 'pointerup');
  });

  it('resizes from the bottom handle, never below a slot', async () => {
    const { el, log } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    drag(ev(el, 'd').querySelector('[data-resize-handle]')!, SLOT);
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'd', changes: { end: '2026-12-08T15:30' } }]]);
    drag(ev(el, 'd').querySelector('[data-resize-handle]')!, -SLOT * 20);
    expect(log.at(-1)).toEqual(['cobalt-item-edit', { rowId: 'd', changes: { end: '2026-12-08T14:30' } }]);
  });

  it('moves to another day when dragged to another column', async () => {
    const { el, log } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    // The columns are drawn again at each move, so the sizes come from the prototype
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const i = Number(this.dataset?.col ?? 0);
      return { left: i * 100, right: i * 100 + 100, width: 100, top: 0 } as DOMRect;
    });
    mouse(ev(el, 'd'), 'pointerdown', { clientX: 150, clientY: 100 });
    mouse(window, 'pointermove', { clientX: 250, clientY: 100 });
    mouse(window, 'pointerup', { clientX: 250, clientY: 100 });
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'd', changes: { start: '2026-12-09T14:00', end: '2026-12-09T15:00' } }]]);
  });

  it('moves and resizes from the keyboard, and does not take a bare arrow', async () => {
    const { el, log } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    key(ev(el, 'd'), 'ArrowDown', { altKey: true });
    expect(log.at(-1)![1].changes).toEqual({ start: '2026-12-08T14:30', end: '2026-12-08T15:30' });
    key(ev(el, 'd'), 'ArrowDown', { altKey: true, shiftKey: true });
    expect(log.at(-1)![1].changes).toEqual({ end: '2026-12-08T15:30' });
    key(ev(el, 'd'), 'ArrowRight', { altKey: true });
    expect(log.at(-1)![1].changes).toEqual({ start: '2026-12-09T14:00', end: '2026-12-09T15:00' });
    const n = log.length;
    key(ev(el, 'd'), 'ArrowDown');
    expect(log).toHaveLength(n);
  });

  it('opens a new event at the slot that was clicked, with the times in the box', async () => {
    const { el } = await mount({ view: 'week' }, { ready: '[data-time-grid]' });
    const c = col(el, 4);
    c.getBoundingClientRect = () => ({ top: 0 } as DOMRect);
    mouse(c, 'click', { clientY: SLOT * 20 + 3 });
    const dlg = q(el, '[role="dialog"]')!;
    expect(dlg.querySelector<HTMLInputElement>('[name="start"]')!.value).toBe('2026-12-11T10:00');
    expect(dlg.querySelector<HTMLInputElement>('[name="start"]')!.type).toBe('datetime-local');
    expect(dlg.querySelector<HTMLInputElement>('[name="end"]')!.value).toBe('2026-12-11T10:30');
  });

  it('is read only without the right to edit', async () => {
    const { el, log } = await mount({ view: 'week', allow: { edit: false } }, { ready: '[data-time-grid]' });
    drag(ev(el, 'd'), SLOT * 2);
    key(ev(el, 'd'), 'ArrowDown', { altKey: true });
    expect(log).toEqual([]);
    expect(ev(el, 'd').querySelector('[data-resize-handle]')).toBeNull();
  });

  it('has a column for each resource and one for events with none, and moves between them', async () => {
    const { el, log } = await mount({ view: 'day', resourceField: 'who' }, { ready: '[data-time-grid]' });
    expect(all(el, '[data-col-head]').map((h) => h.textContent)).toEqual(['Ann', 'Bob']);
    key(ev(el, 'a'), 'ArrowRight', { altKey: true });
    expect(log.at(-1)).toEqual(['cobalt-item-edit', { rowId: 'a', changes: { who: 'Bob' } }]);
    key(ev(el, 'a'), 'ArrowLeft', { altKey: true });
    expect(log).toHaveLength(1);
    // A day with an event that names no resource gets a column for those
    const next = await mount({ view: 'day', resourceField: 'who', date: '2026-12-09' }, { ready: '[data-time-grid]' });
    expect(all(next.el, '[data-col-head]').map((h) => h.textContent)).toEqual(['Unassigned']);
  });

  it('uses the order and the list of resources given, and takes a new event\'s resource from the column', async () => {
    const { el } = await mount({ view: 'day', resourceField: 'who', resources: ['Bob', 'Ann'] }, { ready: '[data-time-grid]' });
    expect(all(el, '[data-col-head]').map((h) => h.textContent)).toEqual(['Bob', 'Ann']);
    const c = col(el, 1);
    c.getBoundingClientRect = () => ({ top: 0 } as DOMRect);
    mouse(c, 'click', { clientY: 5 });
    expect(q(el, '[role="dialog"] [name="who"]')!.getAttribute('list')).not.toBeNull();
    expect((q(el, '[role="dialog"] [name="who"]') as HTMLInputElement).value).toBe('Ann');
  });
});

describe('calendarView repeating events', () => {
  const REPEAT = [
    { id: 'r', title: 'Gym', start: '2026-12-07T07:00', end: '2026-12-07T08:00', who: '', rule: 'FREQ=WEEKLY;BYDAY=MO,WE', skip: '2026-12-09T07:00' },
  ];
  const week = { view: 'week', recurrenceField: 'rule', exceptionField: 'skip' };

  it('draws each occurrence, leaves out an exception and marks them', async () => {
    const { el } = await mount(week, { rows: REPEAT, ready: '[data-time-grid]' });
    expect(all(el, '[data-time-grid] [data-recurring]').map((n) => n.dataset.eventStart)).toEqual(['2026-12-07T07:00']);
    expect(ev(el, 'r').textContent).toContain('Repeats');
    const month = await mount({ recurrenceField: 'rule', exceptionField: 'skip' }, { rows: REPEAT });
    expect(all(month.el, '.cg-cal-ev[data-recurring]').map((n) => n.closest<HTMLElement>('[data-day]')!.dataset.day)).toEqual(['2026-12-07', '2026-12-14', '2026-12-16', '2026-12-21', '2026-12-23', '2026-12-28', '2026-12-30']);
  });

  it('asks which ones, and writes an exception and a detached event for this one', async () => {
    const { el, log } = await mount(week, { rows: REPEAT, ready: '[data-time-grid]' });
    drag(ev(el, 'r'), SLOT * 2);
    const dlg = q(el, '[data-scope-dialog]')!;
    expect([...dlg.querySelectorAll('[data-scope]')].map((b) => (b as HTMLElement).dataset.scope)).toEqual(['one', 'following', 'all']);
    (dlg.querySelector('[data-scope="one"]') as HTMLElement).click();
    expect(log.map((l) => l[0])).toEqual(['cobalt-item-edit', 'cobalt-item-create']);
    expect(String(log[0][1].changes && (log[0][1].changes as Rec).skip)).toContain('2026-12-07T07:00');
    expect((log[1][1].values as Rec).rule).toBeUndefined();
    expect((log[1][1].values as Rec).start).toBe('2026-12-07T08:00');
  });

  it('moves the whole series when all is picked, does nothing on cancel, and follows occurrenceScope without asking', async () => {
    const { el, log } = await mount(week, { rows: REPEAT, ready: '[data-time-grid]' });
    drag(ev(el, 'r'), SLOT * 2);
    (q(el, '[data-scope="all"]') as HTMLElement).click();
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'r', changes: { start: '2026-12-07T08:00', end: '2026-12-07T09:00' } }]]);
    drag(ev(el, 'r'), SLOT * 2);
    key(q(el, '[data-scope-dialog]')!, 'Escape');
    expect(log).toHaveLength(1);
    el.calendarView = { ...VIEW, ...week, occurrenceScope: 'all' };
    await wait();
    drag(ev(el, 'r'), SLOT * 2);
    expect(q(el, '[data-scope-dialog]')).toBeNull();
    expect(log).toHaveLength(2);
  });

  it('moves the whole series without asking when it cannot write the other forms', async () => {
    const { el, log } = await mount({ ...week, allow: { create: false } }, { rows: REPEAT, ready: '[data-time-grid]' });
    drag(ev(el, 'r'), SLOT * 2);
    expect(q(el, '[data-scope-dialog]')).toBeNull();
    expect(log).toHaveLength(1);
  });

  it('deletes one occurrence as an exception and the series on all', async () => {
    const { el, log } = await mount(week, { rows: REPEAT, ready: '[data-time-grid]' });
    key(ev(el, 'r'), 'Enter');
    const del = q(el, '.cg-dlg-del')!;
    del.click();
    del.click();
    (q(el, '[data-scope="one"]') as HTMLElement).click();
    expect(log.map((l) => l[0])).toEqual(['cobalt-item-edit']);
    key(ev(el, 'r'), 'Enter');
    q(el, '.cg-dlg-del')!.click();
    q(el, '.cg-dlg-del')!.click();
    (q(el, '[data-scope="all"]') as HTMLElement).click();
    expect(log.at(-1)).toEqual(['cobalt-item-delete', { rowId: 'r' }]);
  });
});

describe('calendarView repeating events: boxes, rules and abilities', () => {
  const REPEAT = [{ id: 'r', title: 'Gym', start: '2026-12-07T07:00', end: '2026-12-07T08:00', who: '', rule: 'FREQ=WEEKLY;BYDAY=MO,WE', skip: '' }];
  const later = { view: 'week', recurrenceField: 'rule', exceptionField: 'skip', date: '2026-12-14' };
  const submit = (el: El) => q(el, '[role="dialog"] form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const type = (el: El, name: string, value: string) => {
    const input = q(el, `[role="dialog"] [name="${name}"]`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('shows the date of the occurrence in its box, and asks which ones a change reaches', async () => {
    const { el, log } = await mount(later, { rows: REPEAT, ready: '[data-time-grid]' });
    key(ev(el, 'r'), 'Enter');
    expect((q(el, '[role="dialog"] [name="start"]') as HTMLInputElement).value).toBe('2026-12-14T07:00');
    type(el, 'title', 'Gym 2');
    submit(el);
    expect(log).toEqual([]);
    (q(el, '[data-scope="one"]') as HTMLElement).click();
    expect(log.map((l) => l[0])).toEqual(['cobalt-item-edit', 'cobalt-item-create']);
    expect(String((log[0][1].changes as Rec).skip)).toContain('2026-12-14T07:00');
    expect(log[1][1].values).toMatchObject({ title: 'Gym 2', start: '2026-12-14T07:00' });
  });

  it('writes a title change to the series for all, without moving its dates', async () => {
    const { el, log } = await mount({ ...later, occurrenceScope: 'all' }, { rows: REPEAT, ready: '[data-time-grid]' });
    key(ev(el, 'r'), 'Enter');
    type(el, 'title', 'Gym 2');
    submit(el);
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'r', changes: { title: 'Gym 2' } }]]);
  });

  it('moves the days of the rule with the start when the series moves by a day', async () => {
    const { el, log } = await mount({ recurrenceField: 'rule', exceptionField: 'skip', occurrenceScope: 'all' }, { rows: REPEAT });
    const first = all(el, '.cg-cal-ev[data-recurring]')[1];
    key(first, 'ArrowRight', { altKey: true });
    expect(log).toEqual([['cobalt-item-edit', { rowId: 'r', changes: { start: '2026-12-08T07:00', end: '2026-12-08T08:00', rule: 'FREQ=WEEKLY;BYDAY=TU,TH' } }]]);
  });

  it('deletes the series without asking when it can only edit for a later occurrence but not delete', async () => {
    const { el, log } = await mount({ ...later, allow: { edit: false } }, { rows: REPEAT, ready: '[data-time-grid]' });
    key(ev(el, 'r'), 'Enter');
    q(el, '.cg-dlg-del')!.click();
    q(el, '.cg-dlg-del')!.click();
    expect(q(el, '[data-scope-dialog]')).toBeNull();
    expect(log).toEqual([['cobalt-item-delete', { rowId: 'r' }]]);
  });
});

describe('calendarView with a paged grid', () => {
  it('shows every event the filters leave, as the pager is hidden', async () => {
    const { el } = await mount({}, { rows: ROWS });
    el.gridEngine.setPagination({ enabled: true, pageSize: 1 });
    await until(() => expect(all(el, '.cg-cal-ev').length).toBeGreaterThanOrEqual(4));
  });
});

describe('calendarView lifecycle', () => {
  it('goes back to the table when the property is cleared, and each load of a board waits for its property', async () => {
    const { el } = await mount();
    el.calendarView = undefined;
    await until(() => expect(q(el, '.cg-cal')).toBeNull());
    expect(q(el, '.wrap')!.classList.contains('cg-board-mode')).toBe(false);
    const bare = document.createElement('cobalt-grid') as El;
    document.body.append(bare);
    bare.columns = COLUMNS;
    bare.rows = ROWS;
    await wait(50);
    expect(q(bare, '.cg-board')).toBeNull();
  });

  it('shows the calendar in the language of the locale option', async () => {
    const { el } = await mount({ locale: 'de-DE', weekStart: undefined });
    expect(q(el, '.cg-cal-title')!.textContent).toBe('Dezember 2026');
    // The week of a German calendar starts on Monday, and the weekday names are German
    expect(all(el, '.cg-cal-days div')[0].textContent).toBe('Mo');
    expect(all(el, '.cg-cal-days div')[6].textContent).toBe('So');
  });
});
