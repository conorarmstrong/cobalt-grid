import React, { useState, useSyncExternalStore } from 'react';
import type { ColumnDef, ColumnFilter } from '@cobalt-grid/core';
import { buildHeaderModel, headerCellId, utilities, zoneOf, type FilterCellModel, type HeaderCell, type HeaderColumn, type HeaderModelInput, type HeaderRowModel, type HeaderTranslate } from '@cobalt-grid/dom/header-model';
import { Icon } from './icons.js';
import { checkTally, type HeaderProps } from './Header.js';
import { HeaderSlotStore, SlottedCell, cellProps, type HeaderBridge } from './DomHeaderSlots.js';
import { selectionSummary } from './rowSelection.js';
import { domHeaderLivePart } from '../lazyParts.js';
import type { CobaltGridColumn } from './GridRow.js';

export const hostStyle: React.CSSProperties = { display: 'contents' };
const noopSubscribe = () => () => undefined;
const idle = () => 'idle' as const;

/**
 * The header drawn by the shared renderer. The server, a hydrating client and a client that has not loaded the live part yet get the static
 * markup, then the live view takes over. A page that has the part loaded draws the live view at once.
 */
export function DomHeader<T>(props: HeaderProps<T>) {
  const fresh = useSyncExternalStore(noopSubscribe, () => true, () => false);
  useSyncExternalStore(domHeaderLivePart.subscribe, domHeaderLivePart.status, idle);
  if (fresh) domHeaderLivePart.request();
  const live = fresh ? domHeaderLivePart.get() : undefined;
  return live ? <live.LiveHeader<T> key="live" {...props} /> : <StaticHeader key="static" {...props} />;
}

/** What the slot store is asked: which header content the framework draws. */
export function configure<T>(store: HeaderSlotStore<T>, p: HeaderProps<T>, icons: boolean): void {
  store.icons = icons;
  store.wanted = (kind, col) => {
    switch (kind) {
      case 'headerGroup':
        return Boolean(p.groupHeaders);
      case 'selectHeader':
        return Boolean(p.ctx.renderSelectHeader);
      case 'floatingFilter': {
        const c = col as CobaltGridColumn<T> | undefined;
        return Boolean(p.ctx.renderFloatingFilter) || Boolean(c?.floatingFilterComponent) || Boolean(c?.filterParams?.floatingOperator);
      }
      default:
        return true;
    }
  };
}

export function modelInput<T>(p: HeaderProps<T>, store: HeaderSlotStore<T>) {
  const { ctx } = p;
  const picked = p.layout.hasRowSelect ? selectionSummary(ctx.engine, p.state) : null;
  return {
    state: p.state,
    layout: p.layout,
    colStart: p.colStart,
    colEnd: p.colEnd,
    gridId: p.gridId,
    t: ctx.t as unknown as HeaderTranslate,
    showFloatingFilters: p.showFloatingFilters,
    enableColumnMenu: p.enableColumnMenu,
    collapsedGroups: p.collapsedGroups,
    focus: p.headerFocus,
    context: ctx.context,
    renamingKey: p.renamingKey,
    groupHeaders: Boolean(p.groupHeaders),
    groupKeys: ctx.groupKeys,
    canCheckAll: Boolean(ctx.checkAll),
    select: picked ? { checked: picked.allSelected, indeterminate: picked.anySelected && !picked.allSelected, single: ctx.engine.getSelectionMode() === 'single' } : null,
    slots: store,
    drop: null,
  };
}

const BOX_PREFIX: Record<string, string> = { equals: '=', notEquals: '!=', notContains: '!', startsWith: '^', gt: '>', gte: '>=', lt: '<', lte: '<=' };
/** The filter as the floating box writes it, for the plain operators. The live header writes the rest, and the text of a percent column. */
function boxText(f: ColumnFilter | undefined): string {
  const v = f?.value == null ? '' : String(f.value);
  return !f ? '' : f.operator === 'between' ? `${v}..${f.valueTo ?? ''}` : f.operator === 'endsWith' ? `${v}$` : f.operator === 'contains' ? v : BOX_PREFIX[f.operator] ? BOX_PREFIX[f.operator] + v : '';
}

