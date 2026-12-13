import type { MenuEntry } from './menuTree.js';
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ColumnDef, ColumnFilter, GridEngine, GridState } from '@cobalt-grid/core';
import { getCellValue, isCellEditable } from '@cobalt-grid/core';
import { ClearButton } from './ClearButton.js';
import type { ColumnLayout } from './layout.js';
import type { GroupHeaderOptions } from './groupHeaders.js';
import type { Translate } from './locale.js';
import type { CobaltGridColumn } from './GridRow.js';
import type { RowSelectHeaderParams } from './utilityColumns.js';
import { filterProblemText } from './filterProblem.js';
import { COMPONENT_FILTER_OPERATOR, filterConditions, filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal';
import type { HeaderFocusTarget } from './headerFocus.js';
import { menusPart } from '../lazyParts.js';
import type { FloatingFilterParams } from '../CobaltGrid.js';

export const COLUMN_DRAG_MIME = 'application/x-cg-column';

/** Stable callbacks for the header; identity never changes. */
export interface HeaderContext<T> {
  engine: GridEngine<T>;
  t: Translate;
  openMenu: (col: ColumnDef<T>, anchor: DOMRect, tab: 'general' | 'filter') => void;
  startResize: (e: React.MouseEvent, colIndex: number) => void;
  autoSize: (colKey: string) => void;
  toggleGroupBand: (name: string, keys: string[]) => void;
  /** The keys of the columns under a group header, first the one that stays when it closes */
  groupKeys: (key: string, level: number) => string[];
  draggingColumn: { current: string | null };
  /** The grid is laid out right to left */
  rtl: boolean;
  /** Select every cell, from the corner of the row numbers column */
  selectAllCells?: () => void;
  /** Select a column's cells from its header, for `selectColumnOnHeaderClick`. Returns true when it did. */
  selectColumn?: (colIndex: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => boolean;
  /** Keeps a new name for a group header */
  renameGroup?: (key: string, name: string) => void;
  /** Opens a menu of your entries at a point, for the group header menu */
  showMenu?: (items: MenuEntry[], x: number, y: number, opener: HTMLElement) => void;
  /** Set by the group header row: opens a group's name for editing */
  beginGroupRename?: (key: string) => void;
  /** Sets every editable cell of a boolean column in the filtered rows, from its check-all box */
  checkAll?: (col: ColumnDef<T>, checked: boolean) => void;
  /** The grid's `context`, for `headerClass`, `headerStyle` and `headerTooltip` functions */
  context?: unknown;
  /** Turns a header title into a box, for a `renameable` column, or with `null` takes it back. Called by a double click, the menu and the box. */
  startRename?: (colKey: string | null) => void;
  /** Draws the header cell of the checkbox column, from `rowSelectColumn.renderHeader` */
  renderSelectHeader?: (params: RowSelectHeaderParams) => React.ReactNode;
  /** Replaces the box of a floating filter. `api` is added by the grid. */
  renderFloatingFilter?: (params: Omit<FloatingFilterParams<T>, 'api'>) => React.ReactNode;
}

export interface HeaderProps<T> {
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  state: GridState<T>;
  showFloatingFilters: boolean;
  enableColumnMenu: boolean;
  collapsedGroups: Record<string, boolean>;
  ctx: HeaderContext<T>;
  gridId: string;
  headerFocus: HeaderFocusTarget | null;
  /** The `groupHeaders` prop */
  groupHeaders?: GroupHeaderOptions;
  /** The names users gave group headers, by group key, that the grid keeps */
  groupNames?: Record<string, string>;
  /** Changes when `isRowSelectable` is replaced, so the select-all checkbox is worked out again */
  selectableVersion?: number;
  /** The column whose title is being renamed */
  renamingKey?: string | null;
}

/**
 * The text of a filter the box cannot edit: several filters or conditions on the column, or a
 * condition of the column's own. Null when the box can show and edit it.
 */
function lockedFilterText<T>(filters: ColumnFilter[], col: ColumnDef<T>, t: HeaderContext<T>['t']): string | null {
  const own = (op: string) =>
    op === COMPONENT_FILTER_OPERATOR || (col.filterOperators ?? []).some((o) => typeof o === 'object' && o.key === op);
  const first = filters[0];
  if (filters.length === 1 && (!first.extraConditions?.length || filterToText(first, col as ColumnDef<unknown>)) && !own(String(first.operator))) return null;
  const word = (logic: 'AND' | 'OR') => ` ${logic === 'OR' ? t('or') : t('and')} `;
  const one = (f: ColumnFilter) => {
    const own1 = (col.filterOperators ?? []).find((o) => typeof o === 'object' && o.key === f.operator);
    const text = own1 && typeof own1 === 'object' ? own1.label : filterToText(f, col as ColumnDef<unknown>) || String(f.operator);
    return f.value != null && own1 ? `${text} ${String(f.value)}` : text;
  };
  return filters
    .map((f) => {
      const parts = filterConditions(f) ?? [f];
      return parts.map(one).join(word(f.extraLogic ?? 'AND'));
    })
    .join(word('AND'));
}

const idleStatus = () => 'idle' as const;

/** The condition picker beside a floating filter box. Its code comes with the menus, which load as soon as the page is quiet. */
function LazyFloatingOperator<T>({ col, filter, ctx }: { col: ColumnDef<T>; filter: ColumnFilter | undefined; ctx: HeaderContext<T> }) {
  useSyncExternalStore(menusPart.subscribe, menusPart.status, idleStatus);
  useEffect(() => {
    menusPart.request();
  }, []);
  const Picker = menusPart.get()?.FloatingOperatorFilter;
  if (!Picker) return <input className="cg-floating-filter-input" disabled aria-label={`${ctx.t('filter')} ${col.title}`} />;
  return <Picker col={col} filter={filter} engine={ctx.engine} t={ctx.t} />;
}

/** How many editable cells of the filtered rows are checked, out of how many are editable. */
export function checkTally<T>(state: GridState<T>, col: ColumnDef<T>): { on: number; total: number } {
  let on = 0;
  let total = 0;
  for (const r of state.processedRows) {
    if ((r.kind ?? 'data') !== 'data' || r.total || !isCellEditable(col, r, state.treeData)) continue;
    total++;
    if (getCellValue(r, col)) on++;
  }
  return { on, total };
}

export function FloatingFilter<T>({
  col,
  filter,
  filters,
  ctx,
}: {
  col: ColumnDef<T>;
  filter: ColumnFilter | undefined;
  /** Every filter on this column */
  filters: ColumnFilter[];
  ctx: HeaderContext<T>;
}) {
  const [text, setText] = useState(() => filterToText(filter, col as ColumnDef<unknown>));
  const lastApplied = useRef(text);

  // Follow external changes (menu filter, clear filters) without fighting the user's typing
  useEffect(() => {
    const external = filterToText(filter, col as ColumnDef<unknown>);
    const mine = parseFloatingFilter(lastApplied.current, col);
    const same =
      (!filter && !mine) || (filter && mine && filterToText(filter, col as ColumnDef<unknown>) === filterToText(mine, col as ColumnDef<unknown>));
    if (!same) {
      lastApplied.current = external;
      setText(external);
    }
  }, [filter, col]);

  const isSetFilter = filter?.operator === 'in' || filter?.operator === 'notIn';
  const opaque = isSetFilter || filter?.operator === 'regex' || filter?.operator === 'isEmpty' || filter?.operator === 'isNotEmpty';

  const Custom = (col as CobaltGridColumn<T>).floatingFilterComponent;
  if (Custom) return <Custom column={col} filter={filter} filters={filters} setFilter={(f) => ctx.engine.setColumnFilter(f && { ...f, colKey: col.key }, col.key)} />;

  const locked = filters.length > 0 ? lockedFilterText(filters, col, ctx.t) : null;
  if (locked !== null) {
    return (
      <input
        className="cg-floating-filter-input"
        readOnly
        value={locked}
        title={ctx.t('filterEditInMenu')}
        aria-label={`${ctx.t('filter')} ${col.title}`}
        aria-description={ctx.t('filterEditInMenu')}
      />
    );
  }

  if (col.options && (col.dataType === 'badge' || col.dataType === 'select')) {
    const current =
      filter?.operator === 'in' && Array.isArray(filter.value) && filter.value.length === 1
        ? String(filter.value[0])
        : '';
    return (
      <select
        className="cg-floating-filter-input"
        value={isSetFilter && !current ? '__multi' : current}
        aria-label={`${ctx.t('filter')} ${col.title}`}
        onChange={(e) => {
          const opt = col.options?.find((o) => String(o.value) === e.target.value);
          ctx.engine.setColumnFilter(
            opt ? { colKey: col.key, operator: 'in', value: [opt.value] } : null,
            col.key
          );
        }}
      >
        <option value="" />
        {isSetFilter && !current && <option value="__multi">…</option>}
        {col.options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  if (col.filterParams?.floatingOperator && !isSetFilter) {
    return <LazyFloatingOperator col={col} filter={filter} ctx={ctx} />;
  }

  const problem = filterProblemText(filter, ctx.engine.getState().columns, ctx.t);
  const apply = (next: string) => {
    setText(next);
    lastApplied.current = next;
    ctx.engine.setColumnFilter(parseFloatingFilter(next, col), col.key);
  };
  return (
    <span className="cg-clearable">
      <input
        className={`cg-floating-filter-input${problem ? ' cg-invalid' : ''}`}
        aria-invalid={problem ? true : undefined}
        title={problem ?? undefined}
        value={opaque ? '' : text}
        placeholder={opaque ? '…' : undefined}
        spellCheck={false}
        aria-label={`${ctx.t('filter')} ${col.title}`}
        onChange={(e) => apply(e.target.value)}
      />
      <ClearButton show={Boolean(filter) || text !== ''} t={ctx.t} onClear={() => apply('')} />
    </span>
  );
}
