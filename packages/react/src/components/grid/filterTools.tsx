import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridEngine } from '@cobalt-grid/core';
import { canGroupColumn } from '@cobalt-grid/core/internal';
import {
  filterExpressionText,
  parseFilterExpression,
  suggestFilterExpression,
  type ExpressionSuggestion,
  type ExpressionToken,
} from '@cobalt-grid/core/internal/filter-expression';
import { useEngineState } from '../../hooks/useEngineState.js';
import { useValueStateLazy } from '../../hooks/useValueStateLazy.js';
import { replace, revive, type StateStorage } from '../../hooks/usePersistedState.js';
import { ClearButton } from './ClearButton.js';
import { filterSummary } from './filterOps.js';
import { Icon } from './icons.js';
import { createTranslator, useLocaleText, type LocalePack, type LocaleCode, type Translate } from './locale.js';
import { FilterPanel } from './Menus.js';

// ==================== SAVED FILTERS ====================

/** The filters of a grid under a name the user chose. See `SavedFilters`. */
export interface SavedFilter {
  name: string;
  /** The column filters */
  filters: ColumnFilter[];
  /** The compound filter, or null for none */
  compoundFilter: CompoundFilter | null;
  /** The quick search text */
  quickSearch: string;
}

/** Where saved filters live. With none of these they are kept in memory for as long as the component is drawn. */
export interface SavedFiltersOptions {
  /** A storage key. The list is read from it when the component draws, and written to it on every change. */
  storageKey?: string;
  /** Where `storageKey` is kept. Default `window.localStorage`. */
  storage?: StateStorage;
  /** The list, for a parent that keeps it. With it the component shows this list and asks for changes through `onChange`. */
  value?: SavedFilter[];
  /** Called with the new list after a save, rename or delete. */
  onChange?: (list: SavedFilter[]) => void;
}

const isSaved = (v: unknown): v is SavedFilter =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as SavedFilter).name === 'string' &&
  Array.isArray((v as SavedFilter).filters);

function storeOf(storage: StateStorage | undefined): StateStorage | null {
  if (storage) return storage;
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Reading it can throw when the browser blocks storage
    return null;
  }
}

function readStored(key: string | undefined, storage: StateStorage | undefined): SavedFilter[] {
  const store = key ? storeOf(storage) : null;
  if (!key || !store) return [];
  try {
    const list: unknown = JSON.parse(store.getItem(key) ?? '[]', revive);
    return Array.isArray(list)
      ? list.filter(isSaved).map((f) => ({ ...f, compoundFilter: f.compoundFilter ?? null, quickSearch: f.quickSearch ?? '' }))
      : [];
  } catch {
    return [];
  }
}

/** The filters the engine holds now, as a saved filter. */
export function captureFilters<T>(engine: GridEngine<T>, name: string): SavedFilter {
  const s = engine.serializeState();
  return { name, filters: s.filters ?? [], compoundFilter: s.compoundFilter ?? null, quickSearch: s.quickSearch ?? '' };
}

/** Sets the engine's filters to a saved filter. */
export function applySavedFilter<T>(engine: GridEngine<T>, saved: SavedFilter): void {
  engine.restoreState({ filters: saved.filters, compoundFilter: saved.compoundFilter, quickSearch: saved.quickSearch });
}

const sameFilters = (a: SavedFilter, b: SavedFilter) =>
  JSON.stringify([a.filters, a.compoundFilter, a.quickSearch]) === JSON.stringify([b.filters, b.compoundFilter, b.quickSearch]);
/** A list a parent passes inline is the same list while its content is */
const sameList = (a: SavedFilter[], b: SavedFilter[]) => a === b || JSON.stringify(a, replace) === JSON.stringify(b, replace);
const isEmptyFilters = (f: SavedFilter) => f.filters.length === 0 && !f.compoundFilter && f.quickSearch === '';
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export interface SavedFiltersProps<T> extends SavedFiltersOptions {
  engine: GridEngine<T>;
  localeText?: LocalePack | LocaleCode;
  className?: string;
}

