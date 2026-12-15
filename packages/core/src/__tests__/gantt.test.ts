import { describe, expect, it } from 'vitest';
import { ganttAssignments, ganttCriticalIds, ganttDays, ganttDuration, ganttItems, ganttLinkPath, ganttModel, ganttScale, ganttShiftDates } from '../gantt';
import { planGantt } from '../gantt-plan';

const DAY = 86_400_000;
const rows = (list: Array<Record<string, unknown>>) => list.map((d) => ({ id: d.id as string, data: d }));
const fields = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps', groupField: 'group', progressField: 'pct', resourceField: 'who', baselineStartField: 'bs', baselineEndField: 'be' };
const opts = { generalLabel: 'General' };
const data = rows([
  { id: 'a', title: 'A', start: '2026-12-07', end: '2026-12-11', group: 'One', pct: 50, who: 'Ann' },
  { id: 'b', title: 'B', start: '2026-12-14', end: '2026-12-16', deps: 'a', group: 'Two', bs: '2026-12-12', be: '2026-12-15' },
  { id: 'c', title: 'C', start: 'nonsense', end: '2026-12-16' },
]);

describe('ganttModel', () => {
  it('places tasks, keeps links and leaves an undated task without a bar', () => {
    const m = ganttModel(data, fields, opts);
    expect(m.tasks.map((t) => [t.id, t.dated])).toEqual([['a', true], ['b', true], ['c', false]]);
    expect(m.tasks[1].links[0]).toMatchObject({ id: 'a', type: 'FS' });
    expect(m.tasks[0].progress).toBe(50);
    expect(m.tasks[0].resources[0].name).toBe('Ann');
    expect(m.tasks[2].groupName).toBe('General');
    expect(m.plan).toBeNull();
    expect(m.tasks[1].variance).not.toBeNull();
  });
  it('plans from the links when asked', () => {
    const m = ganttModel(data, fields, { ...opts, autoSchedule: true });
    expect(m.plan?.result).not.toBeNull();
    expect(m.tasks.some((t) => t.critical)).toBe(true);
  });
});

describe('ganttItems', () => {
  it('adds a summary for each group and drops the tasks of a collapsed one', () => {
    const { tasks } = ganttModel(data, fields, opts);
    expect(ganttItems(tasks, false).map((i) => i.kind)).toEqual(['task', 'task', 'task']);
    expect(ganttItems(tasks, true).map((i) => i.kind)).toEqual(['phase', 'task', 'phase', 'task', 'phase', 'task']);
    expect(ganttItems(tasks, true, { One: true }).map((i) => i.kind)).toEqual(['phase', 'phase', 'task', 'phase', 'task']);
  });
});

describe('scale and links', () => {
  it('measures the days and where a moment falls', () => {
    const { tasks } = ganttModel(data, fields, opts);
    const s = ganttScale(tasks, 'day', false, undefined);
    expect(s.pxPerDay).toBe(34);
    expect(s.xOf(s.minMs + DAY)).toBe(34);
    expect(ganttScale(tasks, 'month', false, undefined).pxPerDay).toBe(11);
    const days = ganttDays(s.minMs, s.totalDays, s.pxPerDay, undefined);
    expect(days).toHaveLength(s.totalDays);
    expect(days.filter((d) => d.isWeekend).every((d) => [0, 6].includes(new Date(d.ms).getUTCDay()))).toBe(true);
  });
  it('draws each link type from the right side of its bars', () => {
    const from = { x1: 10, x2: 100, y: 20 };
    const to = { x1: 150, x2: 200, y: 60 };
    expect(ganttLinkPath(from, to, 'FS').startsWith('M 100 20')).toBe(true);
    expect(ganttLinkPath(from, to, 'SS').startsWith('M 10 20')).toBe(true);
    expect(ganttLinkPath(from, to, 'FF').endsWith('L 202 60')).toBe(true);
    expect(ganttLinkPath(from, to, 'SF').startsWith('M 10 20')).toBe(true);
  });
  it('picks the critical tasks and the resource assignments', () => {
    const { tasks } = ganttModel(data, fields, opts);
    expect([...ganttCriticalIds(tasks, false)].sort()).toEqual(['a', 'b']);
    expect(ganttAssignments(tasks, false)).toEqual([{ resource: 'Ann', start: Date.UTC(2026, 11, 7) / DAY, finish: Date.UTC(2026, 11, 11) / DAY, units: 1 }]);
  });
});

describe('moving a task', () => {
  it('shifts the dates by whole days', () => {
    const { tasks } = ganttModel(data, fields, opts);
    expect(ganttShiftDates(tasks[0], 2, false, undefined)).toEqual({ start: '2026-12-09', end: '2026-12-13' });
    expect(ganttDuration(tasks[0], false, undefined)).toBe(4);
  });
  it('keeps the working time with working hours', () => {
    const calendar = { workHours: { start: '09:00', end: '17:00' } };
    const hours = rows([{ id: 'a', title: 'A', start: '2026-12-07T09:00', end: '2026-12-07T17:00' }]);
    const { tasks, hoursMode } = ganttModel(hours, fields, { ...opts, calendar });
    expect(hoursMode).toBe(true);
    expect(ganttShiftDates(tasks[0], 1, hoursMode, calendar)).toEqual({ start: '2026-12-08T09:00', end: '2026-12-08T17:00' });
  });
});

describe('planGantt from core', () => {
  it('is the plan the React view uses', () => {
    expect(planGantt(data.slice(0, 2), fields, undefined).links).toHaveLength(1);
  });
});
