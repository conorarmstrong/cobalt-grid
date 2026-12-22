import type { ChartModel } from '@cobalt-grid/core/internal/charts';
import type { CellMerge, CellNote, ColourScale, ColumnDef, ConditionalFormat, GridEngine, GridOptions, GridRow, GridState, NaturalLanguageFilterHook, ColumnFilter, QuickSearchOptions, GanttZoom, RowId, ScheduleChange, WorkCalendar } from '@cobalt-grid/core';
import type { PasteMode, RangeHighlight } from '@cobalt-grid/dom/selection-tools';
import type { ChatOptions } from '@cobalt-grid/core/internal/lazy';
import type { AlignedGridLike } from '@cobalt-grid/dom/view-modes';
import type { MenuEntry } from '../extras-types.js';
import type { DrawResult, SavedFiltersConfig } from '../row-options.js';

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

/** The `tooltips` object. */
export interface ElementTooltipOptions {
  /** Milliseconds the pointer rests on a cell or header before its tooltip shows. Default 400. */
  showDelay?: number;
  /** Milliseconds a tooltip stays up, then hides. Default `0`, which keeps it until the pointer leaves. */
  hideDelay?: number;
  /** Show a tooltip only where the text is cut off, whatever text the tooltip would hold. */
  onlyWhenTruncated?: boolean;
  /** Replaces the content of a tooltip. Return text or a node, or null for no tooltip. */
  render?: (params: { text: string; kind: 'cell' | 'header'; element: HTMLElement }) => string | Node | null | undefined;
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
  /** Notes on cells. Set it, and it follows the notes users make. With the `controlled-cell-notes` attribute, a change is proposed in the event and you apply it by setting this. */
  cellNotes: CellNote[] | undefined;
  /** Merged cells. Set it, and it follows the merges users make. With `controlled-cell-merges`, a change is proposed in the event and you apply it by setting this. */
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
  /** Milliseconds the plain-language filter waits for your model before the built-in reader answers. 0 waits for ever. Default 20000. */
  aiTimeoutMs: number | undefined;
  /** Adds a microphone to the search box and to the editor of a cell. `{ lang }` sets the language. */
  enableVoiceInput: boolean | { lang?: string } | undefined;
  /** Draws the outline of the active cell yourself. The result goes in the cell, over its content. */
  renderFocusOutline: ((params: ElementFocusOutlineParams<T>) => Node | string | null | undefined) | undefined;
  /** The charts made from models. Set it, and it follows the charts users and the methods make. With `controlled-chart-models`, a change is proposed in the event and you apply it by setting this. */
  chartModels: ChartModel[] | undefined;
  /** Replaces the filter box of every column in the floating filter row. */
  renderFloatingFilter: SlotFn<ElementFloatingFilterRenderParams<T>> | undefined;
  /** Holds each pinned area to a width, in pixels: one number for both, or one for each. Its columns scroll inside the area. */
  pinnedMaxWidth: number | { left?: number; right?: number } | undefined;
  /** Replaces the find bar. Runs each time the find changes while the bar is open. */
  renderFindBar: SlotFn<ElementFindBarParams<T>> | undefined;
  /** How quick search reads its text: any word, phrases, exclusions, chosen columns, ranking and fuzzy matching. */
  searchOptions: QuickSearchOptions | undefined;
  /** Tooltips the grid draws, in place of the browser's `title`: on hover and for the active cell or header. `true` takes the defaults. */
  tooltips: boolean | ElementTooltipOptions | undefined;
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
  /** Shows each row as a card, in place of the table, when the grid is narrower than 600 pixels. `true` takes the defaults, or give the breakpoint, the fields and the look. */
  cardView: boolean | ElementCardView<T> | undefined;
  /** Other grids that scroll sideways and change columns with this one. Give each grid the others. */
  alignedGrids: ReadonlyArray<ElementAlignedGrid | null | undefined> | undefined;
  /** A chat that drives the grid through your own model, in a panel the toolbar opens. */
  chat: ChatOptions | undefined;
  /** Shows one object as rows of names and values, with an editor for each value by its type. Replaces the rows and columns. */
  propertyGrid: ElementPropertyGrid | undefined;
  /** A side bar of panels beside the rows: columns, filters, pivot and groups. `true` shows the panels the grid provides. */
  sideBar: boolean | ElementSideBar<T> | undefined;
  /** Shows the rows as a Gantt chart in place of the table. Say which columns hold the dates. Leave it out, or set it to null, for the table. */
  ganttView: ElementGanttView | null | undefined;
  /** Shows the rows as cards in lanes, as the React `KanbanView` does, in place of the table. Cards move by drag or by Alt and an arrow key, and the page writes the move. */
  kanbanView: ElementKanbanView<T> | undefined;
  /** Shows the rows as events in a month, week or day, as the React `CalendarView` does, in place of the table. The page writes the changes the user asks for. */
  calendarView: ElementCalendarView | undefined;
  /** Offers a developer tools button in the toolbar. It opens a panel with the engine's state, how long and how often it recomputed, and a log of changes. */
  devtools: boolean | undefined;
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
  /** Draws a range in a colour. A highlight with the same `id` is replaced. */
  addRangeHighlight(highlight: RangeHighlight): Promise<void>;
  /** Removes a highlight made with `addRangeHighlight`. Highlights of `rangeHighlights` are not touched. */
  removeRangeHighlight(id: string): Promise<void>;
  /** Removes every highlight made with `addRangeHighlight`. */
  clearRangeHighlights(): Promise<void>;
  /** Opens the chat panel. Its conversation is kept while it is closed. */
  openChat(): Promise<void>;
  /** Closes the chat panel. */
  closeChat(): Promise<void>;
  /** Opens a side bar panel by key, or the first one without a key. Needs `sideBar`. */
  openSideBar(key?: string): Promise<void>;
  /** Closes the open side bar panel. */
  closeSideBar(): Promise<void>;
  /** Resolves to the key of the open side bar panel, or `null`. */
  getSideBarPanel(): Promise<string | null>;
  /** Opens the developer tools panel, whatever `devtools` is. */
  openDevtools(): Promise<void>;
  /** Closes the developer tools panel. */
  closeDevtools(): Promise<void>;
}

