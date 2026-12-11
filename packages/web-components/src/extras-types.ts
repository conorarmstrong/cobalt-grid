import type { CellRange, ColumnDef, GridRow } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import type { EditController } from './edit.js';
import type { MenuController } from './menu.js';
import type { SelectionController } from './selection.js';

/** One entry of the context menu or the export menu. */
export type MenuEntry =
  | {
      kind?: 'item';
      label: string;
      /** Text shown at the end of the entry, such as `Ctrl+C` */
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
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
  wrap: HTMLElement;
  /** The formula bar goes before this node */
  before: HTMLElement;
  /** Writes text to the clipboard, and says so when it cannot */
  copyText(text: string): Promise<boolean>;
  /** Reads the clipboard and pastes it at the selection, and says so when it cannot */
  pasteFromClipboard(): void;
  exportAs(format: ExportFormat): void;
  /** The grid as a Markdown table */
  markdown(): string;
  /** The user's own menu, which gets the default entries and returns the whole list */
  customItems(params: ContextMenuParams<T>, defaults: MenuEntry[]): MenuEntry[];
  /** The value a formula bar shows, and stores */
  rawAt(rowIndex: number, colIndex: number): unknown;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  focusGrid(): void;
  lastRange(): CellRange | undefined;
}
