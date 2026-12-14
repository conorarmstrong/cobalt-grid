# @cobalt-grid/angular

An Angular standalone component for the `<cobalt-grid>` custom element from [Cobalt Grid](../../README.md). It gives you typed inputs, an output for every event, `[(rows)]`, templates for cells and a safe server-side render.

```sh
npm install @cobalt-grid/angular @cobalt-grid/core @cobalt-grid/web-components
```

It needs Angular 17 or later. The package is built in Ivy partial mode, so it works with the AOT compiler.

```ts
import { Component } from '@angular/core';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { CobaltGridComponent } from '@cobalt-grid/angular';

@Component({
  selector: 'app-orders',
  standalone: true,
  imports: [CobaltGridComponent],
  template: `
    <cobalt-grid-ng
      #grid
      theme="alpine"
      height="420px"
      editable
      [columns]="columns"
      [(rows)]="rows"
      (cobaltCellEdit)="log($event)"
    />
    <button (click)="grid.exportCSV()">Export</button>
  `,
})
export class OrdersComponent {
  columns: ColumnDef<Record<string, unknown>>[] = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' },
  ];
  rows: Array<Record<string, unknown> | GridRow<Record<string, unknown>>> = [
    { id: 1, name: 'Widgets', qty: 4 },
    { id: 2, name: 'Gadgets', qty: 9 },
  ];

  log(detail: unknown) {
    console.log(detail);
  }
}
```

## Inputs

`rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `rowSelection`, `contextMenu`, `formulaBar`, `exportMenu`, `undoButtons`, `noFillHandle`, `groupPanel`, `floatingFilters`, `undoColumnChanges`, `highlightHoveredColumn`, `autoHeight`, `userColumns`, `columnEvents`, `columnResizeMode`, `columnDragImage`, `hideHeader`, `rowHeight`, `locale`, `currency`, `dir`, `nonce`, `localeText`, `autoMergeColumns`, `serverSide`, `masterDetail` and `rowOptions` and `contextMenuItems`. They map to the element's attributes and properties, as described for [the element](../../docs/API.md#the-custom-element). Boolean inputs are flags and take the plain attribute form: `editable` and `[editable]="true"` both work. `pageSize`, `rowHeight` and `zoom` take numbers or numeric strings. `contextMenuItems` is a function that gets the cell and the default entries and returns the whole list.
`rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `rowSelection`, `contextMenu`, `formulaBar`, `exportMenu`, `undoButtons`, `noFillHandle`, `groupPanel`, `floatingFilters`, `hideHeader`, `readOnly`, `rowResize`, `rowHeight`, `locale`, `currency`, `dir`, `nonce`, `localeText`, `autoMergeColumns`, `serverSide`, `masterDetail` and `contextMenuItems`. They map to the element's attributes and properties, as described for [the element](../../docs/API.md#the-custom-element). Boolean inputs are flags and take the plain attribute form: `editable` and `[editable]="true"` both work. `pageSize`, `rowHeight` and `zoom` take numbers or numeric strings. `contextMenuItems` is a function that gets the cell and the default entries and returns the whole list.

## Outputs

Every `cobalt-*` event is an output named `cobalt` plus the event name in camel case: `cobaltCellEdit`, `cobaltSortChange`, `cobaltRowClick`, `cobaltFilterChange`, `cobaltRowsChanged`, `cobaltExport`, `cobaltZoomChange`, `cobaltPaste`, `cobaltCellsChanged`, `cobaltRowSelectionChange`, `cobaltSelectionChange`, `cobaltPageChange`, `cobaltColumnChange`, `cobaltColumnFilterChange`, `cobaltGroupOpen`, `cobaltGroupClose`, `cobaltCellClick`, `cobaltRowDblclick`, `cobaltCopy`, `cobaltCut`, `cobaltScroll`, `cobaltLoad`, `cobaltLoadError`, `cobaltMenuOpen`, `cobaltMenuClose`, `cobaltColumnRenamed`, `cobaltColumnsEdited`, `cobaltColumnDragOutside`, `cobaltFilterOpened`, `cobaltFilterClosed`, `cobaltRowsMoved`, `cobaltRowsDragEnd` and `cobaltSavedFiltersChange`. Each emits the event `detail`, not the `CustomEvent`. `rowsChange` is the output behind `[(rows)]`. The detail types are exported:

