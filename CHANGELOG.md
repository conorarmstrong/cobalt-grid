# Changelog

All notable changes to Cobalt Grid are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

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
