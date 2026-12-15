import { GANTT_PX_PER_DAY, type GanttLinkChange, type GanttTask, type GanttZoom } from '../gantt.js';
import { formatLink, isWorkingDay, nextWorkingDay, parseLinks, parseResources, previousWorkingDay, type LinkSpec, type LinkType, type WorkCalendar } from '../schedule.js';
import type { ColumnKey } from '../types.js';
import { workingInstant, workingMinutesPerDay, workingPosition } from '../workHours.js';
import type { ItemFieldSpec } from './item-fields.js';

// What the user does to a Gantt chart beyond moving a bar: resizing a task by an edge, linking two tasks, and the fields of the task box.
// No framework is in here: the React `GanttView` and the element's Gantt both run it. The chart never changes the data, so each of these
// says what the new dates or links would be, and the app writes them.

type Rec = Record<string, unknown>;
const DAY_MS = 86_400_000;

/** An end of a bar */
export type GanttEdge = 'start' | 'end';

/** The days a resize or a link drag snaps to at each scale. At the month scale it is a week, and at the others a day. */
export const GANTT_SNAP_DAYS: Record<GanttZoom, number> = { day: 1, week: 1, month: 7 };

/** The whole days a drag of some pixels means, snapped to the unit of the scale. */
export function ganttSnapDays(deltaPx: number, zoom: GanttZoom, pxPerDay: number = GANTT_PX_PER_DAY[zoom]): number {
  const unit = GANTT_SNAP_DAYS[zoom];
  return Math.round(deltaPx / pxPerDay / unit) * unit || 0;
}

/** What the handle of the progress of a bar snaps to, in percent. */
export const GANTT_PROGRESS_STEP = 5;

/** The progress a drag of the handle means: `start` moved by `deltaPx` along a bar `widthPx` wide, snapped to 5 and kept from 0 to 100. */
export function ganttProgressAt(start: number, deltaPx: number, widthPx: number): number {
  if (widthPx <= 0) return start;
  const next = Math.round((start + (deltaPx / widthPx) * 100) / GANTT_PROGRESS_STEP) * GANTT_PROGRESS_STEP;
  return Math.max(0, Math.min(100, next));
}

/** The progress after a key moves it by `by` points, kept from 0 to 100, or null when it does not change. */
export function ganttProgressBy(current: number, by: number): number | null {
  const next = Math.max(0, Math.min(100, Math.round(current + by)));
  return next === Math.round(current) ? null : next;
}

const isoDate = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
const isoMinute = (ms: number): string => new Date(ms).toISOString().slice(0, 16);

/**
 * The dates of a task with one edge moved by some days, or null when nothing changes. The edge keeps to the working days of the
 * calendar: moving later it falls on the next working day, and moving earlier on the one before. With working hours it moves by
 * whole working days of work and falls on working time. An edge cannot pass the other, so a task shrinks to no length at the least.
 */
export function ganttResizeDates<T>(task: GanttTask<T>, edge: GanttEdge, deltaDays: number, hoursMode: boolean, calendar: WorkCalendar | undefined): { start: string; end: string } | null {
  if (!task.dated || task.isMilestone || !deltaDays) return null;
  if (hoursMode) {
    const minutes = deltaDays * workingMinutesPerDay(calendar);
    let start = task.startMs;
    let end = task.endMs;
    if (edge === 'start') start = Math.min(end, workingInstant(workingPosition(start, calendar) + minutes, 'start', calendar));
    else end = Math.max(start, workingInstant(workingPosition(end, calendar) + minutes, 'end', calendar));
    if (start === task.startMs && end === task.endMs) return null;
    return { start: isoMinute(start), end: isoMinute(end) };
  }
  // A time of day belongs to the day it is on: 15:00 on the 5th is the 5th
  const first = Math.floor(task.startMs / DAY_MS);
  const last = Math.floor(task.lastMs / DAY_MS);
  const fit = (day: number) => (calendar && !isWorkingDay(day, calendar) ? (deltaDays > 0 ? nextWorkingDay(day, calendar) : previousWorkingDay(day, calendar)) : day);
  const start = edge === 'start' ? Math.min(last, fit(first + deltaDays)) : first;
  const end = edge === 'end' ? Math.max(first, fit(last + deltaDays)) : last;
  if (start === first && end === last) return null;
  return { start: isoDate(start), end: isoDate(end) };
}

