import type { ChartModel } from '@cobalt-grid/core/internal/charts';
import type { CellMerge, CellNote, ColourScale, ColumnDef, ConditionalFormat, GridEngine, GridOptions, GridRow, NaturalLanguageFilterHook } from '@cobalt-grid/core';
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

/** Detail of `cobalt-chart-change`: the list of chart models after a chart was made, changed, removed or restored. */
export interface ChartChangeDetail {
  models: ChartModel[];
  change: { type: 'created' | 'updated' | 'removed' | 'restored'; id?: string };
}

/** Detail of `cobalt-pivot-drill-down`: the cell whose records were asked for. */
export interface PivotDrillDownDetail<T extends Record<string, unknown> = Record<string, unknown>> {
  /** The pivot row, which may be a subtotal or the grand total */
  row: GridRow<T>;
  /** The column the pivot made, or a row group column for the whole row */
  column: ColumnDef<T>;
  /** The records the cell was made from, in the order the pivot read them */
  records: GridRow<T>[];
}

/** Detail of `cobalt-pivot-tree-map-click`: the labels of the cell, outermost group first. */
export interface PivotTreeMapClickDetail {
  path: string[];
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
  /** The charts made from models. Set it, and it follows the charts users and the methods make. */
  chartModels: ChartModel[] | undefined;
}

/** The methods the lazy parts of the element add. Each loads its part first, so each returns a promise. */
export interface PartMethods {
  /** Shows content in a pop-up under an element, or at a point in the window. One at a time. */
  showPopup(target: Element | { x: number; y: number }, content: PopupContent, options?: { label?: string }): Promise<void>;
  /** Closes the pop-up that `showPopup` or `popups` opened. */
  hidePopup(): Promise<void>;
  /** Adds a chart from a model, and resolves to it with its `id`. */
  createChart(model: ChartModel): Promise<ChartModel>;
  /** Changes a chart. Resolves to false when no chart has that id. */
  updateChart(id: string, changes: Partial<ChartModel>): Promise<boolean>;
  /** Takes a chart away. Resolves to false when no chart has that id. */
  removeChart(id: string): Promise<boolean>;
  /** Opens the chart builder, for the chart with this id or for a new one. */
  openChartBuilder(id?: string): Promise<void>;
  /** Shows the records behind a pivot cell in a table where editable cells can be changed. */
  showPivotRecords(records: GridRow[], title?: string): Promise<void>;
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
  /** Adds a Chart button to the toolbar and Chart selection to the cell menu. */
  enableCharts?: boolean;
  /** Adds a Pivot button to the toolbar, which turns the pivot on and off. It shows once the pivot has a value. */
  enablePivotSwitch?: boolean;
  /** Shows the pivot panel under the grid: switch, layout, totals, heat map, fields, areas and saved layouts. */
  pivotPanel?: boolean;
  /** Shows a tree map of the pivot under the grid. */
  pivotTreeMap?: boolean;
  /** Adds Show records to the cell menu while the pivot is on. It raises `cobalt-pivot-drill-down` and opens the records. */
  pivotDrillDown?: boolean;
}
