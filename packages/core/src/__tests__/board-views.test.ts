import { describe, expect, it } from 'vitest';
import {
  dragTimes,
  heldLane,
  itemChanges,
  itemFields,
  itemProblem,
  kanbanBoard,
  kanbanCards,
  kanbanDropIndex,
  kanbanLanes,
  kanbanPlace,
  kanbanStep,
  kanbanWip,
  laneAccent,
  monthModel,
  moveChanges,
  occurrenceChanges,
  occurrenceEdit,
  occurrenceMove,
  scopeChoice,
  slotAt,
  timeGridBounds,
  timeGridCells,
  timeGridColumns,
  timeGridDays,
  timeGridOccurrences,
  timeKeyMove,
  weekFirstDay,
  type CalendarFields,
} from '../internal/lazy';
import type { GridRow } from '../types';

const row = (id: number, data: Record<string, unknown>): GridRow<Record<string, unknown>> => ({ id, data }) as GridRow<Record<string, unknown>>;
const MIN = 60_000;

describe('kanban swimlanes, limits and order', () => {
  const rows = [
    row(1, { s: 'Todo', team: 'A', n: 3 }),
    row(2, { s: 'Todo', team: 'B', n: 1 }),
    row(3, { s: 'Done', team: 'A', n: 2 }),
    row(4, { s: 'Todo', team: null, n: null }),
    row(5, { s: 'Done', team: '', n: 5 }),
  ];
  it('splits the cards into a cell for each swimlane and lane, with the swimlanes in order and the rest appended', () => {
    const b = kanbanBoard(rows, { laneField: 's', lanes: ['Todo', 'Done'], swimlaneField: 'team', swimlanes: ['B', 'A'] });
    expect(b.swimlanes).toEqual(['B', 'A', 'Unassigned']);
    expect(b.cells.map((sw) => sw.map((c) => c.map((r) => r.id)))).toEqual([[[2], []], [[1], [3]], [[4], [5]]]);
  });
  it('has one swimlane and no names without a swimlane field', () => {
    const b = kanbanBoard(rows, { laneField: 's' });
    expect(b.swimlanes).toBeNull();
    expect(b.cells).toHaveLength(1);
  });
  it('orders the cards by the order field, and puts those without one last, keeping the rest of the order', () => {
    const b = kanbanBoard(rows, { laneField: 's', orderField: 'n' });
    expect(b.cells[0][0].map((r) => r.id)).toEqual([2, 1, 4]);
  });
  it('reports a limit as over only above it, and as full at it', () => {
    expect(kanbanWip(2, undefined)).toBeNull();
    expect(kanbanWip(2, 3)).toEqual({ limit: 3, over: false, full: false });
    expect(kanbanWip(3, 3)).toEqual({ limit: 3, over: false, full: true });
    expect(kanbanWip(4, 3)).toEqual({ limit: 3, over: true, full: true });
  });
  it('turns a drop height into a place', () => {
    expect(kanbanDropIndex([10, 30, 50], 5)).toBe(0);
    expect(kanbanDropIndex([10, 30, 50], 35)).toBe(2);
    expect(kanbanDropIndex([10, 30, 50], 99)).toBe(3);
    expect(kanbanDropIndex([0, 0], 0)).toBe(2);
  });
  it('tells the place of a card without counting the card, and a number that fits between its neighbours', () => {
    const cell = [row(1, { n: 1 }), row(2, { n: 2 }), row(3, { n: 4 })];
    expect(kanbanPlace(cell, 1, 1)).toEqual({ index: 1, beforeId: 3 });
    expect(kanbanPlace(cell, 3, 0, 'n')).toEqual({ index: 0, beforeId: 1, order: 0 });
    expect(kanbanPlace(cell, 1, 1, 'n')).toEqual({ index: 1, beforeId: 3, order: 3 });
    expect(kanbanPlace(cell, 1, 99, 'n')).toEqual({ index: 2, beforeId: null, order: 5 });
    expect(kanbanPlace([], 9, 0, 'n')).toEqual({ index: 0, beforeId: null, order: 0 });
  });
  it('steps over collapsed lanes', () => {
    expect(kanbanStep(0, 1, 4, (i) => i === 1)).toBe(2);
    expect(kanbanStep(2, 1, 3, () => false)).toBe(-1);
    expect(kanbanStep(1, -1, 3, (i) => i === 0)).toBe(-1);
  });
});

