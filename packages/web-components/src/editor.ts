import { coercePastedValue, normalizeNumberText, type ColumnDef } from '@cobalt-grid/core';
import { el } from './dom.js';

export type EditExit = 'enter' | 'tab' | 'blur';

const NUMERIC_TYPES = ['number', 'currency', 'percent', 'progress', 'rating'];

/** Turns editor text into the value to store. Numbers and booleans are parsed, anything else stays text. */
export function coerceEditValue<T>(col: ColumnDef<T>, text: string): unknown {
  const numeric = NUMERIC_TYPES.includes(col.dataType ?? '');
  const bool = text.trim().toLowerCase();
  if (numeric && text.trim() !== '') {
    const n = Number(normalizeNumberText(text.trim(), col.locale));
    if (!Number.isNaN(n)) return n;
  }
  if (col.dataType === 'date') return coercePastedValue(text, col);
  if (col.dataType === 'boolean' && (bool === 'true' || bool === 'false')) return bool === 'true';
  return text;
}

/**
 * The in-cell text editor. Enter and Tab commit, Escape cancels, and losing focus commits.
 * Each editor reports once: Enter re-renders the grid, which removes the input and fires blur.
 */
export function buildEditor(
  initialText: string,
  onCommit: (text: string, exit: EditExit) => void,
  onCancel: () => void
): HTMLInputElement {
  const inp = el('input', 'cell-input');
  inp.value = initialText;
  let finished = false;
  const done = (fn: () => void) => {
    if (finished) return;
    finished = true;
    fn();
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      done(() => onCommit(inp.value, 'enter'));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      done(() => onCommit(inp.value, 'tab'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done(onCancel);
    }
  });
  inp.addEventListener('blur', () => done(() => onCommit(inp.value, 'blur')));
  queueMicrotask(() => {
    inp.focus();
    const end = inp.value.length;
    inp.setSelectionRange(end, end);
  });
  return inp;
}
