import React, { createContext, memo, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { headerFeatures } from '@cobalt-grid/dom/header-features';
import { filterToText, parseFloatingFilter } from '@cobalt-grid/core/internal/lazy';
import { createHeaderView, type BandCellModel, type HeaderHooks, type HeaderView } from '@cobalt-grid/dom/header';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { HeaderProps } from './Header.js';
import { BridgeContext, HeaderSlotStore, SlottedCell, type HeaderBridge } from './DomHeaderSlots.js';
import { IconOverridesContext } from './icons.js';
import { columnsPart } from '../lazyParts.js';
import { configure, hostStyle, modelInput } from './DomHeader.js';
import { FilterBody } from './FloatingFilter.js';

// The live part of the header drawn by the shared renderer: the view that draws the header cells, and the layer that draws what the app
// brings into them. It loads after the first render, which `DomHeader` draws as static markup.

export function LiveHeader<T>(p: HeaderProps<T>) {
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
      if (!handler) return false;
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
      return type === 'click' ? !band.collapsible && !cur.groupHeaders?.onClick : true;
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
      text: { filterToText, parseFloatingFilter },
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
    FilterBody: FilterBody as unknown as HeaderBridge<T>['FilterBody'],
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

// ---------- the cells the app draws ----------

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
