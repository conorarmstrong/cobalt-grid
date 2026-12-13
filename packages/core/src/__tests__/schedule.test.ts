import { describe, it, expect } from 'vitest';
import {
  ScheduleCycleError,
  addWorkingDays,
  baselineVariance,
  dayNumberToISO,
  durationBetween,
  finishFor,
  findCycle,
  formatLink,
  isWorkingDay,
  nextWorkingDay,
  parseLinks,
  parseResources,
  resourceLoad,
  scheduleTasks,
  startFor,
  toDayNumber,
  workingDaysBetween,
  type ScheduleLink,
  type ScheduleTask,
} from '../index';

const d = (iso: string) => toDayNumber(iso)!;
const iso = dayNumberToISO;
// 2026-12-07 is a Monday
const MON = d('2026-12-07');

describe('working calendar', () => {
  it('treats Monday to Friday as the working week', () => {
    expect(isWorkingDay(MON)).toBe(true);
    expect(isWorkingDay(d('2026-12-12'))).toBe(false);
    expect(isWorkingDay(d('2026-12-13'))).toBe(false);
  });
  it('honours a custom week and holidays', () => {
    const cal = { workWeek: [0, 1, 2, 3, 4], holidays: ['2026-12-08'] };
    expect(isWorkingDay(d('2026-12-13'), cal)).toBe(true);
    expect(isWorkingDay(d('2026-12-12'), cal)).toBe(false);
    expect(isWorkingDay(d('2026-12-08'), cal)).toBe(false);
  });
  it('falls back to the default week when none is worked', () => {
    expect(isWorkingDay(MON, { workWeek: [] })).toBe(true);
  });
  it('adds working days across weekends and holidays', () => {
    expect(iso(addWorkingDays(d('2026-12-11'), 1))).toBe('2026-12-14');
    expect(iso(addWorkingDays(d('2026-12-14'), -1))).toBe('2026-12-11');
    expect(iso(addWorkingDays(d('2026-12-11'), 1, { holidays: ['2026-12-14'] }))).toBe('2026-12-15');
    expect(iso(nextWorkingDay(d('2026-12-12')))).toBe('2026-12-14');
    expect(iso(addWorkingDays(d('2026-12-12'), 0))).toBe('2026-12-14');
  });
  it('counts working days between two days', () => {
    expect(workingDaysBetween(MON, d('2026-12-14'))).toBe(5);
    expect(workingDaysBetween(d('2026-12-14'), MON)).toBe(-5);
    expect(durationBetween(MON, d('2026-12-11'))).toBe(5);
    expect(durationBetween(MON, d('2026-12-14'))).toBe(6);
  });
  it('gives the finish and the start of a task', () => {
    expect(iso(finishFor(MON, 5))).toBe('2026-12-11');
    expect(iso(finishFor(d('2026-12-09'), 5))).toBe('2026-12-15');
    expect(iso(finishFor(d('2026-12-12'), 1))).toBe('2026-12-14');
    expect(iso(startFor(d('2026-12-15'), 5))).toBe('2026-12-09');
    expect(iso(finishFor(MON, 0))).toBe('2026-12-07');
  });
});

describe('link text', () => {
  it('reads plain ids, types and lags', () => {
    expect(parseLinks('a, b')).toEqual([
      { id: 'a', type: 'FS', lag: 0 },
      { id: 'b', type: 'FS', lag: 0 },
    ]);
    expect(parseLinks('7SS+2, 8FF-1d, 9SF, 10FS')).toEqual([
      { id: '7', type: 'SS', lag: 2 },
      { id: '8', type: 'FF', lag: -1 },
      { id: '9', type: 'SF', lag: 0 },
      { id: '10', type: 'FS', lag: 0 },
    ]);
  });
  it('keeps an id with a dash whole, and a known id whole', () => {
    expect(parseLinks('task-1')).toEqual([{ id: 'task-1', type: 'FS', lag: 0 }]);
    expect(parseLinks('BOFS', new Set(['BOFS']))).toEqual([{ id: 'BOFS', type: 'FS', lag: 0 }]);
  });
  it('reads arrays of ids and objects', () => {
    expect(parseLinks(['a', { id: 'b', type: 'ss', lag: 3 }, null, ''])).toEqual([
      { id: 'a', type: 'FS', lag: 0 },
      { id: 'b', type: 'SS', lag: 3 },
    ]);
    expect(parseLinks(undefined)).toEqual([]);
  });
  it('writes a link back', () => {
    expect(formatLink({ id: 'a', type: 'FS', lag: 0 })).toBe('a');
    expect(formatLink({ id: 'a', type: 'SS', lag: 2 })).toBe('aSS+2');
    expect(formatLink({ id: 'a', type: 'FF', lag: -1 })).toBe('aFF-1');
    expect(formatLink({ id: 'a', type: 'SF', lag: 0 })).toBe('aSF');
  });
});

