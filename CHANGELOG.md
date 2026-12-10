# Changelog

All notable changes to Cobalt Grid are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

### Added

- Live data. A wire protocol in `docs/PROTOCOL.md`, a new package `@cobalt-grid/sync` with HTTP polling, SSE and WebSocket transports, reference servers in `examples/server-node` and `examples/server-php`, and a conformance kit in `tools/protocol-conformance`.
- Row keys for live grids: `strictRowKeys`, `upsert` on `applyTransaction` with `unmatchedUpdates` and `unmatchedRemoves` in its result, `engine.replaceRowId`, and a row lifecycle event exposed as `onRowsChanged` in React and `cobalt-rows-changed` on the custom element.
- The server-side row model honours `getRowId`.
- Tree aggregation with `treeData.aggregate`.
- Multi-series charts through the `series` prop of `IntegratedChart`, with a legend, a zero baseline and a text alternative.
- Header cells take keyboard focus: sort, multi-sort, resize, move, column menu and band toggle. The floating filter row is now `role="row"`. New `localeText` keys `announceColumnMoved`, `announceColumnResized`, `announceGroupCollapsed` and `announceGroupExpanded`.
- German, French and Spanish locale packs at `@cobalt-grid/react/locales/de`, `/fr` and `/es`. They need review by native speakers.
- A self-contained build of the custom element at `@cobalt-grid/web-components/bundle`.
- A theme builder demo, design-system recipes and a light and dark guide in `docs/THEMING.md`, and a feature matrix against AG Grid in `docs/FEATURE_MATRIX.md`.
- `revalidateGridRows` in core. Validation after an edit, paste, fill, clear, undo or redo now re-runs only the changed rows.
- Tooling: ESLint, a Playwright suite with axe checks (`npm run test:e2e`), coverage with a floor for core, package checks with publint and attw, a consumer smoke test, a bundle size budget (`npm run size`), a tag-only release workflow and Pages deploys on push to `main`.
- Tests: a formula conformance suite covering all 206 functions, seeded fuzz tests for the CSV and XLSX importers, and WCAG contrast tests for the built-in themes.

### Changed

- XLSX import rejects a part whose declared size is over 256 MiB, a part that inflates past its declared size, and a sheet that would pad past 25 million cells.
- `RowTransactionResult` has two new required fields, `unmatchedUpdates` and `unmatchedRemoves`.

### Fixed

- Formulas: `RATE` used the wrong sign on `fv`. `WORKDAY` and `NETWORKDAYS` could loop without end on out-of-range dates and now return `#NUM!`. `TEXT` now honours `[>n]` section conditions, `@` sections, `[$symbol-locale]` groups and fractional seconds, and carries the day when a time rounds up to midnight.
- A typed, pasted, filled or cleared value now replaces a formula held for that cell. Before, the formula still won on screen.
- The formula bar no longer commits to read-only, group, detail or server-side cells.
- Context menu Cut clears cells only after the clipboard write succeeds.
- Pasting one value over a range keeps tabs, newlines and quotes in that value.
- The header select-all checkbox ignores selected rows hidden by a filter.
- `applyTransaction` with `addIndex` no longer throws on very large batches. `getDistinctValues` reports `NaN` as blank.
- Pivot rows get distinct ids when a null group and the literal text `(Blank)` both occur.
- Smart fill handles negative numeric strings and long digit runs. Pasted text is read as a date only when it holds a month name, and zone-less datetimes keep their calendar date.
- Blank strings stay blank in number, currency and percent columns. False-like strings show as false in boolean columns.
- XLSX: underscores that start an `_xHHHH_` sequence are escaped on export, repeated headers get distinct keys on import, corrupt compressed data and bad row or column numbers reject with a clear error, and unclosed XML no longer takes quadratic time. CSV import keeps columns that share a header.
- Charts: negative values plot below zero, the axis scales to fractional data, and a lone pie slice draws as a full disc. Sparklines skip non-finite values.
- Kanban shows cards whose lane is not in the `lanes` prop. Gantt phase rows work from the keyboard.
- A pipeline hook that throws while being registered is removed. Natural-language filters work on columns named like sort or group commands.
- Custom element: columns derived from `src` data rebuild when its shape changes, edited boolean and numeric cells are coerced, a header row without `thead` is not imported as data, and empty number cells stay empty when hydrating a table.

### Notes

- `avg`, `min` and `max` over no numeric values now return `null` (`avg` used to return 0). Pivot cells with no matching rows are `null`, not 0.
- Row data objects are shared with the caller instead of copied. Treat them as immutable, or call `engine.invalidateCaches()` after mutating in place.
- Text such as `1.2.3` is no longer read as a date by numeric filter operators.

## [1.0.0] - 2026-12-10

First public release.

### Core (`@cobalt-grid/core`)

- `GridEngine` with memoised filter and sort stages, a fast path for single-cell edits, scoped recompute for column-only changes, `batch`, `applyTransaction`, `updateCells`, flex column sizing, O(1) row lookup by id and set-filter value lists.
- Sorting on precomputed typed keys, with rank tables for text and a natural-order fast path for ASCII strings.
- Compiled filter predicates for sixteen operators, compound AND and OR filters, and a cached quick search.
- Server-side row model integrated into the engine: block cache, request de-duplication, stale response handling, sort, filter and search pushdown, error state and retry.
- Formula engine with 206 Excel-compatible functions, lazy `IF`-family evaluation, per-pass memoisation, dependency tracking and cycle detection.
- Row grouping with aggregates, tree data from paths or parent ids, pivot tables, master-detail and cell spans.
- XLSX export with typed cells, number formats, styles, frozen header, autofilter, formulas, outline levels and multiple sheets. XLSX import. CSV import with delimiter detection and type inference. PDF, TSV, JSON, Markdown and HTML export.
- Undo history, smart fill for numbers, dates, weekday and month names and numbered text, Excel-style clipboard parsing and serialising, cell validation.
- Audit log and governed proposal workflow, JSON schema generation, natural-language query parser, column converters for AG Grid and MUI DataGrid.

### React (`@cobalt-grid/react`)

- `<CobaltGrid />` with row and column virtualisation, recycled row elements, memoised rows and delegated events.
- Scroll scaling for grids taller than the browser's maximum element height.
- Multi-range cell selection, fill handle, typed cell editors, type-to-edit, clipboard as TSV and HTML.
- Column menu with sort, pin, autosize, group and hide; condition and set filters; floating filters with quick operators; column chooser; group panel; context menu.
- Pinned columns, pinned top and bottom rows, column groups, cell flashing for live data, loading and empty overlays, skeleton rows for server blocks.
- ARIA grid semantics, full keyboard model, live announcements, reduced-motion and forced-colours support, `localeText` for every string.
- Seven themes: `obsidian`, `alpine`, `midnight`, `paper`, `liquid-glass`, `compact-terminal`, `high-contrast`.
- `IntegratedChart`, `Sparkline`, `KanbanView`, `GanttView`, `CalendarView`.

### Web Components (`@cobalt-grid/web-components`)

- `<cobalt-grid>` custom element with Shadow DOM, declarative `<table>` hydration and custom events.

### Project

- Demo site with ten demos and an overview page.
- Benchmark suite reporting medians, CI for Node 20 and 22, and a GitHub Pages workflow for the demo site.
