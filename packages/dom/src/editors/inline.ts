import type { ColumnDef } from '@cobalt-grid/core';
import type { EditorContext, EditorInstance, EditorSpec } from '../contracts/editor.js';
import { coerceEditValue, editText, toBoolean } from './coerce.js';

type Control = HTMLElement;

const NUMERIC = ['number', 'currency', 'percent', 'progress', 'rating'];

/**
 * Wires one control to the session. Enter and Tab commit, Escape cancels, Ctrl or Cmd with Enter commits to the range, and losing focus
 * is the host's to settle. An input method that has the key keeps it, so Enter picks a candidate and does not commit. Each exit
 * reports once. A blocked entry opens the editor again through `update`.
 */
function wire<T>(el: Control, ctx: EditorContext<T>, read: () => unknown, onChange?: () => void): EditorInstance {
  let finished = false;
  const done = (fn: () => void) => {
    if (finished) return;
    finished = true;
    fn();
  };
  el.addEventListener('keydown', (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.isComposing || e.key === 'Process') return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if ((e.ctrlKey || e.metaKey) && ctx.commitRange) done(() => ctx.commitRange!(read()));
      else done(() => ctx.commit(read(), e.shiftKey ? 'up' : 'down'));
    } else if (e.key === 'Tab') {
      e.preventDefault();
      done(() => ctx.commit(read(), e.shiftKey ? 'left' : 'right'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      done(() => ctx.cancel());
    }
  });
  if (onChange) el.addEventListener('change', () => done(onChange));
  el.addEventListener('blur', () => done(() => ctx.blur()));
  const mark = (error?: string) => {
    el.classList.toggle('cg-cell-editor-invalid', Boolean(error));
    if (error) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
    el.title = error ?? '';
  };
  mark(ctx.error);
  return {
    el,
    focus() {
      el.focus();
      if (el instanceof HTMLInputElement && el.type === 'text') el.setSelectionRange(el.value.length, el.value.length);
    },
    value: read,
    update(next) {
      finished = false;
      mark(next.error);
    },
    destroy() {
      finished = true;
      el.remove();
    },
  };
}

/**
 * A text control that reads back the text, parsed for the column. A control that was never touched gives back what the cell held, so
 * opening an editor and leaving it changes nothing, whatever the control did to the text it was given.
 */
function textLike<T>(ctx: EditorContext<T>, col: ColumnDef<T>, el: HTMLInputElement | HTMLSelectElement, text: string, onChange?: () => void): EditorInstance {
  el.setAttribute('aria-label', col.title);
  el.className = 'cg-cell-editor' + (NUMERIC.includes(col.dataType ?? '') ? ' cg-cell-editor-num' : '');
  el.value = text;
  // A control may refuse the text it was given and show nothing. That is not a change by the user.
  const opened = el.value;
  // A key that started the edit put its text in the box, and that text is the user's entry
  let touched = ctx.trigger.kind === 'key' && ctx.trigger.text !== '';
  for (const name of ['input', 'change']) (el as HTMLElement).addEventListener(name, () => (touched = true));
  return wire(el, ctx, () => (touched || el.value !== opened ? coerceEditValue(col, el.value) : ctx.initial), onChange);
}

const startText = <T>(ctx: EditorContext<T>): string => (ctx.trigger.kind === 'key' ? ctx.trigger.text : editText(ctx.initial, ctx.params.column));

/** A select for a column of options. Picking one commits it. */
const select: EditorSpec<unknown> = {
  id: 'select',
  cssParts: [],
  match: (col) => col.options !== undefined && (col.dataType === 'select' || col.dataType === 'badge'),
  create(ctx) {
    const el = document.createElement('select');
    for (const opt of ctx.params.column.options ?? []) {
      const o = document.createElement('option');
      o.value = String(opt.value);
      o.textContent = opt.label;
      el.appendChild(o);
    }
    return textLike(ctx, ctx.params.column, el, startText(ctx), () => ctx.commit(coerceEditValue(ctx.params.column, el.value), null));
  },
};

/** A box for a boolean column. Changing it commits. */
const boolean: EditorSpec<unknown> = {
  id: 'boolean',
  cssParts: [],
  match: (col) => col.dataType === 'boolean',
  create(ctx) {
    const el = document.createElement('input');
    el.type = 'checkbox';
    el.className = 'cg-checkbox cg-cell-editor-check';
    el.setAttribute('aria-label', ctx.params.column.title);
    el.checked = toBoolean(ctx.initial);
    return wire(el, ctx, () => el.checked, () => ctx.commit(el.checked, null));
  },
};

/** A date control. Typing over a cell starts a text edit, which a date control cannot take. */
const date: EditorSpec<unknown> = {
  id: 'date',
  cssParts: [],
  match: (col) => col.dataType === 'date',
  create(ctx) {
    const el = document.createElement('input');
    const text = startText(ctx);
    if (ctx.trigger.kind !== 'key' && !text.startsWith('=')) el.type = 'date';
    return textLike(ctx, ctx.params.column, el, text);
  },
};

/** A text box for numbers, which reads back a number and leaves anything else as text */
const number: EditorSpec<unknown> = {
  id: 'number',
  cssParts: [],
  match: (col) => NUMERIC.includes(col.dataType ?? ''),
  create(ctx) {
    const el = document.createElement('input');
    el.inputMode = 'decimal';
    return textLike(ctx, ctx.params.column, el, startText(ctx));
  },
};

/** A text box. It matches every column, so it goes last. */
const text: EditorSpec<unknown> = {
  id: 'text',
  cssParts: [],
  match: () => true,
  create: (ctx) => textLike(ctx, ctx.params.column, document.createElement('input'), startText(ctx)),
};

/** The inline editors in match order: select, boolean, date, number and text */
export const inlineEditors: ReadonlyArray<EditorSpec<unknown>> = [select, boolean, date, number, text];