/** The static header's row of floating filters: the box each filterable column has, with the filter it holds. The slots and the box's own editing come with the live header. */
function placeholderFilterRow<T>(input: HeaderModelInput<T>): HeaderRowModel<T> {
  const { layout, gridId } = input;
  const cell = (ci: number): FilterCellModel<T> => {
    const col = layout.columns[ci] as HeaderColumn<T>;
    const { style, cls } = zoneOf(layout, ci);
    const filterable = col.filterable !== false && col.dataType !== 'sparkline';
    const filters = input.state.filters.filter((f) => f.colKey === col.key);
    const filter = filters[0];
    // The same box the live header picks. Several conditions are a read-only box, as there.
    const locked = filters.length > 1 || Boolean(filter?.extraConditions?.length);
    const mode = !filterable ? 'none' : locked ? 'locked' : col.options && (col.dataType === 'badge' || col.dataType === 'select') ? 'select' : 'input';
    const word = ` ${input.t('and')} `;
    return {
      type: 'filter',
      key: col.key,
      cls: `cg-floating-filter-cell${cls}${input.focus?.level === 'filter' && input.focus.ci === ci ? ' cg-header-focused' : ''}`,
      style,
      attrs: { id: headerCellId(gridId, 'filter', ci), role: 'gridcell', 'aria-colindex': String(ci + 1), 'data-filter-col': col.key },
      col,
      ci,
      filterable,
      mode,
      filter,
      filters,
      lockedText: locked ? filters.map((f) => boxText(f) || String(f.operator)).join(word) : null,
      slotted: false,
    };
  };
  const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => cell(from + i));
  const u = utilities(layout, 'filter', input);
  return { kind: 'filter', key: 'filter', cls: 'cg-header-row cg-floating-filter-row', ariaRowIndex: 0, centerWidth: layout.centerWidth, leading: u.leading, left: range(0, layout.leftCount), center: range(input.colStart, input.colEnd), right: range(layout.centerEnd, layout.columns.length), trailing: u.trailing, ordered: false, centerOrder: 0 };
}
/** What a static header takes of the header features: no style an app gave a header, and boxes for the filters with nothing in them. */
const staticFeatures = { styleOf: () => ({}), filterRow: placeholderFilterRow } as never;

// ---------- static markup, for the server and the first client render ----------

