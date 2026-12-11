/**
 * Cobalt Grid — Core TypeScript Type Definitions
 * Framework-agnostic types for data, columns, virtualization, formulas,
 * enterprise features (grouping, pivoting, tree data, SSRM, audit), and state.
 */

import type { PendingChangesState } from './pending-changes.js';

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
  | 'custom';

export type AggregationFnName =
  | 'sum'
  | 'avg'
  | 'min'
  | 'max'
  | 'count'
  | 'first'
  | 'last'
  | 'distinctCount';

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
  type: 'line' | 'area' | 'bar' | 'winloss';
  color?: string;
  negativeColor?: string;
  fillOpacity?: number;
  showPoints?: boolean;
}

export interface SelectOption {
  label: string;
  value: string | number | boolean;
  color?: string;
}

export interface ColumnDef<T = Record<string, unknown>> {
  key: ColumnKey;
  title: string;
  field?: keyof T & string;
  dataType?: CellDataType;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  pinned?: PinPosition;
  hidden?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  editable?: boolean | ((row: GridRow<T>) => boolean);
  resizable?: boolean;
  reorderable?: boolean;
  align?: 'left' | 'center' | 'right';
  groupHeader?: string;
  /** Value getter for computed or nested fields */
  valueGetter?: (row: GridRow<T>) => unknown;
  /** Value setter for custom write-back */
  valueSetter?: (row: GridRow<T>, value: unknown) => T;
  /** Display formatter */
  valueFormatter?: (value: unknown, row: GridRow<T>, column: ColumnDef<T>) => string;
  /** Custom sort comparator */
  comparator?: (a: unknown, b: unknown, rowA: GridRow<T>, rowB: GridRow<T>) => number;
  /** Aggregation function for grouping / pivot / summary */
  aggFunc?: AggregationFnName | CustomAggregationFn<T>;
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
  valueParser?: (text: string, row: GridRow<T>, column: ColumnDef<T>) => unknown;
  /** With `options`, the editor is a drop-down you can type in to narrow the list */
  searchable?: boolean;
  /**
   * Fetches the options for a searchable drop-down as the user types. Used instead of `options` for
   * the list, though `options` still supply labels for values it has not fetched.
   */
  loadOptions?: (query: string, row: GridRow<T>) => Promise<SelectOption[]>;
  /** Dynamic cell spanning */
  colSpan?: (row: GridRow<T>, rowIndex: number) => number;
  rowSpan?: (row: GridRow<T>, rowIndex: number) => number;
  /** Conditional CSS class or style token */
  cellClass?: string | ((value: unknown, row: GridRow<T>) => string);
  /** Header tooltip / description */
  description?: string;
  /** Set false to leave the column out of every export and copy as Markdown. Default true. */
  exportable?: boolean;
  /** Inline style for a cell, computed from its value */
  cellStyle?: (value: unknown, row: GridRow<T>) => Record<string, string | number> | undefined;
  /** Cell tooltip text */
  tooltip?: (value: unknown, row: GridRow<T>) => string | undefined;
  /** Extra CSS class for the header cell */
  headerClass?: string;
  /** Flash the cell green/red when its numeric value changes (live data) */
  flashOnChange?: boolean;
  /** Wrap long text onto several lines instead of cutting it with an ellipsis */
  wrapText?: boolean;
  /**
   * Size each row to fit this column's content. Implies `wrapText` unless `wrapText` is
   * `false`. The grid option `autoHeight` does the same for every wrapping column.
   */
  autoHeight?: boolean;
  /** Which filter UI to offer. Defaults from dataType. */
  filterType?: 'text' | 'number' | 'date' | 'set';
  /**
   * Which conditions the filter menu offers. A built-in name keeps that condition, in this
   * order. An object adds your own. Without it the menu offers the usual ones for the column type.
   */
  filterOperators?: Array<FilterOperator | CustomFilterOperator<T>>;
  /**
   * The test for a filter made by a React `filterComponent`. True when the row passes. A filter
   * with no test here matches every row. `filterValue` is what the component passed to `onChange`.
   */
  filterTest?: (value: unknown, filterValue: unknown, row: GridRow<T>) => boolean;
  /** Hide the column menu button for this column */
  suppressMenu?: boolean;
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
  /** Tree path (e.g. ['Engineering', 'Frontend', 'Alice']) */
  treePath?: string[];
  parentId?: RowId | null;
  hasChildren?: boolean;
  isExpanded?: boolean;
  /** Master-detail parent row reference if kind === 'detail' */
  masterRowId?: RowId;
  /** Custom row height override */
  height?: number;
  /** Formula map for cells in this row: colKey -> raw formula string (e.g. '=SUM(B1:B5)') */
  formulas?: Record<ColumnKey, string>;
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
  | 'regex';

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

export interface GroupingState {
  columns: ColumnKey[];
  expandedGroups: Record<string, boolean>;
  defaultExpanded?: boolean;
}

export interface TreeDataConfig<T = Record<string, unknown>> {
  enabled: boolean;
  getDataPath?: (data: T) => string[];
  idField?: keyof T & string;
  parentIdField?: keyof T & string;
  expandedIds?: Record<string, boolean>;
  defaultExpanded?: boolean;
  /**
   * Opt in to aggregation up the tree. Parent rows show the `aggFunc` of each column
   * over their leaf descendants. A parent's own value in an aggregated column is not
   * included and is replaced by the aggregate. Off by default.
   */
  aggregate?: boolean;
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
}

export interface MasterDetailConfig<T = Record<string, unknown>> {
  enabled: boolean;
  detailHeight?: number;
  isRowMaster?: (row: GridRow<T>) => boolean;
}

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
}

export interface ServerAggregate {
  colKey: ColumnKey;
  fn: 'sum' | 'avg' | 'min' | 'max' | 'count';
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
  /** Rows at this level, or groups when `groups` is set. */
  totalRows: number;
  /** Set when the request asked for a group level. Then `rows` is empty. */
  groups?: ServerGroup[];
}

export interface ServerDataSource<T = Record<string, unknown>> {
  getRows: (request: ServerBlockRequest) => Promise<ServerBlockResponse<T>>;
  blockSize?: number;
  maxCachedBlocks?: number;
}

export interface AuditEntry {
  id: string;
  timestamp: number;
  actor: 'user' | 'ai' | 'system';
  actorLabel?: string;
  action: 'cell-edit' | 'batch-edit' | 'row-add' | 'row-delete' | 'row-move' | 'formula-edit' | 'paste' | 'fill' | 'undo' | 'redo' | 'ai-proposal' | 'ai-approved' | 'ai-rejected' | 'ai-rolled-back';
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
  pivot: PivotConfig;
}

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
  hiddenColumns: Set<ColumnKey>;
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
}

export interface ServerSideState {
  enabled: boolean;
  loading: boolean;
  /** True until the first block has arrived */
  initialLoad: boolean;
  error: string | null;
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
  columns: ColumnDef<T>[];
  getRowId?: (data: T, index: number) => RowId;
  /**
   * Refuse rows with no real key and rows whose key is already in use, by throwing a
   * `RowKeyError`. A real key comes from `getRowId`, a `GridRow` id, or an `id` field;
   * the positional `row-N` fallback is not one. Pinned rows are not checked.
   * Off by default.
   */
  strictRowKeys?: boolean;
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
   * Return false to stop a row being selected, by checkbox, click, keyboard, select-all or the API.
   * Group and detail rows are never selectable.
   */
  isRowSelectable?: (row: GridRow<T>) => boolean;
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
  masterRowId: true, height: true, formulas: true,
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
