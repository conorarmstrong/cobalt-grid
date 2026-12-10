import type {
  AggregationFnName,
  CellDataType,
  ColumnDef,
  CustomAggregationFn,
  GridOptions,
  GridRow,
  PinPosition,
  RowId,
  SelectOption,
} from './types.js';

const AGG_NAMES: ReadonlySet<string> = new Set([
  'sum',
  'avg',
  'min',
  'max',
  'count',
  'first',
  'last',
  'distinctCount',
]);

// ==================== AG GRID MIGRATION ADAPTER ====================

export interface AgGridNodeLike {
  data: unknown;
  id?: string;
}

export interface AgGridColDefLike {
  field?: string;
  colId?: string;
  headerName?: string;
  headerTooltip?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  pinned?: 'left' | 'right' | boolean | null;
  hide?: boolean;
  sortable?: boolean;
  filter?: boolean | string;
  editable?: boolean;
  resizable?: boolean;
  suppressMovable?: boolean;
  /** AG Grid column type names, e.g. 'numericColumn', 'rightAligned'. */
  type?: string | string[];
  cellDataType?: boolean | string;
  /** A built-in name ('sum', 'avg', ...) or a custom function receiving `{ values }`. */
  aggFunc?: string | ((params: { values: unknown[] }) => unknown);
  /** Column group: its `children` are flattened and tagged with this group's headerName. */
  children?: AgGridColDefLike[];
  valueFormatter?: (params: { value: unknown; data: unknown; node?: AgGridNodeLike }) => string;
  valueGetter?: (params: { data: unknown; node?: AgGridNodeLike }) => unknown;
  comparator?: (a: unknown, b: unknown, nodeA?: AgGridNodeLike, nodeB?: AgGridNodeLike) => number;
}

const AG_TYPE_MAP: Record<string, CellDataType> = {
  number: 'number',
  text: 'text',
  string: 'text',
  date: 'date',
  dateString: 'date',
  boolean: 'boolean',
  object: 'text',
};

function agDataType(ag: AgGridColDefLike): { dataType?: CellDataType; align?: 'right' } {
  const types = Array.isArray(ag.type) ? ag.type : ag.type ? [ag.type] : [];
  let dataType: CellDataType | undefined;
  if (typeof ag.cellDataType === 'string') dataType = AG_TYPE_MAP[ag.cellDataType];
  if (!dataType && types.includes('numericColumn')) dataType = 'number';
  const align = types.includes('numericColumn') || types.includes('rightAligned') ? ('right' as const) : undefined;
  return { dataType, align };
}

function convertAgColumn<T>(
  ag: AgGridColDefLike,
  idx: number,
  groupHeader: string | undefined,
  defaults: AgGridColDefLike
): ColumnDef<T> {
  const merged: AgGridColDefLike = { ...defaults, ...ag };
  const key = merged.colId ?? merged.field ?? `col_${idx}`;
  const pinned: PinPosition =
    merged.pinned === 'left' || merged.pinned === true ? 'left' : merged.pinned === 'right' ? 'right' : null;
  const { dataType, align } = agDataType(merged);

  let aggFunc: AggregationFnName | CustomAggregationFn<T> | undefined;
  if (typeof merged.aggFunc === 'function') {
    const fn = merged.aggFunc;
    aggFunc = (values) => fn({ values });
  } else if (typeof merged.aggFunc === 'string' && AGG_NAMES.has(merged.aggFunc)) {
    aggFunc = merged.aggFunc as AggregationFnName;
  }

  const nodeOf = (row: GridRow<T>): AgGridNodeLike => ({ data: row.data, id: String(row.id) });
  const out: ColumnDef<T> = {
    key,
    field: (merged.field ?? key) as keyof T & string,
    title: merged.headerName ?? merged.field ?? key,
    width: merged.width,
    minWidth: merged.minWidth,
    maxWidth: merged.maxWidth,
    flex: merged.flex,
    pinned,
    hidden: merged.hide ?? false,
    sortable: merged.sortable ?? true,
    filterable: Boolean(merged.filter ?? true),
    editable: merged.editable ?? false,
    resizable: merged.resizable ?? true,
    aggFunc,
    valueFormatter: merged.valueFormatter
      ? (value, row) => String(merged.valueFormatter!({ value, data: row.data, node: nodeOf(row) }))
      : undefined,
    valueGetter: merged.valueGetter
      ? (row) => merged.valueGetter!({ data: row.data, node: nodeOf(row) })
      : undefined,
  };
  if (dataType) out.dataType = dataType;
  if (align) out.align = align;
  if (groupHeader) out.groupHeader = groupHeader;
  if (merged.headerTooltip) out.description = merged.headerTooltip;
  if (merged.suppressMovable) out.reorderable = false;
  if (merged.comparator) {
    const cmp = merged.comparator;
    out.comparator = (a, b, rowA, rowB) => cmp(a, b, nodeOf(rowA), nodeOf(rowB));
  }
  return out;
}

