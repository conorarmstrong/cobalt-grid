// Project scheduling as pure functions: working-day calendars, links with lag, a forward and a
// backward pass, the critical path, baselines and resource load. Days are whole numbers of days
// since 1970-01-01, on the calendar a person sees (no time zone arithmetic). A task covers its
// first and last day, both included, so a one day task starts and finishes on the same day.

import { toWallClockMs } from './dates.js';
import type { WorkHours } from './workHours.js';

const DAY_MS = 86_400_000;

/** A day as a whole number of days since 1970-01-01. */
export type DayNumber = number;

/** The day a value falls on. Null when the value is not a date. */
export function toDayNumber(value: unknown): DayNumber | null {
  if (typeof value === 'number' && Number.isInteger(value) && Math.abs(value) < 100_000) return value;
  const ms = toWallClockMs(value);
  return ms === null ? null : Math.floor(ms / DAY_MS);
}

/** A day as `YYYY-MM-DD`. */
export function dayNumberToISO(day: DayNumber): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/** Which days are worked. Weekends and holidays are not. */
export interface WorkCalendar {
  /** Weekdays that are worked, 0 (Sunday) to 6. Default Monday to Friday. */
  workWeek?: number[];
  /** Days that are not worked, as `YYYY-MM-DD` or a Date. */
  holidays?: Array<string | Date | DayNumber>;
  /** Hours worked in a working day. Default 8. Used by the resource load. */
  hoursPerDay?: number;
  /**
   * The hours worked within a working day, as `{ start: '09:00', end: '17:00', breaks: [...] }`.
   * Without it a day is whole and nothing here changes. See `scheduleTimedTasks`.
   */
  workHours?: WorkHours;
}

const DEFAULT_WEEK = [1, 2, 3, 4, 5];
const REACH = 3660;

interface Resolved {
  week: boolean[];
  holidays: Set<number>;
  hoursPerDay: number;
}

const resolved = new WeakMap<object, Resolved>();
const DEFAULT_CALENDAR: WorkCalendar = {};

function resolve(cal: WorkCalendar | undefined): Resolved {
  const key = cal ?? DEFAULT_CALENDAR;
  let r = resolved.get(key);
  if (r) return r;
  const days = (key.workWeek ?? DEFAULT_WEEK).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  const week = Array.from({ length: 7 }, (_, d) => (days.length > 0 ? days.includes(d) : DEFAULT_WEEK.includes(d)));
  const holidays = new Set<number>();
  for (const h of key.holidays ?? []) {
    const d = toDayNumber(h);
    if (d !== null) holidays.add(d);
  }
  r = { week, holidays, hoursPerDay: key.hoursPerDay && key.hoursPerDay > 0 ? key.hoursPerDay : 8 };
  resolved.set(key, r);
  return r;
}

