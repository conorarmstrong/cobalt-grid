import { expandRecurrence, parseRecurrenceRule } from '../recurrence.js';
import { toWallClockMs } from '../dates.js';
import type { GridRow, ColumnKey } from '../types.js';

export const DAY_MS = 86_400_000;
export const MIN_MS = 60_000;

/** Whether a value says a time of day, and not only a date. */
export function hasTime(value: unknown): boolean {
  const ms = toWallClockMs(value);
  if (ms === null) return false;
  if (value instanceof Date) return ms % DAY_MS !== 0;
  return /[T ]\d{1,2}:\d{2}/.test(String(value));
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A wall clock time as text, `YYYY-MM-DDTHH:mm`. */
export function wallToLocalText(ms: number): string {
  return new Date(ms).toISOString().slice(0, 16);
}

/** A date and time in the form the field had, so a Date stays a Date and a string keeps its shape. */
export function formatLike(original: unknown, ms: number): unknown {
  const d = new Date(ms);
  if (original instanceof Date) return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
  const day = d.toISOString().slice(0, 10);
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (typeof original === 'string') {
    const m = /^\d{4}-\d{2}-\d{2}([T ])\d{1,2}:\d{2}(:\d{2})?/.exec(original.trim());
    if (m) {
      const zoned = /(Z|[+-]\d{2}:?\d{2})$/.test(original.trim());
      if (zoned) return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()).toISOString();
      return `${day}${m[1]}${time}${m[2] ? `:${pad(d.getUTCSeconds())}` : ''}`;
    }
  }
  return ms % DAY_MS === 0 ? day : `${day}T${time}`;
}

export interface Occurrence<T> {
  row: GridRow<T>;
  /** Wall clock milliseconds. */
  startMs: number;
  /** Exclusive: an all day event ends at the end of its last day. */
  endMs: number;
  allDay: boolean;
  recurring: boolean;
  /** What the row itself says, which is the first occurrence of a repeating event. */
  rowStartMs: number;
  rowEndMs: number;
}

export interface OccurrenceFields {
  dateField: ColumnKey;
  endField?: ColumnKey;
  recurrenceField?: ColumnKey;
  exceptionField?: ColumnKey;
}

function exceptionList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') return value.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  return value == null ? [] : [value];
}

/** The span of an event the row describes, or null when its start is not a date. */
export function spanOf(rec: Record<string, unknown>, fields: OccurrenceFields, defaultMinutes: number): { startMs: number; endMs: number; allDay: boolean } | null {
  const raw = rec[fields.dateField];
  const startMs = toWallClockMs(raw);
  if (startMs === null) return null;
  const allDay = !hasTime(raw);
  const endRaw = fields.endField ? rec[fields.endField] : undefined;
  const end = endRaw === undefined || endRaw === null || endRaw === '' ? null : toWallClockMs(endRaw);
  if (allDay) {
    const first = Math.floor(startMs / DAY_MS) * DAY_MS;
    const last = end === null ? first : Math.max(first, Math.floor(end / DAY_MS) * DAY_MS);
    return { startMs: first, endMs: last + DAY_MS, allDay };
  }
  const endTimed = end !== null && hasTime(endRaw) && end > startMs;
  return { startMs, endMs: endTimed ? (end as number) : startMs + defaultMinutes * MIN_MS, allDay };
}

/**
 * The events of rows, each repeating event expanded, that overlap a stretch of time. A rule that
 * cannot be read leaves the event as a single one.
 */
export function occurrencesIn<T>(rows: GridRow<T>[], fields: OccurrenceFields, fromMs: number, toMs: number, defaultMinutes = 60): Occurrence<T>[] {
  const out: Occurrence<T>[] = [];
  for (const row of rows) {
    if (row.kind && row.kind !== 'data') continue;
    const rec = row.data as Record<string, unknown>;
    const span = spanOf(rec, fields, defaultMinutes);
    if (!span) continue;
    const length = span.endMs - span.startMs;
    const rule = fields.recurrenceField ? String(rec[fields.recurrenceField] ?? '').trim() : '';
    let starts: number[] | null = null;
    if (rule) {
      try {
        parseRecurrenceRule(rule);
        starts = expandRecurrence({
          start: span.startMs,
          rule,
          exceptions: fields.exceptionField ? exceptionList(rec[fields.exceptionField]) : [],
          from: fromMs,
          to: toMs,
          durationMinutes: length / MIN_MS,
        });
      } catch {
        starts = null;
      }
    }
    const recurring = starts !== null;
    for (const startMs of starts ?? (span.startMs < toMs && span.endMs > fromMs ? [span.startMs] : [])) {
      out.push({ row, startMs, endMs: startMs + length, allDay: span.allDay, recurring, rowStartMs: span.startMs, rowEndMs: span.endMs });
    }
  }
  return out;
}

/**
 * Side by side places for events that overlap in time: each gets a lane, and the number of lanes in
 * its cluster, so its width is one lane of that many.
 */
export function layoutLanes(spans: Array<{ start: number; end: number }>): Array<{ lane: number; lanes: number }> {
  const order = spans.map((_, i) => i).sort((a, b) => spans[a].start - spans[b].start || spans[b].end - spans[a].end);
  const out: Array<{ lane: number; lanes: number }> = spans.map(() => ({ lane: 0, lanes: 1 }));
  let cluster: number[] = [];
  let clusterEnd = -Infinity;
  let laneEnds: number[] = [];
  const close = () => {
    for (const i of cluster) out[i].lanes = laneEnds.length;
    cluster = [];
    laneEnds = [];
  };
  for (const i of order) {
    if (spans[i].start >= clusterEnd) close();
    let lane = laneEnds.findIndex((end) => end <= spans[i].start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = spans[i].end;
    out[i].lane = lane;
    cluster.push(i);
    clusterEnd = Math.max(clusterEnd, spans[i].end);
  }
  close();
  return out;
}

/** The nearest slot boundary to a time. */
export function snapToSlot(ms: number, slotMinutes: number): number {
  const slot = slotMinutes * MIN_MS;
  return Math.round(ms / slot) * slot;
}
