import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { normalizeNumberText, numberToEditText, type ColumnDef, type SelectOption } from '@cobalt-grid/core';
import type { CellEditorParams, CobaltGridColumn, EditMove } from './GridRow.js';
import { portalHost } from './fullScreen.js';
import type { Translate } from './locale.js';
import { stepEditText } from './editOptions.js';
import { Icon } from './icons.js';

export { commitToRange } from './rangeEdit.js';

// The ready-made editors chosen by a column's `editor`. They load together, the first time one opens.

type Params = CellEditorParams<unknown>;

/** Applies a mask such as `(###) ###-####` to what was typed. `#` takes a digit, `A` a letter, `*` either. */
export function applyMask(text: string, mask: string): string {
  const takes = (token: string, ch: string) =>
    token === '#' ? /\d/.test(ch) : token === 'A' ? /\p{L}/u.test(ch) : /[\p{L}\d]/u.test(ch);
  const chars = [...text];
  let at = 0;
  let out = '';
  for (const token of mask) {
    if (token !== '#' && token !== 'A' && token !== '*') {
      // A fixed character shows only when more input follows it, so Backspace can get past it
      if (at < chars.length) out += token;
      continue;
    }
    // Skip what does not fit, such as a fixed character the user typed themselves
    while (at < chars.length && !takes(token, chars[at])) at++;
    if (at >= chars.length) break;
    out += chars[at++];
  }
  // A fixed character with nothing after it is dropped, so a finished mask has no stray tail
  return out;
}

/** What the editors share: finishing once, focus, row editing drafts and the grid's blur setting */
function useBase(params: Params) {
  const { commit, cancel, rowMode, autoFocus, errorTick, onDraft } = params;
  const doneRef = useRef(false);
  const ref = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (autoFocus !== false) ref.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // A blocked commit leaves the editor open: let it commit again, and take focus back
  useEffect(() => {
    if (errorTick === undefined) return;
    doneRef.current = false;
    if (autoFocus !== false) ref.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorTick]);

  const finish = (v: unknown, move: EditMove) => {
    if (rowMode) {
      commit(v, move);
      return;
    }
    if (doneRef.current) return;
    doneRef.current = true;
    commit(v, move);
  };

  const leave = (e: React.FocusEvent, v: unknown) => {
    if (!rowMode && params.cancelOnBlur?.() && e.currentTarget.ownerDocument.activeElement !== e.currentTarget) {
      doneRef.current = true;
      cancel();
      return;
    }
    finish(v, null);
  };

  /** The keys every editor answers. Returns true when it handled the key. */
  const keys = (e: React.KeyboardEvent, v: unknown, enterSaves = true): boolean => {
    e.stopPropagation();
    if (e.key === 'Enter' && enterSaves) {
      e.preventDefault();
      if ((e.ctrlKey || e.metaKey) && params.commitRange) {
        if (doneRef.current) return true;
        doneRef.current = true;
        params.commitRange(v);
      } else finish(v, e.shiftKey ? 'up' : 'down');
      return true;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      finish(v, e.shiftKey ? 'left' : 'right');
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      doneRef.current = true;
      cancel();
      return true;
    }
    return false;
  };

  return { ref, finish, leave, keys, onDraft, doneRef };
}

interface Place {
  start: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxHeight: number;
  theme: string;
  vars: string | null;
  dir: string | undefined;
}

/** Where a pop-up goes: under the cell, or over it when there is no room. It follows the cell as the grid scrolls. */
function usePlace(anchor: React.RefObject<HTMLElement | null>, wanted: number, active: boolean): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  const reposition = useCallback(() => {
    const el = anchor.current;
    if (!el) return;
    const cell = el.closest('.cg-cell') ?? el;
    const rect = cell.getBoundingClientRect();
    const doc = document.documentElement;
    const below = window.innerHeight - rect.bottom;
    const flip = below < wanted && rect.top > below;
    const root = el.closest('.cg-root');
    const rtl = root?.getAttribute('dir') === 'rtl';
    setPlace({
      theme: (root?.className.split(' ') ?? []).filter((c) => c.startsWith('cg-theme-') || c.startsWith('cg-auto')).join(' '),
      vars: (root?.getAttribute('style') ?? '').replace(/(^|;)\s*(height|width)\s*:[^;]*/g, '$1') || null,
      dir: root?.getAttribute('dir') ?? undefined,
      start: rtl ? doc.clientWidth - rect.right : rect.left,
      top: flip ? undefined : rect.bottom + 2,
      bottom: flip ? window.innerHeight - rect.top + 2 : undefined,
      minWidth: rect.width,
      maxHeight: Math.max(120, (flip ? rect.top : below) - 12),
    });
  }, [anchor, wanted]);
  useLayoutEffect(() => {
    if (!active) return;
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [active, reposition]);
  return place;
}

