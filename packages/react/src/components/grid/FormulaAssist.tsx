import React, { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { isFormulaError } from '@cobalt-grid/core';
import { drawnScale, formulasPart } from '@cobalt-grid/core/internal';
import {
  callContext,
  editRefText,
  findEditRefs,
  pointInto,
  pointSlot,
  signatureArg,
  signatureText,
  suggestNames,
} from '@cobalt-grid/core/internal/formula-edit';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { CellAddress } from '@cobalt-grid/core';
import type { FormulaPreview } from '../../hooks/useCobaltGrid.js';
export * from './formulaEntry.js';
import type { FormulaAssistProps, FormulaPreviewProps } from './formulaPoint.js';

// The lazy part of formula editing: suggestions while a name is typed, the arguments of the
// function the caret is in, and clicking or dragging over cells to put them in the formula.

/** The colour of a reference, from a stylesheet variable so a theme can change it */
const refColour = (n: number) => `var(--cg-ref-${n + 1})`;

/** A formula's result as short text. A list shows its first value and an ellipsis. */
export function previewValueText(v: unknown): string {
  if (isFormulaError(v)) return v.code;
  if (Array.isArray(v)) return `${previewValueText(Array.isArray(v[0]) ? v[0][0] : v[0])} \u2026`;
  if (v === undefined || v === null || typeof v === 'symbol') return '';
  if (typeof v === 'number') return String(Number(v.toPrecision(12)));
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toLocaleString();
  return String(v);
}

/** What the formula typed so far gives, as `= 30`, or the reason it cannot be read. */
export function FormulaPreviewText({ text, run, t }: FormulaPreviewProps) {
  const result = run(text);
  if (!result) return null;
  if (!result.ok) {
    return (
      <span className="cg-formula-preview cg-formula-preview-error" role="status">
        {result.message}
      </span>
    );
  }
  const shown = previewValueText(result.value);
  if (shown === '' && result.value !== '') return null;
  return (
    <span className="cg-formula-preview" role="status" aria-label={t('formulaPreviewLabel')}>
      = {shown}
    </span>
  );
}

/** Shows the preview next to the formula bar's input while the bar has focus. */
export function FormulaBarPreview({ at, run, text, t }: Omit<FormulaPreviewProps, 'run'> & { at: CellAddress | null; run: (text: string, at: CellAddress | null) => FormulaPreview | null }) {
  const mark = useRef<HTMLSpanElement>(null);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const bar = mark.current?.parentElement;
    if (!bar) return;
    const set = () => setFocused(bar.contains(document.activeElement));
    bar.addEventListener('focusin', set);
    bar.addEventListener('focusout', set);
    set();
    return () => {
      bar.removeEventListener('focusin', set);
      bar.removeEventListener('focusout', set);
    };
  }, []);
  return (
    <>
      <span ref={mark} hidden />
      {focused && <FormulaPreviewText text={text} run={(x) => run(x, at)} t={t} />}
    </>
  );
}

