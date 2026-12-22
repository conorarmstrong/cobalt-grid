/**
 * Cobalt Grid — Core TypeScript Type Definitions
 * Framework-agnostic types for data, columns, virtualization, formulas,
 * enterprise features (grouping, pivoting, tree data, SSRM, audit), and state.
 */

import type { PendingChangesState } from './pending-changes.js';
import type { ColumnEdits } from './internal/column-edits.js';
import type { CellFormat } from './cell-format.js';

export type RowId = string | number;
export type ColumnKey = string;
export type CellValue = unknown;

export type PinPosition = 'left' | 'right' | null;
export type SortDirection = 'asc' | 'desc';

export type CellDataType =
  | 'text'
  | 'number'
  | 'currency'
  | 'percent'
  | 'date'
  | 'boolean'
  | 'select'
  | 'badge'
  | 'sparkline'
  | 'progress'
  | 'rating'
  | 'custom'
  /** A date and a time, shown by locale. Read as `dates.ts` reads dates. */
  | 'datetime'
  /** A time of day, as `HH:mm` or `HH:mm:ss` text. */
  | 'time'
  /** A whole number of any size, held as a `bigint` or as digits in text. Never rounded. */
  | 'bigint'
  /** Any object or array. Shown as JSON unless formatted. Not editable unless `editable` is set. */
  | 'object'
  /** Buttons and a menu for each row, from the column's `actions`. Holds no data. */
  | 'actions'
  /** An array of values drawn as tags. `options` give labels and colours. Edited and pasted as comma-separated text. */
  | 'tags'
  /** An address drawn as a link. Only http, https, mailto, tel and relative addresses are followed. */
  | 'link'
  /** An address drawn as a small picture. Only http, https, blob, relative and raster `data:` addresses are shown. */
  | 'image'
  /** A name drawn as a round picture, or initials, then the name. The picture comes from `content.url`. */
  | 'avatar'
  /** A button. Holds no data. The label is `content.text`, else the column title. Press runs `content.onClick`. */
  | 'button'
  /** Text hidden behind dots. The real value is edited and kept, and copies and exports show the dots. */
  | 'masked'
  /** Text with inline Markdown: bold, italic, code, strike-through and links. Never HTML. */
  | 'markdown';

export type AggregationFnName =
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'count'
  | 'first'
  | 'last'
  | 'distinctCount'
  | 'median'
  | 'stdDev'
  | 'variance'
  | 'range'
  | 'uniqueValues';

export type CustomAggregationFn<T = Record<string, unknown>> = (
  values: unknown[],
  rows: GridRow<T>[]
) => unknown;

export interface CellAddress {
  rowIndex: number;
  colIndex: number;
  rowId?: RowId;
  colKey?: ColumnKey;
}

export interface CellRange {
  start: CellAddress;
  end: CellAddress;
}

/** Options for reading a rectangular range of cell values via `getRangeValues`. */
export interface RangeValuesOptions<T = Record<string, unknown>> {
  /**
   * Return formatted display strings (via `formatCellValue`) instead of raw/evaluated values.
   * Default `false`.
   */
  formatted?: boolean;
  /**
   * Include column titles as the first row of the returned 2D array.
   * Default `false`.
   */
  includeHeaders?: boolean;
  /**
   * Return raw stored values (including unevaluated formula text) instead of evaluated formula results.
   * Default `false`.
   */
  raw?: boolean;
  /**
   * Custom cell value resolver (for example, a formula evaluator). When provided, called for each
   * cell in the range instead of `getCellValue(row, col)`.
   */
  getValue?: (row: GridRow<T>, column: ColumnDef<T>, rowIndex: number, colIndex: number) => unknown;
}

export interface ValidationResult {
  valid: boolean;
  message?: string;
  severity?: 'error' | 'warning';
}

export type CellValidator<T = Record<string, unknown>> = (
  value: unknown,
  row: GridRow<T>,
  column: ColumnDef<T>
) => ValidationResult | boolean | string;

export interface SparklineConfig {
  type: 'line' | 'area' | 'bar' | 'winloss' | 'bullet' | 'pie' | 'timeline' | 'arrows';
  color?: string;
  negativeColor?: string;
  fillOpacity?: number;
  showPoints?: boolean;
  /** Shows each value in a tooltip when the pointer is over it */
  tooltip?: boolean;
  /** Marks these points with a dot, or a different colour on bars: the lowest, the highest, the first and the last */
  markers?: Array<'min' | 'max' | 'first' | 'last'>;
  /** Colour of the `min` marker. Default `#ef4444`. */
  minColor?: string;
  /** Colour of the `max` marker. Default `#22c55e`. */
  maxColor?: string;
  /** Draws a line at zero, or along the bottom when the values do not reach zero. For line, area, bar and win and loss charts. */
  axis?: boolean;
  /** For `bullet`: the value the full bar stands for. Default: the largest value. */
  max?: number;
}

export interface SelectOption {
  label: string;
  value: string | number | boolean;
  color?: string;
}

/** One button or menu entry of an `actions` column. */
export interface RowAction<T = Record<string, unknown>> {
  /** Names the action. Unique within one row. */
  key: string;
  /** The visible text, and the accessible name of the button. */
  label: string;
  /** An icon name from the grid's icon set, or text such as an emoji. */
  icon?: string;
  /** Runs when the user picks the action. Not called when `disabled` or when `href` is set. */
  onSelect?: (row: GridRow<T>) => void;
  disabled?: boolean;
  /** Makes the action a link. */
  href?: string;
  /** Put the action in the overflow menu and not on a button. */
  inMenu?: boolean;
}

/** The parts of a column layout `resetColumns` can put back. */
export type ColumnResetPart = 'order' | 'widths' | 'visibility' | 'pinning';

/** What `AutoSizeOptions.measureCell` is given for one cell. */
export interface AutoSizeCellParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  /** The cell's value, as the column reads it */
  value: unknown;
  /** The text the cell shows */
  text: string;
  /** The width the grid measured for this cell, in pixels, with its padding */
  width: number;
}

/** How a column is fitted to its content. */
export interface AutoSizeOptions<T = Record<string, unknown>> {
  /** Leave the header text out, so a long title does not widen the column. Default false. */
  skipHeader?: boolean;
  /** Ignore cells far wider than the rest, so one long value does not widen the column. Default false. */
  ignoreOutliers?: boolean;
  /**
   * Gives the width of one cell in pixels, in place of the grid's own measure. Return `undefined`
   * to keep the grid's. It runs for each sampled cell of each column fitted, so keep it quick.
   */
  measureCell?: (params: AutoSizeCellParams<T>) => number | undefined;
}

/** Sensitivity level for text sorting: which differences between letters affect sort order. */
export type SortSensitivity = 'base' | 'accent' | 'case' | 'variant';

/** Per-column text collation options for sorting (forwarded to `Intl.Collator`). */
export interface SortCollationOptions {
  /**
   * Which letter differences affect sort order:
   * - `'base'` (default): ignores both accents and case (`a` = `á` = `A`)
   * - `'accent'`: distinguishes accents, ignores case (`a` ≠ `á`, `a` = `A`)
   * - `'case'`: distinguishes case, ignores accents (`a` ≠ `A`, `a` = `á`)
   * - `'variant'`: distinguishes both accents and case (`a` ≠ `á`, `a` ≠ `A`)
   */
  sensitivity?: SortSensitivity;
  /** Whether uppercase or lowercase sorts first when case affects order (`'upper'`, `'lower'`, or `'false'`). */
  caseFirst?: 'upper' | 'lower' | 'false';
  /** Whether punctuation is ignored during comparison. Default `false`. */
  ignorePunctuation?: boolean;
  /** Whether runs of digits are compared numerically (`'2'` before `'10'`). Default `true`. */
  numeric?: boolean;
}

/** What a column does when the grid is narrow. See `ColumnDef.responsive`. */
export interface ColumnResponsive {
  /** The column leaves the grid while the grid is narrower than this many pixels. */
  minWidth?: number;
  /** Hides the column for good while it is left out. Otherwise its value shows in the row's detail, behind a toggle. */
  hide?: boolean;
  /**
   * Leaves columns out, highest number first, until the rest fit the grid. 0 or missing: never left out for lack of room.
   * When numbers repeat, the column further along goes first.
   */
  priority?: number;
}