/** The properties of the lazy parts that are attributes of the element, as the wrappers take them: a flag is on when true. */
export interface PartAttrs {
  /** Offers Add note, Edit note and Delete note in the cell menu, and Shift+F2 on the active cell. Notes are drawn whatever this is set to. */
  enableCellNotes?: boolean;
  /** Offers Merge cells and Unmerge cells in the cell menu. */
  enableMergeCells?: boolean;
  /** Adds a toolbar that formats the selected cells: font, colours, borders, alignment and number format. */
  enableCellFormatting?: boolean;
  /** Keeps the scroll bars on screen, in place of the thin ones some systems fade out. */
  alwaysShowScrollbars?: boolean;
  /** A wheel or trackpad gesture scrolls one direction at a time, the one it starts in. */
  scrollAxisLock?: boolean;
  /** Hides the built-in outline of the active cell and the focused header cell. */
  hideFocusOutline?: boolean;
  /** The `state-marks` attribute: unset draws small default cues for states that would be colour only, `true` the stronger set of patterns and shapes, and `"false"` neither. */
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
  /** Lets the user drag the inner edge of a pinned area to set its width, double click it to collapse it, and use the arrow keys on it. */
  resizablePinnedAreas?: boolean;
  /** Ctrl or Cmd+F opens a find bar over the grid, and `find` works. It marks matches and hides no rows. */
  enableFind?: boolean;
  /** The page scrolls the grid, not the grid itself. The grid is as tall as its rows, the header stays under the top of the window, and only the rows in the window are drawn. `height` is ignored. */
  pageScroll?: boolean;
  /** A write to a row's data refreshes the row. See the grid option `trackDataMutations`. */
  trackDataMutations?: boolean;
}