/**
 * Converts AG Grid column definitions. Column groups (`children`) are flattened and
 * each child gets the group's headerName as `groupHeader` (nested groups are joined with " / ").
 * `defaultColDef` values are applied underneath each column's own settings.
 */
export function fromAgGridColumns<T = Record<string, unknown>>(
  colDefs: AgGridColDefLike[],
  defaultColDef: AgGridColDefLike = {}
): ColumnDef<T>[] {
  const out: ColumnDef<T>[] = [];
  const walk = (defs: AgGridColDefLike[], group: string | undefined) => {
    for (const ag of defs) {
      if (ag.children) {
        const name = ag.headerName ? (group ? `${group} / ${ag.headerName}` : ag.headerName) : group;
        walk(ag.children, name);
      } else {
        out.push(convertAgColumn<T>(ag, out.length, group, defaultColDef));
      }
    }
  };
  walk(colDefs, undefined);
  return out;
}

export function fromAgGridOptions<T = Record<string, unknown>>(agOptions: {
  columnDefs: AgGridColDefLike[];
  defaultColDef?: AgGridColDefLike;
  rowData?: T[];
  getRowId?: (params: { data: T }) => string;
  pagination?: boolean;
  paginationPageSize?: number;
  rowHeight?: number;
}): GridOptions<T> {
  const getRowId = agOptions.getRowId;
  return {
    columns: fromAgGridColumns<T>(agOptions.columnDefs, agOptions.defaultColDef),
    rows: agOptions.rowData ?? [],
    defaultRowHeight: agOptions.rowHeight,
    getRowId: getRowId ? (data): RowId => getRowId({ data }) : undefined,
    pagination: agOptions.pagination
      ? { enabled: true, pageSize: agOptions.paginationPageSize ?? 50, pageIndex: 0 }
      : undefined,
  };
}

// ==================== ACE GRID MIGRATION ADAPTER ====================

export interface AceGridColumnLike {
  key: string;
  title?: string;
  width?: number;
  editable?: boolean;
  sortable?: boolean;
  filterable?: boolean;
  pinned?: 'left' | 'right' | null;
  hidden?: boolean;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  dataType?: CellDataType;
  groupHeader?: string;
}

export function fromAceGridColumns<T = Record<string, unknown>>(
  columns: AceGridColumnLike[]
): ColumnDef<T>[] {
  return columns.map((c) => ({
    key: c.key,
    field: c.key as keyof T & string,
    title: c.title ?? c.key,
    width: c.width,
    minWidth: c.minWidth,
    maxWidth: c.maxWidth,
    flex: c.flex,
    dataType: c.dataType,
    groupHeader: c.groupHeader,
    editable: c.editable ?? false,
    sortable: c.sortable ?? true,
    filterable: c.filterable ?? true,
    pinned: c.pinned ?? null,
    hidden: c.hidden ?? false,
    align: c.align,
  }));
}

