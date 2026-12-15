import { expandRecurrence, formatRecurrenceRule, parseRecurrenceRule, type RecurrenceRule } from '../recurrence.js';
import { toWallClockMs } from '../dates.js';
import type { ColumnKey } from '../types.js';
import { DAY_MS, MIN_MS, formatLike, wallToLocalText } from './calendar-time.js';

type Rec = Record<string, unknown>;

/** Which occurrences of a repeating event a change reaches. */
export type OccurrenceScope = 'one' | 'following' | 'all';

export interface SeriesFields {
  dateField: ColumnKey;
  endField?: ColumnKey;
  recurrenceField: ColumnKey;
  exceptionField?: ColumnKey;
}

/** What to write for a change to part of a series. */
export interface SeriesAction {
  /** Changes to the row of the series: an exception, or a rule that ends sooner. */
  edit?: Rec;
  /** A new row: the detached occurrence, or the rest of the series from the occurrence on. */
  create?: Rec;
  /** The whole row goes, as the first occurrence and all after it were deleted. */
  remove?: boolean;
}

export interface OccurrenceRef {
  /** Where this occurrence starts, as wall clock milliseconds. */
  startMs: number;
  allDay: boolean;
  /** Where the first occurrence starts. */
  rowStartMs: number;
  rowEndMs: number;
}

function exceptionMs(value: unknown): number[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,;]/).map((s) => s.trim()).filter(Boolean) : value == null ? [] : [value];
  return items.map((i) => toWallClockMs(i)).filter((n): n is number => n !== null);
}

const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** The whole days between two moments, by the calendar day each falls on */
export function dayShiftOf(from: number, to: number): number {
  return Math.floor(to / DAY_MS) - Math.floor(from / DAY_MS);
}

/**
 * A rule moved by whole days, so the days it names move with the start: `BYDAY=MO,WE` moved one day is `TU,TH`, and
 * `BYMONTHDAY=15` is `16`. Null when the rule cannot move: it names the nth weekday of a month, or its month would change.
 * A rule with neither returns as it is.
 */
export function shiftedRule(rule: RecurrenceRule, days: number, from: number, to: number): RecurrenceRule | null {
  if (days === 0 || (!rule.byDay?.length && !rule.byMonthDay?.length && !rule.byMonth?.length)) return rule;
  const out: RecurrenceRule = { ...rule };
  if (rule.byDay?.length) {
    const moved: string[] = [];
    for (const entry of rule.byDay) {
      const at = WEEKDAY_CODES.indexOf(entry.slice(-2));
      if (entry.length !== 2 || at < 0) return null;
      moved.push(WEEKDAY_CODES[(((at + days) % 7) + 7) % 7]);
    }
    out.byDay = moved;
  }
  if (rule.byMonthDay?.length) {
    const moved: number[] = [];
    for (const n of rule.byMonthDay) {
      const m = n + days;
      if (n > 0 ? m < 1 || m > 31 : m > -1 || m < -31) return null;
      moved.push(m);
    }
    out.byMonthDay = moved;
  }
  if (rule.byMonth?.length && new Date(from).getUTCMonth() !== new Date(to).getUTCMonth()) return null;
  return !rule.byDay?.length && !rule.byMonthDay?.length ? rule : out;
}

const textOf = (ms: number, allDay: boolean) => (allDay ? new Date(ms).toISOString().slice(0, 10) : wallToLocalText(ms));

/** The exceptions with one added, in the form the field had: a text stays a comma separated text. */
function withException(value: unknown, add: string): unknown {
  if (typeof value === 'string' && value.trim()) return `${value.trim()},${add}`;
  return [...(Array.isArray(value) ? value : []), add];
}

function listLike(original: unknown, texts: string[]): unknown {
  return typeof original === 'string' ? texts.join(',') : texts;
}

function detached(rec: Rec, fields: SeriesFields, occ: OccurrenceRef, next: { startMs: number; endMs: number; extra?: Rec }): Rec {
  const values: Rec = { ...rec, ...next.extra };
  values[fields.dateField] = formatLike(rec[fields.dateField], next.startMs);
  // An all day event ends at the end of its last day, and the row holds that last day
  if (fields.endField) values[fields.endField] = formatLike(rec[fields.endField] ?? rec[fields.dateField], occ.allDay ? next.endMs - DAY_MS : next.endMs);
  return values;
}