export interface ColumnDef<T = Record<string, unknown>> {
  key: ColumnKey;
  title: string;
  /** How the column gives way when the grid is narrow, by a width it needs or by priority. React grid only. */
  responsive?: ColumnResponsive;
  field?: (keyof T & string) | (string & {});
  dataType?: CellDataType;
  /**
   * Whether the column can be a field of a pivot. `false` keeps it out of the pivot panel and out of
   * a pivot set with `setPivot` or `restoreState`. Default `true`.
   */
  pivotable?: boolean;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  pinned?: PinPosition;
  hidden?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  editable?: boolean | ((row: GridRow<T>, context?: unknown) => boolean);
  resizable?: boolean;
  reorderable?: boolean;
  align?: 'left' | 'center' | 'right';
  /**
   * Names the group this column sits under. An array is a path from the outermost group
   * to the innermost, which gives several header rows: `['Sales', 'Q1']`.
   */
  groupHeader?: string | string[];
  /**
   * Names the column types (see `columnTypes` on the grid) whose settings this column starts
   * from. With several, a later one wins over an earlier one. The column's own settings win over all.
   */
  type?: string | string[];
  /**
   * The order a header click, Enter on a header and the keyboard go through. Each entry is a
   * direction, or `null` for unsorted. Default `['asc', 'desc', null]`. Overrides the grid's `sortCycle`.
   */
  sortCycle?: Array<SortDirection | null>;
  /** For `dataType: 'actions'`: the actions of one row. Not called for group or detail rows. */
  actions?: (row: GridRow<T>) => RowAction<T>[];
  /** Value getter for computed or nested fields */
  valueGetter?: (row: GridRow<T>, context?: unknown) => unknown;
  /**
   * Keeps what `valueGetter` (or `expression`) gives for each row until that row changes, so sorting, filtering,
   * drawing and export do not work it out again. Safe only when the value depends on the row alone: not on other
   * rows, on `context` that changes without `setContext`, or on anything outside the grid. After such a change call
   * `engine.invalidateCaches()`. Default false.
   */
  cacheValue?: boolean;
  /**
   * What rows are grouped by when this column is a grouping column, in place of the cell value.
   * `'year'`, `'quarter'` and `'month'` read a date cell and group by `2024`, `2024 Q1` or `2024-03`.
   * A function gets the cell value and the row and returns the value to group by, where `null` or
   * `undefined` is the blank group. Not used by pivot or server-side groups.
   */
  groupBy?: 'year' | 'quarter' | 'month' | ((value: unknown, row: GridRow<T>, context?: unknown) => unknown);
  /**
   * Called after an edit of this column's cell is checked and before it is written. Return the other
   * cells that edit changes. They are written with the edit as one undo step and one
   * `onCellValueChanged`. Each goes through `onBeforeCellChange` with source `'cascade'` and the
   * `invalidEdits` check, and if one is refused or invalid the whole edit is. Runs for the editor, the
   * formula bar, toggles and row edits. Cascaded changes do not cascade again.
   */
  onEditCascade?: (params: EditCascadeParams<T>) => EditCascadeChange[] | void | undefined;
  /**
   * Lets a user edit this column's total on a group row, and spreads the new total over the rows in
   * the group. `'proportional'` keeps each row's share of the old total, or splits evenly when the old
   * total is zero. `'even'` gives each row the same amount. Needs `aggFunc: 'sum'` or `'avg'`, and `editable`.
   * With `'avg'` the rows are spread so that their average becomes the new value, and rows with a blank
   * cell are left out. A `'count'` total cannot be edited. A tree parent can be edited too, when the tree
   * has `aggregate` on: its leaf descendants take the spread. Totals rows cannot be edited.
   * Rows that cannot be edited keep their value and the rest take what is left.
   */
  spreadGroupEdit?: 'proportional' | 'even';
  /** Value setter for custom write-back */
  valueSetter?: (row: GridRow<T>, value: unknown, context?: unknown) => T;
  /** Display formatter */
  valueFormatter?: (value: unknown, row: GridRow<T>, column: ColumnDef<T>, context?: unknown) => string;
  /** Sort numbers by their absolute value, so -5 comes after 3. Ignored when `comparator` is set. */
  sortByAbs?: boolean;
  /**
   * Accent, case and punctuation rules for text sorting on this column, passed to `Intl.Collator`.
   * Defaults to `{ sensitivity: 'base', numeric: true }` (accent- and case-insensitive natural order).
   * Ignored when `comparator` is set.
   */
  sortCollation?: SortCollationOptions;
  /**
   * A named way to sort this column: `'natural'` (the default), `'caseInsensitive'`, `'alphanumeric'`, or
   * a name from the grid's `sortTypes`. An unknown name sorts as `'natural'`. Ignored when `comparator` is set.
   */
  sortType?: SortTypeName;
  /** Custom sort comparator */
  comparator?: (a: unknown, b: unknown, rowA: GridRow<T>, rowB: GridRow<T>, context?: unknown) => number;
  /** Aggregation function for grouping / pivot / summary */
  aggFunc?: AggregationFnName | CustomAggregationFn<T>;
  /**
   * With `aggFunc`, shows the total of a group as text in percent of a whole: `'percentOfTotal'` of
   * the same aggregate over every row, `'percentOfParent'` of the group it sits in, which is the
   * whole for the top level. Needs a number result. Row groups only, not tree, pivot or server-side
   * groups. The grand total row keeps its own value.
   */
  totalAs?: 'percentOfTotal' | 'percentOfParent';
  /** Options for 'select' or 'badge' column types */
  options?: SelectOption[];
  /** Currency code for 'currency' dataType. Defaults to the grid's `currency`, then 'USD'. */
  currency?: string;
  /** BCP 47 locale for this column's numbers and dates. Defaults to the grid's `locale`. */
  locale?: string;
  /** Decimal precision for numeric formatting */
  decimals?: number;
  /** Sparkline configuration for 'sparkline' dataType */
  sparkline?: SparklineConfig;
  /** Cell validators */
  validators?: CellValidator<T>[];
  /**
   * Turns text that was typed, put in the formula bar or pasted into a value, before the built-in
   * parsing. A value that is not text is stored as it is. Text, or `undefined`, goes on to the
   * built-in parsing. Not called for text that starts with `=` when formulas are on.
   */
  valueParser?: (text: string, row: GridRow<T>, column: ColumnDef<T>, context?: unknown) => unknown;
  /** With `options`, the editor is a drop-down you can type in to narrow the list */
  searchable?: boolean;
  /**
   * Fetches the options for a searchable drop-down as the user types. Used instead of `options` for
   * the list, though `options` still supply labels for values it has not fetched.
   */
  loadOptions?: (query: string, row: GridRow<T>) => Promise<SelectOption[]>;
  /** Dynamic cell spanning */
  colSpan?: (row: GridRow<T>, rowIndex: number, context?: unknown) => number;
  rowSpan?: (row: GridRow<T>, rowIndex: number, context?: unknown) => number;
  /** Conditional CSS class or style token */
  cellClass?: string | ((value: unknown, row: GridRow<T>, context?: unknown) => string);
  /** Header tooltip / description */
  description?: string;
  /** Set false to leave the column out of every export and copy as Markdown. Default true. */
  exportable?: boolean;
  /**
   * Keeps the column where it is. A person cannot move it, and cannot make a move that shifts it.
   * `engine.moveColumn` is not refused, so code can still move it.
   */
  lockPosition?: boolean;
  /** Keeps the column pinned or unpinned as it is. The menu and a drag cannot change it, and a move cannot take it to another pinned zone. `setColumnPinned` still works. */
  lockPinned?: boolean;
  /** Keeps the column shown, or hidden, as it is. The menu and the columns panel cannot change it. `setColumnHidden` still works. */
  lockVisible?: boolean;
  /** Set false to take the pin entries out of the column's menu and refuse a drag to pin it. Default true. */
  pinnable?: boolean;
  /** Set false to take Hide out of the column's menu and its checkbox out of the columns panel. Default true. */
  hideable?: boolean;
  /** Set false to take Group by out of the column's menu and refuse a drop on the group panel. Default true. */
  groupable?: boolean;
  /**
   * With `groupHeader`: show the column only while its innermost group is open (`'open'`), or only
   * while it is collapsed (`'closed'`). Columns of that group that set neither always show, and a
   * group with any such column no longer keeps its first column when it collapses. A `'closed'`
   * column starts hidden, as groups start open.
   */
  columnGroupShow?: 'open' | 'closed';
  /** Set false to skip this column when pasting. Its cells keep their values. Default true. */
  pasteable?: boolean;
  /** Set false to skip this column when filling with the fill handle. Default true. */
  fillable?: boolean;
  /**
   * Whether cells in this column evaluate `=...` text as formulas when formulas are enabled on the
   * grid. Set `false` to treat `=...` as literal text. Default `true`. With
   * `defaultColumn: { formulas: false }`, individual columns can opt in with `formulas: true`.
   */
  formulas?: boolean;
  /** Inline style for a cell, computed from its value */
  cellStyle?: (value: unknown, row: GridRow<T>, context?: unknown) => Record<string, string | number> | undefined;
  /** Cell tooltip text */
  tooltip?: (value: unknown, row: GridRow<T>, context?: unknown) => string | undefined;
  /** Extra CSS class for the header cell. A function is called with the column and the grid's `context`. */
  headerClass?: string | ((params: HeaderParams<T>) => string | undefined);
  /** Inline style for the header cell. A function is called with the column and the grid's `context`. */
  headerStyle?: Record<string, string | number> | ((params: HeaderParams<T>) => Record<string, string | number> | undefined);
  /**
   * Works out the header text, in place of `title`. The result is the column's title everywhere:
   * header, menus, aria labels and exports. It runs again when the `context` or the columns change.
   * A title the user typed with `renameable` wins over it.
   */
  headerValueGetter?: (params: HeaderParams<T>) => string;
  /** The tooltip of the header cell, in place of `description`. A function is called with the column and the `context`. */
  headerTooltip?: string | ((params: HeaderParams<T>) => string | undefined);
  /** Lets the user rename the column: a double click on its header, or Rename in its menu. Default false. */
  renameable?: boolean;
  /**
   * A value worked out over the rows that pass the filters, shown under the title in the header and
   * kept up to date as filters and edits change. Takes the same settings as `footer`.
   */
  headerSummary?: ColumnFooter<T>;
  /**
   * Names for the codes in this column, as a map from code to label or a function. A cell, the
   * set filter, copy, find and exports show the label. A code with no label shows as it is.
   * Sorting and filtering still work on the codes.
   */
  valueLabels?: Record<string, string> | ((value: unknown) => string | undefined);
  /** With `valueLabels`: set false to write the codes, not the labels, in exports. Default true. */
  exportLabels?: boolean;
  /** Flash the cell green/red when its numeric value changes (live data) */
  flashOnChange?: boolean;
  /** Wrap long text onto several lines instead of cutting it with an ellipsis */
  wrapText?: boolean;
  /**
   * Show a check-all box in the header of a `boolean` column. It sets every editable cell of the
   * filtered rows, as one undo step. It shows a mixed state when some are checked.
   */
  headerCheckAll?: boolean;
  /** Show a small button in each cell that copies the cell to the clipboard */
  copyButton?: boolean;
  /**
   * Size each row to fit this column's content. Implies `wrapText` unless `wrapText` is
   * `false`. The grid option `autoHeight` does the same for every wrapping column.
   */
  autoHeight?: boolean;
  /** Which filter UI to offer. Defaults from dataType. */
  filterType?: 'text' | 'number' | 'date' | 'set' | 'bigint';
  /**
   * Decides whether a cell value counts as blank for filtering and filter facets.
   * Overrides `filterParams.isBlank` and the grid's `isBlank`. Default treats `null`, `undefined` and `''` as blank.
   */
  isBlank?: IsBlankFn;
  /**
   * Which conditions the filter menu offers. A built-in name keeps that condition, in this
   * order. An object adds your own. Without it the menu offers the usual ones for the column type.
   */
  filterOperators?: Array<FilterOperator | CustomFilterOperator<T>>;
  /**
   * The test for a filter made by a React `filterComponent`. True when the row passes. A filter
   * with no test here matches every row. `filterValue` is what the component passed to `onChange`.
   */
  filterTest?: (value: unknown, filterValue: unknown, row: GridRow<T>, context?: unknown) => boolean;
  /** Settings for this column's filter: match rules, allowed characters, date limits, buttons and value lists. */
  filterParams?: FilterParams<T>;
  /** Hide the column menu button for this column */
  suppressMenu?: boolean;
  /**
   * A cell under the column, in a band that stays at the bottom of the grid. A string is a fixed
   * label. An object can also show an aggregate of the rows that pass the filters.
   */
  footer?: string | ColumnFooter<T>;
  /** Your own notes on the column. The grid never reads them. They come back in every callback that gets the column. */
  meta?: Record<string, unknown>;
  /** Settings for the `link`, `image`, `avatar`, `button` and `masked` data types. */
  content?: CellContent<T>;
  /**
   * Makes the column calculated: its value in each row is this expression, such as `{price} * {qty}`.
   * Names in braces are other columns' keys or titles. The column has no data of its own, so it is
   * not editable. A `valueGetter` of your own wins. See `compileExpression` for the language.
   */
  expression?: string;
  /**
   * Class names that apply to a cell when a test passes, as `{ 'low': '{stock} < 5' }`. Each value is an
   * expression, read as `expression` is, or a function of the cell value and the row. In an expression
   * `{value}` is this cell's own value, unless a column has that name. A true result, or a number that is not 0, applies the
   * class. Added to what `cellClass` gives. Expressions load on first use, so until then no class is added.
   */
  cellClassRules?: Record<string, string | ((value: unknown, row: GridRow<T>, context?: unknown) => boolean)>;
  /**
   * An expression that must be true for a cell to be editable, such as `{status} <> "locked"`. It adds to
   * `editable`: a column that is not editable stays so. `{value}` is this cell's own value. Until expressions
   * have loaded, the cells are not editable.
   */
  editableWhen?: string;
}

