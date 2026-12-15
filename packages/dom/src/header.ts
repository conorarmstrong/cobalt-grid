import type { ColumnDef, GridEngine, GridState } from '@cobalt-grid/core';
import { columnsInGroup } from '@cobalt-grid/core';
import type { DropMark, ReorderDeps } from './gestures/column-reorder.js';
import {
  buildHeaderModel,
  type BandCellModel,
  type HeaderModelInput,
} from './model/header-model.js';
import { HeaderPatch } from './patch/header-patch.js';
import type { FilterText, HeaderFeatures } from './features.js';
import { selectionSummary } from './select-summary.js';
import type { HeaderSlotHost } from './slots.js';

export { buildHeaderModel, headerCellId } from './model/header-model.js';
export type { BandCellModel, FilterCellModel, HeaderCell, HeaderCellModel, HeaderColumn, HeaderModel, HeaderModelInput, HeaderRowModel, HeaderTranslate, UtilModel } from './model/header-model.js';
export { HeaderPatch } from './patch/header-patch.js';
export type { CellRec, PatchEnv } from './patch/header-patch.js';
export type { FilterText, HeaderFeatures } from './features.js';
export { startColumnResize, type ResizeOptions } from './gestures/column-resize.js';
export { createIcon, type HeaderIconName } from './icons.js';
export type { HeaderDecorator, HeaderRowSlot, HeaderSlotHost, HeaderSlotKind } from './slots.js';

/** The events a view reads. Adapters that listen themselves pass them to `dispatch`. */
export type HeaderEventType = 'click' | 'dblclick' | 'mousedown' | 'contextmenu' | 'dragstart' | 'dragend' | 'dragover' | 'dragleave' | 'drop' | 'input' | 'change';
const EVENTS: HeaderEventType[] = ['click', 'dblclick', 'mousedown', 'contextmenu', 'dragstart', 'dragend', 'dragover', 'dragleave', 'drop', 'input', 'change'];

/**
 * Sets `data-cg-spaced` on the box while the user's text spacing is on, which WCAG 1.4.12 lets a person apply with a style of their own (line height 1.5).
 * A probe with a line height of 1.2 of 16 pixels grows when that style wins over it, and the stylesheet then lets a title take two lines in place of an ellipsis.
 * It returns a function that stops it. A box that has a probe already is left to it.
 */
export function watchSpacing(box: HTMLElement): () => void {
  if (typeof ResizeObserver === 'undefined' || box.querySelector(':scope > [data-cg-probe]')) return () => undefined;
  const probe = box.ownerDocument.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:1px;height:1lh;font-size:16px;line-height:1.2';
  probe.setAttribute('aria-hidden', 'true');
  probe.setAttribute('data-cg-probe', '');
  box.append(probe);
  const ro = new ResizeObserver(() => box.toggleAttribute('data-cg-spaced', probe.offsetHeight > 22));
  ro.observe(probe);
  return () => {
    ro.disconnect();
    probe.remove();
  };
}

