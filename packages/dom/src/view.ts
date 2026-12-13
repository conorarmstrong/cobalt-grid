import { formatCellValue, getCellValue, type GridRow, type RowId } from '@cobalt-grid/core';
import { drawnScale, toLogicalScrollLeft, toNativeScrollLeft } from '@cobalt-grid/core/internal';
import type { FeatureContext, FeatureHooks, FeatureRef, RenderFeature } from './contracts/feature.js';
import type { GestureSpec } from './contracts/gesture.js';
import { createGestureHost } from './gestures/host.js';
import type { CellModel, CellParams } from './contracts/model.js';
import {
  Dirty,
  type CellHit,
  type DirtyMask,
  type DomEventType,
  type GridView,
  type GridViewInput,
  type PointOptions,
  type ViewDom,
  type ViewEnv,
  type ViewOptions,
  type ViewportSnapshot,
} from './contracts/view.js';
import { createDispatcher, hitFromTarget, type HitResolver } from './events.js';
import { computeCenterColumnRange, computeColumnLayout, computeRowScale, type ColumnLayout, type RowScale } from './layout.js';
import { alignOf, buildCellModel, buildUtilityCells, createModelEnv, type ModelEnv } from './model/cell-model.js';
import { buildRowModel, type RowZone } from './model/row-model.js';
import { make, syncAttrs, syncChildren, syncOrdered, syncStyle } from './patch/dom-util.js';
import { bindFastRow, type FastFrame } from './patch/fast-row.js';
import { patchRowRec, releaseSlots, RowRec, type PatchContext } from './patch/row-patch.js';

/** The widest and tallest the viewport is taken to be, so a grid with no height limit cannot try to draw every row */
const MAX_VIEWPORT_PX = 8192;
const FALLBACK_SIZE = { width: 960, height: 420 };
const SEP = '\u0001';
/** Rows kept as spares beyond the window are destroyed. The window needs `slotCount` rows of each kind, see `slotCountFor`. */
const MIN_POOL = 8;
/** Most rows a scroll frame moves in the DOM. Beyond it the rows are put in order when the scroll stops, after `SORT_AFTER` ms. */
const MAX_ROW_MOVES = 6;
const SORT_AFTER = 120;

/** Rows drawn for a window of `items` rows: the next multiple of 8 above `items + 1`, and at least 8. It is how many row elements are recycled. */
export const slotCountFor = (items: number): number => Math.max(MIN_POOL, Math.ceil((items + 2) / 8) * 8);

/** An option is the same when it is the same value, or a plain object with the same entries: an adapter makes a new one on each render */
function sameOption(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.prototype || Object.getPrototypeOf(b) !== Object.prototype) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  for (const k in x) if (!Object.is(x[k], y[k])) return false;
  for (const k in y) if (!(k in x)) return false;
  return true;
}

function defaultEnv(host: HTMLElement): ViewEnv {
  const win = host.ownerDocument.defaultView;
  return {
    raf: (cb) => (win?.requestAnimationFrame ? win.requestAnimationFrame(cb) : (setTimeout(cb, 16) as unknown as number)),
    caf: (id) => (win?.cancelAnimationFrame ? win.cancelAnimationFrame(id) : clearTimeout(id)),
    observeSize(el, cb) {
      const RO = win?.ResizeObserver;
      if (!RO) return () => undefined;
      const ro = new RO(() => cb(el.clientWidth, el.clientHeight));
      ro.observe(el);
      return () => ro.disconnect();
    },
    now: () => (win?.performance ?? performance).now(),
  };
}

interface Geometry<T> {
  layout: ColumnLayout<T>;
  scale: RowScale;
  width: number;
  height: number;
  bodyHeight: number;
  headerHeight: number;
  bottomHeight: number;
  scrollTop: number;
  scrollLeft: number;
}

/**
 * The shared body renderer's view. It draws the header container, the body rows and the pinned rows into `host`, recycles row elements
 * through a pool and writes only what changed. Framework content (React cells, the element's `mountCell`) goes through the slot host.
 *
 * Pool policy: each kind of row has `slotCountFor(rows in the window)` elements, and a row at index `ri` takes element `ri % slotCount`,
 * so a stateful cell keeps its state as rows scroll. An element whose row left the window leaves the DOM but keeps its cells and slots,
 * ready to bind again. Elements beyond `slotCount` and elements held for a row that is no longer kept alive are destroyed.
 */
