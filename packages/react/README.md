# @cobalt-grid/react

The React component for [Cobalt Grid](../../README.md). Works with React 18 and 19.

```tsx
import { CobaltGrid } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

<CobaltGrid
  theme="alpine"
  height={520}
  rows={rows}
  columns={[
    { key: 'name', title: 'Name', pinned: 'left', flex: 1, editable: true },
    { key: 'amount', title: 'Amount', dataType: 'currency', aggFunc: 'sum' },
    { key: 'status', title: 'Status', dataType: 'badge', options: statusOptions },
  ]}
  showFloatingFilters
  showGroupPanel
  enableRowSelection
  onCellValueChanged={(changes) => save(changes)}
/>;
```

Exports:

- `CobaltGrid`: the grid. Props and the imperative `CobaltGridApi` are documented in the [API reference](../../docs/API.md).
- `RemoteCursor`: the type of the `remoteCursors` prop, which outlines other users' active cells and labels them with a name. See [Remote cursors](../../docs/API.md#remote-cursors).
- `useCobaltGrid`: the hook underneath it, for building your own renderer on the engine.
- `IntegratedChart`, `Sparkline`: standalone SVG charts.
- `KanbanView`, `GanttView`, `CalendarView`: other views over the same rows.
- `CobaltGridLite` from `@cobalt-grid/react/lite`: the `<cobalt-grid>` element in a React component, for a first load under 100 kB gzipped. See [The light React component](../../docs/API.md#the-light-react-component).

Themes are CSS variables. See [Theming](../../docs/THEMING.md). MIT licensed.
