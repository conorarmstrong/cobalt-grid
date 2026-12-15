import type { ColumnKey, GridRow } from '../types.js';
import { DAY_MS, MIN_MS, formatLike, layoutLanes, occurrencesIn, snapToSlot, type Occurrence } from './calendar-time.js';
import { dataRowsOf, BAR_PALETTE } from './kanban.js';
import { dayOf, isoDay, moveDate } from './item-fields.js';
import { toWallClockMs } from '../dates.js';
import { formatRecurrenceRule, parseRecurrenceRule } from '../recurrence.js';
import { dayShiftOf, planOccurrenceChange, shiftedRule, type OccurrenceRef, type OccurrenceScope, type SeriesAction, type SeriesFields } from './series-edit.js';

// The month, week and day views of the calendar, as numbers and plans of changes. The React view and the element both draw from this.

type Rec = Record<string, unknown>;

export type CalendarMode = 'month' | 'week' | 'day';

/** The fields of a row that make an event */
export interface CalendarFields {
  titleField: ColumnKey;
  dateField: ColumnKey;
  endField?: ColumnKey;
  recurrenceField?: ColumnKey;
  exceptionField?: ColumnKey;
  resourceField?: ColumnKey;
}

// The week start, the locale and the weekday names are shared with the Gantt view
export { resolveViewWeekStart as resolveWeekStart, safeViewLocale as safeLocale, viewWeekdayNames as weekdayNames } from '../gantt.js';