/** A column a user added from an expression. Keep these to bring the same columns back later. */
export interface CalculatedColumn {
  /** The column key. Must not be the key of another column. */
  key: string;
  title: string;
  expression: string;
  /** Default `'number'`. Use `'text'` for an expression that makes text. */
  dataType?: CellDataType;
}

/** What `ColumnDef.content` can set. Each data type reads the fields that suit it. */
export interface CellContent<T = Record<string, unknown>> {
  /** `link`, `image`, `avatar`: the address, when it is not the value itself. Checked before use. */
  url?: (value: unknown, row: GridRow<T>) => string | undefined;
  /** `link` and `button`: the visible text. `avatar`: the name. `image`: the description for screen readers. */
  text?: (value: unknown, row: GridRow<T>) => string;
  /** `button`: runs when the button is pressed. */
  onClick?: (params: { value: unknown; row: GridRow<T>; column: ColumnDef<T> }) => void;
  /** `button`: stops the press and greys the button. */
  disabled?: (value: unknown, row: GridRow<T>) => boolean;
  /** `masked`: how many characters at the end stay readable. Default 0. */
  keep?: number;
  /** `masked`: the character that hides the rest. Default a dot. */
  maskChar?: string;
}

/** What the header functions of a column are given. */
export interface HeaderParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  context?: unknown;
}

/** What `ColumnFooter.format` is given. */
export interface ColumnFooterParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  /** The aggregate, or `undefined` when the footer has no `aggFunc` or the rows are server-side. */
  value: unknown;
  /** The data rows that pass the filters. Group, totals and detail rows are left out. */
  rows: GridRow<T>[];
}

export interface ColumnFooter<T = Record<string, unknown>> {
  /** Worked out over the rows that pass the filters. Not worked out for server-side rows. */
  aggFunc?: AggregationFnName | CustomAggregationFn<T>;
  /** Text before the value, such as `Total`. Alone, it is the whole cell. */
  label?: string;
  /** Replaces the default text of the value. The label is still put before it. */
  format?: (params: ColumnFooterParams<T>) => string;
}

export type GridRowKind = 'data' | 'group' | 'detail' | 'pinned-top' | 'pinned-bottom' | 'loading';

export interface GridRow<T = Record<string, unknown>> {
  id: RowId;
  data: T;
  kind?: GridRowKind;
  /** Nesting depth for grouping or tree data */
  depth?: number;
  /** Group key value if kind === 'group' */
  groupKey?: string;
  groupField?: ColumnKey;
  groupValue?: unknown;
  groupChildCount?: number;
  /**
   * Set on a totals row. `'group'` is the row an open group gets from `groupTotals`, `'grand'`
   * the pinned row from `grandTotal`. Both hold each column's `aggFunc` result, with the label
   * in `groupValue`. A group totals row has `kind: 'group'`, so it is not editable, selectable
   * or part of the A1 row numbering.
   */
  total?: 'group' | 'grand';
  /** Tree path (e.g. ['Engineering', 'Frontend', 'Alice']) */
  treePath?: string[];
  parentId?: RowId | null;
  hasChildren?: boolean;
  isExpanded?: boolean;
  /** True on a tree row that is open while its children load, with `treeData.getChildren` */
  loadingChildren?: boolean;
  /** True on a tree row whose children failed to load, with `treeData.getChildren` */
  childrenError?: boolean;
  /** Master-detail parent row reference if kind === 'detail' */
  masterRowId?: RowId;
  /** Custom row height override */
  height?: number;
  /** Formula map for cells in this row: colKey -> raw formula string (e.g. '=SUM(B1:B5)') */
  formulas?: Record<ColumnKey, string>;
  /** How cells of this row look: colKey -> format. Set by hand, by `setCellFormats` or by an Excel import. */
  formats?: Record<ColumnKey, CellFormat>;
}

export interface SortModelItem {
  colKey: ColumnKey;
  direction: SortDirection;
  nullsPosition?: 'first' | 'last';
}

export type FilterOperator =
  | 'contains'
  | 'notContains'
  | 'equals'
  | 'notEquals'
  | 'startsWith'
  | 'endsWith'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'in'
  | 'notIn'
  | 'isEmpty'
  | 'isNotEmpty'
  | 'regex'
  | 'relative';

/** A date range named from today, the value of a `relative` condition. */
export type RelativeDate =
  | 'today' | 'yesterday' | 'tomorrow'
  | 'thisWeek' | 'lastWeek' | 'nextWeek'
  | 'thisMonth' | 'lastMonth' | 'nextMonth'
  | 'thisQuarter' | 'lastQuarter' | 'nextQuarter'
  | 'thisYear' | 'lastYear' | 'nextYear'
  | 'last7Days' | 'last30Days' | 'next7Days' | 'next30Days';

/** A button of a column's filter menu. See `FilterParams.buttons`. */
export type FilterButton = 'apply' | 'reset' | 'clear' | 'cancel';

/** One value in a column's own value list. Without `label` the value is written as the cell would show it. */
export interface FilterValueOption {
  value: unknown;
  label?: string;
}

/** What a `FilterParams.values` function is given. */
export interface FilterValuesParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  /** What the user typed in the value search box. Empty when the list is first asked for. */
  search: string;
}

/** The kind of control a column's filter menu draws for its condition tab. */
export type FilterControl = 'slider' | 'dateRange' | 'autocomplete' | 'checkbox';

/** Decides whether a cell value counts as blank for filtering and filter facets. */
export type IsBlankFn = (value: unknown) => boolean;

/** Settings for one column's filter. See `ColumnDef.filterParams`. */
export interface FilterParams<T = Record<string, unknown>> {
  /** Text conditions tell capitals apart. Default false. */
  caseSensitive?: boolean;
  /** Text conditions treat `e` and `é` as the same letter. Default is the grid's `ignoreAccents`. */
  ignoreAccents?: boolean;
  /** Decides whether a cell value counts as blank for filtering and filter facets. Overrides the grid's `isBlank`. */
  isBlank?: IsBlankFn;
  /** Remove spaces from the start and end of what is typed. Default false. */
  trimInput?: boolean;
  /** A regular expression that one typed character must match, such as `'[0-9.,]'`. Others are dropped as typed. */
  allowedChars?: string;
  /** The earliest and latest date the date boxes accept. */
  minDate?: string | Date;
  maxDate?: string | Date;
  /** Buttons under the filter. With `'apply'`, conditions apply only when it is pressed. Default none, the filter applies as you type. */
  buttons?: FilterButton[];
  /** The condition a new row starts with. Default the first one offered. */
  defaultOperator?: FilterOperator | (string & {});
  /** Offer the `relative` condition on a date column: `true` for all of them, or a list. */
  relativeDates?: boolean | RelativeDate[];
  /** The first day of the week for `thisWeek`, `lastWeek` and `nextWeek`. 0 is Sunday. Default 1, Monday. */
  weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  /** Put a condition picker beside the floating filter box, so the box holds only the value. */
  floatingOperator?: boolean;
  /** Use another control for the condition tab. */
  control?: FilterControl;
  /**
   * The value list, in your order and with your labels. A function can ask a server, and is
   * called when the menu opens and again, after a short pause, when the user types in the search box.
   */
  values?: Array<unknown | FilterValueOption> | ((params: FilterValuesParams<T>) => Promise<Array<unknown | FilterValueOption>>);
  /** Show how many rows hold each value, among rows the column's own filter is not hiding. */
  valueCounts?: boolean;
  /**
   * List only values that some row passing the other filters and quick search still holds. Values the
   * column's own filter names stay listed. Default false. Not for server-side grids or a list from a function.
   */
  valuesFollowFilters?: boolean;
  /**
   * The filter menu shows the value list and the conditions together, and both filter the column.
   * They are stored as two filters on the column, a set filter (`in` or `notIn`) and a condition
   * filter, and a row must pass both. Without this the menu has a tab for each and keeps one.
   * Ignored with `control` or a `filterComponent`. Default false.
   */
  multi?: boolean;
  /**
   * Show the value list as a tree. `true` groups a date column as year, month and day. A function gives the
   * path of a value, from the top down, such as `['Europe', 'Ireland']`. Ticking a node ticks every value under it.
   * The filter is the same set filter. Not for a list from a function.
   */
  valueTree?: boolean | ((value: unknown) => string[] | null);
}

/** See `GridOptions.sortWorker`. */
export interface SortWorkerOptions {
  /** A worker running `@cobalt-grid/core/data-worker`, or a function that makes one. */
  worker: Worker | (() => Worker);
  /** The fewest rows worth sending away. Default 50000. */
  minRows?: number;
  /** Also filter and search in the worker. Updates arrive later. Default false. */
  filter?: boolean;
  /** Also work out groups and their aggregates in the worker. Updates arrive later. Default false. */
  group?: boolean;
}

/** A built-in sort type, or the name of one you registered in `GridOptions.sortTypes`. */
export type SortTypeName = 'natural' | 'caseInsensitive' | 'alphanumeric' | (string & {});

/** What `GridOptions.postSort` is told. */
export interface PostSortContext<T = Record<string, unknown>> {
  sortModel: SortModelItem[];
  columns: ColumnDef<T>[];
  quickSearch: string;
}

/** How quick search reads its text. See `GridOptions.searchOptions`. */
export interface QuickSearchOptions {
  /**
   * Order the rows that match by how well they match, best first. A word that is the whole cell text
   * beats one that starts the text, which beats one found inside it. More matching columns breaks a tie.
   * The column sort breaks the rest. Default false. Needs a search, and does nothing on a server-side grid.
   */
  rank?: boolean;
  /** `'all'` (default): every word must match. `'any'`: one word is enough. */
  match?: 'all' | 'any';
  /** Read `"two words"` as one term. Default false. */
  phrases?: boolean;
  /** Read `-word` as a word the row must not hold. Default false. */
  exclude?: boolean;
  /** Search only these columns. Default every column that has text. */
  columns?: ColumnKey[];
  /**
   * `'fuzzy'` finds a word even when it holds typos: letters wrong, missing or added. Default `'exact'`.
   * The code for it loads on first use, and until it has the search is exact.
   */
  mode?: 'exact' | 'fuzzy';
  /** With `mode: 'fuzzy'`, the most typos one word may hold. Default 0 for under 4 letters, 1 for under 8, else 2. Words of over 30 letters match exactly. */
  typos?: number;
}