export function FormulaAssist({ assist, input, text, apply, keys }: FormulaAssistProps) {
  const { t } = assist;
  // The function names come from the formula code, which may still be on its way
  useSyncExternalStore(formulasPart.subscribe, formulasPart.status, () => 'idle');
  const id = useId();
  const listId = `${id}-list`;
  const hintId = `${id}-hint`;
  const [caret, setCaret] = useState(() => text.length);
  const [index, setIndex] = useState(0);
  /** True once the arrows picked a suggestion in the list now shown */
  const chose = useRef(false);
  const [dismissed, setDismissed] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const state = useRef({ text, caret });
  state.current = { text, caret };

  // The cells the formula names are outlined by the grid body, which reads the text from here
  useEffect(() => {
    assist.draft.set(text);
  }, [assist, text]);
  useEffect(() => () => assist.draft.set(''), [assist]);

  // The caret moves without the text changing, for example on an arrow key or a click in the box
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const read = () => setCaret(el.selectionEnd ?? el.value.length);
    read();
    const events = ['keyup', 'click', 'select', 'input', 'focus'] as const;
    for (const e of events) el.addEventListener(e, read);
    return () => {
      for (const e of events) el.removeEventListener(e, read);
    };
  }, [input]);

  const ctx = useMemo(() => callContext(text, caret), [text, caret]);
  const nameList = assist.names();
  const fnList = assist.functions();
  const items = useMemo(() => {
    if (dismissed === text) return [];
    const fns = suggestNames(ctx.prefix, fnList, 8).map((n) => ({ name: n, fn: true }));
    const named = suggestNames(ctx.prefix, nameList, 8).map((n) => ({ name: n, fn: false }));
    return [...named, ...fns].slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.prefix, dismissed, text, nameList.join('|'), fnList.length]);
  const open = items.length > 0;
  const active = Math.min(index, Math.max(0, items.length - 1));

  const accept = useCallback(
    (item: { name: string; fn: boolean }) => {
      const s = state.current;
      const tail = item.fn ? '(' : '';
      const next = s.text.slice(0, ctx.prefixStart) + item.name + tail + s.text.slice(s.caret);
      const at = ctx.prefixStart + item.name.length + tail.length;
      apply(next, at, at);
    },
    [apply, ctx.prefixStart]
  );

  const prefixRef = useRef(ctx.prefix);
  prefixRef.current = ctx.prefix;
  const itemsRef = useRef(items);
  // A new list has nothing picked in it yet
  if (itemsRef.current !== items) chose.current = false;
  itemsRef.current = items;
  const activeRef = useRef(active);
  activeRef.current = active;
  useEffect(() => {
    keys.current = (e) => {
      const list = itemsRef.current;
      if (list.length === 0 || e.altKey || e.ctrlKey || e.metaKey) return false;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setIndex((activeRef.current + step + list.length) % list.length);
        chose.current = true;
        return true;
      }
      // Enter keeps a whole name already typed, unless the arrows picked another
      const typed = prefixRef.current.toLowerCase();
      const whole = list.some((it) => it.name.toLowerCase() === typed);
      if (((e.key === 'Enter' && (chose.current || !whole)) || e.key === 'Tab') && !e.shiftKey) {
        accept(list[activeRef.current]);
        return true;
      }
      if (e.key === 'Escape') {
        setDismissed(state.current.text);
        return true;
      }
      return false;
    };
    return () => {
      keys.current = null;
    };
  }, [accept, keys]);

  // The editor is a combobox while the list is open
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.setAttribute('aria-autocomplete', 'list');
    el.setAttribute('aria-expanded', String(open));
    el.setAttribute('aria-controls', listId);
    if (open) el.setAttribute('aria-activedescendant', `${id}-o${active}`);
    else el.removeAttribute('aria-activedescendant');
    el.setAttribute('aria-describedby', hintId);
    el.setAttribute('role', 'combobox');
    return () => {
      for (const a of ['aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant', 'aria-describedby', 'role']) el.removeAttribute(a);
    };
  }, [active, hintId, id, input, listId, open]);

  // A click or drag on a cell puts it in the formula
  useEffect(() => {
    assist.point.current = {
      start(ri, ci) {
        const el = input.current;
        if (!el) return false;
        const slot = pointSlot(el.value, el.selectionStart ?? 0, el.selectionEnd ?? 0);
        if (!slot) return false;
        let at = pointInto(el.value, slot, editRefText(ri, ci));
        apply(at.text, at.start, at.end);
        const body = el.closest('.cg-body');
        const move = (e: MouseEvent) => {
          const target = e.target instanceof Element ? e.target : null;
          const cell = target?.closest<HTMLElement>('[data-ci]');
          const row = target?.closest<HTMLElement>('[data-ri]');
          if (!cell || !row || (body && !body.contains(cell))) return;
          const next = pointInto(at.text, { start: at.start, end: at.end }, editRefText(ri, ci, Number(row.dataset.ri), Number(cell.dataset.ci)));
          if (next.text === at.text) return;
          at = next;
          apply(at.text, at.start, at.end);
        };
        const stop = () => {
          window.removeEventListener('mouseover', move);
          window.removeEventListener('mouseup', stop);
          // The caret ends up after the reference, ready for the next operator
          apply(at.text, at.end, at.end);
          input.current?.focus({ preventScroll: true });
        };
        window.addEventListener('mouseover', move);
        window.addEventListener('mouseup', stop);
        return true;
      },
    };
    return () => {
      assist.point.current = null;
    };
  }, [apply, assist.point, input]);

  const sig = ctx.fn ? signatureText(ctx.fn) : null;
  const refs = useMemo(() => findEditRefs(text), [text]);

  // Sit under the editor, whatever the zoom, and follow it when the grid scrolls
  useIsomorphicLayoutEffect(() => {
    const el = box.current;
    const field = input.current;
    if (!el || !field) return;
    const r = field.getBoundingClientRect();
    const rtl = getComputedStyle(field).direction === 'rtl';
    el.style.top = `${r.bottom + 2}px`;
    if (rtl) {
      el.style.left = '';
      el.style.right = `${document.documentElement.clientWidth - r.right}px`;
    } else {
      el.style.right = '';
      el.style.left = `${r.left}px`;
    }
  });

  const root = input.current?.closest('.cg-root') ?? null;
  if (!root) return null;
  const marked = sig && ctx.fn ? signatureArg(ctx.fn, ctx.arg) : -1;
  const parts = sig ? sig.slice(sig.indexOf('(') + 1, -1).split(', ').filter(Boolean) : [];
  const dir = getComputedStyle(root).direction;
  const segments: React.ReactNode[] = [];
  let at = 0;
  refs.forEach((r, i) => {
    segments.push(text.slice(at, r.start));
    segments.push(
      <span key={i} className="cg-formula-ref" style={{ '--cg-ref': refColour(r.colour) } as React.CSSProperties}>
        {text.slice(r.start, r.end)}
      </span>
    );
    at = r.end;
  });
  segments.push(text.slice(at));

  return createPortal(
    <div ref={box} className="cg-formula-help" dir={dir} onMouseDown={(e) => e.preventDefault()}>
      {open && (
        <ul id={listId} role="listbox" aria-label={t('formulaSuggestions')} className="cg-formula-list">
          {items.map((item, i) => (
            <li
              key={item.name}
              id={`${id}-o${i}`}
              role="option"
              aria-selected={i === active}
              className={`cg-formula-option${i === active ? ' cg-formula-option-active' : ''}`}
              onClick={() => accept(item)}
            >
              {item.name}
            </li>
          ))}
        </ul>
      )}
      <div id={hintId} className="cg-formula-hint">
        <FormulaPreviewText text={text} run={assist.preview} t={t} />
        {sig && ctx.fn ? (
          <span>
            {ctx.fn}(
            {parts.map((p, i) => (
              <React.Fragment key={i}>
                {i > 0 && ', '}
                {i === marked ? <strong>{p}</strong> : p}
              </React.Fragment>
            ))}
            )
          </span>
        ) : null}
        {refs.length > 0 && (
          <span className="cg-formula-mirror" aria-hidden="true">
            {segments}
          </span>
        )}
      </div>
    </div>,
    root
  );
}