describe('kanban lanes', () => {
  const rows = [row(1, { s: 'Todo' }), row(2, { s: 'Odd' }), row(3, { s: null }), { ...row(4, { s: 'Todo' }), kind: 'group' } as GridRow<Record<string, unknown>>];
  it('keeps the given order, appends lanes the data adds, and names an empty lane Unassigned', () => {
    expect(kanbanLanes(rows, 's', ['Done', 'Todo'])).toEqual(['Done', 'Todo', 'Odd', 'Unassigned']);
    expect(kanbanCards(rows, 's', ['Done', 'Todo', 'Odd', 'Unassigned']).map((l) => l.map((r) => r.id))).toEqual([[], [1], [2], [3]]);
  });
  it('gives a lane the colour of its stage or one from the palette', () => {
    expect(laneAccent('Done', 9)).toBe('#22c55e');
    expect(laneAccent('Mine', 1)).toBe('#0ea5e9');
  });
  it('turns a lane chosen in a form back into the value the data holds', () => {
    const held = [row(1, { s: 7 })];
    expect(heldLane(held, 's', { s: '7', t: 'x' })).toEqual({ s: 7, t: 'x' });
    expect(heldLane(held, 's', { s: 'new' })).toEqual({ s: 'new' });
    expect(heldLane(held, 's', { t: 'x' })).toEqual({ t: 'x' });
  });
});

describe('item fields', () => {
  const specs = [
    { field: 'title', type: 'text' as const, required: true },
    { field: 'start', type: 'datetime-local' as const },
    { field: 'day', type: 'date' as const },
    { field: 'pct', type: 'number' as const },
    { field: undefined, type: 'text' as const },
  ];
  const rec = { title: 'A', start: '2026-12-08T09:00', day: '2026-12-08', pct: 5 };
  it('reads a row into inputs, labels from the name, and leaves out a field with no key', () => {
    const f = itemFields(specs, rec, { pct: 'Percent' });
    expect(f.map((x) => [x.key, x.label, x.value])).toEqual([['title', 'Title', 'A'], ['start', 'Start', '2026-12-08T09:00'], ['day', 'Day', '2026-12-08'], ['pct', 'Percent', '5']]);
  });
  it('writes only what differs, keeps the form of a date, and empties a field to null', () => {
    const f = itemFields(specs, rec, undefined);
    expect(itemChanges(f, { title: ' B ', start: '2026-12-08T10:30', day: '2026-12-10', pct: '250' }, rec)).toEqual({ title: 'B', start: '2026-12-08T10:30', day: '2026-12-10', pct: 100 });
    expect(itemChanges(f, { title: 'A', start: '2026-12-08T09:00', day: '', pct: '5' }, rec)).toEqual({ day: null });
  });
  it('finds what stops a save', () => {
    const f = itemFields(specs, rec, undefined);
    expect(itemProblem(f, { title: ' ' })).toEqual({ key: 'itemRequired', field: 'Title' });
    expect(itemProblem(f, { title: 'x', start: '2026-12-09', day: '2026-12-08' }, ['start', 'day'])).toEqual({ key: 'itemEndBeforeStart' });
    expect(itemProblem(f, { title: 'x', start: '', day: '' }, ['start', 'day'])).toBeNull();
  });
});

describe('month model', () => {
  const fields: CalendarFields = { titleField: 't', dateField: 'd', endField: 'e', recurrenceField: 'r' };
  const rows = [
    row(1, { t: 'Span', d: '2026-12-09', e: '2026-12-11' }),
    row(2, { t: 'One', d: '2026-12-10' }),
    row(3, { t: 'None', d: null }),
    row(4, { t: 'Weekly', d: '2026-12-07T10:00', r: 'FREQ=WEEKLY' }),
  ];
  it('lays out the month, keeps an event on one line across its days, and lists the undated', () => {
    const m = monthModel(rows, fields, 2026, 11, 1);
    expect(m).toMatchObject({ daysInMonth: 31, firstDay: 1, weekCount: 5 });
    const day = (d: number) => Date.UTC(2026, 11, d);
    expect(m.linesOf.get(day(9))![0]!.title).toBe('Span');
    expect(m.linesOf.get(day(11))![0]!.title).toBe('Span');
    expect(m.linesOf.get(day(10))![1]!.title).toBe('One');
    expect(m.undated.map((e) => e.title)).toEqual(['None']);
    expect(m.events.filter((e) => e.recurring).map((e) => new Date(e.start).getUTCDate())).toEqual([7, 14, 21, 28]);
  });
  it('starts the week where it is asked to', () => {
    expect(monthModel([], fields, 2026, 11, 0).firstDay).toBe(2);
    expect(weekFirstDay(Date.UTC(2026, 11, 8), 1)).toBe(Date.UTC(2026, 11, 7));
  });
});