/** A condition of a column filter. The operator is a built-in one, or the key of a column's own `filterOperators` entry. */
export interface FilterCondition {
  operator: FilterOperator | (string & {});
  value?: unknown;
  valueTo?: unknown;
  caseSensitive?: boolean;
}

export interface ColumnFilter extends FilterCondition {
  colKey: ColumnKey;
  /**
   * More conditions on this column, after the one given by `operator` and `value`. They are
   * joined to it by `extraLogic`. Without them the filter is that one condition.
   */
  extraConditions?: FilterCondition[];
  /** How `operator` and `extraConditions` combine. Default `'AND'`. */
  extraLogic?: 'AND' | 'OR';
}

/** A condition a column offers in its filter menu, with its own test. See `ColumnDef.filterOperators`. */
export interface CustomFilterOperator<T = Record<string, unknown>> {
  /** Stored as the filter's `operator`. Must differ from the built-in names. */
  key: string;
  /** Shown in the condition list. Not translated by the grid. */
  label: string;
  /** True when the row passes. `value` is the cell value, `filterValue` what the user typed. */
  test: (value: unknown, filterValue: unknown, row: GridRow<T>) => boolean;
  /** Takes no value box, like `isEmpty`. */
  valueless?: boolean;
}

export interface CompoundFilter {
  logic: 'AND' | 'OR';
  conditions: Array<ColumnFilter | CompoundFilter>;
}

export interface PaginationState {
  enabled: boolean;
  pageIndex: number;
  pageSize: number;
}

/** Where a totals row goes. */
export type TotalsPosition = 'top' | 'bottom';

export interface TotalsState {
  /** A totals row at this end of each open group, or `null` for none. */
  groupTotals: TotalsPosition | null;
  /** A pinned totals row for the filtered rows, or `null` for none. */
  grandTotal: TotalsPosition | null;
}

export interface GroupingState {
  columns: ColumnKey[];
  expandedGroups: Record<string, boolean>;
  defaultExpanded?: boolean;
  /**
   * Groups nested less than this many levels deep start open, deeper ones start closed.
   * `0` closes all, `1` opens the top level. Takes the place of `defaultExpanded`. A group in
   * `expandedGroups` keeps its own setting. Set by `expandToLevel`.
   */
  expandLevel?: number;
  /**
   * Fixes the order of the groups of a grouping column, by group label, as it shows in the group
   * key: `{ region: ['North', 'South'] }`. Listed groups come first in that order. Others follow in
   * the order `groupComparator` gives, or the order the rows hold. It does not depend on the rows,
   * so it holds when data changes. Saved and restored with the state.
   */
  groupOrder?: Record<ColumnKey, string[]>;
  /** Orders the groups of every level that `groupOrder` does not list. Not saved. */
  groupComparator?: (a: GroupOrderEntry, b: GroupOrderEntry) => number;
  /**
   * Keeps only the groups whose aggregates pass every condition here. A condition is a column
   * filter read against the group's aggregate of `colKey`: `{ colKey: 'sales', operator: 'gt',
   * value: 1000 }` keeps groups whose sales total is over 1000. See `GroupFilter`. A group that
   * fails is dropped with its rows and its totals row, at any depth. Saved and restored with the state.
   */
  groupFilter?: GroupFilter[];
  /** Your own test of a group, as `groupComparator` is given it. Groups it rejects are dropped, after `groupFilter`. Not saved. */
  groupFilterFn?: (group: GroupOrderEntry) => boolean;
  /** A group that holds one row is not drawn. Its row sits at the group's place. Off by default. */
  hideSingleRowGroups?: boolean;
  /** A row with no value for a grouping column stops at that level, instead of going in a blank group. Off by default. */
  allowUnbalancedGroups?: boolean;
}

/** A condition on a group's aggregate. See `GroupingState.groupFilter`. */
export interface GroupFilter extends ColumnFilter {
  /**
   * How the column is aggregated for the test. Default is the column's own `aggFunc`, so a column
   * with none needs one here.
   */
  aggFunc?: AggregationFnName | CustomAggregationFn;
  /** Tests only groups at this depth, `0` for the outermost level. Default is every level. */
  level?: number;
}

/** What `groupComparator` is given for each of the two groups. */
export interface GroupOrderEntry {
  /** The grouping column */
  column: ColumnKey;
  /** The label in the group key. `(Blank)` for the blank group. */
  label: string;
  /** The value the group is made of. `null` for the blank group. */
  value: unknown;
  /** How many rows are under it, at any depth */
  count: number;
  /** 0 for the outermost level */
  depth: number;
  /** The group's aggregates, by column field */
  aggregates: Record<string, unknown>;
}

/**
 * Controls which related tree nodes are kept when filtering or quick-searching a tree:
 * - `'strict'` (default): keep only rows that match directly.
 * - `'includeParents'`: keep matching rows and all of their ancestors up to the root.
 * - `'includeChildren'`: keep matching rows and all of their descendants.
 * - `'includeBoth'`: keep matching rows, all of their ancestors, and all of their descendants.
 */
export type TreeFilterMode = 'strict' | 'includeParents' | 'includeChildren' | 'includeBoth';

export interface TreeDataConfig<T = Record<string, unknown>> {
  enabled: boolean;
  getDataPath?: (data: T) => string[];
  idField?: keyof T & string;
  parentIdField?: keyof T & string;
  /** Field on each row holding an array of nested child rows. */
  childrenField?: keyof T & string;
  /** Callback returning the nested child rows of a row. Takes precedence over `childrenField`. */
  getSubRows?: (data: T) => readonly T[] | undefined | null;
  expandedIds?: Record<string, boolean>;
  defaultExpanded?: boolean;
  /** As `expandLevel` on the grouping state, for tree depth. Set by `expandToLevel`. */
  expandLevel?: number;
  /**
   * Opt in to aggregation up the tree. Parent rows show the `aggFunc` of each column
   * over their leaf descendants. A parent's own value in an aggregated column is not
   * included and is replaced by the aggregate. Off by default.
   */
  aggregate?: boolean;
  /**
   * Opening a node closes the nodes beside it, so one branch is open at a time at each level.
   * Off by default.
   */
  accordion?: boolean;
  /** Within each parent, rows that have children come before rows that have none. The sort inside each part stays. Off by default. */
  foldersFirst?: boolean;
  /** Draw a vertical line for each level of indent. Read by the React grid. Off by default. */
  guideLines?: boolean;
  /**
   * Loads the children of a row when it is first opened. Return their data, or a promise of it. The
   * rows are added to the grid under the parent, so they sort, filter and select as any row. With
   * `parentIdField` the engine sets that field on each child. With `childrenField` or `getSubRows`
   * the rows are linked to the parent. Not used with `getDataPath`. A row whose children have not
   * loaded shows an opener; `hasChildren` narrows which.
   */
  getChildren?: (parent: GridRow<T>) => readonly T[] | Promise<readonly T[]>;
  /** With `getChildren`: whether a row can have children, from its data. Rows it says no to have no opener. Default: every row. */
  hasChildren?: (data: T) => boolean;
  /**
   * With `getChildren`: where each node's children load stands, by node id. Kept by the engine.
   * `loading` and `error` show on the row. `loaded` stays until `refreshTreeChildren` or new rows.
   */
  loadState?: Record<string, 'loading' | 'loaded' | 'error'>;
  /**
   * Controls which related tree rows are kept when a filter or quick search matches a node.
   * Defaults to `'strict'` (keep only matching rows).
   */
  filterMode?: TreeFilterMode;
}

export interface PivotConfig {
  enabled: boolean;
  rowGroupColumns: ColumnKey[];
  pivotColumns: ColumnKey[];
  valueColumns: Array<{
    colKey: ColumnKey;
    aggFunc: AggregationFnName;
    label?: string;
  }>;
  showRowTotals?: boolean;
  showGrandTotal?: boolean;
  /**
   * The order of the columns the pivot makes from `pivotColumns`, by their labels. Default `'asc'`.
   * A blank label is last either way.
   */
  sortColumns?: 'asc' | 'desc';
  /**
   * Change a column the pivot makes. Return the settings to change, such as `title` or `width`. The
   * `key` cannot be changed. It runs each time the pivot is built, so keep it quick.
   */
  processColumn?: (params: PivotColumnParams) => Partial<ColumnDef> | void;
  /**
   * With two or more `rowGroupColumns`, add a row for each group that totals its rows, above or below
   * them. The row opens and closes the group. Off by default.
   */
  rowSubtotals?: 'top' | 'bottom';
  /**
   * With two or more `pivotColumns`, add a column for each group of columns that totals them, at the
   * start or end of the group. Off by default.
   */
  columnSubtotals?: 'start' | 'end';
  /** Which row groups are open, by the `groupKey` of the group row. Used with `rowSubtotals`. */
  expandedGroups?: Record<string, boolean>;
  /** Whether a row group with no entry in `expandedGroups` is open. Default `true`. */
  defaultExpanded?: boolean;
  /** Narrow the rows the pivot is made from, by label, by total or to the top or bottom N. */
  filters?: PivotFilter[];
  /**
   * How the row labels are laid out. `'tabular'` (default) gives each row group column its own column
   * and repeats the labels. `'outline'` also gives each its own column, but a group has a row of its own
   * and its records leave the labels of their parents blank. `'compact'` puts every level in one column,
   * `pivot::rows`, indented by level. `'outline'` and `'compact'` add group rows with the `rowSubtotals`
   * of `'top'` unless `rowSubtotals` is set.
   */
  layout?: PivotLayoutMode;
  /** Where the grand total row goes. Default `'bottom'`. */
  grandTotalRow?: 'top' | 'bottom';
  /** Where the row-total columns go, when `showRowTotals` is on. Default `'right'`. */
  grandTotalColumn?: 'left' | 'right';
  /**
   * Fields kept out of the rows and columns that only narrow the records, like Excel's report filters.
   * A `PivotFilter` with a `values` list on one of these keeps the records whose label is in the list.
   */
  filterColumns?: ColumnKey[];
  /** Shade the cells of the value columns between colours, by size. `true` uses the default colours. */
  heatMap?: boolean | PivotHeatMap;
}

export type PivotLayoutMode = 'compact' | 'outline' | 'tabular';

