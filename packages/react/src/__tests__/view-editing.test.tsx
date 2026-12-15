import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CalendarView, GanttView, KanbanView } from '../index';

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

const data = [
  { id: 'a', title: 'Alpha', start: '2026-12-08', end: '2026-12-10', lane: 'Todo', done: 20 },
  { id: 'b', title: 'Beta', start: '2026-12-09T14:30', end: '', lane: 'Done', done: 100 },
  { id: 'c', title: 'Gamma', start: '', end: '', lane: 'Todo', done: 0 },
];
const rows = data.map((d) => ({ id: d.id, data: d }));
const calendar = { rows, titleField: 'title', dateField: 'start', year: 2026, month: 11 };
const kanban = { rows, titleField: 'title', laneField: 'lane', progressField: 'done' };
const gantt = { rows, titleField: 'title', startField: 'start', endField: 'end' };
const handlers = () => ({ onEditItem: vi.fn(), onCreateItem: vi.fn(), onDeleteItem: vi.fn() });

const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]');
const field = (name: string) => dialog()!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const type = (name: string, value: string) =>
  act(() => {
    const el = field(name);
    const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
const press = (text: string, within: ParentNode = host) => {
  const b = [...within.querySelectorAll('button')].find((x) => x.textContent!.includes(text))!;
  act(() => b.click());
};
const item = (id: string) => host.querySelector<HTMLElement>(`[data-item-id="${id}"]`)!;
const day = (d: string) => host.querySelector<HTMLElement>(`[data-day="${d}"]`)!;
const fire = (el: Element, name: string) => act(() => void el.dispatchEvent(new Event(name, { bubbles: true, cancelable: true })));
const key = (el: Element, init: KeyboardEventInit) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));

describe('views with no editing props', () => {
  it('stay read only', () => {
    mount(<CalendarView {...calendar} />);
    expect(item('a').draggable).toBe(false);
    expect(item('a').hasAttribute('tabindex')).toBe(false);
    act(() => day('2026-12-15').click());
    expect(dialog()).toBeNull();
    mount(<KanbanView {...kanban} />);
    act(() => item('a').click());
    expect(dialog()).toBeNull();
    mount(<GanttView {...gantt} />);
    expect(host.textContent).not.toContain('Add item');
  });
});

