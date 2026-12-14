import { useEffect, useRef, useState } from 'react';
import type React from 'react';
import type { GridState } from '@cobalt-grid/core';
import type { HeaderFocusTarget, HeaderLevel, HeaderNav } from '@cobalt-grid/core/internal';
import type { HeaderContext } from './Header.js';
import type { ColumnLayout } from './layout.js';
import type { ShortcutMatcher } from './shortcuts.js';
import { inputPart } from '../lazyParts.js';

export type { HeaderFocusTarget, HeaderLevel };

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

/**
 * Keyboard focus for the header rows. Header cells join the grid's
 * `aria-activedescendant` model: the scrolling body keeps DOM focus and this
 * hook tracks which header cell is the active descendant.
 */
export function useHeaderFocus<T>(opts: HeaderFocusOptions<T>) {
  // Focus is stored by column key so it follows a column that moves. The controller holds it, and this state mirrors it,
  // so a change draws again. Focus starts with a key, so the controller is made when the input part has loaded.
  const [, setMirror] = useState<unknown>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const navRef = useRef<HeaderNav | null>(null);
  const loaded = inputPart.get();
  const target: HeaderFocusTarget | null = navRef.current && loaded ? loaded.headerTarget(navRef.current, opts) : null;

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
    if (!followed) navRef.current?.clear();
  }, [opts.activeCell]);

  useEffect(() => {
    if (target) optsRef.current.scrollToCell(-1, target.ci);
    // target is rebuilt every render, so depend on its two fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.level, target?.ci]);

  useEffect(() => {
    if (opts.disabled) navRef.current?.clear();
  }, [opts.disabled]);

  // The keys are the input part's. A key reaches here through it, so the part has loaded by then.
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): boolean => {
    const part = inputPart.get();
    if (!part) return false;
    navRef.current ??= new part.HeaderNav(() => setMirror(navRef.current?.focus ?? null));
    return part.headerKeyDown(optsRef.current, navRef.current, e);
  };

  return {
    target,
    onKeyDown,
    activeId: target ? headerCellId(opts.gridId, target.level, target.ci) : undefined,
  };
}