/** How a pivot is shaded as a heat map. Row totals, subtotals and the grand total are left unshaded. */
export interface PivotHeatMap {
  /** Low to high, two or three hex colours. Default `['#ffffcc', '#fd8d3c', '#bd0026']`. */
  colours?: [string, string] | [string, string, string];
  /** `'table'` (default) runs one scale over every value cell. `'column'` runs one for each column. */
  scope?: 'table' | 'column';
}

/** What the listener of `onPivotChanged` is told. */
export interface PivotChangedEvent {
  /** `'config'` is the pivot settings. `'layouts'` is the list of named layouts, which changed alone. */
  type: 'config' | 'layouts';
  /** The pivot settings now, without `processColumn` */
  pivot: SerializedPivotConfig;
  /** The names of the saved layouts now */
  layouts: string[];
}

/** What `processColumn` is told about a column the pivot is making */
export interface PivotColumnParams {
  /** The column as the pivot made it */
  column: ColumnDef;
  /**
   * `'value'` is a column for one set of pivot labels, `'rowTotal'` the total across them and
   * `'subtotal'` the total of a group of them.
   */
  kind: 'value' | 'rowTotal' | 'subtotal';
  /** The labels of the `pivotColumns` the column is for, in English. Empty for a row total. */
  pivotValues: string[];
  /** The value column it shows */
  valueColumn: ColumnKey;
  aggFunc: AggregationFnName;
}

export type PivotLabelOperator = 'equals' | 'notEquals' | 'contains' | 'notContains' | 'startsWith' | 'endsWith';
export type PivotTotalOperator = 'gt' | 'gte' | 'lt' | 'lte' | 'equals' | 'notEquals' | 'between';

/**
 * Keeps some labels of one row group column or pivot column. Every part that is set must pass. With
 * several filters, each one narrows the rows the next sees, and the totals and grand total follow.
 */
export interface PivotFilter {
  /** A column in `rowGroupColumns` or `pivotColumns` */
  colKey: ColumnKey;
  /** Keep labels that pass a test. Case is ignored. */
  label?: { operator: PivotLabelOperator; value: string };
  /** Keep only these labels. A missing value is `(Blank)`. */
  values?: string[];
  /**
   * Keep labels whose total passes. The total is the aggregate of the value column at index `by`
   * of `valueColumns` (default 0) over the label's rows.
   */
  total?: { by?: number; operator: PivotTotalOperator; value: number; value2?: number };
  /**
   * Keep the `n` labels with the largest total, or the smallest with `bottom`. Labels are ranked
   * among those that share the labels of the columns before this one.
   */
  top?: { n: number; by?: number; bottom?: boolean };
}

export interface MasterDetailConfig<T = Record<string, unknown>> {
  enabled: boolean;
  detailHeight?: number;
  isRowMaster?: (row: GridRow<T>) => boolean;
  /** The height of one detail row, or undefined for `detailHeight`. A measured height wins over it. */
  getDetailHeight?: (row: GridRow<T>) => number | undefined;
  /** Open at most one detail row at a time. Opening one closes the others. */
  singleOpen?: boolean;
  /** Detail rows are measured and take the height of their content. The React grid and `engine.setDetailHeight` do the measuring. */
  autoDetailHeight?: boolean;
  /** Heights set with `engine.setDetailHeight`, by master row id. Set by the engine. */
  measuredHeights?: ReadonlyMap<RowId, number>;
}

/** What select-all covers. See `selectAllScope`. */
export type SelectAllScope = 'filtered' | 'page' | 'all';

export interface ServerBlockRequest {
  startRow: number;
  endRow: number;
  sortModel: SortModelItem[];
  /** Filters of a single condition, all of which must pass. Multi-condition filters are in `compoundFilter`. */
  filters: ColumnFilter[];
  /**
   * Present only when something needs it: a compound filter, or a column filter with several
   * conditions. Then it is the whole of that part, with `logic` `AND` over its parts. A data
   * source that cannot apply it must refuse the request. A change to it refetches.
   */
  compoundFilter?: CompoundFilter | null;
  quickSearch: string;
  groupColumns: ColumnKey[];
  /**
   * Server-side grouping. The group values on the way down to the level asked for: `[]` or
   * absent for the outermost level, one value per level already opened after that. Fewer
   * values than `groupColumns` asks for the groups of the next column. As many asks for the
   * rows of the innermost group. An empty group value is `null`.
   */
  groupKeys?: unknown[];
  /** Server-side grouping. Aggregates the groups at this level should carry. */
  aggregates?: ServerAggregate[];
  /** With `paging` on the data source: the page asked for, from 0. `startRow` is `page * pageSize`. */
  page?: number;
  /** With `paging`: the rows in a page, which is also `endRow - startRow`. */
  pageSize?: number;
  /**
   * Server-side tree data: the ids of the rows on the way down to the children asked for, outermost
   * first. `[]` asks for the top rows. Set only when the data source has `tree`.
   */
  treePath?: RowId[];
  /** With `paging: 'cursor'`: the `nextCursor` of the response for the page before. Absent for the first page. */
  cursor?: unknown;
  /**
   * Server-side pivot. Set when the grid's `pivot` is on and the data source has `pivot: true`. The
   * rows asked for are the pivoted rows, and `groupColumns` is empty. See `ServerPivotRequest`.
   */
  pivot?: ServerPivotRequest;
}

/**
 * A data source that pushes the rows in view, in place of answering a request for each block. See
 * `ServerDataSource.viewport`.
 */
export interface ServerViewportSource<T = Record<string, unknown>> {
  /**
   * The rows in view changed, or the sort, filter or search did. `request` has the first and last rows
   * of the window, as `startRow` and `endRow`, and the query. Start sending those rows, and stop sending
   * rows outside them. It is called again with the same window when blocks have gone stale.
   */
  setViewport(request: ServerBlockRequest): void;
  /**
   * Called once, when the grid takes the data source. Call `receive` with each push, from the first
   * rows of a window to a change to one row. Returns a function that stops the pushes.
   */
  connect(receive: (push: ServerViewportPush<T>) => void): (() => void) | void;
}

/** Rows the server sends for the window. They go in at `startRow`, and rows outside the window are dropped. */
export interface ServerViewportPush<T = Record<string, unknown>> {
  /** The index in the result of `rows[0]`. */
  startRow: number;
  rows: T[];
  /** The number of rows in the result. Say it with the first push of a window, and whenever it moves. */
  totalRows?: number;
  /** As in `ServerBlockResponse`. */
  grandTotal?: Record<ColumnKey, unknown>;
}

/** What a server-side pivot is made of. The server answers with one row for each combination of `rowColumns`. */
export interface ServerPivotRequest {
  /** The columns the rows are grouped by, outermost first. They are the grid's `pivot.rowGroupColumns`. */
  rowColumns: ColumnKey[];
  /** The columns whose values become columns of the answer. They are the grid's `pivot.pivotColumns`. */
  pivotColumns: ColumnKey[];
  /** What is worked out in each cell: a column and the function to apply to it. */
  valueColumns: Array<{ colKey: ColumnKey; fn: ServerAggregate['fn'] }>;
  /** Add a column for each value column that totals it across the pivot columns. From `pivot.showRowTotals`. */
  rowTotals?: boolean;
  /** The order of the pivot's columns by their labels. From `pivot.sortColumns`, `'asc'` by default. */
  sortColumns: 'asc' | 'desc';
  /**
   * Ask for the grand total row. The answer's `grandTotal` has a value for each column the pivot made, by its
   * key. Set when the pivot's `showGrandTotal` is not `false`. The grid pins the row where `grandTotalRow` says.
   */
  grandTotal?: boolean;
  /**
   * Keep the rows whose label in a text column is one of `values`, where `(Blank)` is an empty cell. From the
   * `values` of `pivot.filters`. A filter by label test, total or top N is not sent, because a server pivot
   * leaves those out.
   */
  filters?: Array<{ colKey: ColumnKey; values: string[] }>;
  /**
   * With two or more `rowColumns`, ask for a subtotal row for each group of rows, above or below its rows.
   * From `pivot.rowSubtotals`. Sent only when the data source sets `pivotSubtotals`. The answer says which
   * rows are subtotals with `pivotSubtotalLevels`.
   */
  rowSubtotals?: 'top' | 'bottom';
}

/** One column the server made for a pivot, sent with a block of pivoted rows. */
export interface ServerPivotColumn {
  /** The key of the column, and the field its cells are in on each row. Unique within the answer. */
  key: ColumnKey;
  /** The column's title. */
  title: string;
  /** A title for a header above it, or one for each level when there are several pivot columns. */
  groupHeader?: string | string[];
  /** The value column the cells work out. */
  valueColumn: ColumnKey;
  /** `'total'` is a column that totals the value column across the pivot columns. Default `'value'`. */
  kind?: 'value' | 'total';
  /** The values of the pivot columns the column is for, in order. Empty for a total. */
  pivotValues?: unknown[];
}

export interface ServerAggregate {
  colKey: ColumnKey;
  /**
   * `'custom'` is a column whose `aggFunc` is a function, which only the server can run. It and the
   * names `first`, `last` and `distinctCount` are sent only when the data source sets `customAggregates`.
   */
  fn: 'sum' | 'avg' | 'min' | 'max' | 'count' | 'first' | 'last' | 'distinctCount' | 'median' | 'stdDev' | 'variance' | 'range' | 'uniqueValues' | 'custom';
}

/** One group at a server-side group level. */
export interface ServerGroup {
  /** The group value. `null` for the group of empty cells. */
  key: unknown;
  /** Rows under the group that pass the filters and search. */
  count: number;
  /** Aggregate values by column key. */
  aggregates?: Record<ColumnKey, unknown>;
}

export interface ServerBlockResponse<T = Record<string, unknown>> {
  /** Rows of the block. Empty when `groups` is set. */
  rows: T[];
  /**
   * Rows at this level, or groups when `groups` is set. Leave it out when the server cannot
   * count them cheaply, and say with `hasMore` whether the block is the last.
   */
  totalRows?: number;
  /**
   * Used when `totalRows` is left out. True when rows follow this block. The block must then
   * be full. Without `totalRows`, false or absent means this block is the last.
   */
  hasMore?: boolean;
  /**
   * With `paging: 'cursor'`: what the request for the next page carries as `cursor`. Leave it
   * out, or send `null`, on the last page. Without `totalRows` and `hasMore` it also says that a next page exists.
   */
  nextCursor?: unknown;
  /** Set when the request asked for a group level. Then `rows` is empty. */
  groups?: ServerGroup[];
  /**
   * The grand totals row, by column key, over every row that passes the filters and search.
   * Used when the grid's `grandTotal` is on. The request's `aggregates` says which columns. For a
   * server-side pivot it is the grand total row, with a value for each column the pivot made, by its key. A
   * response without it leaves the last value as it was. Grouped grids read it from the response
   * for the outermost level.
   */
  grandTotal?: Record<ColumnKey, unknown>;
  /**
   * Server-side pivot. The columns the pivot made, in the order to show them. Send them with every
   * block of a pivot request. The grid takes the latest it was given.
   */
  pivotColumns?: ServerPivotColumn[];
  /**
   * Server-side pivot with `rowSubtotals`. One number for each row of `rows`: `0` for a row of the pivot, and
   * `k` for the subtotal of the rows that share the first `k` row columns, where `k` is at least 1 and less
   * than the number of row columns. A subtotal row has the values of those `k` row columns, `null` for the
   * rest, and a value for every column the pivot made. Subtotal rows count in `totalRows` and are paged
   * like the rest.
   */
  pivotSubtotalLevels?: number[];
}