function Pop({ place, className, children }: { place: Place; className?: string; children: React.ReactNode }) {
  return createPortal(
    <div
      className={`cg-vars cg-portal ${place.theme}`}
      ref={(el) => {
        if (el && place.vars) el.style.cssText = place.vars;
      }}
      dir={place.dir}
    >
      <div
        className={`cg-search-pop cg-editor-pop${className ? ` ${className}` : ''}`}
        style={{ insetInlineStart: place.start, top: place.top, bottom: place.bottom, minWidth: place.minWidth, maxHeight: place.maxHeight }}
        onMouseDown={(e) => {
          // A click on the pop-up's own text box must place the caret. Anything else keeps focus where it is.
          if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
        }}
      >
        {children}
      </div>
    </div>,
    portalHost()
  );
}

const invalid = (error: string | undefined) => (error ? ' cg-cell-editor-invalid' : '');
const asText = (v: unknown) => (v === null || v === undefined ? '' : String(v));

// ---------- Large text ----------

function LargeText({ params, t }: { params: Params; t: Translate }) {
  const { column, value, initialText, draft: restored, error } = params;
  const base = useBase(params);
  const hintId = useId();
  const [text, setText] = useState(() => (restored !== undefined ? asText(restored) : initialText !== null ? initialText : asText(value)));
  const anchor = useRef<HTMLSpanElement | null>(null);
  const place = usePlace(anchor, 200, true);
  useLayoutEffect(() => {
    // The text box exists once the pop-up has a place
    const el = base.ref.current as HTMLTextAreaElement | null;
    if (!el) return;
    if (params.autoFocus !== false) el.focus({ preventScroll: true });
    if (initialText !== null) el.setSelectionRange(el.value.length, el.value.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place !== null]);
  return (
    <>
      <span ref={anchor} className={`cg-cell-editor cg-editor-ghost${invalid(error)}`} aria-hidden="true">
        {text.split('\n')[0]}
      </span>
      {place && (
        <Pop place={place}>
          <textarea
            ref={base.ref as React.RefObject<HTMLTextAreaElement>}
            className="cg-editor-textarea"
            rows={6}
            value={text}
            spellCheck={false}
            aria-label={column.title}
            aria-describedby={hintId}
            aria-invalid={error ? true : undefined}
            title={error}
            onChange={(e) => {
              setText(e.target.value);
              base.onDraft?.(e.target.value);
            }}
            // Shift with Enter adds a line, as the hint says
            onKeyDown={(e) => base.keys(e, text, !(e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.metaKey))}
            onBlur={(e) => base.leave(e, text)}
          />
          <span id={hintId} className="cg-editor-hint">
            {t('editorLargeTextHint')}
          </span>
        </Pop>
      )}
    </>
  );
}

// ---------- Slider ----------

function Slider({ params }: { params: Params }) {
  const col = params.column as CobaltGridColumn<unknown>;
  const { value, draft: restored, error } = params;
  const base = useBase(params);
  const min = col.min ?? 0;
  const max = col.max ?? 100;
  const start = Number(restored !== undefined ? restored : value);
  const [n, setN] = useState(Number.isFinite(start) && asText(restored ?? value) !== '' ? start : min);
  return (
    <span className={`cg-cell-editor cg-editor-row${invalid(error)}`} title={error}>
      <input
        ref={base.ref as React.RefObject<HTMLInputElement>}
        className="cg-editor-range"
        type="range"
        min={min}
        max={max}
        step={col.step ?? 1}
        value={n}
        aria-label={params.column.title}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          setN(e.target.valueAsNumber);
          base.onDraft?.(e.target.valueAsNumber);
        }}
        onKeyDown={(e) => base.keys(e, n)}
        onBlur={(e) => base.leave(e, n)}
      />
      <output className="cg-editor-value">{n}</output>
    </span>
  );
}

