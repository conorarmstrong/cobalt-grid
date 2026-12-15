// The keys of the header rows, and where header focus sits. They load with the input part: header focus starts with a key, so nothing here runs before it.
import type React from 'react';
import { groupBands, groupKeyAt, groupPath } from '@cobalt-grid/core';
import type { HeaderFocusTarget, HeaderLevel, HeaderNavLayout } from '@cobalt-grid/core/internal';
import { bandLevelOf, headerLevels, headerToolTarget, RESIZE_STEP, type HeaderNav } from '@cobalt-grid/core/internal/lazy';
import { headerCellId, type HeaderFocusOptions } from './headerFocus.js';
import { columnStepForKey, type ColumnLayout } from './layout.js';
import type { ShortcutAction } from './shortcuts.js';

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

/** The rows of the header that keys reach */
const levelsOf = <T>(o: Pick<HeaderFocusOptions<T>, 'disabled' | 'layout' | 'showFloatingFilters'>): HeaderLevel[] =>
  o.disabled ? [] : headerLevels(o.layout.bandRows, o.showFloatingFilters);

/** Where header focus is now, or null when the body has it */
export function headerTarget<T>(nav: HeaderNav, o: Pick<HeaderFocusOptions<T>, 'disabled' | 'layout' | 'showFloatingFilters'>): HeaderFocusTarget | null {
  return nav.target(navLayout(o.layout), levelsOf(o));
}

const swallowKey = (e: React.KeyboardEvent<HTMLElement>): true => {
  e.preventDefault();
  return true;
};

/** A key pressed on the grid body. True when the header took it. */
export function headerKeyDown<T>(o: HeaderFocusOptions<T>, nav: HeaderNav, e: React.KeyboardEvent<HTMLElement>): boolean {
  if (o.disabled) return false;
  const s = o.stateRef.current;
  const key = e.key;

  if (e.target !== e.currentTarget) {
    // A header button: Left and Right, Home and End move between the buttons of the cell, and Escape returns to the cell
    const tool = e.target instanceof Element ? e.target.closest<HTMLElement>('.cg-header-tool') : null;
    if (tool) {
      const cell = tool.closest<HTMLElement>('[data-col-key]');
      const tools = cell ? Array.from(cell.querySelectorAll<HTMLElement>('.cg-header-tool')) : [];
      const to = headerToolTarget(tools, tool, key, cell ? getComputedStyle(cell).direction === 'rtl' : false);
      if (to) {
        to.focus();
        return swallowKey(e);
      }
      if (key === 'Escape' && cell?.dataset.colKey) {
        nav.set('header', cell.dataset.colKey);
        o.focusGrid();
        return swallowKey(e);
      }
      return false;
    }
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
  const lvls = levelsOf(o);
  const target = nav.target(navLayout(lay), lvls);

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
    if (target.level === 'header' && key === 'F2') {
      // The buttons of `headerButtons` are not in the tab order. F2 moves focus into the first one.
      document.getElementById(headerCellId(o.gridId, 'header', target.ci))?.querySelector<HTMLElement>('.cg-header-tool')?.focus();
    } else if (target.level === 'header') {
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
}
