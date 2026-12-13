import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import { groupBands, groupKeyAt, groupPath, type GridState } from '@cobalt-grid/core';
import type { HeaderContext } from './Header.js';
import { columnStepForKey, type ColumnLayout } from './layout.js';
import type { ShortcutAction, ShortcutMatcher } from './shortcuts.js';

/**
 * The rows a keyboard user can reach above the body, top to bottom. `band` is the outermost row of
 * group headers, and `band1`, `band2` and so on are the rows under it.
 */
export type HeaderLevel = 'band' | `band${number}` | 'header' | 'filter';

/** The level name of group header row `level`, where 0 is the outermost. */
export const bandLevelName = (level: number): HeaderLevel => (level === 0 ? 'band' : `band${level}`);

/** The row of group headers a level names, or null when it is not one. */
export const bandLevelOf = (level: HeaderLevel): number | null =>
  level === 'band' ? 0 : level.startsWith('band') ? Number(level.slice(4)) : null;

/** Where header focus sits, as a column index in the current layout. */
export interface HeaderFocusTarget {
  level: HeaderLevel;
  ci: number;
}

/** Pixels added or removed by one Alt + Shift + Left or Right press. */
export const RESIZE_STEP = 10;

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

/**
 * Keyboard focus for the header rows. Header cells join the grid's
 * `aria-activedescendant` model: the scrolling body keeps DOM focus and this
 * hook tracks which header cell is the active descendant.
 */
export function useHeaderFocus<T>(opts: HeaderFocusOptions<T>) {
  // Focus is stored by column key so it follows a column that moves.
  const [focus, setFocus] = useState<{ level: HeaderLevel; key: string } | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const focusRef = useRef(focus);
  focusRef.current = focus;

  const levels: HeaderLevel[] = opts.disabled
    ? []
    : [
        ...Array.from({ length: opts.layout.bandRows }, (_, level) => bandLevelName(level)),
        'header',
        ...(opts.showFloatingFilters ? (['filter'] as const) : []),
      ];
  let ci = focus ? opts.layout.columns.findIndex((c) => c.key === focus.key) : -1;
  // The focused column may no longer start its band after a move, so use the band's start
  const focusBand = focus ? bandLevelOf(focus.level) : null;
  if (focusBand !== null && ci >= 0) {
    for (const start of bandStarts(opts.layout, focusBand).reverse()) {
      if (start <= ci) {
        ci = start;
        break;
      }
    }
  }
  const target: HeaderFocusTarget | null =
    focus && ci >= 0 && levels.includes(focus.level) ? { level: focus.level, ci } : null;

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
    if (!followed) setFocus(null);
  }, [opts.activeCell]);

  useEffect(() => {
    if (target) optsRef.current.scrollToCell(-1, target.ci);
    // target is rebuilt every render, so depend on its two fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.level, target?.ci]);

  useEffect(() => {
    if (opts.disabled) setFocus(null);
  }, [opts.disabled]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): boolean => {
    const o = optsRef.current;
    if (o.disabled) return false;
    const s = o.stateRef.current;
    const f = focusRef.current;
    const key = e.key;

    if (e.target !== e.currentTarget) {
      // Escape inside a floating filter input returns focus to its cell
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-filter-col]') : null;
      if (key === 'Escape' && el?.dataset.filterCol) {
        e.preventDefault();
        setFocus({ level: 'filter', key: el.dataset.filterCol });
        o.focusGrid();
        return true;
      }
      return false;
    }
    if (s.editingCell) return false;

    const mod = e.metaKey || e.ctrlKey;
    const lay = o.layout;
    const lvls = levels;

    if (!f || !target) {
      // Arrow up from the first row enters the header, at the same column
      const a = s.activeCell;
      if (key === 'ArrowUp' && !mod && !e.altKey && !e.shiftKey && a && a.rowIndex === 0) {
        const col = lay.columns[a.colIndex];
        if (!col) return false;
        e.preventDefault();
        setFocus({ level: lvls[lvls.length - 1], key: col.key });
        return true;
      }
      return false;
    }

    const col = lay.columns[target.ci];
    const n = lay.columns.length;
    const targetBand = bandLevelOf(target.level);
    const starts = targetBand !== null ? bandStarts(lay, targetBand) : null;
    const goTo = (next: number) => {
      const c = lay.columns[next];
      if (c) setFocus({ level: target.level, key: c.key });
    };
    const step = (dir: 1 | -1) => {
      if (starts) goTo(starts[starts.indexOf(target.ci) + dir] ?? target.ci);
      else goTo(Math.max(0, Math.min(n - 1, target.ci + dir)));
    };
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
    switch (key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        step(arrowStep as 1 | -1);
        return swallow();
      case 'Home':
        goTo(starts ? starts[0] : 0);
        return swallow();
      case 'End':
        goTo(starts ? starts[starts.length - 1] : n - 1);
        return swallow();
      case 'ArrowUp': {
        const lvl = lvls[Math.max(0, lvls.indexOf(target.level) - 1)];
        const lvlBand = bandLevelOf(lvl);
        const at = lvlBand !== null ? [...bandStarts(lay, lvlBand)].reverse().find((x) => x <= target.ci) ?? 0 : target.ci;
        setFocus({ level: lvl, key: lay.columns[at].key });
        return swallow();
      }
      case 'ArrowDown': {
        const idx = lvls.indexOf(target.level);
        if (idx < lvls.length - 1) setFocus({ level: lvls[idx + 1], key: col.key });
        else if (s.visibleRows.length > 0) {
          setFocus(null);
          o.selectCell(0, target.ci);
        }
        return swallow();
      }
      case 'Escape':
        setFocus(null);
        return swallow();
      case 'Tab':
        setFocus(null);
        return true; // focus leaves the grid
      default:
        break;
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