// ---------- Stepper ----------

function Stepper({ params, t }: { params: Params; t: Translate }) {
  const col = params.column as CobaltGridColumn<unknown>;
  const { value, initialText, draft: restored, error } = params;
  const base = useBase(params);
  const stepCol = { ...col, step: col.step ?? 1 } as ColumnDef<unknown>;
  const [text, setText] = useState(() =>
    restored !== undefined ? asText(restored) : initialText !== null ? initialText : typeof value === 'number' ? numberToEditText(value, col.locale) : asText(value)
  );
  const change = (s: string) => {
    setText(s);
    base.onDraft?.(s);
  };
  const step = (dir: 1 | -1) => {
    const next = stepEditText(text, dir, stepCol);
    if (next !== null) change(next);
  };
  const typed = Number(normalizeNumberText(text, col.locale));
  const keep = (e: React.MouseEvent) => e.preventDefault();
  return (
    <span className={`cg-cell-editor cg-editor-row${invalid(error)}`} title={error}>
      <button type="button" className="cg-editor-step" tabIndex={-1} aria-label={t('editorStepDown')} onMouseDown={keep} onClick={() => step(-1)}>
        <span aria-hidden="true">\u2212</span>
      </button>
      <input
        ref={base.ref as React.RefObject<HTMLInputElement>}
        className="cg-editor-bare cg-cell-editor-num"
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-valuenow={Number.isNaN(typed) || text.trim() === '' ? undefined : typed}
        aria-valuemin={col.min}
        aria-valuemax={col.max}
        aria-label={col.title}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.stopPropagation();
            e.preventDefault();
            step(e.key === 'ArrowUp' ? 1 : -1);
            return;
          }
          base.keys(e, text);
        }}
        onBlur={(e) => base.leave(e, text)}
      />
      <button type="button" className="cg-editor-step" tabIndex={-1} aria-label={t('editorStepUp')} onMouseDown={keep} onClick={() => step(1)}>
        <span aria-hidden="true">+</span>
      </button>
    </span>
  );
}

// ---------- Colour ----------

const HEX = /^#[0-9a-f]{6}$/i;

function Colour({ params }: { params: Params }) {
  const { column, value, initialText, draft: restored, error } = params;
  const base = useBase(params);
  const [text, setText] = useState(() => (restored !== undefined ? asText(restored) : initialText !== null ? initialText : asText(value)));
  const change = (s: string) => {
    setText(s);
    base.onDraft?.(s);
  };
  return (
    <span
      className={`cg-cell-editor cg-editor-row${invalid(error)}`}
      title={error}
      onBlur={(e) => {
        // Moving between the swatch and the text box is not leaving
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) base.leave(e, text);
      }}
    >
      <input
        className="cg-editor-swatch"
        type="color"
        tabIndex={-1}
        aria-label={column.title}
        value={HEX.test(text) ? text.toLowerCase() : '#000000'}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => base.keys(e, text)}
      />
      <input
        ref={base.ref as React.RefObject<HTMLInputElement>}
        className="cg-editor-bare"
        type="text"
        aria-label={column.title}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(e) => base.keys(e, text)}
      />
    </span>
  );
}

// ---------- Mask ----------

function Mask({ params, t }: { params: Params; t: Translate }) {
  const mask = (params.column as CobaltGridColumn<unknown>).mask ?? '';
  const { column, value, initialText, draft: restored, error } = params;
  const base = useBase(params);
  const hintId = useId();
  const [text, setText] = useState(() => applyMask(restored !== undefined ? asText(restored) : initialText !== null ? initialText : asText(value), mask));
  return (
    <>
      <input
        ref={base.ref as React.RefObject<HTMLInputElement>}
        className={`cg-cell-editor${invalid(error)}`}
        type="text"
        value={text}
        placeholder={mask}
        spellCheck={false}
        autoComplete="off"
        aria-label={column.title}
        aria-describedby={hintId}
        aria-invalid={error ? true : undefined}
        title={error}
        onChange={(e) => {
          const next = applyMask(e.target.value, mask);
          setText(next);
          base.onDraft?.(next);
        }}
        onKeyDown={(e) => base.keys(e, text)}
        onBlur={(e) => base.leave(e, text)}
      />
      <span id={hintId} className="cg-sr-only">
        {t('editorMaskFormat', { mask })}
      </span>
    </>
  );
}