/** What the header asks of the app. The functions are stable, and may be set after the view is made. */
export interface HeaderHooks<T> {
  openMenu(col: ColumnDef<T>, anchor: DOMRect, tab: 'general' | 'filter'): void;
  /** A press on a resize handle */
  startResize(e: MouseEvent, colIndex: number): void;
  autoSize(colKey: string): void;
  toggleGroupBand(key: string, keys: string[]): void;
  /** Takes over the clicks on a group header with its own content. Return true when it dealt with the event. */
  bandEvent?(type: 'click' | 'dblclick' | 'contextmenu', band: BandCellModel, e: MouseEvent, cell: HTMLElement): boolean;
  selectAllCells?(): void;
  /** Selects a column's cells from its header. Returns true when it did. */
  selectColumn?(colIndex: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean;
  /** Sets every editable cell of a boolean column in the filtered rows. The box shows only when this is set. */
  checkAll?(col: ColumnDef<T>, checked: boolean): void;
  /** Turns a header title into a box, for a `renameable` column, or with `null` takes it back */
  startRename?(colKey: string | null): void;
  /** The key of the column being dragged. Shared with the other places a column can be dropped. */
  draggingColumn: { current: string | null };
}

export interface HeaderViewOptions<T> extends Omit<HeaderModelInput<T>, 'select' | 'drop' | 'groupKeys' | 'canCheckAll' | 'slots'> {
  engine: GridEngine<T>;
  rtl: boolean;
  hooks: HeaderHooks<T>;
  /** Framework content for header cells. Without it, every cell draws its own default. */
  slots?: HeaderSlotHost<T>;
  /** The header features, when the app has them to hand. Without them they load after the first draw, through `loadFeatures`. */
  features?: HeaderFeatures<T>;
  /** Loads floating filters, check-all boxes, summaries and column drag and drop */
  loadFeatures?: () => Promise<HeaderFeatures<T>>;
  /** How floating filter text is read and written */
  text?: FilterText;
  /** The columns under a group header. The default reads the column's group names. */
  groupKeys?: (key: string, level: number) => string[];
}

export interface HeaderView<T> {
  /** Draws the header. A call with the same values as the last one does nothing. */
  update(options: HeaderViewOptions<T>): void;
  /** Reads an event the host received. Only needed when `listen` is false. */
  dispatch(type: HeaderEventType, e: Event): void;
  /** Draws again with the values of the last update, for a change the view cannot see, such as a new locale */
  refresh(): void;
  destroy(): void;
}

/** Clicks inside these keep their own meaning, so a header component's controls do not sort the column. */
const OWN_CLICK = 'button, a, input, select, textarea, [role="button"]';

/**
 * Draws the rows above the body: group headers, column names and floating filters. The host element holds
 * only what the view draws. With `listen` the view reads events on the host itself.
 */
export function createHeaderView<T>(host: HTMLElement, listen = true): HeaderView<T> {
  const patch = new HeaderPatch<T>(host);
  let unwatch: (() => void) | undefined;
  let opts: HeaderViewOptions<T> | null = null;
  let state: GridState<T> | null = null;
  let dropMark: DropMark = null;
  let loaded: HeaderFeatures<T> | null = null;
  let featuresAsked = false;
  let destroyed = false;
  let lastKey: unknown[] = [];
  // The sort before the first click of a possible double click, to put back when a rename starts
  let beforeClick: { key: string; model: GridState<T>['sortModel']; at: number } | null = null;

  const requestFeatures = () => {
    if (featuresAsked || !opts?.loadFeatures) return;
    featuresAsked = true;
    void opts.loadFeatures().then((m) => {
      loaded = m;
      if (!destroyed) paint();
    }, () => undefined);
  };

  const paint = () => {
    if (!opts) return;
    if (!unwatch && host.parentElement) unwatch = watchSpacing(host.parentElement);
    const { engine } = opts;
    state = opts.state;
    const picked = selectionSummary(engine, state);
    const features = opts.features ?? loaded;
    if (!features) requestFeatures();
    const model = buildHeaderModel<T>({
      ...opts,
      features: features ?? undefined,
      text: opts.text,
      drop: dropMark,
      groupKeys: opts.groupKeys ?? ((key, level) => columnsInGroup(state!.columns as Array<ColumnDef<T> & { key: string }>, key, level)),
      canCheckAll: Boolean(opts.hooks.checkAll),
      rowNumberCorner: Boolean(opts.hooks.selectAllCells) || opts.rowNumberCorner !== false,
      select: opts.layout.hasRowSelect ? { checked: picked.allSelected, indeterminate: picked.anySelected && !picked.allSelected, single: engine.getSelectionMode() === 'single' } : null,
    });
    patch.update(model, {
      doc: host.ownerDocument,
      t: opts.t,
      engine,
      state,
      slots: opts.slots,
      features: opts.features ?? loaded,
      text: opts.text,
    });
  };

  const reorder = (): ReorderDeps<T> => ({
    engine: opts!.engine,
    rtl: opts!.rtl,
    dragging: opts!.hooks.draggingColumn,
    mark(d) {
      if (d?.key === dropMark?.key && d?.side === dropMark?.side) return;
      dropMark = d;
      paint();
    },
    current: () => dropMark,
  });

  // A click on a box is followed by a change. React reports only the click for a box it did not make.
  let lastClick: { box: Element; checked: boolean } | null = null;
  const fresh = (box: HTMLInputElement, isClick = false): boolean => {
    if (isClick) {
      lastClick = { box, checked: box.checked };
      return true;
    }
    const echo = lastClick?.box === box && lastClick.checked === box.checked;
    lastClick = null;
    return !echo;
  };

  const dispatch = (type: HeaderEventType, e: Event) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target || !opts) return;
    const hit = patch.cellOf(target);
    if (!hit) return;
    const m = hit.model;
    const { engine, hooks } = opts;
    const me = e as MouseEvent;

