import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  filterValueKey, formatCellValue,
  type ColumnDef,
  type ColumnFilter,
  type FilterOperator,
  type GridEngine,
  type GridRow,
  type GridState,
  type PinPosition,
} from '@cobalt-grid/core';
import { Icon, type IconName } from './icons.js';
import { resolveFilterType } from './layout.js';
import { filterProblemText } from './filterProblem.js';
import { DateTimeBox } from './DateTimeBox.js';
import { percentBoxText, percentFilterValue } from './percent.js';
import type { LocaleKey, Translate } from './locale.js';

// ==================== POPOVER ====================

export interface PopoverProps {
  x: number;
  y: number;
  onClose: () => void;
  /** Classes that carry the theme variables into the portal */
  themeClass: string;
  themeStyle?: React.CSSProperties;
  className?: string;
  /**
   * Anchor the popover's end edge at `x` instead of its start edge. The start edge
   * is on the left in left-to-right and on the right in right-to-left.
   */
  alignRight?: boolean;
  /** Direction of the grid that opened the popover */
  dir?: 'ltr' | 'rtl';
  children: React.ReactNode;
  label?: string;
  /** Called on close when focus should go back to the grid. A focused toolbar button is preferred. */
  returnFocus?: () => void;
}

/**
 * Floating panel rendered in a portal so it is never clipped by the grid and
 * is immune to ancestor transforms or filters. Closes on outside press and Escape.
 */
export const Popover: React.FC<PopoverProps> = ({
  x,
  y,
  onClose,
  themeClass,
  themeStyle,
  className,
  alignRight,
  dir = 'ltr',
  children,
  label,
  returnFocus,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const returnFocusRef = useRef(returnFocus);
  returnFocusRef.current = returnFocus;
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: x,
    top: y,
    ready: false,
  });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 8;
    const rightEdge = dir === 'rtl' ? !alignRight : Boolean(alignRight);
    let left = rightEdge ? x - rect.width : x;
    let top = y;
    if (left + rect.width > window.innerWidth - margin) left = window.innerWidth - rect.width - margin;
    if (top + rect.height > window.innerHeight - margin) top = window.innerHeight - rect.height - margin;
    setPos({ left: Math.max(margin, left), top: Math.max(margin, top), ready: true });
  }, [x, y, alignRight, dir]);

  // Remember what had focus, and give it back on close unless focus has moved on to something else.
  useLayoutEffect(() => {
    const el = ref.current;
    const active = document.activeElement;
    const opener =
      active instanceof HTMLElement && el && !el.contains(active) && active.classList.contains('cg-btn')
        ? active
        : null;
    return () => {
      const now = document.activeElement;
      if (now && now !== document.body && !(el && el.contains(now))) return;
      if (opener && opener.isConnected) opener.focus({ preventScroll: true });
      else returnFocusRef.current?.();
    };
  }, []);

  // Move focus in once the popover is visible. A hidden element cannot take focus.
  useEffect(() => {
    const el = ref.current;
    if (!pos.ready || !el || el.contains(document.activeElement)) return;
    const target =
      el.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)') ??
      el.querySelector<HTMLElement>('input:not([type="checkbox"]):not(:disabled), select:not(:disabled)') ??
      el.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)');
    target?.focus({ preventScroll: true });
  }, [pos.ready]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className={`cg-vars cg-portal ${themeClass}`} style={themeStyle} dir={dir}>
      <div
        ref={ref}
        role="dialog"
        aria-label={label}
        className={`cg-popover${className ? ` ${className}` : ''}`}
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
        onContextMenu={(e) => e.preventDefault()}
      >
        {children}
      </div>
    </div>,
    document.body
  );
};

// ==================== MENU LIST ====================

export type MenuEntry =
  | {
      kind?: 'item';
      label: string;
      icon?: IconName;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      danger?: boolean;
      onSelect: () => void;
    }
  | { kind: 'separator' };

