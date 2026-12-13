// Working hours within a day. A working day holds a few hours, as 09:00 to 17:00 with a lunch break,
// and a task can take hours. Every moment is turned into a count of working minutes since the start of
// 1970-01-01, which only grows while work happens. Durations then add up, and weekends, holidays,
// nights and breaks cost nothing. Times are wall clock milliseconds, as `toWallClockMs` reads them.

import { findCycle, isWorkingDay, ScheduleCycleError, workingDaysSinceEpoch, type LinkType, type ScheduleLink, type WorkCalendar } from './schedule.js';

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

/** A time of day as `HH:mm`, or as minutes after midnight. */
export type TimeOfDay = string | number;

/** The hours worked within a working day. */
export interface WorkHours {
  /** When work starts. Default `'09:00'`. */
  start?: TimeOfDay;
  /** When work ends. Default `'17:00'`. */
  end?: TimeOfDay;
  /** Pauses inside the day, such as lunch. Nothing is worked in them. */
  breaks?: Array<{ start: TimeOfDay; end: TimeOfDay }>;
}

function minutesOf(t: TimeOfDay | undefined, fallback: number): number {
  if (typeof t === 'number') return Number.isFinite(t) ? t : fallback;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t ?? '').trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
}

interface Hours {
  /** Worked stretches in a day, as minutes after midnight, in order. */
  segments: Array<[number, number]>;
  perDay: number;
}

const cache = new WeakMap<object, Hours | null>();

function hoursOf(calendar: WorkCalendar | undefined): Hours | null {
  if (!calendar?.workHours) return null;
  let h = cache.get(calendar);
  if (h !== undefined) return h;
  const w = calendar.workHours;
  const from = Math.max(0, minutesOf(w.start, 540));
  const to = Math.min(1440, minutesOf(w.end, 1020));
  let segments: Array<[number, number]> = to > from ? [[from, to]] : [];
  const breaks = (w.breaks ?? [])
    .map((b) => [minutesOf(b.start, NaN), minutesOf(b.end, NaN)] as [number, number])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((a, b) => a[0] - b[0]);
  for (const [a, b] of breaks) {
    const next: Array<[number, number]> = [];
    for (const [s, e] of segments) {
      if (b <= s || a >= e) next.push([s, e]);
      else {
        if (a > s) next.push([s, a]);
        if (b < e) next.push([b, e]);
      }
    }
    segments = next;
  }
  const perDay = segments.reduce((n, [s, e]) => n + e - s, 0);
  h = perDay > 0 ? { segments, perDay } : null;
  cache.set(calendar, h);
  return h;
}

/** Whether the calendar sets working hours that leave some time to work. */
export function hasWorkHours(calendar?: WorkCalendar): boolean {
  return hoursOf(calendar) !== null;
}

/** Minutes worked in a working day. Without working hours, 24 hours. */
export function workingMinutesPerDay(calendar?: WorkCalendar): number {
  return hoursOf(calendar)?.perDay ?? 1440;
}

const WHOLE: Hours = { segments: [[0, 1440]], perDay: 1440 };

/** Working minutes from 1970-01-01 up to a moment. */
export function workingPosition(ms: number, calendar?: WorkCalendar): number {
  const h = hoursOf(calendar) ?? WHOLE;
  const day = Math.floor(ms / DAY_MS);
  let pos = workingDaysSinceEpoch(day, calendar) * h.perDay;
  if (isWorkingDay(day, calendar)) {
    const m = (ms - day * DAY_MS) / MIN_MS;
    for (const [s, e] of h.segments) pos += Math.max(0, Math.min(m, e) - s);
  }
  return pos;
}

function nthWorkingDay(k: number, calendar: WorkCalendar | undefined): number {
  let lo = -200_000;
  let hi = 200_000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (workingDaysSinceEpoch(mid + 1, calendar) > k) hi = mid;
    else lo = mid + 1;
  }
  // The search stops at its edge when the calendar has no such working day within range
  if (!isWorkingDay(lo, calendar) || workingDaysSinceEpoch(lo, calendar) !== k) throw new RangeError('The calendar has no working day for that many working minutes within range');
  return lo;
}

