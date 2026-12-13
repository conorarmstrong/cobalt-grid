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
} from '@cobalt-grid/core';
import type { ColumnKey, GridRow, RowId } from '@cobalt-grid/core';

/** The dates the schedule gives a task, where they differ from the dates the row holds. */
export interface ScheduleChange {
  rowId: RowId;
  /** `YYYY-MM-DD`. */
  start: string;
  /** `YYYY-MM-DD`, the last day of the task. */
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
  /** The loop in the links, when there is one. */
  cycle: string[] | null;
  links: Array<ScheduleLink & { type: LinkType; lag: number }>;
  changes: ScheduleChange[];
  conflicts: ScheduleConflict[];
}

const CONSTRAINTS: ConstraintType[] = ['asap', 'snet', 'fnet', 'snlt', 'fnlt', 'mso', 'mfo'];

/** Runs the schedule for the rows of a Gantt. Rows with no readable start are left out. */
export function planGantt<T>(rows: GridRow<T>[], fields: GanttPlanFields, calendar: WorkCalendar | undefined): GanttPlan {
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
    return { result, cycle: null, links: used, changes, conflicts: result.conflicts };
  } catch (e) {
    if (e instanceof ScheduleCycleError) return { result: null, cycle: e.cycle, links: used, changes: [], conflicts: [] };
    throw e;
  }
}
