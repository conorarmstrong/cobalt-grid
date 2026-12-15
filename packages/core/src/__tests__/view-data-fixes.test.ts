import { describe, expect, it } from 'vitest';
import { GANTT_DAY_MS as DAY_MS, ganttLinkGraph, ganttModel, ganttScale, ganttShiftDates, ganttAssignments, ganttItems, ganttCriticalIds } from '../index';
import {
  ganttAddLink,
  ganttKeyAction,
  ganttLinksLoop,
  ganttResizeDates,
  kanbanPlace,
  occurrenceBoxChanges,
  occurrenceBoxRecord,
  occurrenceEdit,
  planOccurrenceChange,
  planOccurrenceDelete,
  scopeChoice,
  timeGridColumns,
  timeGridOccurrences,
} from '../internal/lazy';

const row = (id: number | string, data: Record<string, unknown>) => ({ id, data });
const day = (y: number, m: number, d: number, h = 0, min = 0) => Date.UTC(y, m - 1, d, h, min);

describe('kanbanPlace with cards that have no order', () => {
  const cell = [row(1, { n: 1 }), row(2, {}), row(3, {})];
  it('does not put a card first when it is dropped among cards with no order', () => {
    const move = kanbanPlace(cell, 9, 2, 'n');
    expect(move.index).toBe(2);
    // Every card of the cell is given a number, so the card stays between the second and the third
    expect(move.order).toBe(3);
    expect(move.renumber).toEqual([{ id: 2, order: 2 }, { id: 3, order: 4 }]);
  });
  it('puts a card after the last numbered card and before the cards with none without renumbering', () => {
    expect(kanbanPlace(cell, 9, 1, 'n')).toEqual({ index: 1, beforeId: 2, order: 2 });
    expect(kanbanPlace([row(2, {}), row(3, {})], 9, 0, 'n')).toEqual({ index: 0, beforeId: 2, order: 0 });
  });
  it('renumbers when two neighbours share a number', () => {
    const tied = [row(1, { n: 2 }), row(2, { n: 2 })];
    const move = kanbanPlace(tied, 9, 1, 'n');
    expect(move.order).toBe(2);
    expect(move.renumber).toEqual([{ id: 2, order: 3 }, { id: 1, order: 1 }].sort((a, b) => (a.id as number) - (b.id as number)));
  });
  it('gives a place for an index that is not a number', () => {
    expect(kanbanPlace(cell, 9, Number.NaN).index).toBe(3);
    expect(kanbanPlace(cell, 9, Number.NaN, 'n').index).toBe(3);
  });
});

