import type { ColumnKey, GridEngine, RowId } from '@cobalt-grid/core';
import type { KeyDesc, KeyStage } from '@cobalt-grid/core/internal';
import { runKeyChain, toKeyDesc } from '@cobalt-grid/core/internal/lazy';
import type { FeatureHooks } from './contracts/feature.js';
import type { CellEventParams, CellHit, DomEventType, GridView, GridViewCallbacks, HitPart, KeyHandler } from './contracts/view.js';

const PARTS = new Set<HitPart>(['cell', 'fillHandle', 'expand', 'rowDragHandle', 'rowResizeEdge', 'rowSelect', 'rowNumber', 'copyButton', 'readMoreButton', 'editor', 'slotContent', 'detail', 'fullWidth', 'empty', 'cellCheckbox']);

/** How the view maps what a node says to what the engine knows */
export interface HitResolver {
  rowId(zone: CellHit['zone'], ri: number): RowId | undefined;
  colKey(ci: number): ColumnKey | null;
}

const zoneOf = (rowEl: Element): CellHit['zone'] =>
  rowEl.classList.contains('cg-row-pinned-top') ? 'pinnedTop' : rowEl.classList.contains('cg-row-pinned-bottom') ? 'pinnedBottom' : rowEl.classList.contains('cg-row-band') ? 'band' : 'body';

/** True for a node inside a nested grid, whose events belong to that grid */
function inNested(node: Element, root: Element): boolean {
  const host = node.closest('[data-cg-nested]');
  return host !== null && host !== root && root.contains(host);
}

/**
 * Finds the cell, row and part an event target belongs to. It is a walk over the node's ancestors that reads `data-ri`,
 * `data-ci` and `data-cg-part`, and never asks for layout, so it is cheap and works in a test without layout. A target inside
 * a nested grid has no hit here.
 */
export function hitFromTarget(target: EventTarget | null, root: Element, resolve: HitResolver): CellHit | null {
  const node = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (!node || !root.contains(node) || inNested(node, root)) return null;
  const rowEl = node.closest<HTMLElement>('[data-ri]');
  if (!rowEl || !root.contains(rowEl)) return null;
  const cellEl = node.closest<HTMLElement>('[data-ci]');
  const inCell = cellEl !== null && rowEl.contains(cellEl);
  const marked = node.closest<HTMLElement>('[data-cg-part]');
  let part: HitPart = 'cell';
  if (marked && rowEl.contains(marked)) {
    const p = marked.getAttribute('data-cg-part') as HitPart;
    if (PARTS.has(p)) part = p;
  } else if (inCell) {
    if (cellEl.classList.contains('cg-cell-editing')) part = 'editor';
    else if (cellEl.hasAttribute('data-cg-slot') && node !== cellEl) part = 'slotContent';
  } else part = rowEl.classList.contains('cg-row-detail') ? 'detail' : rowEl.classList.contains('cg-row-full-width') ? 'fullWidth' : 'empty';
  const zone = zoneOf(rowEl);
  const ri = Number(rowEl.getAttribute('data-ri'));
  const rowId = resolve.rowId(zone, ri);
  if (rowId === undefined) return null;
  const ci = inCell ? Number(cellEl.getAttribute('data-ci')) : -1;
  return { zone, ri, ci, rowId, colKey: ci >= 0 ? resolve.colKey(ci) : null, part, cellEl: inCell ? cellEl : null, rowEl };
}

/** What kind of key target a node is, for `KeyDesc.target` */
export function keyTargetOf(node: EventTarget | null, root: Element, headerFocused: boolean): KeyDesc['target'] {
  const el = node instanceof Element ? node : null;
  if (!el) return 'other';
  if (el.closest('[data-cg-popup]')) return 'popup';
  if (el.closest('.cg-cell-editing')) return 'editor';
  if (el.closest('[data-cg-slot]') && el.closest('[data-ci]') !== el) return 'slotContent';
  if (headerFocused || el.closest('.cg-header')) return 'header';
  return root.contains(el) ? 'body' : 'other';
}

/** What an event is, before any rule reads it */
export interface EventClass {
  hit: CellHit | null;
  /** The `data-cg-action` of the nearest marked node inside the hit's row */
  action: string | null;
  /** The target is inside a nested grid. This grid ignores the event. */
  nested: boolean;
}

export function classifyEvent(target: EventTarget | null, root: Element, resolve: HitResolver): EventClass {
  const node = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  if (!node) return { hit: null, action: null, nested: false };
  if (inNested(node, root)) return { hit: null, action: null, nested: true };
  const hit = hitFromTarget(node, root, resolve);
  const marked = node.closest<HTMLElement>('[data-cg-action]');
  const action = marked && hit && hit.rowEl.contains(marked) ? marked.getAttribute('data-cg-action') : null;
  return { hit, action, nested: false };
}