const task = (id: string, duration: number, extra: Partial<ScheduleTask> = {}): ScheduleTask => ({ id, duration, ...extra });
const link = (from: string, to: string, type?: ScheduleLink['type'], lag?: number): ScheduleLink => ({ from, to, type, lag });
const dates = (r: ReturnType<typeof scheduleTasks>, id: string) => [iso(r.byId.get(id)!.start), iso(r.byId.get(id)!.finish)];

describe('scheduleTasks', () => {
  it('starts a task with no predecessor on its own start', () => {
    const r = scheduleTasks([task('a', 3, { start: MON })]);
    expect(dates(r, 'a')).toEqual(['2026-12-07', '2026-12-09']);
  });
  it('moves a start that falls on a weekend to the next working day', () => {
    const r = scheduleTasks([task('a', 2, { start: d('2026-12-12') })]);
    expect(dates(r, 'a')).toEqual(['2026-12-14', '2026-12-15']);
  });
  it('finish to start waits for the finish, over a weekend', () => {
    const r = scheduleTasks([task('a', 5, { start: MON }), task('b', 2)], [link('a', 'b')]);
    expect(dates(r, 'a')).toEqual(['2026-12-07', '2026-12-11']);
    expect(dates(r, 'b')).toEqual(['2026-12-14', '2026-12-15']);
  });
  it('finish to start with lag, and a negative lag overlap', () => {
    const t = [task('a', 3, { start: MON }), task('b', 2)];
    expect(dates(scheduleTasks(t, [link('a', 'b', 'FS', 2)]), 'b')).toEqual(['2026-12-14', '2026-12-15']);
    expect(dates(scheduleTasks(t, [link('a', 'b', 'FS', -1)]), 'b')).toEqual(['2026-12-09', '2026-12-10']);
  });
  it('start to start', () => {
    const r = scheduleTasks([task('a', 5, { start: MON }), task('b', 2)], [link('a', 'b', 'SS', 2)]);
    expect(dates(r, 'b')).toEqual(['2026-12-09', '2026-12-10']);
  });
  it('finish to finish keeps the successor ending with the predecessor', () => {
    const r = scheduleTasks([task('a', 5, { start: MON }), task('b', 2)], [link('a', 'b', 'FF')]);
    expect(dates(r, 'b')).toEqual(['2026-12-10', '2026-12-11']);
    const lagged = scheduleTasks([task('a', 5, { start: MON }), task('b', 2)], [link('a', 'b', 'FF', 1)]);
    expect(dates(lagged, 'b')).toEqual(['2026-12-11', '2026-12-14']);
  });
  it('start to finish', () => {
    const r = scheduleTasks([task('a', 3, { start: d('2026-12-09') }), task('b', 2)], [link('a', 'b', 'SF')]);
    expect(dates(r, 'b')).toEqual(['2026-12-08', '2026-12-09']);
  });
  it('takes the latest of several predecessors', () => {
    const r = scheduleTasks([task('a', 1, { start: MON }), task('b', 4, { start: MON }), task('c', 1)], [link('a', 'c'), link('b', 'c')]);
    expect(dates(r, 'c')).toEqual(['2026-12-11', '2026-12-11']);
  });
  it('uses holidays when it counts durations', () => {
    const r = scheduleTasks([task('a', 3, { start: MON })], [], { calendar: { holidays: ['2026-12-08'] } });
    expect(dates(r, 'a')).toEqual(['2026-12-07', '2026-12-10']);
  });
  it('treats a duration of 0 as a milestone on one day', () => {
    const r = scheduleTasks([task('a', 2, { start: MON }), task('m', 0)], [link('a', 'm')]);
    expect(dates(r, 'm')).toEqual(['2026-12-09', '2026-12-09']);
  });
  it('lists links to missing tasks and ignores them', () => {
    const r = scheduleTasks([task('a', 1, { start: MON })], [link('x', 'a')]);
    expect(r.unknownLinks).toHaveLength(1);
    expect(dates(r, 'a')).toEqual(['2026-12-07', '2026-12-07']);
  });
  it('orders tasks after what they wait for, whatever the input order', () => {
    const r = scheduleTasks([task('c', 1), task('b', 1), task('a', 1, { start: MON })], [link('a', 'b'), link('b', 'c')]);
    expect(r.tasks.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    expect(dates(r, 'c')).toEqual(['2026-12-09', '2026-12-09']);
  });
});

describe('constraints', () => {
  it('start no earlier than pushes a task later', () => {
    const r = scheduleTasks([task('a', 2, { start: MON, constraint: { type: 'snet', date: d('2026-12-10') } })]);
    expect(dates(r, 'a')).toEqual(['2026-12-10', '2026-12-11']);
  });
  it('finish no earlier than pushes a task later', () => {
    const r = scheduleTasks([task('a', 2, { start: MON, constraint: { type: 'fnet', date: d('2026-12-11') } })]);
    expect(dates(r, 'a')).toEqual(['2026-12-10', '2026-12-11']);
  });
  it('start no later than reports a conflict and does not move the task', () => {
    const r = scheduleTasks([task('a', 3, { start: MON }), task('b', 1, { constraint: { type: 'snlt', date: d('2026-12-09') } })], [link('a', 'b')]);
    expect(dates(r, 'b')).toEqual(['2026-12-10', '2026-12-10']);
    expect(r.conflicts).toEqual([{ id: 'b', type: 'snlt', date: d('2026-12-09'), actual: d('2026-12-10') }]);
  });
  it('finish no later than reports only when broken', () => {
    const ok = scheduleTasks([task('a', 2, { start: MON, constraint: { type: 'fnlt', date: d('2026-12-08') } })]);
    expect(ok.conflicts).toEqual([]);
    const bad = scheduleTasks([task('a', 3, { start: MON, constraint: { type: 'fnlt', date: d('2026-12-08') } })]);
    expect(bad.conflicts[0]).toMatchObject({ id: 'a', type: 'fnlt' });
  });
  it('must start on holds a date later than the links need, and reports when links need later', () => {
    const later = scheduleTasks([task('a', 1, { start: MON }), task('b', 1, { constraint: { type: 'mso', date: d('2026-12-10') } })], [link('a', 'b')]);
    expect(dates(later, 'b')).toEqual(['2026-12-10', '2026-12-10']);
    const clash = scheduleTasks([task('a', 3, { start: MON }), task('b', 1, { constraint: { type: 'mso', date: d('2026-12-08') } })], [link('a', 'b')]);
    expect(dates(clash, 'b')).toEqual(['2026-12-10', '2026-12-10']);
    expect(clash.conflicts[0]).toMatchObject({ id: 'b', type: 'mso' });
  });
  it('must finish on holds a date', () => {
    const r = scheduleTasks([task('a', 2, { start: MON, constraint: { type: 'mfo', date: d('2026-12-11') } })]);
    expect(dates(r, 'a')).toEqual(['2026-12-10', '2026-12-11']);
  });
  it('ignores a constraint with no date', () => {
    const r = scheduleTasks([task('a', 1, { start: MON, constraint: { type: 'snet' } })]);
    expect(dates(r, 'a')).toEqual(['2026-12-07', '2026-12-07']);
  });
});

describe('cycles', () => {
  it('finds a loop and names it', () => {
    expect(findCycle(['a', 'b', 'c'], [link('a', 'b'), link('b', 'c'), link('c', 'a')])).toEqual(['a', 'b', 'c', 'a']);
    expect(findCycle(['a', 'b'], [link('a', 'b')])).toBeNull();
  });
  it('throws a clear error from the scheduler', () => {
    const run = () => scheduleTasks([task('a', 1), task('b', 1)], [link('a', 'b'), link('b', 'a')]);
    expect(run).toThrow(ScheduleCycleError);
    expect(run).toThrow('Circular dependency: a -> b -> a');
    try {
      run();
    } catch (e) {
      expect((e as ScheduleCycleError).cycle).toEqual(['a', 'b', 'a']);
    }
  });
  it('catches a task that depends on itself', () => {
    expect(() => scheduleTasks([task('a', 1)], [link('a', 'a')])).toThrow('Circular dependency: a -> a');
  });
  it('is not fooled by a diamond', () => {
    const t = [task('a', 1, { start: MON }), task('b', 1), task('c', 1), task('e', 1)];
    expect(() => scheduleTasks(t, [link('a', 'b'), link('a', 'c'), link('b', 'e'), link('c', 'e')])).not.toThrow();
  });
});

describe('critical path', () => {
  it('marks the longest chain and gives float to the rest', () => {
    // a(3) -> c(2); b(1) -> c. b has 2 days of float
    const r = scheduleTasks([task('a', 3, { start: MON }), task('b', 1, { start: MON }), task('c', 2)], [link('a', 'c'), link('b', 'c')]);
    expect(r.criticalPath).toEqual(['a', 'c']);
    expect(r.byId.get('b')).toMatchObject({ totalFloat: 2, critical: false });
    expect(r.byId.get('a')).toMatchObject({ totalFloat: 0, critical: true });
    expect(iso(r.projectFinish)).toBe('2026-12-11');
    expect(iso(r.byId.get('b')!.lateStart)).toBe('2026-12-09');
  });
  it('counts float in working days over a weekend', () => {
    const r = scheduleTasks([task('a', 6, { start: MON }), task('b', 1, { start: MON })]);
    expect(r.byId.get('b')!.totalFloat).toBe(5);
    expect(r.criticalPath).toEqual(['a']);
  });
  it('works back through start to start, finish to finish and lag', () => {
    const r = scheduleTasks([task('a', 2, { start: MON }), task('b', 4)], [link('a', 'b', 'SS', 1)]);
    expect(dates(r, 'b')).toEqual(['2026-12-08', '2026-12-11']);
    expect(r.criticalPath).toEqual(['a', 'b']);
    const slack = scheduleTasks([task('a', 1, { start: MON }), task('b', 4)], [link('a', 'b', 'SS', 1)]);
    expect(slack.byId.get('a')).toMatchObject({ totalFloat: 0, critical: true });
    const ff = scheduleTasks([task('a', 2, { start: MON }), task('b', 4), task('c', 6, { start: MON })], [link('a', 'b', 'FF')]);
    expect(dates(ff, 'b')).toEqual(['2026-12-03', '2026-12-08']);
    expect(ff.byId.get('a')!.totalFloat).toBe(ff.byId.get('b')!.totalFloat);
  });
  it('is empty for no tasks', () => {
    const r = scheduleTasks([]);
    expect(r.tasks).toEqual([]);
    expect(r.criticalPath).toEqual([]);
  });
});

describe('baselines', () => {
  it('measures start, finish and duration in working days', () => {
    const v = baselineVariance({ start: MON, finish: d('2026-12-09') }, { start: d('2026-12-09'), finish: d('2026-12-14') });
    expect(v).toEqual({ start: 2, finish: 3, duration: 1 });
  });
  it('is negative for early', () => {
    const v = baselineVariance({ start: d('2026-12-09'), finish: d('2026-12-11') }, { start: MON, finish: d('2026-12-09') });
    expect(v).toEqual({ start: -2, finish: -2, duration: 0 });
  });
});

describe('resources', () => {
  it('reads resource text', () => {
    expect(parseResources('Ann, Bob:50%; Cy:0.25')).toEqual([
      { name: 'Ann', units: 1 },
      { name: 'Bob', units: 0.5 },
      { name: 'Cy', units: 0.25 },
    ]);
    expect(parseResources(['Ann', { name: 'Bob', units: 2 }])).toEqual([
      { name: 'Ann', units: 1 },
      { name: 'Bob', units: 2 },
    ]);
    expect(parseResources(null)).toEqual([]);
  });
  it('adds hours per working day and flags overload', () => {
    const load = resourceLoad([
      { resource: 'Ann', start: d('2026-12-10'), finish: d('2026-12-14') },
      { resource: 'Ann', start: d('2026-12-11'), finish: d('2026-12-11'), units: 0.5 },
      { resource: 'Bob', start: MON, finish: MON, units: 0.5 },
    ]);
    const ann = load.find((l) => l.resource === 'Ann')!;
    expect(ann.days.map((x) => [iso(x.day), x.hours])).toEqual([
      ['2026-12-10', 8],
      ['2026-12-11', 12],
      ['2026-12-14', 8],
    ]);
    expect(ann.peak).toBe(12);
    expect(ann.overloaded.map(iso)).toEqual(['2026-12-11']);
    expect(load.find((l) => l.resource === 'Bob')!.overloaded).toEqual([]);
  });
  it('uses the calendar hours', () => {
    const [ann] = resourceLoad([{ resource: 'Ann', start: MON, finish: MON }], { hoursPerDay: 6 });
    expect(ann.peak).toBe(6);
  });
});