describe('calendar', () => {
  it('moves both dates when an event is dragged, from whichever day it is held by', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} endField="end" {...h} />);
    // Held by its second day
    const second = day('2026-12-09').querySelector('[data-item-id="a"]')!;
    fire(second, 'dragstart');
    fire(day('2026-12-16'), 'dragover');
    fire(day('2026-12-16'), 'drop');
    expect(h.onEditItem.mock.calls).toEqual([['a', { start: '2026-12-15', end: '2026-12-17' }]]);
  });

  it('keeps the time of day, and gives an undated event a day', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} {...h} />);
    fire(item('b'), 'dragstart');
    fire(day('2026-12-11'), 'drop');
    expect(h.onEditItem).toHaveBeenLastCalledWith('b', { start: '2026-12-11T14:30' });
    fire(item('c'), 'dragstart');
    fire(day('2026-12-20'), 'drop');
    expect(h.onEditItem).toHaveBeenLastCalledWith('c', { start: '2026-12-20' });
  });

  it('does nothing when an event is dropped where it was', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} {...h} />);
    fire(item('a'), 'dragstart');
    fire(day('2026-12-08'), 'drop');
    expect(h.onEditItem).not.toHaveBeenCalled();
  });

  it('moves by keyboard, and follows an event into another month', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} {...h} />);
    key(item('a'), { key: 'ArrowDown', altKey: true });
    expect(h.onEditItem).toHaveBeenLastCalledWith('a', { start: '2026-12-15' });
    key(item('a'), { key: 'ArrowUp', altKey: true });
    expect(h.onEditItem).toHaveBeenLastCalledWith('a', { start: '2026-12-01' });
    mount(<CalendarView {...calendar} rows={[{ id: 'a', data: { ...data[0]!, start: '2026-12-31' } }]} {...h} />);
    key(item('a'), { key: 'ArrowRight', altKey: true });
    expect(host.textContent).toContain('January 2027');
  });

  it('opens on a click, and reports only what changed', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} endField="end" {...h} />);
    act(() => item('a').click());
    expect(field('title').value).toBe('Alpha');
    expect(document.activeElement).toBe(field('title'));
    type('title', 'Alpha 2');
    press('Save');
    expect(h.onEditItem.mock.calls).toEqual([['a', { title: 'Alpha 2' }]]);
    expect(dialog()).toBeNull();
  });

  it('adds an event on the day that is clicked', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} endField="end" {...h} />);
    act(() => day('2026-12-22').click());
    press('Save');
    expect(dialog()!.textContent).toContain('Title is needed');
    type('title', 'New');
    type('end', '2026-12-20');
    press('Save');
    expect(dialog()!.textContent).toContain('The end is before the start');
    type('end', '2026-12-23');
    press('Save');
    expect(h.onCreateItem.mock.calls).toEqual([[{ title: 'New', start: '2026-12-22', end: '2026-12-23' }]]);
  });

  it('asks before it deletes, and Escape closes', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} {...h} />);
    act(() => item('a').click());
    press('Delete');
    expect(h.onDeleteItem).not.toHaveBeenCalled();
    press('Confirm delete');
    expect(h.onDeleteItem.mock.calls).toEqual([['a']]);
    act(() => item('a').click());
    key(field('title'), { key: 'Escape' });
    expect(dialog()).toBeNull();
  });

  it('draws an event on every day it covers, joined across the week', () => {
    mount(<CalendarView {...calendar} endField="end" />);
    const days = [...host.querySelectorAll('[data-day]')].filter((d) => d.querySelector('[data-item-id="a"]'));
    expect(days.map((d) => d.getAttribute('data-day'))).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
    expect(host.textContent!.split('Alpha').length - 1).toBe(1);
    // Beta shares the 9th, so it goes on the second line
    expect([...day('2026-12-09').querySelectorAll('[title]')].map((e) => e.getAttribute('title'))).toEqual(['Add item', 'Alpha', 'Beta'].slice(1));
  });
});

describe('calendar, after review', () => {
  it('stays in the month on screen when an event began in an earlier one', () => {
    const h = handlers();
    const long = [{ id: 'a', data: { ...data[0]!, start: '2026-12-14', end: '2027-01-15' } }];
    mount(<CalendarView {...calendar} rows={long} endField="end" year={2027} month={0} {...h} />);
    key(host.querySelector('[data-item-id="a"][tabindex="0"]')!, { key: 'ArrowRight', altKey: true });
    expect(h.onEditItem.mock.calls).toEqual([['a', { start: '2026-12-15', end: '2027-01-16' }]]);
    expect(host.textContent).toContain('January 2027');
  });

  it('does not add an event when one is clicked', () => {
    mount(<CalendarView {...calendar} onCreateItem={vi.fn()} />);
    act(() => item('a').click());
    expect(dialog()).toBeNull();
  });

  it('reports only what the user changed when the row changes meanwhile', () => {
    const h = handlers();
    const spaced = (done: number) => [{ id: 'a', data: { ...data[0]!, owner: 'Ana ', done } }];
    mount(<KanbanView {...kanban} subtitleField="owner" rows={spaced(20)} {...h} />);
    act(() => item('a').click());
    mount(<KanbanView {...kanban} subtitleField="owner" rows={spaced(60)} {...h} />);
    type('title', 'New name');
    press('Save');
    expect(h.onEditItem.mock.calls).toEqual([['a', { title: 'New name' }]]);
  });

  it('leaves focus alone once the user has moved on', () => {
    mount(<CalendarView {...calendar} {...handlers()} />);
    const other = document.createElement('input');
    document.body.appendChild(other);
    act(() => item('a').focus());
    key(item('a'), { key: 'ArrowRight', altKey: true });
    other.focus();
    mount(<CalendarView {...calendar} {...handlers()} />);
    expect(document.activeElement).toBe(other);
  });
});