export interface DispatchDeps<T> {
  root: Element;
  engine: GridEngine<T>;
  view: () => GridView<T>;
  resolve: HitResolver;
  isMac: boolean;
  rtl: () => boolean;
  headerFocused: () => boolean;
  editing: () => boolean;
  /** The feature hooks, in feature order */
  hooks: () => ReadonlyArray<FeatureHooks<T>>;
  /** The key handlers of every stage but `feature`, which comes from the hooks */
  keyStages: () => Partial<Record<KeyStage, ReadonlyArray<KeyHandler<T>>>>;
  /** The actions the view itself draws: toggle-group, toggle-tree, toggle-detail, copy-cell, select-row */
  actions: Readonly<Record<string, (hit: CellHit, e: Event) => void>>;
  callbacks: () => GridViewCallbacks<T>;
  /** Pointer gestures. Step 7 fills this in. Returns true when a gesture took the pointer. */
  gesture?: (e: PointerEvent, hit: CellHit | null) => boolean;
  /** HTML5 drag and drop: a drag starting on a row, a drag over the grid and a drop on it. Returns true when a gesture took the event. */
  drag?: (type: 'dragstart' | 'dragover' | 'drop', e: DragEvent, hit: CellHit | null) => boolean;
  /** Runs once when the outermost dispatch returns, so the events of one input paint once */
  flush: () => void;
}

/**
 * The view's `dispatch`. The order, which later steps fill in:
 *  1. an event from a nested grid is ignored
 *  2. a click on a node with `data-cg-action` runs the action, before any cell click
 *  3. the feature `event` hooks, in feature order
 *  4. keys: adapter, editor, header, feature, gesture, clipboard, view and edit-start stages
 *  5. a pointerdown goes to the gestures, unless it landed on a grid part that is not a cell
 *  6. the cell callbacks
 * Returns true when the event was handled, and has called `preventDefault` for a key that was.
 */
export function createDispatcher<T>(deps: DispatchDeps<T>): (type: DomEventType, e: Event) => boolean {
  let depth = 0;
  const cellParams = (hit: CellHit, e: Event): CellEventParams<T> | null => {
    const row = deps.engine.getRowById(hit.rowId);
    const column = hit.colKey !== null ? deps.engine.getColumn(hit.colKey) : undefined;
    if (!row || !column) return null;
    return { row, column, rowIndex: hit.ri, colIndex: hit.ci, value: deps.engine.getCellValue(row, column.key), event: e };
  };

  const run = (type: DomEventType, e: Event): boolean => {
    const cls = classifyEvent(e.target, deps.root, deps.resolve);
    if (cls.nested) return false;
    const hit = cls.hit;
    const hooks = deps.hooks();

    if (type === 'click' && hit && cls.action) {
      const fn = hooks.map((h) => h.actions?.[cls.action!]).find(Boolean) ?? deps.actions[cls.action];
      if (fn) {
        fn(hit, e);
        return true;
      }
    }
    for (const h of hooks) if (h.event?.(type, e, hit)) return true;

    if (type === 'keydown') {
      const ke = e as KeyboardEvent;
      const k = toKeyDesc(ke, deps.rtl(), deps.isMac, keyTargetOf(e.target, deps.root, deps.headerFocused()));
      const stages = { ...deps.keyStages() };
      const featureKeys = hooks.map((h) => h.keys).filter((h): h is KeyHandler<T> => Boolean(h));
      stages.feature = [...(stages.feature ?? []), ...featureKeys];
      const result = runKeyChain(stages, k, ke, { engine: deps.engine, view: deps.view(), editing: deps.editing(), headerFocused: deps.headerFocused() });
      if (result === 'handled') {
        ke.preventDefault();
        return true;
      }
      return false;
    }

    if (type === 'pointerdown') {
      // A press on a part the grid drew, other than a cell, never starts a range. The fill handle and the row resize edge are the gestures' own.
      if (hit && hit.part !== 'cell' && hit.part !== 'slotContent' && hit.part !== 'empty' && hit.part !== 'fillHandle' && hit.part !== 'rowResizeEdge') return false;
      return deps.gesture?.(e as PointerEvent, hit) ?? false;
    }

    if (type === 'dragstart' || type === 'dragover' || type === 'drop') {
      return deps.drag?.(type, e as DragEvent, hit) ?? false;
    }

    if (hit && hit.part === 'cell' && (type === 'click' || type === 'dblclick' || type === 'contextmenu')) {
      const p = cellParams(hit, e);
      const cb = deps.callbacks();
      if (p) {
        if (type === 'click') cb.onCellClicked?.(p);
        else if (type === 'dblclick') cb.onCellDoubleClicked?.(p);
        else cb.onCellContextMenu?.(p, e as MouseEvent);
        if (type === 'click') {
          const row = deps.engine.getRowById(hit.rowId);
          if (row) cb.onRowClicked?.({ row, rowIndex: hit.ri, event: e as MouseEvent });
        }
      }
    }
    return false;
  };

  return (type, e) => {
    depth++;
    try {
      return run(type, e);
    } finally {
      if (--depth === 0) deps.flush();
    }
  };
}
