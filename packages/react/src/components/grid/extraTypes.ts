import type React from 'react';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { CobaltGridApi } from '../CobaltGrid.js';
import type { IconName } from './icons.js';
import type { MenuEntry } from './menuTree.js';

/** One button of the title bar. */
export interface TitleBarAction<T = Record<string, unknown>> {
  key: string;
  /** The text of the button. With `icon` only, it is the accessible name. */
  label: string;
  icon?: IconName;
  /** Show only the icon. The label stays as the accessible name and tooltip. */
  iconOnly?: boolean;
  onClick: (api: CobaltGridApi<T>) => void;
  disabled?: boolean | ((api: CobaltGridApi<T>) => boolean);
}

/** The bar above the grid. See the `titleBar` prop. */
export interface GridTitleBar<T = Record<string, unknown>> {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Buttons at the end of the bar. */
  actions?: TitleBarAction<T>[];
  /** Your own content between the title and the buttons. */
  children?: React.ReactNode | ((api: CobaltGridApi<T>) => React.ReactNode);
}

/** What a cell pop-up function is given. */
export interface CellPopupParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  value: unknown;
  api: CobaltGridApi<T>;
}

/** What a header pop-up function is given. */
export interface HeaderPopupParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  colIndex: number;
  api: CobaltGridApi<T>;
}

/** Pop-ups on cells, rows and headers. See the `popups` prop. */
export interface GridPopupOptions<T = Record<string, unknown>> {
  /** `'hover'` (default) opens after the pointer rests on the target. `'click'` opens on a click. */
  trigger?: 'hover' | 'click';
  /** Milliseconds the pointer rests before a hover pop-up opens. Default 400. */
  delay?: number;
  /** Content for a body cell. Return nothing for no pop-up. A cell with none falls back to `row`. */
  cell?: (params: CellPopupParams<T>) => React.ReactNode;
  /** Content for a row, shown over any cell that `cell` gave nothing for. */
  row?: (params: { row: GridRow<T>; rowIndex: number; api: CobaltGridApi<T> }) => React.ReactNode;
  /** Content for a column header. */
  header?: (params: HeaderPopupParams<T>) => React.ReactNode;
}

/** Where `api.showPopup` puts the pop-up: under an element, or at a point in the window. */
export type PopupTarget = HTMLElement | { x: number; y: number };

/** What `api.showPopup` is given besides the content. */
export interface ShowPopupOptions {
  /** Accessible name of the pop-up. */
  label?: string;
}

/** What `emptyAreaMenu` is given. */
export interface EmptyAreaMenuParams<T = Record<string, unknown>> {
  api: CobaltGridApi<T>;
  /** Where the right click was, in the window. */
  x: number;
  y: number;
}

/** The `emptyAreaMenu` prop: `true` for the built-in entries, or a function that gets them and returns the list. */
export type EmptyAreaMenu<T = Record<string, unknown>> =
  | boolean
  | ((params: EmptyAreaMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]);

/** A pop-up that `api.showPopup` asked for. */
export interface PopupRequest {
  id: number;
  target: PopupTarget;
  content: React.ReactNode;
  options?: ShowPopupOptions;
}
