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

This element has its own light renderer. It does not yet have the column menu, set filters or column virtualisation of the React component. See [Getting started](../../docs/GETTING_STARTED.md). MIT licensed.
