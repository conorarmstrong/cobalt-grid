import type { GridContext } from './context.js';
import { bandName, bandsOf, type HeaderFocus } from './header.js';
import { columnStepForKey, type GridLayout } from './layout.js';

/** Pixels added or removed by one Alt + Shift + Left or Right press. */
export const RESIZE_STEP = 10;

type Level = HeaderFocus['level'];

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
  #focus: { level: Level; key: string } | null = null;

  #ctx: GridContext<T>;
  #hooks: HeaderNavHooks<T>;

  constructor(ctx: GridContext<T>, hooks: HeaderNavHooks<T>) {
    this.#ctx = ctx;
    this.#hooks = hooks;
  }

  #levels(layout: GridLayout<T>): Level[] {
    const out: Level[] = [];
    if (layout.cols.some((c) => bandName(c.col))) out.push('band');
    out.push('header');
    if (this.#hooks.floatingFilters()) out.push('filter');
    return out;
  }

  /** Where focus is now, or null when the body has it. */
  public get target(): HeaderFocus | null {
    const layout = this.#hooks.layout();
    const f = this.#focus;
    if (!f || !layout) return null;
    let ci = layout.cols.findIndex((c) => c.col.key === f.key);
    if (ci < 0 || !this.#levels(layout).includes(f.level)) return null;
    // The focused column may no longer start its band after a move, so use the band's start
    if (f.level === 'band') ci = bandsOf(layout).find((b) => b.start <= ci && ci <= b.end)?.start ?? ci;
    return { level: f.level, ci };
  }

  /** Moves focus from the first body row into the header, at the active cell's column. */
  public enter(): boolean {
    const layout = this.#hooks.layout();
    const a = this.#ctx.engine.getState().activeCell;
    if (!layout || !a || a.rowIndex !== 0 || !layout.cols[a.colIndex]) return false;
    const levels = this.#levels(layout);
    this.#set(levels[levels.length - 1], layout.cols[a.colIndex].col.key);
    return true;
  }

  /** Id of a header cell, for `aria-activedescendant`. */
  public idOf(at: HeaderFocus): string {
    return this.#hooks.idOf(at.level, at.ci);
  }

  /** Hands focus back to the body cells. */
  public clear(): void {
    if (this.#focus) {
      this.#focus = null;
      this.#hooks.changed();
    }
  }

  #set(level: Level, key: string): void {
    this.#focus = { level, key };
    this.#hooks.changed();
    const t = this.target;
    if (t) this.#hooks.scrollToColumn(t.ci);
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
        this.#set('filter', layout.cols[ci].col.key);
        this.#hooks.focusGrid();
        return true;
      }
      return false;
    }

    const mod = e.metaKey || e.ctrlKey;
    const levels = this.#levels(layout);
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
    const n = layout.cols.length;
    const bands = target.level === 'band' ? bandsOf(layout) : null;
    const goTo = (ci: number) => {
      const next = layout.cols[ci];
      if (next) this.#set(target.level, next.col.key);
    };
    const step = (dir: 1 | -1) => {
      if (bands) {
        const at = bands.findIndex((b) => b.start === target.ci);
        goTo(bands[at + dir]?.start ?? target.ci);
      } else goTo(Math.max(0, Math.min(n - 1, target.ci + dir)));
    };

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

    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        step(dir as 1 | -1);
        return swallow();
      case 'Home':
        goTo(bands ? bands[0].start : 0);
        return swallow();
      case 'End':
        goTo(bands ? bands[bands.length - 1].start : n - 1);
        return swallow();
      case 'ArrowUp': {
        const level = levels[Math.max(0, levels.indexOf(target.level) - 1)];
        const at = level === 'band' ? bandsOf(layout).find((b) => b.start <= target.ci && target.ci <= b.end)?.start ?? 0 : target.ci;
        this.#set(level, layout.cols[at].col.key);
        return swallow();
      }
      case 'ArrowDown': {
        const i = levels.indexOf(target.level);
        if (i < levels.length - 1) this.#set(levels[i + 1], col.key);
        else if (engine.getState().visibleRows.length > 0) {
          this.clear();
          this.#hooks.selectCell(0, target.ci);
        }
        return swallow();
      }
      case 'Escape':
        this.clear();
        return swallow();
      case 'Tab':
        this.clear();
        return true; // focus leaves the grid
      default:
        break;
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