function NativeCell<T>({ m, p }: { m: HeaderCell<T>; p: HeaderProps<T> }) {
  const { ctx } = p;
  const props = cellProps(m as HeaderCell<never>) as React.HTMLAttributes<HTMLDivElement>;
  if (m.type === 'util') {
    if (m.content === 'corner')
      return (
        <div {...props}>
          <button type="button" className="cg-rn-corner" tabIndex={-1} aria-label={ctx.t('rowNumbersCorner')} title={ctx.t('rowNumbersCorner')} />
        </div>
      );
    if (m.content === 'select') {
      const picked = selectionSummary(ctx.engine, p.state);
      const single = ctx.engine.getSelectionMode() === 'single';
      return (
        <div {...props}>
          {!single && <input type="checkbox" className="cg-checkbox" aria-label={ctx.t('selectAllRows')} checked={picked.allSelected} onChange={() => undefined} />}
        </div>
      );
    }
    return <div {...props} />;
  }
  if (m.type === 'band')
    return (
      <div {...props}>
        {m.name && <span className="cg-header-label">{m.name}</span>}
        {m.name && m.collapsible && <Icon name={m.collapsed ? 'chevronRight' : 'chevronDown'} size={11} />}
      </div>
    );
  if (m.type === 'filter')
    return (
      <div {...props}>
        {m.mode === 'input' && (
          <span className="cg-clearable">
            <input className="cg-floating-filter-input" readOnly tabIndex={-1} spellCheck={false} aria-label={`${ctx.t('filter')} ${m.col.title}`} value={boxText(m.filter)} />
          </span>
        )}
        {m.mode === 'locked' && <input className="cg-floating-filter-input" readOnly tabIndex={-1} aria-label={`${ctx.t('filter')} ${m.col.title}`} title={ctx.t('filterEditInMenu')} value={m.lockedText ?? ''} />}
        {m.mode === 'select' && (
          <select className="cg-floating-filter-input" tabIndex={-1} aria-label={`${ctx.t('filter')} ${m.col.title}`} value={m.filter?.operator === 'in' && Array.isArray(m.filter.value) && m.filter.value.length === 1 ? String(m.filter.value[0]) : ''} onChange={() => undefined}>
            <option value="" />
            {m.col.options?.map((o) => (
              <option key={String(o.value)} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </div>
    );
  const col = m.col;
  return (
    <div {...props}>
      {m.checkAll && <StaticCheck col={col} p={p} />}
      <span className={`cg-header-label${(col as { wrapHeader?: boolean }).wrapHeader ? ' cg-header-wrap' : ''}`}>{m.text}</span>
      {!m.custom && m.sort && (
        <span className="cg-sort-indicator">
          <Icon name={m.sort.direction === 'asc' ? 'sortAsc' : 'sortDesc'} size={12} />
          {m.sortCount > 1 && <span className="cg-sort-order">{m.sort.order}</span>}
        </span>
      )}
      {!m.custom && m.filtered && (
        <button type="button" className="cg-header-btn cg-header-btn-active" tabIndex={-1} aria-label={ctx.t('filter')}>
          <Icon name="filter" size={12} />
        </button>
      )}
      {!m.custom && m.menu && (
        <button type="button" className="cg-header-btn cg-header-menu-btn" tabIndex={-1} aria-label={`${ctx.t('columnMenu')}: ${col.title}`} aria-haspopup="dialog">
          <Icon name="menu" size={12} />
        </button>
      )}
      {m.resizable && <span className="cg-resize-handle" draggable />}
    </div>
  );
}

function StaticCheck<T>({ col, p }: { col: ColumnDef<T>; p: HeaderProps<T> }) {
  const { on, total } = checkTally(p.state, col);
  const mixed = on > 0 && on < total;
  return (
    <input
      type="checkbox"
      className="cg-checkbox cg-header-check"
      aria-label={`${p.ctx.t('checkAll')}: ${col.title}`}
      aria-checked={mixed ? 'mixed' : on > 0 && on === total}
      checked={total > 0 && on === total}
      disabled={total === 0}
      onChange={() => undefined}
    />
  );
}

function StaticHeader<T>(p: HeaderProps<T>) {
  const [store] = useState(() => new HeaderSlotStore<T>());
  configure(store, p, false);
  const model = buildHeaderModel<T>({ ...modelInput(p, store), features: staticFeatures } as never);
  const bridge: HeaderBridge<T> = {
    ctx: p.ctx,
    state: p.state,
    columns: p.layout.columns,
    groupHeaders: p.groupHeaders,
    groupNames: p.groupNames,
    renamingGroup: null,
    setRenamingGroup: () => undefined,
    rev: 0,
  };
  const cell = (m: HeaderCell<T>) => (m.slotted ? <SlottedCell key={`${m.type}:${m.key}`} m={m} b={bridge} /> : <NativeCell key={`${m.type}:${m.key}`} m={m} p={p} />);
  return (
    <div data-cg-header-host="" style={hostStyle}>
      {model.rows.map((row) => (
        <div key={row.key} className={row.cls} role="row" aria-rowindex={row.ariaRowIndex > 0 ? row.ariaRowIndex : undefined}>
          {row.leading.map(cell)}
          {row.left.map(cell)}
          <div className="cg-center" style={{ width: row.centerWidth, ...(row.ordered ? { order: row.centerOrder } : null) }}>
            {row.center.map(cell)}
          </div>
          {row.right.map(cell)}
          {row.trailing.map(cell)}
        </div>
      ))}
    </div>
  );
}

