import { formatCellValue, getCellValue, type GridRow, type RowId } from '@cobalt-grid/core';
import { toLogicalScrollLeft } from '@cobalt-grid/core/internal';
import type { FeatureHooks } from './contracts/feature.js';
import type { GestureSpec } from './contracts/gesture.js';
import type { CellModel, CellParams, RowModel } from './contracts/model.js';
import {
  Dirty,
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
import type { HitResolver } from './events.js';
import { computeCenterColumnRange, computeColumnLayout, computeRowScale, type ColumnLayout, type RowScale } from './layout.js';
import type { FeatureState } from './late/features.js';
import type { GeoCtx } from './late/geometry.js';
import type { Blocks } from './late/blocks.js';
import { late, lateLoad, latePreload, type LateName } from './late.js';
import { alignOf, createModelEnv, type ModelEnv } from './model/env.js';
import type { RowZone } from './model/row-model.js';
import { make, syncAttrs, syncChildren, syncOrdered, syncStyle } from './patch/dom-util.js';
import { bindFastRow, type FastFrame } from './patch/fast-row.js';
import type { PatchContext } from './patch/row-patch.js';
import { RowRec } from './patch/row-rec.js';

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

export interface Geometry<T> {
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
  // The frozen rows and the sticky blocks are made by the part that draws them
  let blocks: Blocks | null = null;
  // Hosts that take no box, for what the adapter draws after the pinned bottom rows, after the pinned top rows in the header, and after the body
  const slotHost = () => {
    const el = make(doc, 'div', undefined, { 'data-cg-bottom-slot': '' });
    el.style.display = 'contents';
    return el;
  };
  const bottomHost = slotHost();
  const headerExtraHost = slotHost();
  const afterHost = slotHost();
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
  /** Calls of `hold` that have not returned */
  let holds = 0;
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
  const held = new Map<RowId, Map<string, number>>();
  const subscribers = new Set<(v: ViewportSnapshot) => void>();
  const hostPrev = { attrs: {} as Record<string, string | null>, style: {} as Record<string, string> };
  const headerPrev = { style: {} as Record<string, string> };
  const unsubscribers: Array<() => void> = [];

  // ---------- features ----------
  const installed = new Map<string, FeatureHooks<T>>();
  let hooks: FeatureHooks<T>[] = [];
  const featureState: FeatureState = { loading: new Set(), gestureLoading: new Set() };
  const gestureSpecs: GestureSpec<T>[] = [];
  const rebuildHooks = () => {
    hooks = input.features.map((f) => installed.get(f.id)).filter((h): h is FeatureHooks<T> => h !== undefined);
  };
  /** Installs the features the options need, and the gestures. The code is a part, so a grid with none never holds it. */
  const settleFeatures = () => {
    if (input.features.length === 0 && input.gestures.length === 0 && installed.size === 0) return;
    const F = late.features;
    if (!F) {
      askLate('features');
      return;
    }
    F.settle<T>(
      {
        engine,
        view: () => view,
        opts: () => opts,
        features: input.features,
        gestures: input.gestures,
        installed,
        gestureSpecs,
        adoptCss,
        destroyed: () => destroyed,
        rebuildHooks,
        layout: () => geo!.layout,
        slots: () => slots,
      },
      featureState
    );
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
  /** Asks for a part the grid needs and has not got. The rows are written again when it is in. */
  const asked = new Set<LateName>();
  let poolCount = 0;
  /** The centre columns drawn, as `[start, end)` */
  let colStart0 = 0;
  let colEnd0 = 0;
  function askLate(name: LateName): void {
    if (asked.has(name)) return;
    asked.add(name);
    void lateLoad(name).then((ok) => {
      if (!ok && !destroyed) {
        // The part may be asked for again after a pause, so a grid that needs it is not left without it for good
        setTimeout(() => (asked.delete(name), void (!destroyed && (mark(Dirty.DATA | Dirty.ROWS), paintSoon()))), 1000);
      }
      if (!ok || destroyed || (name !== 'slow' && name !== 'pinned' && name !== 'features' && name !== 'blocks' && name !== 'zoom')) return;
      mark(Dirty.DATA | Dirty.ROWS);
      paintSoon();
    });
  }
  /** Paints now, unless a dispatch is running, which flushes once at the end */
  const paintSoon = () => {
    if (shell > 0) {
      schedule();
      return;
    }
    if (depth > 0 || holds > 0 || painting) return;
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
      role: s.treeData.enabled || s.masterDetail.enabled || s.grouping.columns.length > 0 || (s.pivot.enabled && s.pivot.rowGroupColumns.length > 0) ? 'treegrid' : 'grid',
      tabindex: '0',
      'aria-rowcount': String(s.serverSide.moreRows ? -1 : s.visibleRows.length + (opts.hideHeader ? 0 : 1 + g.layout.bandRows)),
      'aria-colcount': String(g.layout.columns.length),
      'aria-multiselectable': String(engine.getSelectionMode() !== 'single'),
    };
    const extra = opts.hostAttrs;
    if (extra) for (const k of Object.keys(extra)) attrs[k] = extra[k] ?? null;
    const active = s.activeCell;
    const ci = active?.colIndex ?? 0;
    const drawn = active !== null && geoRowDrawn(active.rowIndex) && (ci < g.layout.leftCount || ci >= g.layout.centerEnd || (ci >= colStart0 && ci < colEnd0));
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

  const paramsOf = (row: GridRow<T>, ri: number, ci: number, pinned = false): CellParams<T> => {
    const col = geo!.layout.columns[ci];
    // A pinned row is not among the visible rows, so its cells read their own value and have row index -1
    const value = opts.cellValue && !pinned ? opts.cellValue(ri, ci) : getCellValue(row, col);
    return { value, formattedValue: formatCellValue(value, row, col), row, column: col, rowIndex: pinned ? -1 : ri, colIndex: ci, context: opts.context };
  };

  // A server-side grid has holes where the rows have not come yet. Each is drawn as a loading row, from a placeholder that keeps its identity.
  const placeholders = new Map<number, GridRow<T>>();
  const waiting = (ri: number, serverSide: boolean): GridRow<T> | undefined => {
    if (!serverSide) return undefined;
    let row = placeholders.get(ri);
    // Placeholders of rows far from the window are let go, so a long scroll does not keep them all
    if (placeholders.size > 999) placeholders.clear();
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
      let bodyHeight = Math.max(0, size.height - headerHeight - bottomHeight);
      const total = rowCount === 0 ? 0 : virt.getRowOffset(rowCount - 1) + virt.getRowHeight(rowCount - 1);
      let scale = computeRowScale(total, bodyHeight, scrollTop, opts.zoom);
      // Zooming can change how the scroll bar maps onto the rows, so the rows are put back where they were. A part does it, as the first zoom asks for it.
      if (lastZoom !== opts.zoom) {
        const Z = late.zoom;
        if (Z) {
          lastZoom = opts.zoom;
          // The zoom and the canvas it asks for are put on now, so the window on the rows is measured at its new size and the scroll bar
          // has its new length, which the rows are kept in place for
          host.style.zoom = opts.zoom !== 1 ? String(opts.zoom) : '';
          bodyEl.style.height = `${scale.canvasHeight}px`;
          readSize();
          readChrome();
          bodyHeight = Math.max(0, size.height - headerHeight - bottomHeight);
          const back = Z.restore(host, headerHeight + bottomHeight, total, bodyHeight, opts.zoom, scale, lastVirtualTop, computeRowScale);
          scrollTop = back.scrollTop;
          scale = back.scale;
        } else {
          // The zoom stays unseen, and the position kept, until the part has loaded and puts the rows back
          askLate('zoom');
        }
      } else lastVirtualTop = scale.virtualTop;
      const range = virt.computeViewport(scale.virtualTop, 0, bodyHeight || 1, size.width).rowRange;
      const [colStart, colEnd] = computeCenterColumnRange(layout, scrollLeft, size.width, opts.columnOverscan === Infinity ? Infinity : opts.columnOverscan);
      colStart0 = colStart;
      colEnd0 = colEnd;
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
      // The pool grows with the window and shrinks only when the window is well under it, so a window that flips between two sizes does not remake the rows
      const want = slotCountFor(items.length);
      if (want > poolCount || items.length + 2 <= poolCount - 16) poolCount = want;
      const count = poolCount;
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
      // Rows held by the active cell, an editor or `keepAlive` stay drawn outside the window. A part does it, which a grid that needs no holds never loads.
      const keepers = late.keepAlive && opts.keepRows !== false ? late.keepAlive.keepers(state, rowCount, held) : null;
      let extra = false;
      // A cell that spans rows is drawn by its first row, so that row stays while any of the cell is in view
      const origins = !drawShell && items.length > 0 && late.features && hooks.some((h) => h.span) ? late.features.spanOrigins(hooks, items[0].index, layout.columns.length) : null;
      const kept = origins ? (keepers ? [...keepers, ...origins] : origins) : keepers;
      if (kept) for (const ri of kept) {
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
      // The frozen rows and the sticky copies are drawn from the top of their own blocks, by a part that loads when a grid has them
      if (!drawShell && (frozenCount > 0 || opts.stickyOf || blocks)) {
        const B = late.blocks;
        if (!B) askLate('blocks');
        else {
          blocks ??= B.create(doc);
          boundFrozen = B.draw({
            blocks,
            opts,
            rows: state.visibleRows,
            virt,
            bodyEl,
            rowsEl,
            virtualTop: scale.virtualTop,
            canvasHeight: scale.canvasHeight,
            bodyHeight,
            headerHeight,
            bottomHeight,
            frozenCount,
            frozenHeight,
            menv,
            stamp,
            pcx,
            used,
            bind: (key, ri, env, st) => {
              const row = state.visibleRows[ri];
              const rec = acquire(key, kindKey(row));
              bindRow(rec, env, row, ri, st, pcx, null);
              return rec;
            },
          });
        }
      }
      // Elements that left the window leave the DOM. Spares and stale holds are destroyed.
      for (const [key, rec] of pool) {
        if (used.has(rec)) continue;
        rec.bound = false;
        const slot = key.startsWith('keep:') || key.startsWith('fz:') || key.startsWith('st:') || key.startsWith('sb:') ? Infinity : Number(key.slice(key.indexOf(':') + 1));
        if (slot >= count) {
          pool.delete(key);
          late.slow?.releaseSlots(rec, slots);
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
      if (fast?.slowWanted) askLate('slow');
      bindPinned(menv, state, 'pinnedTop', state.pinnedTopRows, pinnedTopEl);
      bindPinned(menv, state, 'pinnedBottom', state.pinnedBottomRows, bottomEl);
      writeHost(geo);
      if ((toggled || (frame === 0 && !afterShell)) && readChrome()) mark(Dirty.SIZE);
      if (drawShell) {
        // Only the containers are drawn. The rows come in the next frame, so a layout the adapter forces now does not cover them.
        dirty |= wasDirty;
        schedule();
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

  /**
   * What the fast path needs of this frame, or null when a row must go through its model: a feature hook may decorate any cell, the app
   * may draw cells itself, and validation and change marks are written by the model. Only the cells of plain columns are written
   * directly. Framework content, boxes, and cells with a pinned framework cell in the row go through the model.
   */
  function fastFrame(menv: ModelEnv<T>, layout: ColumnLayout<T>, state: ReturnType<typeof engine.getState>, colStart: number, colEnd: number): FastFrame<T> | null {
    if (renderCell || opts.change || opts.rowResize || opts.dragWholeRow || opts.dropMark || opts.dragOverRowId != null) return null;
    for (const _ in state.validationErrors) return null;
    // A hook with a row-level part, or a cell part with no column rule, may touch any cell of any row
    for (const h of hooks) if (h.rowKind || h.rowModel || h.span || h.maxColSpan || h.patchRow || h.measure || h.layout || ((h.cellModel || h.cellContent) && !h.columns)) return null;
    const fastCols: boolean[] = new Array(layout.columns.length);
    for (let ci = 0; ci < layout.columns.length; ci++) {
      const col = layout.columns[ci];
      const pinned = ci < layout.leftCount || ci >= layout.centerEnd;
      const wantsSlot = slots !== undefined && (slots.wantsCell('cell', col) || slots.wantsEditor(col));
      if (wantsSlot && pinned) return null;
      fastCols[ci] = !wantsSlot && col.dataType !== 'boolean' && !(col as { rowHeader?: boolean }).rowHeader && !hooks.some((h) => h.columns?.(col));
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
        // With no hooks and no change marks, one model is shared by every row of the frame.
        const shareable = hooks.length === 0 && menv.rects.length === 0 && ri !== activeRow && ri !== editRow && ri !== fillRow;
        if (shareable) {
          const hit = shared.get(ci);
          if (hit) return hit;
        }
        const m = late.slow!.buildCellModel(menv, row, ri, ci);
        if (shareable && m.content.kind === 'slot') shared.set(ci, m);
        return m;
      },
      utility: (row, ri) => late.slow!.buildUtilityCells(menv, row, ri),
    };
  }

  function patchContext(pinnedZone: boolean): PatchContext<T> {
    return { doc, slots, paramsOf: (row, ri, ci) => paramsOf(row, ri, ci, pinnedZone), pinnedZone, slotEpoch, editorSlot: (ci) => Boolean(slots && slots.wantsEditor(geo!.layout.columns[ci])) };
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
  function needsOrder(m: RowModel, pcx: PatchContext<T>): boolean {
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
      return;
    }
    const S = late.slow;
    if (!S) {
      // The model path is a part that loads when a grid needs it. The row is written when it is in.
      askLate('slow');
      return;
    }
    const m = S.buildRowModel(menv, row, ri);
    const ordered = needsOrder(m, pcx);
    if (ordered) applyOrder(m, rec, geo!.layout);
    else if (rec.centerOrder) {
      rec.center.style.removeProperty('order');
      rec.centerOrder = '';
    }
    rec.ri = ri;
    rec.row = row;
    rec.stamp = stamp;
    S.patchRowRec(rec, m, row, pcx);
    for (const h of hooks) h.patchRow?.(rec, m);
  }

  /** Every flex child of the row gets its place in the column flow, so cells a framework draws in a second host sit where the columns put them */
  function applyOrder(m: RowModel, rec: RowRec<T>, layout: ColumnLayout<T>): void {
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
    // The bottom block also holds what the adapter draws there, which is put in place without the pinned part
    if (zone === 'pinnedBottom' && opts.bottomExtras && rows.length === 0 && pinnedPool.size === 0) {
      if (bottomHost.parentNode !== container) container.appendChild(bottomHost);
      return;
    }
    if (rows.length === 0 && pinnedPool.size === 0) return;
    const P = late.pinned;
    // The pinned rows are a part that loads when a grid has some. They are drawn when it is in.
    if (!P) {
      if (rows.length > 0) askLate('pinned');
      return;
    }
    P.bindPinned({ doc, slots, pool: pinnedPool, epoch, pcx: patchContext(true), needsOrder, applyOrder, bottomHost: opts.bottomExtras ? bottomHost : undefined, rowVersion: opts.rowVersion }, menv, zone, rows, container);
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
  let gestures: ReturnType<NonNullable<typeof late.events>['createGestureHost']> | null = null;
  let dispatcher: ((type: DomEventType, e: Event) => boolean) | null = null;
  /** The dispatcher is a part that loads with the first event, or when the view is asked to listen */
  const dispatcherOf = (): ((type: DomEventType, e: Event) => boolean) | null => {
    const E = late.events;
    if (!E) return null;
    const gestureHost = (gestures ??= E.createGestureHost<T>({
      root: host,
      engine,
      view: () => view,
      options: () => opts,
      callbacks: () => callbacks,
      specs: () => gestureSpecs,
      raf: env.raf,
      caf: env.caf,
      now: env.now,
    }));
    return (dispatcher ??= E.createDispatcher<T>({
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
    }));
  };

  /** An event the view reads. What it changes in the engine is drawn once, when the outermost event is done. */
  const run = (type: DomEventType, e: Event): boolean => {
    const d = dispatcherOf();
    if (!d) {
      askLate('events');
      return false;
    }
    depth++;
    try {
      return d(type, e);
    } finally {
      depth--;
      if (depth === 0 && holds === 0 && dirty && !destroyed) paint();
    }
  };
  const onScroll = () => {
    mark(Dirty.SCROLL);
    schedule();
  };
  const nativeListeners: Array<[string, EventListener]> = [];
  let listening = false;
  const listen = () => {
    const E = late.events;
    if (listening || destroyed || !E) return;
    listening = true;
    for (const type of E.EVENT_TYPES) {
      const fn: EventListener = (e) => void run(type, e);
      host.addEventListener(type, fn);
      nativeListeners.push([type, fn]);
    }
  };
  if (input.listen) {
    host.addEventListener('scroll', onScroll, { passive: true });
    nativeListeners.push(['scroll', onScroll]);
    // The dispatcher is a part. It is asked for at once, and the listeners are added when it is in.
    if (late.events) listen();
    else void lateLoad('events').then(listen);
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
  const geoCtx = (): GeoCtx<T> => ({ host, engine, geo, bound, boundFrozen, frozenCount, frozenHeight, stickyOf: opts.stickyOf, bodyEl, rtl: rtl(), cellElOf });

  function cellElOf(rec: RowRec<T>, ci: number): HTMLElement | null {
    const own = rec.fast.get(ci) ?? rec.cells.get(`c${ci}`);
    if (own) return own.el;
    const sr = rec.slotRow;
    if (!sr) return null;
    for (const slot of sr.cells.values()) if (slot.model.ci === ci) return slot.host.querySelector<HTMLElement>(`[data-ci="${ci}"]`);
    return null;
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
      // A grid that came to need a feature has it added. The ones it needs are installed on the next frame.
      if (next.features && next.features !== input.features) {
        input.features = next.features;
        rebuildHooks();
        mask |= Dirty.FEATURES | Dirty.DATA | Dirty.COLUMNS | Dirty.ROWS;
      }
      // Gestures an adapter adds once a pointer is over the grid are installed on the next frame
      if (next.gestures && next.gestures !== input.gestures) {
        input.gestures = next.gestures;
        mark(Dirty.FEATURES);
        paintSoon();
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
    hold(fn, later = false) {
      holds++;
      try {
        return fn();
      } finally {
        holds--;
        if (holds === 0 && depth === 0 && dirty && !destroyed) {
          if (later) schedule();
          else paint();
        }
      }
    },
    flush() {
      if (dirty && holds === 0) paint();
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

    cellAt: (target) => late.events?.hitFromTarget(target, host, resolve) ?? null,
    // These are a part that loads when they are first called. Until it is in, a point or a rect has no answer.
    pointToCell(clientX, clientY, o: PointOptions = {}) {
      if (!late.geometry) askLate('geometry');
      return late.geometry?.pointToCell(geoCtx(), clientX, clientY, o) ?? null;
    },
    cellRect(ri, ci) {
      if (!late.geometry) askLate('geometry');
      return late.geometry?.cellRect(geoCtx(), ri, ci) ?? null;
    },
    getCellEl(ri, ci) {
      const rec = bound.find((r) => r.ri === ri && r.kind !== 'pinnedTop' && r.kind !== 'pinnedBottom') ?? boundFrozen.find((r) => r.ri === ri);
      return rec ? cellElOf(rec, ci) : null;
    },
    getRowEl(ri) {
      return (bound.find((r) => r.ri === ri) ?? boundFrozen.find((r) => r.ri === ri))?.el ?? null;
    },

    scrollToCell(ri, ci, align = 'nearest') {
      if (destroyed) return;
      const G = late.geometry;
      // Called before the part is in: the scroll is made when it arrives
      if (!G) {
        void lateLoad('geometry').then((ok) => ok && view.scrollToCell(ri, ci, align));
        return;
      }
      const top = host.scrollTop;
      const left = host.scrollLeft;
      G.scrollToCell(geoCtx(), ri, ci, align);
      // A cell already in view moves nothing, so there is nothing to draw
      if (host.scrollTop === top && host.scrollLeft === left) return;
      mark(Dirty.SCROLL);
      paintSoon();
    },
    scrollBy(dx, dy) {
      if (destroyed) return;
      const G = late.geometry;
      if (!G) {
        void lateLoad('geometry').then((ok) => ok && view.scrollBy(dx, dy));
        return;
      }
      G.scrollBy(geoCtx(), dx, dy);
      mark(Dirty.SCROLL);
      paintSoon();
    },

    keepAlive(rowId, reason) {
      let release: (() => void) | null = null;
      let cancelled = false;
      const changed = () => {
        mark(Dirty.ROWS);
        if (!destroyed) paintSoon();
      };
      const go = () => {
        if (!cancelled && !destroyed && late.keepAlive) release = late.keepAlive.hold(held, rowId, reason, changed);
      };
      // The part loads with the first hold, so the hold takes hold when it is in
      if (late.keepAlive) go();
      else void lateLoad('keepAlive').then(go);
      return () => {
        cancelled = true;
        release?.();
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
      gestures?.destroy();
      for (const [type, fn] of nativeListeners) host.removeEventListener(type, fn);
      for (const rec of pool.values()) late.slow?.releaseSlots(rec, slots);
      for (const rec of pinnedPool.values()) late.slow?.releaseSlots(rec, slots);
      slots?.flush();
      for (const h of installed.values()) h.dispose?.();
      pool.clear();
      pinnedPool.clear();
      subscribers.clear();
      if (blocks) late.blocks?.remove(blocks);
      for (const el of [headerEl, bodyEl, afterHost, bottomEl, bodyLayer, viewportLayer, popupLayer]) el?.remove();
    },
  };

  rebuildHooks();
  // The parts a grid is likely to need are asked for once the first frame is drawn
  if (!late.slow || !late.geometry) latePreload('slow', 'geometry', 'events');
  // The first paint reads the chrome after it has been attached, so a second one may follow at once
  if (shell === 1) paint();
  else for (let i = 0; i < 3 && dirty && !destroyed; i++) paint();
  return view;
}