function weekdayOf(day: DayNumber): number {
  return (((day + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
}

/** Whether work happens on a day. */
export function isWorkingDay(day: DayNumber, calendar?: WorkCalendar): boolean {
  const r = resolve(calendar);
  return r.week[weekdayOf(day)] && !r.holidays.has(day);
}

/**
 * How many working days there are from 1970-01-01 up to, not including, `day`. Negative before it.
 * It does not loop over the years, so it is cheap for any date.
 */
export function workingDaysSinceEpoch(day: DayNumber, calendar?: WorkCalendar): number {
  const r = resolve(calendar);
  const weeks = Math.floor(day / 7);
  let n = weeks * r.week.filter(Boolean).length;
  for (let d = weeks * 7; d < day; d++) if (r.week[weekdayOf(d)]) n++;
  for (const h of r.holidays) {
    if (!r.week[weekdayOf(h)]) continue;
    if (h >= 0 && h < day) n--;
    else if (h < 0 && h >= day) n++;
  }
  return n;
}

/** The day itself when it is worked, else the next working day. */
export function nextWorkingDay(day: DayNumber, calendar?: WorkCalendar): DayNumber {
  let d = day;
  for (let i = 0; i < REACH && !isWorkingDay(d, calendar); i++) d++;
  return d;
}

/** The day itself when it is worked, else the working day before it. */
export function previousWorkingDay(day: DayNumber, calendar?: WorkCalendar): DayNumber {
  let d = day;
  for (let i = 0; i < REACH && !isWorkingDay(d, calendar); i++) d--;
  return d;
}

/**
 * The day `n` working days after `day`, or before it for a negative `n`. With `n` of 0 it is the
 * next working day on or after `day`.
 */
export function addWorkingDays(day: DayNumber, n: number, calendar?: WorkCalendar): DayNumber {
  const step = n < 0 ? -1 : 1;
  let d = n < 0 ? previousWorkingDay(day, calendar) : nextWorkingDay(day, calendar);
  for (let left = Math.abs(Math.trunc(n)); left > 0; left--) {
    d += step;
    for (let i = 0; i < REACH && !isWorkingDay(d, calendar); i++) d += step;
  }
  return d;
}

/** How many working days there are from `from` up to, not including, `to`. Negative when `to` is earlier. */
export function workingDaysBetween(from: DayNumber, to: DayNumber, calendar?: WorkCalendar): number {
  if (to < from) return -workingDaysBetween(to, from, calendar);
  let n = 0;
  for (let d = from; d < to; d++) if (isWorkingDay(d, calendar)) n++;
  return n;
}

/** The last day of a task of `duration` working days that starts on `start`. A duration of 0 is a milestone. */
export function finishFor(start: DayNumber, duration: number, calendar?: WorkCalendar): DayNumber {
  const s = nextWorkingDay(start, calendar);
  return duration <= 0 ? s : addWorkingDays(s, duration - 1, calendar);
}

/** The first day of a task of `duration` working days that finishes on `finish`. */
export function startFor(finish: DayNumber, duration: number, calendar?: WorkCalendar): DayNumber {
  const f = previousWorkingDay(finish, calendar);
  return duration <= 0 ? f : addWorkingDays(f, -(duration - 1), calendar);
}

/** How many working days a task from `start` to `finish`, both included, takes. */
export function durationBetween(start: DayNumber, finish: DayNumber, calendar?: WorkCalendar): number {
  if (finish < start) return 0;
  return workingDaysBetween(start, finish + 1, calendar);
}

// ==================== Links ====================

export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';

/** A dependency. `from` is the predecessor, `to` the task that waits. `lag` is in working days and may be negative. */
export interface ScheduleLink {
  from: string;
  to: string;
  /** Default `'FS'`: `to` starts after `from` finishes. */
  type?: LinkType;
  lag?: number;
}

/** One dependency written on a task, as the predecessor's id with a type and a lag. */
export interface LinkSpec {
  id: string;
  type: LinkType;
  lag: number;
}

const SPEC = /^(.+?)(FS|SS|FF|SF)([+-]\d+)?d?$/;

/**
 * Reads the dependencies written on a task. Each is an id, or an id with a type and a lag, as
 * `7`, `7FS`, `7SS+2` or `7FF-1d`. A value is a comma separated string, an array of those, or an
 * array of `{ id, type, lag }`. Without a type it is finish to start with no lag. A lag is only
 * read after a type, so an id such as `task-1` stays whole. `known` is the ids that exist: a
 * written id that matches one is taken whole.
 */
export function parseLinks(value: unknown, known?: ReadonlySet<string>): LinkSpec[] {
  const items: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : value == null ? [] : [value];
  const out: LinkSpec[] = [];
  for (const item of items) {
    if (item && typeof item === 'object') {
      const o = item as { id?: unknown; type?: unknown; lag?: unknown };
      if (o.id === undefined || o.id === null || String(o.id) === '') continue;
      const type = typeof o.type === 'string' && /^(FS|SS|FF|SF)$/i.test(o.type) ? (o.type.toUpperCase() as LinkType) : 'FS';
      out.push({ id: String(o.id), type, lag: Number.isFinite(Number(o.lag)) ? Number(o.lag) : 0 });
      continue;
    }
    const text = String(item ?? '').trim();
    if (!text) continue;
    const m = known?.has(text) ? null : SPEC.exec(text);
    out.push(m ? { id: m[1].trim(), type: m[2] as LinkType, lag: m[3] ? Number(m[3]) : 0 } : { id: text, type: 'FS', lag: 0 });
  }
  return out;
}

/** A link written back as text, as `7SS+2`. A plain finish to start link with no lag is just the id. */
export function formatLink(link: LinkSpec): string {
  if (link.type === 'FS' && link.lag === 0) return link.id;
  return `${link.id}${link.type}${link.lag > 0 ? '+' : ''}${link.lag || ''}`;
}

// ==================== Scheduling ====================

/** What a constraint asks of a task. */
export type ConstraintType =
  /** As soon as its links allow. The default. */
  | 'asap'
  /** Start no earlier than the date. */
  | 'snet'
  /** Finish no earlier than the date. */
  | 'fnet'
  /** Start no later than the date. A task that cannot is reported, and not moved. */
  | 'snlt'
  /** Finish no later than the date. A task that cannot is reported, and not moved. */
  | 'fnlt'
  /** Must start on the date. */
  | 'mso'
  /** Must finish on the date. */
  | 'mfo';

export interface ScheduleTask {
  id: string;
  /** Working days it takes. 0 is a milestone. */
  duration: number;
  /** Where a task with no predecessor starts. Without it, `projectStart`. */
  start?: DayNumber;
  constraint?: { type: ConstraintType; date?: DayNumber };
}

export interface ScheduleOptions {
  calendar?: WorkCalendar;
  /** Where a task with no start and no predecessor starts. Default the earliest start given, else 1970-01-01. */
  projectStart?: DayNumber;
}

/** A task that the dates and links could not satisfy. */
export interface ScheduleConflict {
  id: string;
  /** Which constraint is broken. */
  type: ConstraintType;
  date: DayNumber;
  /** The start, for a start constraint, or the finish, for a finish constraint, that the task got. */
  actual: DayNumber;
}

export interface ScheduledTask {
  id: string;
  start: DayNumber;
  finish: DayNumber;
  duration: number;
  /** The latest the task can start without moving the end of the project. */
  lateStart: DayNumber;
  lateFinish: DayNumber;
  /** Working days it can start later without moving the end of the project. */
  totalFloat: number;
  /** On the critical path: it has no float. */
  critical: boolean;
}

export interface ScheduleResult {
  /** In the order the forward pass reached them: a task comes after what it waits for. */
  tasks: ScheduledTask[];
  byId: Map<string, ScheduledTask>;
  projectStart: DayNumber;
  projectFinish: DayNumber;
  /** Ids of the critical tasks, by start. */
  criticalPath: string[];
  conflicts: ScheduleConflict[];
  /** Links that name a task which does not exist. */
  unknownLinks: ScheduleLink[];
}

/** Thrown when links form a loop. `cycle` is the ids around it, the first repeated at the end. */
export class ScheduleCycleError extends Error {
  readonly cycle: string[];
  constructor(cycle: string[]) {
    super(`Circular dependency: ${cycle.join(' -> ')}`);
    this.name = 'ScheduleCycleError';
    this.cycle = cycle;
  }
}

/** One loop in the links, as the ids around it with the first repeated at the end. Null when there is none. */
export function findCycle(ids: Iterable<string>, links: ScheduleLink[]): string[] | null {
  const known = new Set(ids);
  const next = new Map<string, string[]>();
  for (const l of links) {
    if (!known.has(l.from) || !known.has(l.to)) continue;
    const list = next.get(l.from);
    if (list) list.push(l.to);
    else next.set(l.from, [l.to]);
  }
  const state = new Map<string, 1 | 2>();
  const path: string[] = [];
  const visit = (id: string): string[] | null => {
    state.set(id, 1);
    path.push(id);
    for (const to of next.get(id) ?? []) {
      const s = state.get(to);
      if (s === 1) return [...path.slice(path.indexOf(to)), to];
      if (!s) {
        const found = visit(to);
        if (found) return found;
      }
    }
    path.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of known) if (!state.get(id)) {
    const found = visit(id);
    if (found) return found;
  }
  return null;
}

/**
 * Works out the dates of a project. A task with no predecessor starts on its own `start`. One with
 * predecessors starts as soon as its links allow, and no sooner than a constraint says. Everything
 * falls on working days. It then runs back from the end of the project to find how far each task can
 * slip, and the tasks that cannot are the critical path.
 *
 * Throws a `ScheduleCycleError` when the links loop. Links to ids that do not exist are left out
 * and listed in `unknownLinks`.
 */
export function scheduleTasks(tasks: ScheduleTask[], links: ScheduleLink[] = [], options: ScheduleOptions = {}): ScheduleResult {
  const cal = options.calendar;
  const byTask = new Map(tasks.map((t) => [t.id, t]));
  const good: ScheduleLink[] = [];
  const unknownLinks: ScheduleLink[] = [];
  for (const l of links) (byTask.has(l.from) && byTask.has(l.to) && l.from !== l.to ? good : unknownLinks).push(l);
  const selfLoop = links.find((l) => l.from === l.to && byTask.has(l.from));
  if (selfLoop) throw new ScheduleCycleError([selfLoop.from, selfLoop.from]);
  const cycle = findCycle(byTask.keys(), good);
  if (cycle) throw new ScheduleCycleError(cycle);

  const preds = new Map<string, ScheduleLink[]>();
  const succs = new Map<string, ScheduleLink[]>();
  for (const l of good) {
    (preds.get(l.to) ?? preds.set(l.to, []).get(l.to)!).push(l);
    (succs.get(l.from) ?? succs.set(l.from, []).get(l.from)!).push(l);
  }

  // Order so a task comes after what it waits for, keeping the given order where it can
  const order: string[] = [];
  const waiting = new Map<string, number>();
  for (const t of tasks) waiting.set(t.id, preds.get(t.id)?.length ?? 0);
  const queue = tasks.filter((t) => waiting.get(t.id) === 0).map((t) => t.id);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    order.push(id);
    for (const l of succs.get(id) ?? []) {
      const left = (waiting.get(l.to) ?? 0) - 1;
      waiting.set(l.to, left);
      if (left === 0) queue.push(l.to);
    }
  }

  const given = tasks.map((t) => t.start).filter((d): d is number => d !== undefined);
  const base = options.projectStart ?? (given.length > 0 ? Math.min(...given) : 0);
  const start = new Map<string, number>();
  const finish = new Map<string, number>();
  const dur = (id: string) => Math.max(0, Math.round(byTask.get(id)!.duration || 0));
  const conflicts: ScheduleConflict[] = [];

  for (const id of order) {
    const task = byTask.get(id)!;
    const d = dur(id);
    const incoming = preds.get(id) ?? [];
    let s = incoming.length === 0 ? (task.start ?? base) : -Infinity;
    for (const l of incoming) {
      const lag = l.lag ?? 0;
      const type = l.type ?? 'FS';
      const pStart = start.get(l.from)!;
      const pFinish = finish.get(l.from)!;
      if (type === 'FS') s = Math.max(s, addWorkingDays(pFinish, 1 + lag, cal));
      else if (type === 'SS') s = Math.max(s, addWorkingDays(pStart, lag, cal));
      else if (type === 'FF') s = Math.max(s, startFor(addWorkingDays(pFinish, lag, cal), d, cal));
      else s = Math.max(s, startFor(addWorkingDays(pStart, lag, cal), d, cal));
    }
    s = nextWorkingDay(s, cal);
    const c = task.constraint;
    const cd = c?.date;
    if (c && cd !== undefined) {
      if (c.type === 'snet') s = Math.max(s, nextWorkingDay(cd, cal));
      else if (c.type === 'fnet') s = Math.max(s, startFor(cd, d, cal));
      else if (c.type === 'mso') {
        const want = nextWorkingDay(cd, cal);
        if (s > want) conflicts.push({ id, type: 'mso', date: cd, actual: s });
        else s = want;
      } else if (c.type === 'mfo') {
        const want = startFor(cd, d, cal);
        if (s > want) conflicts.push({ id, type: 'mfo', date: cd, actual: finishFor(s, d, cal) });
        else s = want;
      }
    }
    const f = finishFor(s, d, cal);
    if (c && cd !== undefined) {
      if (c.type === 'snlt' && s > cd) conflicts.push({ id, type: 'snlt', date: cd, actual: s });
      if (c.type === 'fnlt' && f > cd) conflicts.push({ id, type: 'fnlt', date: cd, actual: f });
    }
    start.set(id, s);
    finish.set(id, f);
  }

  const first = order.length > 0 ? Math.min(...order.map((id) => start.get(id)!)) : base;
  const last = order.length > 0 ? Math.max(...order.map((id) => finish.get(id)!)) : base;

  // Backward pass: the latest each task can finish without moving the end of the project
  const lateStart = new Map<string, number>();
  const lateFinish = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const d = dur(id);
    let lf = last;
    let ls = Infinity;
    for (const l of succs.get(id) ?? []) {
      const lag = l.lag ?? 0;
      const type = l.type ?? 'FS';
      const sStart = lateStart.get(l.to)!;
      const sFinish = lateFinish.get(l.to)!;
      if (type === 'FS') lf = Math.min(lf, addWorkingDays(sStart, -(1 + lag), cal));
      else if (type === 'FF') lf = Math.min(lf, addWorkingDays(sFinish, -lag, cal));
      else if (type === 'SS') ls = Math.min(ls, addWorkingDays(sStart, -lag, cal));
      else ls = Math.min(ls, addWorkingDays(sFinish, -lag, cal));
    }
    const lateS = Math.min(startFor(lf, d, cal), ls);
    lateStart.set(id, lateS);
    lateFinish.set(id, finishFor(lateS, d, cal));
  }

  const scheduled: ScheduledTask[] = order.map((id) => {
    const floatDays = workingDaysBetween(start.get(id)!, lateStart.get(id)!, cal);
    return {
      id,
      start: start.get(id)!,
      finish: finish.get(id)!,
      duration: dur(id),
      lateStart: lateStart.get(id)!,
      lateFinish: lateFinish.get(id)!,
      totalFloat: floatDays,
      critical: floatDays <= 0,
    };
  });
  return {
    tasks: scheduled,
    byId: new Map(scheduled.map((t) => [t.id, t])),
    projectStart: first,
    projectFinish: last,
    criticalPath: scheduled
      .filter((t) => t.critical)
      .sort((a, b) => a.start - b.start)
      .map((t) => t.id),
    conflicts,
    unknownLinks,
  };
}

// ==================== Baselines ====================

export interface BaselineVariance {
  /** Working days the start is after the baseline. Negative is early. */
  start: number;
  /** Working days the finish is after the baseline. Negative is early. */
  finish: number;
  /** Working days longer than the baseline. */
  duration: number;
}

/** How far a task is from its baseline, in working days. Positive means late. */
export function baselineVariance(
  baseline: { start: DayNumber; finish: DayNumber },
  actual: { start: DayNumber; finish: DayNumber },
  calendar?: WorkCalendar
): BaselineVariance {
  return {
    start: workingDaysBetween(baseline.start, actual.start, calendar),
    finish: workingDaysBetween(baseline.finish, actual.finish, calendar),
    duration: durationBetween(actual.start, actual.finish, calendar) - durationBetween(baseline.start, baseline.finish, calendar),
  };
}

// ==================== Resources ====================

/** A resource on a task, with the share of its time the task takes. */
export interface ResourceUse {
  name: string;
  /** A fraction of a working day, 1 being all of it. Default 1. */
  units: number;
}

/**
 * Reads the resources of a task. A value is a comma or semicolon separated string, as
 * `Ann, Bob:50%`, or an array of names or of `{ name, units }`. A share is a percentage (`50%`) or a
 * fraction (`0.5`).
 */
export function parseResources(value: unknown): ResourceUse[] {
  const items: unknown[] = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;]/) : value == null ? [] : [value];
  const out: ResourceUse[] = [];
  for (const item of items) {
    if (item && typeof item === 'object') {
      const o = item as { name?: unknown; units?: unknown };
      if (o.name === undefined || String(o.name).trim() === '') continue;
      const u = Number(o.units);
      out.push({ name: String(o.name).trim(), units: Number.isFinite(u) && o.units !== null && o.units !== '' ? u : 1 });
      continue;
    }
    const text = String(item ?? '').trim();
    if (!text) continue;
    const m = /^(.*?)\s*[:@]\s*(\d+(?:\.\d+)?)\s*(%?)$/.exec(text);
    if (m && m[1]) {
      const n = Number(m[2]);
      out.push({ name: m[1].trim(), units: m[3] ? n / 100 : n });
    } else out.push({ name: text, units: 1 });
  }
  return out;
}