/** Today as milliseconds at midnight, on the wall clock of the user's own zone. */
export function localToday(): number {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/** What a view needs to find one occurrence of a repeating event again */
export function occurrenceRef<T>(o: Occurrence<T>): OccurrenceRef {
  return { startMs: o.startMs, allDay: o.allDay, rowStartMs: o.rowStartMs, rowEndMs: o.rowEndMs };
}

/** The first day of the week that holds a day */
export function weekFirstDay(day: number, weekStart: number): number {
  return day - ((new Date(day).getUTCDay() - weekStart + 7) % 7) * DAY_MS;
}

// ==================== MONTH ====================

/** An event of the month view: one row, or one occurrence of a repeating row */
export interface CalendarEvent<T> {
  row: GridRow<T>;
  title: string;
  color: string;
  start: number;
  end: number;
  recurring?: boolean;
  /** For one occurrence of a repeating event. */
  occ?: OccurrenceRef;
}

export interface MonthModel<T> {
  monthStart: number;
  monthEnd: number;
  daysInMonth: number;
  /** How many empty days come before the first of the month in its first week */
  firstDay: number;
  weekCount: number;
  events: CalendarEvent<T>[];
  /** Rows that have no date */
  undated: CalendarEvent<T>[];
  /** Each day's events by line. An event keeps its line across a week, so its days join up. */
  linesOf: Map<number, Array<CalendarEvent<T> | undefined>>;
}

/** The events of a month, and the line each takes on each day it covers */
export function monthModel<T>(rows: GridRow<T>[], fields: CalendarFields, year: number, month: number, weekStart: number): MonthModel<T> {
  const { titleField, dateField, endField, recurrenceField, exceptionField } = fields;
  const monthStart = Date.UTC(year, month, 1);
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const monthEnd = monthStart + (daysInMonth - 1) * DAY_MS;
  const firstDay = (new Date(monthStart).getUTCDay() - weekStart + 7) % 7;
  const events: CalendarEvent<T>[] = [];
  const undated: CalendarEvent<T>[] = [];
  dataRowsOf(rows).forEach((row, idx) => {
    const rec = row.data as Rec;
    const start = dayOf(rec[dateField]);
    const end = endField ? dayOf(rec[endField]) : null;
    const event = {
      row,
      title: String(rec[titleField] ?? row.id),
      color: BAR_PALETTE[idx % BAR_PALETTE.length].solid,
      start: start ?? 0,
      end: Math.max(start ?? 0, end ?? 0),
    };
    if (start === null) undated.push(event);
    else if (recurrenceField && String(rec[recurrenceField] ?? '').trim()) {
      // A repeating event is drawn on each day it falls on in this month
      const length = event.end - event.start;
      const found = occurrencesIn([row], { dateField, endField, recurrenceField, exceptionField }, monthStart, monthEnd + DAY_MS);
      for (const o of found) {
        const day = Math.floor(o.startMs / DAY_MS) * DAY_MS;
        events.push({ ...event, start: day, end: day + length, recurring: o.recurring, occ: o.recurring ? occurrenceRef(o) : undefined });
      }
    } else events.push(event);
  });
  events.sort((a, b) => a.start - b.start);

  const weekCount = Math.ceil((firstDay + daysInMonth) / 7);
  const linesOf = new Map<number, Array<CalendarEvent<T> | undefined>>();
  for (let w = 0; w < weekCount; w++) {
    const from = Math.max(monthStart, monthStart + (w * 7 - firstDay) * DAY_MS);
    const to = Math.min(monthEnd, monthStart + (w * 7 - firstDay + 6) * DAY_MS);
    for (const ev of events) {
      const s = Math.max(ev.start, from);
      const e = Math.min(ev.end, to);
      if (s > e) continue;
      let line = 0;
      const taken = (n: number): boolean => {
        for (let d = s; d <= e; d += DAY_MS) if (linesOf.get(d)?.[n]) return true;
        return false;
      };
      while (taken(line)) line++;
      for (let d = s; d <= e; d += DAY_MS) {
        const lines = linesOf.get(d) ?? [];
        lines[line] = ev;
        linesOf.set(d, lines);
      }
    }
  }
  return { monthStart, monthEnd, daysInMonth, firstDay, weekCount, events, undated, linesOf };
}

/** The changes that move an event by whole days: its date, and its end if it has one */
export function moveChanges(rec: Rec, fields: Pick<CalendarFields, 'dateField' | 'endField'>, days: number): Rec {
  const changes: Rec = { [fields.dateField]: moveDate(rec[fields.dateField], days) };
  if (fields.endField && dayOf(rec[fields.endField]) !== null) changes[fields.endField] = moveDate(rec[fields.endField], days);
  return changes;
}

/** Where an occurrence of a repeating event goes when it moves by whole days, and the change that moves the whole series */
export function occurrenceMove(rec: Rec, fields: Pick<CalendarFields, 'dateField' | 'endField'>, occ: OccurrenceRef, days: number): { next: { startMs: number; endMs: number }; all: Rec } {
  return {
    next: { startMs: occ.startMs + days * DAY_MS, endMs: occ.startMs + (occ.rowEndMs - occ.rowStartMs) + days * DAY_MS },
    all: moveChanges(rec, fields, days),
  };
}

/** What the user can do with changes: the views leave out what the page gave no callback for */
export interface SeriesAbilities {
  canEdit: boolean;
  canCreate: boolean;
  canDelete: boolean;
}

/**
 * Which occurrences a change reaches. `{ scope }` when the prop or the abilities settle it, `{ ask }` when the user is to choose.
 * A scope that the callbacks cannot write becomes the whole series. For a delete, `occ` says which occurrence it is: deleting it and
 * the ones after it writes an edit of the series, except for the first occurrence, where the whole row is deleted.
 */
export function scopeChoice(
  kind: 'edit' | 'delete',
  can: SeriesAbilities,
  series: SeriesFields | null,
  setting: 'ask' | OccurrenceScope,
  occ?: Pick<OccurrenceRef, 'startMs' | 'rowStartMs'>
): { scope: OccurrenceScope } | { ask: { canOne: boolean; canFollow: boolean } } {
  const first = occ ? occ.startMs <= occ.rowStartMs : null;
  const canFollow = kind === 'edit' ? can.canEdit && can.canCreate : first === null ? can.canEdit && can.canDelete : first ? can.canDelete : can.canEdit;
  const canOne = kind === 'edit' ? can.canEdit && can.canCreate && Boolean(series?.exceptionField) : can.canEdit && Boolean(series?.exceptionField);
  if (!series || (!canOne && !canFollow)) return { scope: 'all' };
  if (setting !== 'ask') return { scope: setting === 'one' && !canOne ? 'all' : setting === 'following' && !canFollow ? 'all' : setting };
  return { ask: { canOne, canFollow } };
}

/**
 * The writes for a change to one occurrence of a repeating event, or null when the change is to the whole series with nothing more to write
 * than `all` (the caller writes that). For `'all'` a rule that names weekdays or days of the month moves with the start, so the moved
 * occurrence stays on the rule. A rule that cannot move leaves the occurrence moved alone, when the series has an exception field.
 */
export function occurrenceEdit(rec: Rec, series: SeriesFields | null, occ: OccurrenceRef, next: { startMs: number; endMs: number }, all: Rec, scope: OccurrenceScope): SeriesAction | null {
  if (!series) return null;
  let use = scope;
  if (use === 'all') {
    const days = dayShiftOf(occ.startMs, next.startMs);
    if (days === 0) return null;
    let rule;
    try {
      rule = parseRecurrenceRule(String(rec[series.recurrenceField]));
    } catch {
      return null;
    }
    const moved = shiftedRule(rule, days, occ.startMs, next.startMs);
    if (moved) return moved === rule ? null : { edit: { ...all, [series.recurrenceField]: formatRecurrenceRule(moved) } };
    if (!series.exceptionField) return null;
    use = 'one';
  }
  return planOccurrenceChange(rec, series, occ, { ...next, extra: Object.fromEntries(Object.entries(all).filter(([k]) => k !== series.dateField && k !== series.endField)) }, use);
}

/** What the item box shows for an occurrence of a repeating event: the row's values with the date and the end of that occurrence */
export function occurrenceBoxRecord(rec: Rec, fields: Pick<CalendarFields, 'dateField' | 'endField'>, occ: OccurrenceRef): Rec {
  if (occ.startMs === occ.rowStartMs) return rec;
  const out: Rec = { ...rec, [fields.dateField]: formatLike(rec[fields.dateField], occ.startMs) };
  if (fields.endField) out[fields.endField] = formatLike(rec[fields.endField] ?? rec[fields.dateField], occ.allDay ? occ.startMs + (occ.rowEndMs - occ.rowStartMs) - DAY_MS : occ.startMs + (occ.rowEndMs - occ.rowStartMs));
  return out;
}

/**
 * An item box's changes to one occurrence of a repeating event, as the move of that occurrence (`next`), and as the changes to the row
 * that write it to the whole series (`all`: the date and end moved by what the occurrence moved, and the other changes as they are).
 * `series` is true when the changes name the rule, which is a change to the series.
 */
export function occurrenceBoxChanges(rec: Rec, fields: Pick<CalendarFields, 'dateField' | 'endField' | 'recurrenceField'>, occ: OccurrenceRef, changes: Rec): { next: { startMs: number; endMs: number }; all: Rec; series: boolean } {
  const span = occ.rowEndMs - occ.rowStartMs;
  const endNow = occ.startMs + span;
  const day = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : toWallClockMs(v));
  const start = fields.dateField in changes ? day(changes[fields.dateField]) : null;
  const end = fields.endField && fields.endField in changes ? day(changes[fields.endField]) : null;
  const startMs = start ?? occ.startMs;
  // An all day event ends at the end of the last day, and the field holds that day
  const endMs = end !== null ? (occ.allDay ? Math.floor(end / DAY_MS) * DAY_MS + DAY_MS : end) : endNow;
  const all: Rec = {};
  for (const [k, v] of Object.entries(changes)) if (k !== fields.dateField && k !== fields.endField) all[k] = v;
  if (startMs !== occ.startMs) all[fields.dateField] = formatLike(rec[fields.dateField], occ.rowStartMs + (startMs - occ.startMs));
  if (fields.endField && endMs !== endNow) {
    const last = occ.rowEndMs + (endMs - endNow);
    all[fields.endField] = formatLike(rec[fields.endField] ?? rec[fields.dateField], occ.allDay ? last - DAY_MS : last);
  } else if (fields.endField && fields.endField in changes && end === null) all[fields.endField] = changes[fields.endField];
  return { next: { startMs, endMs: Math.max(occ.allDay ? startMs + DAY_MS : startMs, endMs) }, all, series: fields.recurrenceField !== undefined && fields.recurrenceField in changes };
}

