import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { groupBands, groupKeyAt, groupPath, type GridState } from '@cobalt-grid/core';
import {
  bandLevelName,
  bandLevelOf,
  headerLevels,
  HeaderNav,
  RESIZE_STEP,
  type HeaderFocusTarget,
  type HeaderLevel,
  type HeaderNavLayout,
} from '@cobalt-grid/core/internal';
import type { HeaderContext } from './Header.js';
import { columnStepForKey, type ColumnLayout } from './layout.js';
import type { ShortcutAction, ShortcutMatcher } from './shortcuts.js';

export { bandLevelName, bandLevelOf, RESIZE_STEP, type HeaderFocusTarget, type HeaderLevel };

/** Id of a header cell, used by `aria-activedescendant`. A band uses its first column. */
export const headerCellId = (gridId: string, level: HeaderLevel, ci: number): string =>
  `${gridId}-hdr-${level}-${ci}`;

export interface HeaderFocusOptions<T> {
  ctx: HeaderContext<T>;
  gridId: string;
  layout: ColumnLayout<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  showFloatingFilters: boolean;
  enableColumnMenu: boolean;
  collapsedGroups: Record<string, boolean>;
  activeCell: GridState<T>['activeCell'];
  announce: (text: string) => void;
  focusGrid: () => void;
  scrollToCell: (rowIndex: number, colIndex: number) => void;
  selectCell: (rowIndex: number, colIndex: number) => void;
  /** The app's own keys, so a remapped or switched off key is honoured in the header too */
  shortcuts?: ShortcutMatcher;
  /** True when the header rows are hidden, disabling header keyboard focus. */
  disabled?: boolean;
}

/** Column index where each band of a row of group headers starts. Bands never cross a pinned zone. */
function bandStarts<T>(layout: ColumnLayout<T>, level: number): number[] {
  const zoneOf = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);
  return groupBands(layout.columns, level, zoneOf).map((b) => b.start);
}

/** The columns on screen, as header navigation reads them */
function navLayout<T>(layout: ColumnLayout<T>): HeaderNavLayout {
  return {
    keys: layout.columns.map((c) => c.key),
    bandRows: layout.bandRows,
    bandStarts: (row) => bandStarts(layout, row),
  };
}

/**
 * Keyboard focus for the header rows. Header cells join the grid's
 * `aria-activedescendant` model: the scrolling body keeps DOM focus and this
 * hook tracks which header cell is the active descendant.
 */
