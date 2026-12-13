import {
  headerLevels,
  HeaderNav as Nav,
  RESIZE_STEP,
  type HeaderLevel,
  type HeaderNavLayout,
} from '@cobalt-grid/core/internal';
import type { GridContext } from './context.js';
import { bandName, bandsOf, type HeaderFocus } from './header.js';
import { columnStepForKey, type GridLayout } from './layout.js';

export { RESIZE_STEP };

type Level = HeaderFocus['level'];

/** The columns on screen, as header navigation reads them. The element has one row of bands. */
function navLayout<T>(layout: GridLayout<T>): HeaderNavLayout {
  return {
    keys: layout.cols.map((c) => c.col.key),
    bandRows: layout.cols.some((c) => bandName(c.col)) ? 1 : 0,
    bandStarts: () => bandsOf(layout).map((b) => b.start),
  };
}

export interface HeaderNavHooks<T> {
  layout(): GridLayout<T> | null;
  floatingFilters(): boolean;
  collapsed(): Record<string, boolean>;
  toggleBand(name: string, keys: string[]): void;
  openMenu(colKey: string, anchor: { x: number; y: number }, below: HTMLElement | null): void;
  announce(text: string): void;
  focusGrid(): void;
  selectCell(rowIndex: number, colIndex: number): void;
  scrollToColumn(colIndex: number): void;
  /** Focus moved: draw the focus ring and point `aria-activedescendant` at the cell */
  changed(): void;
  idOf(level: Level, colIndex: number): string;
  byId(id: string): HTMLElement | null;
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

  #levels(layout: GridLayout<T>): HeaderLevel[] {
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
    if (!layout || !a || a.rowIndex !== 0 || !layout.cols[a.colIndex]) return false;
    const levels = this.#levels(layout);
    this.#nav.set(levels[levels.length - 1], layout.cols[a.colIndex].col.key);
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
    if (!layout || layout.cols.length === 0) return false;
    const key = e.key;

    if (e.target !== e.currentTarget) {
      // Escape inside a floating filter input returns focus to its cell
      const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc') : null;
      const ci = cell ? Number(/-hf-(\d+)$/.exec(cell.id)?.[1]) : NaN;
      if (key === 'Escape' && Number.isFinite(ci) && layout.cols[ci]) {
        e.preventDefault();
        this.#nav.set('filter', layout.cols[ci].col.key);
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

    const info = layout.cols[target.ci];
    const col = info.col;
    const layoutNav = navLayout(layout);
    // Resize and move
    const dir = columnStepForKey(key, this.#ctx.isRtl());
    if (dir !== 0 && target.level === 'header') {
      if (e.altKey && e.shiftKey && !mod) {
        if (col.resizable !== false) {
          engine.setColumnWidth(col.key, info.width + dir * RESIZE_STEP);
          this.#hooks.announce(t('announceColumnResized', { col: col.title, n: engine.getColumnWidth(col.key) }));
        }
        return swallow();
      }
      if (mod && e.shiftKey && !e.altKey) {
        const other = layout.cols[target.ci + dir];
        if (other && engine.canMoveColumn(col.key, other.col.key, dir > 0 ? 'after' : 'before')) {
          engine.moveColumn(col.key, other.col.key, dir > 0 ? 'after' : 'before');
          const pos = engine.getState().visibleColumns.findIndex((c) => c.key === col.key) + 1;
          this.#hooks.announce(t('announceColumnMoved', { col: col.title, n: pos }));
        }
        return swallow();
      }
    }

    // Column menu
    if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey) || (key === 'ArrowDown' && e.altKey)) {
      if (target.level !== 'band' && col.suppressMenu !== true) {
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
      if (target.level === 'header' && key !== 'F2') {
        if (col.sortable !== false) engine.toggleSort(col.key, engine.isMultiSortGesture({ shiftKey: e.shiftKey, ctrlKey: mod }));
      } else if (target.level === 'band' && key !== 'F2') {
        const name = bandName(col);
        const keys = engine.getState().columns.filter((c) => bandName(c) === name).map((c) => c.key);
        if (name && keys.length > 1) {
          const collapsing = !this.#hooks.collapsed()[name];
          this.#hooks.toggleBand(name, keys);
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
