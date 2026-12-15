import { describe, expect, it } from 'vitest';
import { ganttModel } from '../gantt';
import {
  ganttAddLink,
  ganttItemChanges,
  ganttItemRecord,
  ganttItemSpecs,
  ganttKeyAction,
  ganttProgressAt,
  ganttProgressBy,
  ganttLinksLoop,
  ganttLinkType,
  ganttRemoveLink,
  ganttResizeDates,
  ganttSnapDays,
} from '../views/gantt-edit';

const rows = (list: Array<Record<string, unknown>>) => list.map((d) => ({ id: d.id as string, data: d }));
const fields = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps' };
const opts = { generalLabel: 'General' };
// 2026-12-07 is a Monday
const tasksOf = (list: Array<Record<string, unknown>>, o: Record<string, unknown> = {}) => ganttModel(rows(list), fields, { ...opts, ...o }).tasks;
const A = { id: 'a', title: 'A', start: '2026-12-07', end: '2026-12-11' };

describe('ganttSnapDays', () => {
  it('rounds a drag to whole days, and at the month scale to weeks', () => {
    expect(ganttSnapDays(34 * 2 + 6, 'day')).toBe(2);
    expect(ganttSnapDays(-10, 'day')).toBe(0);
    expect(ganttSnapDays(20 * 3, 'week')).toBe(3);
    expect(ganttSnapDays(11 * 9, 'month')).toBe(7);
    expect(ganttSnapDays(11 * 3, 'month')).toBe(0);
  });
});

describe('ganttResizeDates', () => {
  it('moves the end or the start by days and leaves the other edge', () => {
    const [a] = tasksOf([A]);
    expect(ganttResizeDates(a, 'end', 2, false, undefined)).toEqual({ start: '2026-12-07', end: '2026-12-13' });
    expect(ganttResizeDates(a, 'start', -1, false, undefined)).toEqual({ start: '2026-12-06', end: '2026-12-11' });
    expect(ganttResizeDates(a, 'end', 0, false, undefined)).toBeNull();
  });
  it('does not let an edge pass the other', () => {
    const [a] = tasksOf([A]);
    expect(ganttResizeDates(a, 'end', -30, false, undefined)).toEqual({ start: '2026-12-07', end: '2026-12-07' });
    expect(ganttResizeDates(a, 'start', 30, false, undefined)).toEqual({ start: '2026-12-11', end: '2026-12-11' });
  });
  it('falls on a working day of the calendar, in the direction it moves', () => {
    const [a] = tasksOf([A]);
    const cal = { workWeek: [1, 2, 3, 4, 5] };
    // Friday plus one is Saturday, so the end goes on to Monday
    expect(ganttResizeDates(a, 'end', 1, false, cal)).toEqual({ start: '2026-12-07', end: '2026-12-14' });
    // Monday minus one is Sunday, so the start goes back to the Friday before
    expect(ganttResizeDates(a, 'start', -1, false, cal)).toEqual({ start: '2026-12-04', end: '2026-12-11' });
  });
  it('moves by working days of work with working hours', () => {
    const cal = { workWeek: [1, 2, 3, 4, 5], workHours: { start: '09:00', end: '17:00' } };
    const [a] = tasksOf([{ id: 'a', title: 'A', start: '2026-12-07T09:00', end: '2026-12-09T17:00' }], { calendar: cal });
    expect(ganttResizeDates(a, 'end', 1, true, cal)).toEqual({ start: '2026-12-07T09:00', end: '2026-12-10T17:00' });
    expect(ganttResizeDates(a, 'end', 3, true, cal)).toEqual({ start: '2026-12-07T09:00', end: '2026-12-14T17:00' });
    expect(ganttResizeDates(a, 'start', 1, true, cal)).toEqual({ start: '2026-12-08T09:00', end: '2026-12-09T17:00' });
  });
  it('leaves a milestone and a task with no dates alone', () => {
    const [m, u] = tasksOf([{ id: 'm', title: 'M', start: '2026-12-07', end: '2026-12-07' }, { id: 'u', title: 'U', start: '', end: '' }]);
    expect(ganttResizeDates(m, 'end', 1, false, undefined)).toBeNull();
    expect(ganttResizeDates(u, 'end', 1, false, undefined)).toBeNull();
  });
});

