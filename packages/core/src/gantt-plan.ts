import {
  ScheduleCycleError,
  dayNumberToISO,
  durationBetween,
  parseLinks,
  scheduleTasks,
  toDayNumber,
  type ConstraintType,
  type DayNumber,
  type LinkType,
  type ScheduleConflict,
  type ScheduleLink,
  type ScheduleResult,
  type ScheduleTask,
  type WorkCalendar,
} from './schedule.js';
import { hasWorkHours, scheduleTimedTasks, snapToWorkingTime, workingMinutesBetween, workingMinutesPerDay, type TimedScheduleResult, type TimedScheduleTask } from './workHours.js';
import { toWallClockMs } from './dates.js';
import type { ColumnKey, GridRow, RowId } from './types.js';

/** The dates the schedule gives a task, where they differ from the dates the row holds. */
export interface ScheduleChange {
  rowId: RowId;
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` when the calendar sets working hours. */
  start: string;
  /** `YYYY-MM-DD`, the last day of the task, or `YYYY-MM-DDTHH:mm` when the calendar sets working hours. */
  end: string;
}

export interface GanttPlanFields {
  startField: ColumnKey;
  endField: ColumnKey;
  dependencyField?: ColumnKey;
  milestoneField?: ColumnKey;
  constraintField?: ColumnKey;
  constraintDateField?: ColumnKey;
}

export interface GanttPlan {
  result: ScheduleResult | null;
  /** The plan in minutes, when the calendar sets working hours. Then `result` is null. */
  timed: TimedScheduleResult | null;
  /** The loop in the links, when there is one. */
  cycle: string[] | null;
  links: Array<ScheduleLink & { type: LinkType; lag: number }>;
  changes: ScheduleChange[];
  conflicts: ScheduleConflict[];
}

const DAY_MS = 86_400_000;

/** The end of a task as a moment. An end with no time of day is the end of that day, so it is the next midnight. */
export function endMoment(ms: number): number {
  return ms % DAY_MS === 0 ? ms + DAY_MS : ms;
}

const CONSTRAINTS: ConstraintType[] = ['asap', 'snet', 'fnet', 'snlt', 'fnlt', 'mso', 'mfo'];

/** Runs the schedule for the rows of a Gantt. Rows with no readable start are left out. */
export function planGantt<T>(rows: GridRow<T>[], fields: GanttPlanFields, calendar: WorkCalendar | undefined): GanttPlan {
  if (hasWorkHours(calendar)) return planTimed(rows, fields, calendar!);
  const rec = (r: GridRow<T>) => r.data as Record<string, unknown>;
  const ids = new Set(rows.map((r) => String(r.id)));
  const tasks: ScheduleTask[] = [];
  const links: GanttPlan['links'] = [];
  const stored = new Map<string, { start: DayNumber; end: DayNumber | null }>();
  for (const row of rows) {
    const data = rec(row);
    const start = toDayNumber(data[fields.startField]);
    const id = String(row.id);
    const specs = fields.dependencyField ? parseLinks(data[fields.dependencyField], ids) : [];
    // A task with no start cannot be placed, unless links place it
    if (start === null && specs.length === 0) continue;
    const end = toDayNumber(data[fields.endField]);
    const milestone = fields.milestoneField ? Boolean(data[fields.milestoneField]) : false;
    const duration = milestone ? 0 : start !== null && end !== null && end >= start ? Math.max(1, durationBetween(start, end, calendar)) : 1;
    const task: ScheduleTask = { id, duration };
    if (start !== null) {
      task.start = start;
      stored.set(id, { start, end });
    }
    const kind = fields.constraintField ? String(data[fields.constraintField] ?? '').toLowerCase() : '';
    if (CONSTRAINTS.includes(kind as ConstraintType) && kind !== 'asap') {
      const date = fields.constraintDateField ? toDayNumber(data[fields.constraintDateField]) : null;
      if (date !== null) task.constraint = { type: kind as ConstraintType, date };
    }
    tasks.push(task);
    for (const s of specs) links.push({ from: s.id, to: id, type: s.type, lag: s.lag });
  }
  const known = new Set(tasks.map((t) => t.id));
  const used = links.filter((l) => known.has(l.from));
  try {
    const result = scheduleTasks(tasks, used, { calendar });
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    const changes: ScheduleChange[] = [];
    for (const t of result.tasks) {
      const was = stored.get(t.id);
      const row = byId.get(t.id);
      if (!row) continue;
      if (was && was.start === t.start && was.end === t.finish) continue;
      changes.push({ rowId: row.id, start: dayNumberToISO(t.start), end: dayNumberToISO(t.finish) });
    }
    return { result, timed: null, cycle: null, links: used, changes, conflicts: result.conflicts };
  } catch (e) {
    if (e instanceof ScheduleCycleError) return { result: null, timed: null, cycle: e.cycle, links: used, changes: [], conflicts: [] };
    throw e;
  }
}

function planTimed<T>(rows: GridRow<T>[], fields: GanttPlanFields, calendar: WorkCalendar): GanttPlan {
  const rec = (r: GridRow<T>) => r.data as Record<string, unknown>;
  const ids = new Set(rows.map((r) => String(r.id)));
  const perDay = workingMinutesPerDay(calendar);
  const tasks: TimedScheduleTask[] = [];
  const links: GanttPlan['links'] = [];
  const stored = new Map<string, { start: number; end: number | null }>();
  for (const row of rows) {
    const data = rec(row);
    const start = toWallClockMs(data[fields.startField]);
    const id = String(row.id);
    const specs = fields.dependencyField ? parseLinks(data[fields.dependencyField], ids) : [];
    if (start === null && specs.length === 0) continue;
    const end = toWallClockMs(data[fields.endField]);
    const milestone = fields.milestoneField ? Boolean(data[fields.milestoneField]) : false;
    let minutes = perDay;
    if (milestone) minutes = 0;
    else if (start !== null && end !== null && endMoment(end) > start) minutes = Math.max(1, workingMinutesBetween(start, endMoment(end), calendar));
    const task: TimedScheduleTask = { id, minutes };
    if (start !== null) {
      task.start = snapToWorkingTime(start, 'forward', calendar);
      stored.set(id, { start, end });
    }
    const kind = fields.constraintField ? String(data[fields.constraintField] ?? '').toLowerCase() : '';
    if (CONSTRAINTS.includes(kind as ConstraintType) && kind !== 'asap') {
      const date = fields.constraintDateField ? toWallClockMs(data[fields.constraintDateField]) : null;
      if (date !== null) task.constraint = { type: kind as ConstraintType, date };
    }
    tasks.push(task);
    for (const s of specs) links.push({ from: s.id, to: id, type: s.type, lag: s.lag });
  }
  const known = new Set(tasks.map((t) => t.id));
  const used = links.filter((l) => known.has(l.from));
  try {
    const timed = scheduleTimedTasks(tasks, used, { calendar });
    const byId = new Map(rows.map((r) => [String(r.id), r]));
    const text = (ms: number) => new Date(ms).toISOString().slice(0, 16);
    const changes: ScheduleChange[] = [];
    for (const t of timed.tasks) {
      const was = stored.get(t.id);
      const row = byId.get(t.id);
      if (!row) continue;
      if (was && was.start === t.start && was.end !== null && endMoment(was.end) === t.finish) continue;
      changes.push({ rowId: row.id, start: text(t.start), end: text(t.finish) });
    }
    const conflicts = timed.conflicts.map((c) => ({ id: c.id, type: c.type, date: Math.floor(c.date / DAY_MS), actual: Math.floor(c.actual / DAY_MS) }));
    return { result: null, timed, cycle: null, links: used, changes, conflicts };
  } catch (e) {
    if (e instanceof ScheduleCycleError) return { result: null, timed: null, cycle: e.cycle, links: used, changes: [], conflicts: [] };
    throw e;
  }
}
