import { LongTextReader } from './LongTextReader.js';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  formatCellValue,
  toISODate,
  type ColumnDef,
  type ColumnFilter,
  type GridEngine,
  type GridRow,
  type GridState,
  type PinPosition,
} from '@cobalt-grid/core';
import { COMPONENT_FILTER_OPERATOR, filterValueKey, querySignature } from '@cobalt-grid/core/internal';
import { installCompoundText } from '@cobalt-grid/core/internal/filter-compound';
import { totalMenuEntries } from './totalMenu.js';
import { columnsPart } from '../lazyParts.js';
import { Icon, type IconName } from './icons.js';
import { ClearButton } from './ClearButton.js';
import { SearchBox, ShowHideAll, useColumnSearch } from './columnPanelParts.js';
import { resolveFilterType } from './layout.js';
import { ConditionEditor, type ConditionApi } from './ConditionEditor.js';
import { FilterControl } from './FilterControls.js';
import { toggleSetValue, type SetState } from './filterValuesLogic.js';
import { useFilterValues } from './useFilterValues.js';
import { FilterValueTree } from './FilterValueTree.js';
import { buildValueTree, datePath, searchValueTree } from './valueTreeLogic.js';
import type { CobaltGridColumn } from './GridRow.js';
import { columnFilterForMenu, multiFilterParts, operatorChoices, withMultiPart } from './filterOps.js';
import { canGroupColumn, canHideColumn, canPinColumn } from '@cobalt-grid/core/internal';
import { DATE_OPS, NUMBER_OPS, TEXT_OPS } from '@cobalt-grid/core/internal/lazy';
import type { Translate } from './locale.js';
import type { ColumnLayout } from './layout.js';
import { PINNED_CLICK_STEP, pinnedAreaOf, type PinnedSide } from '@cobalt-grid/dom/pinned-areas';
import { portalHost } from './portalHost.js';
import { MenuList, type MenuEntry } from './menuTree.js';

// The floating filter boxes read `>10 AND <20` once the menus are here
installCompoundText();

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
  /** Leave focus where it is when the popover opens. For a popover the pointer opened. */
  keepFocus?: boolean;
  /** The pointer came onto or left the popover */
  onPointerOver?: (over: boolean) => void;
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
  keepFocus,
  onPointerOver,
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
    if (keepFocus || !pos.ready || !el || el.contains(document.activeElement)) return;
    const target =
      el.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)') ??
      el.querySelector<HTMLElement>('input:not([type="checkbox"]):not(:disabled), select:not(:disabled)') ??
      el.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)');
    target?.focus({ preventScroll: true });
  }, [pos.ready, keepFocus]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) {
        // A submenu sits beside the popover, in the same portal
        if (e.target instanceof Element && e.target.closest('.cg-submenu') && ref.current.parentElement?.contains(e.target)) return;
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // An open submenu takes the key first, and closes alone
        if (ref.current?.closest('.cg-portal')?.querySelector('.cg-submenu')) return;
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
        onMouseEnter={onPointerOver ? () => onPointerOver(true) : undefined}
        onMouseLeave={onPointerOver ? () => onPointerOver(false) : undefined}
      >
        {children}
      </div>
    </div>,
    portalHost()
  );
};

// ==================== MENU LIST ====================

export { MenuList, type MenuEntry } from './menuTree.js';
export { pinMenuItems, pinnedRowMenu } from './pinMenus.js';
export { contextItems, exportItems } from './popupMenus.js';
export { FloatingOperatorFilter } from './FloatingOperator.js';


// ==================== FILTER PANEL ====================

const STUB_ROW = { id: '', data: {} };
const MAX_SET_VALUES = 400;

