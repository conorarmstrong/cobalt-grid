import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ColumnDef } from '@cobalt-grid/core';
import { headerFeatures } from '@cobalt-grid/dom/header-features';
import { buildHeaderModel, createHeaderView, type BandCellModel, type HeaderCell, type HeaderHooks, type HeaderTranslate, type HeaderView } from '@cobalt-grid/dom/header';
import { filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { Icon } from './icons.js';
import { checkTally, type HeaderProps } from './Header.js';
import { filterProblemText } from './filterProblem.js';
import { HeaderSlotLayer, HeaderSlotStore, SlottedCell, cellProps, useHeaderIconsReplaced, type HeaderBridge } from './DomHeaderSlots.js';
import { selectionSummary } from './rowSelection.js';
import { columnsPart } from '../lazyParts.js';
import type { CobaltGridColumn } from './GridRow.js';

const hostStyle: React.CSSProperties = { display: 'contents' };
const noopSubscribe = () => () => undefined;

/** The header drawn by the shared renderer. The server and a hydrating client get the static markup, then the live view takes over. */
export function DomHeader<T>(props: HeaderProps<T>) {
  const fresh = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return fresh ? <LiveHeader key="live" {...props} /> : <StaticHeader key="static" {...props} />;
}

/** What the slot store is asked: which header content the framework draws. */
function configure<T>(store: HeaderSlotStore<T>, p: HeaderProps<T>, icons: boolean): void {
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

function modelInput<T>(p: HeaderProps<T>, store: HeaderSlotStore<T>) {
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
    features: headerFeatures as never,
    text: { filterToText, parseFloatingFilter },
  };
}

function LiveHeader<T>(p: HeaderProps<T>) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [store] = useState(() => new HeaderSlotStore<T>());
  const viewRef = useRef<HeaderView<T> | null>(null);
  const latest = useRef(p);
  latest.current = p;
  const lastEvent = useRef<React.SyntheticEvent | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const icons = useHeaderIconsReplaced();
  configure(store, p, icons);

  // The group headers' own content, events and renaming load with the header parts
  useEffect(() => {
    const { ctx, groupHeaders } = p;
    if (!groupHeaders) return;
    columnsPart.request();
    ctx.beginGroupRename = (key) => groupHeaders.rename && setRenamingGroup(key);
    return () => {
      ctx.beginGroupRename = undefined;
    };
  }, [p.ctx, p.groupHeaders]); // eslint-disable-line react-hooks/exhaustive-deps

  const [hooks] = useState<HeaderHooks<T>>(() => ({
    openMenu: (col, anchor, tab) => latest.current.ctx.openMenu(col, anchor, tab),
    startResize: (_e, ci) => latest.current.ctx.startResize(lastEvent.current as React.MouseEvent, ci),
    autoSize: (key) => latest.current.ctx.autoSize(key),
    toggleGroupBand: (key, keys) => latest.current.ctx.toggleGroupBand(key, keys),
    selectAllCells: () => latest.current.ctx.selectAllCells?.(),
    selectColumn: (ci, mods) => latest.current.ctx.selectColumn?.(ci, mods) ?? false,
    checkAll: (col, checked) => latest.current.ctx.checkAll?.(col, checked),
    startRename: (key) => latest.current.ctx.startRename?.(key),
    bandEvent: (type, band: BandCellModel, e, cell) => {
      const cur = latest.current;
      const more = cur.groupHeaders && columnsPart.get()?.groupBandProps({
        options: cur.groupHeaders,
        names: cur.groupNames,
        band: { name: band.name, key: band.groupKey },
        level: band.level,
        keys: band.keys,
        collapsed: band.collapsed,
        ctx: cur.ctx,
        renaming: renamingRef.current,
        setRenaming: setRenamingRef.current,
      });
      const handler = more && (type === 'click' ? more.props.onClick : type === 'dblclick' ? more.props.onDoubleClick : more.props.onContextMenu);
      if (!more) return false;
      if (!handler) return type === 'click' ? false : false;
      // The handlers read `currentTarget`, which here is the cell and not the host of the header
      const synthetic = lastEvent.current as React.MouseEvent;
      const proxy = new Proxy(synthetic, {
        get(target, key) {
          if (key === 'currentTarget') return cell;
          const v = Reflect.get(target, key, target);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
      handler(proxy);
      return type === 'click' ? !band.collapsible && !p.groupHeaders?.onClick : true;
    },
    draggingColumn: latest.current.ctx.draggingColumn,
  }));
  const renamingRef = useRef(renamingGroup);
  renamingRef.current = renamingGroup;
  const setRenamingRef = useRef(setRenamingGroup);

  useIsomorphicLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = createHeaderView<T>(host, false);
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [store]);

  // After every commit: the view compares its options and draws only when they changed
  useIsomorphicLayoutEffect(() => {
    viewRef.current?.update({
      ...modelInput(p, store),
      engine: p.ctx.engine,
      rtl: p.ctx.rtl,
      hooks,
      features: headerFeatures as never,
    });
  });

  const bridge: HeaderBridge<T> = {
    ctx: p.ctx,
    state: p.state,
    columns: p.layout.columns,
    groupHeaders: p.groupHeaders,
    groupNames: p.groupNames,
    renamingGroup,
    setRenamingGroup,
    rev: 0,
  };
  const fwd = (type: Parameters<HeaderView<T>['dispatch']>[0]) => (e: React.SyntheticEvent) => {
    lastEvent.current = e;
    viewRef.current?.dispatch(type, e.nativeEvent);
  };
  return (
    <div
      ref={hostRef}
      data-cg-header-host=""
      style={hostStyle}
      onClick={fwd('click')}
      onDoubleClick={fwd('dblclick')}
      onMouseDown={fwd('mousedown')}
      onContextMenu={fwd('contextmenu')}
      onDragStart={fwd('dragstart')}
      onDragEnd={fwd('dragend')}
      onDragOver={fwd('dragover')}
      onDragLeave={fwd('dragleave')}
      onDrop={fwd('drop')}
      onInput={fwd('input')}
      onChange={fwd('change')}
    >
      <HeaderSlotLayer store={store} bridge={bridge} />
    </div>
  );
}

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
  if (m.type === 'filter') {
    const col = m.col;
    const label = `${ctx.t('filter')} ${col.title}`;
    let body: React.ReactNode = null;
    if (m.mode === 'locked') body = <input className="cg-floating-filter-input" readOnly value={m.lockedText ?? ''} title={ctx.t('filterEditInMenu')} aria-label={label} aria-description={ctx.t('filterEditInMenu')} />;
    else if (m.mode === 'select') {
      const current = m.filter?.operator === 'in' && Array.isArray(m.filter.value) && m.filter.value.length === 1 ? String(m.filter.value[0]) : '';
      const set = m.filter?.operator === 'in' || m.filter?.operator === 'notIn';
      body = (
        <select className="cg-floating-filter-input" value={set && !current ? '__multi' : current} aria-label={label} onChange={() => undefined}>
          <option value="" />
          {set && !current && <option value="__multi">…</option>}
          {col.options?.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
      );
    } else if (m.mode === 'input') {
      const text = filterToText(m.filter, col as ColumnDef<unknown>);
      const opaque = ['in', 'notIn', 'regex', 'isEmpty', 'isNotEmpty'].includes(String(m.filter?.operator));
      const problem = filterProblemText(m.filter, p.state.columns as ColumnDef<T>[], ctx.t);
      body = (
        <span className="cg-clearable">
          <input
            className={`cg-floating-filter-input${problem ? ' cg-invalid' : ''}`}
            aria-invalid={problem ? true : undefined}
            title={problem ?? undefined}
            value={opaque ? '' : text}
            placeholder={opaque ? '…' : undefined}
            spellCheck={false}
            aria-label={label}
            onChange={() => undefined}
          />
          {(Boolean(m.filter) || text !== '') && (
            <button type="button" className="cg-clear-btn" aria-label={ctx.t('clearInput')} title={ctx.t('clearInput')}>
              <Icon name="close" size={10} />
            </button>
          )}
        </span>
      );
    }
    return <div {...props}>{body}</div>;
  }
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
  const store = useRef(new HeaderSlotStore<T>()).current;
  configure(store, p, false);
  const model = buildHeaderModel<T>(modelInput(p, store) as never);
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

