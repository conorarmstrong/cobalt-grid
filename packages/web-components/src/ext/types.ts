import type { CellMerge, CellNote, ColourScale, ColumnDef, ConditionalFormat, GridEngine, GridOptions, GridRow, NaturalLanguageFilterHook } from '@cobalt-grid/core';
import type { PasteMode, RangeHighlight } from '@cobalt-grid/dom/selection-tools';
import type { MenuEntry } from '../extras-types.js';

// The types of the properties the lazy parts add to the element. Types only, so none of this is in any bundle.

/** The element, as the functions of a part that the app gives are called with it */
export interface PartApi<T extends Record<string, unknown> = Record<string, unknown>> extends HTMLElement {
  gridEngine: GridEngine<T>;
  autosizeColumns(): void;
  exportAs(format: string): Promise<void>;
}

/** Text, a node, or nothing */
export type PopupContent = string | Node | null | undefined;

/** The buttons, text and content of the bar above the toolbar. */
export interface ElementTitleBar<T extends Record<string, unknown> = Record<string, unknown>> {
  title?: string;
  subtitle?: string;
  /** Your own content between the text and the buttons: a node, text, or a function of the element */
  content?: PopupContent | ((api: PartApi<T>) => PopupContent);
  actions?: Array<{
    key: string;
    label: string;
    /** Shows the label as the tooltip and the accessible name only */
    iconOnly?: boolean;
    onClick(api: PartApi<T>): void;
    disabled?: boolean | ((api: PartApi<T>) => boolean);
  }>;
}

/** Pop-ups on cells, rows and headers. */
export interface ElementPopups<T extends Record<string, unknown> = Record<string, unknown>> {
  /** `'hover'` (default) opens after the pointer rests on the target. `'click'` opens on a click. */
  trigger?: 'hover' | 'click';
  /** Milliseconds the pointer rests before a hover pop-up opens. Default 400. */
  delay?: number;
  cell?(params: { row: GridRow<T>; column: ColumnDef<T>; rowIndex: number; colIndex: number; value: unknown; api: PartApi<T> }): PopupContent;
  row?(params: { row: GridRow<T>; rowIndex: number; api: PartApi<T> }): PopupContent;
  header?(params: { column: ColumnDef<T>; colIndex: number; api: PartApi<T> }): PopupContent;
}

/** `true` for the built-in entries, or a function that gets them and returns the whole list. */
export type ElementEmptyAreaMenu<T extends Record<string, unknown> = Record<string, unknown>> =
  | boolean
  | ((params: { api: PartApi<T>; x: number; y: number }, defaults: MenuEntry[]) => MenuEntry[]);

/** What `renderFocusOutline` is given. */
export interface ElementFocusOutlineParams<T extends Record<string, unknown> = Record<string, unknown>> {
  rowIndex: number;
  colIndex: number;
  column: ColumnDef<T> | undefined;
  row: GridRow<T> | undefined;
  editing: boolean;
}

/** Detail of `cobalt-cell-notes-change`. `change.text` is null when the note was removed. */
export interface CellNotesChangeDetail {
  notes: CellNote[];
  change: { rowId: GridRow['id']; colKey: string; text: string | null };
}

/** Detail of `cobalt-merge-change`. */
export interface MergeChangeDetail {
  merges: CellMerge[];
}

/** What the group header options are given for one group header cell. */
export interface ElementGroupHeaderParams {
  /** The name of the group */
  name: string;
  /** Names the group and its parents */
  key: string;
  /** The row of group headers: 0 is the outermost */
  level: number;
  /** The group has more than one column, so it can close */
  collapsible: boolean;
  collapsed: boolean;
  /** Closes or opens the group */
  toggle: () => void;
}

/** The behaviour of the group headers: the menu of a right click. The other options of the React grid's `groupHeaders` are React only. */
export interface ElementGroupHeaders {
  /** Runs first on a right click on a group header */
  onContextMenu?: (params: ElementGroupHeaderParams, event: MouseEvent) => void;
  /** A menu for the right click: Collapse or Expand group, Autosize group columns and Hide group columns. `true` shows them, or a function gets them and returns the whole list. */
  menu?: boolean | ((params: ElementGroupHeaderParams, defaults: MenuEntry[]) => MenuEntry[]);
}