export function fromAceGridOptions<T = Record<string, unknown>>(aceOptions: {
  columns: AceGridColumnLike[];
  rows?: T[];
  pageSize?: number;
}): GridOptions<T> {
  return {
    columns: fromAceGridColumns<T>(aceOptions.columns),
    rows: aceOptions.rows ?? [],
    pagination: aceOptions.pageSize
      ? { enabled: true, pageSize: aceOptions.pageSize, pageIndex: 0 }
      : undefined,
  };
}

// ==================== MUI DATA GRID MIGRATION ADAPTER ====================

export interface MuiGridColDefLike {
  field: string;
  headerName?: string;
  description?: string;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  flex?: number;
  sortable?: boolean;
  filterable?: boolean;
  editable?: boolean;
  resizable?: boolean;
  type?: 'string' | 'number' | 'date' | 'dateTime' | 'boolean' | 'singleSelect';
  align?: 'left' | 'center' | 'right';
  /** Deprecated in MUI v6+, replaced by `columnVisibilityModel`; both are honoured. */
  hide?: boolean;
  valueOptions?: Array<string | number | { value: string | number; label: string }>;
  /** MUI v6/v7 signature: (value, row, column). */
  valueGetter?: (value: unknown, row: unknown) => unknown;
  /** MUI v6/v7 signature: (value, row, column). */
  valueFormatter?: (value: unknown, row: unknown) => string;
  sortComparator?: (a: unknown, b: unknown) => number;
}

export interface MuiConversionOptions {
  /** MUI `columnVisibilityModel`: `false` hides a column. */
  columnVisibilityModel?: Record<string, boolean>;
  /** MUI `pinnedColumns`. */
  pinnedColumns?: { left?: string[]; right?: string[] };
}

export function fromMuiDataGridColumns<T = Record<string, unknown>>(
  columns: MuiGridColDefLike[],
  options: MuiConversionOptions = {}
): ColumnDef<T>[] {
  const dataTypeMap: Record<string, CellDataType> = {
    string: 'text',
    number: 'number',
    date: 'date',
    dateTime: 'date',
    boolean: 'boolean',
    singleSelect: 'select',
  };
  const visibility = options.columnVisibilityModel ?? {};
  const left = new Set(options.pinnedColumns?.left ?? []);
  const right = new Set(options.pinnedColumns?.right ?? []);

  return columns.map((m) => {
    const def: ColumnDef<T> = {
      key: m.field,
      field: m.field as keyof T & string,
      title: m.headerName ?? m.field,
      width: m.width,
      minWidth: m.minWidth,
      maxWidth: m.maxWidth,
      flex: m.flex,
      pinned: left.has(m.field) ? 'left' : right.has(m.field) ? 'right' : null,
      sortable: m.sortable ?? true,
      filterable: m.filterable ?? true,
      editable: m.editable ?? false,
      resizable: m.resizable ?? true,
      dataType: m.type ? dataTypeMap[m.type] ?? 'text' : 'text',
      align: m.align ?? (m.type === 'number' ? 'right' : undefined),
      hidden: visibility[m.field] === false || (m.hide ?? false),
    };
    if (m.description) def.description = m.description;
    if (m.valueOptions) {
      def.options = m.valueOptions.map(
        (o): SelectOption => (typeof o === 'object' ? { value: o.value, label: o.label } : { value: o, label: String(o) })
      );
    }
    if (m.valueGetter) {
      const g = m.valueGetter;
      def.valueGetter = (row) => g((row.data as Record<string, unknown>)[m.field], row.data);
    }
    if (m.valueFormatter) {
      const f = m.valueFormatter;
      def.valueFormatter = (value, row) => String(f(value, row.data));
    }
    if (m.sortComparator) def.comparator = (a, b) => m.sortComparator!(a, b);
    return def;
  });
}