/**
 * Writes a change to one occurrence, or to it and the ones after it. For `'one'` the occurrence is
 * left out of the series and a copy of the series row with the change is created. For `'following'`
 * the series ends before the occurrence, and a new series with the change starts at it. Returns null
 * when `'following'` reaches the first occurrence, which is a change to the whole series.
 */
export function planOccurrenceChange(
  rec: Rec,
  fields: SeriesFields,
  occ: OccurrenceRef,
  next: { startMs: number; endMs: number; extra?: Rec },
  scope: 'one' | 'following'
): SeriesAction | null {
  const values = detached(rec, fields, occ, next);
  const rule = scope === 'following' && occ.startMs > occ.rowStartMs ? parseRecurrenceRule(String(rec[fields.recurrenceField])) : null;
  // A rule that names days cannot always move with the start: then the one occurrence is moved, and the series stays
  const moved = rule ? shiftedRule(rule, dayShiftOf(occ.startMs, next.startMs), occ.startMs, next.startMs) : null;
  if (scope === 'one' || (rule && !moved && fields.exceptionField)) {
    delete values[fields.recurrenceField];
    if (fields.exceptionField) {
      delete values[fields.exceptionField];
      return { edit: { [fields.exceptionField]: withException(rec[fields.exceptionField], textOf(occ.startMs, occ.allDay)) }, create: values };
    }
    return { create: values };
  }
  if (!rule || occ.startMs <= occ.rowStartMs) return null;
  const before = split(rec, fields, occ, rule);
  const after: RecurrenceRule = { ...(moved ?? rule) };
  if (rule.count !== undefined) after.count = Math.max(1, rule.count - before.n);
  values[fields.recurrenceField] = formatRecurrenceRule(after);
  const edit: Rec = { [fields.recurrenceField]: formatRecurrenceRule(before.rule) };
  if (fields.exceptionField) {
    const shift = next.startMs - occ.startMs;
    edit[fields.exceptionField] = listLike(rec[fields.exceptionField], before.kept.map((ms) => textOf(ms, occ.allDay)));
    values[fields.exceptionField] = listLike(rec[fields.exceptionField], before.moved.map((ms) => textOf(ms + shift, occ.allDay)));
  }
  return { edit, create: values };
}

/** Writes the deletion of one occurrence, or of it and the ones after it. For the first occurrence and the ones after it the row goes. Null for one occurrence when the series has no exception field. */
export function planOccurrenceDelete(rec: Rec, fields: SeriesFields, occ: OccurrenceRef, scope: 'one' | 'following'): SeriesAction | null {
  if (scope === 'one') {
    // Without an exception field one occurrence cannot be left out, and the row must not go in its place
    return fields.exceptionField ? { edit: { [fields.exceptionField]: withException(rec[fields.exceptionField], textOf(occ.startMs, occ.allDay)) } } : null;
  }
  if (occ.startMs <= occ.rowStartMs) return { remove: true };
  const before = split(rec, fields, occ, parseRecurrenceRule(String(rec[fields.recurrenceField])));
  const edit: Rec = { [fields.recurrenceField]: formatRecurrenceRule(before.rule) };
  if (fields.exceptionField) edit[fields.exceptionField] = listLike(rec[fields.exceptionField], before.kept.map((ms) => textOf(ms, occ.allDay)));
  return { edit };
}

/** The series cut before an occurrence: its rule, how many occurrences stay, and the exceptions on each side. */
function split(rec: Rec, fields: SeriesFields, occ: OccurrenceRef, rule: RecurrenceRule) {
  const kept = fields.exceptionField ? exceptionMs(rec[fields.exceptionField]).filter((ms) => ms < occ.startMs) : [];
  const moved = fields.exceptionField ? exceptionMs(rec[fields.exceptionField]).filter((ms) => ms >= occ.startMs) : [];
  const n = expandRecurrence({ start: occ.rowStartMs, rule, to: occ.startMs, durationMinutes: (occ.rowEndMs - occ.rowStartMs) / MIN_MS }).length;
  const ends: RecurrenceRule = { ...rule, until: occ.startMs - 1 };
  delete ends.count;
  return { rule: ends, n, kept, moved };
}

