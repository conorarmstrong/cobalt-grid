import { toWallClockMs } from '../dates.js';
import type { ColumnKey } from '../types.js';
import { DAY_MS, formatLike, wallToLocalText } from './calendar-time.js';

// The fields of the box that adds or changes an item of the Kanban, Gantt and calendar views, and what the text typed into them means.
// No framework is in here: the React views and the element both run it.

type Rec = Record<string, unknown>;

/** What kind of input a field of the item box is. */
export type ItemFieldType = 'text' | 'date' | 'datetime-local' | 'number' | 'select';

/** One input of the item box. Values are the text the input holds. */
export interface ItemField {
  key: string;
  label: string;
  type: ItemFieldType;
  value: string;
  /** Choices, for `select`, or suggestions, for `text` */
  options?: Array<{ value: string; label: string }>;
  required?: boolean;
  /** For `number`. Default 0, the least a percentage takes. `null` sets no least. */
  min?: number | null;
  /** For `number`. Default 100. `null` sets no most. */
  max?: number | null;
  /** The value is shown and cannot be changed */
  readOnly?: boolean;
}

/** A field of the item box, before it has the values of an item. A field with no key is left out. */
export type ItemFieldSpec = { field: ColumnKey | undefined; type: ItemFieldType; required?: boolean; options?: ItemField['options'] };

/** A name for a field the user has not labelled, as `Start date` for `startDate`. */
export function fieldLabel(field: string, labels: Record<string, string> | undefined): string {
  if (labels?.[field]) return labels[field];
  const words = field.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The day a value falls on, as milliseconds. Null when it is not a date. */
export function dayOf(value: unknown): number | null {
  const ms = toWallClockMs(value);
  return ms === null ? null : Math.floor(ms / DAY_MS) * DAY_MS;
}

/** A day as `YYYY-MM-DD` */
export function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A date some days later, in the form it was given, so its time of day is kept. */
export function moveDate(value: unknown, days: number): unknown {
  if (value instanceof Date) {
    if (value.getTime() % DAY_MS === 0) return new Date(value.getTime() + days * DAY_MS);
    const d = new Date(value);
    d.setDate(d.getDate() + days);
    return d;
  }
  const text = String(value).trim();
  const iso = /^(\d{4}-\d{2}-\d{2})([T ].*)?$/.exec(text);
  if (iso) return isoDay(Date.parse(iso[1]) + days * DAY_MS) + (iso[2] ?? '');
  const day = dayOf(value);
  return day === null ? value : isoDay(day + days * DAY_MS);
}

/** The inputs of the item box for an item, from the fields it shows. */
export function itemFields(specs: ItemFieldSpec[], rec: Rec, labels: Record<string, string> | undefined): ItemField[] {
  return specs.flatMap(({ field, ...rest }) => {
    if (!field) return [];
    const raw = rec[field];
    let value = raw === null || raw === undefined ? '' : String(raw);
    if (rest.type === 'date') {
      const day = dayOf(raw);
      value = day === null ? '' : isoDay(day);
    } else if (rest.type === 'datetime-local') {
      const ms = toWallClockMs(raw);
      value = ms === null ? '' : wallToLocalText(ms);
    }
    return [{ key: field, label: fieldLabel(field, labels), value, ...rest }];
  });
}

/** What the text typed into the box means, for the fields that differ from what it opened with. */
export function itemChanges(fields: ItemField[], text: Record<string, string>, rec: Rec): Rec {
  const out: Rec = {};
  for (const f of fields) {
    if (text[f.key] === f.value) continue;
    const now = f.type === 'text' ? text[f.key].trim() : text[f.key];
    if (now === '') out[f.key] = null;
    else if (f.type === 'number') out[f.key] = Math.max(0, Math.min(100, Number(now) || 0));
    else if (f.type === 'datetime-local') out[f.key] = formatLike(rec[f.key] ?? now, Date.parse(`${now}Z`));
    else if (f.type === 'date' && f.value) out[f.key] = moveDate(rec[f.key], Math.round((Date.parse(now) - Date.parse(f.value)) / DAY_MS));
    else out[f.key] = now;
  }
  return out;
}

/** What is wrong with the text of the box, as a string key of the view text and its values, or null when it can be saved. */
export function itemProblem(fields: ItemField[], text: Record<string, string>, range?: [string, string]): { key: 'itemRequired'; field: string } | { key: 'itemEndBeforeStart' } | null {
  const missing = fields.find((f) => f.required && !text[f.key].trim());
  if (missing) return { key: 'itemRequired', field: missing.label };
  if (range && text[range[0]] && text[range[1]] && text[range[1]] < text[range[0]]) return { key: 'itemEndBeforeStart' };
  return null;
}
