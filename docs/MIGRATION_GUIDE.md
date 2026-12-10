# Migrating from AG Grid or MUI DataGrid

Core ships converters that turn AG Grid and MUI DataGrid column definitions into Cobalt Grid columns. They cover the column shape, which is the largest part of most migrations. Grid-level options, renderers and events you move by hand, and the tables below show where each one goes.

This page describes only what the converters in `packages/core/src/migrations.ts` do. It makes no comparison of products beyond that. For a feature-by-feature comparison, see the [feature matrix](FEATURE_MATRIX.md). For licensing, see the [README](../README.md#how-it-compares-on-licensing).

Related pages: [API reference](API.md), [Getting started](GETTING_STARTED.md), [Feature matrix](FEATURE_MATRIX.md).

## Contents

1. [Approach](#approach)
2. [From AG Grid](#from-ag-grid)
3. [From MUI DataGrid](#from-mui-datagrid)
4. [Concept mapping](#concept-mapping)
5. [What has no equivalent](#what-has-no-equivalent)

## Approach

1. Convert the columns with a converter and render them in `<CobaltGrid />`.
2. Move the grid-level options: row data, ids, pagination, selection, grouping.
3. Replace renderers, editors and event handlers by hand.
4. Check the [limits](#what-has-no-equivalent), especially if you use column groups, wrapped text or custom filters.

The converters are plain functions. They run at build time or at runtime, they have no side effects, and their output is a normal `ColumnDef[]`, so you can keep them while you port and then paste the result into your code.

## From AG Grid

```tsx
import { CobaltGrid } from '@cobalt-grid/react';
import { fromAgGridOptions, type AgGridColDefLike } from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

interface Trade { id: string; symbol: string; qty: number; price: number }

const columnDefs: AgGridColDefLike[] = [
  { field: 'symbol', headerName: 'Symbol', pinned: 'left', width: 120 },
  {
    headerName: 'Position',
    children: [
      { field: 'qty', headerName: 'Qty', type: 'numericColumn', editable: true },
      { field: 'price', headerName: 'Price', cellDataType: 'number' },
    ],
  },
];

const options = fromAgGridOptions<Trade>({
  columnDefs,
  defaultColDef: { sortable: true, resizable: true },
  rowData: [{ id: 'T1', symbol: 'AAPL', qty: 100, price: 189.2 }],
  getRowId: ({ data }) => data.id,
  pagination: true,
  paginationPageSize: 100,
  rowHeight: 40,
});

export function Trades() {
  return (
    <CobaltGrid<Trade>
      columns={options.columns}
      rows={options.rows}
      getRowId={options.getRowId}
      pagination={options.pagination}
      rowHeight={options.defaultRowHeight}
      height={400}
    />
  );
}
```

`fromAgGridColumns(colDefs, defaultColDef?)` converts columns alone. `fromAgGridOptions(agOptions)` also builds the rest of a `GridOptions` object.

### Column fields

Values in `defaultColDef` apply underneath each column's own settings.

| AG Grid | Cobalt Grid | Notes |
| --- | --- | --- |
| `colId`, `field` | `key` | `key` is `colId`, else `field`, else `col_<index>`. |
| `field` | `field` | `field` if set, else the key. |
| `headerName` | `title` | Falls back to `field`, then the key. |
| `headerTooltip` | `description` | |
| `width`, `minWidth`, `maxWidth`, `flex` | same names | |
| `pinned` | `pinned` | `'left'` and `true` become `'left'`. `'right'` stays. Anything else is `null`. |
| `hide` | `hidden` | Default `false`. |
| `sortable` | `sortable` | Default `true`. |
| `filter` | `filterable` | Any truthy value, including a filter name such as `'agNumberColumnFilter'`, gives `true`. The filter type is not carried over, so Cobalt chooses it from `dataType`. Only `filter: false` turns filtering off. |
| `editable` | `editable` | Boolean only. Default `false`. |
| `resizable` | `resizable` | Default `true`. |
| `suppressMovable` | `reorderable: false` | |
| `type` | `dataType`, `align` | The type `'numericColumn'` gives `dataType: 'number'` and right alignment. `'rightAligned'` gives right alignment. Arrays of types work. |
| `cellDataType` | `dataType` | String values only: `number` to `number`; `text` and `string` to `text`; `date` and `dateString` to `date`; `boolean` to `boolean`; `object` to `text`. Other values are ignored. A mapped `cellDataType` wins over `type`. |
| `aggFunc` | `aggFunc` | Names `sum`, `avg`, `min`, `max`, `count`, `first`, `last` and `distinctCount` pass through. Other strings are dropped. A function receives `{ values }`. |
| `valueFormatter` | `valueFormatter` | Called with `{ value, data, node }`. `node` has only `data` and `id`. The result is wrapped in `String()`. |
| `valueGetter` | `valueGetter` | Called with `{ data, node }`. |
| `comparator` | `comparator` | Called with `(a, b, nodeA, nodeB)`. |
| `children` | `groupHeader` | Column groups are flattened. Each child gets its group's `headerName` as `groupHeader`. Nested groups join their names with ` / ` into one string, so Cobalt shows one band row. |

### Option fields (`fromAgGridOptions`)

| AG Grid | Cobalt Grid | Notes |
| --- | --- | --- |
| `columnDefs`, `defaultColDef` | `columns` | As above. |
| `rowData` | `rows` | Empty array when absent. |
| `getRowId` | `getRowId` | Called with `{ data }`. Other parameters, such as `api`, are not supplied. |
| `pagination`, `paginationPageSize` | `pagination` | When `pagination` is true: `{ enabled: true, pageSize: paginationPageSize ?? 50, pageIndex: 0 }`. Otherwise `undefined`. |
| `rowHeight` | `defaultRowHeight` | Pass it on to the component as `rowHeight`. |

### Not converted

Any AG Grid property that is not in the two tables is ignored. That includes, for example, `rowGroup`, `pivot`, `cellRenderer`, `cellEditor`, `cellClass`, `cellStyle`, `valueSetter`, `valueParser`, `filterParams`, `sort`, `checkboxSelection`, `rowDrag`, `autoHeight`, `wrapText`, `colSpan` and `columnGroupShow`, and every grid-level option other than the five above. Port those by hand with the next table.

## From MUI DataGrid

```tsx
import { CobaltGrid } from '@cobalt-grid/react';
import { fromMuiDataGridColumns, type MuiGridColDefLike } from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

interface Ticket { id: number; title: string; status: string; hours: number }

const muiColumns: MuiGridColDefLike[] = [
  { field: 'title', headerName: 'Title', flex: 1, editable: true },
  {
    field: 'status',
    headerName: 'Status',
    type: 'singleSelect',
    valueOptions: ['Open', 'Closed', { value: 'hold', label: 'On hold' }],
    editable: true,
  },
  {
    field: 'hours',
    headerName: 'Hours',
    type: 'number',
    valueFormatter: (value) => `${Number(value).toFixed(1)} h`,
  },
];

const columns = fromMuiDataGridColumns<Ticket>(muiColumns, {
  columnVisibilityModel: { hours: true },
  pinnedColumns: { left: ['title'] },
});

const rows: Ticket[] = [{ id: 1, title: 'Fix login', status: 'Open', hours: 2.5 }];

export function Tickets() {
  return <CobaltGrid<Ticket> rows={rows} columns={columns} height={300} />;
}
```

`fromMuiDataGridColumns(columns, options?)` returns columns only. MUI's row and model props have no converter.

### Column fields

| MUI DataGrid | Cobalt Grid | Notes |
| --- | --- | --- |
| `field` | `key`, `field` | Both are set to `field`. |
| `headerName` | `title` | Falls back to `field`. |
| `description` | `description` | Only when set. |
| `width`, `minWidth`, `maxWidth`, `flex` | same names | |
| `sortable`, `filterable`, `resizable` | same names | Defaults `true`. |
| `editable` | `editable` | Default `false`. |
| `type` | `dataType` | `string` to `text`; `number` to `number`; `date` and `dateTime` to `date` (the time of day is not carried); `boolean` to `boolean`; `singleSelect` to `select`. No `type` gives `text`. |
| `align` | `align` | For `type: 'number'` with no `align`, right. |
| `hide` | `hidden` | Hidden when `hide` is true, or when `columnVisibilityModel[field]` is `false`. |
| `valueOptions` | `options` | A string or number becomes `{ value, label: String(value) }`. An object keeps its `value` and `label`. |
| `valueGetter` | `valueGetter` | The v6 and v7 signature `(value, row)`. `value` is `row.data[field]`. A v5 `(params)` function needs rewriting. |
| `valueFormatter` | `valueFormatter` | The same signature. The result is wrapped in `String()`. |
| `sortComparator` | `comparator` | Called with `(a, b)`. The row arguments are not passed on. |

The options object takes `columnVisibilityModel` (`Record<string, boolean>`, `false` hides) and `pinnedColumns` (`{ left?: string[]; right?: string[] }`).

### Not converted

Everything else on a column, such as `renderCell`, `renderEditCell`, `renderHeader`, `valueParser`, `cellClassName`, `headerClassName`, `colSpan`, `groupable`, `hideable`, `disableColumnMenu` and `type: 'actions'`, is ignored. So are the grid's `rows`, `getRowId`, models and slots.

## Concept mapping

### AG Grid

| AG Grid | Cobalt Grid |
| --- | --- |
| `columnDefs` | `columns` |
| `rowData` | `rows` |
| `defaultColDef` | Spread a shared object into each column, or pass it to the converter. |
| `field` | `key` and `field` |
| `headerName` | `title` |
| `valueGetter({ data })` | `valueGetter(row)`, with the record at `row.data` |
| `valueFormatter({ value })` | `valueFormatter(value, row, column)` |
| `valueSetter` | `valueSetter(row, value)`, which returns the new record |
| `valueParser` | None. Typed text is converted by `dataType`. Use `valueSetter` for custom parsing. |
| `cellRenderer` | `cellRenderer(params)` on the column, or `renderCell` for every column |
| `cellEditor` | `cellEditor(params)`. You call `params.commit(value, move?)` or `params.cancel()`. |
| `cellClass`, `cellStyle` | `cellClass`, `cellStyle`, each a function of `(value, row)` |
| `headerClass` | `headerClass` (a string) |
| `tooltipValueGetter` | `tooltip(value, row)` |
| `rowGroup` | `grouping={{ columns: [...] }}`. Change later with `engine.setGrouping`. |
| `aggFunc` | `aggFunc` |
| `pivot`, pivot mode | `pivot={{ enabled, rowGroupColumns, pivotColumns, valueColumns }}`. Change later with `engine.setPivot`. |
| `pinned` | `pinned` |
| `hide` | `hidden` |
| `checkboxSelection`, `rowSelection` | `enableRowSelection`. Selecting a row is by checkbox or Space, not by clicking the row. |
| `rowDragManaged` | `enableRowDrag` |
| `getRowId` | `getRowId(data, index)` |
| `pagination`, `paginationPageSize` | `pagination={{ enabled: true, pageSize }}` |
| `pinnedTopRowData`, `pinnedBottomRowData` | `pinnedTopRows`, `pinnedBottomRows` |
| `treeData`, `getDataPath` | `treeData={{ enabled: true, getDataPath }}` |
| `masterDetail`, `detailCellRenderer` | `masterDetail`, `renderDetailRow` |
| `rowModelType: 'serverSide'`, `serverSideDatasource` | `serverSide` with a `ServerDataSource`. `getRows(request)` returns `{ rows, totalRows }`. |
| `rowHeight` | `rowHeight`. A row can also carry its own `height`. |
| `floatingFilter` | `showFloatingFilters` for the whole grid |
| `quickFilterText` | `quickSearch` initially, `engine.setQuickSearch` later |
| `localeText` | `localeText`. The keys are different. See [localeText keys](API.md#localetext-keys). |
| `getContextMenuItems` | `getContextMenuItems`. Your entries are appended to the built-in menu. |
| `statusBar` | `showStatusBar`. The content is fixed. |
| `onGridReady({ api })` | `onGridReady(api)`, or `apiRef` |
| `onCellValueChanged` | `onCellValueChanged(changes, source)`, with an array of `{ rowId, colKey, before, after }` |
| `onSelectionChanged` | `onSelectionChanged(selectedRowIds)` |
| `onRowClicked`, `onRowDoubleClicked` | `onRowClicked(row, rowIndex)`, `onRowDoubleClicked(row, rowIndex)` |
| `api.applyTransaction` | `api.engine.applyTransaction`. Fields `add`, `update`, `remove`, `addIndex`, plus `merge`. |
| `api.getSelectedRows` | `api.state.selectedRowIds`, with `api.engine.getRowById` |
| `api.exportDataAsCsv`, Excel export | `api.exportAs('csv' \| 'xlsx' \| 'json' \| 'pdf')`, or the `exportTo...` functions in core |
| `api.autoSizeColumns` | `api.autoSizeColumns(keys?)` |
| `api.ensureIndexVisible` | `api.scrollToRow(index)` |
| Setting rows, sort, filters, column visibility and pinning through the API | `api.engine.setRows`, `setSortModel`, `setFilters`, `setColumnHidden`, `setColumnPinned`. Read the current values from `api.state`. |
| Theme classes such as `ag-theme-*` | The `theme` prop. See [Theming](THEMING.md). |

### MUI DataGrid

| MUI DataGrid | Cobalt Grid |
| --- | --- |
| `rows` | `rows`. Rows need an `id` property, or pass `getRowId`. |
| `columns` | `columns` |
| `field` | `key` and `field` |
| `headerName` | `title` |
| `type` | `dataType` |
| `valueGetter(value, row)` | `valueGetter(row)`, with the record at `row.data` |
| `valueFormatter(value, row)` | `valueFormatter(value, row, column)` |
| `renderCell(params)` | `cellRenderer(params)`. The params are `value`, `formattedValue`, `row`, `column`, `rowIndex`, `colIndex`. |
| `renderEditCell(params)` | `cellEditor(params)` |
| `renderHeader` | `headerRenderer(column)` |
| `sortModel` | `sortModel`, as `{ colKey, direction }` items |
| `filterModel` | `filters`, as `{ colKey, operator, value }` items. The operator names differ. See [Filtering](GETTING_STARTED.md#filtering). |
| `paginationModel` | `pagination={{ enabled: true, pageIndex, pageSize }}`. Only an initial value. |
| `checkboxSelection` | `enableRowSelection` |
| `rowSelectionModel` | `onSelectionChanged(ids)` to read it, `engine.setSelectedRowIds(ids)` to set it |
| `processRowUpdate`, `onCellEditStop` | `onCellValueChanged(changes, source)` |
| `columnVisibilityModel`, `hide` | `hidden`, or `engine.setColumnHidden` |
| `pinnedColumns` | `pinned` on each column |
| `columnGroupingModel` | `groupHeader` on each column |
| `loading` | `loading` |
| `hideFooter` | `showStatusBar={false}` |
| `slots.toolbar` | `showToolbar`, and `toolbarExtras` for extra controls |
| `localeText` | `localeText`. The keys are different. |
| `density` | `rowHeight`, or the `compact-terminal` theme |
| `apiRef` | `apiRef` |
| `sx`, theme provider | The `theme` prop and `--cg-*` variables. See [Theming](THEMING.md). |

### Differences that surprise people

- **Edits stay in the grid.** The grid keeps its own copy of the rows. An edit does not change your `rows` array. Mirror edits in `onCellValueChanged` if you need them elsewhere.
- **Options are read once.** `grouping`, `pivot`, `sortModel`, `filters`, `pagination`, `treeData` and `masterDetail` set only the starting state. Change them later through `api.engine`.
- **Keep arrays stable.** Memoise `columns` and keep `rows` in state. A new array identity reloads that data.
- **Row ids.** A record without an `id` gets an id from its position, `row-<index>`. Give records ids, or supply `getRowId`.
- **Formulas are on.** A string cell value that starts with `=` is evaluated. If your data can contain such strings, set `enableFormulas={false}` or sanitise it.

## What has no equivalent

These are gaps in Cobalt Grid compared with what a migration might use. Each is true of the source as it stands.

- **Nested column groups.** `groupHeader` is one string per column, so there is one band row. Nested groups are joined into one name. There is no per-child open or closed state. A band collapses to its first column.
- **Wrapped text and auto row height.** Cells are one line and clip with an ellipsis. Row height is fixed, or set per row through `GridRow.height`. There is no height callback.
- **Custom filter components and filter parameters.** The filter UI is built in. Choose its kind with `filterType`. Compound filters work through the engine but have no interface.
- **Custom tooltips.** `tooltip` returns text for the native `title` attribute.
- **Side bar and tool panels.** The toolbar has a columns panel, and the column menu has filter and column tabs. There is no tool panel for grouping, pivoting or values.
- **Full-row editing.** Editing is per cell.
- **Server-side grouping, pivot, tree data and edits.** The server-side row model is flat and read-only. See [Getting started](GETTING_STARTED.md#the-server-side-row-model).
- **An unknown total.** Server-side mode needs `totalRows` in every response.
- **Undo for row operations.** Undo and redo cover cell edits, paste, fill and clear. Adds, removes and transactions are not recorded.
- **Per-cell styles in exports.** XLSX export writes number formats, a styled header, widths and outline levels. It does not write cell colours or fonts from `cellStyle` or `cellClass`.
- **Several chart series.** "Chart selection" draws one value column against one label column, up to 24 points.
- **Removing built-in menu items.** `getContextMenuItems` only adds entries.
- **Keyboard-operable headers.** Sorting, the column menu and resizing are pointer only. See [Keyboard and mouse](KEYBOARD.md#what-the-keyboard-cannot-do).
- **Right-to-left layout.**
- **Formulas that reference stable cells.** References are positional. See [Formulas](GETTING_STARTED.md#formulas).
- **Typed dot-path fields.** `field` is typed `keyof T & string`, so a nested path needs a cast, and edits to a nested field need a `valueSetter`.