describe('links', () => {
  const list = tasksOf([A, { id: 'b', title: 'B', start: '2026-12-14', end: '2026-12-16', deps: 'a' }, { id: 'c', title: 'C', start: '2026-12-17', end: '2026-12-18', deps: 'bSS+1' }]);
  it('names the type by the ends the link joins', () => {
    expect(ganttLinkType('end', 'start')).toBe('FS');
    expect(ganttLinkType('start', 'start')).toBe('SS');
    expect(ganttLinkType('end', 'end')).toBe('FF');
    expect(ganttLinkType('start', 'end')).toBe('SF');
  });
  it('adds a link to the links a task has, as specs and as text', () => {
    expect(ganttAddLink(list, 'a', 'c', 'FF')).toEqual({ ok: true, links: [{ id: 'b', type: 'SS', lag: 1 }, { id: 'a', type: 'FF', lag: 0 }], value: 'bSS+1, aFF' });
    expect(ganttAddLink(list, 'c', 'a')).toMatchObject({ ok: false, reason: 'loop' });
    expect(ganttAddLink(list, 'a', 'c', 'SF')).toMatchObject({ ok: true });
  });
  it('refuses a loop and says its path', () => {
    expect(ganttAddLink(list, 'a', 'a')).toEqual({ ok: false, reason: 'loop', path: ['a', 'a'] });
    // a, b and c are in a line, so c cannot come before a
    const chain = tasksOf([A, { id: 'b', title: 'B', start: '2026-12-14', end: '2026-12-16', deps: 'a' }, { id: 'c', title: 'C', start: '2026-12-17', end: '2026-12-18', deps: 'b' }]);
    expect(ganttAddLink(chain, 'c', 'a')).toEqual({ ok: false, reason: 'loop', path: ['c', 'a', 'b', 'c'] });
  });
  it('refuses a link that is there already', () => {
    expect(ganttAddLink(list, 'a', 'b', 'SS')).toEqual({ ok: false, reason: 'exists' });
  });
  it('takes a link away', () => {
    expect(ganttRemoveLink(list, 'a', 'b')).toEqual({ links: [], value: '' });
    expect(ganttRemoveLink(list, 'b', 'c').value).toBe('');
  });
  it('finds the loop that the links typed into a task would make', () => {
    const chain = tasksOf([A, { id: 'b', title: 'B', start: '2026-12-14', end: '2026-12-16', deps: 'a' }, { id: 'c', title: 'C', start: '2026-12-17', end: '2026-12-18', deps: 'b' }]);
    expect(ganttLinksLoop(chain, 'a', [{ id: 'c', type: 'FS', lag: 0 }])).toEqual(['c', 'a', 'b', 'c']);
    expect(ganttLinksLoop(chain, 'a', [{ id: 'a', type: 'FS', lag: 0 }])).toEqual(['a', 'a']);
    expect(ganttLinksLoop(chain, 'c', [{ id: 'a', type: 'FS', lag: 0 }])).toBeNull();
  });
});

describe('the task box', () => {
  const f = { ...fields, groupField: 'group', ownerField: 'owner', progressField: 'pct', resourceField: 'who' };
  it('lists the fields that are set, with the links and resources as text', () => {
    expect(ganttItemSpecs(f, ['One']).filter((s) => s.field).map((s) => s.field)).toEqual(['title', 'start', 'end', 'group', 'owner', 'pct', 'who', 'deps']);
    expect(ganttItemSpecs(fields, []).filter((s) => s.field).map((s) => s.field)).toEqual(['title', 'start', 'end', 'deps']);
    const rec = ganttItemRecord({ deps: [{ id: 'a', type: 'SS', lag: 2 }, 'b'], who: [{ name: 'Ann', units: 0.5 }, 'Bob'] }, f);
    expect(rec).toEqual({ deps: 'aSS+2, b', who: 'Ann:50%, Bob' });
  });
  it('writes links back as an array when the row kept an array', () => {
    expect(ganttItemChanges({ deps: 'a, bSS' }, { deps: ['a'] }, f)).toEqual({ deps: ['a', 'bSS'] });
    expect(ganttItemChanges({ deps: 'a, bSS' }, { deps: 'a' }, f)).toEqual({ deps: 'a, bSS' });
    expect(ganttItemChanges({ deps: null }, { deps: ['a'] }, f)).toEqual({ deps: null });
  });
});