export const MenuList: React.FC<{
  items: MenuEntry[];
  onDone: () => void;
  /** Let Shift+Tab leave the list, for a menu that has controls before it */
  allowShiftTab?: boolean;
}> = ({ items, onDone, allowShiftTab }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const typed = useRef({ text: '', at: 0 });

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Tab') {
      if (e.shiftKey && allowShiftTab) return;
      e.preventDefault();
      onDone();
      return;
    }
    const typeAhead = e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!typeAhead && e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const buttons = Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
    );
    if (buttons.length === 0) return;
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (typeAhead) {
      const now = Date.now();
      const buf = typed.current;
      buf.text = now - buf.at > 600 ? e.key.toLowerCase() : buf.text + e.key.toLowerCase();
      buf.at = now;
      // A repeated single letter cycles, a longer prefix searches from the current item
      const from = buf.text.length === 1 ? idx + 1 : idx;
      for (let n = 0; n < buttons.length; n++) {
        const b = buttons[(from + n) % buttons.length];
        if (b.textContent?.trim().toLowerCase().startsWith(buf.text)) {
          b.focus();
          return;
        }
      }
      return;
    }
    let next: number;
    if (e.key === 'ArrowDown') next = (idx + 1) % buttons.length;
    else if (e.key === 'ArrowUp') next = (idx - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else next = buttons.length - 1;
    buttons[next].focus();
  };

  return (
    <div className="cg-menu" role="menu" ref={ref} onKeyDown={onKeyDown}>
      {items.map((item, i) =>
        item.kind === 'separator' ? (
          <div key={`sep-${i}`} className="cg-menu-sep" role="separator" />
        ) : (
          <button
            key={`${item.label}-${i}`}
            type="button"
            role="menuitem"
            className={`cg-menu-item${item.danger ? ' cg-menu-item-danger' : ''}`}
            disabled={item.disabled}
            onClick={() => {
              item.onSelect();
              onDone();
            }}
          >
            <span className="cg-menu-icon">
              {item.checked ? <Icon name="check" /> : item.icon ? <Icon name={item.icon} /> : null}
            </span>
            <span className="cg-menu-label">{item.label}</span>
            {item.shortcut && <span className="cg-menu-shortcut">{item.shortcut}</span>}
          </button>
        )
      )}
    </div>
  );
};

// ==================== FILTER PANEL ====================