describe('kanban', () => {
  it('gives a lane back as the data holds it', () => {
    const h = handlers();
    const byNumber = [1, 2].map((n) => ({ id: `n${n}`, data: { title: `N${n}`, lane: n } }));
    mount(<KanbanView rows={byNumber} titleField="title" laneField="lane" {...h} />);
    act(() => item('n1').click());
    type('lane', '2');
    press('Save');
    expect(h.onEditItem.mock.calls).toEqual([['n1', { lane: 2 }]]);
  });


  it('edits, adds in a lane, deletes, and moves by keyboard', () => {
    const h = { ...handlers(), onMoveCard: vi.fn() };
    mount(<KanbanView {...kanban} {...h} />);
    key(item('a'), { key: 'Enter' });
    type('lane', 'Done');
    type('done', '250');
    press('Save');
    expect(h.onEditItem.mock.calls).toEqual([['a', { lane: 'Done', done: 100 }]]);
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Add item: Done"]')!.click());
    type('title', 'New');
    press('Save');
    expect(h.onCreateItem.mock.calls).toEqual([[{ title: 'New', lane: 'Done' }]]);
    act(() => item('b').click());
    press('Delete');
    press('Confirm delete');
    expect(h.onDeleteItem.mock.calls).toEqual([['b']]);
    key(item('a'), { key: 'ArrowRight', altKey: true });
    expect(h.onMoveCard.mock.calls).toEqual([['a', 'Done', { index: 1, beforeId: null }]]);
  });

  it('lets an item be deleted but not changed', () => {
    const onDeleteItem = vi.fn();
    mount(<KanbanView {...kanban} onDeleteItem={onDeleteItem} />);
    act(() => item('a').click());
    expect(field('title').disabled).toBe(true);
    expect(dialog()!.textContent).not.toContain('Save');
  });
});

describe('gantt', () => {
  it('edits from the list, adds and deletes', () => {
    const h = handlers();
    mount(<GanttView {...gantt} {...h} />);
    act(() => item('a').click());
    type('end', '2026-12-12');
    press('Save');
    expect(h.onEditItem.mock.calls).toEqual([['a', { end: '2026-12-12' }]]);
    press('Add item');
    type('title', 'New');
    type('start', '2026-12-01');
    type('end', '2026-12-02');
    press('Save');
    expect(h.onCreateItem.mock.calls).toEqual([[{ title: 'New', start: '2026-12-01', end: '2026-12-02' }]]);
  });

  it('can add the first task to an empty chart', () => {
    mount(<GanttView {...gantt} rows={[]} {...handlers()} />);
    press('Add item');
    expect(dialog()).not.toBeNull();
  });
});

it('labels fields from their names, or as told', () => {
  mount(<CalendarView {...calendar} dateField="startDate" fieldLabels={{ title: 'Name' }} {...handlers()} />);
  act(() => day('2026-12-01').click());
  expect(dialog()!.textContent).toContain('Start date');
  expect(dialog()!.textContent).toContain('Name');
});

describe('calendar, said to a screen reader', () => {
  it('says the new day of an event moved in the month view', () => {
    const h = handlers();
    mount(<CalendarView {...calendar} locale="en-GB" {...h} />);
    key(host.querySelector('[data-item-id="a"][tabindex="0"]')!, { key: 'ArrowRight', altKey: true });
    expect(host.querySelector('[role="status"][aria-live="polite"]')!.textContent).toBe('Alpha moved to 9 December 2026');
  });

  it('says nothing when the calendar cannot be edited', () => {
    mount(<CalendarView {...calendar} onDeleteItem={vi.fn()} />);
    key(host.querySelector('[data-item-id="a"][tabindex="0"]')!, { key: 'ArrowRight', altKey: true });
    expect(host.querySelector('[role="status"][aria-live="polite"]')!.textContent).toBe('');
  });
});