    if (m.type === 'header') {
      const col = m.col;
      const inHandle = target.closest('.cg-resize-handle') !== null;
      switch (type) {
        case 'mousedown':
          if (inHandle) hooks.startResize(me, m.ci);
          break;
        case 'dblclick':
          if (inHandle) {
            e.stopPropagation();
            hooks.autoSize(col.key);
          } else if (col.renameable) {
            const was = beforeClick;
            beforeClick = null;
            if (was && was.key === col.key) engine.setSortModel(was.model);
            hooks.startRename?.(col.key);
          }
          break;
        case 'click': {
          if (inHandle) break;
          if (target instanceof HTMLInputElement && target.classList.contains('cg-header-check')) {
            if (fresh(target, true)) hooks.checkAll?.(col, target.checked);
            break;
          }
          const filterBtn = target.closest('.cg-header-btn-active');
          if (filterBtn && hit.el.contains(filterBtn)) {
            e.stopPropagation();
            hooks.openMenu(col, filterBtn.getBoundingClientRect(), 'filter');
            break;
          }
          const menuBtn = target.closest('.cg-header-menu-btn');
          if (menuBtn && hit.el.contains(menuBtn)) {
            e.stopPropagation();
            hooks.openMenu(col, menuBtn.getBoundingClientRect(), 'general');
            break;
          }
          // A button, link or field inside a header component has its own click
          const inner = target.closest(OWN_CLICK);
          if (inner && inner !== hit.el && hit.el.contains(inner)) break;
          if (hooks.selectColumn?.(m.ci, me)) break;
          if (col.sortable !== false) {
            if (col.renameable) {
              const was = beforeClick;
              if (!was || was.key !== col.key || me.timeStamp - was.at > 600) beforeClick = { key: col.key, model: engine.getState().sortModel, at: me.timeStamp };
              else was.at = me.timeStamp;
            }
            engine.toggleSort(col.key, engine.isMultiSortGesture(me));
          }
          break;
        }
        case 'contextmenu':
          if (m.menu) {
            e.preventDefault();
            hooks.openMenu(col, new DOMRect(me.clientX, me.clientY, 0, 0), 'general');
          }
          break;
        case 'dragstart':
          if (inHandle) {
            e.preventDefault();
            e.stopPropagation();
          } else (opts.features ?? loaded)?.dragStart(e as DragEvent, col, reorder());
          break;
        case 'dragend':
          (opts.features ?? loaded)?.dragEnd(reorder());
          break;
        case 'dragover':
          (opts.features ?? loaded)?.dragOver(e as DragEvent, col, hit.el, reorder());
          break;
        case 'dragleave':
          (opts.features ?? loaded)?.dragLeave(col, reorder());
          break;
        case 'drop':
          (opts.features ?? loaded)?.drop(e as DragEvent, col, hit.el, reorder());
          break;
        case 'change':
          if (target instanceof HTMLInputElement && target.classList.contains('cg-header-check') && fresh(target)) hooks.checkAll?.(col, target.checked);
          break;
        default:
          break;
      }
      return;
    }

    if (m.type === 'band') {
      if (type !== 'click' && type !== 'dblclick' && type !== 'contextmenu') return;
      if (hooks.bandEvent?.(type, m, me, hit.el)) return;
      if (type === 'click' && m.collapsible) {
        const inner = target.closest(OWN_CLICK);
        if (inner && inner !== hit.el && hit.el.contains(inner)) return;
        hooks.toggleGroupBand(m.groupKey, m.keys);
      }
      return;
    }

    if (m.type === 'filter') {
      // A box the framework draws handles its own input
      // With a decorator, only the box the renderer drew is ours: the app's own fields in the cell are theirs
      const rec = patch.recOf(m);
      if (!m.slotted && (!opts.slots?.decorate || rec?.held?.some((n) => n.contains(target)))) (opts.features ?? loaded)?.filterEvent(type, e, target, hit.el, m, rec, engine, opts.text!);
      return;
    }

    // The corner of the row numbers and the select-all box. A select-all box the framework draws is its own.
    if (m.slotted) return;
    if (type === 'click' && target.closest('.cg-rn-corner')) hooks.selectAllCells?.();
    else if ((type === 'change' || type === 'click') && target instanceof HTMLInputElement && target.type === 'checkbox' && fresh(target, type === 'click')) engine.selectAllRows(target.checked);
  };

  const listeners = EVENTS.map((type) => [type, (e: Event) => dispatch(type, e)] as const);
  // Capture, so an event that does not bubble still reaches the host
  if (listen) for (const [type, fn] of listeners) host.addEventListener(type, fn, true);

  const view: HeaderView<T> = {
    update(next) {
      const key: unknown[] = [
        next.state, next.layout, next.colStart, next.colEnd, next.gridId, next.t, next.showFloatingFilters, next.enableColumnMenu, next.collapsedGroups,
        next.focus?.level, next.focus?.ci, next.context, next.renamingKey, next.groupHeaders, next.slots, next.rtl, next.hooks, next.engine, next.engine.getSelectableVersion(),
      ];
      const same = key.length === lastKey.length && key.every((v, i) => v === lastKey[i]);
      opts = next;
      lastKey = key;
      if (!same) paint();
    },
    dispatch,
    refresh: () => paint(),
    destroy() {
      destroyed = true;
      unwatch?.();
      if (listen) for (const [type, fn] of listeners) host.removeEventListener(type, fn, true);
      patch.destroy();
    },
  };
  return view;
}

