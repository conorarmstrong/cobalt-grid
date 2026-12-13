# react-parts

A grid built from the headless parts in `@cobalt-grid/react/parts`, with your own markup and styles. `useCobaltGrid` runs the engine, which sorts, filters and picks the rows in view. The parts draw nothing you did not choose.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`.

What it shows:

- `GridPartsRoot` scrolls, and `GridPartsBody` draws only the rows in view, from 5,000.
- `GridPartsHeaderCell` sorts on a click. Shift or Ctrl adds a second sort.
- A row's `children` and a cell's `children` replace what is drawn. Here the status is bold and a click selects a row.
- `api.engine.setQuickSearch` filters from your own input.

What the parts leave to you: cell editing, keyboard movement, column resizing and the toolbar. Use `CobaltGrid` when you want them.