/** The values a new all day event starts from, on a day */
export function newDayValues(fields: Pick<CalendarFields, 'dateField' | 'endField'>, ms: number): Rec {
  return { [fields.dateField]: isoDay(ms), ...(fields.endField ? { [fields.endField]: isoDay(ms) } : null) };
}

// ==================== WEEK AND DAY ====================

export const SLOT_PX = 22;

/** The hours a day shows and the slots they make, with the numbers read as the views read them */
export function timeGridBounds(slotMinutes: number, dayStartHour: number, dayEndHour: number) {
  const slot = Math.max(5, Math.min(120, Math.floor(slotMinutes) || 30));
  const startMin = Math.max(0, Math.min(23, Math.floor(dayStartHour))) * 60;
  const endMin = Math.max(startMin / 60 + 1, Math.min(24, Math.floor(dayEndHour))) * 60;
  const slots = Math.ceil((endMin - startMin) / slot);
  return { slot, startMin, endMin, slots, bodyH: slots * SLOT_PX, pxPerMin: SLOT_PX / slot };
}

/** The days a week or day view shows */
export function timeGridDays(mode: 'week' | 'day', cursor: number, weekStart: number): number[] {
  if (mode === 'day') return [cursor];
  const first = weekFirstDay(cursor, weekStart);
  return Array.from({ length: 7 }, (_, i) => first + i * DAY_MS);
}