describe('moving a repeating event with the series', () => {
  const series = { dateField: 'd', endField: 'e', recurrenceField: 'r', exceptionField: 'x' };
  // 2026-12-07 is a Monday
  const rec = { d: '2026-12-07T09:00', e: '2026-12-07T10:00', r: 'FREQ=WEEKLY;BYDAY=MO,WE', x: '' };
  const occ = { startMs: day(2026, 12, 14, 9), allDay: false, rowStartMs: day(2026, 12, 7, 9), rowEndMs: day(2026, 12, 7, 10) };
  const next = { startMs: day(2026, 12, 15, 9), endMs: day(2026, 12, 15, 10) };
  it('moves BYDAY with the series for scope all', () => {
    const plan = occurrenceEdit(rec, series, occ, next, { d: '2026-12-08T09:00', e: '2026-12-08T10:00' }, 'all')!;
    expect(plan.edit).toEqual({ d: '2026-12-08T09:00', e: '2026-12-08T10:00', r: 'FREQ=WEEKLY;BYDAY=TU,TH' });
  });
  it('moves BYDAY with the new series for scope following', () => {
    const plan = occurrenceEdit(rec, series, occ, next, {}, 'following')!;
    expect(plan.create).toMatchObject({ d: '2026-12-15T09:00', r: 'FREQ=WEEKLY;BYDAY=TU,TH' });
    expect(String(plan.edit!.r)).toContain('UNTIL=');
  });
  it('moves BYMONTHDAY with the series', () => {
    const monthly = { ...rec, r: 'FREQ=MONTHLY;BYMONTHDAY=7,21' };
    const o = { ...occ, startMs: day(2027, 1, 7, 9) };
    const plan = occurrenceEdit(monthly, series, o, { startMs: day(2027, 1, 8, 9), endMs: day(2027, 1, 8, 10) }, { d: '2026-12-08T09:00' }, 'all')!;
    expect(plan.edit!.r).toBe('FREQ=MONTHLY;BYMONTHDAY=8,22');
  });
  it('leaves a rule that names no days as it is, for the caller to write the dates', () => {
    expect(occurrenceEdit({ ...rec, r: 'FREQ=WEEKLY' }, series, occ, next, { d: 'x' }, 'all')).toBeNull();
  });
  it('moves just the occurrence when the rule cannot move', () => {
    const nth = { ...rec, r: 'FREQ=MONTHLY;BYDAY=2MO' };
    const plan = occurrenceEdit(nth, series, occ, next, {}, 'all')!;
    expect(plan.edit).toEqual({ x: ['2026-12-14T09:00'] });
    expect(plan.create).toMatchObject({ d: '2026-12-15T09:00' });
    const f = planOccurrenceChange(nth, series, occ, next, 'following')!;
    expect(f.create).not.toHaveProperty('r');
  });
  it('does not touch the rule when only the time moves', () => {
    const later = { startMs: day(2026, 12, 14, 10), endMs: day(2026, 12, 14, 11) };
    expect(occurrenceEdit(rec, series, occ, later, { d: '2026-12-07T10:00' }, 'all')).toBeNull();
  });
});

describe('deleting from a series', () => {
  const series = { dateField: 'd', recurrenceField: 'r', exceptionField: 'x' };
  const first = { startMs: 10, rowStartMs: 10 };
  const later = { startMs: 20, rowStartMs: 10 };
  it('needs delete for the first occurrence and edit for a later one', () => {
    const edit = { canEdit: true, canCreate: false, canDelete: false };
    const del = { canEdit: false, canCreate: false, canDelete: true };
    expect(scopeChoice('delete', edit, series, 'following', later)).toEqual({ scope: 'following' });
    expect(scopeChoice('delete', edit, series, 'following', first)).toEqual({ scope: 'all' });
    expect(scopeChoice('delete', del, series, 'following', first)).toEqual({ scope: 'following' });
    expect(scopeChoice('delete', del, series, 'following', later)).toEqual({ scope: 'all' });
  });
  it('does not delete the whole row for one occurrence of a series without exceptions', () => {
    const occ = { startMs: 20, allDay: true, rowStartMs: 10, rowEndMs: 11 };
    expect(planOccurrenceDelete({ d: '2026-12-07', r: 'FREQ=DAILY' }, { dateField: 'd', recurrenceField: 'r' }, occ, 'one')).toBeNull();
  });
});

describe('the item box for one occurrence', () => {
  const fields = { dateField: 'd', endField: 'e', recurrenceField: 'r' };
  const rec = { t: 'Stand-up', d: '2026-12-07T09:00', e: '2026-12-07T09:30', r: 'FREQ=WEEKLY;BYDAY=MO' };
  const occ = { startMs: day(2026, 12, 14, 9), allDay: false, rowStartMs: day(2026, 12, 7, 9), rowEndMs: day(2026, 12, 7, 9, 30) };
  it('shows the date of the occurrence, not the first one', () => {
    expect(occurrenceBoxRecord(rec, fields, occ)).toMatchObject({ d: '2026-12-14T09:00', e: '2026-12-14T09:30' });
  });
  it('turns a changed time into the move of that occurrence and the shift of the series', () => {
    const r = occurrenceBoxChanges(rec, fields, occ, { d: '2026-12-14T10:00' });
    expect(r.next).toEqual({ startMs: day(2026, 12, 14, 10), endMs: day(2026, 12, 14, 9, 30) > day(2026, 12, 14, 10) ? day(2026, 12, 14, 9, 30) : day(2026, 12, 14, 10) });
    expect(r.all).toEqual({ d: '2026-12-07T10:00' });
    expect(r.series).toBe(false);
  });
  it('keeps a title change as it is and flags a change of the rule', () => {
    expect(occurrenceBoxChanges(rec, fields, occ, { t: 'Sync' })).toMatchObject({ all: { t: 'Sync' }, series: false });
    expect(occurrenceBoxChanges(rec, fields, occ, { r: 'FREQ=DAILY' }).series).toBe(true);
  });
});

