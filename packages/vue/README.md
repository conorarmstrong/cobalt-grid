# @cobalt-grid/vue

A Vue 3 wrapper for the `<cobalt-grid>` custom element from [Cobalt Grid](../../README.md). It gives you typed props, typed events, `v-model:rows` and a template ref with the element's methods.

```sh
npm install @cobalt-grid/vue @cobalt-grid/core @cobalt-grid/web-components
```

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { CobaltGrid, type CobaltGridHandle } from '@cobalt-grid/vue';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];
const rows = ref([
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
]);
const grid = ref<CobaltGridHandle | null>(null);
</script>

<template>
  <CobaltGrid
    ref="grid"
    v-model:rows="rows"
    :columns="columns"
    theme="alpine"
    height="420px"
    editable
    @cobalt-cell-edit="(detail) => console.log(detail)"
  />
  <button @click="grid?.exportCSV()">Export</button>
</template>
```

## Props

`rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `rowSelection`, `contextMenu`, `formulaBar`, `exportMenu`, `undoButtons`, `noFillHandle`, `groupPanel`, `floatingFilters`, `undoColumnChanges`, `highlightHoveredColumn`, `autoHeight`, `userColumns`, `columnEvents`, `columnResizeMode`, `columnDragImage`, `rowHeight`, `locale`, `currency`, `dir`, `localeText`, `autoMergeColumns`, `serverSide`, `masterDetail` and `rowOptions`. They map to the element's attributes and properties. `contextMenuItems` is a function that gets the cell and the default entries and returns the whole list, as on the element.

The element's other switches pass through too: `hideHeader`, `readOnly`, `rowResize`, `pullToRefresh`, `enableCellNotes`, `enableMergeCells`, `enableCellFormatting`, `alwaysShowScrollbars`, `scrollAxisLock`, `hideFocusOutline`, `stateMarks`, `enableCharts`, `enablePivotSwitch`, `pivotPanel`, `pivotTreeMap`, `pivotDrillDown`, `pageScroll`, `trackDataMutations`, `resizablePinnedAreas` and `enableFind`, with `tabBehavior` as a value. So do `fileImport`, `onBeforeExport`, `onAfterExport`, `swipeActions` and `onRefresh`. The part properties are `conditionalFormats`, `colourScales`, `cellNotes`, `cellMerges`, `titleBar`, `popups`, `emptyAreaMenu`, `sortTypes`, `postSort`, `sortWorker`, `naturalLanguageFilter`, `aiSampleRows`, `enableVoiceInput`, `renderFocusOutline`, `chartModels`, `cardView`, `alignedGrids`, `chat`, `propertyGrid`, `renderFloatingFilter`, `pinnedMaxWidth`, `renderFindBar`, `searchOptions`, `tooltips`, `rangeHighlights`, `rangeHandle`, `copyOutline`, `pasteMode`, `pasteKey`, `pasteSkipBlanks`, `bulkActions`, `previewChanges`, `clipboardJson`, `namedRanges`, `validateFormula`, `formulaHelp`, `overlays` and `groupHeaders`. A part property is set on the element only when it changes, and its code downloads the first time it has a value. They are described in [Features that load on demand](../../docs/API.md#features-that-load-on-demand).

Any other attribute or listener, such as `@cobalt-future-event`, passes through to the element. A new element feature works before this package knows about it.

## Events

