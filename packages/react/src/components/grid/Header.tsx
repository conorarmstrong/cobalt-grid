import type { MenuEntry } from './menuTree.js';
import React, { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ColumnDef, ColumnFilter, GridEngine, GridState, SortDirection, SortModelItem } from '@cobalt-grid/core';
import { getCellValue, headerClassOf, headerStyleOf, headerTooltipOf, isCellEditable } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import { ClearButton } from './ClearButton.js';
import { isStartHalf, utilityCellStyle, type ColumnLayout } from './layout.js';
import type { GroupHeaderOptions } from './groupHeaders.js';
import type { Translate } from './locale.js';
import type { CobaltGridColumn } from './GridRow.js';
import type { RowSelectHeaderParams } from './utilityColumns.js';
import { filterProblemText } from './filterProblem.js';
import { COMPONENT_FILTER_OPERATOR, filterConditions, filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal';
import { headerCellId, type HeaderFocusTarget } from './headerFocus.js';
import { selectionSummary } from './rowSelection.js';
import { HeaderBands } from './HeaderBands.js';
import { menusPart } from '../lazyParts.js';
import { columnsPart } from '../lazyParts.js';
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

function HeaderInner<T>({
  layout,
  colStart,
  colEnd,
  state,
  showFloatingFilters,
  enableColumnMenu,
  collapsedGroups,
  ctx,
  gridId,
  headerFocus,
  groupHeaders,
  groupNames,
  renamingKey,
}: HeaderProps<T>) {
  const { engine, t } = ctx;
  const [dropTarget, setDropTarget] = useState<{ key: string; side: 'before' | 'after' } | null>(null);
  // The sort model before the first click of a possible double click, to put back when a rename starts
  const beforeClick = useRef<{ key: string; model: SortModelItem[]; at: number } | null>(null);
  const n = layout.columns.length;

  const zoneStyle = (ci: number): { style: React.CSSProperties; cls: string } => {
    if (ci < layout.leftCount) {
      return {
        style: { width: layout.widths[ci], insetInlineStart: layout.stickyLeft[ci] },
        cls: ` cg-pinned-left${ci === layout.leftCount - 1 ? ' cg-pinned-left-last' : ''}`,
      };
    }
    if (ci >= layout.centerEnd) {
      return {
        style: { width: layout.widths[ci], insetInlineEnd: layout.stickyRight[ci] },
        cls: ` cg-pinned-right${ci === layout.centerEnd ? ' cg-pinned-right-first' : ''}`,
      };
    }
    return {
      style: { width: layout.widths[ci], insetInlineStart: layout.centerOffsets[ci] },
      cls: ' cg-cell-center-zone',
    };
  };

  // A header component builds its controls with code that loads on first use. The title shows until then.
  useSyncExternalStore(columnsPart.subscribe, columnsPart.status, () => 'idle' as const);
  const extras = columnsPart.get();
  if (renamingKey && !extras) columnsPart.request();
  const customHeader = (col: CobaltGridColumn<T>, sort: { direction: SortDirection; order: number } | null, filtered: boolean) => {
    const loaded = columnsPart.get();
    if (!loaded || !col.headerComponent) {
      columnsPart.request();
      return col.title;
    }
    return loaded.renderHeaderComponent({
      render: col.headerComponent,
      col,
      t,
      sort,
      sortCount: state.sortModel.length,
      filtered,
      menuOn: enableColumnMenu && !col.suppressMenu,
      toggleSort: (multi) => engine.toggleSort(col.key, multi ?? false),
      openMenu: (anchor, tab) => ctx.openMenu(col, anchor.getBoundingClientRect(), tab),
    });
  };

  const renderHeaderCell = (ci: number) => {
    const col = layout.columns[ci] as CobaltGridColumn<T>;
    const { style, cls } = zoneStyle(ci);
    const sortIdx = state.sortModel.findIndex((s) => s.colKey === col.key);
    const sortItem = sortIdx >= 0 ? state.sortModel[sortIdx] : null;
    const hasFilter = state.filters.some((f) => f.colKey === col.key);
    const sortable = col.sortable !== false;
    const numeric =
      col.align === 'right' ||
      (!col.align && (col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent' || col.dataType === 'bigint'));
    const isDrop = dropTarget?.key === col.key;
    const userClass = headerClassOf(col, ctx.context);
    const userStyle = headerStyleOf(col, ctx.context);
    const renaming = renamingKey === col.key ? extras : undefined;

    return (
      <div
        key={col.key}
        id={headerCellId(gridId, 'header', ci)}
        role="columnheader"
        aria-colindex={ci + 1}
        aria-sort={sortItem ? (sortItem.direction === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : undefined}
        className={`cg-header-cell${cls}${numeric ? ' cg-header-right' : ''}${sortItem ? ' cg-header-sorted' : ''}${isDrop ? ` cg-drop-${dropTarget?.side}` : ''}${userClass ? ` ${userClass}` : ''}${col.headerOrientation === 'vertical' ? ' cg-header-vertical' : ''}${headerFocus?.level === 'header' && headerFocus.ci === ci ? ' cg-header-focused' : ''}`}
        style={userStyle ? { ...userStyle, ...style } : style}
        title={headerTooltipOf(col, ctx.context) ?? col.title}
        data-col-key={col.key}
        draggable={col.reorderable !== false && !col.lockPosition && !renaming}
        onDoubleClick={
          col.renameable
            ? () => {
                const was = beforeClick.current;
                beforeClick.current = null;
                if (was && was.key === col.key) engine.setSortModel(was.model);
                ctx.startRename?.(col.key);
              }
            : undefined
        }
        onDragStart={(e) => {
          ctx.draggingColumn.current = col.key;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData(COLUMN_DRAG_MIME, col.key);
          e.dataTransfer.setData('text/plain', col.title);
        }}
        onDragEnd={() => {
          ctx.draggingColumn.current = null;
          setDropTarget(null);
        }}
        onDragOver={(e) => {
          const from = ctx.draggingColumn.current;
          if (!from || from === col.key) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const side = isStartHalf(e.clientX, rect, ctx.rtl) ? 'before' : 'after';
          if (dropTarget?.key !== col.key || dropTarget.side !== side) setDropTarget({ key: col.key, side });
        }}
        onDragLeave={() => {
          if (dropTarget?.key === col.key) setDropTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const from = ctx.draggingColumn.current;
          if (from && from !== col.key) {
            const rect = e.currentTarget.getBoundingClientRect();
            const side = isStartHalf(e.clientX, rect, ctx.rtl) ? 'before' : 'after';
            if (engine.canMoveColumn(from, col.key, side)) engine.moveColumn(from, col.key, side);
          }
          ctx.draggingColumn.current = null;
          setDropTarget(null);
        }}
        onClick={(e) => {
          // A button, link or field inside a header component has its own click
          const inner = e.target instanceof Element ? e.target.closest('button, a, input, select, textarea, [role="button"]') : null;
          if (inner && inner !== e.currentTarget && e.currentTarget.contains(inner)) return;
          if (ctx.selectColumn?.(ci, e)) return;
          if (sortable) {
            if (col.renameable) {
              const was = beforeClick.current;
              if (!was || was.key !== col.key || e.timeStamp - was.at > 600) beforeClick.current = { key: col.key, model: engine.getState().sortModel, at: e.timeStamp };
              else was.at = e.timeStamp;
            }
            engine.toggleSort(col.key, engine.isMultiSortGesture(e));
          }
        }}
        onContextMenu={(e) => {
          if (!enableColumnMenu || col.suppressMenu) return;
          e.preventDefault();
          ctx.openMenu(col, new DOMRect(e.clientX, e.clientY, 0, 0), 'general');
        }}
      >
        {col.dataType === 'boolean' && col.headerCheckAll && ctx.checkAll && (() => {
          const { on, total } = checkTally(state, col);
          const mixed = on > 0 && on < total;
          return (
            <input
              type="checkbox"
              className="cg-checkbox cg-header-check"
              aria-label={`${t('checkAll')}: ${col.title}`}
              aria-checked={mixed ? 'mixed' : on > 0 && on === total}
              checked={total > 0 && on === total}
              disabled={total === 0}
              ref={(el) => {
                if (el) el.indeterminate = mixed;
              }}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => ctx.checkAll?.(col, e.target.checked)}
            />
          );
        })()}
        {!col.headerComponent && col.headerIcon != null && (
          <span className="cg-header-icon" aria-hidden="true">
            {col.headerIcon}
          </span>
        )}
        <span className={`cg-header-label${col.wrapHeader ? ' cg-header-wrap' : ''}`}>
          {renaming ? (
            <renaming.RenameBox col={col} ctx={ctx} />
          ) : col.headerComponent
            ? customHeader(col, sortItem ? { direction: sortItem.direction, order: sortIdx + 1 } : null, hasFilter)
            : col.headerRenderer
              ? col.headerRenderer(col)
              : col.title}
        </span>
        {!col.headerComponent &&
          col.headerButtons?.map(
            (b) =>
              !b.hidden?.(col) && (
                <button
                  key={b.key}
                  type="button"
                  className="cg-header-btn cg-header-tool"
                  tabIndex={-1}
                  aria-label={`${b.label}: ${col.title}`}
                  title={b.label}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    b.onClick({ column: col, event: e });
                  }}
                >
                  {b.icon}
                </button>
              )
          )}
        {col.headerSummary && (extras ? <extras.HeaderSummary col={col} state={state} columns={layout.columns} /> : (columnsPart.request(), null))}
        {!col.headerComponent && sortItem && (
          <span className="cg-sort-indicator">
            <Icon name={sortItem.direction === 'asc' ? 'sortAsc' : 'sortDesc'} size={12} />
            {state.sortModel.length > 1 && <span className="cg-sort-order">{sortIdx + 1}</span>}
          </span>
        )}
        {!col.headerComponent && hasFilter && (
          <button
            type="button"
            className="cg-header-btn cg-header-btn-active"
            tabIndex={-1}
            aria-label={t('filter')}
            onClick={(e) => {
              e.stopPropagation();
              ctx.openMenu(col, e.currentTarget.getBoundingClientRect(), 'filter');
            }}
          >
            <Icon name="filter" size={12} />
          </button>
        )}
        {!col.headerComponent && enableColumnMenu && !col.suppressMenu && (
          <button
            type="button"
            className="cg-header-btn cg-header-menu-btn"
            tabIndex={-1}
            aria-label={`${t('columnMenu')}: ${col.title}`}
            aria-haspopup="dialog"
            onClick={(e) => {
              e.stopPropagation();
              ctx.openMenu(col, e.currentTarget.getBoundingClientRect(), 'general');
            }}
          >
            <Icon name="menu" size={12} />
          </button>
        )}
        {col.resizable !== false && (
          <span
            className="cg-resize-handle"
            draggable
            onDragStart={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onMouseDown={(e) => ctx.startResize(e, ci)}
            onDoubleClick={(e) => {
              e.stopPropagation();
              ctx.autoSize(col.key);
            }}
            onClick={(e) => e.stopPropagation()}
          />
        )}
      </div>
    );
  };

  const renderFilterCell = (ci: number) => {
    const col = layout.columns[ci];
    const { style, cls } = zoneStyle(ci);
    const filterable = col.filterable !== false && col.dataType !== 'sparkline';
    return (
      <div
        key={col.key}
        id={headerCellId(gridId, 'filter', ci)}
        role="gridcell"
        aria-colindex={ci + 1}
        data-filter-col={col.key}
        className={`cg-floating-filter-cell${cls}${headerFocus?.level === 'filter' && headerFocus.ci === ci ? ' cg-header-focused' : ''}`}
        style={style}
      >
        {filterable && (() => {
          const filters = state.filters.filter((f) => f.colKey === col.key);
          const box = <FloatingFilter col={col} filter={state.filters.find((f) => f.colKey === col.key)} filters={filters} ctx={ctx} />;
          return ctx.renderFloatingFilter
            ? ctx.renderFloatingFilter({
                column: col,
                colIndex: ci,
                filter: filters.length === 1 ? filters[0] : undefined,
                filters,
                setFilter: (f) => ctx.engine.setColumnFilter(f, col.key),
                defaultNode: box,
              })
            : box;
        })()}
      </div>
    );
  };

  const zones = (render: (ci: number) => React.ReactNode) => {
    const left: React.ReactNode[] = [];
    for (let ci = 0; ci < layout.leftCount; ci++) left.push(render(ci));
    const center: React.ReactNode[] = [];
    for (let ci = colStart; ci < colEnd; ci++) center.push(render(ci));
    const right: React.ReactNode[] = [];
    for (let ci = layout.centerEnd; ci < n; ci++) right.push(render(ci));
    return (
      <>
        {left}
        <div className="cg-center" style={{ width: layout.centerWidth }}>
          {center}
        </div>
        {right}
      </>
    );
  };

  const leading = (cellClass: string, content?: { drag?: React.ReactNode; select?: React.ReactNode; corner?: React.ReactNode }) => (
    <>
      {layout.hasRowDrag && !layout.dragRight && (
        <div className={`${cellClass} cg-cell-util cg-pinned-left`} role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'} style={utilityCellStyle('drag', layout)}>
          {content?.drag}
        </div>
      )}
      {layout.hasRowSelect && !layout.selectRight && (
        <div
          className={`${cellClass} cg-cell-util cg-pinned-left`}
          role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'}
          style={utilityCellStyle('select', layout)}
        >
          {content?.select}
        </div>
      )}
      {layout.rowNumberWidth > 0 && (
        <div
          className={`${cellClass} cg-cell-util cg-cell-rownum cg-pinned-left`}
          role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'}
          style={utilityCellStyle('number', layout)}
        >
          {content?.corner}
        </div>
      )}
    </>
  );

  /** The drag and checkbox columns at the end edge, after the right pinned columns */
  const trailing = (cellClass: string, content?: { select?: React.ReactNode }) => (
    <>
      {layout.hasRowSelect && layout.selectRight && (
        <div
          className={`${cellClass} cg-cell-util${layout.selectRight ? ' cg-pinned-right' : ' cg-pinned-left'}`}
          role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'}
          style={utilityCellStyle('select', layout)}
        >
          {content?.select}
        </div>
      )}
      {layout.hasRowDrag && layout.dragRight && (
        <div className={`${cellClass} cg-cell-util${layout.dragRight ? ' cg-pinned-right' : ' cg-pinned-left'}`} role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'} style={utilityCellStyle('drag', layout)} />
      )}
    </>
  );

  // Mirrors the rows selectAllRows picks, so ids selected before a filter do not count.
  const { allSelected, anySelected } = selectionSummary(engine, state);
  const single = engine.getSelectionMode() === 'single';
  const selectBox = single ? null : (
    <input
      type="checkbox"
      className="cg-checkbox"
      aria-label={t('selectAllRows')}
      checked={allSelected}
      ref={(el) => {
        if (el) el.indeterminate = anySelected && !allSelected;
      }}
      onChange={(e) => engine.selectAllRows(e.target.checked)}
    />
  );
  const selectHeader = ctx.renderSelectHeader
    ? ctx.renderSelectHeader({
        allSelected,
        indeterminate: anySelected && !allSelected,
        single,
        selectAll: (selected = true) => engine.selectAllRows(selected),
        checkbox: selectBox,
      })
    : selectBox;

  return (
    <>
      {layout.bandRows > 0 && (
        <HeaderBands
          layout={layout}
          state={state}
          collapsedGroups={collapsedGroups}
          ctx={ctx}
          gridId={gridId}
          headerFocus={headerFocus}
          groupHeaders={groupHeaders}
          groupNames={groupNames}
          leading={() => leading('cg-header-cell')}
          trailing={() => trailing('cg-header-cell')}
        />
      )}
      <div className="cg-header-row" role="row" aria-rowindex={layout.bandRows + 1}>
        {leading('cg-header-cell', {
          corner: (
            <button type="button" className="cg-rn-corner" tabIndex={-1} aria-label={t('rowNumbersCorner')} title={t('rowNumbersCorner')} onClick={() => ctx.selectAllCells?.()} />
          ),
          select: selectHeader,
        })}
        {zones(renderHeaderCell)}
        {trailing('cg-header-cell', { select: selectHeader })}
      </div>
      {showFloatingFilters && (
        <div className="cg-header-row cg-floating-filter-row" role="row">
          {leading('cg-floating-filter-cell')}
          {zones(renderFilterCell)}
          {trailing('cg-floating-filter-cell')}
        </div>
      )}
    </>
  );
}

export const Header = memo(HeaderInner) as typeof HeaderInner;
