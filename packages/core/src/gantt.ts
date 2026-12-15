// The Gantt timeline as pure functions: the tasks of a plan with their places in time, the phases of a grouped chart, the scale of the
// timeline, the shape of a link and the dates of a moved task. The React `GanttView` and the element's Gantt both draw from these.

import { toWallClockMs } from './dates.js';
import { endMoment, planGantt, type GanttPlan, type GanttPlanFields } from './gantt-plan.js';
import {
  baselineVariance,
  durationBetween,
  finishFor,
  isWorkingDay,
  nextWorkingDay,
  parseLinks,
  parseResources,
  type BaselineVariance,
  type LinkSpec,
  type LinkType,
  type ResourceAssignment,
  type ResourceUse,
  type WorkCalendar,
} from './schedule.js';
import type { ColumnKey, GridRow, RowId } from './types.js';
import { addWorkingMinutes, hasWorkHours, snapToWorkingTime, workingMinutesBetween, workingMinutesPerDay } from './workHours.js';

export const GANTT_DAY_MS = 86_400_000;
const DAY_MS = GANTT_DAY_MS;

/** The colours of the bars: one for each group, in the order the groups are met. */
export const GANTT_PALETTE = [
  { solid: '#6366f1', soft: 'rgba(99, 102, 241, 0.28)', glow: 'rgba(99, 102, 241, 0.45)' },
  { solid: '#0ea5e9', soft: 'rgba(14, 165, 233, 0.28)', glow: 'rgba(14, 165, 233, 0.45)' },
  { solid: '#10b981', soft: 'rgba(16, 185, 129, 0.28)', glow: 'rgba(16, 185, 129, 0.45)' },
  { solid: '#f59e0b', soft: 'rgba(245, 158, 11, 0.28)', glow: 'rgba(245, 158, 11, 0.45)' },
  { solid: '#ec4899', soft: 'rgba(236, 72, 153, 0.28)', glow: 'rgba(236, 72, 153, 0.45)' },
  { solid: '#a855f7', soft: 'rgba(168, 85, 247, 0.28)', glow: 'rgba(168, 85, 247, 0.45)' },
] as const;

export type GanttZoom = 'day' | 'week' | 'month';

/** The pixels one day takes at each zoom. */
export const GANTT_PX_PER_DAY: Record<GanttZoom, number> = { day: 34, week: 20, month: 11 };
/** The height of a row of the chart, in pixels. */
export const GANTT_ROW_HEIGHT = 40;

export interface GanttFields extends GanttPlanFields {
  titleField: ColumnKey;
  progressField?: ColumnKey;
  groupField?: ColumnKey;
  ownerField?: ColumnKey;
  baselineStartField?: ColumnKey;
  baselineEndField?: ColumnKey;
  resourceField?: ColumnKey;
}

export interface GanttTask<T = Record<string, unknown>> {
  row: GridRow<T>;
  id: string;
  title: string;
  groupName: string;
  owner: string;
  /** False when the row has no readable start, so it has no bar */
  dated: boolean;
  startMs: number;
  endMs: number;
  lastMs: number;
  baseline: { startMs: number; endMs: number } | null;
  variance: BaselineVariance | null;
  resources: ResourceUse[];
  critical: boolean;
  conflict: boolean;
  /** 0 to 100 */
  progress: number;
  /** The order the task's group was met in, for a colour */
  colorIndex: number;
  deps: string[];
  links: LinkSpec[];
  isMilestone: boolean;
  /** Whether the row has an end of its own. Without one the bar is drawn four days long, which is not data. */
  hasEnd: boolean;
}

export interface GanttModel<T = Record<string, unknown>> {
  plan: GanttPlan | null;
  tasks: Array<GanttTask<T>>;
  /** Whether the calendar sets working hours, so bars are drawn in working time */
  hoursMode: boolean;
}