/** The type of the link from one end of a task to an end of another: finish to start, start to start, finish to finish or start to finish. */
export function ganttLinkType(from: GanttEdge, to: GanttEdge): LinkType {
  return `${from === 'end' ? 'F' : 'S'}${to === 'end' ? 'F' : 'S'}` as LinkType;
}

type Linked = Pick<GanttTask, 'id' | 'links'>;

/** The ids of the tasks that wait on each task, from the links written on them. `skip` leaves out the links of one task. */
function successors(tasks: Linked[], skip?: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.id === skip) continue;
    for (const l of t.links) out.set(l.id, [...(out.get(l.id) ?? []), t.id]);
  }
  return out;
}

/** The ids from one task to another along the links, going from a task to those that wait on it. Null when there is no way. */
function route(next: Map<string, string[]>, from: string, to: string): string[] | null {
  const via = new Map<string, string>();
  const queue = [from];
  const seen = new Set(queue);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (id === to) {
      const path = [id];
      while (path[0] !== from) path.unshift(via.get(path[0])!);
      return path;
    }
    for (const n of next.get(id) ?? []) {
      if (seen.has(n)) continue;
      seen.add(n);
      via.set(n, id);
      queue.push(n);
    }
  }
  return null;
}

/** Why a link cannot be made. `path` is the loop it would close, as ids with the first repeated at the end. */
export type GanttLinkRefusal = { reason: 'loop'; path: string[] } | { reason: 'exists' };

/** The links a task has after the change, as `LinkSpec`s and as the text of the dependency field, as `a, bSS+2`. */
export type GanttLinks = Pick<GanttLinkChange, 'links' | 'value'>;

const linksOf = (links: LinkSpec[]): GanttLinks => ({ links, value: links.map(formatLink).join(', ') });

/** The links a task would have with a link to `predecessorId` added, or why it cannot be made: it would close a loop, or the two are linked already. */
export function ganttAddLink(tasks: Linked[], predecessorId: string, successorId: string, type: LinkType = 'FS'): (GanttLinks & { ok: true }) | (GanttLinkRefusal & { ok: false }) {
  const successor = tasks.find((t) => t.id === successorId);
  if (!successor) return { ok: false, reason: 'exists' };
  if (successor.links.some((l) => l.id === predecessorId)) return { ok: false, reason: 'exists' };
  if (predecessorId === successorId) return { ok: false, reason: 'loop', path: [predecessorId, predecessorId] };
  const way = route(successors(tasks), successorId, predecessorId);
  if (way) return { ok: false, reason: 'loop', path: [predecessorId, ...way] };
  return { ok: true, ...linksOf([...successor.links, { id: predecessorId, type, lag: 0 }]) };
}

/** The links a task has with the one to `predecessorId` taken away. */
export function ganttRemoveLink(tasks: Linked[], predecessorId: string, successorId: string): GanttLinks {
  const successor = tasks.find((t) => t.id === successorId);
  return linksOf((successor?.links ?? []).filter((l) => l.id !== predecessorId));
}

/** The first loop the links written on a task would make, as ids with the first repeated at the end. Null when there is none. */
export function ganttLinksLoop(tasks: Linked[], taskId: string, links: LinkSpec[]): string[] | null {
  const next = successors(tasks, taskId);
  for (const l of links) {
    if (l.id === taskId) return [taskId, taskId];
    const way = route(next, taskId, l.id);
    if (way) return [l.id, ...way];
  }
  return null;
}