/** Boxes round the cells a formula names, each in its own colour. They follow the grid as it scrolls. */
export function FormulaRefsLayer({ text }: { text: string }) {
  const layer = useRef<HTMLDivElement>(null);
  const refs = useMemo(() => findEditRefs(text), [text]);

  const place = useCallback(() => {
    const host = layer.current;
    const body = host?.parentElement;
    if (!host || !body) return;
    const scale = drawnScale(host);
    const frame = host.getBoundingClientRect();
    const rows = new Map<number, HTMLElement>();
    for (const el of body.querySelectorAll<HTMLElement>('.cg-row[data-ri]')) rows.set(Number(el.dataset.ri), el);
    const ris = [...rows.keys()];
    host.childNodes.forEach((node, i) => {
      const box = node as HTMLElement;
      const r = refs[i];
      const inRows = r ? ris.filter((n) => n >= r.r0 && n <= r.r1) : [];
      const top = inRows.length ? rows.get(Math.min(...inRows)) : undefined;
      const bottom = inRows.length ? rows.get(Math.max(...inRows)) : undefined;
      if (!r || !top || !bottom) {
        box.style.display = 'none';
        return;
      }
      const cols = [...top.querySelectorAll<HTMLElement>('[data-ci]')].filter((c) => Number(c.dataset.ci) >= r.c0 && Number(c.dataset.ci) <= r.c1);
      if (cols.length === 0) {
        box.style.display = 'none';
        return;
      }
      const a = cols[0].getBoundingClientRect();
      const b = cols[cols.length - 1].getBoundingClientRect();
      const bottomRect = bottom.getBoundingClientRect();
      const left = Math.min(a.left, b.left);
      const right = Math.max(a.right, b.right);
      box.style.display = '';
      box.style.left = `${(left - frame.left) / scale}px`;
      box.style.width = `${(right - left) / scale}px`;
      box.style.top = `${(top.getBoundingClientRect().top - frame.top) / scale}px`;
      box.style.height = `${(bottomRect.bottom - top.getBoundingClientRect().top) / scale}px`;
    });
  }, [refs]);

  useIsomorphicLayoutEffect(place);
  useEffect(() => {
    const viewport = layer.current?.closest('.cg-viewport');
    if (!viewport) return;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    viewport.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('scroll', onScroll);
    };
  }, [place]);

  return (
    <div ref={layer} className="cg-ref-layer" aria-hidden="true">
      {refs.map((r, i) => (
        <span key={i} className="cg-ref-box" style={{ '--cg-ref': refColour(r.colour) } as React.CSSProperties} />
      ))}
    </div>
  );
}
