<p align="center">
  <img src="docs/assets/logo.svg" width="72" height="72" alt="Cobalt Grid logo">
</p>

<h1 align="center">Cobalt Grid</h1>

<p align="center">
  A data grid and spreadsheet engine for React and Web Components.<br>
  Every feature is MIT licensed. There is no paid tier.
</p>

<p align="center">
  <img alt="npm version" src="https://img.shields.io/npm/v/@cobalt-grid/react?color=2f55f4">
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-2f55f4">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-2f55f4">
  <img alt="Zero runtime dependencies in core" src="https://img.shields.io/badge/core%20dependencies-0-2f55f4">
</p>

<p align="center">
  <img src="docs/assets/trading-desk.png" alt="Cobalt Grid showing a live trading blotter with pinned columns, sparklines and flashing price updates" width="920">
</p>

## What it is

Cobalt Grid is used in production. The current version is 2.6.0.

Cobalt Grid is one headless core with packages built on it:

| Package | What it gives you |
| --- | --- |
| [`@cobalt-grid/core`](packages/core) | The engine: sorting, filtering, grouping, pivoting, tree data, formulas, virtualisation, undo history, server-side row model, and CSV, XLSX and PDF input and output. Plain TypeScript with no runtime dependencies. |
| [`@cobalt-grid/dom`](packages/dom) | The DOM layer that React and the custom element share: the view that draws the header and rows, gestures, editors, selection tools, view modes, column layout, class names and the base stylesheet. It has no framework. |
| [`@cobalt-grid/react`](packages/react) | `<CobaltGrid />` for React 18 and 19, the `useCobaltGrid` hook, seven themes, charts, sparklines, and Kanban, Gantt and calendar views. `@cobalt-grid/react/lite` has `CobaltGridLite`, a light React component over the custom element for a smaller first download. See [The light React component](docs/API.md#the-light-react-component). |
| [`@cobalt-grid/web-components`](packages/web-components) | A `<cobalt-grid>` custom element for Vue, Angular, Svelte, Solid, Preact, Lit, HTMX, Dash and plain HTML, with or without a bundler. It draws with the same renderer as the React grid and has nearly all of its features. See [Not in the element](docs/API.md#not-in-the-element). |
| [`@cobalt-grid/sync`](packages/sync) | Keeps a grid in step with a server and with other browsers over HTTP polling, SSE or WebSocket. Implements the [live data protocol](docs/PROTOCOL.md). |
| [`@cobalt-grid/vue`](packages/vue) | A typed Vue 3 component over the custom element. |
| [`@cobalt-grid/svelte`](packages/svelte) | A typed Svelte 5 component over the custom element, with `bind:rows` and snippets for cells. |
| [`@cobalt-grid/solid`](packages/solid) | A typed Solid component over the custom element. |
| [`@cobalt-grid/preact`](packages/preact) | A typed Preact component over the custom element. |
| [`@cobalt-grid/angular`](packages/angular) | A typed Angular standalone component over the custom element, with `[(rows)]` and cell templates. |
| [`@cobalt-grid/lit`](packages/lit) | Typed events, a safe loader and Lit templates for cells, for using the custom element in Lit. |
| [`@cobalt-grid/codemod`](packages/codemod) | A command-line tool that converts AG Grid and MUI DataGrid source, and reports what it could not convert. |
| [`@cobalt-grid/mcp`](packages/mcp) | A Model Context Protocol server that gives coding assistants the docs, API names and starter code. See [using Cobalt Grid with coding assistants](docs/AI.md). |

## Quick start

Try the [live demos](https://conorarmstrong.github.io/cobalt-grid/).

Install from npm. React apps use `@cobalt-grid/react`:

```bash
npm install @cobalt-grid/react
```

For the custom element, use `@cobalt-grid/web-components`. For the engine alone, use `@cobalt-grid/core`. Every package is on npm at 2.6.0 with provenance.

To run the demos on your own machine:

```bash
git clone https://github.com/conorarmstrong/cobalt-grid.git
cd cobalt-grid
npm install
npm run dev
```

Using the React component:

```tsx
import { CobaltGrid } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

export function Accounts({ rows }) {
  return (
    <CobaltGrid
      rows={rows}
      columns={[
        { key: 'company', title: 'Company', pinned: 'left', flex: 1 },
        { key: 'arr', title: 'ARR', dataType: 'currency', editable: true },
        { key: 'growth', title: 'Growth', dataType: 'percent' },
        { key: 'trend', title: 'Trend', dataType: 'sparkline' },
      ]}
      showFloatingFilters
      showGroupPanel
      enableRowSelection
    />
  );
}
```

Using the custom element:

```html
<script type="module">
  import '@cobalt-grid/web-components';
</script>

<cobalt-grid theme="alpine" height="420px"></cobalt-grid>
```

See [Getting started](docs/GETTING_STARTED.md) for Vue, Angular, Svelte, Solid, Preact, Lit, Dash and HTMX.

## Features

**Rendering and scale**

- Rows and columns are both virtualised. Row elements are recycled while scrolling.
- Client-side grids scroll past one million rows. Very tall grids use scroll scaling, so browser height limits do not apply.
- A server-side row model fetches cached blocks on demand and pushes sorting, filtering and search to your API.
- Formulas, export, menus and charts download when first needed, so pages start smaller.
- Batched transactions apply thousands of row updates in one pass, with optional cell flashing for live data.

**Columns and rows**

- Pin left or right, resize, autosize to content, reorder by drag, flex sizing, column groups that collapse.
- Multi-column sorting with natural text ordering.
- Seventeen filter operators, set filters with search, floating filters that accept `>100`, `10..20` and `=exact`, compound AND and OR filters, and quick search across every column.
- Row selection with checkboxes and Shift ranges, row drag to reorder, pinned top and bottom rows, pagination.

**Spreadsheet**

- Workbooks with sheet tabs, and formulas that reach other sheets.
- References that follow their records when you sort, filter or page.
- 206 Excel-compatible functions with dependency tracking, cycle detection and lazy evaluation. See the [formula reference](docs/FORMULA_REFERENCE.md).
- Multi-range cell selection, a fill handle that continues series, dates and patterns, and a formula bar.
- Copy, cut and paste that round-trips with Excel and Google Sheets.
- Zoom from 50% to 200%, with a slider or Ctrl and the mouse wheel.
- Undo and redo of edits and of rows added, removed or moved, cell validation, and typed editors for text, numbers, dates, selects and booleans.

**Analysis**

- Multi-level row grouping with aggregates, and a drop zone for grouping by drag.
- Pivot tables with row totals and grand totals.
- Tree data from paths or parent ids, with optional aggregation up the tree, and master-detail rows with nested grids.
- Charts from the current selection with several series, inline sparklines, and Kanban, Gantt and calendar views over the same rows, where items can be dragged, edited, added and deleted.

**Input and output**

- XLSX export with typed cells, number formats, frozen headers, autofilter, formulas and multiple sheets.
- Cell formatting: fill, fonts, borders, alignment and number formats, from a toolbar or from code, with undo, copy and paste.
- XLSX import with its colours, fonts, borders, number formats, merged cells and widths, and CSV import, in the browser, and streaming XLSX export for very large sheets.
- PDF, CSV, TSV, JSON, JSON Lines, Arrow, Parquet, Markdown and HTML export. PDF has margins, orientation, wrapped text, headers, footers, a cover page, colours, links, pictures and watermarks. Large exports can run in a Web Worker with progress.
- None of this needs a third-party library.

**Accessibility and theming**

- A self-rated [WCAG 2.2 AA conformance report](docs/CONFORMANCE.md) for the React grid and the custom element, backed by axe scans of 80 states in three browsers.
- ARIA grid roles, `aria-sort`, `aria-activedescendant` and live announcements for sorting, filtering, edits, undo and selection.
- Every drag has a route of clicks in a menu or an item box, for WCAG 2.5.7. See [ACCESSIBILITY.md](docs/ACCESSIBILITY.md#pointer-alternatives-to-dragging).
- A full keyboard model: arrows, Home and End, Page Up and Down, Tab, F2, Enter, Escape, type to edit, and the usual clipboard and undo shortcuts. Header cells take focus, so sorting, resizing, moving and the column menu work from the keyboard.
- Honours `prefers-reduced-motion` and forced-colours mode.
- Right-to-left layout, and automatic row height for wrapped text.
- A light and dark pair that follows the system setting.
- Seven themes built from CSS variables: `obsidian`, `alpine`, `midnight`, `paper`, `liquid-glass`, `compact-terminal` and `high-contrast`.
- Every visible string can be replaced through `localeText`. 33 language packs are included, such as German, French, Spanish and Irish. Native speakers reviewed every one up to 2.6.0. The 35 new formatting toolbar strings are not checked yet. See [Translating](docs/TRANSLATING.md).

**Governance**

- An audit log of every edit, paste, fill, undo and redo.
- A proposal workflow for AI-suggested edits with approve, reject and rollback.
- A JSON schema generator for describing a grid to a language model, and a natural-language query parser for sort, filter and group commands.

## Performance

Measured with `npm run bench` on 100,000 rows by 7 columns unless stated. Each figure is the median of seven runs after a warm-up run.

| Operation | Median time |
| --- | ---: |
| Create engine (100k rows) | 1.49 ms |
| Sort by a number column | 13.7 ms |
| Sort by a text column (100k distinct values) | 76.8 ms |
| Sort by two columns (text, then number) | 19.4 ms |
| Filter: revenue >= 25000 | 2.64 ms |
| Quick search across all columns (first keystroke) | 46.2 ms |
| Quick search across all columns (next keystroke) | 6.88 ms |
| Group by two columns with sum aggregates | 6.54 ms |
| Pivot: region x quarter, sum of revenue | 32.0 ms |
| Edit one cell while sorted by another column | 3.77 ms |
| Apply 1,000 row updates in one transaction | 3.71 ms |
| Formula engine: 10,000 evaluations | 3.50 ms |
| Export 10,000 rows to .xlsx | 26.8 ms |
| Create engine (1,000,000 rows) | 33.1 ms |
| Sort 1,000,000 rows by a number column | 191.2 ms |

Apple M3 Max, Node v26.13.1. These are engine timings and exclude rendering. Run the benchmark on your own hardware before relying on them.

## Live data

A grid can stay in step with a server. An edit in one browser reaches the server and then every other browser showing the same rows.

- [The live data protocol](docs/PROTOCOL.md) is a written contract any backend can implement. HTTP polling is the baseline. SSE and WebSocket are optional.
- `@cobalt-grid/sync` is the client: optimistic edits, rollback on rejection, per-field conflict checks, presence, reconnect and resync.
- Two reference servers show the server half: [Node with SQLite](examples/server-node) and [plain PHP with SQLite](examples/server-php).
- A [conformance kit](tools/protocol-conformance) checks any server against the protocol from its URL.

Connecting a React grid, with `api` from its `onGridReady`:

```tsx
import { HttpTransport, SyncClient } from '@cobalt-grid/sync';

const transport = new HttpTransport({ baseUrl: 'https://example.com/grid', table: 'orders' });
const client = new SyncClient({ table: 'orders', engine: api.engine, transport });
await client.start();

// On the grid, to send what the user edits:
<CobaltGrid onCellValueChanged={(changes, source) => client.applyLocalChanges(changes, source)} />
```

The [react-live starter](examples/starters/react-live) is a complete example. This is new and not yet confirmed in production use.

## Bundle size

Measured with `npm run size`. Each figure is one minified ES module.

| Package | Minified | Gzipped |
| --- | ---: | ---: |
| `@cobalt-grid/core` | 575 kB | 200 kB |
| `@cobalt-grid/react`, with core, React external | 1,422 kB | 490 kB |
| `@cobalt-grid/web-components`, with core | 1,300 kB | 443 kB |

These are the whole packages. A page downloads less to begin with: 383 kB, or 140 kB gzipped, for an app that uses `<CobaltGrid />`, and 243 kB, or 87 kB gzipped, for `<cobalt-grid>`. `CobaltGridLite` from `@cobalt-grid/react/lite` is the element in a React component: 252 kB, or 90 kB gzipped. Formulas, Excel and PDF export, menus and charts [load when first used](docs/GETTING_STARTED.md#loading-on-demand). The React stylesheet is 91 kB, or 15 kB gzipped.

## How it compares on licensing

Cobalt Grid is new. Version 2.6.0 is current, and the grid is used in production, but its track record is short next to the grids below. What it offers is a different licence line: features that AG Grid lists under its Enterprise licence are MIT licensed here.

The AG Grid column below comes from AG Grid's own [pricing page](https://www.ag-grid.com/license-pricing/) and [Community vs Enterprise page](https://www.ag-grid.com/react-data-grid/community-vs-enterprise/), read on 10 December 2026. Check those pages for the current position.

| Feature | Cobalt Grid | AG Grid |
| --- | --- | --- |
| Sorting, filtering, pagination, column pinning, cell editing, CSV export | MIT | Community (MIT) |
| Row grouping and aggregation | MIT | Enterprise |
| Pivoting | MIT | Enterprise |
| Tree data | MIT | Enterprise |
| Master-detail | MIT | Enterprise |
| Server-side row model | MIT | Enterprise |
| Cell range selection and fill handle | MIT | Enterprise |
| Clipboard operations | MIT | Enterprise |
| Excel export | MIT | Enterprise |
| Set filter | MIT | Enterprise |
| Context menu and column menu | MIT | Enterprise |
| Status bar | MIT | Enterprise |
| Sparklines | MIT | Enterprise |
| Formulas | MIT | Enterprise |
| Integrated charts | MIT | Enterprise bundle |

For how Cobalt Grid compares with other grids, and what it lacks, feature by feature, see the [feature matrix](docs/FEATURE_MATRIX.md).

RevoGrid has an MIT core, and its [pricing page](https://rv-grid.com/pricing) lists paid Pro tiers that add features including pivot tables, Kanban and Gantt. Cobalt Grid includes its own versions of those under MIT.

## Demos

The [live demos](https://conorarmstrong.github.io/cobalt-grid/) are also what `npm run dev` starts:

| Demo | Shows |
| --- | --- |
| Live trading desk | Thousands of streaming updates per second with cell flashing |
| One million rows | Sort, filter, search and group timings in the browser |
| Server-side rows | Ten million rows fetched in blocks with sort and filter pushdown |
| Wrapped text | Rows sized to fit their content |
| Right to left | Mirrored layout with pinned columns |
| Formulas | A twelve-month financial model built from live formulas |
| Workbook tabs | Sheets with tabs, and formulas that reach across them |
| Excel in, Excel out | Drop an .xlsx or .csv file, edit it, export it |
| Pivot, group and chart | Grouping presets, a pivot builder and charts |
| Tree and master-detail | An organisation tree and nested order grids |
| Mail client | A folder tree, a grouped conversation list and a reading pane |
| Kanban, Gantt, calendar | Five views over one dataset, in React and in the element: Gantt, grid, transposed, Kanban and calendar |
| Themes and Web Component | Seven themes and the custom element |
| Theme builder | Edit theme variables, check contrast and export |
| AI audit and migration | Governed edits and column converters for AG Grid and MUI |

## Documentation

- [Getting started](docs/GETTING_STARTED.md)
- [API reference](docs/API.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Server-side rendering](docs/SSR.md)
- [Starter projects](docs/EXAMPLES.md)
- [Formula reference](docs/FORMULA_REFERENCE.md)
- [Theming](docs/THEMING.md)
- [Keyboard and mouse](docs/KEYBOARD.md)
- [Live data protocol](docs/PROTOCOL.md)
- [Feature matrix against other grids](docs/FEATURE_MATRIX.md)
- [Migrating from AG Grid or MUI DataGrid](docs/MIGRATION_GUIDE.md)
- [Roadmap](ROADMAP.md)
- [Changelog](CHANGELOG.md)

## Development

```bash
npm install        # install and link the workspaces
npm run dev        # demo site with hot reload
npm test           # unit and component tests (Vitest)
npm run test:e2e   # browser tests (Playwright, run `npx playwright install` once)
npm run lint       # ESLint
npm run typecheck  # strict TypeScript across all packages
npm run build      # build packages and the demo site
npm run bench      # engine benchmarks (run build:packages first)
npm run bench:vs   # Cobalt Grid next to AG Grid Community, MUI X and TanStack Table
npm run size       # bundle sizes against their budgets in scripts/size-budget.json, including core alone
```

The packages run on Node 22 or later. The [support policy](docs/SUPPORT.md) lists the React, Node and browser versions and how long a major version gets fixes. Working on them needs Node 20.19, 22.13, or 24 and later, and the browser tests need 22.13 or later.

## Known limits

- The `<cobalt-grid>` custom element draws with the same renderer as the React grid, and has nearly every React feature, including the Kanban, calendar and Gantt views, charts, the pivot panel, row drag, touch gestures and the selection tools. It has the theme designer as `<cobalt-theme-designer>` and the developer tools panel as `devtools`. It lacks the headless parts. See [Not in the element](docs/API.md#not-in-the-element).
- `INDIRECT` reads `A1` text only, not named ranges.
- PDF export needs a TrueType font from you for text beyond Western European. With one, Hebrew and Arabic are reordered and Arabic is joined, and a right-to-left grid is laid out from the right. Other complex scripts, such as Devanagari and Thai, are not shaped.
- PDF pictures are PNG without an alpha channel, and JPEG. Parquet files are uncompressed.
- Live data and workbooks are not yet confirmed in production use.
- XLSX import needs `DecompressionStream`, which is in current browsers and Node 18 or later.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). Copyright 2026 Conor Armstrong.
