import type { MenuEntry } from './menuTree.js';
import type React from 'react';
import type { ColumnDef, GridEngine, GridState } from '@cobalt-grid/core';
import { getCellValue, isCellEditable } from '@cobalt-grid/core';
import type { ColumnLayout } from './layout.js';
import type { GroupHeaderOptions } from './groupHeaders.js';
import type { Translate } from './locale.js';
import type { RowSelectHeaderParams } from './utilityColumns.js';
import type { HeaderFocusTarget } from './headerFocus.js';
import type { FloatingFilterParams } from '../CobaltGrid.js';

export const COLUMN_DRAG_MIME = 'application/x-cg-column';

/** Stable callbacks for the header; identity never changes. */
export interface HeaderContext<T> {
  engine: GridEngine<T>;
  t: Translate;
  openMenu: (col: ColumnDef<T>, anchor: DOMRect, tab: 'general' | 'filter') => void;
  startResize: (e: React.MouseEvent, colIndex: number) => void;
  autoSize: (colKey: string) => void;
  toggleGroupBand: (name: string, keys: string[]) => void;
  /** The keys of the columns under a group header, first the one that stays when it closes */
  groupKeys: (key: string, level: number) => string[];
  draggingColumn: { current: string | null };
  /** The grid is laid out right to left */
  rtl: boolean;
  /** Select every cell, from the corner of the row numbers column */
  selectAllCells?: () => void;
  /** Select a column's cells from its header, for `selectColumnOnHeaderClick`. Returns true when it did. */
  selectColumn?: (colIndex: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => boolean;
  /** Keeps a new name for a group header */
  renameGroup?: (key: string, name: string) => void;
  /** Opens a menu of your entries at a point, for the group header menu */
  showMenu?: (items: MenuEntry[], x: number, y: number, opener: HTMLElement) => void;
  /** Set by the group header row: opens a group's name for editing */
  beginGroupRename?: (key: string) => void;
  /** Sets every editable cell of a boolean column in the filtered rows, from its check-all box */
  checkAll?: (col: ColumnDef<T>, checked: boolean) => void;
  /** The grid's `context`, for `headerClass`, `headerStyle` and `headerTooltip` functions */
  context?: unknown;
  /** Turns a header title into a box, for a `renameable` column, or with `null` takes it back. Called by a double click, the menu and the box. */
  startRename?: (colKey: string | null) => void;
  /** Draws the header cell of the checkbox column, from `rowSelectColumn.renderHeader` */
  renderSelectHeader?: (params: RowSelectHeaderParams) => React.ReactNode;
  /** Replaces the box of a floating filter. `api` is added by the grid. */
  renderFloatingFilter?: (params: Omit<FloatingFilterParams<T>, 'api'>) => React.ReactNode;
}

export interface HeaderProps<T> {
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  state: GridState<T>;
  showFloatingFilters: boolean;
  enableColumnMenu: boolean;
  collapsedGroups: Record<string, boolean>;
  ctx: HeaderContext<T>;
  gridId: string;
  headerFocus: HeaderFocusTarget | null;
  /** The `groupHeaders` prop */
  groupHeaders?: GroupHeaderOptions;
  /** The names users gave group headers, by group key, that the grid keeps */
  groupNames?: Record<string, string>;
  /** Changes when `isRowSelectable` is replaced, so the select-all checkbox is worked out again */
  selectableVersion?: number;
  /** The column whose title is being renamed */
  renamingKey?: string | null;
}

/** How many editable cells of the filtered rows are checked, out of how many are editable. */
export function checkTally<T>(state: GridState<T>, col: ColumnDef<T>): { on: number; total: number } {
  let on = 0;
  let total = 0;
  for (const r of state.processedRows) {
    if ((r.kind ?? 'data') !== 'data' || r.total || !isCellEditable(col, r, state.treeData)) continue;
    total++;
    if (getCellValue(r, col)) on++;
  }
  return { on, total };
}
