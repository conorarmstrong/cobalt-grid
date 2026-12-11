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

`rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `groupPanel`, `autoMergeColumns`, `serverSide` and `masterDetail`. They map to the element's attributes and properties.

Any other attribute or listener, such as `@cobalt-future-event`, passes through to the element. A new element feature works before this package knows about it.

## Events

`cobalt-cell-edit`, `cobalt-sort-change`, `cobalt-row-click`, `cobalt-filter-change`, `cobalt-rows-changed`, `cobalt-export` and `cobalt-zoom-change`. Each handler gets the event `detail`, not the `CustomEvent`. The detail types are exported:

| Event | Detail type | Fields |
| --- | --- | --- |
| `cobalt-cell-edit` | `CellEditDetail` | `rowId`, `colKey`, `value` |
| `cobalt-sort-change` | `SortChangeDetail` | `sortModel` |
| `cobalt-row-click` | `RowClickDetail<T>` | `rowId`, `row` |
| `cobalt-filter-change` | `FilterChangeDetail` | `quickSearch`, `filters` |
| `cobalt-zoom-change` | `ZoomChangeDetail` | `zoom` |
| `cobalt-export` | `ExportDetail` | `format` (`'csv'`, `'xlsx'` or `'pdf'`), then `content` for CSV or `byteLength` for the binary formats |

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

`v-model:rows` updates after a cell edit or a row change. The rows it gives you are `GridRow` objects with an `id` and a `data` field. The grid accepts them back unchanged. The element has no selection model, so there is no selection model here.

## Server-side rendering

The element module extends `HTMLElement` when it loads. The wrapper imports it with a dynamic `import()` after mount, so the server renders an empty `<cobalt-grid>` tag with its attributes and the browser fills it in. Rows and columns are set after the element is registered.

## The ref

`element` is the raw `<cobalt-grid>` element. The handle also has `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `loadFromUrl` and `hydrateFromHtmlTable`. `exportXLSX` and `exportPDF` return promises. Calling them before mount, or on the server, throws.

Angular has no package. See the [Angular guide](../../docs/guides/angular.md). MIT licensed.