/**
 * The moment a count of working minutes falls on. At the end of a working stretch the count is also
 * the start of the next, so `edge` says which: `'start'` gives the next moment work can begin, `'end'`
 * gives the moment the work before it finished.
 */
export function workingInstant(position: number, edge: 'start' | 'end', calendar?: WorkCalendar): number {
  const h = hoursOf(calendar) ?? WHOLE;
  let k = Math.floor(position / h.perDay);
  let r = position - k * h.perDay;
  if (edge === 'end' && r === 0) {
    k--;
    r = h.perDay;
  }
  let minute = 0;
  for (const [s, e] of h.segments) {
    const len = e - s;
    if (edge === 'start' ? r < len : r <= len) {
      minute = s + r;
      break;
    }
    r -= len;
  }
  return nthWorkingDay(k, calendar) * DAY_MS + minute * MIN_MS;
}

/** A moment moved to working time: `'forward'` to when work next starts, `'back'` to when it last stopped. A moment in working time is kept. */
export function snapToWorkingTime(ms: number, direction: 'forward' | 'back', calendar?: WorkCalendar): number {
  const p = workingPosition(ms, calendar);
  return workingInstant(p, direction === 'forward' ? 'start' : 'end', calendar);
}

/** The moment `minutes` of work after `ms`. */
export function addWorkingMinutes(ms: number, minutes: number, calendar?: WorkCalendar): number {
  return workingInstant(workingPosition(ms, calendar) + minutes, minutes < 0 ? 'start' : 'end', calendar);
}

/** Working minutes between two moments. Negative when `to` is earlier. */
export function workingMinutesBetween(from: number, to: number, calendar?: WorkCalendar): number {
  return workingPosition(to, calendar) - workingPosition(from, calendar);
}

// ==================== Scheduling in minutes ====================

export type TimedConstraintType = 'asap' | 'snet' | 'fnet' | 'snlt' | 'fnlt' | 'mso' | 'mfo';

export interface TimedScheduleTask {
  id: string;
  /** Working minutes it takes. 0 is a milestone. */
  minutes: number;
  /** Where a task with no predecessor starts, as wall clock milliseconds. */
  start?: number;
  constraint?: { type: TimedConstraintType; date?: number };
}

export interface TimedScheduleOptions {
  calendar?: WorkCalendar;
  /** Where a task with no start and no predecessor starts. Default the earliest start given. */
  projectStart?: number;
}

export interface TimedScheduledTask {
  id: string;
  /** When the work starts, as wall clock milliseconds. */
  start: number;
  /** When the work ends. */
  finish: number;
  minutes: number;
  lateStart: number;
  lateFinish: number;
  /** Working minutes it can start later without moving the end of the project. */
  totalFloat: number;
  critical: boolean;
}

export interface TimedConflict {
  id: string;
  type: TimedConstraintType;
  date: number;
  actual: number;
}

export interface TimedScheduleResult {
  tasks: TimedScheduledTask[];
  byId: Map<string, TimedScheduledTask>;
  projectStart: number;
  projectFinish: number;
  criticalPath: string[];
  conflicts: TimedConflict[];
  unknownLinks: ScheduleLink[];
}

/**
 * Plans tasks that take working minutes, in the way `scheduleTasks` plans tasks that take days. A link
 * `lag` is in working days, each as long as the working day. A calendar with no working hours counts
 * a day as 24 hours of work, on the working days. Throws a `ScheduleCycleError` when the links loop.
 */
