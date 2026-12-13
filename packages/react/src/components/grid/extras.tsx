import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getCellValue, onPivotChanged, type ColumnDef, type GridRow, type PivotChangedEvent } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import { Icon } from './icons.js';
import { MenuList, Popover, type MenuEntry } from './Menus.js';
import type { Translate } from './locale.js';
import type { CellPopupParams, EmptyAreaMenu, GridPopupOptions, GridTitleBar, PopupRequest } from './extraTypes.js';

// The title bar, pop-ups, the menu on empty space and the one-direction wheel. They load when a grid asks for one.

export interface ExtrasProps<T> {
  /** The grid's props, of which these are read */
  grid: {
    titleBar?: GridTitleBar<T>;
    popups?: GridPopupOptions<T>;
    emptyAreaMenu?: EmptyAreaMenu<T>;
    scrollAxisLock?: boolean;
    alwaysShowScrollbars?: boolean;
    onPivotChanged?: (event: PivotChangedEvent) => void;
  };
  api: CobaltGridApi<T>;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  /** A pop-up that `api.showPopup` asked for */
  request: PopupRequest | null;
  onRequestDone: () => void;
  themeClass: string;
  themeStyle?: React.CSSProperties;
  dir: 'ltr' | 'rtl';
  t: Translate;
}

const LINE = 16;
/** How long a hover pop-up stays after the pointer leaves the grid, for the pointer to reach it */
const HOVER_GRACE = 150;

/** Keeps a wheel or trackpad gesture on the axis it started on. The axis frees itself 160 ms after the last event. */
export function lockWheelAxis(el: HTMLElement): () => void {
  let axis: 'x' | 'y' | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.defaultPrevented) return;
    const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? el.clientHeight : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    axis ??= Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    clearTimeout(timer);
    timer = setTimeout(() => (axis = null), 160);
    // The locked axis scrolls as it would. The other one is dropped.
    if ((axis === 'x' ? dy : dx) === 0) return;
    e.preventDefault();
    if (axis === 'x') el.scrollLeft += dx;
    else el.scrollTop += dy;
  };
  el.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    clearTimeout(timer);
    el.removeEventListener('wheel', onWheel);
  };
}

/** True when a right click landed on the grid's empty space: not on a cell, a row or the header. */
function isEmptySpace(target: EventTarget | null, viewport: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  if (target === viewport) return true;
  if (target.closest('[data-ri], .cg-header, .cg-pinned-rows, .cg-footer')) return false;
  return target.closest('.cg-body') !== null;
}