/** The resource an event names, or an empty text */
export function resourceOf(rec: Rec, field: ColumnKey | undefined): string {
  if (!field) return '';
  const v = rec[field];
  const first = Array.isArray(v) ? v[0] : v;
  return first === null || first === undefined ? '' : String(first).trim();
}

export interface TimeGridColumn {
  key: string;
  day: number;
  resource: string | null;
  label: string;
  /** In the week with resources: the label of the day this column sits under. */
  dayLabel?: string;
}

/** The columns of a week or day: a day each, or a resource each, or both. `dayLabel` and `unassigned` give the text. */
export function timeGridColumns<T>(args: {
  mode: 'week' | 'day';
  days: number[];
  occs: Occurrence<T>[];
  resourceField: ColumnKey | undefined;
  resources: string[] | undefined;
  dayLabel: (day: number) => string;
  unassigned: string;
}): TimeGridColumn[] {
  const { mode, days, occs, resourceField, resources } = args;
  if (!resourceField) return days.map((day) => ({ key: String(day), day, resource: null, label: args.dayLabel(day) }));
  const seen: string[] = [];
  for (const r of resources ?? []) if (!seen.includes(r)) seen.push(r);
  let unassigned = false;
  for (const o of occs) {
    const r = resourceOf(o.row.data as Rec, resourceField);
    if (!r) unassigned = true;
    else if (!seen.includes(r)) seen.push(r);
  }
  const names: Array<string | null> = [...seen];
  if (unassigned || names.length === 0) names.push(null);
  // The day view has a column for each resource. The week view has them for each day, side by side.
  return days.flatMap((day) =>
    names.map((r) => ({
      key: `${day}:r:${r ?? ''}`,
      day,
      resource: r ?? '',
      label: r ?? args.unassigned,
      dayLabel: mode === 'week' ? args.dayLabel(day) : undefined,
    }))
  );
}

/** What each column holds: its timed events, each with its lane, and its all day events */
export function timeGridCells<T>(columns: TimeGridColumn[], occs: Occurrence<T>[], bounds: { startMin: number; endMin: number }, resourceField: ColumnKey | undefined) {
  const { startMin, endMin } = bounds;
  const inColumn = (c: TimeGridColumn, o: Occurrence<T>) => c.resource === null || c.resource === resourceOf(o.row.data as Rec, resourceField);
  const timed = columns.map((c) => {
    const dayStart = c.day;
    const list = occs.filter((o) => {
      if (o.allDay) return false;
      // Only what falls in the hours shown
      if (o.startMs >= dayStart + endMin * MIN_MS || o.endMs <= dayStart + startMin * MIN_MS) return false;
      return inColumn(c, o);
    });
    const spans = list.map((o) => ({ start: Math.max(o.startMs, dayStart), end: Math.min(o.endMs, dayStart + DAY_MS) }));
    const lanes = layoutLanes(spans);
    return list.map((o, i) => ({ o, ...lanes[i] }));
  });
  const allDay = columns.map((c) => occs.filter((o) => o.allDay && o.startMs < c.day + DAY_MS && o.endMs > c.day && inColumn(c, o)));
  return { timed, allDay };
}

