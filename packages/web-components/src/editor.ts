import type { ColumnDef } from '@cobalt-grid/core';
import { el } from './dom.js';

// The reading of typed text is the shared editors' one, so the element and the shared body store the same values
export { coerceEditValue, editText, toBoolean } from '@cobalt-grid/dom/editors/coerce';

export type EditExit = 'enter' | 'tab' | 'blur' | 'change';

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
    const select = el('select', 'cell-input cg-cell-editor', { 'aria-label': col.title });
    for (const opt of col.options ?? []) {
      const o = el('option');
      o.value = String(opt.value);
      o.textContent = opt.label;
      select.appendChild(o);
    }
    select.value = initialText;
    inp = select;
  } else {
    const input = el('input', 'cell-input cg-cell-editor', { 'aria-label': col.title });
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
