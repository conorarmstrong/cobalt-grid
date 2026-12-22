# @cobalt-grid/svelte

A Svelte 5 wrapper for the `<cobalt-grid>` custom element from [Cobalt Grid](../../README.md). It gives you typed props, a callback prop for every event, `bind:rows` and snippets for cells.

```sh
npm install @cobalt-grid/svelte @cobalt-grid/core @cobalt-grid/web-components
```

It needs Svelte 5. The package ships the `.svelte` source, so your Svelte build compiles it with the rest of your app.

```svelte
<script lang="ts">
  import { CobaltGrid, type CobaltGridMethods } from '@cobalt-grid/svelte';

  const columns = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' as const },
  ];
  let rows = $state.raw([
    { id: 1, name: 'Widgets', qty: 4 },
    { id: 2, name: 'Gadgets', qty: 9 },
  ]);
  let grid: CobaltGridMethods;
</script>

<CobaltGrid
  bind:this={grid}
  bind:rows
  {columns}
  theme="alpine"
  height="420px"
  editable
  onCobaltCellEdit={(detail) => console.log(detail)}
/>
<button onclick={() => grid.exportCSV()}>Export</button>
```

## Props

`rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `rowSelection`, `contextMenu`, `formulaBar`, `exportMenu`, `undoButtons`, `noFillHandle`, `groupPanel`, `floatingFilters`, `undoColumnChanges`, `highlightHoveredColumn`, `autoHeight`, `userColumns`, `columnEvents`, `columnResizeMode`, `columnDragImage`, `rowHeight`, `locale`, `currency`, `dir`, `localeText`, `autoMergeColumns`, `serverSide`, `masterDetail` and `rowOptions` and `contextMenuItems`. They map to the element's attributes and properties, as described for [the element](../../docs/API.md#the-custom-element). Boolean props are flags: present when true. `contextMenuItems` is a function that gets the cell and the default entries and returns the whole list.

The element's other switches pass through too: `hideHeader`, `readOnly`, `rowResize`, `pullToRefresh`, `enableCellNotes`, `enableMergeCells`, `enableCellFormatting`, `alwaysShowScrollbars`, `scrollAxisLock`, `hideFocusOutline`, `stateMarks`, `enableCharts`, `enablePivotSwitch`, `pivotPanel`, `pivotTreeMap`, `pivotDrillDown`, `pageScroll`, `trackDataMutations`, `resizablePinnedAreas` and `enableFind`, with `tabBehavior` as a value. So do `fileImport`, `onBeforeExport`, `onAfterExport`, `swipeActions` and `onRefresh`. The part properties are `conditionalFormats`, `colourScales`, `cellNotes`, `cellMerges`, `titleBar`, `popups`, `emptyAreaMenu`, `sortTypes`, `postSort`, `sortWorker`, `naturalLanguageFilter`, `aiSampleRows`, `enableVoiceInput`, `renderFocusOutline`, `chartModels`, `cardView`, `alignedGrids`, `chat`, `propertyGrid`, `renderFloatingFilter`, `pinnedMaxWidth`, `renderFindBar`, `searchOptions`, `tooltips`, `rangeHighlights`, `rangeHandle`, `copyOutline`, `pasteMode`, `pasteKey`, `pasteSkipBlanks`, `bulkActions`, `previewChanges`, `clipboardJson`, `namedRanges`, `validateFormula`, `formulaHelp`, `overlays` and `groupHeaders`. A part property is set on the element only when it changes, and its code downloads the first time it has a value. They are described in [Features that load on demand](../../docs/API.md#features-that-load-on-demand).

Any other attribute, such as `class`, `style` or `data-testid`, goes to the element. `CobaltGridProps` is the type of all of them.

## Events

Every `cobalt-*` event the element fires is passed on to a callback prop: `cobalt-cell-edit`, `cobalt-sort-change`, `cobalt-row-click`, `cobalt-filter-change`, `cobalt-rows-changed`, `cobalt-export`, `cobalt-zoom-change`, `cobalt-paste`, `cobalt-cells-changed`, `cobalt-row-selection-change`, `cobalt-selection-change`, `cobalt-page-change`, `cobalt-column-change`, `cobalt-column-filter-change`, `cobalt-group-open`, `cobalt-group-close`, `cobalt-cell-click`, `cobalt-row-dblclick`, `cobalt-copy`, `cobalt-cut`, `cobalt-scroll`, `cobalt-load`, `cobalt-load-error`, `cobalt-menu-open`, `cobalt-menu-close`, `cobalt-column-renamed`, `cobalt-columns-edited`, `cobalt-column-drag-outside`, `cobalt-filter-opened`, `cobalt-filter-closed`, `cobalt-rows-moved`, `cobalt-rows-drag-end`, `cobalt-saved-filters-change`, `cobalt-import`, `cobalt-refresh`, `cobalt-swipe-action`, `cobalt-cell-notes-change`, `cobalt-merge-change`, `cobalt-chart-change`, `cobalt-pivot-drill-down`, `cobalt-pivot-tree-map-click`, `cobalt-property-change`, `cobalt-row-resized` and `cobalt-pinned-area-change`. Each handler gets the event `detail`, not the `CustomEvent`. The callback prop is `on` plus the event name in camel case, so `cobalt-cell-edit` is `onCobaltCellEdit` and `cobalt-row-dblclick` is `onCobaltRowDblclick`. The detail types are exported:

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


## Snippets

`cells` is an object of snippets by column key. Each draws that column's cells. `detail` is a snippet for the panel of an expanded master-detail row, and it turns master-detail on. The snippets are mounted with Svelte's `mount`, so they update when the cell shows new data. They do not see the context of the component that holds the grid, so pass data in through the arguments. `CellSnippet` and `DetailSnippet` are the types.

```svelte
{#snippet status({ value })}<b>{value}</b>{/snippet}
{#snippet more({ row })}<p>{row.data.name}</p>{/snippet}

<CobaltGrid {columns} {rows} cells={{ status }} detail={more} />
```

The cell snippet gets `{ value, formattedValue, row, column, rowIndex, colIndex }` (`CellRendererParams`). The detail snippet gets `{ row }`. A column with no snippet stays plain text.

## bind:rows

`bind:rows` updates after a cell edit, a paste, a clear, a fill, an undo or a row change. The rows it gives you are `GridRow` objects with an `id` and a `data` field. The grid accepts them back unchanged. Use `$state.raw` for the rows, as above. With a deep `$state`, the array you read back is a proxy, not the array the grid gave you. The grid cannot tell its own rows came back, so after every edit it sets the rows again and redraws them. Every row is also wrapped in a proxy, which costs time and memory on a large grid. The grid still works, only slower.

## Controlled notes, merges and charts

Pass `cellNotes`, `cellMerges` or `chartModels` alone and the grid applies a change a user makes. Pass it with `onCellNotesChange`, `onCellMergesChange` or `onChartModelsChange` and it is controlled: the callback gets the proposed value (and, for notes and charts, the change) and the grid waits. Set the prop to the new value to accept, and leave it alone to refuse. The `onCobaltCellNotesChange`, `onCobaltMergeChange` and `onCobaltChartChange` props only report, and never make a value controlled, so a logger beside a value keeps working.

## Server-side rendering

The wrapper imports the element module with a dynamic `import()` after mount, so the server renders an empty `<cobalt-grid>` tag and the browser fills it in.

## Methods

Take the component with `bind:this`. `getElement()` returns the raw `<cobalt-grid>` element, or null before the client has mounted it. `getSelectedRowIds()` and `setSelectedRowIds(ids)` read and assign the ticked rows. The rest are `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `loadFromUrl`, `hydrateFromHtmlTable`, `undo` and `redo`. The four export methods take the same optional options object as the element. `exportXLSX` and `exportPDF` return promises. They throw before the grid is mounted in a browser. `CobaltGridMethods` is the type. It also has `exportJSONL`, `exportArrow`, `exportParquet`, `exportXML2003`, `exportInBackground`, `exportAs`, `print`, `importFile`, `showPopup`, `hidePopup`, `createChart`, `updateChart`, `removeChart`, `openChartBuilder`, `showPivotRecords`, `openChat`, `closeChat`, `openSideBar`, `closeSideBar`, `getSideBarPanel`, `setPinnedArea`, `find`, `findNext`, `findPrevious`, `closeFind`, `addRangeHighlight`, `removeRangeHighlight` and `clearRangeHighlights`, which call the element's methods of the same names.

See also [Getting started](../../docs/GETTING_STARTED.md) and the [API reference](../../docs/API.md#framework-packages).

MIT licensed.