export function useHeaderFocus<T>(opts: HeaderFocusOptions<T>) {
  // Focus is stored by column key so it follows a column that moves. The controller holds it and
  // this state mirrors it, so a change draws again.
  const [, setMirror] = useState<unknown>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const [nav] = useState(() => {
    const made: HeaderNav = new HeaderNav(() => setMirror(made.focus));
    return made;
  });
  const lay0 = navLayout(opts.layout);
  const levels: HeaderLevel[] = opts.disabled ? [] : headerLevels(opts.layout.bandRows, opts.showFloatingFilters);
  const target: HeaderFocusTarget | null = nav.target(lay0, levels);

  // A click or move in the body hands focus back to the cells
  // Not when the engine re-anchored the same cell after rows or columns moved
  const lastActive = useRef(opts.activeCell);
  useEffect(() => {
    const prev = lastActive.current;
    const next = opts.activeCell;
    lastActive.current = next;
    const followed =
      prev && next && prev.rowId !== undefined && prev.colKey !== undefined &&
      prev.rowId === next.rowId && prev.colKey === next.colKey &&
      (prev.rowIndex !== next.rowIndex || prev.colIndex !== next.colIndex);
    if (!followed) nav.clear();
  }, [nav, opts.activeCell]);

  useEffect(() => {
    if (target) optsRef.current.scrollToCell(-1, target.ci);
    // target is rebuilt every render, so depend on its two fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.level, target?.ci]);

  useEffect(() => {
    if (opts.disabled) nav.clear();
  }, [nav, opts.disabled]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): boolean => {
    const o = optsRef.current;
    if (o.disabled) return false;
    const s = o.stateRef.current;
    const key = e.key;

    if (e.target !== e.currentTarget) {
      // Escape inside a floating filter input returns focus to its cell
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-filter-col]') : null;
      if (key === 'Escape' && el?.dataset.filterCol) {
        e.preventDefault();
        nav.set('filter', el.dataset.filterCol);
        o.focusGrid();
        return true;
      }
      return false;
    }
    if (s.editingCell) return false;

    const mod = e.metaKey || e.ctrlKey;
    const lay = o.layout;
    const lvls = levels;

    if (!target) {
      // Arrow up from the first row enters the header, at the same column
      const a = s.activeCell;
      if (key === 'ArrowUp' && !mod && !e.altKey && !e.shiftKey && a && a.rowIndex === 0) {
        const col = lay.columns[a.colIndex];
        if (!col) return false;
        e.preventDefault();
        nav.set(lvls[lvls.length - 1], col.key);
        return true;
      }
      return false;
    }

    const col = lay.columns[target.ci];
    const targetBand = bandLevelOf(target.level);
    const swallow = () => {
      e.preventDefault();
      return true;
    };
    const lower = key.toLowerCase();
    // The app's own key for an action, else the grid's key, given as `legacy`
    const act = (action: ShortcutAction, legacy: boolean) =>
      o.shortcuts?.has(action) ? o.shortcuts.matches(action, e) : legacy;
    if (act('redo', mod && ((lower === 'z' && e.shiftKey) || lower === 'y')) || act('undo', mod && lower === 'z' && !e.shiftKey)) return false;

    // Resize and move
    const arrowStep = columnStepForKey(key, o.ctx.rtl);
    if (arrowStep !== 0 && target.level === 'header') {
      const dir = arrowStep;
      if (e.altKey && e.shiftKey && !mod) {
        if (col.resizable !== false) {
          const before = lay.widths[target.ci];
          o.ctx.engine.setColumnWidth(col.key, before + dir * RESIZE_STEP);
          const st = o.ctx.engine.getState();
          const now = st.columnWidths[col.key] ?? before;
          // A blocked or clamped resize changes nothing, so it says nothing
          if (now !== before) o.announce(o.ctx.t('announceColumnResized', { col: col.title, n: now }));
        }
        return swallow();
      }
      if (mod && e.shiftKey && !e.altKey) {
        const other = lay.columns[target.ci + dir];
        if (other && o.ctx.engine.canMoveColumn(col.key, other.key, dir > 0 ? 'after' : 'before')) {
          const was = o.ctx.engine.getState().visibleColumns.findIndex((c) => c.key === col.key) + 1;
          o.ctx.engine.moveColumn(col.key, other.key, dir > 0 ? 'after' : 'before');
          const pos = o.ctx.engine.getState().visibleColumns.findIndex((c) => c.key === col.key) + 1;
          if (pos !== was) o.announce(o.ctx.t('announceColumnMoved', { col: col.title, n: pos }));
        }
        return swallow();
      }
    }

    // Column menu
    if (
      act('contextMenu', key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) ||
      act('columnMenu', key === 'ArrowDown' && e.altKey)
    ) {
      if (targetBand === null && o.enableColumnMenu && !col.suppressMenu) {
        const el = document.getElementById(headerCellId(o.gridId, target.level, target.ci));
        const rect = el?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect();
        o.ctx.openMenu(col, rect, target.level === 'filter' ? 'filter' : 'general');
      }
      return swallow();
    }

    // Move between cells
    const moved = nav.move(key, arrowStep, target, navLayout(lay), lvls, s.visibleRows.length > 0);
    if (moved === 'tab') return true; // focus leaves the grid
    if (moved) {
      if (typeof moved === 'object') o.selectCell(0, moved.select);
      return swallow();
    }

    // Act on the focused cell
    if (key === 'Enter' || key === ' ' || key === 'F2') {
      if (target.level === 'header' && key !== 'F2') {
        if (col.sortable !== false) o.ctx.engine.toggleSort(col.key, o.ctx.engine.isMultiSortGesture({ shiftKey: e.shiftKey, ctrlKey: mod }));
      } else if (targetBand !== null && key === 'F2') {
        const path = groupPath(col);
        if (path[targetBand]) o.ctx.beginGroupRename?.(groupKeyAt(path, targetBand));
      } else if (targetBand !== null) {
        const path = groupPath(col);
        const name = path[targetBand] ?? '';
        const groupKey = groupKeyAt(path, targetBand);
        const keys = name ? o.ctx.groupKeys(groupKey, targetBand) : [];
        if (name && keys.length > 1) {
          const collapsing = o.collapsedGroups[groupKey] !== true;
          o.ctx.toggleGroupBand(groupKey, keys);
          o.announce(o.ctx.t(collapsing ? 'announceGroupCollapsed' : 'announceGroupExpanded', { group: name }));
        }
      } else if (target.level === 'filter' && key !== ' ') {
        document
          .getElementById(headerCellId(o.gridId, 'filter', target.ci))
          ?.querySelector<HTMLElement>('input, select')
          ?.focus();
      }
      return swallow();
    }

    // Keep body shortcuts, such as typing or Delete, from acting on the hidden active cell
    return true;
  };

  return {
    target,
    onKeyDown,
    activeId: target ? headerCellId(opts.gridId, target.level, target.ci) : undefined,
  };
}