describe('week and day columns', () => {
  it('keeps a column for a resource that is not in the list', () => {
    const rows = [row(1, { d: '2026-12-08T09:00', e: '2026-12-08T10:00', w: 'Cy' })];
    const days = [day(2026, 12, 8)];
    const occs = timeGridOccurrences(rows, { titleField: 't', dateField: 'd', endField: 'e', resourceField: 'w' }, days);
    const cols = timeGridColumns({ mode: 'day', days, occs, resourceField: 'w', resources: ['Ann'], dayLabel: String, unassigned: 'None' });
    expect(cols.map((c) => c.resource)).toEqual(['Ann', 'Cy']);
  });
});

describe('Gantt loop checks over every row', () => {
  const fields = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps' };
  const all = [
    row('a', { title: 'A', start: '2026-12-07', end: '2026-12-08' }),
    row('b', { title: 'B', start: '2026-12-07', end: '2026-12-08', deps: 'a' }),
    row('c', { title: 'C', start: '2026-12-07', end: '2026-12-08', deps: 'b' }),
  ];
  it('finds a loop through a task that is not shown', () => {
    const shown = [all[0], all[2]];
    const seen = ganttModel(shown, fields, { generalLabel: 'G' }).tasks;
    // From the shown tasks alone, linking C before A looks harmless
    expect(ganttAddLink(seen, 'c', 'a').ok).toBe(true);
    const graph = ganttLinkGraph(all, 'deps');
    const refused = ganttAddLink(graph, 'c', 'a');
    expect(refused).toMatchObject({ ok: false, reason: 'loop', path: ['c', 'a', 'b', 'c'] });
    expect(ganttLinksLoop(graph, 'a', [{ id: 'c', type: 'FS', lag: 0 }])).toEqual(['c', 'a', 'b', 'c']);
  });
  it('reads ids that look like a link type whole when the task is hidden', () => {
    const rows = [row('xSS', { title: 'X', start: '2026-12-07' }), row('b', { title: 'B', start: '2026-12-07', deps: 'xSS' })];
    expect(ganttLinkGraph(rows, 'deps')[1].links).toEqual([{ id: 'xSS', type: 'FS', lag: 0 }]);
    const tasks = ganttModel([rows[1]], fields, { generalLabel: 'G', allRows: rows }).tasks;
    expect(tasks[0].links).toEqual([{ id: 'xSS', type: 'FS', lag: 0 }]);
  });
  it('reports a loop in the plan that runs through a hidden task', () => {
    const loop = [
      row('a', { title: 'A', start: '2026-12-07', end: '2026-12-08', deps: 'c' }),
      row('b', { title: 'B', start: '2026-12-07', end: '2026-12-08', deps: 'a' }),
      row('c', { title: 'C', start: '2026-12-07', end: '2026-12-08', deps: 'b' }),
    ];
    const plain = ganttModel([loop[0], loop[2]], fields, { generalLabel: 'G', autoSchedule: true });
    expect(plain.plan?.cycle).toBeFalsy();
    const full = ganttModel([loop[0], loop[2]], fields, { generalLabel: 'G', autoSchedule: true, allRows: loop });
    expect(full.plan?.cycle).toBeTruthy();
  });
});

