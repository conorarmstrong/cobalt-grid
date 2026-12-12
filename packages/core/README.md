# @cobalt-grid/core

The headless engine behind [Cobalt Grid](../../README.md). Plain TypeScript, no runtime dependencies, no DOM required.

```ts
import { GridEngine, createEnterprisePipelineHook } from '@cobalt-grid/core';

const engine = new GridEngine({
  rows: [
    { id: 1, region: 'EMEA', revenue: 1200 },
    { id: 2, region: 'APAC', revenue: 860 },
  ],
  columns: [
    { key: 'region', title: 'Region' },
    { key: 'revenue', title: 'Revenue', dataType: 'currency', aggFunc: 'sum' },
  ],
});
engine.registerPipelineHook(createEnterprisePipelineHook()); // grouping, tree, pivot, master-detail

engine.subscribe((state) => console.log(state.visibleRows.length));
engine.setSortModel([{ colKey: 'revenue', direction: 'desc' }]);
engine.setGrouping({ columns: ['region'] });
```

What is inside:

- `GridEngine`: state store with memoised filter and sort stages, batched transactions, column layout, selection, pagination, state save and restore, and a server-side row model.
- `FormulaEngine`: 206 Excel-compatible functions, dependency graph, cycle detection.
- `sortRows`, `filterRows`, `paginateRows`: pure functions you can use on their own.
- `exportToXlsxBytes`, `importFromXlsx`, `exportToCSV`, `importFromCSV`, `exportToPdfBytes`, `exportToMarkdown`, `exportToHTML`.
- `HistoryManager`, `AuditGovernanceManager`, `computeSmartFill`, clipboard helpers.
- Column converters for AG Grid and MUI DataGrid definitions.

`@cobalt-grid/core/internal` is code the React package and the custom element share. It is not covered by semver and may change in any release. Use the root entry.

See the [API reference](../../docs/API.md). MIT licensed.