// ---------- Several values ----------

function toList(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  return v === null || v === undefined || v === '' ? [] : [v];
}

function MultiSelect({ params, t }: { params: Params; t: Translate }) {
  const { column, value, draft: restored, error } = params;
  const base = useBase(params);
  const id = useId();
  const options: SelectOption[] = column.options ?? [];
  const [picked, setPicked] = useState<unknown[]>(() => toList(restored !== undefined ? restored : value));
  const [active, setActive] = useState(0);
  const anchor = useRef<HTMLInputElement | null>(null);
  const place = usePlace(anchor, 180, true);
  const setRef = (el: HTMLInputElement | null) => {
    anchor.current = el;
    base.ref.current = el;
  };
  // The options keep their own order, whatever order they were picked in
  const ordered = (list: unknown[]) => options.filter((o) => list.includes(o.value)).map((o) => o.value);
  const unchanged = (list: unknown[]) => {
    const was = toList(value);
    return was.length === list.length && list.every((v) => was.includes(v));
  };
  // Saving what was there already hands back the same array, so it counts as no change
  const result = (list: unknown[]) => (unchanged(list) ? value : ordered(list));
  const toggle = (v: unknown) => {
    const next = picked.includes(v) ? picked.filter((p) => p !== v) : [...picked, v];
    setPicked(next);
    base.onDraft?.(ordered(next));
  };
  const labelOf = (v: unknown) => options.find((o) => o.value === v)?.label ?? String(v);
  const summary = ordered(picked).map(labelOf).join(', ');
  useEffect(() => {
    document.getElementById(`${id}-opt-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active, id]);
  return (
    <>
      <input
        ref={setRef}
        className={`cg-cell-editor${invalid(error)}`}
        type="text"
        readOnly
        role="combobox"
        aria-label={column.title}
        aria-expanded="true"
        aria-controls={`${id}-list`}
        aria-haspopup="listbox"
        aria-activedescendant={options.length > 0 ? `${id}-opt-${active}` : undefined}
        aria-describedby={`${id}-status`}
        aria-invalid={error ? true : undefined}
        title={error}
        value={summary}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.stopPropagation();
            e.preventDefault();
            if (options.length > 0) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
          } else if (e.key === ' ') {
            e.stopPropagation();
            e.preventDefault();
            if (options[active]) toggle(options[active].value);
          } else base.keys(e, result(picked));
        }}
        onBlur={(e) => base.leave(e, result(picked))}
      />
      <span id={`${id}-status`} className="cg-sr-only" role="status">
        {t('editorSelectedCount', { count: picked.length })}
        {error ? ` ${error}` : ''}
      </span>
      {place && (
        <Pop place={place}>
          {options.length === 0 ? (
            <div className="cg-search-status">{t('editorNoOptions')}</div>
          ) : (
            <ul role="listbox" id={`${id}-list`} aria-label={column.title} aria-multiselectable="true" className="cg-search-list">
              {options.map((o, i) => (
                <li
                  key={String(o.value)}
                  id={`${id}-opt-${i}`}
                  role="option"
                  aria-selected={picked.includes(o.value)}
                  className={`cg-search-option cg-editor-option${i === active ? ' cg-search-option-active' : ''}`}
                  onMouseMove={() => i !== active && setActive(i)}
                  onClick={() => toggle(o.value)}
                >
                  <span className="cg-editor-tick" aria-hidden="true">
                    {picked.includes(o.value) && <Icon name="check" />}
                  </span>
                  {o.label}
                </li>
              ))}
            </ul>
          )}
        </Pop>
      )}
    </>
  );
}

/** The editor a column's `editor` names */
export function ExtraEditor({ params, t }: { params: Params; t: Translate }) {
  switch ((params.column as CobaltGridColumn<unknown>).editor) {
    case 'largeText':
      return <LargeText params={params} t={t} />;
    case 'slider':
      return <Slider params={params} />;
    case 'stepper':
      return <Stepper params={params} t={t} />;
    case 'color':
      return <Colour params={params} />;
    case 'mask':
      return <Mask params={params} t={t} />;
    case 'multiSelect':
      return <MultiSelect params={params} t={t} />;
    default:
      return null;
  }
}