/** The occurrences of a week or day, repeating events expanded */
export function timeGridOccurrences<T>(rows: GridRow<T>[], fields: CalendarFields, days: number[]): Occurrence<T>[] {
  const { dateField, endField, recurrenceField, exceptionField } = fields;
  return occurrencesIn(rows, { dateField, endField, recurrenceField, exceptionField }, days[0], days[days.length - 1] + DAY_MS, 60);
}

/** The changes of an occurrence that now starts and ends at other times, or sits in another resource's column. Empty when nothing differs. */
export function occurrenceChanges<T>(o: Occurrence<T>, startMs: number, endMs: number, resource: string | undefined, fields: CalendarFields): Rec {
  const { dateField, endField, resourceField } = fields;
  const rec = o.row.data as Rec;
  const shift = startMs - o.startMs;
  const changes: Rec = {};
  if (shift !== 0) changes[dateField] = formatLike(rec[dateField], o.rowStartMs + shift);
  const lengthChange = endMs - startMs - (o.endMs - o.startMs);
  if (endField && (shift !== 0 || lengthChange !== 0)) changes[endField] = formatLike(rec[endField] ?? rec[dateField], o.rowEndMs + shift + lengthChange);
  if (resourceField && resource !== undefined && resource !== resourceOf(rec, resourceField)) changes[resourceField] = resource === '' ? null : resource;
  return changes;
}

/** Where a drag leaves an event. `deltaMs` is how far the pointer went down the day, `dayShift` how many days across. */
export function dragTimes(kind: 'move' | 'resize', from: { startMs: number; endMs: number }, deltaMs: number, dayShift: number, slotMinutes: number): { startMs: number; endMs: number } {
  if (kind === 'resize') return { startMs: from.startMs, endMs: Math.max(from.startMs + slotMinutes * MIN_MS, snapToSlot(from.endMs + deltaMs, slotMinutes)) };
  const startMs = snapToSlot(from.startMs + deltaMs, slotMinutes) + dayShift;
  return { startMs, endMs: startMs + (from.endMs - from.startMs) };
}

/**
 * What an Alt plus arrow key does to an event of the week or day: up and down move it by a slot, with Shift they change its end.
 * Left and right (`sign` is +1 for later, already turned round for right-to-left text) move it a day in the week, or to the next
 * resource in the day. Null when the key changes nothing.
 */
export function timeKeyMove(args: {
  key: string;
  shift: boolean;
  sign: number;
  mode: 'week' | 'day';
  slotMinutes: number;
  hasEnd: boolean;
  hasResources: boolean;
  startMs: number;
  endMs: number;
  column: number;
  columns: number;
}): { startMs: number; endMs: number; column?: number } | null {
  const { key, startMs, endMs } = args;
  const step = args.slotMinutes * MIN_MS;
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const d = key === 'ArrowUp' ? -step : step;
    if (args.shift) return args.hasEnd ? { startMs, endMs: Math.max(startMs + step, endMs + d) } : null;
    return { startMs: startMs + d, endMs: endMs + d };
  }
  if (args.mode === 'week') return { startMs: startMs + args.sign * DAY_MS, endMs: endMs + args.sign * DAY_MS };
  if (args.hasResources) return { startMs, endMs, column: Math.max(0, Math.min(args.columns - 1, args.column + args.sign)) };
  return null;
}

/** The slot a click at a height in a column falls in, as its start and end */
export function slotAt(offsetY: number, column: TimeGridColumn, bounds: { startMin: number; slot: number; slots: number }): { startMs: number; endMs: number; resource?: string } {
  const index = Math.max(0, Math.min(bounds.slots - 1, Math.floor(offsetY / SLOT_PX)));
  const startMs = column.day + (bounds.startMin + index * bounds.slot) * MIN_MS;
  return { startMs, endMs: startMs + bounds.slot * MIN_MS, resource: column.resource ?? undefined };
}
