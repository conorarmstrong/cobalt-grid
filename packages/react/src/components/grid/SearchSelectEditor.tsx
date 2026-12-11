import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { portalHost } from './fullScreen.js';
import type { SelectOption } from '@cobalt-grid/core';
import type { CellEditorParams, EditMove } from './GridRow.js';
import type { Translate } from './locale.js';

/** Wait this long after the last keystroke before asking `loadOptions` */
const DEBOUNCE_MS = 250;

interface Place {
  start: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxHeight: number;
  /** The grid's theme classes, variable overrides and direction, which the portal needs */
  theme: string;
  vars: string | null;
  dir: string | undefined;
}

/**
 * A combobox that narrows a list of options as you type, for columns with `searchable` or
 * `loadOptions`. The list is drawn in a portal beside the cell, so the grid does not clip it.
 */
export function SearchSelectEditor({ params, t }: { params: CellEditorParams<unknown>; t: Translate }) {
  const { column, row, value, initialText, commit, cancel, rowMode, autoFocus, draft: restored, onDraft, error, errorTick } = params;
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-opt-${i}`;
  const inputRef = useRef<HTMLInputElement | null>(null);
  const doneRef = useRef(false);
  const labels = useRef(new Map<unknown, string>());
  for (const o of column.options ?? []) labels.current.set(o.value, o.label);
  const labelOf = (v: unknown) => labels.current.get(v) ?? (v === null || v === undefined ? '' : String(v));

  const [selected, setSelected] = useState<unknown>(restored !== undefined ? restored : value);
  const [query, setQuery] = useState(() => (initialText !== null ? initialText : labelOf(restored !== undefined ? restored : value)));
  const [typed, setTyped] = useState(initialText !== null);
  const [open, setOpen] = useState(true);
  const [fetched, setFetched] = useState<SelectOption[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>(column.loadOptions ? 'loading' : 'idle');
  const [attempt, setAttempt] = useState(0);
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState<Place | null>(null);
  const seq = useRef(0);

  // The words typed so far narrow a fixed list. A fetched list is already narrowed by the server.
  const list = useMemo<SelectOption[]>(() => {
    if (column.loadOptions) return fetched;
    const all = column.options ?? [];
    const q = typed ? query.trim().toLowerCase() : '';
    return q ? all.filter((o) => o.label.toLowerCase().includes(q)) : all;
  }, [column.loadOptions, column.options, fetched, query, typed]);

  // Fetch options for what is typed, a moment after typing stops. A late answer to an old query is dropped.
  const lastQuery = useRef<string | null>(null);
  useEffect(() => {
    const load = column.loadOptions;
    if (!load) return;
    const mine = ++seq.current;
    setStatus('loading');
    const run = () => {
      Promise.resolve()
        .then(() => load(typed ? query : '', row))
        .then(
          (opts) => {
            if (mine !== seq.current) return;
            for (const o of opts) labels.current.set(o.value, o.label);
            setFetched(opts);
            setStatus('idle');
            setActive(typed && query.trim() ? 0 : opts.findIndex((o) => o.value === selected));
          },
          () => {
            if (mine === seq.current) setStatus('error');
          }
        );
    };
    // Typing waits for a pause. The first load and a retry go at once.
    const text = typed ? query : '';
    const timer = setTimeout(run, lastQuery.current === null || lastQuery.current === text ? 0 : DEBOUNCE_MS);
    lastQuery.current = text;
    return () => {
      clearTimeout(timer);
      // The counter is not a node: a late answer to this query must be dropped
      // eslint-disable-next-line react-hooks/exhaustive-deps
      seq.current++;
    };
    // `selected` only places the highlight when the list arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, typed, attempt, column.loadOptions, row]);

  useEffect(() => {
    if (!column.loadOptions) setActive(typed && query.trim() ? 0 : list.findIndex((o) => o.value === selected));
    // Only when the text or the choice changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, typed]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el || autoFocus === false) return;
    el.focus({ preventScroll: true });
    if (initialText === null) el.select();
  }, [initialText, autoFocus]);

  useEffect(() => {
    if (errorTick === undefined) return;
    doneRef.current = false;
    if (autoFocus !== false) inputRef.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorTick]);

  // Put the list under the cell, or over it when there is no room. It follows the cell as the grid scrolls.
  const reposition = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    const cell = input.closest('.cg-cell') ?? input;
    const rect = cell.getBoundingClientRect();
    const doc = document.documentElement;
    const below = window.innerHeight - rect.bottom;
    const flip = below < 180 && rect.top > below;
    const root = input.closest('.cg-root');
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
  }, []);
  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  useEffect(() => {
    if (active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, open]);

  const finish = (v: unknown, move: EditMove) => {
    if (rowMode) {
      commit(v, move);
      return;
    }
    if (doneRef.current) return;
    doneRef.current = true;
    commit(v, move);
  };

  const choose = (opt: SelectOption, move: EditMove) => {
    setSelected(opt.value);
    setQuery(opt.label);
    setTyped(false);
    setOpen(false);
    onDraft?.(opt.value);
    finish(opt.value, rowMode && move !== 'right' && move !== 'left' ? null : move);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const k = e.key;
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      if (list.length === 0) return;
      const step = k === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a < 0 ? (step > 0 ? 0 : list.length - 1) : (a + step + list.length) % list.length));
    } else if (k === 'Enter') {
      e.preventDefault();
      if (status === 'error') {
        setAttempt((n) => n + 1);
        return;
      }
      const opt = open ? list[active] : undefined;
      if (opt) choose(opt, e.shiftKey ? 'up' : 'down');
      else if (open && query.trim() === '' && typed) {
        setSelected(null);
        onDraft?.(null);
        finish(null, e.shiftKey ? 'up' : 'down');
      } else if (!open || !typed) finish(selected, e.shiftKey ? 'up' : 'down');
    } else if (k === 'Tab') {
      e.preventDefault();
      const move: EditMove = e.shiftKey ? 'left' : 'right';
      const opt = open && typed ? list[active] : undefined;
      if (opt) choose(opt, move);
      else finish(selected, move);
    } else if (k === 'Escape') {
      e.preventDefault();
      doneRef.current = true;
      cancel();
    }
  };

  const statusText =
    status === 'loading'
      ? t('searchLoading')
      : status === 'error'
        ? t('searchError')
        : list.length === 0
          ? t('searchEmpty')
          : t('searchResults', { count: list.length });

  return (
    <>
      <input
        ref={inputRef}
        className={`cg-cell-editor${error ? ' cg-cell-editor-invalid' : ''}`}
        type="text"
        role="combobox"
        aria-label={column.title}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 && active < list.length ? optionId(active) : undefined}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-status`}
        title={error}
        value={query}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => {
          setQuery(e.target.value);
          setTyped(true);
          setOpen(true);
        }}
        onBlur={(e) => {
          if (rowMode) return;
          if (params.cancelOnBlur?.() && e.currentTarget.ownerDocument.activeElement !== e.currentTarget) {
            doneRef.current = true;
            cancel();
            return;
          }
          finish(selected, null);
        }}
        onKeyDown={onKeyDown}
      />
      <span id={`${id}-status`} className="cg-sr-only" role="status">
        {open ? statusText : ''}
        {error ? ` ${error}` : ''}
      </span>
      {open &&
        place &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className={`cg-vars cg-portal ${place.theme}`}
            ref={(el) => {
              // Carries the grid's own variable overrides into the portal
              // Set through the style object, as a style attribute is blocked by a strict content security policy
              if (el && place.vars) el.style.cssText = place.vars;
            }}
            dir={place.dir}
          >
            <div
              className="cg-search-pop"
              style={{
                insetInlineStart: place.start,
                top: place.top,
                bottom: place.bottom,
                minWidth: place.minWidth,
                maxHeight: place.maxHeight,
              }}
              onMouseDown={(e) => e.preventDefault()}
            >
              {list.length > 0 && (
                <ul role="listbox" id={listId} aria-label={column.title} className="cg-search-list">
                  {list.map((o, i) => (
                    <li
                      key={String(o.value)}
                      id={optionId(i)}
                      role="option"
                      aria-selected={o.value === selected}
                      className={`cg-search-option${i === active ? ' cg-search-option-active' : ''}`}
                      onMouseMove={() => i !== active && setActive(i)}
                      onClick={() => choose(o, null)}
                    >
                      {o.label}
                    </li>
                  ))}
                </ul>
              )}
              {(status !== 'idle' || list.length === 0) && (
                <div className="cg-search-status" aria-hidden="true">
                  {status === 'loading' ? t('searchLoading') : status === 'error' ? t('searchError') : t('searchEmpty')}
                  {status === 'error' && (
                    <button type="button" className="cg-btn" tabIndex={-1} onClick={() => setAttempt((n) => n + 1)}>
                      {t('searchRetry')}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>,
          portalHost()
        )}
    </>
  );
}