export interface ResourceAssignment {
  resource: string;
  start: DayNumber;
  finish: DayNumber;
  /** Default 1. */
  units?: number;
}

export interface ResourceDayLoad {
  day: DayNumber;
  hours: number;
}

export interface ResourceLoad {
  resource: string;
  /** Hours on each working day the resource is busy, by day. */
  days: ResourceDayLoad[];
  /** The most hours on one day. */
  peak: number;
  /** Days with more hours than a working day holds. */
  overloaded: DayNumber[];
}

/**
 * The hours each resource is given on each working day. A task that has `units` of 1 takes a whole
 * working day, `hoursPerDay` hours, on every working day it covers. A resource is overloaded on a day
 * when its hours pass `hoursPerDay`.
 */
export function resourceLoad(assignments: ResourceAssignment[], calendar?: WorkCalendar): ResourceLoad[] {
  const hours = resolve(calendar).hoursPerDay;
  const by = new Map<string, Map<number, number>>();
  for (const a of assignments) {
    const days = by.get(a.resource) ?? by.set(a.resource, new Map()).get(a.resource)!;
    const share = (a.units ?? 1) * hours;
    for (let d = a.start; d <= a.finish; d++) if (isWorkingDay(d, calendar)) days.set(d, (days.get(d) ?? 0) + share);
  }
  return [...by.entries()].map(([resource, map]) => {
    const days = [...map.entries()].sort((a, b) => a[0] - b[0]).map(([day, h]) => ({ day, hours: h }));
    return {
      resource,
      days,
      peak: days.reduce((m, d) => Math.max(m, d.hours), 0),
      overloaded: days.filter((d) => d.hours > hours + 1e-9).map((d) => d.day),
    };
  });
}
