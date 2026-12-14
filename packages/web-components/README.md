# @cobalt-grid/web-components

The `<cobalt-grid>` custom element for [Cobalt Grid](../../README.md). Use it from Vue, Angular, Svelte, HTMX or plain HTML.

```html
<script type="module">
  import '@cobalt-grid/web-components';

  const grid = document.querySelector('cobalt-grid');
  grid.columns = [
    { key: 'name', title: 'Name' },
    { key: 'amount', title: 'Amount', dataType: 'currency' },
  ];
  grid.rows = [{ id: 1, name: 'Ada', amount: 1200 }];
  grid.addEventListener('cobalt-cell-edit', (e) => console.log(e.detail));
</script>

<cobalt-grid theme="obsidian" height="420px"></cobalt-grid>
```

On a page with no bundler, host the `dist/standalone` folder and include its `cobalt-grid.js`. Formulas and export load when first used, and `preload()` fetches them early. See [Loading on demand](../../docs/GETTING_STARTED.md#loading-on-demand).

This element draws with the same renderer as the React grid. It virtualises rows and columns, and has pinned columns, a column menu, condition and set filters, floating filters, page controls, range selection, keyboard navigation, copy and all seven themes. Columns of type `sparkline`, `link`, `button`, `actions` and `markdown` draw with no extra code from you, and `grid.cellRenderer = (params) => node` draws every cell. It edits through the same editors as the React grid, with `editorPlacement`, `editInPlace`, a `read-only` attribute, a `row-resize` attribute and an `audit` log. Row, group and filter options, such as frozen and sticky rows, row captions, row drag, load more, the draft row, filter pills and detail grids, take one `rowOptions` object, and their code loads when it is first set. See [Row options](../../docs/API.md#row-options). It does not have everything the React component has. See the [API reference](../../docs/API.md#the-custom-element) and [Getting started](../../docs/GETTING_STARTED.md). MIT licensed.

## Touch and pen

Fingers and pens work as well as the mouse, with the same code as the React grid: a press and hold opens the cell menu (with `context-menu`), two round handles extend the selection, and headers resize and move by touch. The code loads only on a device with a touch screen, with the first finger or pen, or when you set one of these:

- `el.swipeActions = { left: [{ key: 'delete', label: 'Delete', tone: 'danger' }] }` shows buttons when a row is swiped. Listen for `cobalt-swipe-action` (`{ key, rowId, row, rowIndex }`), or give an action an `onAction`.
- `el.onRefresh = () => reload()` runs when the grid is pulled down at the top and released. The busy mark stays until the returned promise settles. The `pull-to-refresh` attribute turns it on with no function, and `cobalt-refresh` fires either way. Call `event.detail.waitUntil(promise)` to hold the busy mark.

See [Touch and pen in the element](../../docs/API.md#touch-and-pen-in-the-element).