// ==================== VIEW MODES, CHAT AND THE PROPERTY GRID ====================

/** What `renderCard` is given for one row. */
export interface ElementCardParams<T extends Record<string, unknown> = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
  /** The text of the card's title cell, as the grid shows it */
  title: string;
  /** The other fields, as column and the text of its cell */
  fields: Array<{ column: ColumnDef<T>; text: string }>;
  selected: boolean;
}

/** Options of the card view, which shows each row as a card when the grid is narrow. */
export interface ElementCardView<T extends Record<string, unknown> = Record<string, unknown>> {
  /** The grid shows cards when it is narrower than this, in pixels. Default 600. */
  breakpoint?: number;
  /** The column whose text is the card's title. Default: the first shown column. */
  titleColumn?: string;
  /** The columns shown on a card, in order. Default: every shown column except the title. */
  fields?: string[];
  /** Draws the inside of a card in place of the title and fields. Fill `host`, or return text or a node. Return a function to clean up. The card keeps its own box, keys and selection. */
  renderCard?: (params: ElementCardParams<T>, host: HTMLElement) => string | Node | null | void | (() => void);
}

/** Options of the Gantt view. The rows are the grid's own visible rows, so its sort, filters and search apply. */
export interface ElementGanttView {
  /** The column that holds the title of a task. Default: the first shown column. */
  titleField?: string;
  /** The column that holds the start of a task: a date, a date and time, or `YYYY-MM-DD` text. A row with no readable start gets no bar. */
  startField: string;
  /** The column that holds the end of a task. A task with no end takes four days. */
  endField: string;
  /** Holds the progress of a task, 0 to 100. Without it a bar is drawn full. */
  progressField?: string;
  /** Holds the phase of a task. Each phase gets a summary bar and a row that collapses its tasks. */
  groupField?: string;
  /** Holds the owner of a task, shown as initials. */
  ownerField?: string;
  /** Holds the tasks a task waits on: ids with a link type and lag, as `a`, `bSS`, `cFF+2` or `dSF-1`, or an array. */
  dependencyField?: string;
  /** Holds true for a milestone, a task with no length. */
  milestoneField?: string;
  /** Holds the constraint of a task: `asap`, `snet`, `fnet`, `snlt`, `fnlt`, `mso` or `mfo`. Used with `autoSchedule`. */
  constraintField?: string;
  /** Holds the date a constraint refers to. */
  constraintDateField?: string;
  /** Holds the start the task had when the baseline was set. Drawn as a thin bar under the task. */
  baselineStartField?: string;
  /** Holds the end the task had when the baseline was set. */
  baselineEndField?: string;
  /** Holds the people or things a task needs: `Ann, Bob:50%`, or an array. Used by `showResourceLoad`. */
  resourceField?: string;
  /** Which days are worked, the holidays and the working hours. Without it the weekends are only shaded. */
  calendar?: WorkCalendar;
  /** Plans the dates from the links and works out the critical path. The chart draws the plan and does not change the rows. */
  autoSchedule?: boolean;
  /** Draws the load of each resource, a day at a time, below the timeline. Needs `resourceField`. */
  showResourceLoad?: boolean;
  /** The scale of the timeline. Default `'day'`. The buttons above the chart change it. */
  zoom?: GanttZoom;
  /** Highlights the critical path and its links. Default true. The box above the chart changes it. */
  showCriticalPath?: boolean;
  /** The day of the marker, as `YYYY-MM-DD`. Default today. */
  todayDate?: string;
  /** First day of the week, 0 (Sunday) to 6. Default from the locale of the element, else Monday. */
  weekStart?: number;
  /** Lets the user move a task by dragging its bar or with the arrow keys. Default true. The chart never changes the rows: it raises `cobalt-gantt-shift`. `allow.move` wins over it when both are set. */
  movable?: boolean;
  /** Lets the user change the start or the end of a task by dragging an edge of its bar, or with Alt, Shift and the arrow keys. Default true. The chart raises `cobalt-gantt-resize`. `allow.resize` wins over it when both are set. */
  resizable?: boolean;
  /** Lets the user link two tasks by dragging from a bar's end handle to another bar, or with the Link to action, and remove a link with Delete. Default true. The chart raises `cobalt-gantt-link`. `allow.link` wins over it when both are set. */
  linkable?: boolean;
  /**
   * What a person may do, each on unless it is `false`: move a task, change its start or end, link tasks, set its progress, and open the task box to change, add or delete a task.
   * `move`, `resize` and `link` win over `movable`, `resizable` and `linkable` when both are set. The `read-only` attribute turns off every action but `move`.
   */
  allow?: ElementGanttAllow;
  /** Labels for the task box, by field. Without one the name of the field is used, as `Start date` for `startDate`. */
  fieldLabels?: Record<string, string>;
}