const TEXT_OPS: Array<[FilterOperator, LocaleKey]> = [
  ['contains', 'opContains'],
  ['notContains', 'opNotContains'],
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['startsWith', 'opStartsWith'],
  ['endsWith', 'opEndsWith'],
  ['regex', 'opRegex'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
const NUMBER_OPS: Array<[FilterOperator, LocaleKey]> = [
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['gt', 'opGt'],
  ['gte', 'opGte'],
  ['lt', 'opLt'],
  ['lte', 'opLte'],
  ['between', 'opBetween'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
const DATE_OPS: Array<[FilterOperator, LocaleKey]> = [
  ['equals', 'opEquals'],
  ['lt', 'opBefore'],
  ['gt', 'opAfter'],
  ['between', 'opBetween'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];

const STUB_ROW = { id: '', data: {} };
const MAX_SET_VALUES = 400;

export interface FilterPanelProps<T> {
  column: ColumnDef<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
  locale?: string;
}

function valueLabel<T>(col: ColumnDef<T>, value: unknown, t: Translate): string {
  if (value === null || value === undefined || value === '') return t('blanks');
  const opt = col.options?.find((o) => o.value === value);
  if (opt) return opt.label;
  if (col.valueFormatter) return String(value);
  return formatCellValue(value, STUB_ROW as unknown as GridRow<T>, col);
}

/** Values a set filter reads from the data. */
const DISTINCT_LIMIT = 5000;

export function FilterPanel<T>({ column, engine, state, t, locale }: FilterPanelProps<T>) {
  const type = resolveFilterType(column);
  const existing = state.filters.find((f) => f.colKey === column.key);
  const serverSide = state.serverSide.enabled;

  const distinct = useMemo<unknown[]>(() => {
    if (serverSide) return column.options ? column.options.map((o) => o.value) : [];
    return engine.getDistinctValues(column.key, DISTINCT_LIMIT);
    // dataVersion keeps the list fresh while the panel is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, column, serverSide, state.dataVersion]);

  const canUseValues = distinct.length > 0 && column.dataType !== 'sparkline';
  const existingIsSet = existing?.operator === 'in' || existing?.operator === 'notIn';
  const [mode, setMode] = useState<'values' | 'condition'>(() =>
    canUseValues && (existingIsSet || (type === 'set' && !existing)) ? 'values' : 'condition'
  );

  const ops = type === 'number' ? NUMBER_OPS : type === 'date' ? DATE_OPS : TEXT_OPS;
  const [op, setOp] = useState<FilterOperator>(() =>
    existing && !existingIsSet ? existing.operator : ops[0][0]
  );
  // A percent filter stores a ratio and the boxes show a percentage
  const isPercent = column.dataType === 'percent' && type === 'number';
  const boxText = (x: unknown) => (isPercent && typeof x === 'number' ? percentBoxText(x) : String(x));
  const [v1, setV1] = useState(() =>
    existing && !existingIsSet && existing.value != null ? boxText(existing.value) : ''
  );
  const [v2, setV2] = useState(() =>
    existing && !existingIsSet && existing.valueTo != null ? boxText(existing.valueTo) : ''
  );
  const [search, setSearch] = useState('');
  const dirtyRef = useRef(false);

  // Debounced apply for condition mode
  useEffect(() => {
    if (!dirtyRef.current || mode !== 'condition') return;
    const handle = setTimeout(() => {
      const valueless = op === 'isEmpty' || op === 'isNotEmpty';
      const incomplete = valueless ? false : op === 'between' ? v1 === '' || v2 === '' : v1 === '';
      if (incomplete) {
        engine.setColumnFilter(null, column.key);
      } else {
        const filter: ColumnFilter = { colKey: column.key, operator: op };
        const stored = (x: string) => (isPercent ? percentFilterValue(x, undefined) : x);
        if (!valueless) filter.value = stored(v1);
        if (op === 'between') filter.valueTo = stored(v2);
        engine.setColumnFilter(filter);
      }
    }, 160);
    return () => clearTimeout(handle);
  }, [op, v1, v2, mode, engine, column.key, isPercent]);

  const selected = useMemo<Set<unknown> | null>(() => {
    if (!existing || !existingIsSet) return null;
    const list = Array.isArray(existing.value) ? existing.value : [existing.value];
    // By key and not identity, so a date matches after a data refresh or a saved state
    const keys = new Set(list.map((v) => filterValueKey(v, column)));
    const chosen = existing.operator === 'in';
    return new Set(distinct.filter((v) => keys.has(filterValueKey(v, column)) === chosen));
  }, [existing, existingIsSet, distinct, column]);

  const isChecked = (v: unknown) => (selected ? selected.has(v) : true);

  const applySet = (next: Set<unknown>) => {
    if (next.size >= distinct.length) engine.setColumnFilter(null, column.key);
    else if (distinct.length >= DISTINCT_LIMIT && next.size > distinct.length / 2) {
      // The list was cut short, so name what is left out. Naming what is kept would drop rows never listed.
      engine.setColumnFilter({ colKey: column.key, operator: 'notIn', value: distinct.filter((v) => !next.has(v)) });
    } else engine.setColumnFilter({ colKey: column.key, operator: 'in', value: Array.from(next) });
  };

  const needle = search.trim().toLowerCase();
  const matching = useMemo(
    () =>
      needle
        ? distinct.filter((v) => valueLabel(column, v, t).toLowerCase().includes(needle))
        : distinct,
    [distinct, needle, column, t]
  );
  const shown = matching.length > MAX_SET_VALUES ? matching.slice(0, MAX_SET_VALUES) : matching;
  const allChecked = matching.every(isChecked);
  const noneChecked = matching.every((v) => !isChecked(v));

  // A big integer stays text, since a number input would round it. A time takes the clock, a date and time two boxes.
  const inputType =
    column.dataType === 'time' ? 'time' : column.dataType === 'bigint' ? 'text' : type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';
  const isDateTime = column.dataType === 'datetime';
  const valueless = op === 'isEmpty' || op === 'isNotEmpty';
  // What would be applied once the box is filled in
  const incompleteDraft = valueless ? false : op === 'between' ? v1 === '' || v2 === '' : v1 === '';
  const problem =
    mode === 'condition' && !incompleteDraft
      ? filterProblemText(
          {
            colKey: column.key,
            operator: op,
            ...(valueless ? {} : { value: isPercent ? percentFilterValue(v1, undefined) : v1 }),
            ...(op === 'between' ? { valueTo: isPercent ? percentFilterValue(v2, undefined) : v2 } : {}),
          },
          state.columns,
          t
        )
      : null;

  return (
    <div className="cg-filter-panel">
      {canUseValues && (
        <div className="cg-segmented" role="tablist">
          {(['values', 'condition'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              className={`cg-segment${mode === m ? ' cg-segment-active' : ''}`}
              onClick={() => setMode(m)}
            >
              {t(m === 'values' ? 'filterValues' : 'filterCondition')}
            </button>
          ))}
        </div>
      )}

      {mode === 'condition' || !canUseValues ? (
        <div className="cg-filter-condition">
          <select
            className="cg-input"
            value={op}
            aria-label={t('filterCondition')}
            onChange={(e) => {
              dirtyRef.current = true;
              setOp(e.target.value as FilterOperator);
            }}
          >
            {ops.map(([value, key]) => (
              <option key={value} value={value}>
                {t(key)}
              </option>
            ))}
          </select>
          {!valueless && isDateTime && (
            <DateTimeBox
              value={v1}
              invalid={Boolean(problem)}
              label={t('filterPlaceholder')}
              t={t}
              autoFocus
              onChange={(v) => {
                dirtyRef.current = true;
                setV1(v);
              }}
            />
          )}
          {!valueless && !isDateTime && (
            <input
              className={`cg-input${problem ? ' cg-invalid' : ''}`}
              type={inputType}
              inputMode={column.dataType === 'bigint' ? 'numeric' : undefined}
              value={v1}
              aria-invalid={problem ? true : undefined}
              autoFocus
              placeholder={t('filterPlaceholder')}
              aria-label={t('filterPlaceholder')}
              onChange={(e) => {
                dirtyRef.current = true;
                setV1(e.target.value);
              }}
            />
          )}
          {op === 'between' && isDateTime && (
            <>
              <span className="cg-filter-and">{t('and')}</span>
              <DateTimeBox
                value={v2}
                invalid={Boolean(problem)}
                label={t('opBetween')}
                t={t}
                onChange={(v) => {
                  dirtyRef.current = true;
                  setV2(v);
                }}
              />
            </>
          )}
          {op === 'between' && !isDateTime && (
            <>
              <span className="cg-filter-and">{t('and')}</span>
              <input
                className={`cg-input${problem ? ' cg-invalid' : ''}`}
                type={inputType}
                value={v2}
                aria-invalid={problem ? true : undefined}
                aria-label={t('opBetween')}
                onChange={(e) => {
                  dirtyRef.current = true;
                  setV2(e.target.value);
                }}
              />
            </>
          )}
          {problem && (
            <div className="cg-filter-error" role="alert">
              {problem}
            </div>
          )}
        </div>
      ) : (
        <div className="cg-filter-values">
          <input
            className="cg-input"
            type="search"
            value={search}
            autoFocus
            placeholder={t('filterSearchValues')}
            aria-label={t('filterSearchValues')}
            onChange={(e) => setSearch(e.target.value)}
          />
          <label className="cg-check-row cg-check-row-all">
            <input
              type="checkbox"
              className="cg-checkbox"
              checked={allChecked}
              ref={(el) => {
                if (el) el.indeterminate = !allChecked && !noneChecked;
              }}
              onChange={(e) => {
                const next = new Set(selected ?? distinct);
                for (const v of matching) {
                  if (e.target.checked) next.add(v);
                  else next.delete(v);
                }
                applySet(next);
              }}
            />
            <span>
              {t('selectAll')} <span className="cg-muted">({matching.length.toLocaleString(locale)})</span>
            </span>
          </label>
          <div className="cg-check-list">
            {shown.map((v) => (
              <label key={`${typeof v}:${String(filterValueKey(v, column))}`} className="cg-check-row">
                <input
                  type="checkbox"
                  className="cg-checkbox"
                  checked={isChecked(v)}
                  onChange={(e) => {
                    const next = new Set(selected ?? distinct);
                    if (e.target.checked) next.add(v);
                    else next.delete(v);
                    applySet(next);
                  }}
                />
                <span className="cg-check-label">{valueLabel(column, v, t)}</span>
              </label>
            ))}
          </div>
          {matching.length > MAX_SET_VALUES && (
            <div className="cg-filter-note">{t('tooManyValues', { n: MAX_SET_VALUES })}</div>
          )}
        </div>
      )}

      <div className="cg-filter-actions">
        <button
          type="button"
          className="cg-btn cg-btn-ghost"
          disabled={!existing}
          onClick={() => {
            dirtyRef.current = false;
            setV1('');
            setV2('');
            setSearch('');
            engine.setColumnFilter(null, column.key);
          }}
        >
          {t('clear')}
        </button>
      </div>
    </div>
  );
}

// ==================== COLUMNS PANEL ====================

export interface ColumnsPanelProps<T> {
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
}

export function ColumnsPanel<T>({ engine, state, t }: ColumnsPanelProps<T>) {
  const [search, setSearch] = useState('');
  const ordered = useMemo(() => {
    const byKey = new Map(state.columns.map((c) => [c.key, c] as const));
    const out: ColumnDef<T>[] = [];
    for (const key of state.columnOrder) {
      const col = byKey.get(key);
      if (col) {
        out.push(col);
        byKey.delete(key);
      }
    }
    for (const col of byKey.values()) out.push(col);
    return out;
  }, [state.columns, state.columnOrder]);

  const needle = search.trim().toLowerCase();
  const shown = needle ? ordered.filter((c) => c.title.toLowerCase().includes(needle)) : ordered;
  const keys = shown.map((c) => c.key);

  return (
    <div className="cg-columns-panel">
      <input
        className="cg-input"
        type="search"
        value={search}
        placeholder={t('searchColumns')}
        aria-label={t('searchColumns')}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="cg-columns-actions">
        <button type="button" className="cg-btn cg-btn-ghost" onClick={() => engine.setColumnsHidden(keys, false)}>
          {t('showAll')}
        </button>
        <button
          type="button"
          className="cg-btn cg-btn-ghost"
          onClick={() => engine.setColumnsHidden(keys.slice(1), true)}
        >
          {t('hideAll')}
        </button>
      </div>
      <div className="cg-check-list">
        {shown.map((col) => {
          const explicit = state.pinnedColumns[col.key];
          const pin: PinPosition = explicit !== undefined ? explicit : col.pinned ?? null;
          return (
            <label key={col.key} className="cg-check-row">
              <input
                type="checkbox"
                className="cg-checkbox"
                checked={!state.hiddenColumns.has(col.key)}
                onChange={(e) => engine.setColumnHidden(col.key, !e.target.checked)}
              />
              <span className="cg-check-label">{col.title}</span>
              {pin && (
                <span className="cg-muted" title={t(pin === 'left' ? 'pinLeft' : 'pinRight')}>
                  <Icon name="pin" size={12} />
                </span>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}

// ==================== COLUMN MENU ====================

export interface ColumnMenuProps<T> {
  column: ColumnDef<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
  /** The grid's locale, for counts. Without it the browser's is used. */
  locale?: string;
  initialTab?: 'general' | 'filter' | 'columns';
  onAutoSize: (colKey: string) => void;
  onAutoSizeAll: () => void;
  onClose: () => void;
}

export function ColumnMenu<T>({
  column,
  engine,
  state,
  t,
  locale,
  initialTab = 'general',
  onAutoSize,
  onAutoSizeAll,
  onClose,
}: ColumnMenuProps<T>) {
  const filterable = column.filterable !== false && column.dataType !== 'sparkline';
  const [tab, setTab] = useState<'general' | 'filter' | 'columns'>(
    initialTab === 'filter' && !filterable ? 'general' : initialTab
  );

  const sortItem = state.sortModel.find((s) => s.colKey === column.key);
  const explicitPin = state.pinnedColumns[column.key];
  const pin: PinPosition = explicitPin !== undefined ? explicitPin : column.pinned ?? null;
  const grouped = state.grouping.columns.includes(column.key);
  const hasFilter = state.filters.some((f) => f.colKey === column.key);
  const sortable = column.sortable !== false;
  const canGroup = !state.serverSide.enabled && !state.pivot.enabled && !state.treeData.enabled;

  const setSort = (direction: 'asc' | 'desc' | null) => {
    const rest = state.sortModel.filter((s) => s.colKey !== column.key);
    engine.setSortModel(direction ? [{ colKey: column.key, direction }] : rest);
  };

  const items: MenuEntry[] = [];
  if (sortable) {
    // The directions the column's sort cycle offers, in its order
    for (const direction of engine.getSortCycle(column.key)) {
      if (direction === null) continue;
      items.push({
        label: t(direction === 'asc' ? 'sortAsc' : 'sortDesc'),
        icon: direction === 'asc' ? 'sortAsc' : 'sortDesc',
        checked: sortItem?.direction === direction,
        onSelect: () => setSort(direction),
      });
    }
    if (sortItem) items.push({ label: t('clearSort'), onSelect: () => setSort(null) });
    items.push({ kind: 'separator' });
  }
  items.push(
    { label: t('pinLeft'), icon: 'pin', checked: pin === 'left', onSelect: () => engine.setColumnPinned(column.key, 'left') },
    { label: t('pinRight'), icon: 'pin', checked: pin === 'right', onSelect: () => engine.setColumnPinned(column.key, 'right') }
  );
  if (pin) items.push({ label: t('unpin'), onSelect: () => engine.setColumnPinned(column.key, null) });
  items.push(
    { kind: 'separator' },
    { label: t('autosizeColumn'), icon: 'autosize', onSelect: () => onAutoSize(column.key) },
    { label: t('autosizeAll'), onSelect: onAutoSizeAll }
  );
  if (canGroup) {
    items.push(
      { kind: 'separator' },
      grouped
        ? {
            label: t('ungroup'),
            icon: 'group',
            onSelect: () =>
              engine.setGrouping({ columns: state.grouping.columns.filter((k) => k !== column.key) }),
          }
        : {
            label: `${t('groupBy')} ${column.title}`,
            icon: 'group',
            onSelect: () => engine.setGrouping({ columns: [...state.grouping.columns, column.key] }),
          }
    );
  }
  items.push(
    { kind: 'separator' },
    {
      label: t('hideColumn'),
      icon: 'eyeOff',
      disabled: state.visibleColumns.length <= 1,
      onSelect: () => engine.setColumnHidden(column.key, true),
    }
  );

  const tabs: Array<['general' | 'filter' | 'columns', IconName, string]> = [
    ['general', 'menu', column.title],
    ...(filterable ? ([['filter', 'filter', t('filter')]] as Array<['filter', IconName, string]>) : []),
    ['columns', 'columns', t('columns')],
  ];

  return (
    <div className="cg-column-menu">
      <div className="cg-tabs" role="tablist">
        {tabs.map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-label={label}
            title={label}
            className={`cg-tab${tab === id ? ' cg-tab-active' : ''}`}
            onClick={() => setTab(id)}
          >
            <Icon name={icon} />
            {id === 'filter' && hasFilter && <span className="cg-dot" />}
          </button>
        ))}
      </div>
      {tab === 'general' && <MenuList items={items} onDone={onClose} allowShiftTab />}
      {tab === 'filter' && <FilterPanel column={column} engine={engine} state={state} t={t} locale={locale} />}
      {tab === 'columns' && <ColumnsPanel engine={engine} state={state} t={t} />}
    </div>
  );
}