/** One row's edit sent to `ServerDataSource.updateRows`. */
export interface ServerRowChange<T = Record<string, unknown>> {
  id: RowId;
  /** The new value of each edited cell, by column key. */
  changes: Record<ColumnKey, unknown>;
  /** The row as the grid now shows it, with the edit applied. */
  row: T;
}

/** A change the server refused. Leave out `colKey` to refuse every edited cell of the row. */
export interface ServerRefusal {
  id: RowId;
  colKey?: ColumnKey;
  message: string;
  /** A protocol or application error code, shown with the reason. */
  code?: string;
  /** The value the cell goes back to. Without it the cell returns to the value it had before the edit. */
  value?: unknown;
}

/** What `updateRows`, `addRows` and `removeRows` resolve with. Resolving with nothing accepts everything. */
export interface ServerEditResult {
  /** Changes the server refused, with the reason for each. The rest are accepted. */
  rejected?: ServerRefusal[];
  /** `addRows` and `removeRows`: the new number of rows, when the server knows it. */
  totalRows?: number;
}

/** Why a server-side edit, add or remove did not go through. */
export interface ServerEditError {
  kind: 'update' | 'add' | 'remove';
  message: string;
  code?: string;
  /** The rows involved, when the server named them. */
  rowIds?: RowId[];
}

/** Where a data source keeps block responses, so a block seen before is not asked for again. */
export interface ServerBlockCache<T = Record<string, unknown>> {
  /** The response kept for `key`, or `undefined`. May answer later. */
  get: (key: string) => ServerBlockResponse<T> | undefined | Promise<ServerBlockResponse<T> | undefined>;
  set: (key: string, response: ServerBlockResponse<T>) => void;
  /** Called by `refreshServerSide`. Without it, a refresh still skips the cache for the blocks it fetches. */
  clear?: () => void;
}

/** Block settings for one level of server-side groups. */
export interface ServerLevelOptions {
  /** Rows or groups per block at this level. */
  blockSize?: number;
  /** Blocks kept for each open group at this level. */
  maxCachedBlocks?: number;
}

/** A failed block load, given to `ServerDataSource.onLoadError`. */
export interface ServerLoadError {
  /** What `getRows` rejected with. */
  error: unknown;
  message: string;
  /** The rows in view that were being loaded, inclusive. */
  startRow: number;
  endRow: number;
  /** The sort, filters and search the rows were asked under. */
  query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>;
  /** Asks for the failed rows again. Does nothing once the query or the data source has changed. */
  retry: () => void;
}

/** Server-side tree data. See `ServerDataSource.tree`. */
export interface ServerTreeOptions<T = Record<string, unknown>> {
  /** True when the row has children to load. The grid shows an expand arrow for it. */
  hasChildren: (data: T) => boolean;
}

export interface ServerDataSource<T = Record<string, unknown>> {
  getRows: (request: ServerBlockRequest) => Promise<ServerBlockResponse<T>>;
  blockSize?: number;
  maxCachedBlocks?: number;
  /**
   * Keep showing the rows of the last query while the first blocks of a new sort, filter or
   * search load, instead of loading rows. They cannot be edited, and `state.serverSide.showingPrevious`
   * is true meanwhile. Flat grids only. Off by default.
   */
  keepPreviousRows?: boolean;
  /**
   * Server-side tree data, with the grid's `treeData.enabled`. The grid asks for the top rows
   * first, with `treePath: []`, and for the children of a row, with `treePath` holding the ids
   * down to it, when the user opens it. Every level is a list of rows that can be told apart by
   * `id` and loads in blocks like any other. Rows start closed and `treeData.defaultExpanded` is
   * ignored. A row is open when `treeData.expandedIds` has its id set to `true`. Without it,
   * `treeData` works on the rows in the grid as before. Not with group columns.
   */
  tree?: ServerTreeOptions<T>;
  /**
   * Show one page at a time, with the pager, when the grid's `pagination` is on. Each page is one
   * request, of `pagination.pageSize` rows: `blockSize` is ignored. `'page'` asks by page number, and
   * by `startRow` and `endRow` too, so a page can be reached from any other. `'cursor'` asks for the
   * page after the one before it with the `cursor` that came back, so only the pages seen and the next
   * one can be reached. A refresh then goes back to the first page. Flat grids only. Off by default.
   */
  paging?: 'page' | 'cursor';
  /**
   * Ask the server for every column's `aggFunc` in `aggregates`, not only `sum`, `avg`, `min`, `max`
   * and `count`. A function `aggFunc` goes as `fn: 'custom'`. For group rows and the grand total.
   * Off by default.
   */
  customAggregates?: boolean;
  /**
   * The server pushes the rows in view, in place of answering a request for each block. As the grid scrolls it
   * calls `viewport.setViewport` with the blocks in view and drops the rows outside them. Rows arrive through
   * the function `viewport.connect` is given. `getRows` is still needed, for exports with `allFromServer` and
   * for `getRowIds`, and is not called to fill the grid. Flat grids only: with group columns, tree data,
   * `paging` or a pivot the grid asks with `getRows` as before.
   */
  viewport?: ServerViewportSource<T>;
  /**
   * The server works out pivots. With the grid's `pivot` on, each request has `pivot` set and the
   * answer is the pivoted rows, with `pivotColumns` describing the columns it made. Without it the
   * grid's pivot is ignored for server-side rows. See `ServerPivotRequest`.
   */
  pivot?: boolean;
  /**
   * With `pivot`: the server answers `rowSubtotals`, with a subtotal row for each group in the rows and
   * `pivotSubtotalLevels` to say which they are. Without it the grid does not send `rowSubtotals` and the
   * pivot has no subtotal rows. With `@cobalt-grid/sync` it follows the server's `features.pivotSubtotals`.
   */
  pivotSubtotals?: boolean;
  /**
   * Blocks to fetch past the rows in view, in the direction the user is scrolling, so rows are there
   * before they are reached. Flat grids without `paging`. Off (0) by default.
   */
  loadAhead?: number;
  /**
   * The most blocks asked for at once. Blocks over the limit wait for one to finish, those in view
   * before those ahead. Flat grids without `paging`. Without it there is no limit.
   */
  maxConcurrentRequests?: number;
  /**
   * Milliseconds to wait after the viewport moves before asking for blocks it has not asked for yet,
   * so a fast scroll sends one request at the end and not one for every stop on the way. The first
   * blocks of a sort, filter or search are not held back. Flat grids without `paging`. Off (0) by default.
   */
  requestDelay?: number;
  /**
   * How long, in milliseconds, a loaded block is trusted. An older block keeps showing and is
   * fetched again when it is next in view. Without it a block stays until evicted or marked stale.
   */
  cacheTtl?: number;
  /**
   * Keeps responses outside the grid, keyed by the request. A hit answers without calling
   * `getRows`. A block that is stale, or fetched after `refreshServerSide`, skips it. See `createServerCache`.
   */
  cache?: ServerBlockCache<T>;
  /**
   * Block settings by level of server-side groups. Index 0 is the outermost groups, and the index
   * after the last group column is the rows. A level left out uses `blockSize` and `maxCachedBlocks`.
   */
  levels?: ServerLevelOptions[];
  /**
   * Makes cells editable. Called with the edited cells, one entry per row. The grid shows
   * the edit at once as pending, and confirms or rolls it back from the result. A rejected
   * promise refuses the whole call. Without it a server-side grid is read-only.
   */
  updateRows?: (changes: ServerRowChange<T>[]) => Promise<ServerEditResult | void>;
  /**
   * Adds rows, for the insert row menu items and `engine.addRow`. `index` is the position the
   * user asked for, when the grid is flat. The server may place the row elsewhere. The grid
   * refetches afterwards.
   */
  addRows?: (rows: T[], options?: { index?: number }) => Promise<ServerEditResult | void>;
  /** Removes rows by id, for the delete row menu item and `engine.removeRows`. The grid refetches afterwards. */
  removeRows?: (ids: RowId[]) => Promise<ServerEditResult | void>;
  /**
   * Lets select-all cover rows not loaded yet. Resolves with the id of every row that passes the
   * query, in any order. The grid calls it for select-all with `selectAllScope` `'filtered'` or
   * `'all'`, and for `'all'` the filters and search are empty. Not called for server-side groups.
   * Without it select-all covers the rows loaded.
   */
  getRowIds?: (query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>) => Promise<RowId[]>;
  /** Called when the server refuses an edit, add or remove, or the call fails. */
  onEditError?: (error: ServerEditError) => void;
  /**
   * Called when `getRows` rejects for the query now in use. The grid still shows its error
   * overlay with Retry. An answer to an old query or an old data source is not reported.
   */
  onLoadError?: (error: ServerLoadError) => void;
}

export interface AuditEntry {
  id: string;
  timestamp: number;
  actor: 'user' | 'ai' | 'system';
  actorLabel?: string;
  action: 'cell-edit' | 'batch-edit' | 'row-add' | 'row-delete' | 'row-move' | 'formula-edit' | 'paste' | 'fill' | 'undo' | 'redo' | 'ai-proposal' | 'ai-approved' | 'ai-rejected' | 'ai-rolled-back' | 'ai-tool';
  summary: string;
  changes: Array<{
    rowId: RowId;
    colKey: ColumnKey;
    before: unknown;
    after: unknown;
  }>;
  approved?: boolean;
  rolledBack?: boolean;
}

/** `PivotConfig` as saved: `processColumn` is a function and is left out. */
export type SerializedPivotConfig = Omit<PivotConfig, 'processColumn'>;