describe('ganttProgressAt', () => {
  it('turns a drag of the handle into a percentage that snaps to 5', () => {
    expect(ganttProgressAt(40, 0, 200)).toBe(40);
    expect(ganttProgressAt(40, 20, 200)).toBe(50);
    expect(ganttProgressAt(40, 12, 200)).toBe(45);
    expect(ganttProgressAt(40, 11, 200)).toBe(45);
    expect(ganttProgressAt(40, -400, 200)).toBe(0);
    expect(ganttProgressAt(40, 400, 200)).toBe(100);
  });
  it('keeps the start for a bar with no width', () => {
    expect(ganttProgressAt(40, 20, 0)).toBe(40);
  });
});

describe('ganttProgressBy', () => {
  it('steps the progress and stops at 0 and 100', () => {
    expect(ganttProgressBy(40, 10)).toBe(50);
    expect(ganttProgressBy(43, 10)).toBe(53);
    expect(ganttProgressBy(95, 10)).toBe(100);
    expect(ganttProgressBy(5, -10)).toBe(0);
  });
  it('is null when nothing changes', () => {
    expect(ganttProgressBy(100, 10)).toBeNull();
    expect(ganttProgressBy(0, -10)).toBeNull();
  });
});

describe('ganttKeyAction', () => {
  it('sets the progress with Alt and Up or Down Arrow', () => {
    expect(ganttKeyAction({ key: 'ArrowUp', altKey: true })).toEqual({ kind: 'progress', by: 10 });
    expect(ganttKeyAction({ key: 'ArrowDown', altKey: true })).toEqual({ kind: 'progress', by: -10 });
    expect(ganttKeyAction({ key: 'ArrowDown' })).toEqual({ kind: 'walk', to: 'next' });
  });
  it('moves by a day or a week, and walks the bars', () => {
    expect(ganttKeyAction({ key: 'ArrowRight' })).toEqual({ kind: 'shift', days: 1 });
    expect(ganttKeyAction({ key: 'ArrowLeft', shiftKey: true })).toEqual({ kind: 'shift', days: -7 });
    expect(ganttKeyAction({ key: 'ArrowDown' })).toEqual({ kind: 'walk', to: 'next' });
    expect(ganttKeyAction({ key: 'Home' })).toEqual({ kind: 'walk', to: 'first' });
  });
  it('resizes the end with Alt and Shift, and the start with Ctrl as well', () => {
    expect(ganttKeyAction({ key: 'ArrowRight', altKey: true, shiftKey: true })).toEqual({ kind: 'resize', edge: 'end', days: 1 });
    expect(ganttKeyAction({ key: 'ArrowLeft', altKey: true, shiftKey: true, ctrlKey: true })).toEqual({ kind: 'resize', edge: 'start', days: -1 });
    expect(ganttKeyAction({ key: 'ArrowLeft', altKey: true, shiftKey: true, metaKey: true })).toEqual({ kind: 'resize', edge: 'start', days: -1 });
  });
  it('opens the link box with L and the task box with Enter, but not with a modifier', () => {
    expect(ganttKeyAction({ key: 'l' })).toEqual({ kind: 'link' });
    expect(ganttKeyAction({ key: 'Enter' })).toEqual({ kind: 'open' });
    expect(ganttKeyAction({ key: 'l', ctrlKey: true })).toBeNull();
    expect(ganttKeyAction({ key: 'x' })).toBeNull();
  });
});