Every `cobalt-*` event the element fires is re-emitted: `cobalt-cell-edit`, `cobalt-sort-change`, `cobalt-row-click`, `cobalt-filter-change`, `cobalt-rows-changed`, `cobalt-export`, `cobalt-zoom-change`, `cobalt-paste`, `cobalt-cells-changed`, `cobalt-row-selection-change`, `cobalt-selection-change`, `cobalt-page-change`, `cobalt-column-change`, `cobalt-column-filter-change`, `cobalt-group-open`, `cobalt-group-close`, `cobalt-cell-click`, `cobalt-row-dblclick`, `cobalt-copy`, `cobalt-cut`, `cobalt-scroll`, `cobalt-load`, `cobalt-load-error`, `cobalt-menu-open`, `cobalt-menu-close`, `cobalt-column-renamed`, `cobalt-columns-edited`, `cobalt-column-drag-outside`, `cobalt-filter-opened`, `cobalt-filter-closed`, `cobalt-rows-moved`, `cobalt-rows-drag-end`, `cobalt-saved-filters-change`, `cobalt-import`, `cobalt-refresh`, `cobalt-swipe-action`, `cobalt-cell-notes-change`, `cobalt-merge-change`, `cobalt-chart-change`, `cobalt-pivot-drill-down`, `cobalt-pivot-tree-map-click`, `cobalt-property-change`, `cobalt-row-resized` and `cobalt-pinned-area-change`. Each handler gets the event `detail`, not the `CustomEvent`. The detail types are exported:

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
| `cobalt-column-renamed` | `ColumnRenamedDetail` | `colKey`, `title`, `previousTitle` |
| `cobalt-columns-edited` | `ColumnsEditedDetail` | `kind`, `colKey`, then `copyOf` for a duplicate |
| `cobalt-column-drag-outside` | `ColumnDragOutsideDetail` | `colKey`, `clientX`, `clientY` |

## Slots

A `cell-<key>` slot draws that column's cells, and a `detail` slot draws the panel of an expanded master-detail row. The wrapper hands each cell to Vue through the element's `mountCell`, so slot content keeps your app's context, such as `provide` and plugins, and updates when its data changes.

```vue
<CobaltGrid :columns="columns" :rows="rows">
  <template #cell-status="{ value, row }"><StatusPill :status="value" :row="row.data" /></template>
  <template #detail="{ row }"><OrderLines :order="row.data" /></template>
</CobaltGrid>
```

The cell slot gets `{ value, formattedValue, row, column, rowIndex, colIndex }`. The detail slot gets `{ row }`. A column with no slot stays plain text. The `detail` slot turns master-detail on.

## v-model

`v-model:rows` updates after a cell edit, a paste, a clear, a fill, an undo or a row change. The rows it gives you are `GridRow` objects with an `id` and a `data` field. The grid accepts them back unchanged. Ticked rows come through `cobalt-row-selection-change`, and the ref has a `selectedRowIds` set you can read or assign. There is no `v-model` for them.

## Controlled notes, merges and charts

Pass `cellNotes`, `cellMerges` or `chartModels` alone and the grid applies a change a user makes. Pass it with `v-model:cellNotes`, `v-model:cellMerges` or `v-model:chartModels` (an `update:` listener) and it is controlled: the grid emits the proposed value and waits, and `v-model` accepts it. A plain `@cobalt-cell-notes-change`, `@cobalt-merge-change` or `@cobalt-chart-change` listener only reports, and never makes a value controlled. The wrapper reads the mode at each render, and the parent's render runs again when its listeners change.

## Server-side rendering

The element module extends `HTMLElement` when it loads. The wrapper imports it with a dynamic `import()` after mount, so the server renders an empty `<cobalt-grid>` tag with its attributes and the browser fills it in. Rows and columns are set after the element is registered.

## The ref

`element` is the raw `<cobalt-grid>` element. The handle also has `selectedRowIds`, `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `loadFromUrl`, `hydrateFromHtmlTable`, `undo` and `redo`. The four export methods take the same optional options object as the element, for example `exportCSV({ delimiter: ';' })` or `exportPDF({ title: 'Report' })`. `exportXLSX` and `exportPDF` return promises. Calling them before mount, or on the server, throws. It also has `exportJSONL`, `exportArrow`, `exportParquet`, `exportXML2003`, `exportInBackground`, `exportAs`, `print`, `importFile`, `showPopup`, `hidePopup`, `createChart`, `updateChart`, `removeChart`, `openChartBuilder`, `showPivotRecords`, `openChat`, `closeChat`, `openSideBar`, `closeSideBar`, `getSideBarPanel`, `setPinnedArea`, `find`, `findNext`, `findPrevious`, `closeFind`, `addRangeHighlight`, `removeRangeHighlight` and `clearRangeHighlights`, which call the element's methods of the same names.

Angular has its own package, [@cobalt-grid/angular](../angular/README.md). MIT licensed.