/** What a person may do on a Gantt chart. Each is on unless it is `false`. */
export interface ElementGanttAllow {
  /** Move a task by dragging its bar or with the arrow keys. */
  move?: boolean;
  /** Change the start or the end of a task. */
  resize?: boolean;
  /** Link two tasks, and remove a link. */
  link?: boolean;
  /** Set the progress of a task with the handle on its bar or with Alt and Up or Down Arrow. */
  progress?: boolean;
  /** Open a task in the box to change it. */
  edit?: boolean;
  /** Add a task in the box. */
  create?: boolean;
  /** Delete a task in the box. */
  delete?: boolean;
}

/** Detail of `cobalt-gantt-shift`: the dates a task was moved to. With working hours they are `YYYY-MM-DDTHH:mm`. */
export interface GanttShiftDetail {
  rowId: RowId;
  /** `YYYY-MM-DD` */
  start: string;
  /** `YYYY-MM-DD`, the last day of the task. A milestone ends where it starts. Left out when the task had no end, so none is made up. */
  end?: string;
}

/** Detail of `cobalt-gantt-progress`: the percent complete a task was given, 0 to 100 in steps of 5 from the handle, or 10 from the keys. */
export interface GanttProgressDetail {
  rowId: RowId;
  progress: number;
}

/** Detail of `cobalt-gantt-resize`: the dates a task has after the user dragged an edge of its bar. The same form as `cobalt-gantt-shift`. */
export interface GanttResizeDetail {
  rowId: RowId;
  /** Which edge the user changed */
  edge: 'start' | 'end';
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with working hours */
  start: string;
  /** `YYYY-MM-DD`, the last day of the task, or `YYYY-MM-DDTHH:mm` with working hours */
  end: string;
}

/** Detail of `cobalt-gantt-link`: a link the user added to a task or took away from it. */
export interface GanttLinkDetail {
  /** The task that waits: the one the link is written on */
  rowId: RowId;
  action: 'add' | 'remove';
  /** The task it waits on, as text: it is `String(row.id)`, so compare it with that when row ids are numbers */
  predecessorId: string;
  /** `'FS'`, `'SS'`, `'FF'` or `'SF'` */
  type: 'FS' | 'SS' | 'FF' | 'SF';
  /** Every link the task has now */
  links: Array<{ id: string; type: 'FS' | 'SS' | 'FF' | 'SF'; lag: number }>;
  /** The same links as the text of a dependency field, as `a, bSS+2` */
  value: string;
}

/** Detail of `cobalt-gantt-schedule`: the tasks whose planned dates differ from the rows, as the user applied them. */
export interface GanttScheduleDetail {
  changes: ScheduleChange[];
}

/** A grid to keep in step with: another `<cobalt-grid>`, or anything with an engine and a horizontal scroll. */
export type ElementAlignedGrid = (HTMLElement & { gridEngine: GridEngine<never> }) | AlignedGridLike;