export interface SerializedGridState {
  version: number;
  /** Columns whose width was set by the user; these keep their width instead of flexing */
  userSizedColumns?: ColumnKey[];
  columnOrder: ColumnKey[];
  columnWidths: Record<ColumnKey, number>;
  hiddenColumns: ColumnKey[];
  pinnedColumns: Record<ColumnKey, PinPosition>;
  sortModel: SortModelItem[];
  filters: ColumnFilter[];
  quickSearch: string;
  pagination: PaginationState;
  grouping: GroupingState;
  /** The pivot setup without `processColumn`, which is a function and is not saved. */
  pivot: SerializedPivotConfig;
  /** The filter built from several conditions. `null` or missing for none. */
  compoundFilter?: CompoundFilter | null;
  /** The open and closed state of the tree. The tree itself is set in the options. */
  treeData?: Pick<TreeDataConfig, 'expandedIds' | 'defaultExpanded' | 'expandLevel'>;
  /** Totals chosen from the column menu, by column. `null` is no total. See `setColumnAggFunc`. */
  columnTotals?: Record<ColumnKey, AggregationFnName | null>;
  /** Titles the user typed for `renameable` columns, by column. See `setColumnTitle`. */
  columnTitles?: Record<ColumnKey, string>;
  /** Pinned area widths the user set, and whether an area is collapsed. Absent when none is. See `setPinnedAreas`. */
  pinnedAreas?: PinnedAreas;
  /** Columns users added, duplicated and removed. Absent when there are none. See `addColumn`. */
  columnEdits?: ColumnEdits;
  /** Row ids hidden without a filter. Absent when none are hidden. */
  hiddenRowIds?: RowId[];
  /** The named pivot layouts. Absent when there are none. See `savePivotLayout`. */
  pivotLayouts?: Record<string, SerializedPivotConfig>;
  /** The charts made from models, as `CobaltGrid` keeps them. Absent when there are none. */
  chartModels?: Array<Record<string, unknown>>;
}

/** The width the user gave a pinned area, and whether they collapsed it. See `setPinnedAreas`. */
export interface PinnedAreaSetting {
  /** Pixels. `null` leaves the width to `pinnedMaxWidth`. */
  width: number | null;
  collapsed: boolean;
}

/** The settings of the left and right pinned areas. A side that is left out has none. */
export type PinnedAreas = { left?: PinnedAreaSetting; right?: PinnedAreaSetting };
/** The data of parts outside the engine that `serializeState` includes. See `getStateExtra`. */
export type StateExtraKey = 'pivotLayouts' | 'chartModels';

export interface GridState<T = Record<string, unknown>> {
  rawRows: GridRow<T>[];
  processedRows: GridRow<T>[];
  visibleRows: GridRow<T>[];
  pinnedTopRows: GridRow<T>[];
  pinnedBottomRows: GridRow<T>[];
  columns: ColumnDef<T>[];
  visibleColumns: ColumnDef<T>[];
  columnOrder: ColumnKey[];
  columnWidths: Record<ColumnKey, number>;
  /** True once a row with `formats` has been in the grid */
  hasCellFormats?: boolean;
  hiddenColumns: Set<ColumnKey>;
  /** Row ids hidden without touching filters. */
  hiddenRowIds: Set<RowId>;
  pinnedColumns: Record<ColumnKey, PinPosition>;
  sortModel: SortModelItem[];
  filters: ColumnFilter[];
  compoundFilter: CompoundFilter | null;
  quickSearch: string;
  pagination: PaginationState;
  grouping: GroupingState;
  treeData: TreeDataConfig<T>;
  pivot: PivotConfig;
  masterDetail: MasterDetailConfig<T>;
  expandedMasterRows: Set<RowId>;
  selectedRowIds: Set<RowId>;
  activeCell: CellAddress | null;
  selectionRanges: CellRange[];
  editingCell: CellAddress | null;
  /** True while the whole grid is read-only. See `GridOptions.readOnly`. */
  readOnly: boolean;
  validationErrors: Record<string, ValidationResult>;
  /** Optimistic changes not yet accepted by a server, and the reasons for rejected ones */
  pendingChanges: PendingChangesState;
  totalRowCount: number;
  filteredRowCount: number;
  /** True while changed rows are held out of place. Call `engine.refreshOrder()` to settle them. */
  reorderHeld: boolean;
  /** Rows changed since the hold began that may be out of place. Zero when nothing is held. */
  reorderHeldCount: number;
  pageCount: number;
  /** Bumps on every emitted change */
  version: number;
  /** Bumps only when row data changes (edits, transactions, setRows) */
  dataVersion: number;
  /** Final pixel width per visible column after flex distribution */
  resolvedWidths: Record<ColumnKey, number>;
  /** Server-side row model status */
  serverSide: ServerSideState;
  /** Group and grand totals rows. */
  totals: TotalsState;
  /** How filters and quick search match: accents, search options and your own test. Absent when none is set. */
  filterOptions?: import('./data-pipeline.js').FilterRowsOptions<T>;
}

export interface ServerSideState {
  enabled: boolean;
  loading: boolean;
  /** True until the first block has arrived */
  initialLoad: boolean;
  error: string | null;
  /** Set when the data source can update rows, so cells are editable. */
  editable?: boolean;
  /** Set while the server has more rows than are loaded and has not given a total. */
  moreRows?: boolean;
  /** Set while rows of the last query stand in for rows that are still loading. See `keepPreviousRows`. */
  showingPrevious?: boolean;
}

export interface CellUpdate {
  rowId: RowId;
  colKey: ColumnKey;
  value: unknown;
}

/** Batched row changes applied with a single pipeline pass. */
export interface RowTransaction<T = Record<string, unknown>> {
  add?: Array<T | GridRow<T>>;
  /** Insert position for `add` (appends when omitted) */
  addIndex?: number;
  /** Rows matched by id; their data replaces (or with `merge`, patches) the existing row */
  update?: Array<T | GridRow<T>>;
  remove?: RowId[];
  /** Shallow-merge `update` payloads into existing row data instead of replacing */
  merge?: boolean;
  /**
   * Treat an `add` whose key already exists as an update of that row, so replaying
   * the same transaction is harmless. Honours `merge`. A key repeated inside `add`
   * is also folded into one row. Off by default.
   */
  upsert?: boolean;
  /** Reported on the `onRowsChanged` event. Defaults to `'transaction'`. */
  source?: string;
  /**
   * Marks the transaction as live data, so `engine.pauseLiveUpdates()` holds it. A held transaction
   * returns an empty result. Default false.
   */
  live?: boolean;
  /** Cell formats for rows of `add`, by their data object. An Excel import passes them. */
  formats?: ReadonlyMap<T, Record<ColumnKey, CellFormat>>;
}

export interface RowTransactionResult<T = Record<string, unknown>> {
  added: GridRow<T>[];
  /** Rows changed by `update`, plus adds that `upsert` turned into updates */
  updated: GridRow<T>[];
  removed: GridRow<T>[];
  /** Keys in `update` that matched no row. Those payloads were dropped. */
  unmatchedUpdates: RowId[];
  /** Keys in `remove` that matched no row */
  unmatchedRemoves: RowId[];
}

/** Why a row was refused by strict key mode, or by `replaceRowId`. */
export type RowKeyErrorCode = 'missing-key' | 'duplicate-key';

/** Thrown when a row has no real key or a key is already taken. Nothing is changed. */
export class RowKeyError extends Error {
  public readonly code: RowKeyErrorCode;
  /** The repeated key. Absent for `missing-key`. */
  public readonly rowId?: RowId;
  /** Position in the input the offending row came from. Absent when not known. */
  public readonly index?: number;

  constructor(code: RowKeyErrorCode, message: string, rowId?: RowId, index?: number) {
    super(message);
    this.name = 'RowKeyError';
    this.code = code;
    this.rowId = rowId;
    this.index = index;
  }
}

/** Which side of a target row dropped rows go. */
export type RowDropPosition = 'before' | 'after';

/**
 * One batch of row lifecycle changes. Cell edits are not reported here; those go
 * through `onCellValueChanged`.
 */
export interface RowsChangedEvent<T = Record<string, unknown>> {
  /** What caused the change: `'api'`, `'transaction'`, `'drag'`, or a value you passed in */
  source: string;
  /** Rows now in the grid. `index` is the position in `rawRows` after the change. */
  added: Array<{ row: GridRow<T>; index: number }>;
  /** Rows gone from the grid. `index` is the position in `rawRows` before the change. */
  removed: Array<{ row: GridRow<T>; index: number }>;
  /** Rows reordered in `rawRows` */
  moved: Array<{ rowId: RowId; fromIndex: number; toIndex: number }>;
  /** Keys swapped by `replaceRowId` */
  replaced: Array<{ oldId: RowId; newId: RowId }>;
}