export function createGridView<T>(host: HTMLElement, input: GridViewInput<T>): GridView<T> {
  const doc = host.ownerDocument;
  const engine = input.engine;
  const env: ViewEnv = { ...defaultEnv(host), ...input.env };
  let opts: ViewOptions<T> = input.options;
  let slots = input.slots;
  let renderCell = input.renderCell;
  let callbacks = input.callbacks;
  let keyHandlers = input.keyHandlers;
  const adoptCss = input.adoptCss;
  let destroyed = false;

  // ---------- containers ----------
  const headerEl = make(doc, 'div', 'cg-header', { role: 'rowgroup' });
  const headerHost = make(doc, 'div');
  headerHost.style.display = 'contents';
  headerHost.setAttribute('data-cg-header-slot', '');
  const pinnedTopEl = make(doc, 'div', 'cg-pinned-rows cg-pinned-rows-top');
  const bodyEl = make(doc, 'div', 'cg-body', { role: 'rowgroup' });
  const rowsEl = make(doc, 'div', 'cg-body-rows');
  bodyEl.appendChild(rowsEl);
  const bottomEl = make(doc, 'div', 'cg-pinned-rows cg-pinned-rows-bottom');
  // The first rows the body keeps in view, and the group rows and totals it holds at its top and foot
  const frozenEl = make(doc, 'div', 'cg-frozen-rows');
  const stickyTopEl = make(doc, 'div', 'cg-sticky-groups', { 'aria-hidden': 'true' });
  const stickySpacer = make(doc, 'div', undefined, { 'aria-hidden': 'true' });
  const stickyBottomEl = make(doc, 'div', 'cg-sticky-totals', { 'aria-hidden': 'true' });
  // A host after the pinned bottom rows that takes no box, for what the adapter draws there: the column footers
  const bottomHost = make(doc, 'div');
  bottomHost.style.display = 'contents';
  bottomHost.setAttribute('data-cg-bottom-slot', '');
  // The same for what goes after the pinned top rows in the header, and after the body
  const headerExtraHost = make(doc, 'div');
  headerExtraHost.style.display = 'contents';
  headerExtraHost.setAttribute('data-cg-bottom-slot', '');
  const afterHost = make(doc, 'div');
  afterHost.style.display = 'contents';
  afterHost.setAttribute('data-cg-bottom-slot', '');
  let bodyLayer: HTMLElement | null = null;
  let viewportLayer: HTMLElement | null = null;
  let popupLayer: HTMLElement | null = null;
  const dom: ViewDom = {
    viewport: host,
    header: headerEl,
    headerHost,
    body: bodyEl,
    bottom: bottomEl,
    bottomHost,
    headerExtraHost,
    afterHost,
    rows: rowsEl,
    get bodyLayer() {
      if (!bodyLayer) {
        bodyLayer = make(doc, 'div', 'cg-body-layer');
        bodyLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none';
        bodyEl.appendChild(bodyLayer);
      }
      return bodyLayer;
    },
    get viewportLayer() {
      if (!viewportLayer) {
        viewportLayer = make(doc, 'div', 'cg-viewport-layer');
        host.appendChild(viewportLayer);
      }
      return viewportLayer;
    },
    popupLayer() {
      if (!popupLayer) {
        popupLayer = make(doc, 'div', 'cg-popup-layer');
        const root = input.overlayRoot ?? doc.body;
        root.appendChild(popupLayer);
      }
      return popupLayer;
    },
  };

  // ---------- state ----------
  let dirty: DirtyMask = Dirty.DATA | Dirty.ROWS | Dirty.COLUMNS | Dirty.SELECTION | Dirty.EDIT | Dirty.SIZE | Dirty.OPTIONS | Dirty.SCROLL;
  let painting = false;
  /** When the adapter asked to defer the first paint: 1 until the containers are drawn, 2 until the rows are, then 0. The rows come in the next frame. */
  let shell = input.deferFirstPaint ? 1 : 0;
  let rafId = 0;
  let sortTimer: ReturnType<typeof setTimeout> | 0 = 0;
  /** The rows are in the DOM, but not in the order of their index: a fast scroll left them */
  let unsorted = false;
  let depth = 0;
  let frame = 0;
  /** Counts engine and option changes. A row element whose stamp is older is written again. */
  let epoch = 0;
  let slotEpoch = 0;
  let size = { ...(opts.initialSize ?? FALLBACK_SIZE) };
  let headerHeight = opts.hideHeader ? 0 : 40;
  let bottomHeight = 0;
  let scrollTop = 0;
  let scrollLeft = 0;
  let geo: Geometry<T> | null = null;
  let snapshot: ViewportSnapshot | null = null;
  let firstData = false;
  let lastVirtualTop = 0;
  let lastZoom = opts.zoom;
  let contentBuilders: ModelEnv<T>['contentBuilders'] = new Map();
  const pool = new Map<string, RowRec<T>>();
  const pinnedPool = new Map<string, RowRec<T>>();
  let bound: Array<RowRec<T>> = [];
  let boundFrozen: Array<RowRec<T>> = [];
  /** How many rows are frozen, and how tall they are together, as of the last frame */
  let frozenCount = 0;
  let frozenHeight = 0;
  const held = new Map<RowId, Set<string>>();
  const subscribers = new Set<(v: ViewportSnapshot) => void>();
  const hostPrev = { attrs: {} as Record<string, string | null>, style: {} as Record<string, string> };
  const headerPrev = { style: {} as Record<string, string> };
  const unsubscribers: Array<() => void> = [];

  // ---------- features ----------
  const installed = new Map<string, FeatureHooks<T>>();
  const loading = new Set<string>();
  let hooks: FeatureHooks<T>[] = [];
  const featureContext = (): FeatureContext<T> => ({
    engine,
    view,
    options: () => opts,
    invalidate: (mask, rows) => view.invalidate(mask, rows),
    anchor: { capture: () => ({ rowId: 0, offset: 0 }), restore: () => undefined },
    keepAlive: (id, why) => view.keepAlive(id, why),
    layout: () => geo!.layout,
    wantsRow: (kind) => slots?.wantsRow(kind) ?? false,
    t: opts.t,
  });
  const settleFeatures = () => {
    let changed = false;
    for (const f of input.features) {
      if (installed.has(f.id)) continue;
      const state = engine.getState();
      if (!f.needed(opts, state)) continue;
      if ('install' in f) {
        installed.set(f.id, install(f as RenderFeature<T>));
        changed = true;
      } else if (!loading.has(f.id)) {
        loading.add(f.id);
        const ref = f as FeatureRef<T>;
        void ref.load().then(
          (mod) => {
            if (destroyed || installed.has(ref.id)) return;
            installed.set(ref.id, install(mod));
            rebuildHooks();
            view.invalidate(Dirty.FEATURES);
          },
          () => undefined
        );
      }
    }
    if (changed) rebuildHooks();
  };
  const install = (f: RenderFeature<T>): FeatureHooks<T> => {
    for (const part of f.cssParts) adoptCss(part);
    return f.install(featureContext());
  };
  // ---------- gestures ----------
  const gestureSpecs: GestureSpec<T>[] = [];
  const gestureLoading = new Set<string>();
  const addGesture = (g: GestureSpec<T>) => {
    if (gestureSpecs.some((x) => x.id === g.id)) return;
    for (const part of g.cssParts) adoptCss(part);
    gestureSpecs.push(g);
    gestureSpecs.sort((a, b) => b.priority - a.priority);
  };
  const settleGestures = () => {
    for (const g of input.gestures) {
      if ('start' in g) {
        addGesture(g);
        continue;
      }
      if (gestureLoading.has(g.id) || gestureSpecs.some((x) => x.id === g.id) || !g.needed(opts, engine.getState())) continue;
      gestureLoading.add(g.id);
      void g.load().then(
        (spec) => {
          if (!destroyed) addGesture(spec);
        },
        () => undefined
      );
    }
  };
  const rebuildHooks = () => {
    hooks = input.features.map((f) => installed.get(f.id)).filter((h): h is FeatureHooks<T> => h !== undefined);
  };

  // ---------- reading ----------
  const readSize = () => {
    const w = Math.min(host.clientWidth || (opts.initialSize ?? FALLBACK_SIZE).width, MAX_VIEWPORT_PX);
    const h = Math.min(host.clientHeight || (opts.initialSize ?? FALLBACK_SIZE).height, MAX_VIEWPORT_PX);
    if (w !== size.width || h !== size.height) {
      size = { width: w, height: h };
      return true;
    }
    return false;
  };
  const readChrome = () => {
    const header = headerEl.parentNode ? headerEl.offsetHeight : opts.hideHeader ? 0 : 40;
    const bottom = bottomEl.parentNode ? bottomEl.offsetHeight : 0;
    const changed = header !== headerHeight || bottom !== bottomHeight;
    headerHeight = header;
    bottomHeight = bottom;
    return changed;
  };
  const rtl = () => opts.dir === 'rtl';

  // ---------- scheduling ----------
  const schedule = () => {
    if (rafId || destroyed) return;
    rafId = env.raf(() => {
      rafId = 0;
      if (!destroyed) paint();
    });
  };
  const scheduleSort = () => {
    if (sortTimer) clearTimeout(sortTimer);
    sortTimer = setTimeout(() => {
      sortTimer = 0;
      if (destroyed || !unsorted) return;
      unsorted = !syncOrdered(rowsEl, bound.map((r) => r.el));
    }, SORT_AFTER);
  };
  const mark = (mask: DirtyMask) => {
    dirty |= mask;
  };
  /** Paints now, unless a dispatch is running, which flushes once at the end */
  const paintSoon = () => {
    if (shell > 0) {
      schedule();
      return;
    }
    if (depth > 0 || painting) return;
    paint();
  };

  // ---------- model env ----------
  const resolve: HitResolver = {
    rowId(zone, ri) {
      const s = engine.getState();
      return (zone === 'pinnedTop' ? s.pinnedTopRows : zone === 'pinnedBottom' ? s.pinnedBottomRows : s.visibleRows)[ri]?.id;
    },
    colKey: (ci) => engine.getState().visibleColumns[ci]?.key ?? null,
  };

  const layoutOf = (): ColumnLayout<T> => {
    if (opts.layout) return opts.layout;
    const state = engine.getState();
    let rowNumberWidth = 0;
    if (hooks.length > 0) for (const h of hooks) rowNumberWidth = h.layout?.({ state, options: opts, viewport: snapshot ?? emptySnapshot() }).rowNumberWidth ?? rowNumberWidth;
    return computeColumnLayout(state, opts.defaultColumnWidth, opts.rowDrag, opts.rowSelect, rowNumberWidth, opts.rowSelect, undefined, undefined, opts.pinCaps, opts.rowDragRight, opts.rowSelectRight);
  };
  const emptySnapshot = (): ViewportSnapshot => ({
    scrollTop: 0, scrollLeft: 0, width: size.width, height: size.height, bodyHeight: 0, headerHeight, bottomHeight, rowStart: 0, rowEnd: -1, colStart: 0, colEnd: 0,
    scale: computeRowScale(0, 0, 0, opts.zoom), zoom: opts.zoom, dir: opts.dir, frame,
  });

  // ---------- painting ----------
  const writeHost = (g: Geometry<T>) => {
    const s = engine.getState();
    const attrs: Record<string, string | null> = {
      role: s.treeData.enabled || s.masterDetail.enabled || s.grouping.columns.length > 0 ? 'treegrid' : 'grid',
      tabindex: '0',
      'aria-rowcount': String(s.serverSide.moreRows ? -1 : s.visibleRows.length + (opts.hideHeader ? 0 : 1 + g.layout.bandRows)),
      'aria-colcount': String(g.layout.columns.length),
      'aria-multiselectable': String(engine.getSelectionMode() !== 'single'),
    };
    const extra = opts.hostAttrs;
    if (extra) for (const k of Object.keys(extra)) attrs[k] = extra[k] ?? null;
    const active = s.activeCell;
    const drawn = active !== null && geoRowDrawn(active.rowIndex);
    const descendant = opts.activeDescendant || (drawn ? `${opts.gridId}-active` : null);
    attrs['aria-activedescendant'] = descendant || null;
    syncAttrs(host, attrs, hostPrev.attrs);
    const style: Record<string, string> = { '--cg-viewport-width': `${g.width}px` };
    if (opts.zoom !== 1) style.zoom = String(opts.zoom);
    syncStyle(host, style, hostPrev.style);
  };
  /** Whether the row at `ri` is among the rows drawn, or kept */
  const geoRowDrawn = (ri: number): boolean => {
    for (const r of bound) if (r.ri === ri && r.kind !== 'pinnedTop' && r.kind !== 'pinnedBottom') return true;
    for (const r of boundFrozen) if (r.ri === ri) return true;
    return false;
  };

  const paramsOf = (row: GridRow<T>, ri: number, ci: number): CellParams<T> => {
    const col = geo!.layout.columns[ci];
    const value = opts.cellValue ? opts.cellValue(ri, ci) : getCellValue(row, col);
    return { value, formattedValue: formatCellValue(value, row, col), row, column: col, rowIndex: ri, colIndex: ci, context: opts.context };
  };

  // A server-side grid has holes where the rows have not come yet. Each is drawn as a loading row, from a placeholder that keeps its identity.
  const placeholders = new Map<number, GridRow<T>>();
  const waiting = (ri: number, serverSide: boolean): GridRow<T> | undefined => {
    if (!serverSide) return undefined;
    let row = placeholders.get(ri);
    if (!row) placeholders.set(ri, (row = { id: `loading:${ri}`, data: {} as T, kind: 'loading' } as GridRow<T>));
    return row;
  };
  const kindKey = (row: GridRow<T>): string => (row.total !== undefined ? 'total' : row.kind === 'data' || row.kind === undefined ? 'd' : row.kind);

  function paint(): void {
    if (destroyed || painting) return;
    painting = true;
    try {
      if (rafId) {
        env.caf(rafId);
        rafId = 0;
      }
      const state = engine.getState();
      settleFeatures();
      settleGestures();
      // ----- read
      if (dirty & (Dirty.SIZE | Dirty.OPTIONS)) {
        readSize();
        readChrome();
      }
      const wantsScrollRead = dirty & (Dirty.SCROLL | Dirty.SIZE | Dirty.OPTIONS | Dirty.ROWS | Dirty.COLUMNS);
      if (wantsScrollRead) {
        scrollTop = host.scrollTop;
        scrollLeft = toLogicalScrollLeft(host.scrollLeft, rtl(), host);
      }
      const needsEpoch = dirty & ~Dirty.SCROLL & ~Dirty.SIZE;
      if (needsEpoch) epoch++;
      const wasDirty = dirty;
      dirty = 0;

      // ----- compute
      const layout = layoutOf();
      const virt = engine.getVirtualizer();
      const rowCount = state.visibleRows.length;
      const bodyHeight = Math.max(0, size.height - headerHeight - bottomHeight);
      const total = rowCount === 0 ? 0 : virt.getRowOffset(rowCount - 1) + virt.getRowHeight(rowCount - 1);
      let scale = computeRowScale(total, bodyHeight, scrollTop, opts.zoom);
      // Zooming can change how the scroll bar maps onto the rows, so the rows are put back where they were
      if (lastZoom !== opts.zoom) {
        lastZoom = opts.zoom;
        const body = Math.max(0, host.clientHeight - headerHeight - bottomHeight);
        host.scrollTop = scale.scaled ? (lastVirtualTop * (scale.canvasHeight - body)) / Math.max(1, total - body) : lastVirtualTop;
        scrollTop = host.scrollTop;
        scale = computeRowScale(total, bodyHeight, scrollTop, opts.zoom);
      } else lastVirtualTop = scale.virtualTop;
      const range = virt.computeViewport(scale.virtualTop, 0, bodyHeight || 1, size.width).rowRange;
      const [colStart, colEnd] = computeCenterColumnRange(layout, scrollLeft, size.width, opts.columnOverscan === Infinity ? Infinity : opts.columnOverscan);
      geo = { layout, scale, width: size.width, height: size.height, bodyHeight, headerHeight, bottomHeight, scrollTop, scrollLeft };
      const ariaBase = opts.hideHeader ? 1 : layout.bandRows + 2;
      if (wasDirty & Dirty.COLUMNS || wasDirty & Dirty.OPTIONS || wasDirty & Dirty.FEATURES) contentBuilders = new Map();
      const menv = createModelEnv({ engine, options: opts, layout, scale, colStart, colEnd, hooks, slots, renderCell, ariaBase, contentBuilders });
      const stamp = `${epoch}${SEP}${colStart}${SEP}${colEnd}${SEP}${scale.rebase}${SEP}${layout.totalWidth}`;

      // ----- write
      const toggled = writeContainers(layout, scale, state);
      const drawShell = shell === 1;
      // The containers were drawn and read before the rows, so the first frame of rows does not force a layout after them
      const afterShell = shell === 2;
      shell = drawShell ? 2 : 0;
      const items = drawShell ? [] : range.items;
      const count = slotCountFor(items.length);
      const pcx = patchContext(false);
      const fast = fastFrame(menv, layout, state, colStart, colEnd);
      const order: Array<RowRec<T>> = [];
      const used = new Set<RowRec<T>>();
      frozenCount = Math.max(0, Math.min(Math.floor(opts.frozenRows ?? 0), rowCount));
      frozenHeight = frozenCount > 0 ? virt.getRowOffset(frozenCount - 1) + virt.getRowHeight(frozenCount - 1) : 0;
      for (const item of items) {
        if (item.index < frozenCount) continue;
        const row = state.visibleRows[item.index] ?? waiting(item.index, state.serverSide.enabled);
        if (!row) continue;
        const rec = acquire(`${kindKey(row)}:${item.index % count}`, kindKey(row));
        bindRow(rec, menv, row, item.index, stamp, pcx, fast);
        order.push(rec);
        used.add(rec);
      }
      // Rows held by the active cell, an editor or `keepAlive` stay drawn outside the window
      const keepers = new Set<number>();
      if (state.activeCell && state.activeCell.rowIndex < rowCount) keepers.add(state.activeCell.rowIndex);
      if (state.editingCell && state.editingCell.rowIndex < rowCount) keepers.add(state.editingCell.rowIndex);
      if (held.size > 0) for (const id of held.keys()) { const i = indexOfRow(state.visibleRows, id); if (i >= 0) keepers.add(i); }
      let extra = false;
      for (const ri of keepers) {
        if (ri < frozenCount || order.some((r) => r.ri === ri)) continue;
        const row = state.visibleRows[ri];
        if (!row) continue;
        const rec = acquire(`keep:${ri}`, kindKey(row));
        rec.keep = true;
        bindRow(rec, menv, row, ri, stamp, pcx, fast);
        order.push(rec);
        used.add(rec);
        extra = true;
      }
      if (extra) order.sort((a, b) => a.ri - b.ri);
      // The frozen rows and the sticky copies are drawn from the top of their own blocks
      const frozen: Array<RowRec<T>> = [];
      const stickyTop: Array<RowRec<T>> = [];
      const stickyBottom: Array<RowRec<T>> = [];
      if (!drawShell) {
        const own = (key: string, ri: number, top: number, list: Array<RowRec<T>>) => {
          const row = state.visibleRows[ri];
          if (!row) return;
          const rec = acquire(key, kindKey(row));
          const env = { ...menv, scale: { ...menv.scale, rebase: virt.getRowOffset(ri) - top } };
          bindRow(rec, env, row, ri, `${stamp}${SEP}${top}`, pcx, null);
          list.push(rec);
          used.add(rec);
        };
        for (let ri = 0; ri < frozenCount; ri++) own(`fz:${ri}`, ri, virt.getRowOffset(ri), frozen);
        const sticky = opts.stickyOf?.(scale.virtualTop, bodyHeight, frozenHeight);
        if (sticky) {
          for (const e of sticky.top) own(`st:${e.index}`, e.index, e.offset, stickyTop);
          for (const e of sticky.bottom) own(`sb:${e.index}`, e.index, e.offset - sticky.bottomHeight, stickyBottom);
          writeSticky(sticky, layout, scale, frozen.length > 0, stickyTop, stickyBottom);
        } else writeSticky(null, layout, scale, false, stickyTop, stickyBottom);
        boundFrozen = frozen;
        syncChildren(frozenEl, frozen.map((r) => r.el));
        if (frozen.length > 0) {
          frozenEl.style.top = `${headerHeight}px`;
          if (frozenEl.parentNode !== bodyEl) bodyEl.insertBefore(frozenEl, rowsEl.nextSibling);
        } else if (frozenEl.parentNode) frozenEl.remove();
      }
      // Elements that left the window leave the DOM. Spares and stale holds are destroyed.
      for (const [key, rec] of pool) {
        if (used.has(rec)) continue;
        rec.bound = false;
        const slot = key.startsWith('keep:') || key.startsWith('fz:') || key.startsWith('st:') || key.startsWith('sb:') ? Infinity : Number(key.slice(key.indexOf(':') + 1));
        if (slot >= count) {
          pool.delete(key);
          releaseSlots(rec, slots);
          rec.el.remove();
        }
      }
      bound = order;
      // A fast scroll moves more rows than the browser can move cheaply, so they are put in order when the scroll stops
      const scrollOnly = (wasDirty & ~(Dirty.SCROLL | Dirty.SIZE)) === 0;
      const sorted = syncOrdered(rowsEl, order.map((r) => r.el), scrollOnly ? MAX_ROW_MOVES : Infinity);
      if (sorted) unsorted = false;
      else {
        unsorted = true;
        scheduleSort();
      }
      bindPinned(menv, state, 'pinnedTop', state.pinnedTopRows, pinnedTopEl);
      bindPinned(menv, state, 'pinnedBottom', state.pinnedBottomRows, bottomEl);
      writeHost(geo);
      if ((toggled || (frame === 0 && !afterShell)) && readChrome()) mark(Dirty.SIZE);
      if (drawShell) {
        // Only the containers are drawn. The rows come in the next frame, so a layout the adapter forces now does not cover them.
        dirty |= wasDirty;
        return;
      }

      // ----- after
      slots?.flush();
      for (const h of hooks) h.afterPaint?.(snapshotNow());
      const snap = snapshotNow(range.startIndex, range.endIndex, colStart, colEnd);
      const prev = snapshot;
      const changed = !prev || prev.scrollTop !== snap.scrollTop || prev.scrollLeft !== snap.scrollLeft || prev.width !== snap.width || prev.height !== snap.height ||
        prev.bodyHeight !== snap.bodyHeight || prev.headerHeight !== snap.headerHeight || prev.bottomHeight !== snap.bottomHeight || prev.rowStart !== snap.rowStart || prev.rowEnd !== snap.rowEnd ||
        prev.colStart !== snap.colStart || prev.colEnd !== snap.colEnd || prev.zoom !== snap.zoom || prev.dir !== snap.dir || prev.scale.virtualTop !== snap.scale.virtualTop || prev.scale.canvasHeight !== snap.scale.canvasHeight;
      if (changed) {
        snap.frame = ++frame;
        snapshot = snap;
      } else if (prev) prev.scale = snap.scale;
      const v = snapshot!;
      if (changed) {
        if (prev && (prev.scrollTop !== v.scrollTop || prev.scrollLeft !== v.scrollLeft)) callbacks.onBodyScroll?.(v);
        if (!prev || prev.rowStart !== v.rowStart || prev.rowEnd !== v.rowEnd || prev.colStart !== v.colStart || prev.colEnd !== v.colEnd) callbacks.onViewportChanged?.(v);
        for (const fn of [...subscribers]) fn(v);
      }
      if (!firstData && rowCount > 0 && !state.serverSide.initialLoad && !engine.isLoadingParts()) {
        firstData = true;
        callbacks.onFirstDataRendered?.();
      }
    } finally {
      painting = false;
    }
    // A write during the paint asked for another frame
    if (dirty && !destroyed) schedule();
  }

  function snapshotNow(rowStart = 0, rowEnd = -1, colStart = 0, colEnd = 0): ViewportSnapshot {
    const g = geo!;
    return {
      scrollTop: g.scrollTop,
      scrollLeft: g.scrollLeft,
      width: g.width,
      height: g.height,
      bodyHeight: g.bodyHeight,
      headerHeight: g.headerHeight,
      bottomHeight: g.bottomHeight,
      rowStart,
      rowEnd,
      colStart,
      colEnd,
      scale: g.scale,
      zoom: opts.zoom,
      dir: opts.dir,
      frame,
    };
  }

  function indexOfRow(rows: GridRow<T>[], id: RowId): number {
    for (let i = 0; i < rows.length; i++) if (rows[i].id === id) return i;
    return -1;
  }

  /**
   * What the fast path needs of this frame, or null when a row must go through its model: a feature hook may decorate any cell, the app
   * may draw cells itself, and validation and change marks are written by the model. Only the cells of plain columns are written
   * directly. Framework content, boxes, and cells with a pinned framework cell in the row go through the model.
   */
  function fastFrame(menv: ModelEnv<T>, layout: ColumnLayout<T>, state: ReturnType<typeof engine.getState>, colStart: number, colEnd: number): FastFrame<T> | null {
    if (hooks.length > 0 || renderCell || opts.change || opts.rowResize || opts.dragWholeRow || opts.dropMark || opts.dragOverRowId != null) return null;
    for (const _ in state.validationErrors) return null;
    const fastCols: boolean[] = new Array(layout.columns.length);
    for (let ci = 0; ci < layout.columns.length; ci++) {
      const col = layout.columns[ci];
      const pinned = ci < layout.leftCount || ci >= layout.centerEnd;
      const wantsSlot = slots !== undefined && (slots.wantsCell('cell', col) || slots.wantsEditor(col));
      if (wantsSlot && pinned) return null;
      fastCols[ci] = !wantsSlot && col.dataType !== 'boolean' && !(col as { rowHeader?: boolean }).rowHeader;
    }
    const last = menv.rects[menv.rects.length - 1];
    const shared = new Map<number, CellModel>();
    const activeRow = state.activeCell ? state.activeCell.rowIndex : -1;
    const editRow = state.editingCell ? state.editingCell.rowIndex : -1;
    const fillRow = opts.fillHandle && last ? last.r1 : -1;
    return {
      layout,
      options: opts,
      colStart,
      colEnd,
      rects: menv.rects,
      active: state.activeCell,
      editing: state.editingCell,
      selected: state.selectedRowIds,
      ariaBase: menv.ariaBase,
      fast: fastCols,
      fillRow: opts.fillHandle && last ? last.r1 : -1,
      fillCol: last ? last.c1 : -1,
      modelCell: (row, ri, ci) => {
        // The model of a framework cell does not depend on its row, unless the cell is active, edited, in a range or holds the fill handle.
        // The frame has no hooks and no change marks, so one model is shared by every row of the frame.
        const shareable = menv.rects.length === 0 && ri !== activeRow && ri !== editRow && ri !== fillRow;
        if (shareable) {
          const hit = shared.get(ci);
          if (hit) return hit;
        }
        const m = buildCellModel(menv, row, ri, ci);
        if (shareable && m.content.kind === 'slot') shared.set(ci, m);
        return m;
      },
      utility: (row, ri) => buildUtilityCells(menv, row, ri),
    };
  }

  /** The blocks of sticky group rows and totals, after the frozen rows and in the order the React body keeps them */
  function writeSticky(sticky: ReturnType<NonNullable<ViewOptions<T>['stickyOf']>> | undefined, layout: ColumnLayout<T>, scale: RowScale, afterFrozen: boolean, top: Array<RowRec<T>>, bottom: Array<RowRec<T>>): void {
    const at = (el: HTMLElement, after: Node | null) => {
      if (el.parentNode !== bodyEl || el.previousSibling !== after) bodyEl.insertBefore(el, after ? after.nextSibling : bodyEl.firstChild);
    };
    if (sticky && sticky.top.length > 0) {
      stickyTopEl.style.top = `${headerHeight + frozenHeight}px`;
      syncChildren(stickyTopEl, top.map((r) => r.el));
      at(stickyTopEl, afterFrozen ? frozenEl : rowsEl);
    } else if (stickyTopEl.parentNode) stickyTopEl.remove();
    if (sticky && sticky.bottom.length > 0) {
      stickySpacer.style.height = `${scale.canvasHeight}px`;
      stickyBottomEl.style.bottom = `${bottomHeight}px`;
      syncChildren(stickyBottomEl, bottom.map((r) => r.el));
      const prev = stickyTopEl.parentNode ? stickyTopEl : afterFrozen ? frozenEl : rowsEl;
      at(stickySpacer, prev);
      at(stickyBottomEl, stickySpacer);
    } else {
      stickySpacer.remove();
      stickyBottomEl.remove();
    }
    void layout;
  }

  function patchContext(pinnedZone: boolean): PatchContext<T> {
    return { doc, slots, paramsOf, pinnedZone, slotEpoch, editorSlot: (ci) => Boolean(slots && slots.wantsEditor(geo!.layout.columns[ci])) };
  }

  function acquire(key: string, kind: string): RowRec<T> {
    let rec = pool.get(key);
    if (!rec) {
      rec = new RowRec<T>(doc, key, kind);
      pool.set(key, rec);
    }
    rec.bound = true;
    return rec;
  }

  /** A pinned cell the framework draws sits in the row's second host, so the row's flex children are ordered by column */
  function needsOrder(m: ReturnType<typeof buildRowModel>, pcx: PatchContext<T>): boolean {
    for (const c of m.cells) {
      if (c.zone === 'center') continue;
      if (c.content.kind === 'slot' || (c.content.kind === 'editor' && pcx.editorSlot(c.ci))) return true;
    }
    return false;
  }

  function bindRow(rec: RowRec<T>, menv: ModelEnv<T>, row: GridRow<T>, ri: number, stamp: string, pcx: PatchContext<T>, fast: FastFrame<T> | null): void {
    const version = opts.rowVersion ? opts.rowVersion(row) : 0;
    if (rec.ri === ri && rec.row === row && rec.stamp === stamp && rec.written && rec.version === version) return;
    rec.version = version;
    if (fast && kindKey(row) === 'd') {
      rec.ri = ri;
      rec.row = row;
      rec.stamp = stamp;
      const virt = engine.getVirtualizer();
      bindFastRow(rec, row, ri, fast, pcx, virt.getRowOffset(ri) - menv.scale.rebase, virt.getRowHeight(ri), alignOf);
      for (const h of hooks) h.patchRow?.(rec, rec.model);
      return;
    }
    const m = buildRowModel(menv, row, ri);
    const ordered = needsOrder(m, pcx);
    if (ordered) applyOrder(m, rec, geo!.layout);
    else if (rec.centerOrder) {
      rec.center.style.removeProperty('order');
      rec.centerOrder = '';
    }
    rec.ri = ri;
    rec.row = row;
    rec.stamp = stamp;
    patchRowRec(rec, m, row, pcx);
    for (const h of hooks) h.patchRow?.(rec, m);
  }

  /** Every flex child of the row gets its place in the column flow, so cells a framework draws in a second host sit where the columns put them */
  function applyOrder(m: ReturnType<typeof buildRowModel>, rec: RowRec<T>, layout: ColumnLayout<T>): void {
    let at = 0;
    const set = (c: { style: Record<string, string | number | undefined>; key: string }) => {
      c.style.order = at;
      c.key += `${SEP}o${at}`;
      at++;
    };
    for (const c of m.utility) if (c.zone === 'left') set(c);
    for (const c of m.cells) if (c.zone === 'left') set(c);
    const centerOrder = String(at++);
    if (rec.centerOrder !== centerOrder) {
      rec.center.style.order = centerOrder;
      rec.centerOrder = centerOrder;
    }
    for (const c of m.cells) if (c.zone === 'right') set(c);
    for (const c of m.utility) if (c.zone === 'right') set(c);
    m.key += `${SEP}ordered${layout.leftCount}`;
  }

  function bindPinned(menv: ModelEnv<T>, state: ReturnType<typeof engine.getState>, zone: RowZone, rows: GridRow<T>[], container: HTMLElement): void {
    const list: Array<RowRec<T>> = [];
    const keep = new Set<string>();
    const pcx = patchContext(true);
    rows.forEach((row, i) => {
      const key = `${zone === 'pinnedTop' ? 'pt' : 'pb'}:${String(row.id)}`;
      keep.add(key);
      let rec = pinnedPool.get(key);
      if (!rec) {
        rec = new RowRec<T>(doc, key, zone);
        pinnedPool.set(key, rec);
      }
      const stamp = `${epoch}${SEP}${menv.colStart}${SEP}${menv.colEnd}${SEP}${menv.layout.totalWidth}${SEP}${i}`;
      if (rec.row !== row || rec.stamp !== stamp || rec.model === null) {
        const m = buildRowModel(menv, row, i, zone);
        if (needsOrder(m, pcx)) applyOrder(m, rec, menv.layout);
        rec.ri = i;
        rec.row = row;
        rec.stamp = stamp;
        patchRowRec(rec, m, row, pcx);
      }
      list.push(rec);
    });
    for (const [key, rec] of pinnedPool) {
      if (!key.startsWith(zone === 'pinnedTop' ? 'pt:' : 'pb:') || keep.has(key)) continue;
      pinnedPool.delete(key);
      releaseSlots(rec, slots);
      rec.el.remove();
    }
    syncChildren(container, [...list.map((r) => r.el), ...(zone === 'pinnedBottom' && opts.bottomExtras ? [bottomHost] : [])]);
    void state;
  }

  /** Returns true when a container came or went, so the heights of the chrome need reading */
  function writeContainers(layout: ColumnLayout<T>, scale: RowScale, state: ReturnType<typeof engine.getState>): boolean {
    let toggled = false;
    // The header, the body and the bottom block are as wide as the columns and what the adapter adds past them
    const width = `${opts.contentWidth ?? layout.totalWidth}px`;
    const wantHeader = !opts.hideHeader || state.pinnedTopRows.length > 0 || Boolean(opts.headerExtras);
    const wantBottom = state.pinnedBottomRows.length > 0 || Boolean(opts.bottomExtras);
    if (wantHeader) {
      if (headerEl.parentNode !== host) {
        host.insertBefore(headerEl, bodyEl.parentNode === host ? bodyEl : null);
        toggled = true;
      }
      const children: HTMLElement[] = [];
      if (!opts.hideHeader) children.push(headerHost);
      if (state.pinnedTopRows.length > 0) children.push(pinnedTopEl);
      if (opts.headerExtras) children.push(headerExtraHost);
      syncChildren(headerEl, children);
      headerEl.style.width = width;
      const hs: Record<string, string> = {};
      if (!opts.hideHeader && opts.headerStyle) for (const k of Object.keys(opts.headerStyle)) hs[k] = opts.headerStyle[k];
      syncStyle(headerEl, hs, headerPrev.style);
    } else if (headerEl.parentNode) {
      headerEl.remove();
      toggled = true;
    }
    if (bodyEl.parentNode !== host) host.insertBefore(bodyEl, bottomEl.parentNode === host ? bottomEl : null);
    bodyEl.style.height = `${scale.canvasHeight}px`;
    bodyEl.style.width = width;
    const shift = scale.shift ? `translateY(${scale.shift}px)` : '';
    if (rowsEl.style.transform !== shift) rowsEl.style.transform = shift;
    if (opts.afterExtras) {
      if (afterHost.parentNode !== host || afterHost.previousSibling !== bodyEl) host.insertBefore(afterHost, bodyEl.nextSibling);
    } else if (afterHost.parentNode) afterHost.remove();
    if (wantBottom) {
      if (bottomEl.parentNode !== host) {
        host.appendChild(bottomEl);
        toggled = true;
      }
      bottomEl.style.width = width;
    } else if (bottomEl.parentNode) {
      bottomEl.remove();
      toggled = true;
    }
    return toggled;
  }

  // ---------- events ----------
  const gestureHost = createGestureHost<T>({
    root: host,
    engine,
    view: () => view,
    options: () => opts,
    callbacks: () => callbacks,
    specs: () => gestureSpecs,
    raf: env.raf,
    caf: env.caf,
    now: env.now,
  });
  const dispatcher = createDispatcher<T>({
    root: host,
    engine,
    view: () => view,
    resolve,
    isMac: typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? ''),
    rtl,
    headerFocused: () => Boolean(opts.activeDescendant),
    editing: () => engine.getState().editingCell !== null,
    hooks: () => hooks,
    keyStages: () => ({ adapter: keyHandlers }),
    actions: {},
    callbacks: () => callbacks,
    gesture: (e, hit) => gestureHost.press(e, hit),
    drag: (type, e, hit) => (type === 'dragstart' ? gestureHost.dragStart(e, hit) : type === 'dragover' ? gestureHost.dragOver(e, hit) : gestureHost.drop(e, hit)),
    flush: () => {
      if (dirty) paint();
    },
  });

  /** An event the view reads. What it changes in the engine is drawn once, when the outermost event is done. */
  const run = (type: DomEventType, e: Event): boolean => {
    depth++;
    try {
      return dispatcher(type, e);
    } finally {
      depth--;
      if (depth === 0 && dirty && !destroyed) paint();
    }
  };
  const onScroll = () => {
    mark(Dirty.SCROLL);
    schedule();
  };
  const EVENT_TYPES: DomEventType[] = ['keydown', 'copy', 'cut', 'paste', 'pointerdown', 'mousedown', 'mouseover', 'mouseout', 'click', 'dblclick', 'contextmenu', 'dragstart', 'dragover', 'drop', 'focusin', 'focusout', 'wheel'];
  const nativeListeners: Array<[string, EventListener]> = [];
  if (input.listen) {
    host.addEventListener('scroll', onScroll, { passive: true });
    nativeListeners.push(['scroll', onScroll]);
    for (const type of EVENT_TYPES) {
      const fn: EventListener = (e) => void run(type, e);
      host.addEventListener(type, fn);
      nativeListeners.push([type, fn]);
    }
  }

  // ---------- subscriptions ----------
  unsubscribers.push(
    engine.subscribe(() => {
      mark(Dirty.DATA | Dirty.ROWS | Dirty.COLUMNS | Dirty.SELECTION | Dirty.EDIT);
      paintSoon();
    })
  );
  unsubscribers.push(
    env.observeSize(host, () => {
      mark(Dirty.SIZE);
      schedule();
    })
  );
  unsubscribers.push(
    env.observeSize(headerEl, () => {
      mark(Dirty.SIZE);
      schedule();
    })
  );
  unsubscribers.push(
    env.observeSize(bottomEl, () => {
      mark(Dirty.SIZE);
      schedule();
    })
  );

  // ---------- geometry for hit testing ----------
  const scaleOf = () => drawnScale(host);

  /** Where a column starts, from the start edge of the viewport, and its width */
  function columnSpan(g: Geometry<T>, ci: number): { start: number; width: number } {
    const { layout } = g;
    if (ci < layout.leftCount) return { start: layout.stickyLeft[ci], width: layout.widths[ci] };
    if (ci >= layout.centerEnd) return { start: g.width - layout.stickyRight[ci] - layout.widths[ci], width: layout.widths[ci] };
    return { start: layout.leading + layout.leftWidth + layout.centerOffsets[ci] - g.scrollLeft, width: layout.widths[ci] };
  }

  function columnAt(g: Geometry<T>, x: number, clamp: boolean): number {
    const { layout } = g;
    const n = layout.columns.length;
    if (n === 0) return -1;
    const leftEdge = layout.leading + layout.leftWidth;
    const rightEdge = g.width - layout.rightWidth - layout.trailing;
    if (x < leftEdge && layout.leftCount > 0) {
      for (let ci = 0; ci < layout.leftCount; ci++) if (x < layout.stickyLeft[ci] + layout.widths[ci]) return ci;
      return layout.leftCount - 1;
    }
    if (x >= rightEdge && layout.centerEnd < n) {
      for (let ci = layout.centerEnd; ci < n; ci++) if (x >= g.width - layout.stickyRight[ci] - layout.widths[ci]) return ci;
      return n - 1;
    }
    if (layout.centerEnd <= layout.leftCount) return clamp ? (x < leftEdge ? 0 : n - 1) : -1;
    const at = x - leftEdge + g.scrollLeft;
    let lo = layout.leftCount;
    let hi = layout.centerEnd - 1;
    if (at <= layout.centerOffsets[lo]) return lo;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (layout.centerOffsets[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function hitAt(ri: number, ci: number, zone: CellHit['zone']): CellHit | null {
    const row = engine.getState().visibleRows[ri];
    if (!row) return null;
    const rec = bound.find((r) => r.ri === ri) ?? boundFrozen.find((r) => r.ri === ri);
    const cellEl = rec ? cellElOf(rec, ci) : null;
    return { zone, ri, ci, rowId: row.id, colKey: engine.getState().visibleColumns[ci]?.key ?? null, part: 'cell', cellEl, rowEl: rec?.el ?? bodyEl };
  }

  function cellElOf(rec: RowRec<T>, ci: number): HTMLElement | null {
    const own = rec.fast.get(ci) ?? rec.cells.get(`c${ci}`);
    if (own) return own.el;
    const sr = rec.slotRow;
    if (!sr) return null;
    return (sr.host.querySelector(`[data-ci="${ci}"]`) ?? sr.pinnedHost?.querySelector(`[data-ci="${ci}"]`) ?? null) as HTMLElement | null;
  }

  // ---------- the view ----------
  const view: GridView<T> = {
    update(next) {
      if (destroyed) return;
      let mask: DirtyMask = 0;
      if (next.options && next.options !== opts) {
        const prev = opts;
        let any = false;
        const a = prev as unknown as Record<string, unknown>;
        const b = next.options as unknown as Record<string, unknown>;
        for (const k in b) if (!sameOption(a[k], b[k])) any = true;
        for (const k in a) if (!(k in b)) any = true;
        opts = next.options;
        if (any) mask |= Dirty.OPTIONS | Dirty.COLUMNS | Dirty.ROWS | Dirty.SIZE;
      }
      if ('slots' in next && next.slots !== slots) {
        slots = next.slots;
        slotEpoch++;
        mask |= Dirty.OPTIONS | Dirty.DATA | Dirty.COLUMNS;
      }
      if ('renderCell' in next && next.renderCell !== renderCell) {
        renderCell = next.renderCell;
        slotEpoch++;
        mask |= Dirty.OPTIONS | Dirty.DATA;
      }
      if (next.callbacks) callbacks = next.callbacks;
      if (next.keyHandlers) keyHandlers = next.keyHandlers;
      if (mask) {
        mark(mask);
        paintSoon();
      } else if (opts.rowVersion) paintSoon();
    },
    dispatch(type, e) {
      if (destroyed) return false;
      if (type === 'scroll') {
        onScroll();
        return false;
      }
      return run(type, e);
    },
    flush() {
      if (dirty) paint();
      if (unsorted) {
        if (sortTimer) clearTimeout(sortTimer);
        sortTimer = 0;
        unsorted = !syncOrdered(rowsEl, bound.map((r) => r.el));
      }
    },
    viewport: () => snapshot ?? snapshotNow(),
    subscribeViewport(fn) {
      subscribers.add(fn);
      return () => void subscribers.delete(fn);
    },

    cellAt: (target) => hitFromTarget(target, host, resolve),
    pointToCell(clientX, clientY, o: PointOptions = {}) {
      const g = geo;
      if (!g) return null;
      const state = engine.getState();
      const rowCount = state.visibleRows.length;
      if (rowCount === 0 || g.layout.columns.length === 0) return null;
      const rect = host.getBoundingClientRect();
      const z = scaleOf();
      const x0 = (rtl() ? rect.right - clientX : clientX - rect.left) / z;
      const y0 = (clientY - rect.top) / z - g.headerHeight;
      const inside = x0 >= 0 && x0 < g.width && y0 >= 0 && y0 < g.bodyHeight;
      if (!o.clamp && !inside) return null;
      const y = Math.min(Math.max(y0, 0), Math.max(0, g.bodyHeight - 1));
      const ri = Math.min(rowCount - 1, Math.max(0, engine.getVirtualizer().getRowIndexAtOffset(y < frozenHeight ? y : g.scale.virtualTop + y)));
      const x = Math.min(Math.max(x0, 0), g.width - 1);
      const ci = columnAt(g, x, Boolean(o.clamp));
      if (ci < 0) return null;
      return hitAt(ri, ci, 'body');
    },
    cellRect(ri, ci) {
      const g = geo;
      if (!g) return null;
      const virt = engine.getVirtualizer();
      if (ri < 0 || ri >= engine.getState().visibleRows.length || ci < 0 || ci >= g.layout.columns.length) return null;
      const rect = host.getBoundingClientRect();
      const z = scaleOf();
      const { start, width } = columnSpan(g, ci);
      const x = rtl() ? rect.right - (start + width) * z : rect.left + start * z;
      const y = rect.top + (g.headerHeight + virt.getRowOffset(ri) - (ri < frozenCount ? 0 : g.scale.virtualTop)) * z;
      return new DOMRect(x, y, width * z, virt.getRowHeight(ri) * z);
    },
    getCellEl(ri, ci) {
      const rec = bound.find((r) => r.ri === ri && r.kind !== 'pinnedTop' && r.kind !== 'pinnedBottom') ?? boundFrozen.find((r) => r.ri === ri);
      return rec ? cellElOf(rec, ci) : null;
    },
    getRowEl(ri) {
      return (bound.find((r) => r.ri === ri) ?? boundFrozen.find((r) => r.ri === ri))?.el ?? null;
    },

    scrollToCell(ri, ci, align = 'nearest') {
      const g = geo;
      if (!g || destroyed) return;
      const virt = engine.getVirtualizer();
      const count = engine.getState().visibleRows.length;
      // A frozen row is always in view, and the rows below it start under the frozen block
      if (ri >= frozenCount && ri < count) {
        const offset = virt.getRowOffset(ri);
        const sz = virt.getRowHeight(ri);
        const cur = g.scale.scaled ? g.scale.virtualTop : host.scrollTop;
        let target: number | null = null;
        if (align === 'start') target = offset - frozenHeight;
        else if (align === 'end') target = offset + sz - g.bodyHeight;
        else if (align === 'center') target = offset + sz / 2 - frozenHeight - (g.bodyHeight - frozenHeight) / 2;
        else if (offset - frozenHeight < cur) target = offset - frozenHeight;
        else if (offset + sz > cur + g.bodyHeight) target = offset + sz - g.bodyHeight;
        if (target !== null) host.scrollTop = g.scale.scaled ? Math.max(0, target) / g.scale.ratio : Math.max(0, target);
      }
      const lay = g.layout;
      if (ci >= lay.leftCount && ci < lay.centerEnd) {
        const x0 = lay.centerOffsets[ci];
        const x1 = x0 + lay.widths[ci];
        const visible = Math.max(0, g.width - lay.leading - lay.leftWidth - lay.rightWidth - lay.trailing);
        const current = toLogicalScrollLeft(host.scrollLeft, rtl(), host);
        let next: number | null = null;
        if (align === 'start') next = x0;
        else if (align === 'end') next = x1 - visible;
        else if (align === 'center') next = x0 + (x1 - x0) / 2 - visible / 2;
        else if (x0 < current) next = x0;
        else if (x1 > current + visible) next = x1 - visible;
        if (next !== null) host.scrollLeft = toNativeScrollLeft(Math.max(0, next), rtl(), host);
      }
      mark(Dirty.SCROLL);
      paintSoon();
    },
    scrollBy(dx, dy) {
      const g = geo;
      if (!g || destroyed) return;
      if (dy) host.scrollTop += dy / (g.scale.scaled ? g.scale.ratio : 1);
      if (dx) host.scrollLeft = toNativeScrollLeft(Math.max(0, toLogicalScrollLeft(host.scrollLeft, rtl(), host) + dx), rtl(), host);
      mark(Dirty.SCROLL);
      paintSoon();
    },

    keepAlive(rowId, reason) {
      let set = held.get(rowId);
      if (!set) held.set(rowId, (set = new Set()));
      set.add(reason);
      mark(Dirty.ROWS);
      paintSoon();
      return () => {
        const s = held.get(rowId);
        if (!s) return;
        s.delete(reason);
        if (s.size === 0) held.delete(rowId);
        if (!destroyed) {
          mark(Dirty.ROWS);
          paintSoon();
        }
      };
    },
    invalidate(mask) {
      if (destroyed) return;
      mark(mask);
      if (mask & Dirty.FEATURES) contentBuilders = new Map();
      paintSoon();
    },

    dom,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (rafId) env.caf(rafId);
      if (sortTimer) clearTimeout(sortTimer);
      for (const off of unsubscribers.splice(0)) off();
      gestureHost.destroy();
      for (const [type, fn] of nativeListeners) host.removeEventListener(type, fn);
      for (const rec of pool.values()) releaseSlots(rec, slots);
      for (const rec of pinnedPool.values()) releaseSlots(rec, slots);
      slots?.flush();
      for (const h of hooks) h.dispose?.();
      pool.clear();
      pinnedPool.clear();
      subscribers.clear();
      for (const el of [headerEl, bodyEl, frozenEl, stickyTopEl, stickySpacer, stickyBottomEl, afterHost, bottomEl, bodyLayer, viewportLayer, popupLayer]) el?.remove();
    },
  };

  rebuildHooks();
  // The first paint reads the chrome after it has been attached, so a second one may follow at once
  if (shell === 1) paint();
  else for (let i = 0; i < 3 && dirty && !destroyed; i++) paint();
  return view;
}
