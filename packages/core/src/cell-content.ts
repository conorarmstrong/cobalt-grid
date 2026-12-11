import type { ColumnDef, SelectOption } from './types.js';

/**
 * Reading and showing the `tags` and `masked` column types. No DOM, so the grid and the element
 * draw from the same answers.
 */

// ==================== TAGS ====================

/** The values a tags cell holds. An array is itself. Text is split at commas. Empty is none. */
export function tagValues(value: unknown): unknown[] {
  if (value === null || value === undefined || value === '') return [];
  if (Array.isArray(value)) return value.filter((v) => v !== null && v !== undefined && v !== '');
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s !== '');
  }
  return [value];
}

function optionOf(options: SelectOption[] | undefined, value: unknown): SelectOption | undefined {
  if (!options) return undefined;
  for (let i = 0; i < options.length; i++) if (options[i].value === value) return options[i];
  return undefined;
}

/** One tag to draw: its label, and the colour of its option. */
export interface TagItem {
  value: unknown;
  label: string;
  color?: string;
}

/** The tags of a cell, in order, with labels and colours from the column's `options`. */
export function tagItems<T>(value: unknown, col: Pick<ColumnDef<T>, 'options'>): TagItem[] {
  return tagValues(value).map((v) => {
    const opt = optionOf(col.options, v);
    return { value: v, label: opt?.label ?? String(v), color: opt?.color };
  });
}

/** The labels of a tags cell, joined by a comma and a space. For export, copy, search and editing. */
export function tagsText<T>(value: unknown, col: Pick<ColumnDef<T>, 'options'>): string {
  return tagItems(value, col)
    .map((t) => t.label)
    .join(', ');
}

/**
 * Text split at commas into the values of a tags cell. A part that names an option, by label or by
 * value, becomes that option's value. Other parts stay as text. Empty text gives an empty array.
 */
export function parseTagsText<T>(text: string, col: Pick<ColumnDef<T>, 'options'>): unknown[] {
  const out: unknown[] = [];
  for (const part of text.split(',')) {
    const s = part.trim();
    if (s === '') continue;
    const lower = s.toLowerCase();
    const hit = col.options?.find((o) => o.label.toLowerCase() === lower) ?? col.options?.find((o) => String(o.value).toLowerCase() === lower);
    out.push(hit ? hit.value : s);
  }
  return out;
}

// ==================== MASKED TEXT ====================

/** Longest run of mask characters drawn, so a long value does not show its length */
const MAX_MASK = 16;

/**
 * Text hidden behind a character. `keep` characters at the end stay readable, as in `••••1234`.
 * Empty stays empty. The length is the value's, up to 16.
 */
export function maskText(value: unknown, keep = 0, char = '•'): string {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  const chars = Array.from(text);
  const tail = Math.max(0, Math.min(Math.floor(keep) || 0, Math.floor(chars.length / 2)));
  const hidden = Math.min(chars.length - tail, MAX_MASK);
  const mark = Array.from(char)[0] ?? '•';
  return mark.repeat(hidden) + chars.slice(chars.length - tail).join('');
}