describe('moving by days', () => {
  it('moves the date and the end, in their own forms', () => {
    expect(moveChanges({ d: '2026-12-09', e: '2026-12-10T10:00' }, { dateField: 'd', endField: 'e' }, 2)).toEqual({ d: '2026-12-11', e: '2026-12-12T10:00' });
    expect(moveChanges({ d: '2026-12-09', e: null }, { dateField: 'd', endField: 'e' }, 1)).toEqual({ d: '2026-12-10' });
  });
  it('says where one occurrence goes and what moves the series', () => {
    const occ = { startMs: Date.UTC(2026, 11, 14, 7), allDay: false, rowStartMs: Date.UTC(2026, 11, 7, 7), rowEndMs: Date.UTC(2026, 11, 7, 8) };
    const r = occurrenceMove({ d: '2026-12-07T07:00', e: '2026-12-07T08:00' }, { dateField: 'd', endField: 'e' }, occ, 1);
    expect(r.next).toEqual({ startMs: Date.UTC(2026, 11, 15, 7), endMs: Date.UTC(2026, 11, 15, 8) });
    expect(r.all).toEqual({ d: '2026-12-08T07:00', e: '2026-12-08T08:00' });
  });
});

describe('which occurrences a change reaches', () => {
  const series = { dateField: 'd', recurrenceField: 'r', exceptionField: 'x' };
  const all = { canEdit: true, canCreate: true, canDelete: true };
  it('asks, or takes the setting, or falls back to the series when it cannot write the rest', () => {
    expect(scopeChoice('edit', all, series, 'ask')).toEqual({ ask: { canOne: true, canFollow: true } });
    expect(scopeChoice('edit', all, series, 'one')).toEqual({ scope: 'one' });
    expect(scopeChoice('edit', { ...all, canCreate: false }, series, 'following')).toEqual({ scope: 'all' });
    expect(scopeChoice('edit', all, null, 'ask')).toEqual({ scope: 'all' });
    const first = { startMs: 5, rowStartMs: 5 };
    expect(scopeChoice('delete', { canEdit: false, canCreate: false, canDelete: true }, series, 'ask', first)).toEqual({ ask: { canOne: false, canFollow: true } });
    expect(scopeChoice('delete', { canEdit: true, canCreate: false, canDelete: false }, { dateField: 'd', recurrenceField: 'r' }, 'one')).toEqual({ scope: 'all' });
  });
  it('plans one occurrence as an exception and a detached copy, and the whole series as nothing', () => {
    const rec = { d: '2026-12-07T07:00', r: 'FREQ=WEEKLY', x: '' };
    const occ = { startMs: Date.UTC(2026, 11, 14, 7), allDay: false, rowStartMs: Date.UTC(2026, 11, 7, 7), rowEndMs: Date.UTC(2026, 11, 7, 8) };
    const next = { startMs: Date.UTC(2026, 11, 14, 8), endMs: Date.UTC(2026, 11, 14, 9) };
    expect(occurrenceEdit(rec, series, occ, next, { d: 'x' }, 'all')).toBeNull();
    const plan = occurrenceEdit(rec, series, occ, next, { d: 'x', who: 'Ann' }, 'one')!;
    expect(plan.edit).toEqual({ x: ['2026-12-14T07:00'] });
    expect(plan.create).toMatchObject({ d: '2026-12-14T08:00', who: 'Ann' });
    expect(plan.create).not.toHaveProperty('r');
  });
});

