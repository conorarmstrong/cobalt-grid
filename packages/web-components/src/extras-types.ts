import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import type { EditController } from './edit.js';
import type { MenuController } from './menu.js';
import type { SelectionController } from './selection.js';
import type { SwipeActions } from '@cobalt-grid/dom/touch';

/** One entry of the context menu or the export menu. */
export type MenuEntry =
  | {
      kind?: 'item';
      label: string;
      /** Text shown at the end of the entry, such as `Ctrl+C` */
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      /** Drawn in the danger colour */
      danger?: boolean;
      /** Entries that open as a group under this one. Then `onSelect` is not used. */
      items?: MenuEntry[];
      onSelect?: () => void;
    }
  | { kind: 'separator' };

/** What `contextMenuItems` is told about the cell the menu is for. */
export interface ContextMenuParams<T = Record<string, unknown>> {
  row: GridRow<T> | undefined;
  column: ColumnDef<T> | undefined;
  /** Position in the visible rows */
  rowIndex: number;
  /** Position in the visible columns */
  colIndex: number;
  /** The `<cobalt-grid>` element */
  element: HTMLElement;
}

export type ExportFormat = 'csv' | 'xlsx' | 'json' | 'pdf';

/** What the parts that load later need from the element. */
export interface ExtrasHost<T extends Record<string, unknown>> {
  ctx: GridContext<T>;
  edit: EditController<T>;
  menu: MenuController<T>;
  selection: SelectionController<T>;
  element: HTMLElement;
  /** Adds a style sheet to the shadow root, as the element adds its own */
  addCss(css: string): void;
  wrap: HTMLElement;
  /** The formula bar goes before this node */
  before: HTMLElement;
  /** Shows a short notice and announces it */
  notify(text: string): void;
  exportAs(format: ExportFormat): void;
  /** Resolves to the Markdown table, once the text writers have loaded */
  markdown(): Promise<string>;
  /** The user's own menu, which gets the default entries and returns the whole list */
  customItems(params: ContextMenuParams<T>, defaults: MenuEntry[]): MenuEntry[];
  /** The value a formula bar shows, and stores */
  rawAt(rowIndex: number, colIndex: number): unknown;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  focusGrid(): void;
  /** True when the fill handle is on, so the cell menu offers to fill */
  fillOn(): boolean;
  /** What pulling the grid down runs: the `onRefresh` function and the `cobalt-refresh` event. Null when pull to refresh is off. */
  refresh(): (() => unknown) | null;
  /** The `swipeActions` property, whose buttons the cell menu lists */
  swipeActions(): SwipeActions<T> | undefined;
}