export function scheduleTimedTasks(tasks: TimedScheduleTask[], links: ScheduleLink[] = [], options: TimedScheduleOptions = {}): TimedScheduleResult {
  const cal = options.calendar;
  const perDay = workingMinutesPerDay(cal);
  const pos = (ms: number) => workingPosition(ms, cal);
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
  const order: string[] = [];
  const waiting = new Map<string, number>();
  for (const t of tasks) waiting.set(t.id, preds.get(t.id)?.length ?? 0);
  const queue = tasks.filter((t) => waiting.get(t.id) === 0).map((t) => t.id);
  for (let i = 0; i < queue.length; i++) {
    order.push(queue[i]);
    for (const l of succs.get(queue[i]) ?? []) {
      const left = (waiting.get(l.to) ?? 0) - 1;
      waiting.set(l.to, left);
      if (left === 0) queue.push(l.to);
    }
  }

  const given = tasks.map((t) => t.start).filter((d): d is number => d !== undefined);
  const base = options.projectStart ?? (given.length > 0 ? given.reduce((a, b) => Math.min(a, b)) : 0);
  const mins = (id: string) => Math.max(0, Math.round(byTask.get(id)!.minutes || 0));
  const S = new Map<string, number>();
  const conflicts: TimedConflict[] = [];

  for (const id of order) {
    const task = byTask.get(id)!;
    const m = mins(id);
    const incoming = preds.get(id) ?? [];
    let s = incoming.length === 0 ? pos(task.start ?? base) : -Infinity;
    for (const l of incoming) {
      const lag = (l.lag ?? 0) * perDay;
      const type = l.type ?? 'FS';
      const pS = S.get(l.from)!;
      const pF = pS + mins(l.from);
      if (type === 'FS') s = Math.max(s, pF + lag);
      else if (type === 'SS') s = Math.max(s, pS + lag);
      else if (type === 'FF') s = Math.max(s, pF + lag - m);
      else s = Math.max(s, pS + lag - m);
    }
    const c = task.constraint;
    if (c && c.date !== undefined) {
      const cd = pos(c.date);
      const at = (p: number, end: boolean) => workingInstant(p, end ? 'end' : 'start', cal);
      if (c.type === 'snet') s = Math.max(s, cd);
      else if (c.type === 'fnet') s = Math.max(s, cd - m);
      else if (c.type === 'mso') {
        if (s > cd) conflicts.push({ id, type: 'mso', date: c.date, actual: at(s, false) });
        else s = cd;
      } else if (c.type === 'mfo') {
        if (s > cd - m) conflicts.push({ id, type: 'mfo', date: c.date, actual: at(s + m, true) });
        else s = cd - m;
      } else if (c.type === 'snlt' && s > cd) conflicts.push({ id, type: 'snlt', date: c.date, actual: at(s, false) });
      else if (c.type === 'fnlt' && s + m > cd) conflicts.push({ id, type: 'fnlt', date: c.date, actual: at(s + m, true) });
    }
    S.set(id, s);
  }

  const startAt = (p: number) => workingInstant(p, 'start', cal);
  const finishAt = (p: number, m: number) => (m === 0 ? startAt(p) : workingInstant(p, 'end', cal));
  const last = order.length > 0 ? order.reduce((a, id) => Math.max(a, S.get(id)! + mins(id)), -Infinity) : pos(base);
  const LS = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const m = mins(id);
    let lf = last;
    let ls = Infinity;
    for (const l of succs.get(id) ?? []) {
      const lag = (l.lag ?? 0) * perDay;
      const type: LinkType = l.type ?? 'FS';
      const sS = LS.get(l.to)!;
      const sF = sS + mins(l.to);
      if (type === 'FS') lf = Math.min(lf, sS - lag);
      else if (type === 'FF') lf = Math.min(lf, sF - lag);
      else if (type === 'SS') ls = Math.min(ls, sS - lag);
      else ls = Math.min(ls, sF - lag);
    }
    LS.set(id, Math.min(lf - m, ls));
  }

  const scheduled: TimedScheduledTask[] = order.map((id) => {
    const m = mins(id);
    const float = LS.get(id)! - S.get(id)!;
    return {
      id,
      start: startAt(S.get(id)!),
      finish: finishAt(S.get(id)! + m, m),
      minutes: m,
      lateStart: startAt(LS.get(id)!),
      lateFinish: finishAt(LS.get(id)! + m, m),
      totalFloat: float,
      critical: float <= 0,
    };
  });
  return {
    tasks: scheduled,
    byId: new Map(scheduled.map((t) => [t.id, t])),
    projectStart: scheduled.length > 0 ? scheduled.reduce((a, t) => Math.min(a, t.start), Infinity) : base,
    projectFinish: scheduled.length > 0 ? scheduled.reduce((a, t) => Math.max(a, t.finish), -Infinity) : base,
    criticalPath: scheduled
      .filter((t) => t.critical)
      .sort((a, b) => a.start - b.start)
      .map((t) => t.id),
    conflicts,
    unknownLinks,
  };
}