/**
 * Names the grid's current filters, lists them, and applies, renames or deletes one. A filter is the
 * column filters, the compound filter and the quick search. Saving under a name already in the list
 * replaces it.
 */
export function SavedFilters<T>({ engine, localeText, className, storageKey, storage, value, onChange }: SavedFiltersProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const state = useEngineState(engine);
  const [initial] = useState(() => readStored(storageKey, storage));
  const [list, setOwn] = useValueStateLazy<SavedFilter[]>(value, initial, value !== undefined && onChange !== undefined, sameList);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const id = useId();

  const commit = (next: SavedFilter[]) => {
    setOwn(next);
    if (value === undefined) {
      const store = storageKey ? storeOf(storage) : null;
      if (storageKey && store) {
        try {
          store.setItem(storageKey, JSON.stringify(next, replace));
        } catch {
          // Storage is full or off. The list still works for this session.
        }
      }
    }
    onChange?.(next);
  };

  // Read again when the key changes
  const firstKey = useRef(storageKey);
  useEffect(() => {
    if (firstKey.current === storageKey) return;
    firstKey.current = storageKey;
    setOwn(readStored(storageKey, storage));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  // `state` is read so the saved form follows the engine
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => captureFilters(engine, ''), [engine, state.filters, state.compoundFilter, state.quickSearch]);
  const trimmed = name.trim();
  const save = () => {
    if (!trimmed || isEmptyFilters(now)) return;
    const entry = { ...now, name: trimmed };
    const at = list.findIndex((f) => sameName(f.name, trimmed));
    commit(at === -1 ? [...list, entry] : list.map((f, i) => (i === at ? entry : f)));
    setName('');
  };
  const rename = (i: number) => {
    const next = draft.trim();
    setRenaming(null);
    if (!next || (sameName(next, list[i].name) && next === list[i].name)) return;
    if (list.some((f, j) => j !== i && sameName(f.name, next))) return;
    commit(list.map((f, j) => (j === i ? { ...f, name: next } : f)));
  };

  return (
    <section className={`cg-saved-filters${className ? ` ${className}` : ''}`} aria-labelledby={`${id}-title`}>
      <h3 className="cg-saved-title" id={`${id}-title`}>
        {t('savedFilters')}
      </h3>
      {list.length === 0 ? (
        <div className="cg-filter-note">{t('savedFilterNone')}</div>
      ) : (
        <ul className="cg-saved-list">
          {list.map((f, i) => (
            <li key={f.name} className="cg-saved-item">
              {renaming === i ? (
                <>
                  <input
                    className="cg-input"
                    autoFocus
                    value={draft}
                    aria-label={t('savedFilterRename', { name: f.name })}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') rename(i);
                      else if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                  <button type="button" className="cg-btn cg-btn-ghost" aria-label={t('savedFilterRenameDone')} onClick={() => rename(i)}>
                    ✓
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="cg-saved-name"
                    aria-pressed={sameFilters(f, now)}
                    title={t('savedFilterApply', { name: f.name })}
                    aria-label={t('savedFilterApply', { name: f.name })}
                    onClick={() => applySavedFilter(engine, f)}
                  >
                    {f.name}
                  </button>
                  <button
                    type="button"
                    className="cg-btn cg-btn-ghost"
                    aria-label={t('savedFilterRename', { name: f.name })}
                    title={t('savedFilterRename', { name: f.name })}
                    onClick={() => {
                      setDraft(f.name);
                      setRenaming(i);
                    }}
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="cg-btn cg-btn-ghost"
                    aria-label={t('savedFilterDelete', { name: f.name })}
                    title={t('savedFilterDelete', { name: f.name })}
                    onClick={() => commit(list.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="cg-saved-add">
        <input
          className="cg-input"
          value={name}
          placeholder={t('savedFilterName')}
          aria-label={t('savedFilterName')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') save();
          }}
        />
        <button type="button" className="cg-btn" disabled={!trimmed || isEmptyFilters(now)} onClick={save}>
          {t('savedFilterSave')}
        </button>
      </div>
    </section>
  );
}

// ==================== FILTER EXPRESSION ====================

export interface FilterExpressionBoxProps<T> {
  /** The engine whose compound filter is typed. */
  engine: GridEngine<T>;
  /** Words for the labels, as the grid's `localeText`. */
  localeText?: LocalePack | LocaleCode;
  className?: string;
}

function Highlighted({ text, tokens }: { text: string; tokens: ExpressionToken[] }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const tk of tokens) {
    if (tk.start < at) continue;
    if (tk.start > at) out.push(text.slice(at, tk.start));
    out.push(
      <span key={tk.start} className={`cg-expr-${tk.kind}`}>
        {text.slice(tk.start, tk.end)}
      </span>
    );
    at = tk.end;
  }
  out.push(text.slice(at));
  // A trailing space would collapse, so the mirror keeps the width the input has
  return <>{out}{'​'}</>;
}

/**
 * A box for the compound filter as one line, such as `[Price] > 100 AND [Region] = "EMEA"`. It names
 * columns in square brackets, takes `AND`, `OR` and brackets, and suggests columns, conditions and
 * values as you type. A line that reads is applied after a short pause and one that does not is
 * underlined and explained, and leaves the filter as it was.
 */
export function FilterExpressionBox<T>({ engine, localeText, className }: FilterExpressionBoxProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const state = useEngineState(engine);
  const id = useId();
  const input = useRef<HTMLInputElement | null>(null);
  const mirror = useRef<HTMLDivElement | null>(null);
  const applied = useRef<CompoundFilter | null>(state.compoundFilter);
  const dirty = useRef(false);
  const caretAfter = useRef<number | null>(null);
  const textOf = (f: CompoundFilter | null) => filterExpressionText(f, state.columns);
  const [text, setText] = useState(() => textOf(state.compoundFilter) ?? '');
  const [unsupported, setUnsupported] = useState(() => textOf(state.compoundFilter) === null);
  const [caret, setCaret] = useState(0);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const parsed = useMemo(() => parseFilterExpression(text, state.columns), [text, state.columns]);

  // A filter set from elsewhere shows here as text
  useEffect(() => {
    if (dirty.current || state.compoundFilter === applied.current) return;
    applied.current = state.compoundFilter;
    const printed = textOf(state.compoundFilter);
    setText(printed ?? '');
    setUnsupported(printed === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.compoundFilter]);

  // Apply after a short pause once a line that reads was typed
  useEffect(() => {
    if (!dirty.current) return;
    const handle = setTimeout(() => {
      if (parsed.errors.length > 0) return;
      dirty.current = false;
      applied.current = parsed.filter;
      setUnsupported(false);
      engine.setCompoundFilter(parsed.filter);
    }, 250);
    return () => clearTimeout(handle);
  }, [parsed, engine]);

  useLayoutEffect(() => {
    if (caretAfter.current === null || !input.current) return;
    input.current.setSelectionRange(caretAfter.current, caretAfter.current);
    caretAfter.current = null;
  });

  const suggestions = useMemo(
    () =>
      open
        ? suggestFilterExpression(text, caret, state.columns, (col: ColumnDef<T>) => engine.getDistinctValues(col.key, 60))
        : { from: caret, to: caret, items: [] as ExpressionSuggestion[] },
    [open, text, caret, state.columns, engine]
  );
  const items = suggestions.items;
  const showList = open && items.length > 0;

  const syncScroll = () => {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft;
  };
  const track = () => {
    if (input.current) setCaret(input.current.selectionStart ?? 0);
    syncScroll();
  };
  const accept = (item: ExpressionSuggestion) => {
    const insert = `${item.insert} `;
    const next = text.slice(0, suggestions.from) + insert + text.slice(suggestions.to);
    dirty.current = true;
    caretAfter.current = suggestions.from + insert.length;
    setText(next);
    setCaret(suggestions.from + insert.length);
    setActive(0);
  };

  const error = parsed.errors[0];
  const listId = `${id}-list`;
  return (
    <div className={`cg-expr${className ? ` ${className}` : ''}`}>
      <label className="cg-expr-label" htmlFor={`${id}-input`}>
        {t('expressionLabel')}
      </label>
      <span className="cg-clearable cg-expr-field">
        <div ref={mirror} className="cg-expr-mirror" aria-hidden="true">
          <Highlighted text={text} tokens={parsed.tokens} />
        </div>
        <input
          ref={input}
          id={`${id}-input`}
          className={`cg-input cg-expr-input${error ? ' cg-expr-invalid' : ''}`}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList ? `${id}-opt-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-note`}
          spellCheck={false}
          autoComplete="off"
          value={text}
          placeholder={t('expressionPlaceholder')}
          onChange={(e) => {
            dirty.current = true;
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setOpen(true);
            setActive(0);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onSelect={track}
          onKeyUp={track}
          onScroll={syncScroll}
          onKeyDown={(e) => {
            if (!showList) {
              if (e.key === 'ArrowDown' && !open) setOpen(true);
              return;
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => (a + 1) % items.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => (a - 1 + items.length) % items.length);
            } else if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              accept(items[Math.min(active, items.length - 1)]);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setOpen(false);
            }
          }}
        />
        <ClearButton
          show={text !== ''}
          t={t}
          onClear={() => {
            dirty.current = true;
            setText('');
            input.current?.focus();
          }}
        />
        {showList && (
          <ul id={listId} className="cg-expr-list" role="listbox" aria-label={t('expressionSuggestions')}>
            {items.map((item, i) => (
              <li
                key={`${item.kind}:${item.insert}`}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                className={`cg-expr-option cg-expr-option-${item.kind}${i === active ? ' cg-expr-option-active' : ''}`}
                onMouseDown={(e) => {
                  // Keeps the focus in the box
                  e.preventDefault();
                  accept(item);
                }}
              >
                {item.label}
              </li>
            ))}
          </ul>
        )}
      </span>
      <div id={`${id}-note`} className="cg-filter-note cg-expr-note" aria-live="polite">
        {error ? <span className="cg-expr-error">{error.message}</span> : unsupported ? t('expressionUnsupported') : null}
      </div>
    </div>
  );
}

// ==================== PILLS ====================

export interface FilterPillsProps<T> {
  /** The engine whose filters, grouping and columns are shown. */
  engine: GridEngine<T>;
  /** Words for the labels, as the grid's `localeText`. */
  localeText?: LocalePack | LocaleCode;
  /** BCP 47 locale for numbers and dates in the filter editor. */
  locale?: string;
  /** Which rows of pills to show, in order. Default all three. */
  sections?: Array<'filters' | 'groups' | 'columns'>;
  className?: string;
}

type Editing =
  | { kind: 'filter'; colKey: string }
  | { kind: 'group'; index: number }
  | { kind: 'expression' }
  | { kind: 'search' };

const ALL_SECTIONS: Array<'filters' | 'groups' | 'columns'> = ['filters', 'groups', 'columns'];

/**
 * A bar of pills for what is applied to the grid: each filter, each grouped column and each shown
 * column. A pill's label opens an editor under the bar, and its x removes it. Group pills drag into a
 * new order, or move with Alt and the left and right arrows. Every control is a button in the tab order.
 */
export function FilterPills<T>({ engine, localeText, locale, sections = ALL_SECTIONS, className }: FilterPillsProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const state = useEngineState(engine);
  const id = useId();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [announce, setAnnounce] = useState('');
  const dragFrom = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const colDrag = useRef<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const bar = useRef<HTMLDivElement | null>(null);

  const byKey = useMemo(() => new Map(state.columns.map((c) => [c.key, c] as const)), [state.columns]);
  const grouped = state.grouping.columns;
  const filterKeys = useMemo(() => {
    const keys: string[] = [];
    for (const f of state.filters) if (!keys.includes(f.colKey)) keys.push(f.colKey);
    return keys;
  }, [state.filters]);
  const compoundText = state.compoundFilter && state.compoundFilter.conditions.length > 0 ? filterExpressionText(state.compoundFilter, state.columns) : '';
  const shown = state.visibleColumns.filter((c) => c.dataType !== 'actions');
  const hidden = state.columns.filter((c) => state.hiddenColumns.has(c.key) && c.dataType !== 'actions');
  const addable = state.columns.filter((c) => !grouped.includes(c.key) && canGroupColumn(c));

  // The editor takes the focus when it opens
  const editingId = editing ? JSON.stringify(editing) : '';
  useEffect(() => {
    if (editingId) body.current?.querySelector<HTMLElement>('input, select, button')?.focus();
  }, [editingId]);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= grouped.length || from === to) return;
    const next = [...grouped];
    const [one] = next.splice(from, 1);
    next.splice(to, 0, one);
    engine.setGrouping({ columns: next });
    setAnnounce(t('pillMoved', { name: byKey.get(one)?.title ?? one, n: to + 1 }));
  };

  /** Moves a shown column to the place of another, as its header does. The pill shows where it went. */
  const moveColumn = (from: string, to: string) => {
    if (from === to) return false;
    const side = shown.findIndex((c) => c.key === from) < shown.findIndex((c) => c.key === to) ? 'after' : 'before';
    if (!engine.canMoveColumn(from, to, side)) return false;
    engine.moveColumn(from, to, side);
    const n = engine.getState().visibleColumns.filter((c) => c.dataType !== 'actions').findIndex((c) => c.key === from) + 1;
    setAnnounce(t('pillMoved', { name: byKey.get(from)?.title ?? from, n }));
    return true;
  };

  const edit = (e: Editing) => setEditing((now) => (now && JSON.stringify(now) === JSON.stringify(e) ? null : e));
  const isEditing = (e: Editing) => editing !== null && JSON.stringify(editing) === JSON.stringify(e);

  const pill = (key: string, label: string, opts: { onEdit: () => void; onRemove: () => void; removeLabel: string; editing: boolean; extra?: React.HTMLAttributes<HTMLSpanElement> & { 'data-group-pill'?: string; 'data-column-pill'?: string }; labelProps?: React.ButtonHTMLAttributes<HTMLButtonElement> }) => (
    <span key={key} className={`cg-chip cg-pill${opts.editing ? ' cg-pill-editing' : ''}`} {...opts.extra}>
      <button
        type="button"
        className="cg-pill-label"
        aria-expanded={opts.editing}
        aria-label={t('pillEdit', { name: label })}
        onClick={opts.onEdit}
        {...opts.labelProps}
      >
        {label}
      </button>
      <button type="button" className="cg-chip-remove" aria-label={opts.removeLabel} title={opts.removeLabel} onClick={opts.onRemove}>
        <Icon name="close" size={10} />
      </button>
    </span>
  );

  const filterRow = (
    <div key="filters" className="cg-pill-row" role="group" aria-label={t('pillsFilters')}>
      <span className="cg-pill-title cg-muted">{t('pillsFilters')}</span>
      {state.quickSearch !== '' &&
        pill('search', t('pillSearch', { text: state.quickSearch }), {
          onEdit: () => edit({ kind: 'search' }),
          onRemove: () => engine.setQuickSearch(''),
          removeLabel: t('pillRemove', { name: t('pillSearch', { text: state.quickSearch }) }),
          editing: isEditing({ kind: 'search' }),
        })}
      {filterKeys.map((key) => {
        const col = byKey.get(key);
        const mine = state.filters.filter((f) => f.colKey === key);
        const label = `${col?.title ?? key}: ${col ? filterSummary(mine, col) : ''}`;
        return pill(`f:${key}`, label, {
          onEdit: () => edit({ kind: 'filter', colKey: key }),
          onRemove: () => engine.setColumnFilter(null, key),
          removeLabel: t('pillRemove', { name: label }),
          editing: isEditing({ kind: 'filter', colKey: key }),
        });
      })}
      {state.compoundFilter &&
        state.compoundFilter.conditions.length > 0 &&
        pill('expression', compoundText ? `${t('pillExpression')}: ${compoundText}` : t('pillExpression'), {
          onEdit: () => edit({ kind: 'expression' }),
          onRemove: () => engine.setCompoundFilter(null),
          removeLabel: t('pillRemove', { name: t('pillExpression') }),
          editing: isEditing({ kind: 'expression' }),
        })}
      {state.filters.length === 0 && !state.compoundFilter && state.quickSearch === '' && <span className="cg-muted cg-pill-empty">{t('filtersPanelNone')}</span>}
    </div>
  );

  const groupRow = (
    <div key="groups" className="cg-pill-row" role="group" aria-label={t('pillsGroups')}>
      <span className="cg-pill-title cg-muted">{t('pillsGroups')}</span>
      {grouped.map((key, i) => {
        const title = byKey.get(key)?.title ?? key;
        return pill(`g:${key}`, title, {
          onEdit: () => edit({ kind: 'group', index: i }),
          onRemove: () => engine.setGrouping({ columns: grouped.filter((k) => k !== key) }),
          removeLabel: `${t('ungroup')}: ${title}`,
          editing: isEditing({ kind: 'group', index: i }),
          extra: {
            draggable: true,
            'data-group-pill': '',
            className: `cg-chip cg-pill${over === i ? ' cg-pill-over' : ''}${isEditing({ kind: 'group', index: i }) ? ' cg-pill-editing' : ''}`,
            onDragStart: (e) => {
              dragFrom.current = i;
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', key);
            },
            onDragOver: (e) => {
              if (dragFrom.current === null) return;
              e.preventDefault();
              if (over !== i) setOver(i);
            },
            onDragLeave: () => setOver(null),
            onDrop: (e) => {
              e.preventDefault();
              const from = dragFrom.current;
              dragFrom.current = null;
              setOver(null);
              if (from !== null) move(from, i);
            },
            onDragEnd: () => {
              dragFrom.current = null;
              setOver(null);
            },
          },
          labelProps: {
            title: t('pillMoveHint'),
            onKeyDown: (e) => {
              if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
              e.preventDefault();
              // The arrows follow the reading direction
              const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
              const step = (e.key === 'ArrowRight') !== rtl ? 1 : -1;
              move(i, i + step);
              // The pill is drawn again in its new place, so the focus follows it
              const to = i + step;
              if (to >= 0 && to < grouped.length) {
                requestAnimationFrame(() => bar.current?.querySelectorAll<HTMLElement>('[data-group-pill] .cg-pill-label')[to]?.focus());
              }
            },
          },
        });
      })}
      {addable.length > 0 && (
        <select
          className="cg-input cg-pill-add"
          aria-label={t('groupsAddColumn')}
          value=""
          onChange={(e) => {
            if (e.target.value) engine.setGrouping({ columns: [...grouped, e.target.value] });
          }}
        >
          <option value="">{t('groupsAddColumn')}</option>
          {addable.map((c) => (
            <option key={c.key} value={c.key}>
              {c.title}
            </option>
          ))}
        </select>
      )}
    </div>
  );

  const columnRow = (
    <div key="columns" className="cg-pill-row" role="group" aria-label={t('pillsColumns')}>
      <span className="cg-pill-title cg-muted">{t('pillsColumns')}</span>
      {shown.map((col, i) =>
        pill(`c:${col.key}`, col.title, {
          onEdit: () => edit({ kind: 'filter', colKey: col.key }),
          onRemove: () => engine.setColumnHidden(col.key, true),
          removeLabel: t('pillHide', { name: col.title }),
          editing: isEditing({ kind: 'filter', colKey: col.key }) && !filterKeys.includes(col.key),
          extra: {
            draggable: col.reorderable !== false && !col.lockPosition,
            'data-column-pill': '',
            className: `cg-chip cg-pill${overCol === col.key ? ' cg-pill-over' : ''}${isEditing({ kind: 'filter', colKey: col.key }) && !filterKeys.includes(col.key) ? ' cg-pill-editing' : ''}`,
            onDragStart: (e) => {
              colDrag.current = col.key;
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', col.key);
            },
            onDragOver: (e) => {
              if (colDrag.current === null) return;
              e.preventDefault();
              if (overCol !== col.key) setOverCol(col.key);
            },
            onDragLeave: () => setOverCol(null),
            onDrop: (e) => {
              e.preventDefault();
              const from = colDrag.current;
              colDrag.current = null;
              setOverCol(null);
              if (from !== null) moveColumn(from, col.key);
            },
            onDragEnd: () => {
              colDrag.current = null;
              setOverCol(null);
            },
          },
          labelProps: {
            title: t('pillMoveColumnHint'),
            onKeyDown: (e) => {
              if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
              e.preventDefault();
              // The arrows follow the reading direction
              const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
              const target = shown[i + ((e.key === 'ArrowRight') !== rtl ? 1 : -1)];
              if (target && moveColumn(col.key, target.key)) {
                // The pill is drawn again in its new place, so the focus follows it
                requestAnimationFrame(() => {
                  const pills = Array.from(bar.current?.querySelectorAll<HTMLElement>('[data-column-pill] .cg-pill-label') ?? []);
                  pills.find((el) => el.getAttribute('aria-label') === t('pillEdit', { name: col.title }))?.focus();
                });
              }
            },
          },
        })
      )}
      {hidden.length > 0 && (
        <select
          className="cg-input cg-pill-add"
          aria-label={t('pillAddColumn')}
          value=""
          onChange={(e) => {
            if (e.target.value) engine.setColumnHidden(e.target.value, false);
          }}
        >
          <option value="">{t('pillAddColumn')}</option>
          {hidden.map((c) => (
            <option key={c.key} value={c.key}>
              {c.title}
            </option>
          ))}
        </select>
      )}
    </div>
  );

  const rows = { filters: filterRow, groups: groupRow, columns: columnRow };
  const editCol = editing?.kind === 'filter' ? byKey.get(editing.colKey) : undefined;
  return (
    <div ref={bar} className={`cg-pill-bar${className ? ` ${className}` : ''}`} role="region" aria-label={t('pillBarLabel')}>
      {sections.map((s) => rows[s])}
      {editing && (
        <div
          ref={body}
          id={`${id}-editor`}
          className="cg-pill-editor"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setEditing(null);
            }
          }}
        >
          <div className="cg-pill-editor-head">
            <button type="button" className="cg-btn cg-btn-ghost" onClick={() => setEditing(null)}>
              {t('pillClose')}
            </button>
          </div>
          {editing.kind === 'filter' && editCol && <FilterEditor column={editCol} engine={engine} locale={locale} t={t} close={() => setEditing(null)} />}
          {editing.kind === 'expression' && <FilterExpressionBox engine={engine} localeText={localeText} />}
          {editing.kind === 'search' && (
            <input
              className="cg-input"
              value={state.quickSearch}
              aria-label={t('searchPlaceholder')}
              onChange={(e) => engine.setQuickSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setEditing(null);
              }}
            />
          )}
          {editing.kind === 'group' && (
            <select
              className="cg-input"
              aria-label={t('pillColumn')}
              value={grouped[editing.index] ?? ''}
              onChange={(e) => {
                const next = [...grouped];
                next[editing.index] = e.target.value;
                engine.setGrouping({ columns: next });
              }}
            >
              {[...(byKey.get(grouped[editing.index]) ? [byKey.get(grouped[editing.index])!] : []), ...addable].map((c) => (
                <option key={c.key} value={c.key}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="cg-sr-only" role="status" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}

function FilterEditor<T>({ column, engine, locale, t, close }: { column: ColumnDef<T>; engine: GridEngine<T>; locale?: string; t: Translate; close: () => void }) {
  const state = useEngineState(engine);
  return <FilterPanel column={column} engine={engine} state={state} t={t} locale={locale} onClose={close} />;
}