/** What kind of value a property holds, which picks its editor. */
export type PropertyType = 'text' | 'number' | 'boolean' | 'select' | 'date' | 'color' | 'longText';

/** One option of a `select` property. A plain value is its own label. */
export type PropertyOption = string | number | { value: unknown; label: string };

/** How one property shows and edits. */
export interface PropertySpec {
  /** The name shown. Default: the key, as `Max rows` for `maxRows`. */
  label?: string;
  /** Default: read from the value, so a number is `number` and a `true` is `boolean`. */
  type?: PropertyType;
  /** The group it sits in. Properties with none come first, under no heading. */
  category?: string;
  /** Shown as the hint of the name */
  description?: string;
  /** The choices of a `select` */
  options?: PropertyOption[];
  /** Limits and step of a `number` */
  min?: number;
  max?: number;
  step?: number;
  /** This property cannot be edited */
  readOnly?: boolean;
  /** The text shown for the value, in place of the built-in text */
  format?: (value: unknown) => string;
  /** Called with a value before it is saved. Return a message to refuse it, or nothing to accept it. */
  validate?: (value: unknown) => string | null | undefined | void;
}

/** The properties to show, by key. A key with dots, as `size.width`, reaches into a nested object. The order is the order of the rows. */
export type PropertySchema = Record<string, PropertySpec>;

/** What the `propertyGrid` property holds. */
export interface ElementPropertyGrid {
  /** The object shown. It is not changed: an edit makes a copy, which `cobalt-property-change` carries. */
  object: Record<string, unknown>;
  /** The properties to show. Without it every key of `object` is shown, typed by its value. */
  schema?: PropertySchema;
  /** Nothing can be edited. The `read-only` attribute does the same. */
  readOnly?: boolean;
  /** The heads of the two columns. Default `Property` and `Value`, in the language of `localeText`. */
  nameTitle?: string;
  valueTitle?: string;
  /** Categories that are closed. Set on first show and again when the list changes. The user can open and close them between. */
  collapsedCategories?: string[];
  /** The width of the name column. Default 220. */
  nameWidth?: number;
}

/** Detail of `cobalt-property-change`. */
export interface PropertyChangeDetail {
  /** A copy of the object with the change made */
  object: Record<string, unknown>;
  key: string;
  value: unknown;
  previous: unknown;
}

// ==================== SIDE BAR ====================

/** What the `render` of a side bar panel of your own is given. */
export interface ElementSideBarPanelParams<T extends Record<string, unknown> = Record<string, unknown>> {
  engine: GridEngine<T>;
  /** The state of the grid when the panel opened. Subscribe to `engine` to follow it. */
  state: GridState<T>;
  /** The grid's words, in its language */
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Closes the side bar */
  close(): void;
}

/** A side bar panel of your own. */
export interface ElementSideBarPanel<T extends Record<string, unknown> = Record<string, unknown>> {
  key: string;
  title: string;
  /** Text, or an element. The side bar's own icon when left out. */
  icon?: string | Node;
  /** Runs when the panel opens. Return text or a node to place in the panel, or a function that runs when it closes. */
  render(params: ElementSideBarPanelParams<T>): DrawResult;
}

/** The `sideBar` property, as in the React grid. */
export interface ElementSideBar<T extends Record<string, unknown> = Record<string, unknown>> {
  /** The panels, in order. A name picks one the grid provides: `'columns'`, `'filters'`, `'pivot'` or `'groups'`. An object is a panel of your own. Default is columns, filters and pivot. */
  panels?: Array<string | ElementSideBarPanel<T>>;
  /** The key of the open panel, or `null` for none. Applied when set and again when it changes. With `onOpenChange` too, the app holds the panel. */
  open?: string | null;
  /** Called when the person or `openSideBar` opens or closes a panel. The element raises `cobalt-side-bar-change` too. */
  onOpenChange?: (key: string | null) => void;
  /** Which edge it sits on. Default `'end'`. It follows the layout direction. */
  position?: 'start' | 'end';
  /** The width of the open panel in pixels. Default 280. */
  width?: number;
  /** Shows saved filters at the top of the filters panel. `true` keeps them in memory. */
  savedFilters?: boolean | SavedFiltersConfig;
  /** Shows a box in the filters panel where a filter is typed as an expression. */
  filterExpression?: boolean;
}