function TitleBar<T>({ bar, api }: { bar: GridTitleBar<T>; api: CobaltGridApi<T> }) {
  const extra = typeof bar.children === 'function' ? bar.children(api) : bar.children;
  return (
    <div className="cg-titlebar">
      <div className="cg-titlebar-text">
        {bar.title !== undefined && <div className="cg-titlebar-title">{bar.title}</div>}
        {bar.subtitle !== undefined && <div className="cg-titlebar-subtitle">{bar.subtitle}</div>}
      </div>
      {extra !== undefined && <div className="cg-titlebar-content">{extra}</div>}
      {bar.actions && bar.actions.length > 0 && (
        <div className="cg-titlebar-actions">
          {bar.actions.map((a) => (
            <button
              key={a.key}
              type="button"
              className="cg-btn"
              title={a.iconOnly ? a.label : undefined}
              aria-label={a.iconOnly ? a.label : undefined}
              disabled={typeof a.disabled === 'function' ? a.disabled(api) : a.disabled}
              onClick={() => a.onClick(api)}
            >
              {a.icon && <Icon name={a.icon} size={14} />}
              {!a.iconOnly && a.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Shown {
  x: number;
  y: number;
  content: React.ReactNode;
  label?: string;
  /** Opened by the pointer resting, so it goes when the pointer leaves */
  hover: boolean;
}

export function GridExtras<T>(props: ExtrasProps<T>) {
  const { api, viewportRef, request, onRequestDone, themeClass, themeStyle, dir, t } = props;
  const { titleBar, popups, emptyAreaMenu, scrollAxisLock, alwaysShowScrollbars, onPivotChanged: pivotListener } = props.grid;
  const pivotRef = useRef(pivotListener);
  pivotRef.current = pivotListener;
  const listensToPivot = pivotListener !== undefined;
  useEffect(() => (listensToPivot ? onPivotChanged(api.engine, (e) => pivotRef.current?.(e)) : undefined), [api.engine, listensToPivot]);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const live = useRef({ popups, emptyAreaMenu, api, t, dir });
  live.current = { popups, emptyAreaMenu, api, t, dir };
  const closeMenu = useCallback(() => setMenu(null), []);
  // A pop-up the pointer opened and one `api.showPopup` asked for close on their own
  const closeShown = useCallback(() => setShown(null), []);
  // The pointer leaves the grid on its way to a pop-up, so a hover pop-up goes after a moment unless the pointer is on it
  const hoverGone = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dropHoverSoon = () => {
    clearTimeout(hoverGone.current);
    hoverGone.current = setTimeout(() => setShown((cur) => (cur?.hover ? null : cur)), HOVER_GRACE);
  };
  useEffect(() => () => clearTimeout(hoverGone.current), []);

  useEffect(() => {
    const el = viewportRef.current;
    return el && scrollAxisLock ? lockWheelAxis(el) : undefined;
  }, [viewportRef, scrollAxisLock]);

  useEffect(() => {
    const el = viewportRef.current;
    if (el && alwaysShowScrollbars) el.dataset.cgScrollbars = 'always';
    return () => void (el && delete el.dataset.cgScrollbars);
  }, [viewportRef, alwaysShowScrollbars]);

  const wantMenu = Boolean(emptyAreaMenu);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !wantMenu) return;
    const onContext = (e: MouseEvent) => {
      if (!isEmptySpace(e.target, el)) return;
      e.preventDefault();
      const { emptyAreaMenu: option, api: grid, t: tr } = live.current;
      const s = grid.engine.getState();
      const defaults: MenuEntry[] = [
        ...(s.filters.length > 0 || s.quickSearch ? [{ key: 'clearFilters', label: tr('clearFilters'), onSelect: () => grid.engine.clearFilters() }] : []),
        ...(s.sortModel.length > 0 ? [{ key: 'clearSort', label: tr('clearSort'), onSelect: () => grid.engine.setSortModel([]) }] : []),
        { key: 'autosizeAll', label: tr('autosizeAll'), onSelect: () => grid.autoSizeColumns() },
        { kind: 'separator', key: 'separatorExport' },
        { key: 'exportXlsx', label: `${tr('export')} ${tr('exportXlsx')}`, onSelect: () => void grid.exportAs('xlsx') },
        { key: 'exportCsv', label: `${tr('export')} ${tr('exportCsv')}`, onSelect: () => void grid.exportAs('csv') },
      ];
      const items = typeof option === 'function' ? option({ api: grid, x: e.clientX, y: e.clientY }, defaults) : defaults;
      if (items.length > 0) setMenu({ x: e.clientX, y: e.clientY, items });
    };
    el.addEventListener('contextmenu', onContext);
    return () => el.removeEventListener('contextmenu', onContext);
  }, [viewportRef, wantMenu]);

  // Pop-ups on cells, rows and headers
  const wantPopups = Boolean(popups && (popups.cell || popups.row || popups.header));
  const trigger = popups?.trigger ?? 'hover';
  const delay = popups?.delay ?? 400;
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || !wantPopups) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over: Element | null = null;
    const contentAt = (target: Element): { node: React.ReactNode; anchor: Element } | null => {
      const { popups: o, api: grid } = live.current;
      if (!o) return null;
      const s = grid.engine.getState();
      const head = target.closest<HTMLElement>('.cg-header-cell[data-col-key]');
      if (head) {
        const colIndex = s.visibleColumns.findIndex((c) => c.key === head.dataset.colKey);
        const column = s.visibleColumns[colIndex];
        const node = column && o.header?.({ column, colIndex, api: grid });
        return node ? { node, anchor: head } : null;
      }
      const cell = target.closest<HTMLElement>('[data-ri] [data-ci]');
      const rowEl = cell?.closest<HTMLElement>('[data-ri]');
      if (!cell || !rowEl) return null;
      const rowIndex = Number(rowEl.dataset.ri);
      const colIndex = Number(cell.dataset.ci);
      const row: GridRow<T> | undefined = s.visibleRows[rowIndex];
      const column: ColumnDef<T> | undefined = s.visibleColumns[colIndex];
      if (!row || !column) return null;
      const params: CellPopupParams<T> = { row, column, rowIndex, colIndex, value: getCellValue(row, column), api: grid };
      const node = o.cell?.(params) ?? o.row?.({ row, rowIndex, api: grid });
      return node ? { node, anchor: cell } : null;
    };
    const open = (target: Element, hover: boolean) => {
      const found = contentAt(target);
      if (!found) return;
      const r = found.anchor.getBoundingClientRect();
      setShown({ x: live.current.dir === 'rtl' ? r.right : r.left, y: r.bottom + 2, content: found.node, hover });
    };
    const onOver = (e: MouseEvent) => {
      if (trigger !== 'hover' || !(e.target instanceof Element)) return;
      const unit = e.target.closest('.cg-header-cell, [data-ci]');
      if (unit === over) return;
      over = unit;
      clearTimeout(timer);
      clearTimeout(hoverGone.current);
      setShown((cur) => (cur?.hover ? null : cur));
      if (unit) timer = setTimeout(() => open(unit, true), delay);
    };
    const onLeave = () => {
      over = null;
      clearTimeout(timer);
      setShown((cur) => (cur?.hover ? null : cur));
    };
    const onExit = () => {
      over = null;
      clearTimeout(timer);
      dropHoverSoon();
    };
    const onClick = (e: MouseEvent) => {
      if (trigger === 'click' && e.target instanceof Element) open(e.target, false);
    };
    el.addEventListener('mouseover', onOver);
    el.addEventListener('mouseleave', onExit);
    el.addEventListener('scroll', onLeave, { passive: true });
    el.addEventListener('click', onClick);
    return () => {
      clearTimeout(timer);
      el.removeEventListener('mouseover', onOver);
      el.removeEventListener('mouseleave', onExit);
      el.removeEventListener('scroll', onLeave);
      el.removeEventListener('click', onClick);
    };
  }, [viewportRef, wantPopups, trigger, delay]);

  // A pop-up that api.showPopup asked for
  const asked = request;
  let askedAt: { x: number; y: number } | null = null;
  if (asked) {
    if (asked.target instanceof HTMLElement) {
      const r = asked.target.getBoundingClientRect();
      askedAt = { x: dir === 'rtl' ? r.right : r.left, y: r.bottom + 2 };
    } else askedAt = asked.target;
  }

  const common = { dir, themeClass, themeStyle };
  return (
    <>
      {titleBar && <TitleBar bar={titleBar} api={api} />}
      {menu && (
        <Popover {...common} x={menu.x} y={menu.y} onClose={closeMenu}>
          <MenuList items={menu.items} onDone={closeMenu} />
        </Popover>
      )}
      {shown && (
        <Popover
          {...common}
          x={shown.x}
          y={shown.y}
          className="cg-popup"
          label={shown.label}
          onClose={closeShown}
          keepFocus={shown.hover}
          onPointerOver={shown.hover ? (inside) => (inside ? clearTimeout(hoverGone.current) : dropHoverSoon()) : undefined}
        >
          {shown.content}
        </Popover>
      )}
      {asked && askedAt && (
        <Popover {...common} x={askedAt.x} y={askedAt.y} className="cg-popup" label={asked.options?.label} onClose={onRequestDone}>
          {asked.content}
        </Popover>
      )}
    </>
  );
}