/** The columns of a Gantt that the task box shows. */
export interface GanttItemFields {
  titleField: ColumnKey;
  startField: ColumnKey;
  endField: ColumnKey;
  groupField?: ColumnKey;
  ownerField?: ColumnKey;
  progressField?: ColumnKey;
  resourceField?: ColumnKey;
  dependencyField?: ColumnKey;
}

/** The inputs of the task box: the title, the dates, the phase it belongs to, the owner, the progress, the resources and the links. `groups` are the phases to suggest. */
export function ganttItemSpecs(f: GanttItemFields, groups: string[]): ItemFieldSpec[] {
  return [
    { field: f.titleField, type: 'text', required: true },
    { field: f.startField, type: 'date' },
    { field: f.endField, type: 'date' },
    { field: f.groupField, type: 'text', options: groups.map((g) => ({ value: g, label: g })) },
    { field: f.ownerField, type: 'text' },
    { field: f.progressField, type: 'number' },
    { field: f.resourceField, type: 'text' },
    { field: f.dependencyField, type: 'text' },
  ];
}

const resourceText = (value: unknown): string => parseResources(value).map((r) => (r.units === 1 ? r.name : `${r.name}:${Math.round(r.units * 1000) / 10}%`)).join(', ');

/** A row's values with the links and the resources written as text, so the task box can show them whatever form the app keeps them in. */
export function ganttItemRecord(rec: Rec, f: GanttItemFields): Rec {
  const out = { ...rec };
  if (f.dependencyField && rec[f.dependencyField] !== undefined) out[f.dependencyField] = parseLinks(rec[f.dependencyField]).map(formatLink).join(', ');
  if (f.resourceField && rec[f.resourceField] !== undefined) out[f.resourceField] = resourceText(rec[f.resourceField]);
  return out;
}

/** The changes of the task box in the form the row keeps them: links and resources that were an array stay an array. `rec` is the row's own values. */
export function ganttItemChanges(changes: Rec, rec: Rec, f: GanttItemFields): Rec {
  const out = { ...changes };
  for (const key of [f.dependencyField, f.resourceField]) {
    if (!key || typeof out[key] !== 'string' || !Array.isArray(rec[key])) continue;
    out[key] = (out[key] as string).split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  }
  return out;
}

/** What a key does on a focused bar. */
export type GanttKeyAction =
  | { kind: 'shift'; days: number }
  | { kind: 'resize'; edge: GanttEdge; days: number }
  | { kind: 'progress'; by: number }
  | { kind: 'link' }
  | { kind: 'open' }
  | { kind: 'walk'; to: 'previous' | 'next' | 'first' | 'last' };

/**
 * The action of a key on a bar. The arrows move the task a day, or a week with Shift. Alt and Shift with an arrow change the end of the
 * task, and with Ctrl or Meta as well its start. Alt with Up or Down Arrow sets the progress by 10 points. Up and Down Arrow, Home and End walk the bars. L opens the box that links the task to
 * another, and Enter the box that changes it. The arrows follow time, not the direction of the text.
 */
export function ganttKeyAction(e: { key: string; altKey?: boolean; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): GanttKeyAction | null {
  const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
  if (dir && e.altKey && e.shiftKey) return { kind: 'resize', edge: e.ctrlKey || e.metaKey ? 'start' : 'end', days: dir };
  // Alt+Arrow is Back in some browsers, and Ctrl+Arrow switches desktops on some systems: they are left to the system
  if (dir) return e.altKey || e.ctrlKey || e.metaKey ? null : { kind: 'shift', days: dir * (e.shiftKey ? 7 : 1) };
  if (e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) return { kind: 'progress', by: e.key === 'ArrowUp' ? 10 : -10 };
  const walk = { ArrowUp: 'previous', ArrowDown: 'next', Home: 'first', End: 'last' } as const;
  if (Object.hasOwn(walk, e.key)) return { kind: 'walk', to: walk[e.key as keyof typeof walk] };
  // A letter or Enter with a modifier is the browser's, such as Ctrl+L
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === 'l' || e.key === 'L') return { kind: 'link' };
  return e.key === 'Enter' ? { kind: 'open' } : null;
}