/** What `validateFormula` is asked about. */
export interface ElementValidateFormulaParams<T extends Record<string, unknown> = Record<string, unknown>> {
  /** The typed text, starting with `=`, with references as typed (`A1`) */
  formula: string;
  row: GridRow<T>;
  column: ColumnDef<T>;
}

/** What an overlay is fixed to. */
export type ElementOverlayAnchor =
  | { type: 'cell'; rowId: GridRow['id']; colKey: string }
  | { type: 'range'; from: { rowId: GridRow['id']; colKey: string }; to: { rowId: GridRow['id']; colKey: string } }
  | { type: 'header'; colKey: string };

/** Your own content fixed to a cell, a range or a column header. It follows the anchor as the grid scrolls, sorts, filters, resizes and moves columns, and is not drawn while the anchor is not. */
export interface ElementOverlay {
  /** Names the overlay */
  id: string;
  anchor: ElementOverlayAnchor;
  /** A node or text. A function gets the size of the anchor and is called again when that changes. */
  content: Node | string | null | ((box: { width: number; height: number }) => Node | string | null);
  /** `'cover'` (default) fills the anchor. `'below'` and `'above'` sit against its edge, at its start, at least as wide as it. */
  placement?: 'cover' | 'below' | 'above';
  className?: string;
  /** Extra style for the box that holds the content. Its position and size are set by the grid. */
  style?: Partial<CSSStyleDeclaration>;
}

/** A button of the bulk bar. */
export interface ElementBulkAction<T extends Record<string, unknown> = Record<string, unknown>> {
  key: string;
  label: string;
  onSelect(params: { rows: GridRow<T>[]; rowIds: Array<GridRow<T>['id']>; api: PartApi<T> }): void;
  danger?: boolean;
}

/** The built-in buttons of the bulk bar. */
export type ElementBulkActionName = 'export' | 'delete';

