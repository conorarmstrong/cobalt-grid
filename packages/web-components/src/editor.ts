import { numberToEditText, toISODate, type ColumnDef } from '@cobalt-grid/core';
import { el } from './dom.js';

export type EditExit = 'enter' | 'tab' | 'blur' | 'change';

const NUMERIC_TYPES = ['number', 'currency', 'percent', 'progress', 'rating'];

/** A stored percentage is a fraction: 0.125 is 12.5%. Rounded so 0.07 * 100 does not show binary noise. */
const percentOf = (fraction: number): number => Math.round(fraction * 100 * 1e10) / 1e10;

/** Whether a stored value counts as true, so the text "false" from a table is not true. */
export function toBoolean(value: unknown): boolean {
  return typeof value === 'string' ? /^(true|1|yes|y)$/i.test(value.trim()) : Boolean(value);
}

/** The text an editor opens with for a stored value. A percent opens as a percentage. */
export function editText<T>(value: unknown, col: ColumnDef<T>): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (col.dataType === 'percent') return `${numberToEditText(percentOf(value), col.locale)}%`;
    return numberToEditText(value, col.locale);
  }
  if (value instanceof Date) return toISODate(value) ?? '';
  return String(value);
}

/** Reads the text of a cell the way a paste does. Core's `coercePastedValue`, which is not in the first load. */
export type ReadText = (text: string, col: ColumnDef<any>) => unknown;

/** Whether turning this text into a value needs the paste reader: a number or date column that has something in it. */
export function needsReader<T>(col: ColumnDef<T>, text: string): boolean {
  if (col.dataType === 'date') return true;
  return NUMERIC_TYPES.includes(col.dataType ?? '') && text.trim() !== '';
}

/** Turns editor text into the value to store. Numbers and booleans are parsed, anything else stays text. */
export function coerceEditValueWith<T>(col: ColumnDef<T>, text: string, read: ReadText): unknown {
  const numeric = NUMERIC_TYPES.includes(col.dataType ?? '');
  const bool = text.trim().toLowerCase();
  // An emptied number cell holds nothing, as in the React grid
  if (numeric && text.trim() === '') return null;
  if (numeric) {
    const percent = col.dataType === 'percent' && !text.startsWith('=');
    // The same reading as paste: currency marks, spaces, accounting parentheses and grouping commas
    const n = read(percent ? text.trim().replace(/\s*%$/, '') : text, percent ? { ...col, dataType: 'number' } : col);
    if (typeof n !== 'number') return text;
    if (!percent) return n;
    // As in Excel, below 1 is the fraction and anything else a percentage: 0.125, 12.5 and 12.5% are the same
    return !text.trim().endsWith('%') && Math.abs(n) < 1 ? n : Math.round(n * 1e10) / 1e12;
  }
  if (col.dataType === 'date') return read(text, col);
  if (col.dataType === 'boolean' && (bool === 'true' || bool === 'false')) return bool === 'true';
  if (col.options && (col.dataType === 'select' || col.dataType === 'badge')) {
    const opt = col.options.find((o) => String(o.value) === text);
    if (opt) return opt.value;
  }
  return text;
}

/**
 * The in-cell editor: a select for columns with options, a date input for dates, a text input
 * otherwise. Enter and Tab commit, Escape cancels, and losing focus commits. A select commits when
 * a choice is made. Each editor reports once: Enter re-renders the grid, which removes the input
 * and fires blur.
 */
export function buildEditor<T>(
  col: ColumnDef<T>,
  initialText: string,
  typed: boolean,
  onCommit: (text: string, exit: EditExit) => void,
  onCancel: () => void
): HTMLInputElement | HTMLSelectElement {
  const useSelect = col.options !== undefined && (col.dataType === 'select' || col.dataType === 'badge');
  let inp: HTMLInputElement | HTMLSelectElement;
  if (useSelect) {
    const select = el('select', 'cell-input', { 'aria-label': col.title });
    for (const opt of col.options ?? []) {
      const o = el('option');
      o.value = String(opt.value);
      o.textContent = opt.label;
      select.appendChild(o);
    }
    select.value = initialText;
    inp = select;
  } else {
    const input = el('input', 'cell-input', { 'aria-label': col.title });
    // Typing over a cell starts a text edit, which a date input cannot take
    if (col.dataType === 'date' && !typed && !initialText.startsWith('=')) input.type = 'date';
    input.value = initialText;
    inp = input;
  }
  // A control may refuse the text it was given and show nothing. That is not a change by the user.
  const opened = inp.value;
  let touched = false;
  for (const name of ['input', 'change']) inp.addEventListener(name, () => (touched = true));
  const current = () => (touched || inp.value !== opened ? inp.value : initialText);
  let finished = false;
  const done = (fn: () => void) => {
    if (finished) return;
    finished = true;
    fn();
  };
  (inp as HTMLElement).addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      done(() => onCommit(current(), 'enter'));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      done(() => onCommit(current(), 'tab'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done(onCancel);
    }
  });
  if (useSelect) inp.addEventListener('change', () => done(() => onCommit(current(), 'change')));
  inp.addEventListener('blur', () => done(() => onCommit(current(), 'blur')));
  queueMicrotask(() => {
    inp.focus();
    if (inp instanceof HTMLInputElement && inp.type === 'text') {
      const end = inp.value.length;
      inp.setSelectionRange(end, end);
    }
  });
  return inp;
}
