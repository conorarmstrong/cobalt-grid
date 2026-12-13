import React, { createContext, memo, useContext, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { ColumnDef, GridState, SortDirection } from '@cobalt-grid/core';
import type { BandCellModel, FilterCellModel, HeaderCell, HeaderCellModel, HeaderColumn, HeaderRowSlot, HeaderSlotHost, HeaderSlotKind, UtilModel } from '@cobalt-grid/dom/header';
import { Icon, IconOverridesContext } from './icons.js';
import type { GroupHeaderOptions } from './groupHeaders.js';
import type { CobaltGridColumn } from './GridRow.js';
import { checkTally, FloatingFilter, type HeaderContext } from './Header.js';
import { selectionSummary } from './rowSelection.js';
import { columnsPart } from '../lazyParts.js';

/** What the portals draw header content from. The adapter keeps it up to date on every render. */
export interface HeaderBridge<T> {
  ctx: HeaderContext<T>;
  state: GridState<T>;
  columns: ColumnDef<T>[];
  groupHeaders?: GroupHeaderOptions;
  groupNames?: Record<string, string>;
  /** The group header being renamed, and the setter */
  renamingGroup: string | null;
  setRenamingGroup: (key: string | null) => void;
  /** Counts up with each render, so cells of the portals draw again */
  rev: number;
}

export const BridgeContext = createContext<HeaderBridge<never> | null>(null);

/** Style properties in the camel case React wants, from the CSS names the model holds */
export function reactStyle(style: Record<string, string>): React.CSSProperties {
  const out: Record<string, string> = {};
  for (const k of Object.keys(style)) out[k.startsWith('--') ? k : k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())] = style[k];
  return out as React.CSSProperties;
}

/** The props of a cell element: its class, style and attributes, from the model */
export function cellProps(m: HeaderCell<never> | HeaderCell<Record<string, unknown>>): React.HTMLAttributes<HTMLDivElement> & Record<string, unknown> {
  const props: Record<string, unknown> = { className: m.cls, style: reactStyle(m.style) };
  for (const k of Object.keys(m.attrs)) {
    const v = m.attrs[k];
    if (v !== null) props[k] = v;
  }
  return props;
}

const noop = () => undefined;

function Content<T>({ m, b }: { m: HeaderCell<T>; b: HeaderBridge<T> }): React.ReactElement | null {
  if (m.type === 'header') return <HeaderBody m={m} b={b} />;
  if (m.type === 'band') return <BandBody m={m} b={b} />;
  if (m.type === 'filter') return <FilterBody m={m} b={b} />;
  return <UtilBody m={m} b={b} />;
}

