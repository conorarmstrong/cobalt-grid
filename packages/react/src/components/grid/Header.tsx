import React, { memo, useEffect, useRef, useState } from 'react';
import type { ColumnDef, ColumnFilter, GridEngine, GridState } from '@cobalt-grid/core';
import { COMPONENT_FILTER_OPERATOR, filterConditions, normalizeNumberText } from '@cobalt-grid/core';
import { Icon } from './icons.js';
import {
  ROW_DRAG_WIDTH,
  ROW_SELECT_WIDTH,
  isStartHalf,
  resolveFilterType,
  type ColumnLayout,
} from './layout.js';
import type { Translate } from './locale.js';
import type { CobaltGridColumn } from './GridRow.js';
import { filterProblemText } from './filterProblem.js';
import { percentBoxText, percentFilterValue } from './percent.js';
import { headerCellId, type HeaderFocusTarget } from './headerFocus.js';
import { selectionSummary } from './rowSelection.js';

export const COLUMN_DRAG_MIME = 'application/x-cg-column';

/** Stable callbacks for the header; identity never changes. */
export interface HeaderContext<T> {
  engine: GridEngine<T>;
  t: Translate;
  openMenu: (col: ColumnDef<T>, anchor: DOMRect, tab: 'general' | 'filter') => void;
  startResize: (e: React.MouseEvent, colIndex: number) => void;
  autoSize: (colKey: string) => void;
  toggleGroupBand: (name: string, keys: string[]) => void;
  draggingColumn: { current: string | null };
  /** The grid is laid out right to left */
  rtl: boolean;
  /** Select every cell, from the corner of the row numbers column */
  selectAllCells?: () => void;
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
  /** Changes when `isRowSelectable` is replaced, so the select-all checkbox is worked out again */
  selectableVersion?: number;
}

/**
 * Turns floating-filter text into a filter. Supports quick operators:
 * numbers and dates accept `>5`, `>=5`, `<5`, `<=5`, `=5`, `!=5` and `5..10`;
 * text accepts `=exact`, `!not containing`, `^prefix` and `suffix$`.
 */
export function parseFloatingFilter<T>(text: string, col: ColumnDef<T>): ColumnFilter | null {
  const raw = text.trim();
  if (!raw) return null;
  const type = resolveFilterType(col);
  const colKey = col.key;

  if (type === 'number' || type === 'date') {
    const percent = col.dataType === 'percent' && type === 'number';
    const num = (x: string) =>
      percent ? percentFilterValue(x, col.locale) : type === 'number' ? normalizeNumberText(x.trim(), col.locale) : x;
    if (/^[<>=!]+$/.test(raw)) return null; // operator typed, value pending
    const between = raw.match(/^(.+?)\s*\.\.\s*(.+)$/);
    if (between) return { colKey, operator: 'between', value: num(between[1]), valueTo: num(between[2]) };
    const m = raw.match(/^(>=|<=|!=|<>|>|<|=)\s*(.+)$/);
    if (m) {
      const op =
        m[1] === '>=' ? 'gte' : m[1] === '<=' ? 'lte' : m[1] === '>' ? 'gt' : m[1] === '<' ? 'lt' : m[1] === '=' ? 'equals' : 'notEquals';
      return { colKey, operator: op, value: num(m[2]) };
    }
    if (type === 'number' && !Number.isNaN(Number(num(raw)))) {
      return { colKey, operator: 'equals', value: num(raw) };
    }
    return { colKey, operator: 'contains', value: raw };
  }

  if (raw.startsWith('=') && raw.length > 1) return { colKey, operator: 'equals', value: raw.slice(1) };
  if (raw.startsWith('!') && raw.length > 1) return { colKey, operator: 'notContains', value: raw.slice(1) };
  if (raw.startsWith('^') && raw.length > 1) return { colKey, operator: 'startsWith', value: raw.slice(1) };
  if (raw.endsWith('$') && raw.length > 1) return { colKey, operator: 'endsWith', value: raw.slice(0, -1) };
  return { colKey, operator: 'contains', value: raw };
}

function filterToText(filter: ColumnFilter | undefined, col: ColumnDef<unknown>): string {
  if (!filter) return '';
  // A percent filter stores a ratio and is shown as a percentage
  const show = (x: unknown) =>
    x == null ? '' : col.dataType === 'percent' && typeof x === 'number' ? percentBoxText(x, col.locale) : String(x);
  const v = show(filter.value);
  switch (filter.operator) {
    case 'contains':
      return v;
    case 'equals':
      return `=${v}`;
    case 'notEquals':
      return `!=${v}`;
    case 'notContains':
      return `!${v}`;
    case 'startsWith':
      return `^${v}`;
    case 'endsWith':
      return `${v}$`;
    case 'gt':
      return `>${v}`;
    case 'gte':
      return `>=${v}`;
    case 'lt':
      return `<${v}`;
    case 'lte':
      return `<=${v}`;
    case 'between':
      return `${v}..${show(filter.valueTo)}`;
    default:
      return '';
  }
}

