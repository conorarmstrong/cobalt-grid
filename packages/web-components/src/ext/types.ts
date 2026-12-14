import type { CellMerge, CellNote, ColourScale, ColumnDef, ColumnFilter, ConditionalFormat, GridEngine, GridOptions, GridRow, NaturalLanguageFilterHook, QuickSearchOptions } from '@cobalt-grid/core';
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

/**
 * A function that draws content of your own into the grid. `el` is the same element each call and keeps what is in it, so a call may
 * update it in place. Return text or a node to place in `el` (a node placed before is replaced only by a different one), or nothing
 * when you filled `el` yourself. A function you return runs before the next call and when the content is let go.
 */
export type SlotFn<P> = (params: P, el: HTMLElement) => string | Node | null | void | (() => void);

/** What `renderFloatingFilter` is given for the filter box of one column. */
export interface ElementFloatingFilterRenderParams<T extends Record<string, unknown> = Record<string, unknown>> {
  column: ColumnDef<T>;
  colIndex: number;
  /** The filter on this column when it is one condition, else `undefined` */
  filter: ColumnFilter | undefined;
  /** Every filter on this column */
  filters: ColumnFilter[];
  /** Sets the filter of this column. `null` clears it. */
  setFilter: (filter: ColumnFilter | null) => void;
  api: PartApi<T>;
  /** The box the grid draws, or null when the column has no filter. Return it, or put it in your own content, to keep it. */
  defaultNode: Node | null;
}

/** What `renderFindBar` is given. The find stays the grid's: this is how to drive it from your own bar. */
export interface ElementFindBarParams<T extends Record<string, unknown> = Record<string, unknown>> {
  query: string;
  /** Sets the text to find. The search runs as it changes. */
  onQuery: (text: string) => void;
  /** Matches found so far */
  count: number;
  /** The current match, from 0, or -1 */
  index: number;
  /** False while the search is still running */
  done: boolean;
  /** True when more matches were found than `cap` */
  capped: boolean;
  cap: number;
  onNext: () => void;
  onPrev: () => void;
  /** Closes the find and clears its marks */
  onClose: () => void;
  /** Goes up each time Ctrl+F is pressed, to put the cursor back in your box */
  focusTick: number;
  api: PartApi<T>;
  /** The bar the grid draws. Return it, or put it in your own content, to keep it. */
  defaultNode: Node;
}

/** Detail of `cobalt-pinned-area-change`. */
export interface PinnedAreaChangeDetail {
  side: 'left' | 'right';
  /** Pixels, or null while the width is left to `pinnedMaxWidth` */
  width: number | null;
  collapsed: boolean;
}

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
  /** Replaces the filter box of every column in the floating filter row. */
  renderFloatingFilter: SlotFn<ElementFloatingFilterRenderParams<T>> | undefined;
  /** Holds each pinned area to a width, in pixels: one number for both, or one for each. Its columns scroll inside the area. */
  pinnedMaxWidth: number | { left?: number; right?: number } | undefined;
  /** Replaces the find bar. Runs each time the find changes while the bar is open. */
  renderFindBar: SlotFn<ElementFindBarParams<T>> | undefined;
  /** How quick search reads its text: any word, phrases, exclusions, chosen columns, ranking and fuzzy matching. */
  searchOptions: QuickSearchOptions | undefined;
}

/** The methods the lazy parts of the element add. Each loads its part first, so each returns a promise. */
export interface PartMethods {
  /** Shows content in a pop-up under an element, or at a point in the window. One at a time. */
  showPopup(target: Element | { x: number; y: number }, content: PopupContent, options?: { label?: string }): Promise<void>;
  /** Closes the pop-up that `showPopup` or `popups` opened. */
  hidePopup(): Promise<void>;
  /** Sets the width of a pinned area, or collapses it, as its handle does. Raises `cobalt-pinned-area-change`. */
  setPinnedArea(side: 'left' | 'right', change: { width?: number | null; collapsed?: boolean }): Promise<void>;
  /** Opens the find bar and searches the text cells show. Needs `enable-find`. Resolves with the number of matching cells. */
  find(text: string): Promise<number>;
  /** Moves to the next match, wrapping round. */
  findNext(): Promise<void>;
  /** Moves to the previous match, wrapping round. */
  findPrevious(): Promise<void>;
  /** Closes the find bar and clears the marks. */
  closeFind(): Promise<void>;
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
  /** Lets the user drag the inner edge of a pinned area to set its width, double click it to collapse it, and use the arrow keys on it. */
  resizablePinnedAreas?: boolean;
  /** Ctrl or Cmd+F opens a find bar over the grid, and `find` works. It marks matches and hides no rows. */
  enableFind?: boolean;
}
