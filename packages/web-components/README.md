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

This element draws with the same renderer as the React grid. It virtualises rows and columns, and has pinned columns, a column menu, condition and set filters, floating filters, page controls, range selection, keyboard navigation, copy and all seven themes. It does not have everything the React component has. See the [API reference](../../docs/API.md#the-custom-element) and [Getting started](../../docs/GETTING_STARTED.md). MIT licensed.

## Header and column features

Renaming (`renameable`), user columns (`user-columns`), column undo (`undo-column-changes`), the check-all box (`headerCheckAll`), copy and read-more buttons (`copyButton`, `longText`), responsive columns (`responsive`), automatic row height (`auto-height` or `autoHeight`), `highlight-hovered-column`, `column-resize-mode`, `columnDragImage`, `getCellAtPoint` and `getCellRect` work in the element. They load as their own download the first time a grid uses one. The events are `cobalt-column-renamed`, `cobalt-columns-edited` and `cobalt-column-drag-outside`. See [Header and column features](../../docs/API.md#header-and-column-features).