export interface GridOptions<T = Record<string, unknown>> {
  rows?: Array<T | GridRow<T>>;
  /**
   * Column definitions. When omitted or empty, columns are inferred automatically from the rows
   * (and updated when rows arrive if initially empty).
   */
  columns?: ColumnDef<T>[];
  /**
   * Blocks every change a person can make: editing, the formula bar, checkboxes, paste, cut, delete,
   * fill, row edits, and adding or removing rows. Reading, copying, sorting and filtering still work.
   * Code that calls the engine is not blocked. Off by default.
   */
  readOnly?: boolean;
  /**
   * The order a header click and the keyboard go through, for columns that set none. Each entry is
   * a direction, or `null` for unsorted. Default `['asc', 'desc', null]`.
   */
  sortCycle?: Array<SortDirection | null>;
  /**
   * Which gesture adds a column to a multi-column sort: `'any'` (Shift, Ctrl or Cmd, the default),
   * `'shift'`, `'ctrl'` (Ctrl or Cmd), `'always'` (every header click adds) or `'never'`.
   */
  multiSortKey?: 'any' | 'shift' | 'ctrl' | 'always' | 'never';
  /** The most columns a multi-column sort holds. Adding one more drops the oldest. Default no limit. */
  maxSortColumns?: number;
  /**
   * `'width'` scales the columns that can be resized to fill the grid. `'content'` fits the columns
   * to their content when data first arrives. A column the user has resized keeps its width.
   */
  fitColumns?: 'width' | 'content';
  getRowId?: (data: T, index: number) => RowId;
  /**
   * Refuse rows with no real key and rows whose key is already in use, by throwing a
   * `RowKeyError`. A real key comes from `getRowId`, a `GridRow` id, or an `id` field;
   * the positional `row-N` fallback is not one. Pinned rows are not checked.
   * Off by default.
   */
  strictRowKeys?: boolean;
  /**
   * Make the grid react to a change made in place to a row's data. Each row's `data` is handed
   * out as a Proxy, and a write through it, such as `row.data.price = 5` or `row.data.tags.push('a')`,
   * refreshes the row on the next microtask. Reads cost a little more, and the rows are no longer the
   * objects that were passed in: change the data the grid gives back, not the original objects.
   * Off by default. Read once at creation. See `engine.refreshRows`.
   */
  trackDataMutations?: boolean;
  /**
   * Hold the position of every changed row until `engine.refreshOrder()` is called.
   * Edits, `updateCells` and `applyTransaction` still write the new values, but a row
   * does not move under the sort, leave the filter or join it. A new row that passes
   * the filter goes after the nearest earlier row in raw order. `state.reorderHeld` says rows are out of place. Off by
   * default.
   */
  deferReordering?: boolean;
  /**
   * While a cell editor is open, hold the position of changed rows until the edit
   * ends, then settle. On by default. Set to false to reorder at once.
   */
  holdRowsWhileEditing?: boolean;
  pinnedTopRows?: Array<T | GridRow<T>>;
  pinnedBottomRows?: Array<T | GridRow<T>>;
  /**
   * Row ids to hide without modifying filters or active filter counts.
   * Hidden rows are excluded from sorting, grouping, pagination, selection and visible counts.
   */
  hiddenRowIds?: Iterable<RowId>;
  /** Rows drawn beyond the visible ones, above and below. Defaults to 6. `'all'` draws every row, so keep it for small sets. Live through `engine.setRowOverscan`. */
  rowOverscan?: number | 'all';
  defaultRowHeight?: number;
  /** Size rows to fit their wrapping columns (`wrapText: true`). Column `autoHeight` overrides it. */
  autoHeight?: boolean;
  /**
   * The height of a row in pixels, or undefined for the default. A row's own `height` wins, and
   * this wins over a measured automatic height. It is read when rows change and when the function
   * itself changes, so wrap it in `useCallback` or define it outside the render.
   */
  getRowHeight?: (row: GridRow<T>) => number | undefined;
  /** Space in pixels between rows. The virtualiser counts it, so scrolling stays exact. Default 0. */
  rowSpacing?: number;
  /** `'single'` keeps at most one row selected. Default `'multiple'`. */
  selectionMode?: 'single' | 'multiple';
  /**
   * The most rows that may be selected at once. Additions beyond the cap are ignored or clamped;
   * deselection is always allowed. Default no limit.
   */
  maxSelectedRows?: number;
  /**
   * The most cells that may be selected across cell selection ranges at once. Ranges that would
   * exceed the cap are clamped from their start cell. Default no limit.
   */
  maxSelectedCells?: number;
  /**
   * Return false to stop a row being selected, by checkbox, click, keyboard, select-all or the API.
   * Group and detail rows are never selectable.
   */
  isRowSelectable?: (row: GridRow<T>) => boolean;
  /**
   * What the select-all box and `selectAllRows` cover: `'filtered'` (default) every row that passes
   * the filters, on all pages, `'page'` the rows of the page shown, `'all'` every row whatever the
   * filters. With a server-side source that has `getRowIds`, `'filtered'` and `'all'` also cover
   * rows not loaded yet.
   */
  selectAllScope?: SelectAllScope;
  /**
   * Group rows, and tree parents, get a checkbox that selects every row under them, collapsed or
   * not. It shows checked when all are selected and mixed when some are. Not for server-side
   * groups or `selectionMode: 'single'`. Default false.
   */
  groupSelectsChildren?: boolean;
  defaultColumnWidth?: number;
  sortModel?: SortModelItem[];
  filters?: ColumnFilter[];
  compoundFilter?: CompoundFilter | null;
  quickSearch?: string;
  /**
   * BCP 47 locale for numbers and dates, such as `'en-IE'`. Without it, numbers use en-US and
   * dates are written `yyyy-mm-dd`.
   */
  locale?: string;
  /** Currency code for currency columns that do not set their own. Default `'USD'`. */
  currency?: string;
  /**
   * Your own data. It is given as the last argument of the column callbacks that read cells:
   * `editable`, `valueGetter`, `valueSetter`, `valueFormatter`, `valueParser`, `comparator`, `groupBy`,
   * `colSpan`, `rowSpan`, `cellClass`, `cellStyle`, `tooltip` and `filterTest`. The grid never reads it.
   */
  context?: unknown;
  pagination?: Partial<PaginationState>;
  grouping?: Partial<GroupingState>;
  treeData?: Partial<TreeDataConfig<T>>;
  pivot?: Partial<PivotConfig>;
  masterDetail?: Partial<MasterDetailConfig<T>>;
  enableFormulas?: boolean;
  /**
   * How a formula reference such as `A1` is read. `'stable'` (the default) binds it to a row key
   * and a column key when the formula is entered, so it follows its records through sorting,
   * filtering, paging, inserts and column changes. `'positional'` reads `A1` as the first visible
   * row and column each time, which is the behaviour of earlier releases.
   */
  formulaReferences?: 'stable' | 'positional';
  maxUndoHistory?: number;
  /** Server-side row model: rows are fetched in blocks as the user scrolls */
  serverSide?: ServerDataSource<T>;
  /**
   * Add a totals row at the top or bottom of each open group. Each column with an `aggFunc`
   * shows its aggregate for the group. Client-side grouping only.
   */
  groupTotals?: TotalsPosition;
  /**
   * Pin a totals row for the filtered rows, over all pages, at the top or bottom. Works with or
   * without grouping. Not for tree data, pivots or server-side grids.
   */
  grandTotal?: TotalsPosition;
  /**
   * How long `engine.queueTransaction` waits, in milliseconds, to collect transactions before it
   * applies them together. Default 50.
   */
  asyncTransactionWaitMillis?: number;
  /** Treat `e` and `é` as the same letter in quick search and text conditions. Default false. */
  ignoreAccents?: boolean;
  /**
   * Decides whether a cell value counts as blank for filtering and filter facets, for columns that
   * do not set their own `isBlank`. Default treats `null`, `undefined` and `''` as blank.
   */
  isBlank?: IsBlankFn;
  /**
   * Your own sort types, by name. A column picks one with `sortType`. Each is a comparator like
   * `ColumnDef.comparator`. Live, with `engine.setSortOptions`.
   */
  sortTypes?: Record<string, (a: unknown, b: unknown, rowA: GridRow<T>, rowB: GridRow<T>) => number>;
  /**
   * Sorts large row sets in a Web Worker, so the page keeps responding. Opt in with a worker that runs
   * `@cobalt-grid/core/data-worker`. Only a sort on columns that read a field with the built-in order goes to the
   * worker, and only with at least `minRows` rows. Any other sort runs on the page as before. The result arrives
   * later: until then the rows stay in their last order, and the grid draws again when it comes.
   */
  sortWorker?: SortWorkerOptions;
  /**
   * Runs after sorting and gives back the rows in the order to show, for example to keep totals last.
   * Return the same rows. It runs on the filtered rows, before grouping and paging, even with no sort.
   * Call `engine.setSortOptions` again after what it reads changes.
   */
  postSort?: ((rows: GridRow<T>[], context: PostSortContext<T>) => GridRow<T>[]) | null;
  /** How quick search reads its text: any word, quoted phrases, exclusions and chosen columns. */
  searchOptions?: QuickSearchOptions;
  /**
   * Your own test, applied with the column filters and quick search. Return true to keep the row.
   * It has no effect on a server-side grid. Call `engine.refreshExternalFilter()` after what it reads changes.
   */
  externalFilter?: ((row: GridRow<T>) => boolean) | null;
}

export interface VirtualRange {
  startIndex: number;
  endIndex: number;
  offsetStart: number;
  totalSize: number;
  items: Array<{
    index: number;
    offset: number;
    size: number;
  }>;
}

export interface ViewportMetrics {
  scrollTop: number;
  scrollLeft: number;
  viewportHeight: number;
  viewportWidth: number;
  rowRange: VirtualRange;
  centerColRange: VirtualRange;
  leftPinnedCols: Array<{ index: number; colKey: ColumnKey; offset: number; width: number }>;
  rightPinnedCols: Array<{ index: number; colKey: ColumnKey; offset: number; width: number }>;
  leftPinnedWidth: number;
  rightPinnedWidth: number;
  centerTotalWidth: number;
}

/** Helper to wrap plain records into GridRow objects (API-compatible with Ace Grid's createGridRowsFromRecords) */
export function createGridRowsFromRecords<T extends Record<string, unknown>>(
  records: T[],
  getRowId?: (record: T, index: number) => RowId
): GridRow<T>[] {
  return records.map((record, index) => {
    const id = getRowId
      ? getRowId(record, index)
      : (record.id as RowId | undefined) ?? `row-${index}`;
    return {
      id,
      data: { ...record },
      kind: 'data',
    };
  });
}

// Typed so that a field added to GridRow must be added here, or the build fails.
const GRID_ROW_KEY_TABLE: Record<keyof GridRow, true> = {
  id: true, data: true, kind: true, depth: true, groupKey: true, groupField: true, groupValue: true,
  groupChildCount: true, treePath: true, parentId: true, hasChildren: true, isExpanded: true,
  masterRowId: true, height: true, formulas: true, formats: true, total: true, loadingChildren: true, childrenError: true,
};
const GRID_ROW_KEYS: ReadonlySet<string> = new Set(Object.keys(GRID_ROW_KEY_TABLE));

/**
 * True for a wrapped row. A record with `id` and `data` is a row only when every key it has is one a
 * `GridRow` has, so a table with a column called `data` is not taken for wrapped rows.
 */
export function isGridRow<T>(item: T | GridRow<T>): item is GridRow<T> {
  if (
    typeof item !== 'object' ||
    item === null ||
    !('id' in item) ||
    !('data' in item) ||
    typeof (item as GridRow<T>).data !== 'object' ||
    (item as GridRow<T>).data === null
  ) {
    return false;
  }
  for (const key of Object.keys(item)) if (!GRID_ROW_KEYS.has(key)) return false;
  return true;
}

/** What `ColumnDef.onEditCascade` is given. */
export interface EditCascadeParams<T = Record<string, unknown>> {
  /** The row that was edited, as it is before the edit */
  row: GridRow<T>;
  column: ColumnDef<T>;
  /** What the cell held */
  before: unknown;
  /** What the cell will hold */
  after: unknown;
  /** The grid's `context` */
  context?: unknown;
}

/** One cell a cascade changes. `rowId` is the edited row when left out. */
export interface EditCascadeChange {
  rowId?: RowId;
  colKey: ColumnKey;
  value: unknown;
}

/** What made a cell change. The same names are given to `onBeforeCellChange`, `onCellValueChanged` and the element's `cobalt-cells-changed`. */
export type CellChangeSource =
  | 'edit'
  | 'formulaBar'
  | 'toggle'
  | 'paste'
  | 'cut'
  | 'clear'
  | 'fill'
  | 'undo'
  | 'redo'
  | 'rowEdit'
  | 'revert'
  | 'drag'
  | 'api'
  | 'cascade'
  | 'spread';
