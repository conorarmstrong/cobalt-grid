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

This element draws with the same renderer as the React grid. It virtualises rows and columns, and has pinned columns, a column menu, condition and set filters, floating filters, page controls, range selection, keyboard navigation, copy and all seven themes. Row, group and filter options, such as frozen and sticky rows, row captions, row drag, load more, the draft row, filter pills and detail grids, take one `rowOptions` object, and their code loads when it is first set. See [Row options](../../docs/API.md#row-options). It does not have everything the React component has. See the [API reference](../../docs/API.md#the-custom-element) and [Getting started](../../docs/GETTING_STARTED.md). MIT licensed.