| Event | Detail type | Fields |
| --- | --- | --- |
| `cobalt-cell-edit` | `CellEditDetail` | `rowId`, `colKey`, `value` |
| `cobalt-sort-change` | `SortChangeDetail` | `sortModel` |
| `cobalt-row-click` | `RowClickDetail<T>` | `rowId`, `row` |
| `cobalt-filter-change` | `FilterChangeDetail` | `quickSearch`, `filters` |
| `cobalt-zoom-change` | `ZoomChangeDetail` | `zoom` |
| `cobalt-export` | `ExportDetail` | `format` (`'csv'`, `'json'`, `'xlsx'` or `'pdf'`), then `content` for CSV and JSON or `byteLength` for the binary formats |
| `cobalt-paste` | `PasteResult` | `applied`, `skipped`, `unparsed` |
| `cobalt-cells-changed` | `CellsChangedDetail` | `changes`, `source` |
| `cobalt-row-selection-change` | `RowSelectionChangeDetail` | `selectedRowIds` |
| `cobalt-selection-change` | `SelectionChangeDetail` | `activeCell`, `ranges` |
| `cobalt-page-change` | `PageChangeDetail` | `pageIndex`, `pageSize`, `pageCount` |
| `cobalt-column-change` | `ColumnChangeDetail` | `change` (`'width'`, `'pin'`, `'visibility'` or `'order'`), `colKey` |
| `cobalt-column-filter-change` | `ColumnFilterChangeDetail` | `colKey`, `filter` (null when removed) |
| `cobalt-group-open`, `cobalt-group-close` | `GroupToggleDetail` | `groupKey`, `level` |
| `cobalt-cell-click` | `CellClickDetail` | `rowId`, `rowIndex`, `colKey`, `colIndex`, `value` |
| `cobalt-row-dblclick` | `RowDblClickDetail<T>` | `rowId`, `row`, `rowIndex` |
| `cobalt-copy`, `cobalt-cut` | `ClipboardDetail` | `text`, `rows`, `columns` |
| `cobalt-scroll` | `ScrollDetail` | `scrollTop`, `scrollLeft` |
| `cobalt-load` | `LoadDetail` | `url`, `rowCount` |
| `cobalt-load-error` | `LoadErrorDetail` | `url`, `error`, `message` |
| `cobalt-menu-open` | `MenuOpenDetail` | `menu`, then `rowIndex` and `colIndex` or `colKey` |
| `cobalt-menu-close` | none | an empty object |
| `cobalt-filter-opened`, `cobalt-filter-closed` | `FilterBoxDetail` | `colKey` |
| `cobalt-rows-moved` | `RowsMovedDetail` | `rowIds`, `targetRowId`, `position` |
| `cobalt-rows-drag-end` | `RowsDragEndDetail` | `rows`, `dropEffect` |
| `cobalt-saved-filters-change` | `SavedFiltersChangeDetail` | `list` |
| `cobalt-column-renamed` | `ColumnRenamedDetail` | `colKey`, `title`, `previousTitle` |
| `cobalt-columns-edited` | `ColumnsEditedDetail` | `kind`, `colKey`, then `copyOf` for a duplicate |
| `cobalt-column-drag-outside` | `ColumnDragOutsideDetail` | `colKey`, `clientX`, `clientY` |


## Templates

`cellTemplates` is an object of templates by column key. Each draws that column's cells. `detailTemplate` is the template for the panel of an expanded master-detail row, and it turns master-detail on. The component creates an embedded view in each cell, updates it when the cell shows new data and destroys it when the cell is recycled, so the template keeps your component's injector. `CellContext` has `$implicit` (the value), `row` (the row's data) and `params` (the whole `CellRendererParams`). `DetailContext` has `$implicit` (the row's data) and `gridRow` (the `GridRow`).

```html
<ng-template #status let-value let-row="row"><strong>{{ value }}</strong> {{ row.title }}</ng-template>
<ng-template #more let-row><p>{{ row.title }}</p></ng-template>
<cobalt-grid-ng [columns]="columns" [rows]="rows" [cellTemplates]="{ status: status }" [detailTemplate]="more" />
```

Pass `cellTemplates` as a stable object. A new object on every change detection would set the columns again each time.

## [(rows)]

`[(rows)]` updates after a cell edit, a paste, a clear, a fill, an undo or a row change. The rows it gives you are `GridRow` objects with an `id` and a `data` field, and the grid accepts them back unchanged. The rows you just passed in are not sent back out.

## Server-side rendering

The element module is imported with a dynamic `import()` after the view is created, and only when the platform is a browser. The server renders an empty `<cobalt-grid>` tag.

## Methods

Take the component with a template reference or `@ViewChild`. `element` is the raw `<cobalt-grid>` element, or null on the server and before the view is ready. The component also has `selectedRowIds`, `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `loadFromUrl`, `hydrateFromHtmlTable`, `undo` and `redo`. The four export methods take the same optional options object as the element. `exportXLSX` and `exportPDF` return promises. They throw before the grid is ready.

The older [Angular guide](../../docs/guides/angular.md) has a copyable component with fewer inputs, for apps that cannot take the package.

See also [Getting started](../../docs/GETTING_STARTED.md) and the [API reference](../../docs/API.md#framework-packages).

MIT licensed.