/** The content of a column name cell, for cells with a header component, icon, buttons, a rename box or replaced icons. */
function HeaderBody<T>({ m, b }: { m: HeaderCellModel<T>; b: HeaderBridge<T> }) {
  const { ctx, state } = b;
  const col = m.col as CobaltGridColumn<T> & HeaderColumn<T>;
  const extras = columnsPart.get();
  if (!extras && (m.renaming || col.headerComponent || col.headerSummary)) columnsPart.request();
  const sort = m.sort;
  const label = m.renaming && extras ? (
    <extras.RenameBox col={col} ctx={ctx} />
  ) : col.headerComponent ? (
    extras ? (
      extras.renderHeaderComponent({
        render: col.headerComponent as never,
        col,
        t: ctx.t,
        sort: sort ? { direction: sort.direction as SortDirection, order: sort.order } : null,
        sortCount: m.sortCount,
        filtered: m.filtered,
        menuOn: m.menu,
        toggleSort: (multi) => ctx.engine.toggleSort(col.key, multi ?? false),
        openMenu: (anchor, tab) => ctx.openMenu(col, anchor.getBoundingClientRect(), tab),
      })
    ) : (
      col.title
    )
  ) : col.headerRenderer ? (
    (col.headerRenderer as (c: ColumnDef<T>) => React.ReactNode)(col)
  ) : (
    col.title
  );
  return (
    <>
      {m.checkAll && (() => {
        const { on, total } = checkTally(state, col);
        const mixed = on > 0 && on < total;
        return (
          <input
            type="checkbox"
            className="cg-checkbox cg-header-check"
            aria-label={`${ctx.t('checkAll')}: ${col.title}`}
            aria-checked={mixed ? 'mixed' : on > 0 && on === total}
            checked={total > 0 && on === total}
            disabled={total === 0}
            ref={(el) => {
              if (el) el.indeterminate = mixed;
            }}
            onChange={noop}
          />
        );
      })()}
      {m.slotIcon && (
        <span className="cg-header-icon" aria-hidden="true">
          {col.headerIcon}
        </span>
      )}
      <span className={`cg-header-label${col.wrapHeader ? ' cg-header-wrap' : ''}`}>{label}</span>
      {m.slotButtons &&
        col.headerButtons?.map(
          (btn) =>
            !btn.hidden?.(col) && (
              <button
                key={btn.key}
                type="button"
                className="cg-header-btn cg-header-tool"
                tabIndex={-1}
                aria-label={`${btn.label}: ${col.title}`}
                title={btn.label}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  (btn as unknown as { onClick: (p: { column: ColumnDef<T>; event: React.MouseEvent }) => void }).onClick({ column: col, event: e });
                }}
              >
                {(btn as unknown as { icon?: React.ReactNode }).icon}
              </button>
            )
        )}
      {m.summary && extras && <extras.HeaderSummary col={col} state={state} columns={b.columns} />}
      {!m.custom && sort && (
        <span className="cg-sort-indicator">
          <Icon name={sort.direction === 'asc' ? 'sortAsc' : 'sortDesc'} size={12} />
          {m.sortCount > 1 && <span className="cg-sort-order">{sort.order}</span>}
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
    </>
  );
}

/** The content of a group header cell. With `groupHeaders` it is the options' own content. */
function BandBody<T>({ m, b }: { m: BandCellModel; b: HeaderBridge<T> }) {
  const extras = columnsPart.get();
  if (b.groupHeaders) {
    if (!extras) {
      columnsPart.request();
      return m.name ? <span className="cg-header-label">{m.name}</span> : null;
    }
    const more = extras.groupBandProps({
      options: b.groupHeaders,
      names: b.groupNames,
      band: { name: m.name, key: m.groupKey },
      level: m.level,
      keys: m.keys,
      collapsed: m.collapsed,
      ctx: b.ctx,
      renaming: b.renamingGroup,
      setRenaming: b.setRenamingGroup,
    });
    return <>{more.children}</>;
  }
  return (
    <>
      {m.name && <span className="cg-header-label">{m.name}</span>}
      {m.name && m.collapsible && <Icon name={m.collapsed ? 'chevronRight' : 'chevronDown'} size={11} />}
    </>
  );
}

function FilterBody<T>({ m, b }: { m: FilterCellModel<T>; b: HeaderBridge<T> }) {
  const { ctx } = b;
  if (!m.filterable) return null;
  const col = m.col;
  const box = <FloatingFilter col={col} filter={m.filter} filters={m.filters} ctx={ctx} />;
  return ctx.renderFloatingFilter
    ? (ctx.renderFloatingFilter({
        column: col,
        colIndex: m.ci,
        filter: m.filters.length === 1 ? m.filters[0] : undefined,
        filters: m.filters,
        setFilter: (f) => ctx.engine.setColumnFilter(f, col.key),
        defaultNode: box,
      }) as React.ReactElement | null)
    : box;
}