export interface FilterPanelProps<T> {
  column: ColumnDef<T>;
  engine: GridEngine<T>;
  state: GridState<T>;
  t: Translate;
  locale?: string;
  /** Shuts the menu. Given to a column's `filterComponent`. */
  onClose?: () => void;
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

export function FilterPanel<T>({ column, engine, state, t, locale, onClose }: FilterPanelProps<T>) {
  const type = resolveFilterType(column);
  // A multi filter holds a value list and a condition at once, as two filters on the column
  const multiOn = column.filterParams?.multi === true && !column.filterParams.control && !(column as CobaltGridColumn<T>).filterComponent;
  const parts = multiOn ? multiFilterParts(state.filters, column.key) : null;
  const existing = parts ? parts.set : columnFilterForMenu(state.filters, column.key);
  const setPart = (f: ColumnFilter | null) => engine.setFilters(withMultiPart(engine.getState().filters, column.key, 'set', f));
  const serverSide = state.serverSide.enabled;

  const params = column.filterParams;
  const [search, setSearch] = useState('');
  const own = useFilterValues(column, search);
  const hasOwn = own.values !== null;

  const columnValues = useMemo<unknown[]>(() => {
    if (hasOwn) return [];
    if (serverSide) return column.options ? column.options.map((o) => o.value) : [];
    return engine.getDistinctValues(column.key, DISTINCT_LIMIT);
    // dataVersion keeps the list fresh while the panel is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, column, serverSide, hasOwn, state.dataVersion, state.filterOptions?.isBlank]);
  const allValues = own.values ?? columnValues;

  // Rows per value among the rows this column's own filter is not hiding. The key leaves its own filter out, so ticking a box does not count again.
  const shrink = params?.valuesFollowFilters === true && !serverSide && !own.remote;
  const wantFacets = params?.valueCounts === true || params?.control === 'slider' || shrink;
  // Only worked out when counts are shown. A filter value may be a bigint, which plain JSON cannot hold.
  const othersKey = wantFacets ? querySignature([state.filters.filter((f) => f.colKey !== column.key), state.compoundFilter, state.quickSearch]) : '';
  const facets = useMemo(
    () => (wantFacets && !serverSide ? engine.getFilterFacets(column.key) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, column, wantFacets, serverSide, state.dataVersion, othersKey, state.filterOptions?.isBlank]
  );

  // Values no remaining row holds drop out, but the ones the column's own filter names stay so they can be changed
  const distinct = useMemo(() => {
    if (!shrink || !facets) return allValues;
    const named = new Set<unknown>();
    if (existing && (existing.operator === 'in' || existing.operator === 'notIn')) {
      for (const v of Array.isArray(existing.value) ? existing.value : [existing.value]) named.add(filterValueKey(v, column));
    }
    const customBlank = column.isBlank ?? column.filterParams?.isBlank ?? state.filterOptions?.isBlank;
    return allValues.filter((v) => {
      const blank = customBlank ? customBlank(v) : v === null || v === undefined || v === '';
      const key = blank ? null : filterValueKey(v, column);
      return (facets.counts.get(key) ?? 0) > 0 || named.has(key);
    });
  }, [allValues, shrink, facets, existing, column, state.filterOptions?.isBlank]);

  const canUseValues = (hasOwn || distinct.length > 0) && column.dataType !== 'sparkline' && !params?.control;
  const existingIsSet = existing?.operator === 'in' || existing?.operator === 'notIn';
  const [mode, setMode] = useState<'values' | 'condition'>(() =>
    canUseValues && (existingIsSet || (type === 'set' && !existing)) ? 'values' : 'condition'
  );

  const ops = type === 'number' || type === 'bigint' ? NUMBER_OPS : type === 'date' ? DATE_OPS : TEXT_OPS;
  const choices = useMemo(() => operatorChoices(column, ops, t), [column, ops, t]);
  // A percent filter stores a ratio and the boxes show a percentage
  const isPercent = column.dataType === 'percent' && type === 'number';
  const [editorKey, setEditorKey] = useState(0);
  const buttons = params?.buttons;
  const manual = buttons?.includes('apply') === true;
  const conditionApi = useRef<ConditionApi | null>(null);
  // What the filter was when the menu opened, for Cancel
  const opened = useRef(state.filters.filter((f) => f.colKey === column.key));

  const selected = useMemo<Set<unknown> | null>(() => {
    if (!existing || !existingIsSet) return null;
    const list = Array.isArray(existing.value) ? existing.value : [existing.value];
    // By key and not identity, so a date matches after a data refresh or a saved state
    const keys = new Set(list.map((v) => filterValueKey(v, column)));
    // A blank is listed once as null, so it is chosen when the filter names any value the grid counts as blank
    const blankFn = column.isBlank ?? column.filterParams?.isBlank ?? state.filterOptions?.isBlank ?? ((v: unknown) => v === null || v === undefined || v === '');
    const blankChosen = list.some((v) => v === null || v === undefined || blankFn(v));
    const chosen = existing.operator === 'in';
    return new Set(distinct.filter((v) => ((v === null && blankChosen) || keys.has(filterValueKey(v, column))) === chosen));
  }, [existing, existingIsSet, distinct, column, state.filterOptions?.isBlank]);

  const isChecked = (v: unknown) => (selected ? selected.has(v) : true);

  const customBlank = column.isBlank ?? column.filterParams?.isBlank ?? state.filterOptions?.isBlank;
  const countOf = (v: unknown) => {
    const blank = customBlank ? customBlank(v) : v === null || v === undefined || v === '';
    return facets?.counts.get(blank ? null : filterValueKey(v, column)) ?? 0;
  };
  const labelOf = (v: unknown) => own.labels.get(filterValueKey(v, column)) ?? valueLabel(column, v, t);

  const putSet = (f: ColumnFilter | null) => (multiOn ? setPart(f) : engine.setColumnFilter(f, column.key));
  const applySet = (next: Set<unknown>) => {
    if (own.remote) {
      // The list is the server's answer to a search, so values it does not hold keep their place in the filter
      const keyOf = (v: unknown) => filterValueKey(v, column);
      let now: SetState | null = existing && existingIsSet ? { operator: existing.operator as 'in' | 'notIn', values: Array.isArray(existing.value) ? existing.value : [existing.value] } : null;
      for (const v of distinct) if (next.has(v) !== isChecked(v)) now = toggleSetValue(now, v, next.has(v), keyOf);
      putSet(now ? { colKey: column.key, operator: now.operator, value: now.values } : null);
      return;
    }
    if (next.size >= distinct.length) putSet(null);
    else if (distinct.length >= DISTINCT_LIMIT && next.size > distinct.length / 2) {
      // The list was cut short, so name what is left out. Naming what is kept would drop rows never listed.
      putSet({ colKey: column.key, operator: 'notIn', value: distinct.filter((v) => !next.has(v)) });
    } else putSet({ colKey: column.key, operator: 'in', value: Array.from(next) });
  };

  const needle = search.trim().toLowerCase();

  // The list as a tree: a date column by year, month and day, or by the path a function gives
  const treeSpec = params?.valueTree;
  const treeOn = Boolean(treeSpec) && !own.remote && (typeof treeSpec === 'function' || type === 'date');
  const fullTree = useMemo(() => {
    if (!treeOn) return null;
    const isBlankValue = (v: unknown) => v === null || v === undefined || v === '';
    const path = typeof treeSpec === 'function' ? (v: unknown) => (isBlankValue(v) ? null : treeSpec(v)) : (v: unknown) => datePath(v, locale);
    const list = typeof treeSpec === 'function' ? distinct : [...distinct].sort((a, b) => (toISODate(a) ?? '\uffff').localeCompare(toISODate(b) ?? '\uffff'));
    return buildValueTree(list, path, labelOf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeOn, treeSpec, distinct, locale, column, t, own.labels]);
  const treeNodes = useMemo(() => (fullTree ? searchValueTree(fullTree, needle) : null), [fullTree, needle]);

  const matching = useMemo(
    () =>
      treeNodes
        ? treeNodes.flatMap((n) => n.values)
        : needle && !own.remote
          ? distinct.filter((v) => labelOf(v).toLowerCase().includes(needle))
          : distinct,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [distinct, needle, column, t, own.labels, own.remote, treeNodes]
  );
  const shown = matching.length > MAX_SET_VALUES ? matching.slice(0, MAX_SET_VALUES) : matching;
  const allChecked = matching.every(isChecked);
  const noneChecked = matching.every((v) => !isChecked(v));

  // A big integer stays text, since a number input would round it. A time takes the clock, a date and time two boxes.
  const inputType =
    column.dataType === 'time' ? 'time' : type === 'bigint' ? 'text' : type === 'number' ? 'number' : type === 'date' ? 'date' : 'text';

  const custom = (column as CobaltGridColumn<T>).filterComponent;
  const condShown = multiOn || mode === 'condition' || !canUseValues;
  const valuesShown = canUseValues && (multiOn || mode === 'values');
  const anyFilter = state.filters.some((f) => f.colKey === column.key);
  if (custom) {
    const mine = state.filters.find((f) => f.colKey === column.key && f.operator === COMPONENT_FILTER_OPERATOR);
    return (
      <div className="cg-filter-panel">
        {custom({
          column,
          value: mine?.value,
          onChange: (v) =>
            engine.setColumnFilter(
              v === undefined || v === null || v === ''
                ? null
                : { colKey: column.key, operator: COMPONENT_FILTER_OPERATOR, value: v },
              column.key
            ),
          close: () => onClose?.(),
        })}
        <div className="cg-filter-actions">
          <button
            type="button"
            className="cg-btn cg-btn-ghost"
            disabled={!existing}
            onClick={() => engine.setColumnFilter(null, column.key)}
          >
            {t('clear')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="cg-filter-panel">
      {canUseValues && !multiOn && (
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

      {condShown && (
        params?.control ? (
          <FilterControl
            key={editorKey}
            control={params.control}
            column={column}
            engine={engine}
            t={t}
            locale={locale}
            existing={existing}
            distinct={distinct}
            facets={facets}
          />
        ) : (
        <ConditionEditor
          key={editorKey}
          column={column}
          engine={engine}
          state={state}
          t={t}
          choices={choices}
          inputType={inputType}
          isPercent={isPercent}
          existing={parts ? parts.condition : existing}
          manual={manual}
          apiRef={conditionApi}
          onSet={multiOn ? (f) => engine.setFilters(withMultiPart(engine.getState().filters, column.key, 'condition', f)) : undefined}
        />
        )
      )}

      {valuesShown && (
        <div className="cg-filter-values">
          <span className="cg-clearable">
            <input
              className="cg-input"
              type="search"
              value={search}
              autoFocus
              placeholder={t('filterSearchValues')}
              aria-label={t('filterSearchValues')}
              onChange={(e) => setSearch(e.target.value)}
            />
            <ClearButton show={search !== ''} t={t} onClear={() => setSearch('')} />
          </span>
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
            {treeNodes ? (
              <FilterValueTree
                nodes={treeNodes}
                isChecked={isChecked}
                openAll={needle !== ''}
                locale={locale}
                t={t}
                countOf={facets && params?.valueCounts ? (vs) => vs.reduce<number>((n, v) => n + countOf(v), 0) : undefined}
                onToggle={(vs, checked) => {
                  const next = new Set(selected ?? distinct);
                  for (const v of vs) {
                    if (checked) next.add(v);
                    else next.delete(v);
                  }
                  applySet(next);
                }}
              />
            ) : null}
            {(treeNodes ? [] : shown).map((v) => (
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
                <span className="cg-check-label">{labelOf(v)}</span>
                {facets && params?.valueCounts && (
                  <span className="cg-muted cg-check-count" title={t('filterValueCount', { n: countOf(v) })}>
                    {countOf(v).toLocaleString(locale)}
                  </span>
                )}
              </label>
            ))}
          </div>
          {own.status === 'loading' && (
            <div className="cg-filter-note" role="status">
              {t('filterValuesLoading')}
            </div>
          )}
          {own.status === 'error' && (
            <div className="cg-filter-note" role="alert">
              {t('filterValuesError')}{' '}
              <button type="button" className="cg-btn cg-btn-ghost" onClick={own.retry}>
                {t('retry')}
              </button>
            </div>
          )}
          {own.status === 'ready' && own.remote && matching.length === 0 && <div className="cg-filter-note">{t('searchEmpty')}</div>}
          {matching.length > MAX_SET_VALUES && (
            <div className="cg-filter-note">{t('tooManyValues', { n: MAX_SET_VALUES })}</div>
          )}
        </div>
      )}

      {buttons && buttons.length > 0 && condShown && !params?.control ? (
        <div className="cg-filter-actions">
          {buttons.map((b) => (
            <button
              key={b}
              type="button"
              className={`cg-btn${b === 'apply' ? ' cg-btn-primary' : ''}`}
              onClick={() => {
                if (b === 'apply') conditionApi.current?.apply();
                else if (b === 'clear') conditionApi.current?.clear();
                else if (b === 'reset') {
                  setEditorKey((k) => k + 1);
                  engine.setColumnFilter(null, column.key);
                } else {
                  // Cancel puts back the filter the menu opened with
                  engine.setFilters([...state.filters.filter((f) => f.colKey !== column.key), ...opened.current]);
                  onClose?.();
                }
              }}
            >
              {t(b === 'apply' ? 'filterApply' : b === 'reset' ? 'filterReset' : b === 'clear' ? 'clear' : 'filterCancel')}
            </button>
          ))}
        </div>
      ) : (
        <div className="cg-filter-actions">
          <button
            type="button"
            className="cg-btn cg-btn-ghost"
            disabled={!anyFilter}
            onClick={() => {
              setEditorKey((k) => k + 1);
              setSearch('');
              engine.setColumnFilter(null, column.key);
            }}
          >
            {t('clear')}
          </button>
        </div>
      )}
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
  const { search, setSearch, shown } = useColumnSearch(state);
  return (
    <div className="cg-columns-panel">
      <SearchBox value={search} onChange={setSearch} label="searchColumns" t={t} />
      <ShowHideAll engine={engine} shown={shown} t={t} />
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
                disabled={!canHideColumn(col)}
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
  /** Adds Rename to the menu of a `renameable` column */
  onRename?: (colKey: string) => void;
  /** Adds Add column, Duplicate column and Remove column to the menu */
  userColumns?: boolean;
  onClose: () => void;
  /** Adds the Total entry, for the totals the user chooses for the column */
  chooseTotal?: boolean;
  /** Lets the app change the entries of the general tab. It gets the built-in list and returns the whole list. */
  transformItems?: (defaults: MenuEntry[]) => MenuEntry[];
  /** Called with `true` when the Filter tab is on show, and with `false` when it goes away or the menu closes. */
  onFilterShown?: (shown: boolean) => void;
  /** Right-to-left grid: Move left and Move right swap places in the order of columns */
  rtl?: boolean;
  /** With `resizablePinnedAreas`: the layout, and what sets a pinned area, so a pinned column's menu can widen and narrow its area by click */
  pinnedAreas?: { layout: ColumnLayout<T>; set: (side: PinnedSide, change: { width?: number | null; collapsed?: boolean }) => void };
}

/** The small form behind Set width: one number box. It is the click route to what Alt + Shift + Left and Right and the resize handle do. */
function WidthForm<T>({ column, engine, t, onClose }: { column: ColumnDef<T>; engine: GridEngine<T>; t: Translate; onClose: () => void }) {
  const [text, setText] = useState(String(Math.round(engine.getColumnWidth(column.key))));
  const box = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    box.current?.focus();
    box.current?.select();
  }, []);
  return (
    <form
      className="cg-filter-panel cg-width-form"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(text);
        if (text.trim() !== '' && Number.isFinite(n)) engine.setColumnWidth(column.key, n);
        onClose();
      }}
    >
      <label className="cg-check-row">
        <span className="cg-check-label">{t('columnWidthLabel')}</span>
        <input ref={box} type="number" className="cg-input" min={column.minWidth ?? 48} max={column.maxWidth ?? 1200} step={1} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button type="submit" className="cg-btn cg-btn-primary">
        {t('columnWidthApply')}
      </button>
    </form>
  );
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
  onRename,
  userColumns,
  onClose,
  transformItems,
  chooseTotal,
  onFilterShown,
  rtl,
  pinnedAreas,
}: ColumnMenuProps<T>) {
  const filterable = column.filterable !== false && column.dataType !== 'sparkline';
  const [tab, setTab] = useState<'general' | 'filter' | 'columns'>(
    initialTab === 'filter' && !filterable ? 'general' : initialTab
  );
  const [sizing, setSizing] = useState(false);
  // Set width keeps the popover open, which the list closes after every choice
  const wantsSize = useRef(false);
  const filterShown = useRef(onFilterShown);
  filterShown.current = onFilterShown;
  useEffect(() => {
    if (tab !== 'filter') return;
    filterShown.current?.(true);
    return () => filterShown.current?.(false);
  }, [tab]);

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
        key: direction === 'asc' ? 'sortAsc' : 'sortDesc',
        label: t(direction === 'asc' ? 'sortAsc' : 'sortDesc'),
        icon: direction === 'asc' ? 'sortAsc' : 'sortDesc',
        checked: sortItem?.direction === direction,
        onSelect: () => setSort(direction),
      });
    }
    if (sortItem) items.push({ key: 'clearSort', label: t('clearSort'), onSelect: () => setSort(null) });
    items.push({ kind: 'separator', key: 'separatorSort' });
  }
  items.push(
    { key: 'pinLeft', label: t('pinLeft'), icon: 'pin', checked: pin === 'left', onSelect: () => engine.setColumnPinned(column.key, 'left') },
    { key: 'pinRight', label: t('pinRight'), icon: 'pin', checked: pin === 'right', onSelect: () => engine.setColumnPinned(column.key, 'right') }
  );
  if (!canPinColumn(column)) items.splice(items.length - 2, 2);
  else if (pin) items.push({ key: 'unpin', label: t('unpin'), onSelect: () => engine.setColumnPinned(column.key, null) });
  // Clicks for what the handle on a pinned area drags
  const area = pinnedAreas ? pinnedAreaOf(pinnedAreas.layout, column.key) : null;
  if (pinnedAreas && area) {
    const to = (by: number) => () => pinnedAreas.set(area.side, { width: Math.round(Math.max(0, Math.min(area.total, area.size + by))), collapsed: false });
    items.push(
      { key: 'pinnedAreaWider', label: t('pinnedAreaWider'), disabled: area.size >= area.total, onSelect: to(PINNED_CLICK_STEP) },
      { key: 'pinnedAreaNarrower', label: t('pinnedAreaNarrower'), disabled: area.size <= 0, onSelect: to(-PINNED_CLICK_STEP) }
    );
  }
  // Clicks for what a header drag moves and a handle drag resizes
  if (column.reorderable !== false) {
    const at = state.visibleColumns.findIndex((c) => c.key === column.key);
    const step = (side: -1 | 1): MenuEntry => {
      // Left and right are on the screen, so they swap in a right-to-left grid
      const dir = (rtl ? -side : side) as -1 | 1;
      const other = state.visibleColumns[at + dir];
      const position = dir > 0 ? 'after' : 'before';
      return {
        key: side < 0 ? 'moveColumnLeft' : 'moveColumnRight',
        label: t(side < 0 ? 'moveColumnLeft' : 'moveColumnRight'),
        disabled: !other || !engine.canMoveColumn(column.key, other.key, position),
        onSelect: () => other && engine.moveColumn(column.key, other.key, position),
      };
    };
    items.push({ kind: 'separator', key: 'separatorMove' }, step(-1), step(1));
  }
  items.push({ kind: 'separator', key: 'separatorSize' });
  if (column.resizable !== false) items.push({ key: 'setColumnWidth', label: t('setColumnWidth'), onSelect: () => void (wantsSize.current = true) });
  items.push(
    { key: 'autosizeColumn', label: t('autosizeColumn'), icon: 'autosize', onSelect: () => onAutoSize(column.key) },
    { key: 'autosizeAll', label: t('autosizeAll'), onSelect: onAutoSizeAll }
  );
  if (onRename && column.renameable) items.push({ key: 'renameColumn', label: t('renameColumn'), onSelect: () => onRename(column.key) });
  if (userColumns) {
    items.push(
      { kind: 'separator', key: 'separatorColumns' },
      { key: 'addColumn', label: t('addColumn'), onSelect: () => void columnsPart.load().then((m) => m.addColumn(engine, { after: column.key })) },
      { key: 'duplicateColumn', label: t('duplicateColumn'), onSelect: () => void columnsPart.load().then((m) => m.duplicateColumn(engine, column.key)) },
      { key: 'removeColumn', label: t('removeColumn'), danger: true, disabled: state.visibleColumns.length <= 1, onSelect: () => void columnsPart.load().then((m) => m.removeColumn(engine, column.key)) }
    );
  }
  if (canGroup && canGroupColumn(column)) {
    items.push(
      { kind: 'separator', key: 'separatorGroup' },
      grouped
        ? {
            key: 'ungroup',
            label: t('ungroup'),
            icon: 'group',
            onSelect: () =>
              engine.setGrouping({ columns: state.grouping.columns.filter((k) => k !== column.key) }),
          }
        : {
            key: 'groupBy',
            label: `${t('groupBy')} ${column.title}`,
            icon: 'group',
            onSelect: () => engine.setGrouping({ columns: [...state.grouping.columns, column.key] }),
          }
    );
  }
  if (chooseTotal) {
    const total = totalMenuEntries(column, engine, state, t);
    if (total.length > 0) items.push({ kind: 'separator', key: 'separatorTotal' }, ...total);
  }
  items.push(
    { kind: 'separator', key: 'separatorHide' },
    {
      key: 'hideColumn',
      label: t('hideColumn'),
      icon: 'eyeOff',
      disabled: state.visibleColumns.length <= 1 || !canHideColumn(column),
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
            onClick={() => {
              setTab(id);
              setSizing(false);
            }}
          >
            <Icon name={icon} />
            {id === 'filter' && hasFilter && <span className="cg-dot" />}
          </button>
        ))}
      </div>
      {tab === 'general' && !sizing && (
        <MenuList
          items={transformItems ? transformItems(items) : items}
          onDone={() => {
            if (wantsSize.current) {
              wantsSize.current = false;
              setSizing(true);
            } else onClose();
          }}
          allowShiftTab
        />
      )}
      {tab === 'general' && sizing && <WidthForm column={column} engine={engine} t={t} onClose={onClose} />}
      {tab === 'filter' && <FilterPanel column={column} engine={engine} state={state} t={t} locale={locale} onClose={onClose} />}
      {tab === 'columns' && <ColumnsPanel engine={engine} state={state} t={t} />}
    </div>
  );
}

/** The pop-up that shows a `longText` cell in full. */
export function ReaderPopover(props: Omit<PopoverProps, 'children' | 'className'> & { text: string; editable: boolean; onEdit: () => void; t: Translate }) {
  const { text, editable, onEdit, t, ...popover } = props;
  return (
    <Popover {...popover} className="cg-reader">
      <LongTextReader text={text} editable={editable} onEdit={onEdit} onClose={popover.onClose} t={t} />
    </Popover>
  );
}