/**
 * The text of a filter the box cannot edit: several filters or conditions on the column, or a
 * condition of the column's own. Null when the box can show and edit it.
 */
function lockedFilterText<T>(filters: ColumnFilter[], col: ColumnDef<T>, t: HeaderContext<T>['t']): string | null {
  const own = (op: string) =>
    op === COMPONENT_FILTER_OPERATOR || (col.filterOperators ?? []).some((o) => typeof o === 'object' && o.key === op);
  const first = filters[0];
  if (filters.length === 1 && !first.extraConditions?.length && !own(String(first.operator))) return null;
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

function FloatingFilter<T>({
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
      (!filter && !mine) ||
      (filter && mine && filter.operator === mine.operator && String(filter.value) === String(mine.value));
    if (!same) {
      lastApplied.current = external;
      setText(external);
    }
  }, [filter, col]);

  const isSetFilter = filter?.operator === 'in' || filter?.operator === 'notIn';
  const opaque = isSetFilter || filter?.operator === 'regex' || filter?.operator === 'isEmpty' || filter?.operator === 'isNotEmpty';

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

  const problem = filterProblemText(filter, ctx.engine.getState().columns, ctx.t);
  return (
    <input
      className={`cg-floating-filter-input${problem ? ' cg-invalid' : ''}`}
      aria-invalid={problem ? true : undefined}
      title={problem ?? undefined}
      value={opaque ? '' : text}
      placeholder={opaque ? '…' : undefined}
      spellCheck={false}
      aria-label={`${ctx.t('filter')} ${col.title}`}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        lastApplied.current = next;
        ctx.engine.setColumnFilter(parseFloatingFilter(next, col), col.key);
      }}
    />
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
}: HeaderProps<T>) {
  const { engine, t } = ctx;
  const [dropTarget, setDropTarget] = useState<{ key: string; side: 'before' | 'after' } | null>(null);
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

  const renderHeaderCell = (ci: number) => {
    const col = layout.columns[ci] as CobaltGridColumn<T>;
    const { style, cls } = zoneStyle(ci);
    const sortIdx = state.sortModel.findIndex((s) => s.colKey === col.key);
    const sortItem = sortIdx >= 0 ? state.sortModel[sortIdx] : null;
    const hasFilter = state.filters.some((f) => f.colKey === col.key);
    const sortable = col.sortable !== false;
    const numeric =
      col.align === 'right' ||
      (!col.align && (col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent'));
    const isDrop = dropTarget?.key === col.key;

    return (
      <div
        key={col.key}
        id={headerCellId(gridId, 'header', ci)}
        role="columnheader"
        aria-colindex={ci + 1}
        aria-sort={sortItem ? (sortItem.direction === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : undefined}
        className={`cg-header-cell${cls}${numeric ? ' cg-header-right' : ''}${sortItem ? ' cg-header-sorted' : ''}${isDrop ? ` cg-drop-${dropTarget?.side}` : ''}${col.headerClass ? ` ${col.headerClass}` : ''}${headerFocus?.level === 'header' && headerFocus.ci === ci ? ' cg-header-focused' : ''}`}
        style={style}
        title={col.description ?? col.title}
        data-col-key={col.key}
        draggable={col.reorderable !== false}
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
            engine.moveColumn(from, col.key, isStartHalf(e.clientX, rect, ctx.rtl) ? 'before' : 'after');
          }
          ctx.draggingColumn.current = null;
          setDropTarget(null);
        }}
        onClick={(e) => {
          if (sortable) engine.toggleSort(col.key, e.shiftKey || e.metaKey || e.ctrlKey);
        }}
        onContextMenu={(e) => {
          if (!enableColumnMenu || col.suppressMenu) return;
          e.preventDefault();
          ctx.openMenu(col, new DOMRect(e.clientX, e.clientY, 0, 0), 'general');
        }}
      >
        <span className="cg-header-label">
          {col.headerRenderer ? col.headerRenderer(col) : col.title}
        </span>
        {sortItem && (
          <span className="cg-sort-indicator">
            <Icon name={sortItem.direction === 'asc' ? 'sortAsc' : 'sortDesc'} size={12} />
            {state.sortModel.length > 1 && <span className="cg-sort-order">{sortIdx + 1}</span>}
          </span>
        )}
        {hasFilter && (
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
        {enableColumnMenu && !col.suppressMenu && (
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
        {filterable && (
          <FloatingFilter
            col={col}
            filter={state.filters.find((f) => f.colKey === col.key)}
            filters={state.filters.filter((f) => f.colKey === col.key)}
            ctx={ctx}
          />
        )}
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
      {layout.hasRowDrag && (
        <div className={`${cellClass} cg-cell-util cg-pinned-left`} role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'} style={{ width: ROW_DRAG_WIDTH, insetInlineStart: 0 }}>
          {content?.drag}
        </div>
      )}
      {layout.hasRowSelect && (
        <div
          className={`${cellClass} cg-cell-util cg-pinned-left`}
          role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'}
          style={{ width: ROW_SELECT_WIDTH, insetInlineStart: layout.hasRowDrag ? ROW_DRAG_WIDTH : 0 }}
        >
          {content?.select}
        </div>
      )}
      {layout.rowNumberWidth > 0 && (
        <div
          className={`${cellClass} cg-cell-util cg-cell-rownum cg-pinned-left`}
          role={cellClass === 'cg-header-cell' ? 'columnheader' : 'gridcell'}
          style={{ width: layout.rowNumberWidth, insetInlineStart: layout.rowNumberStart }}
        >
          {content?.corner}
        </div>
      )}
    </>
  );

  // Column group bands (first header row)
  const hasBands = layout.columns.some((c) => Boolean(c.groupHeader));
  let bandRow: React.ReactNode = null;
  if (hasBands) {
    const allKeys = new Map<string, string[]>();
    for (const col of state.columns) {
      if (!col.groupHeader) continue;
      const list = allKeys.get(col.groupHeader) ?? [];
      list.push(col.key);
      allKeys.set(col.groupHeader, list);
    }
    const buildBands = (from: number, to: number) => {
      const bands: Array<{ name: string; start: number; width: number; first: number }> = [];
      for (let ci = from; ci < to; ci++) {
        const name = layout.columns[ci].groupHeader ?? '';
        const last = bands[bands.length - 1];
        if (last && last.name === name) last.width += layout.widths[ci];
        else bands.push({ name, start: ci, width: layout.widths[ci], first: ci });
      }
      return bands;
    };
    const renderBand = (
      band: { name: string; width: number; first: number },
      style: React.CSSProperties,
      cls: string
    ) => {
      const keys = allKeys.get(band.name) ?? [];
      const collapsible = Boolean(band.name) && keys.length > 1;
      const collapsed = Boolean(collapsedGroups[band.name]);
      return (
        <div
          key={`${band.name}-${band.first}`}
          id={headerCellId(gridId, 'band', band.first)}
          role="columnheader"
          className={`cg-header-cell cg-header-band${cls}${band.name ? '' : ' cg-header-band-empty'}${headerFocus?.level === 'band' && headerFocus.ci === band.first ? ' cg-header-focused' : ''}`}
          style={{ ...style, width: band.width }}
          aria-expanded={collapsible ? !collapsed : undefined}
          onClick={collapsible ? () => ctx.toggleGroupBand(band.name, keys) : undefined}
        >
          {band.name && <span className="cg-header-label">{band.name}</span>}
          {collapsible && <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={11} />}
        </div>
      );
    };
    const leftBands = buildBands(0, layout.leftCount);
    const centerBands = buildBands(layout.leftCount, layout.centerEnd);
    const rightBands = buildBands(layout.centerEnd, n);
    bandRow = (
      <div className="cg-header-row cg-header-row-bands" role="row">
        {leading('cg-header-cell')}
        {leftBands.map((b) => renderBand(b, { insetInlineStart: layout.stickyLeft[b.first] }, ' cg-pinned-left'))}
        <div className="cg-center" style={{ width: layout.centerWidth }}>
          {centerBands.map((b) =>
            renderBand(b, { insetInlineStart: layout.centerOffsets[b.first] }, ' cg-cell-center-zone')
          )}
        </div>
        {rightBands.map((b, i) => {
          // A band sticks at the offset of its last (right-most) column
          const lastCi = (rightBands[i + 1] ? rightBands[i + 1].first : n) - 1;
          return renderBand(
            b,
            { insetInlineEnd: layout.stickyRight[lastCi] },
            ` cg-pinned-right${i === 0 ? ' cg-pinned-right-first' : ''}`
          );
        })}
      </div>
    );
  }

  const selectedCount = state.selectedRowIds.size;
  // Mirrors the rows selectAllRows picks, so ids selected before a filter do not count.
  const { allSelected } = selectionSummary(engine, state);
  const single = engine.getSelectionMode() === 'single';

  return (
    <>
      {bandRow}
      <div className="cg-header-row" role="row" aria-rowindex={1}>
        {leading('cg-header-cell', {
          corner: (
            <button type="button" className="cg-rn-corner" tabIndex={-1} aria-label={t('rowNumbersCorner')} title={t('rowNumbersCorner')} onClick={() => ctx.selectAllCells?.()} />
          ),
          select: single ? null : (
            <input
              type="checkbox"
              className="cg-checkbox"
              aria-label={t('selectAllRows')}
              checked={allSelected}
              ref={(el) => {
                if (el) el.indeterminate = selectedCount > 0 && !allSelected;
              }}
              onChange={(e) => engine.selectAllRows(e.target.checked)}
            />
          ),
        })}
        {zones(renderHeaderCell)}
      </div>
      {showFloatingFilters && (
        <div className="cg-header-row cg-floating-filter-row" role="row">
          {leading('cg-floating-filter-cell')}
          {zones(renderFilterCell)}
        </div>
      )}
    </>
  );
}

export const Header = memo(HeaderInner) as typeof HeaderInner;