/** What `cobalt-side-bar-change` carries. */
export interface SideBarChangeDetail {
  /** The key of the panel now open, or `null` */
  open: string | null;
}

// ==================== BOARDS ====================

/** What a person may do on a board. Each is on unless it is `false`. The `read-only` attribute turns them all off. */
export interface ElementBoardAllow {
  /** Move a card to another lane. Kanban only. */
  move?: boolean;
  /** Change an item in the box, and move or resize an event. */
  edit?: boolean;
  /** Add an item. */
  create?: boolean;
  /** Delete an item in the box. */
  delete?: boolean;
}

/** What `renderCard` of a Kanban board is given. */
export interface ElementKanbanCardParams<T extends Record<string, unknown> = Record<string, unknown>> {
  row: GridRow<T>;
  /** The lane the card is in. A card with no lane is in `'Unassigned'`. */
  lane: string;
  /** The text of the title field */
  title: string;
}

/** The `kanbanView` property, which takes the same fields as the props of the React `KanbanView`. */
export interface ElementKanbanView<T extends Record<string, unknown> = Record<string, unknown>> {
  /** The column whose value is the lane of a card. A card whose value is empty is in `Unassigned`. */
  laneField: string;
  titleField: string;
  /** Shown at the foot of a card with the initials of the text, such as an owner. */
  subtitleField?: string;
  /** Shown as a small badge at the foot of a card. */
  badgeField?: string;
  /** A number from 0 to 100, shown as a bar on a card. */
  progressField?: string;
  /** The lanes in order. A value in the data that is not here gets a lane after them, so no card is hidden. */
  lanes?: string[];
  /** Labels for the box that adds and changes a card, by field. Without one the name of the field is used, as `Start date` for `startDate`. */
  fieldLabels?: Record<string, string>;
  /** The most cards a lane should hold, by lane name. A lane over its limit is marked, and its count shows as `count/limit`. */
  wipLimits?: Record<string, number>;
  /** Refuses a move into a lane that is already at its limit, and says so. A move inside a lane is never refused. */
  wipBlock?: boolean;
  /** A second column whose value is the swimlane of a card: a row of lanes. A card moves to another swimlane by drag or by Alt, Shift and Up or Down Arrow. A card with no value is in `Unassigned`. */
  swimlaneField?: string;
  /** The swimlanes in order. A value in the data that is not here gets a swimlane after them. */
  swimlanes?: string[];
  /** A number column that sets the order of the cards in a lane. `cobalt-card-move` then holds `order`, a number that puts the card where it was dropped, and `renumber` when no number fits between its neighbours. Without it the order of the rows is kept: a card put elsewhere in its lane still raises `cobalt-card-move` with `index` and `beforeId`, and the board does not announce the new place. */
  orderField?: string;
  /** Adds a button to each lane, and to each swimlane, that folds it away. A folded lane shows only its name and count. */
  collapsible?: boolean;
  /** The lanes that start folded away. Set it again with other names to change them. */
  collapsedLanes?: string[];
  /** The swimlanes that start folded away. */
  collapsedSwimlanes?: string[];
  /** Called when the user folds away or opens a lane or a swimlane. */
  onCollapse?: (change: { lane?: string; swimlane?: string; collapsed: boolean }) => void;
  allow?: ElementBoardAllow;
  /** Draws the inside of a card in place of the title, bar and foot. Fill `host`, or return text or a node. Return a function to clean up. The card keeps its own box, keys and drag. */
  renderCard?: (params: ElementKanbanCardParams<T>, host: HTMLElement) => string | Node | null | void | (() => void);
}