function UtilBody<T>({ m, b }: { m: UtilModel; b: HeaderBridge<T> }) {
  const { ctx, state } = b;
  if (m.content !== 'select') return null;
  const { engine, t } = ctx;
  const { allSelected, anySelected } = selectionSummary(engine, state);
  const single = engine.getSelectionMode() === 'single';
  const box = single ? null : (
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
  return (
    <>
      {ctx.renderSelectHeader
        ? ctx.renderSelectHeader({ allSelected, indeterminate: anySelected && !allSelected, single, selectAll: (selected = true) => engine.selectAllRows(selected), checkbox: box })
        : box}
    </>
  );
}

/** One cell drawn by the framework: its element from the model, and its content from the grid's own header parts. */
export function SlottedCell<T>({ m, b }: { m: HeaderCell<T>; b: HeaderBridge<T> }) {
  return <div {...(cellProps(m as HeaderCell<never>) as React.HTMLAttributes<HTMLDivElement>)}><Content m={m} b={b} /></div>;
}

// ---------- the store the view draws into ----------

type Listener = () => void;

/** Keeps the portal targets a view made, and tells the layer when one changes. */
export class HeaderSlotStore<T> implements HeaderSlotHost<T> {
  readonly #slots = new Map<string, HeaderRowSlot<T>>();
  readonly #versions = new Map<string, number>();
  readonly #listeners = new Set<Listener>();
  readonly #rowListeners = new Map<string, Set<Listener>>();
  #ids: string[] = [];
  #pending = false;
  /** What a slot draws, set by the adapter */
  public wanted: (kind: HeaderSlotKind, col?: ColumnDef<T>) => boolean = () => false;
  public icons = false;

  wants = (kind: HeaderSlotKind, col?: ColumnDef<T>): boolean => this.wanted(kind, col);
  wantsIcons = (): boolean => this.icons;

  attach(slot: HeaderRowSlot<T>): void {
    this.#slots.set(slot.id, slot);
    this.#versions.set(slot.id, slot.version);
    this.#ids = [...this.#slots.keys()];
    this.#pending = true;
  }

  update(slot: HeaderRowSlot<T>): void {
    this.#versions.set(slot.id, slot.version);
    for (const l of this.#rowListeners.get(slot.id) ?? []) l();
  }

  detach(slot: HeaderRowSlot<T>): void {
    this.#slots.delete(slot.id);
    this.#versions.delete(slot.id);
    this.#rowListeners.delete(slot.id);
    this.#ids = [...this.#slots.keys()];
    this.#pending = true;
  }

  flush(): void {
    if (!this.#pending) return;
    this.#pending = false;
    for (const l of this.#listeners) l();
  }

  subscribeIds = (fn: Listener): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
  idsSnapshot = (): string[] => this.#ids;
  slot = (id: string): HeaderRowSlot<T> | undefined => this.#slots.get(id);
  version = (id: string): number => this.#versions.get(id) ?? 0;
  subscribeRow = (id: string, fn: Listener): (() => void) => {
    let set = this.#rowListeners.get(id);
    if (!set) this.#rowListeners.set(id, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  };
}

const StoreContext = createContext<HeaderSlotStore<never> | null>(null);

/** One portal target: draws the cells of a header row the framework owns, and draws again when its version changes. */
const RowSlot = memo(function RowSlot({ id }: { id: string }) {
  const store = useContext(StoreContext) as unknown as HeaderSlotStore<Record<string, unknown>>;
  const bridge = useContext(BridgeContext) as unknown as HeaderBridge<Record<string, unknown>>;
  useSyncExternalStore(
    (fn) => store.subscribeRow(id, fn),
    () => store.version(id)
  );
  const slot = store.slot(id);
  if (!slot || !bridge) return null;
  return createPortal(
    <>
      {slot.cells.map((m) => (
        <SlottedCell key={`${m.type}:${m.key}`} m={m} b={bridge} />
      ))}
    </>,
    slot.host
  );
});

/** Draws every portal target of a view. It renders no element of its own. */
export function HeaderSlotLayer<T>({ store, bridge }: { store: HeaderSlotStore<T>; bridge: HeaderBridge<T> }) {
  const ids = useSyncExternalStore(store.subscribeIds, store.idsSnapshot);
  return (
    <StoreContext.Provider value={store as unknown as HeaderSlotStore<never>}>
      <BridgeContext.Provider value={bridge as unknown as HeaderBridge<never>}>
        {ids.map((id) => (
          <RowSlot key={id} id={id} />
        ))}
      </BridgeContext.Provider>
    </StoreContext.Provider>
  );
}

/** True when the app replaced one of the icons a header draws, so those cells are left to the framework. */
export function useHeaderIconsReplaced(): boolean {
  const o = useContext(IconOverridesContext);
  return Boolean(o && ['sortAsc', 'sortDesc', 'filter', 'menu', 'chevronRight', 'chevronDown'].some((k) => (o as Record<string, unknown>)[k] != null));
}