export interface GanttModelOptions {
  calendar?: WorkCalendar;
  autoSchedule?: boolean;
  /** The group of a task whose group field is empty */
  generalLabel: string;
  /**
   * Every row the links and the plan reach, when `rows` are only some of them, as a chart that a filter or a page shows. Links
   * are read against all of them, and the plan is worked out on all of them, so a task that is not shown still counts.
   */
  allRows?: Array<GridRow<any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** The links written on every data row, as the loop checks of the chart need them: the rows a chart shows may be only some of them. */
export function ganttLinkGraph<T>(rows: Array<GridRow<T>>, dependencyField: ColumnKey | undefined): Array<Pick<GanttTask, 'id' | 'links'>> {
  const data = rows.filter((r) => !r.kind || r.kind === 'data');
  const known = new Set(data.map((r) => String(r.id)));
  return data.map((r) => ({ id: String(r.id), links: dependencyField ? parseLinks((r.data as Record<string, unknown>)[dependencyField], known) : [] }));
}

/** Midnight today on the user's calendar, as milliseconds whose UTC fields hold it. */
export function ganttToday(): number {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** The tasks of a Gantt, planned when `autoSchedule` is set. `rows` are the data rows. */
export function ganttModel<T>(rows: Array<GridRow<T>>, fields: GanttFields, options: GanttModelOptions): GanttModel<T> {
  const { calendar, autoSchedule, generalLabel } = options;
  const every = (options.allRows as Array<GridRow<T>> | undefined)?.filter((r) => !r.kind || r.kind === 'data') ?? rows;
  const { startField, endField, titleField, groupField, ownerField, progressField, dependencyField, milestoneField, baselineStartField, baselineEndField, resourceField } = fields;
  const plan = autoSchedule ? planGantt(every, fields, calendar) : null;
  const planned = plan?.result ?? null;
  const timedPlan = plan?.timed ?? null;
  const hoursMode = hasWorkHours(calendar);
  const groupColorIdx = new Map<string, number>();
  const known = new Set(every.map((r) => String(r.id)));
  const tasks = rows.map((row, idx): GanttTask<T> => {
    const rec = row.data as Record<string, unknown>;
    const sched = planned?.byId.get(String(row.id));
    const timed = timedPlan?.byId.get(String(row.id));
    const rawStart = toWallClockMs(rec[startField]);
    const rawEnd = toWallClockMs(rec[endField]);
    // With working hours a bar starts when work next starts and ends when it last stops
    const startMs = timed ? timed.start : sched ? sched.start * DAY_MS : hoursMode && rawStart !== null ? snapToWorkingTime(rawStart, 'forward', calendar) : rawStart;
    // A planned task covers its last day, so its bar ends at the end of that day
    const endMs = timed
      ? timed.finish
      : sched
        ? (sched.duration === 0 ? sched.start : sched.finish + 1) * DAY_MS
        : hoursMode && rawEnd !== null
          ? snapToWorkingTime(endMoment(rawEnd), 'back', calendar)
          : rawEnd;
    // A row with no readable start has no place on the timeline, so it gets no bar
    const dated = startMs !== null;
    const sMs = startMs === null ? 0 : startMs;
    const eMs = endMs === null ? sMs + DAY_MS * 4 : Math.max(sMs, endMs);
    const groupName = groupField ? String(rec[groupField] ?? generalLabel) : 'Tasks';
    if (!groupColorIdx.has(groupName)) groupColorIdx.set(groupName, groupColorIdx.size);
    const links = dependencyField ? parseLinks(rec[dependencyField], known) : [];
    const isMilestone = dated && (milestoneField ? Boolean(rec[milestoneField]) : sched || timed ? false : sMs === eMs);
    const lastMs = sched ? sched.finish * DAY_MS : eMs;
    const bStart = baselineStartField ? toWallClockMs(rec[baselineStartField]) : null;
    const bEnd = baselineEndField ? toWallClockMs(rec[baselineEndField]) : null;
    const baseline =
      dated && bStart !== null
        ? hoursMode
          ? { startMs: snapToWorkingTime(bStart, 'forward', calendar), endMs: snapToWorkingTime(endMoment(bEnd ?? bStart), 'back', calendar) }
          : { startMs: Math.floor(bStart / DAY_MS) * DAY_MS, endMs: (sched ? Math.floor((bEnd ?? bStart) / DAY_MS) + 1 : Math.floor((bEnd ?? bStart) / DAY_MS)) * DAY_MS }
        : null;
    const variance = baseline
      ? baselineVariance(
          { start: baseline.startMs / DAY_MS, finish: Math.max(baseline.startMs, baseline.endMs - (sched ? DAY_MS : 0)) / DAY_MS },
          { start: sMs / DAY_MS, finish: Math.max(sMs, lastMs) / DAY_MS },
          calendar
        )
      : null;
    return {
      row,
      id: String(row.id),
      title: String(rec[titleField] ?? row.id),
      groupName,
      owner: ownerField ? String(rec[ownerField] ?? '') : '',
      dated,
      startMs: sMs,
      endMs: eMs,
      lastMs,
      baseline,
      variance,
      resources: resourceField ? parseResources(rec[resourceField]) : [],
      critical: sched?.critical ?? timed?.critical ?? false,
      conflict: plan?.conflicts.some((c) => c.id === String(row.id)) ?? false,
      progress: progressField ? Math.max(0, Math.min(100, Number(rec[progressField]) || 0)) : 100,
      // A task whose group has no index yet keeps its place in the list, as it always has
      colorIndex: groupColorIdx.get(groupName) ?? idx,
      deps: links.map((l) => l.id),
      links,
      isMilestone,
      hasEnd: rawEnd !== null || Boolean(sched || timed),
    };
  });
  return { plan, tasks, hoursMode };
}

export interface GanttPhase {
  kind: 'phase';
  groupName: string;
  dated: boolean;
  startMs: number;
  endMs: number;
  progress: number;
  count: number;
  colorIndex: number;
}
/** A row of the chart: a phase summary or a task. `K` is the task type, so a caller may add to it. */
export type GanttItem<K = GanttTask> = GanttPhase | { kind: 'task'; task: K };

/** The rows of the chart: the tasks, or with a group field a summary row for each group followed by its tasks unless it is collapsed. */
export function ganttItems<K extends Pick<GanttTask, 'groupName' | 'dated' | 'startMs' | 'endMs' | 'progress' | 'colorIndex'>>(tasks: K[], grouped: boolean, collapsed: Record<string, boolean> = {}): Array<GanttItem<K>> {
  if (!grouped) return tasks.map((task) => ({ kind: 'task' as const, task }));
  const byGroup = new Map<string, K[]>();
  for (const item of tasks) {
    const list = byGroup.get(item.groupName) ?? [];
    list.push(item);
    byGroup.set(item.groupName, list);
  }
  const out: Array<GanttItem<K>> = [];
  for (const [groupName, items] of byGroup.entries()) {
    const datedItems = items.filter((i) => i.dated);
    let first = Infinity;
    let last = -Infinity;
    for (const i of datedItems) {
      if (i.startMs < first) first = i.startMs;
      if (i.endMs > last) last = i.endMs;
    }
    out.push({
      kind: 'phase',
      groupName,
      dated: datedItems.length > 0,
      startMs: first,
      endMs: last,
      progress: Math.round(items.reduce((s, i) => s + i.progress, 0) / items.length),
      count: items.length,
      colorIndex: items[0].colorIndex,
    });
    if (!collapsed[groupName]) for (const task of items) out.push({ kind: 'task', task });
  }
  return out;
}

export interface GanttScale {
  minMs: number;
  maxMs: number;
  totalDays: number;
  pxPerDay: number;
  timelineW: number;
  /** The x of a moment, in pixels from the left of the timeline */
  xOf(ms: number): number;
}

/** The scale of the timeline: the days it covers and where a moment falls. */
export function ganttScale<T>(tasks: Array<GanttTask<T>>, zoom: GanttZoom, hoursMode: boolean, calendar: WorkCalendar | undefined): GanttScale {
  const dated = tasks.filter((p) => p.dated);
  let earliest = Infinity;
  let latest = -Infinity;
  for (const p of dated) {
    if (p.startMs < earliest) earliest = p.startMs;
    if (p.endMs > latest) latest = p.endMs;
  }
  const firstMs = (dated.length ? earliest : ganttToday()) - DAY_MS * 2;
  const minMs = hoursMode ? Math.floor(firstMs / DAY_MS) * DAY_MS : firstMs;
  const maxMs = (dated.length ? latest : ganttToday()) + DAY_MS * 3;
  const totalDays = Math.max(7, Math.ceil((maxMs - minMs) / DAY_MS));
  const pxPerDay = GANTT_PX_PER_DAY[zoom];
  // With working hours a day column shows the working time of the day, so a bar is as wide as the work in it
  const xOf = (ms: number): number => {
    if (!hoursMode) return ((ms - minMs) / DAY_MS) * pxPerDay;
    const day = Math.floor((ms - minMs) / DAY_MS);
    const dayStart = minMs + day * DAY_MS;
    const frac = isWorkingDay(dayStart / DAY_MS, calendar) ? workingMinutesBetween(dayStart, ms, calendar) / workingMinutesPerDay(calendar) : 0;
    return (day + frac) * pxPerDay;
  };
  return { minMs, maxMs, totalDays, pxPerDay, timelineW: totalDays * pxPerDay, xOf };
}

export interface GanttDay {
  /** Milliseconds of the day, UTC */
  ms: number;
  x: number;
  isWeekend: boolean;
  label: string;
}

/** The day columns of the header, with the weekends and the days the calendar does not work. */
export function ganttDays(minMs: number, totalDays: number, pxPerDay: number, calendar: WorkCalendar | undefined): GanttDay[] {
  const list: GanttDay[] = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(minMs + i * DAY_MS);
    const dow = d.getUTCDay();
    list.push({ ms: minMs + i * DAY_MS, x: i * pxPerDay, isWeekend: calendar ? !isWorkingDay(minMs / DAY_MS + i, calendar) : dow === 0 || dow === 6, label: String(d.getUTCDate()) });
  }
  return list;
}

/** The tasks drawn as critical. With a plan these are the planned critical tasks. Without one, the tasks that end last or have links, and what they wait on. */
export function ganttCriticalIds<T>(tasks: Array<GanttTask<T>>, planned: boolean): Set<string> {
  const dated = tasks.filter((p) => p.dated);
  const set = new Set<string>();
  if (planned) {
    for (const task of dated) if (task.critical) set.add(task.id);
    return set;
  }
  let latestEnd = -Infinity;
  for (const p of dated) if (p.endMs > latestEnd) latestEnd = p.endMs;
  for (const task of dated) {
    if (task.endMs >= latestEnd - DAY_MS || task.deps.length > 0) {
      set.add(task.id);
      task.deps.forEach((d) => set.add(d));
    }
  }
  return set;
}

/** What each task asks of its resources, in days. */
export function ganttAssignments<T>(tasks: Array<GanttTask<T>>, hoursMode: boolean): ResourceAssignment[] {
  return tasks
    .filter((p) => p.dated)
    .flatMap((task) =>
      task.resources.map((r) => ({
        resource: r.name,
        start: Math.floor(task.startMs / DAY_MS),
        finish: Math.floor(Math.max(task.startMs, hoursMode ? task.lastMs - 1 : task.lastMs) / DAY_MS),
        units: r.units,
      }))
    );
}

/** A link the user added to a task or took away from it. The chart does not change the rows: the app writes `links`, or `value` as text, to the dependency field of the task `rowId`. */
export interface GanttLinkChange {
  /** The task that waits: the one the link is written on */
  rowId: RowId;
  action: 'add' | 'remove';
  /** The task it waits on, as text: it is `String(row.id)`, so compare it with that when row ids are numbers */
  predecessorId: string;
  type: LinkType;
  /** Every link the task has now */
  links: LinkSpec[];
  /** The same links as the text of a dependency field, as `a, bSS+2` */
  value: string;
}

export interface GanttPoint {
  x1: number;
  x2: number;
  y: number;
}

/** The path of a link between two bars, as SVG path text. */
export function ganttLinkPath(from: GanttPoint, to: GanttPoint, type: LinkType): string {
  const fromEnd = type === 'FS' || type === 'FF';
  const toEnd = type === 'FF' || type === 'SF';
  const fx = fromEnd ? from.x2 : from.x1;
  const tx = toEnd ? to.x2 : to.x1;
  const out = fromEnd ? 1 : -1;
  const into = toEnd ? 1 : -1;
  const p1 = fx + out * 10;
  const p2 = tx + into * 10;
  const vx = out > 0 ? Math.max(p1, p2) : Math.min(p1, p2);
  return `M ${fx} ${from.y} L ${vx} ${from.y} L ${vx} ${to.y} L ${tx + into * 2} ${to.y}`;
}

/**
 * The dates of a task moved by some days. With working hours the work it takes is kept and it starts at the next working time. With a
 * calendar of working days the number of working days it takes is kept, and it starts on a working day. A time of day is kept. A
 * milestone ends where it starts, and a task that had no end gets none: `end` is then left out.
 */
export function ganttShiftDates<T>(task: GanttTask<T>, deltaDays: number, hoursMode: boolean, calendar: WorkCalendar | undefined): { start: string; end?: string } {
  if (hoursMode) {
    const minutes = workingMinutesBetween(task.startMs, task.endMs, calendar);
    const start = snapToWorkingTime(task.startMs + deltaDays * DAY_MS, 'forward', calendar);
    const startText = new Date(start).toISOString().slice(0, 16);
    if (task.isMilestone) return { start: startText, end: startText };
    if (!task.hasEnd) return { start: startText };
    const end = minutes <= 0 ? start : addWorkingMinutes(start, minutes, calendar);
    return { start: startText, end: new Date(end).toISOString().slice(0, 16) };
  }
  const timeOf = (ms: number): number => ((ms % DAY_MS) + DAY_MS) % DAY_MS;
  const text = (day: number, time: number): string => new Date(day * DAY_MS + time).toISOString().slice(0, time ? 16 : 10);
  const startDay = Math.floor(task.startMs / DAY_MS);
  const lastDay = Math.floor(Math.max(task.startMs, task.lastMs) / DAY_MS);
  let start = startDay + deltaDays;
  let last = lastDay + deltaDays;
  if (calendar) {
    // The days of work it takes stay the same, and the first of them is a working day
    const length = Math.max(1, durationBetween(startDay, lastDay, calendar));
    start = nextWorkingDay(start, calendar);
    last = task.isMilestone ? start : finishFor(start, length, calendar);
  }
  const startTime = timeOf(task.startMs);
  if (task.isMilestone) return { start: text(start, startTime), end: text(start, startTime) };
  const out: { start: string; end?: string } = { start: text(start, startTime) };
  if (task.hasEnd) out.end = text(last, timeOf(task.lastMs));
  return out;
}

/** The length of a bar in days, to show on it. */
export function ganttDuration<T>(task: GanttTask<T>, hoursMode: boolean, calendar: WorkCalendar | undefined): number {
  return hoursMode ? Math.max(1, Math.round(workingMinutesBetween(task.startMs, task.endMs, calendar) / workingMinutesPerDay(calendar))) : Math.max(1, Math.round((task.endMs - task.startMs) / DAY_MS));
}

// ---- Week and name helpers the views share ----

/**
 * First day of the week, 0 for Sunday to 6 for Saturday. An explicit value wins,
 * then the locale's own week info where the browser has it. Undefined when neither is known.
 */
export function resolveViewWeekStart(locale: string | undefined, weekStart: number | undefined): number | undefined {
  if (weekStart !== undefined && Number.isFinite(weekStart)) return ((Math.trunc(weekStart) % 7) + 7) % 7;
  if (!locale) return undefined;
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = typeof l.getWeekInfo === 'function' ? l.getWeekInfo() : l.weekInfo;
    return info ? info.firstDay % 7 : undefined;
  } catch {
    return undefined;
  }
}

/** A locale the browser accepts, or undefined. */
export function safeViewLocale(locale: string | undefined): string | undefined {
  if (!locale) return undefined;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(locale).length > 0 ? locale : undefined;
  } catch {
    return undefined;
  }
}

/** Weekday names with Sunday first. */
export function viewWeekdayNames(locale: string | undefined): string[] {
  const f = new Intl.DateTimeFormat(safeViewLocale(locale) ?? 'en-US', { weekday: 'short', timeZone: 'UTC' });
  // 4 January 2015 is a Sunday
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2015, 0, 4 + i))));
}

/** The first letters of the first two words of a name. */
export function viewInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}
