import type { CellAddress, ColumnDef } from '@cobalt-grid/core';
import type { MenuEntry } from './Menus.js';

/** The menu or panel the grid has open, with where it opened */
export type PopoverState<T> =
  | { kind: 'column'; x: number; y: number; column: ColumnDef<T>; tab: 'general' | 'filter' }
  | { kind: 'context'; x: number; y: number; rowIndex: number; colIndex: number; anchor?: CellAddress | null }
  | { kind: 'reader'; x: number; y: number; rowIndex: number; colIndex: number; opener?: HTMLElement }
  | { kind: 'export'; x: number; y: number; opener?: HTMLElement }
  | { kind: 'columns'; x: number; y: number; opener?: HTMLElement }
  | { kind: 'calc'; x: number; y: number; opener?: HTMLElement }
  | { kind: 'actions'; x: number; y: number; items: MenuEntry[]; opener: HTMLElement }
  | null;