describe('moving a Gantt task without a calendar of hours', () => {
  const fields = { titleField: 'title', startField: 'start', endField: 'end', milestoneField: 'ms' };
  const one = (data: Record<string, unknown>, o: Record<string, unknown> = {}) => ganttModel([row('a', { title: 'A', ...data })], fields, { generalLabel: 'G', ...o }).tasks[0];
  it('keeps a milestone with no end a milestone', () => {
    const t = one({ start: '2026-12-07', ms: true });
    expect(ganttShiftDates(t, 2, false, undefined)).toEqual({ start: '2026-12-09', end: '2026-12-09' });
  });
  it('writes no end for a task that had none', () => {
    const t = one({ start: '2026-12-07' });
    expect(ganttShiftDates(t, 2, false, undefined)).toEqual({ start: '2026-12-09' });
  });
  it('keeps the working days a task takes with a calendar', () => {
    const calendar = { workWeek: [1, 2, 3, 4, 5] };
    // Monday to Wednesday, moved five days, is Saturday: it starts on the Monday and takes three working days
    const t = one({ start: '2026-12-07', end: '2026-12-09' }, { calendar });
    expect(ganttShiftDates(t, 5, false, calendar)).toEqual({ start: '2026-12-14', end: '2026-12-16' });
  });
  it('keeps the time of day', () => {
    const t = one({ start: '2026-12-07T09:30', end: '2026-12-09T16:15' });
    expect(ganttShiftDates(t, 1, false, undefined)).toEqual({ start: '2026-12-08T09:30', end: '2026-12-10T16:15' });
  });
});

describe('resizing a Gantt task that has a time of day', () => {
  it('does not move the start when the end is dragged', () => {
    const [t] = ganttModel([row('a', { title: 'A', start: '2026-01-05T15:00', end: '2026-01-09T10:00' })], { titleField: 'title', startField: 'start', endField: 'end' }, { generalLabel: 'G' }).tasks;
    expect(ganttResizeDates(t, 'end', 1, false, undefined)).toEqual({ start: '2026-01-05', end: '2026-01-10' });
  });
  it('counts the load of a task on the day it starts, not the next', () => {
    const [t] = ganttModel([row('a', { title: 'A', start: '2026-01-05T15:00', end: '2026-01-05T18:00', res: 'Ann' })], { titleField: 'title', startField: 'start', endField: 'end', resourceField: 'res' }, { generalLabel: 'G' }).tasks;
    expect(ganttAssignments([t], false)[0].start).toBe(Math.floor(t.startMs / DAY_MS));
  });
});

describe('Gantt keys', () => {
  it('does not take a name of Object.prototype for a key', () => {
    expect(ganttKeyAction({ key: 'constructor' })).toBeNull();
    expect(ganttKeyAction({ key: 'toString' })).toBeNull();
  });
  it('leaves Alt and Ctrl with an arrow to the system', () => {
    expect(ganttKeyAction({ key: 'ArrowLeft', altKey: true })).toBeNull();
    expect(ganttKeyAction({ key: 'ArrowRight', ctrlKey: true })).toBeNull();
    expect(ganttKeyAction({ key: 'ArrowRight', shiftKey: true })).toEqual({ kind: 'shift', days: 7 });
  });
});

describe('a very long list of tasks', () => {
  it('does not run out of stack to find the scale, the phases and the critical tasks', () => {
    const n = 200_000;
    const tasks = Array.from({ length: n }, (_, i) => ({ id: String(i), dated: true, startMs: i * DAY_MS, endMs: (i + 1) * DAY_MS, lastMs: (i + 1) * DAY_MS, groupName: 'g', progress: 0, colorIndex: 0, critical: false, deps: [] })) as never[];
    expect(() => ganttScale(tasks, 'day', false, undefined)).not.toThrow();
    expect(() => ganttCriticalIds(tasks, false)).not.toThrow();
    expect(() => ganttItems(tasks, true)).not.toThrow();
  });
});
