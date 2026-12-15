import { groupBands, groupKeyAt, groupPath } from '@cobalt-grid/core';
import type { HeaderFocusTarget, HeaderLevel, HeaderNavLayout } from '@cobalt-grid/core/internal';
import { bandLevelOf, headerLevels, headerToolTarget, HeaderNav as Nav, RESIZE_STEP } from '@cobalt-grid/core/internal/lazy';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import type { GridContext } from './context.js';
import { columnStepForKey } from './column-rules.js';

export { RESIZE_STEP };

type Level = HeaderLevel;
export type HeaderFocus = HeaderFocusTarget;

/** The columns on screen, as header navigation reads them */
function navLayout<T>(layout: ColumnLayout<T>): HeaderNavLayout {
  const zoneOf = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);
  return {
    keys: layout.columns.map((c) => c.key),
    bandRows: layout.bandRows,
    bandStarts: (row) => groupBands(layout.columns, row, zoneOf).map((b) => b.start),
  };
}

export interface HeaderNavHooks<T> {
  layout(): ColumnLayout<T> | null;
  floatingFilters(): boolean;
  collapsed(): Record<string, boolean>;
  toggleBand(key: string, keys: string[]): void;
  groupKeys(key: string, level: number): string[];
  openMenu(colKey: string, anchor: { x: number; y: number }, below: HTMLElement | null): void;
  announce(text: string): void;
  focusGrid(): void;
  selectCell(rowIndex: number, colIndex: number): void;
  scrollToColumn(colIndex: number): void;
  /** Focus moved: draw the focus ring and point `aria-activedescendant` at the cell */
  changed(): void;
  idOf(level: Level, colIndex: number): string;
  byId(id: string): HTMLElement | null;
  /** True for the element that holds the focus while the body has it */
  isGrid(target: EventTarget | null): boolean;
}

/**
 * Keyboard movement in the rows above the body: group bands, the header row and the filter row.
 * The grid keeps DOM focus. This class tracks which header cell is current, by column key so the
 * focus follows a column that moves, and the element points `aria-activedescendant` at it.
 */
export class HeaderNav<T extends Record<string, unknown>> {
  #nav: Nav;

  #ctx: GridContext<T>;
  #hooks: HeaderNavHooks<T>;

