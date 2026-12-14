# @cobalt-grid/lit

Helpers for using the `<cobalt-grid>` custom element from [Cobalt Grid](../../README.md) in Lit. The element is already a custom element, so a Lit template can use it as it is. This package adds typed events, a typed tag name, a safe loader for server rendering, and Lit templates for cells.

```sh
npm install @cobalt-grid/lit @cobalt-grid/core @cobalt-grid/web-components
```

It needs Lit 3. There is no wrapper component: Lit binds properties with `.name=${}` and listens with `@event=${}`, which is all the element needs.

```ts
import { LitElement, html } from 'lit';
import { defineCobaltGrid, litCell, type CobaltGridEvent } from '@cobalt-grid/lit';

class OrdersView extends LitElement {
  columns = [
    { key: 'name', title: 'Name', ...litCell(({ value }) => html`<b>${value}</b>`) },
    { key: 'qty', title: 'Qty', dataType: 'number' as const },
  ];
  rows = [
    { id: 1, name: 'Widgets', qty: 4 },
    { id: 2, name: 'Gadgets', qty: 9 },
  ];

  connectedCallback() {
    super.connectedCallback();
    void defineCobaltGrid();
  }

  render() {
    return html`<cobalt-grid
      theme="alpine"
      height="420px"
      editable
      .columns=${this.columns}
      .rows=${this.rows}
      @cobalt-cell-edit=${(e: CobaltGridEvent<'cobalt-cell-edit'>) => console.log(e.detail)}
    ></cobalt-grid>`;
  }
}
customElements.define('orders-view', OrdersView);
```

## What it gives you

`defineCobaltGrid()` loads and registers the element, and resolves when it is ready. The element module extends `HTMLElement` when it loads, so call it from `connectedCallback` or `firstUpdated`, which only run in a browser. Without server rendering, `import '@cobalt-grid/web-components'` does the same.

Importing the package also types `document.createElement('cobalt-grid')`, `querySelector('cobalt-grid')` and `addEventListener('cobalt-cell-edit', ...)`. `CobaltGridEvent<K>` is `CustomEvent` with the detail of the event `K`, and `CobaltGridEventDetails` maps each event name to its detail type.

`litCell(draw)` returns `mountCell` and `unmountCell` for a column. `draw` gets the `CellRendererParams` and returns a Lit template, which is drawn into the cell, drawn again when the cell shows new data, and cleared when the cell is recycled. `litDetail(draw)` does the same for the panel of an expanded master-detail row. Assign it to the element's `renderDetailRow`, which turns master-detail on.

## Events

Every `cobalt-*` event the element fires is typed, including `cobalt-import`, `cobalt-refresh`, `cobalt-swipe-action`, `cobalt-cell-notes-change`, `cobalt-merge-change`, `cobalt-chart-change`, `cobalt-pivot-drill-down`, `cobalt-pivot-tree-map-click`, `cobalt-property-change`, `cobalt-row-resized` and `cobalt-pinned-area-change`. The detail types are exported:

| Event | Detail type | Fields |
| --- | --- | --- |
| `cobalt-cell-edit` | `CellEditDetail` | `rowId`, `colKey`, `value` |
| `cobalt-sort-change` | `SortChangeDetail` | `sortModel` |
| `cobalt-row-click` | `RowClickDetail<T>` | `rowId`, `row`, `rowIndex` |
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
| `cobalt-filter-opened`, `cobalt-filter-closed` | `FilterBoxDetail` | `colKey` |
| `cobalt-rows-moved` | `RowsMovedDetail` | `rowIds`, `targetRowId`, `position` |
| `cobalt-rows-drag-end` | `RowsDragEndDetail` | `rows`, `dropEffect` |
| `cobalt-saved-filters-change` | `SavedFiltersChangeDetail` | `list` |


The element's own attributes, properties and methods are listed under [the custom element](../../docs/API.md#the-custom-element).

See also [Getting started](../../docs/GETTING_STARTED.md) and the [API reference](../../docs/API.md#framework-packages).

## Controlled notes, merges and charts

Set `cellNotes`, `cellMerges` or `chartModels` alone and the element applies a change a user makes. Add the attribute `controlled-cell-notes`, `controlled-cell-merges` or `controlled-chart-models`, and the element only raises `cobalt-cell-notes-change`, `cobalt-merge-change` or `cobalt-chart-change` with the proposed value. Set the property to that value to accept it, and leave it alone to refuse.

MIT licensed.
