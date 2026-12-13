import React, { createContext, memo, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { ColumnDef, GridEngine, GridRow } from '@cobalt-grid/core';
import type { BodySlotHost, CellParams, CellSlot, DomEventType, GridView, SlotRow, ViewportSnapshot } from '@cobalt-grid/dom/internal';
import { createGridView } from '@cobalt-grid/dom/view';
import { expandMark, rowFeatures } from '@cobalt-grid/dom/row-features';
import { fillHandleGesture, rangeDragGesture, rowDragGesture, rowResizeGesture } from '@cobalt-grid/dom/gestures';
import { selectionMarks } from '@cobalt-grid/dom/selection-marks';
// The body draws at once, so it holds every part of the view in its own part, and none of them loads later
import '@cobalt-grid/dom/late-all';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { CellShell, VNodeView } from './CellShell.js';
import { renderCellEditor, type CobaltGridColumn, type RowContext } from './GridRow.js';
import { frameworkContent } from './dom-features/index.js';
import { bodyFeatures } from './dom-features/late.js';
import { UtilContent } from './UtilSlots.js';
import { builtinContent, RowContent, userContent, wantsRowOf, type BodyBridge, type DomViewportProps } from './DomBody.js';

// The live part of the body drawn by the shared renderer: the view that draws the rows into the viewport, and the layer that draws what
// the app brings (custom cells, editors, the content of whole rows) into the rows the view makes. It loads after the first render. Until
// it has, and on a server, `DomBody` draws the same rows as static markup.

type Listener = () => void;

/** The key of each host the view made, so a cell's portal keeps its state while the hosts around it come and go */
const hostKeys = new WeakMap<HTMLElement, number>();
let nextHostKey = 0;
const hostKey = (host: HTMLElement): string => {
  let key = hostKeys.get(host);
  if (key === undefined) hostKeys.set(host, (key = nextHostKey++));
  return String(key);
};

const BridgeContext = createContext<BodyBridge<never> | null>(null);
const StoreContext = createContext<BodySlotStore<never> | null>(null);



/** Keeps the framework content of each recycled row the view made, and tells the layer when one changes. */
export class BodySlotStore<T> implements BodySlotHost<T> {
  readonly #rows = new Map<string, SlotRow<T>>();
  readonly #versions = new Map<string, number>();
  readonly #pending = new Set<string>();
  readonly #listeners = new Set<Listener>();
  readonly #rowListeners = new Map<string, Set<Listener>>();
  #ids: string[] = [];
  #idsChanged = false;
  /** What the cells draw, set by the adapter */
  public wantCell: (col: ColumnDef<T>) => boolean = () => false;

  wantsCell = (kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>): boolean => (kind === 'cell' ? this.wantCell(col) : kind === 'groupCell' ? Boolean((col as CobaltGridColumn<T>).groupCellRenderer) : this.wantRow('loadingCell'));
  /** Which whole-row content the grid draws itself, set by the adapter */
  wantRow: (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell') => boolean = () => false;
  wantsRow = (kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell'): boolean => this.wantRow(kind);
  wantsEditor = (): boolean => true;

  attachRow(row: SlotRow<T>): void {
    this.#rows.set(row.id, row);
    this.#versions.set(row.id, row.version);
    this.#ids = [...this.#rows.keys()];
    this.#idsChanged = true;
  }
  updateRow(row: SlotRow<T>): void {
    this.#pending.add(row.id);
  }
  detachRow(row: SlotRow<T>): void {
    this.#rows.delete(row.id);
    this.#versions.delete(row.id);
    this.#pending.delete(row.id);
    this.#rowListeners.delete(row.id);
    this.#ids = [...this.#rows.keys()];
    this.#idsChanged = true;
  }
  flush(): void {
    if (this.#pending.size > 0) {
      for (const id of this.#pending) {
        const row = this.#rows.get(id);
        if (!row) continue;
        this.#versions.set(id, row.version);
        for (const l of this.#rowListeners.get(id) ?? []) l();
      }
      this.#pending.clear();
    }
    if (this.#idsChanged) {
      this.#idsChanged = false;
      for (const l of this.#listeners) l();
    }
  }
  subscribeIds = (fn: Listener): (() => void) => {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  };
  idsSnapshot = (): string[] => this.#ids;
  row = (id: string): SlotRow<T> | undefined => this.#rows.get(id);
  version = (id: string): number => this.#versions.get(id) ?? 0;
  subscribeRow = (id: string, fn: Listener): (() => void) => {
    let set = this.#rowListeners.get(id);
    if (!set) this.#rowListeners.set(id, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  };
}



interface UserCellProps<T> {
  params: CellParams<T>;
  renderCell: BodyBridge<T>['renderCell'];
  /** Counts up when the params changed. Only these props make the renderer run again, so a selection change does not. */
  rev: number;
  bridgeRev: number;
  /** The cell of a group row, which `groupCellRenderer` draws */
  group?: boolean;
}

/** The user's renderer, run in this component's own render so hooks in it work. It draws again only when its params or renderer change. */
const UserCell = memo(function UserCell<T>({ params, renderCell, group }: UserCellProps<T>) {
  return <>{userContent(params, renderCell, undefined, group)}</>;
}) as <T>(p: UserCellProps<T>) => React.ReactElement;

function EditorBody<T>({ params, rowCtx }: { params: CellParams<T>; rowCtx: RowContext<T>; tick: number }) {
  return <>{renderCellEditor(rowCtx, params.row, params.column, params.rowIndex, params.colIndex)}</>;
}

interface CellViewProps<T> {
  slot: CellSlot<T>;
  rowCtx: RowContext<T>;
  renderCell: BodyBridge<T>['renderCell'];
  mrev: number;
  prev: number;
  bridgeRev: number;
  /** Counts up when the context the cells read changed */
  ctxRev: number;
  tick: number;
  /** The app's mark for the expand button in this cell's wrap */
  icon?: React.ReactNode;
}

/** What a cell of a row still loading draws: what `renderLoadingCell` gives, or the grey bar */
function loadingContent<T>(params: CellParams<T>, rowCtx: RowContext<T>): React.ReactNode {
  const { rowIndex, colIndex, column, context } = params;
  return rowCtx.renderLoadingCell?.({ rowIndex, colIndex, column, context }) ?? <span className="cg-skeleton" style={{ width: `${35 + ((rowIndex * 7 + colIndex * 13) % 50)}%` }} />;
}

/** One cell the framework draws: its element from the model, and its content from the user's renderer or editor. */
const CellSlotView = memo(function CellSlotView<T>({ slot, rowCtx, renderCell, bridgeRev, tick, icon }: CellViewProps<T>) {
  const builtin = slot.kind === 'cell' && !(slot.params.column as CobaltGridColumn<T>).cellRenderer && !renderCell;
  const content =
    slot.kind === 'editor' ? (
      <EditorBody params={slot.params} rowCtx={rowCtx} tick={tick} />
    ) : slot.kind === 'loadingCell' ? (
      loadingContent(slot.params, rowCtx)
    ) : builtin ? (
      builtinContent(slot.params, rowCtx, slot.model.attrs['data-ci'] !== undefined)
    ) : (
      <UserCell params={slot.params} renderCell={renderCell} rev={slot.paramsRev} bridgeRev={bridgeRev} group={slot.kind === 'groupCell'} />
    );
  return (
    <CellShell model={slot.model} icon={icon}>
      {content}
    </CellShell>
  );
}) as <T>(p: CellViewProps<T>) => React.ReactElement;

/** One portal target pair: draws the framework cells of a recycled row, and draws again when its version changes. */
const RowSlot = memo(function RowSlot({ id }: { id: string }) {
  const store = useContext(StoreContext) as unknown as BodySlotStore<Record<string, unknown>>;
  const bridge = useContext(BridgeContext) as unknown as BodyBridge<Record<string, unknown>>;
  useSyncExternalStore(
    (fn) => store.subscribeRow(id, fn),
    () => store.version(id)
  );
  const sr = store.row(id);
  if (!sr || !bridge) return null;
  const byHost = new Map<HTMLElement, Array<[number, React.ReactNode]>>();
  // A tree or detail mark goes in the button of the first cell. When the app draws that cell, React draws the button too, so the mark goes in it here, where the app's renderer cannot overwrite it.
  const inCell = sr.icon !== undefined && (sr.icon.params as { kind: string }).kind !== 'group' && [...sr.cells.values()].some((c) => c.model.ci === 0 && c.model.wrap !== undefined);
  for (const s of sr.cells.values()) {
    const node = (
      <CellSlotView<Record<string, unknown>>
        key={s.key}
        slot={s}
        rowCtx={bridge.rowCtx}
        renderCell={bridge.renderCell}
        mrev={s.modelRev}
        prev={s.paramsRev}
        bridgeRev={bridge.rev}
        ctxRev={bridge.ctxRev}
        tick={s.kind === 'editor' ? bridge.editTick : 0}
        icon={inCell && s.model.ci === 0 && sr.icon ? <ExpandIcon icon={sr.icon} rowCtx={bridge.rowCtx} /> : undefined}
      />
    );
    // The cells that follow each other share a host, which the view keeps among the row's cells in column order
    const list = byHost.get(s.host);
    if (list) list.push([s.model.ci, node]);
    else byHost.set(s.host, [[s.model.ci, node]]);
  }
  return (
    <>
      {[...byHost].map(([host, list]) => createPortal(list.sort((a, b) => a[0] - b[0]).map((x) => x[1]), host, hostKey(host)))}
      {sr.icon && sr.iconHost && !inCell ? createPortal(<ExpandIcon icon={sr.icon} rowCtx={bridge.rowCtx} />, sr.iconHost) : null}
      {sr.row && sr.rowHost ? createPortal(<RowContent row={sr.row} rowCtx={bridge.rowCtx} />, sr.rowHost) : null}
    </>
  );
});



/** The mark the app draws in the button that opens a group, a tree node or a detail row. It runs in this component's render, so hooks in it work. */
function ExpandIcon<T>({ icon, rowCtx }: { icon: NonNullable<SlotRow<T>['icon']>; rowCtx: RowContext<T> }) {
  const { row, rowIndex, kind, expanded } = icon.params as { row: GridRow<T>; rowIndex: number; kind: 'group' | 'tree' | 'detail'; expanded: boolean };
  const defaultNode = <VNodeView node={expandMark(row, expanded)} />;
  return <>{rowCtx.renderExpandIcon?.({ row, rowIndex, kind, expanded, loading: row.loadingChildren === true, failed: row.childrenError === true, defaultNode })}</>;
}



/** Draws every portal target of a view. It renders no element of its own. */
function SlotLayer<T>({ store, bridge }: { store: BodySlotStore<T>; bridge: BodyBridge<T> }) {
  const ids = useSyncExternalStore(store.subscribeIds, store.idsSnapshot);
  return (
    <StoreContext.Provider value={store as unknown as BodySlotStore<never>}>
      <BridgeContext.Provider value={bridge as unknown as BodyBridge<never>}>
        {ids.map((id) => (
          <RowSlot key={id} id={id} />
        ))}
      </BridgeContext.Provider>
    </StoreContext.Provider>
  );
}



/** The checkbox of a row, and the other marks the grid draws, answer to a click here. They are not cells. */
function markOf(e: React.MouseEvent): HTMLElement | null {
  return e.target instanceof Element ? e.target.closest<HTMLElement>('[data-cg-part]') : null;
}
/** A button the grid drew with an action (open a group, a tree node, a detail row) works on its own, and starts no selection */
const onAction = (e: React.SyntheticEvent): boolean => e.target instanceof Element && e.target.closest('.cg-body [data-cg-action]') !== null;
/** A pinned row sits in the header or below the body, not in `.cg-body` */
const inPinned = (e: React.SyntheticEvent): boolean => e.target instanceof Element && e.target.closest('.cg-pinned-rows') !== null;
const inBody = (e: React.SyntheticEvent): boolean => e.target instanceof Element && e.target.closest('.cg-body') !== null;

export function LiveViewport<T>(p: DomViewportProps<T>) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<GridView<T> | null>(null);
  const [store] = useState(() => new BodySlotStore<T>());
  const latest = useRef(p);
  latest.current = p;
  const [view, setView] = useState<GridView<T> | null>(null);
  const renderCell = p.rowCtx.renderCell;
  const rev = useRef({ fn: renderCell, n: 0 });
  if (rev.current.fn !== renderCell) rev.current = { fn: renderCell, n: rev.current.n + 1 };
  store.wantCell = (col) => Boolean((col as CobaltGridColumn<T>).cellRenderer) || Boolean(latest.current.rowCtx.renderCell) || frameworkContent(col);
  store.wantRow = (kind) => wantsRowOf(latest.current.rowCtx, kind);

  useIsomorphicLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const cur = latest.current;
    // The static viewport this one replaces had been scrolled, and may have had the focus
    const carried = cur.carry?.current ?? null;
    const v = createGridView<T>(host, {
      engine: cur.engine,
      options: cur.options,
      slots: store,
      listen: false,
      deferFirstPaint: !cur.syncFirstPaint,
      callbacks: {
        editDeps: () => ({}) as never,
        clipboard: () => ({}) as never,
        onFill: (source, target, revert) => latest.current.gestures?.onFill?.(source, target, revert),
        onRowResized: (r) => latest.current.gestures?.onRowResized?.(r),
        rowDrag: {
          canDrag: (row) => latest.current.gestures?.rowDrag?.canDrag(row) ?? false,
          start: (row, e) => latest.current.gestures?.rowDrag?.start(row, e as unknown as React.DragEvent),
          over: (e) => latest.current.gestures?.rowDrag?.over(e as unknown as React.DragEvent),
          drop: (e) => latest.current.gestures?.rowDrag?.drop(e as unknown as React.DragEvent),
          end: (e) => latest.current.gestures?.rowDrag?.end(e as unknown as React.DragEvent),
        },
      },
      features: [selectionMarks<T>(), ...(bodyFeatures as never[]), ...rowFeatures<T>()] as never,
      editors: [],
      // React selects the pressed cell in its own mouse handlers, so the range drag only follows the pointer
      gestures: [rangeDragGesture<T>({ press: false }), fillHandleGesture<T>(), rowResizeGesture<T>(), rowDragGesture<T>()],
      keyHandlers: [],
      adoptCss: () => undefined,
    });
    viewRef.current = v;
    // The rows may not be drawn yet, and a viewport with no content cannot scroll, so the position is set again at the first frame
    let restore = carried;
    const scrollBack = () => {
      if (!restore) return;
      host.scrollTop = restore.top;
      host.scrollLeft = restore.left;
    };
    if (carried) {
      scrollBack();
      if (carried.focused) host.focus({ preventScroll: true });
      cur.carry!.current = null;
    }
    cur.viewportRef.current = host;
    cur.headerRef.current = v.dom.header as HTMLDivElement;
    cur.bottomRef.current = v.dom.bottom as HTMLDivElement;
    const off = v.subscribeViewport((snap: ViewportSnapshot) => {
      if (restore) {
        scrollBack();
        restore = null;
      }
      latest.current.onFrame(snap);
    });
    // A view that drew its rows reports them now. One that defers them reports them when it draws, through the subscription.
    if (cur.syncFirstPaint) cur.onFrame(v.viewport());
    cur.onView(v);
    setView(v);
    return () => {
      off();
      latest.current.onView(null);
      if (latest.current.viewportRef.current === host) latest.current.viewportRef.current = null;
      latest.current.headerRef.current = null;
      latest.current.bottomRef.current = null;
      viewRef.current = null;
      v.destroy();
    };
  }, [store, p.engine]);

  // After every commit: the view compares its options and draws only when they changed
  useIsomorphicLayoutEffect(() => {
    viewRef.current?.update({ options: p.options });
  });

  // A press a gesture took is the gesture's, so the grid's own mouse handlers stand down for it until the pointer is released
  const taken = useRef(false);
  useEffect(() => {
    const release = () => {
      taken.current = false;
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    return () => {
      window.removeEventListener('pointerup', release, true);
      window.removeEventListener('pointercancel', release, true);
    };
  }, []);

  // The row context is one object that changes in place, so the cells that read it run again when what they read changed
  const { readOnly, t, locale, treeEnabled } = p.rowCtx;
  const ctx = useRef({ readOnly, t, locale, treeEnabled, n: 0 });
  if (ctx.current.readOnly !== readOnly || ctx.current.t !== t || ctx.current.locale !== locale || ctx.current.treeEnabled !== treeEnabled) ctx.current = { readOnly, t, locale, treeEnabled, n: ctx.current.n + 1 };
  const bridge: BodyBridge<T> = { rowCtx: p.rowCtx, renderCell, rev: rev.current.n, ctxRev: ctx.current.n, editTick: p.editTick };
  const fwd = (type: DomEventType, legacy?: (e: never) => void) => (e: React.SyntheticEvent) => {
    viewRef.current?.dispatch(type, e.nativeEvent);
    legacy?.(e as never);
  };
  const h = p.handlers;
  const body = (fn: (e: never) => void) => (e: React.SyntheticEvent) => {
    if (inBody(e)) fn(e as never);
  };
  const onMouseDown = (e: React.MouseEvent) => {
    // A box the grid drew in a cell works on its own, and starts no selection
    const part = markOf(e)?.getAttribute('data-cg-part');
    if ((part === 'rowSelect' || part === 'copyButton' || part === 'readMoreButton') && inBody(e)) return;
    if (onAction(e)) return;
    // The row's resize edge is a gesture's. A press a gesture took, such as a fill, is too.
    if (part === 'rowResizeEdge' || taken.current) return;
    body(h.onMouseDown)(e);
  };
  const onClick = (e: React.MouseEvent) => {
    const mark = markOf(e);
    if (mark?.getAttribute('data-cg-part') === 'rowSelect' && inPinned(e)) {
      const s = latest.current.engine.getState();
      const id = mark.closest<HTMLElement>('[data-pid]')?.dataset.pid;
      const row = [...s.pinnedTopRows, ...s.pinnedBottomRows].find((r) => String(r.id) === id);
      if (row) p.rowCtx.toggleRowSelected(row, -1, false);
      return;
    }
    // The view runs the buttons of a cell, and a click on one is not a click on the cell
    const markPart = mark?.getAttribute('data-cg-part');
    if ((markPart === 'copyButton' || markPart === 'readMoreButton') && inBody(e)) return;
    if (mark?.getAttribute('data-cg-part') === 'rowSelect' && inBody(e)) {
      const rowEl = mark.closest<HTMLElement>('[data-ri]');
      const ri = rowEl ? Number(rowEl.dataset.ri) : -1;
      const row = latest.current.engine.getState().visibleRows[ri];
      if (row) p.rowCtx.toggleRowSelected(row, ri, e.shiftKey);
      return;
    }
    // A box in a boolean cell sets the value, as its change did
    if (mark?.getAttribute('data-cg-part') === 'cellCheckbox' && mark instanceof HTMLInputElement && inBody(e)) {
      const ri = Number(mark.closest<HTMLElement>('[data-ri]')?.dataset.ri ?? -1);
      const ci = Number(mark.closest<HTMLElement>('[data-ci]')?.dataset.ci ?? -1);
      const row = latest.current.engine.getState().visibleRows[ri];
      const col = latest.current.engine.getState().visibleColumns[ci];
      if (row && col) p.rowCtx.setCellValue(row, col, mark.checked);
      return;
    }
    if (onAction(e)) return;
    if (h.onClick) body(h.onClick)(e);
  };
  const onDoubleClick = (e: React.MouseEvent) => {
    // Twice on a row's resize edge sets the height back
    if (markOf(e)?.getAttribute('data-cg-part') === 'rowResizeEdge' && inBody(e)) {
      const ri = Number(markOf(e)?.closest<HTMLElement>('[data-ri]')?.dataset.ri ?? -1);
      const row = latest.current.engine.getState().visibleRows[ri];
      if (row) p.rowCtx.rowResizeClear?.(row);
      return;
    }
    if (!onAction(e)) body(h.onDoubleClick)(e);
  };
  return (
    <div
      ref={hostRef}
      className="cg-viewport"
      data-cg-live=""
      onScroll={fwd('scroll')}
      onKeyDown={fwd('keydown', h.onKeyDown)}
      onCopy={fwd('copy', h.onCopy)}
      onCut={fwd('cut', h.onCut)}
      onPaste={fwd('paste', h.onPaste)}
      onPointerDown={(e) => {
        if (inBody(e) && viewRef.current?.dispatch('pointerdown', e.nativeEvent)) taken.current = true;
      }}
      onMouseDown={fwd('mousedown', onMouseDown)}
      onDragStart={fwd('dragstart')}
      onDragOver={fwd('dragover')}
      onDrop={fwd('drop')}
      onMouseOver={fwd('mouseover', body(h.onMouseOver))}
      onClick={fwd('click', onClick)}
      onDoubleClick={fwd('dblclick', onDoubleClick)}
      onContextMenu={fwd('contextmenu', (e) => (inPinned(e) ? h.onPinnedContextMenu?.(e as React.MouseEvent) : body(h.onContextMenu)(e)))}
    >
      <SlotLayer store={store} bridge={bridge} />
      {view && (p.options.rowSelectSlot || p.options.rowDragSlot) ? <UtilLayer<T> view={view} engine={p.engine} rowCtx={p.rowCtx} /> : null}
      {view && p.header ? createPortal(p.header, view.dom.headerHost) : null}
      {view && p.bodyExtras ? createPortal(p.bodyExtras, view.dom.body) : null}
      {view && p.pieces?.bottom ? createPortal(p.pieces.bottom, view.dom.bottomHost) : null}
      {view && p.footer ? createPortal(p.footer, view.dom.bottomHost) : null}
      {view && p.pieces?.header ? createPortal(p.pieces.header, view.dom.headerExtraHost) : null}
      {view && p.pieces?.body ? createPortal(p.pieces.body, view.dom.body) : null}
      {view && p.pieces?.after ? createPortal(p.pieces.after, view.dom.afterHost) : null}
      {view && p.viewportExtras ? createPortal(p.viewportExtras, view.dom.viewport) : null}
    </div>
  );
}

// ==================== the app's checkbox and handle cells ====================

// The view writes a mark in each such cell, `span[data-cg-util]`, that names the row. React draws the app's content into the marks it finds.

interface Mark {
  el: Element;
  kind: 'select' | 'drag';
  row: GridRow<never>;
  rowIndex: number;
  pinned: boolean;
}

/** Draws the app's content into every mark in the viewport. It scans after each render and after each frame the view draws. */
export function UtilLayer<T>({ view, engine, rowCtx }: { view: GridView<T>; engine: GridEngine<T>; rowCtx: RowContext<T> }) {
  const [marks, setMarks] = useState<Mark[]>([]);
  const keys = useRef(new WeakMap<Element, number>());
  const next = useRef(0);
  const scan = () => {
    const s = engine.getState();
    const pins = new Map<string, GridRow<T>>();
    for (const r of [...s.pinnedTopRows, ...s.pinnedBottomRows]) pins.set(String(r.id), r);
    const found: Mark[] = [];
    for (const el of Array.from(view.dom.viewport.querySelectorAll('[data-cg-util]'))) {
      const id = el.getAttribute('data-cg-row') ?? '';
      const pinned = el.hasAttribute('data-cg-pin');
      const ri = pinned ? -1 : Number(el.closest<HTMLElement>('[data-ri]')?.dataset.ri ?? -1);
      const row = pinned ? pins.get(id) : s.visibleRows[ri];
      if (!row || String(row.id) !== id) continue;
      found.push({ el, kind: el.getAttribute('data-cg-util') as 'select' | 'drag', row: row as GridRow<never>, rowIndex: ri, pinned });
    }
    setMarks((prev) => (prev.length === found.length && prev.every((m, i) => m.el === found[i].el && m.row === found[i].row && m.rowIndex === found[i].rowIndex && m.kind === found[i].kind) ? prev : found));
  };
  const latest = useRef(scan);
  latest.current = scan;
  useIsomorphicLayoutEffect(scan);
  useIsomorphicLayoutEffect(() => view.subscribeViewport(() => latest.current()), [view]);
  return (
    <>
      {marks.map((m) => {
        let key = keys.current.get(m.el);
        if (key === undefined) keys.current.set(m.el, (key = next.current++));
        return createPortal(<UtilContent<T> kind={m.kind} row={m.row as unknown as GridRow<T>} rowIndex={m.rowIndex} pinned={m.pinned} engine={engine} rowCtx={rowCtx} />, m.el, String(key));
      })}
    </>
  );
}