  constructor(ctx: GridContext<T>, hooks: HeaderNavHooks<T>) {
    this.#ctx = ctx;
    this.#hooks = hooks;
    this.#nav = new Nav(() => {
      hooks.changed();
      const t = this.target;
      if (t) hooks.scrollToColumn(t.ci);
    });
  }

  #levels(layout: ColumnLayout<T>): HeaderLevel[] {
    return headerLevels(navLayout(layout).bandRows, this.#hooks.floatingFilters());
  }

  /** Where focus is now, or null when the body has it. */
  public get target(): HeaderFocus | null {
    const layout = this.#hooks.layout();
    if (!layout) return null;
    return this.#nav.target(navLayout(layout), this.#levels(layout)) as HeaderFocus | null;
  }

  /** Moves focus from the first body row into the header, at the active cell's column. */
  public enter(): boolean {
    const layout = this.#hooks.layout();
    const a = this.#ctx.engine.getState().activeCell;
    if (!layout || !a || a.rowIndex !== 0 || !layout.columns[a.colIndex]) return false;
    const levels = this.#levels(layout);
    this.#nav.set(levels[levels.length - 1], layout.columns[a.colIndex].key);
    return true;
  }

  /** Id of a header cell, for `aria-activedescendant`. */
  public idOf(at: HeaderFocus): string {
    return this.#hooks.idOf(at.level, at.ci);
  }

  /** Hands focus back to the body cells. */
  public clear(): void {
    this.#nav.clear();
  }

  /** Returns true when the key was used. */
  public onKeyDown(e: KeyboardEvent): boolean {
    const { engine, t } = this.#ctx;
    const layout = this.#hooks.layout();
    if (!layout || layout.columns.length === 0) return false;
    const key = e.key;

    // A key from inside the grid, such as a floating filter, is not the grid's own. The grid's own come from the viewport, which has the focus.
    if (e.target !== e.currentTarget && !this.#hooks.isGrid(e.target)) {
      // A header button: Left and Right, Home and End move between the buttons of the cell, and Escape returns to the cell
      const tool = e.target instanceof Element ? e.target.closest<HTMLElement>('.cg-header-tool') : null;
      if (tool) {
        const cell = tool.closest<HTMLElement>('[data-col-key]');
        const tools = cell ? Array.from(cell.querySelectorAll<HTMLElement>('.cg-header-tool')) : [];
        const to = headerToolTarget(tools, tool, key, cell ? getComputedStyle(cell).direction === 'rtl' : false);
        if (to) {
          to.focus();
          e.preventDefault();
          return true;
        }
        if (key === 'Escape' && cell?.dataset.colKey) {
          this.#nav.set('header', cell.dataset.colKey);
          this.#hooks.focusGrid();
          e.preventDefault();
          return true;
        }
        // Any other key is the button's own: Enter and Space press it, and the cells do not take it
        return true;
      }
      // Escape inside a floating filter input returns focus to its cell
      const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-filter-col]') : null;
      if (key === 'Escape' && cell?.dataset.filterCol) {
        e.preventDefault();
        this.#nav.set('filter', cell.dataset.filterCol);
        this.#hooks.focusGrid();
        return true;
      }
      return false;
    }

    const mod = e.metaKey || e.ctrlKey;
    const target = this.target;
    const swallow = (): true => {
      e.preventDefault();
      return true;
    };

    if (!target) {
      // Arrow up from the first row goes into the header, at the same column
      if (key === 'ArrowUp' && !mod && !e.altKey && !e.shiftKey && this.enter()) return swallow();
      return false;
    }

    const lower = key.toLowerCase();
    if (mod && (lower === 'z' || lower === 'y')) return false;

    const col = layout.columns[target.ci];
    const width = layout.widths[target.ci];
    const targetBand = bandLevelOf(target.level);
    const layoutNav = navLayout(layout);
    // Resize and move
    const dir = columnStepForKey(key, this.#ctx.isRtl());
    if (dir !== 0 && target.level === 'header') {
      if (e.altKey && e.shiftKey && !mod) {
        if (col.resizable !== false) {
          engine.setColumnWidth(col.key, width + dir * RESIZE_STEP);
          this.#hooks.announce(t('announceColumnResized', { col: col.title, n: engine.getColumnWidth(col.key) }));
        }
        return swallow();
      }
      if (mod && e.shiftKey && !e.altKey) {
        const other = layout.columns[target.ci + dir];
        if (other && engine.canMoveColumn(col.key, other.key, dir > 0 ? 'after' : 'before')) {
          engine.moveColumn(col.key, other.key, dir > 0 ? 'after' : 'before');
          const pos = engine.getState().visibleColumns.findIndex((c) => c.key === col.key) + 1;
          this.#hooks.announce(t('announceColumnMoved', { col: col.title, n: pos }));
        }
        return swallow();
      }
    }

    // Column menu
    if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey) || (key === 'ArrowDown' && e.altKey)) {
      if (targetBand === null && col.suppressMenu !== true) {
        const node = this.#hooks.byId(this.#hooks.idOf(target.level, target.ci)) ?? null;
        this.#hooks.openMenu(col.key, { x: 0, y: 0 }, node);
      }
      return swallow();
    }

    const moved = this.#nav.move(key, dir, target, layoutNav, this.#levels(layout), engine.getState().visibleRows.length > 0);
    if (moved === 'tab') return true; // focus leaves the grid
    if (moved) {
      if (typeof moved === 'object') this.#hooks.selectCell(0, moved.select);
      return swallow();
    }

    if (key === 'Enter' || key === ' ' || key === 'F2') {
      if (target.level === 'header' && key === 'F2') {
        // The buttons of `headerButtons` are not in the tab order. F2 moves focus into the first one.
        this.#hooks.byId(this.#hooks.idOf('header', target.ci))?.querySelector<HTMLElement>('.cg-header-tool')?.focus();
      } else if (target.level === 'header') {
        if (col.sortable !== false) engine.toggleSort(col.key, engine.isMultiSortGesture({ shiftKey: e.shiftKey, ctrlKey: mod }));
      } else if (targetBand !== null && key !== 'F2') {
        const path = groupPath(col);
        const name = path[targetBand] ?? '';
        const groupKey = groupKeyAt(path, targetBand);
        const keys = name ? this.#hooks.groupKeys(groupKey, targetBand) : [];
        if (name && keys.length > 1) {
          const collapsing = !this.#hooks.collapsed()[groupKey];
          this.#hooks.toggleBand(groupKey, keys);
          this.#hooks.announce(t(collapsing ? 'announceGroupCollapsed' : 'announceGroupExpanded', { group: name }));
        }
      } else if (target.level === 'filter' && key !== ' ') {
        this.#hooks.byId(this.#hooks.idOf('filter', target.ci))?.querySelector<HTMLElement>('input, select')?.focus();
      }
      return swallow();
    }

    // Typing and Delete must not reach the body cell that was active before
    return true;
  }
}