/** The `calendarView` property, which takes the same fields as the props of the React `CalendarView`. */
export interface ElementCalendarView {
  titleField: string;
  /** The first day of an event. A date with a time of day makes a timed event, which the week and day show by the hour. */
  dateField: string;
  /** Last day of an event. With it an event is drawn on every day it covers. */
  endField?: string;
  /** The year of the month shown first. Default this year. */
  year?: number;
  /** The month shown first, from 0 for January. Default this month. */
  month?: number;
  /** First day of the week, 0 (Sunday) to 6. Default from `locale`, else Sunday. */
  weekStart?: number;
  /** The view it opens in. Default `'month'`. */
  view?: 'month' | 'week' | 'day';
  /** The views the user can switch between. Default only `view`, with no switcher. */
  views?: Array<'month' | 'week' | 'day'>;
  /** The day the week and day views open on, as `YYYY-MM-DD`. Default the first of the month shown. */
  date?: string;
  /** Minutes in one slot of the week and day views. Events snap to it. Default 30. */
  slotMinutes?: number;
  /** First hour shown in the week and day views, 0 to 23. Default 0. */
  dayStartHour?: number;
  /** Last hour shown in the week and day views, 1 to 24. Default 24. */
  dayEndHour?: number;
  /** Holds the resource of an event, such as a person or a room. The day view gets a column for each. */
  resourceField?: string;
  /** The resources, in the order of their columns. Default those the events name, in the order met. */
  resources?: string[];
  /** Holds a repeat rule as RRULE text, as `FREQ=WEEKLY;BYDAY=MO,WE`. */
  recurrenceField?: string;
  /** Holds the occurrences of a repeating event to leave out, as an array or a comma separated string of dates. */
  exceptionField?: string;
  /** Which occurrences a move, a resize or a delete of one occurrence of a repeating event reaches: `'one'`, `'following'` or `'all'`, or `'ask'` to let the user choose. Default `'ask'`. */
  occurrenceScope?: 'ask' | 'one' | 'following' | 'all';
  /** BCP 47 locale for month and weekday names, such as `'de-DE'`. Default the `locale` attribute of the element, then its `lang`. */
  locale?: string;
  /** Labels for the box that adds and changes an event, by field. */
  fieldLabels?: Record<string, string>;
  allow?: Omit<ElementBoardAllow, 'move'>;
}

/** Detail of `cobalt-card-move`. */
export interface CardMoveDetail {
  rowId: RowId;
  /** The lane the card was moved to, as the board names it. `'Unassigned'` for the lane of cards with no value. */
  lane: string;
  /** The place of the card among the cards of its new lane and swimlane, counted without the card itself. 0 is first. */
  index: number;
  /** The id of the card it now stands before, or `null` when it is last. */
  beforeId: RowId | null;
  /** The swimlane the card was put in. Only when the board has `swimlaneField`. `'Unassigned'` for the swimlane of cards with no value. */
  swimlane?: string;
  /** With `orderField`: a number that puts the card between its new neighbours. */
  order?: number;
  /** With `orderField`, when no number fits between the neighbours (some have no order, or two share one): the order each other card of the lane must be written with. */
  renumber?: Array<{ id: RowId; order: number }>;
}

/** Detail of `cobalt-item-edit`. */
export interface ItemEditDetail {
  rowId: RowId;
  /** The fields that differ. A date or an ISO date comes back in the form it had, so a time of day is kept. A field the user emptied is `null`. */
  changes: Record<string, unknown>;
}

/** Detail of `cobalt-item-create`. */
export interface ItemCreateDetail {
  /** The fields the user filled in. You give the item an id. */
  values: Record<string, unknown>;
}

/** Detail of `cobalt-item-delete`. */
export interface ItemDeleteDetail {
  rowId: RowId;
}