describe('week and day', () => {
  const fields: CalendarFields = { titleField: 't', dateField: 'd', endField: 'e', resourceField: 'w' };
  it('reads the hours and the slots, with bounds kept sane', () => {
    expect(timeGridBounds(30, 8, 12)).toMatchObject({ slot: 30, startMin: 480, endMin: 720, slots: 8, bodyH: 176 });
    expect(timeGridBounds(0, 30, 3)).toMatchObject({ slot: 30, startMin: 23 * 60, endMin: 24 * 60 });
  });
  it('lists the days, and a column for each resource under each day of a week', () => {
    const cursor = Date.UTC(2026, 11, 8);
    expect(timeGridDays('day', cursor, 1)).toEqual([cursor]);
    const days = timeGridDays('week', cursor, 1);
    expect(days).toHaveLength(7);
    expect(days[0]).toBe(Date.UTC(2026, 11, 7));
    const rows = [row(1, { t: 'a', d: '2026-12-08T09:00', e: '2026-12-08T10:00', w: 'Ann' }), row(2, { t: 'b', d: '2026-12-08T09:30', e: '2026-12-08T10:30', w: '' }), row(3, { t: 'c', d: '2026-12-09' })];
    const occs = timeGridOccurrences(rows, fields, days);
    const columns = timeGridColumns({ mode: 'week', days, occs, resourceField: 'w', resources: undefined, dayLabel: (d) => String(new Date(d).getUTCDate()), unassigned: 'None' });
    expect(columns).toHaveLength(14);
    expect(columns.slice(0, 2).map((c) => [c.label, c.dayLabel])).toEqual([['Ann', '7'], ['None', '7']]);
    const cells = timeGridCells(columns, occs, { startMin: 0, endMin: 1440 }, 'w');
    expect(cells.timed.flat().map((c) => c.o.row.id)).toEqual([1, 2]);
    // The day with no resource named has the column of events that have none
    expect(cells.allDay.flat().map((o) => o.row.id)).toEqual([3]);
  });
  it('writes what moved: the times, the end, the resource, and nothing when nothing did', () => {
    const [o] = timeGridOccurrences([row(1, { t: 'a', d: '2026-12-08T09:00', e: '2026-12-08T10:00', w: 'Ann' })], fields, [Date.UTC(2026, 11, 8)]);
    expect(occurrenceChanges(o, o.startMs, o.endMs, 'Ann', fields)).toEqual({});
    expect(occurrenceChanges(o, o.startMs + 30 * MIN, o.endMs + 60 * MIN, 'Bob', fields)).toEqual({ d: '2026-12-08T09:30', e: '2026-12-08T11:00', w: 'Bob' });
    expect(occurrenceChanges(o, o.startMs, o.endMs, '', fields)).toEqual({ w: null });
  });
  it('snaps a drag to a slot and keeps a resize at least one slot long', () => {
    const from = { startMs: 9 * 60 * MIN, endMs: 10 * 60 * MIN };
    expect(dragTimes('move', from, 40 * MIN, 0, 30)).toEqual({ startMs: 9.5 * 60 * MIN + 0 * MIN, endMs: 10.5 * 60 * MIN });
    expect(dragTimes('move', from, 0, 86_400_000, 30).startMs).toBe(from.startMs + 86_400_000);
    expect(dragTimes('resize', from, -900 * MIN, 0, 30)).toEqual({ startMs: from.startMs, endMs: from.startMs + 30 * MIN });
  });
  it('reads the keys: a slot up or down, the end with Shift, a day or a resource across', () => {
    const base = { shift: false, sign: 1, mode: 'week' as const, slotMinutes: 30, hasEnd: true, hasResources: false, startMs: 0, endMs: 60 * MIN, column: 1, columns: 3 };
    expect(timeKeyMove({ ...base, key: 'ArrowDown' })).toEqual({ startMs: 30 * MIN, endMs: 90 * MIN });
    expect(timeKeyMove({ ...base, key: 'ArrowUp', shift: true })).toEqual({ startMs: 0, endMs: 30 * MIN });
    expect(timeKeyMove({ ...base, key: 'ArrowUp', shift: true, hasEnd: false })).toBeNull();
    expect(timeKeyMove({ ...base, key: 'ArrowRight' })).toEqual({ startMs: 86_400_000, endMs: 86_400_000 + 60 * MIN });
    expect(timeKeyMove({ ...base, mode: 'day', key: 'ArrowRight' })).toBeNull();
    expect(timeKeyMove({ ...base, mode: 'day', hasResources: true, sign: 1, column: 2, key: 'ArrowRight' })).toMatchObject({ column: 2 });
    expect(timeKeyMove({ ...base, mode: 'day', hasResources: true, sign: -1, column: 1, key: 'ArrowLeft' })).toMatchObject({ column: 0 });
  });
  it('finds the slot a click falls in', () => {
    const slot = slotAt(22 * 3 + 5, { key: 'k', day: Date.UTC(2026, 11, 8), resource: 'Ann', label: 'Ann' }, { startMin: 480, slot: 30, slots: 8 });
    expect(slot).toEqual({ startMs: Date.UTC(2026, 11, 8, 9, 30), endMs: Date.UTC(2026, 11, 8, 10), resource: 'Ann' });
    expect(slotAt(9999, { key: 'k', day: 0, resource: null, label: '' }, { startMin: 0, slot: 30, slots: 4 }).startMs).toBe(3 * 30 * MIN);
  });
});