/** The properties the lazy parts of the element add. */
export interface PartProps<T extends Record<string, unknown> = Record<string, unknown>> {
  /** Imports a file dropped on the element. `true`, or the options of `importFile`. */
  fileImport: boolean | import('@cobalt-grid/core/internal/import-file').GridImportOptions<T>;
  /** Rules that style cells by their value. */
  conditionalFormats: ConditionalFormat[] | undefined;
  /** Cells shaded between two or three colours by where their number falls in the column. */
  colourScales: ColourScale[] | undefined;
  /** Notes on cells. Set it, and it follows the notes users make. */
  cellNotes: CellNote[] | undefined;
  /** Merged cells. Set it, and it follows the merges users make. */
  cellMerges: CellMerge[] | undefined;
  titleBar: ElementTitleBar<T> | undefined;
  popups: ElementPopups<T> | undefined;
  emptyAreaMenu: ElementEmptyAreaMenu<T> | undefined;
  sortTypes: GridOptions<T>['sortTypes'];
  postSort: GridOptions<T>['postSort'];
  sortWorker: GridOptions<T>['sortWorker'];
  /** Your model for the plain-language filter box, or `true` for the built-in English parser alone. */
  naturalLanguageFilter: NaturalLanguageFilterHook | true | undefined;
  /** Sample values in the schema the model is given, 0 to 5. */
  aiSampleRows: number | undefined;
  /** Adds a microphone to the search box and to the editor of a cell. `{ lang }` sets the language. */
  enableVoiceInput: boolean | { lang?: string } | undefined;
  /** Draws the outline of the active cell yourself. The result goes in the cell, over its content. */
  renderFocusOutline: ((params: ElementFocusOutlineParams<T>) => Node | string | null | undefined) | undefined;
  /** Ranges drawn in a colour, like the selection. `addRangeHighlight` adds more. */
  rangeHighlights: RangeHighlight[] | undefined;
  /** Puts a handle at the corner of the selection that grows it when dragged, in place of the fill handle. */
  rangeHandle: boolean | undefined;
  /** Draws a moving outline round the cells of the last copy or cut. */
  copyOutline: boolean | undefined;
  /** How a paste places its rows: over cells, into rows with the same key, or as new rows. */
  pasteMode: PasteMode | undefined;
  /** The key of the column `pasteMode: 'update'` matches rows on. Default: the column the paste starts in. */
  pasteKey: string | undefined;
  /** A blank pasted cell leaves the cell under it as it is. */
  pasteSkipBlanks: boolean | undefined;
  /** A bar for the selected rows. `true` for Export and Delete, or a list of names and your own buttons. */
  bulkActions: boolean | readonly (ElementBulkActionName | ElementBulkAction<T>)[] | undefined;
  /** Holds a paste or fill in a list of the cells it would change, until the user confirms. */
  previewChanges: boolean | undefined;
  /** Names for ranges, such as `{ Sales: 'B2:B10' }`, so a formula can say `=SUM(Sales)`. Each range is `A1` text read against the grid as it is when this is set. */
  namedRanges: Record<string, string> | undefined;
  /** Asked about each typed or pasted formula. Return a message, or `false`, to refuse it. Anything else lets it through. */
  validateFormula: ((params: ElementValidateFormulaParams<T>) => string | false | null | void) | undefined;
  /** Help while a formula is typed: function and range names to pick from, the arguments of the function the caret is in, the result of the formula, boxes round the cells it names, and a click on a cell to put it in. A formula that cannot be read is refused. */
  formulaHelp: boolean | undefined;
  /** Your own content fixed to cells, ranges and column headers, following them as the grid scrolls. */
  overlays: ElementOverlay[] | undefined;
  /** Group header behaviour: the menu of a right click on a group header. */
  groupHeaders: ElementGroupHeaders | undefined;
  /** Copy and cut put a JSON array of records on the clipboard, and paste reads one. */
  clipboardJson: boolean | undefined;
}

/** The methods the lazy parts of the element add. Each loads its part first, so each returns a promise. */
export interface PartMethods {
  /** Shows content in a pop-up under an element, or at a point in the window. One at a time. */
  showPopup(target: Element | { x: number; y: number }, content: PopupContent, options?: { label?: string }): Promise<void>;
  /** Closes the pop-up that `showPopup` or `popups` opened. */
  hidePopup(): Promise<void>;
  /** Draws a range in a colour. A highlight with the same `id` is replaced. */
  addRangeHighlight(highlight: RangeHighlight): Promise<void>;
  /** Removes a highlight made with `addRangeHighlight`. Highlights of `rangeHighlights` are not touched. */
  removeRangeHighlight(id: string): Promise<void>;
  /** Removes every highlight made with `addRangeHighlight`. */
  clearRangeHighlights(): Promise<void>;
}

/** The properties of the lazy parts that are attributes of the element, as the wrappers take them: a flag is on when true. */
export interface PartAttrs {
  /** Offers Add note, Edit note and Delete note in the cell menu, and Shift+F2 on the active cell. Notes are drawn whatever this is set to. */
  enableCellNotes?: boolean;
  /** Offers Merge cells and Unmerge cells in the cell menu. */
  enableMergeCells?: boolean;
  /** Keeps the scroll bars on screen, in place of the thin ones some systems fade out. */
  alwaysShowScrollbars?: boolean;
  /** A wheel or trackpad gesture scrolls one direction at a time, the one it starts in. */
  scrollAxisLock?: boolean;
  /** Hides the built-in outline of the active cell and the focused header cell. */
  hideFocusOutline?: boolean;
  /** Shows selection, errors, sort and filter state with patterns and shapes as well as colour. */
  stateMarks?: boolean;
  /** What Tab does in the body: `'cells'` (default) moves to the next cell, `'leave'` moves focus on to the next control on the page. */
  tabBehavior?: 'cells' | 'leave';
}
