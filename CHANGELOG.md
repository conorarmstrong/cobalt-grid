# Changelog

All notable changes to Cobalt Grid are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [1.6.5] - 2026-12-13

Fixes for 13 of 14 reported bugs, a smaller first load, and a minified stylesheet.

### Changed

- The React stylesheets ship minified from `dist/styles`. `@cobalt-grid/react/styles.css` is 62 KB, 10.5 KB gzipped, down from 79 KB and 13.8 KB. The import paths are the same.
- The React first load is 0.5 KB gzipped smaller and the element's 0.25 KB, from moving the floating filter operator, group show helpers, cell reference parsing and currency decimals out of it.
- `@cobalt-grid/core/internal/lazy` is a new internal entry for code only lazy parts use.
- `CHAR` and `CODE` use Windows-1252 for 128 to 159, as Excel does. `CHAR(128)` is the euro sign.

### Fixed

Core:

- With paging, a selected row that moves to another page no longer hands its selection to the row now at its old place. The active cell is cleared.
- Editing a tree id, parent or children field, or any cell while a custom filter test is active, runs the filter again, so tree filter modes and custom tests stay right.
- A `NaN` number cell counts as blank, so it no longer passes `gt`, `gte`, `lt`, `lte` or `equals`, and the (Blanks) choice of `in` and `notIn` matches it.
- A regex filter that hides overlapping alternatives inside a nested group, such as `((a|aa))+$`, is refused like `(a|aa)+`.

Formulas:

- A reference qualified with the sheet's own name, such as `=P!A1` on sheet `P`, recalculates when its cell changes.
- Only `DATE` adds 1900 to a year below 1900. Date text before 1900 is `#VALUE!`, and `EDATE` or `EOMONTH` before the first serial is `#NUM!`.
- `LARGE` and `SMALL` truncate k, and k below 1 is `#NUM!`.
- `SUMIF` and `AVERAGEIF` widen a short sum range to the criteria range's shape, as Excel does.
- `EOMONTH` and `EDATE` count Excel's 29 February 1900.

Custom element and sync:

- The element's editor reads `1,234.5`, `$12.50` and `(1,234.50)` as numbers on number, currency and percent columns, as the React grid and paste do.
- The sync client places an add or move whose anchor row arrives later in the same change event, including chains of such rows, and keeps later entries for a waiting row behind it.
- An emptied number cell in the element's editor stores `null`, as in the React grid.
- Shift+F2 pressed before the note code has loaded opens the note once it arrives, and no longer starts a cell edit.

Example servers:

- With row rules on, the Node server sends several adds in one event so a client applying them in order reaches the server's order.
- The PHP server counts row keys in characters, not bytes.

Not changed: unary plus stays a no-op, as in Excel, so `=+TRUE` is `TRUE`.

## [1.6.4] - 2026-12-13

Closes the two gaps left open in 1.6.3.

### Fixed

- A row put back by undo or redo during a deferred reorder hold goes to its sorted place among the held rows, even when it was deleted before the hold began. Rows edited during the hold are left out of the comparison, since they sit in their old places. New rows still go after the row before them in raw order.

### Changed

- The `core` size budget has the same headroom as the other packages, since CI runners gzip about 0.5% larger than macOS.
- A test covers smart fill when rows move in the same turn as the fill. The rendered state is updated in place before React renders, so the fill already read the live order. The test keeps it that way.

## [1.6.3] - 2026-12-13

Fixes for 18 bugs from an outside review, and a smaller first load.

### Changed

- `HistoryManager` `onUndo` and `onRedo` listeners fire after the step is applied, in the engine, React and the element, so they see settled counts and never hear of a step that was put back. `undo` and `redo` take a `deferEvent` flag, and `emitApplied` fires the listeners.
- `HistoryManager.replaceRowId` takes an optional `parentIdField`.
- Formula reference shifting, server block fetching, find, total row labels, paste coercion, clipboard parsing and export start moved into their own files. The React first load is 1.6 KB gzipped smaller and the element's 1.0 KB.
- Size budgets: the first loads and lazy leaks are tighter, and the whole `react` and `web-components` packages are a little looser.

### Fixed

Core:

- Auto row ids never collide with each other or with explicit keys, including repeated objects in nested tree data and explicit keys later in the same batch.
- `setTreeData` restores its previous state when expansion or the key check throws, so a retry works.
- `setRows` drops selected ids and expanded master rows for rows that are gone, so they no longer fill `maxSelectedRows`.
- A row put back during a deferred reorder hold returns to its held place, and the filter does not hide it.
- `HistoryManager.replaceRowId` rewrites `parentId` and the data parent field in held steps, so redo after a parent key swap keeps children under the new key.
- A cell or row write that throws during undo or redo puts the step back and rethrows, in the engine, React and the element.
- `setSelectionOptions` emits when the selection mode, select-all scope, `groupSelectsChildren` or `isRowSelectable` changes.
- The floating number filter reads grouped numbers such as `>1,000` as numbers.
- Date objects and `DATE()` agree for January and February 1900, and XLSX export writes those dates with Excel's leap-day offset.
- `SWITCH` matches a Date against an equal serial.
- Cell reads ignore members every object inherits, such as `toString` and `__proto__`. Getters on class rows still read.
- `startExport` is exported from `@cobalt-grid/core` again.
- A row deleted during a deferred reorder hold no longer counts as changed.

React:

- The select-all box is mixed only when a row inside its scope is selected.
- The Shift-select anchor is a row id, so sorting and filtering no longer move it, and pinned rows never set it.
- Smart fill reads and writes one live snapshot, and skips unchanged values.
- `inferColumnTypes` keeps the first sample with values even when it gave no type.

Custom element and sync:

- The element's editor stays with its row when rows move or sort, and Enter and Tab move from the row's current place.
- Blur, Enter and Tab no longer write an empty value when a select or date control rejected the original text. Choosing an empty option still saves it.
- The element's editor closes when its row is deleted.
- A multi-row move sends each row's `afterKey` from the final order.

## [1.6.2] - 2026-12-12

Sixteen roadmap features, fixes for the 26 bugs a review of them found, and a smaller first load for tree filtering.

### Added

- Bracket array-index field paths (`albums[0].title`, `matrix[1][2]`) for reading and writing cell values across core and React.
- Per-column sort collation options (`ColumnDef.sortCollation` with `SortSensitivity` and `SortCollationOptions`).
- Tree data filter match modes (`TreeDataConfig.filterMode`: `'strict' | 'includeParents' | 'includeChildren' | 'includeBoth'`).
- Nested-list tree data input (`TreeDataConfig.childrenField` and `TreeDataConfig.getSubRows`).
- State slice subscriptions via `GridEngine.subscribeSelector` and React `useGridSelector`.
- Undo and redo events (`HistoryManager.onUndo` / `onRedo`, `GridEngine.onUndo` / `onRedo`, and React `CobaltGrid` / `useCobaltGrid` `onUndo` / `onRedo`) plus `pushUndoAction` on `GridEngine`, `useCobaltGrid`, and `CobaltGridApi`.
- Automatic column inference when `columns` is omitted or empty in `GridEngine`, `useCobaltGrid`, and `<CobaltGrid />`, plus `inferColumnsFromRows` in core.
- Configurable SSR starting viewport dimensions via `CobaltGridProps.initialViewportSize` (`ViewportSize`, default `960 × 420`).
- Programmatic rectangular range reads via `GridEngine.getRangeValues`, `CobaltGridApi.getRangeValues`, and `extractRangeValues`.
- Per-column formula opt-in/opt-out via `ColumnDef.formulas` and `isColumnFormulaEnabled`.
- `hideHeader` prop on `<CobaltGrid />` and `hide-header` / `hideHeader` on `<cobalt-grid>` to omit the header row while preserving layout, ARIA row counts, and keyboard navigation.
- Row hiding without filters via `GridOptions.hiddenRowIds`, `CobaltGridProps.hiddenRowIds`, and `GridEngine` methods (`setHiddenRowIds`, `hideRows`, `showRows`, `getHiddenRowIds`, `isRowHidden`).
- Configurable blank detection (`isBlank?: IsBlankFn`) on `GridOptions`, `ColumnDef`, `FilterParams`, and `CobaltGridProps`.
- Exact BigInt / large whole-number filtering (`filterType: 'bigint'`) and sorting beyond `Number.MAX_SAFE_INTEGER`.
- Native cell text selection via `CobaltGridProps.enableCellTextSelection`.
- Selection limits via `maxSelectedRows` and `maxSelectedCells` on `GridOptions`, `GridEngine`, and `CobaltGridProps`.

### Changed

- Tree `filterMode` expansion loads with the enterprise part, not the first load. `RowPipelineHook` gains an optional `treeFilter` member.
- `HistoryManager` takes an optional `onChange` callback and has `cancelUndo` and `cancelRedo`.
- `computeSmartFill` takes an optional `options.isFormulaColumn`.
- `GridEngine.setColumns([])` infers columns from the rows again, as an empty list does at creation.

### Fixed

Core:

- `toggleGroupSelection` deselects a group capped by `maxSelectedRows`, and emits nothing when nothing changed.
- Auto row ids no longer collide after `setRows` or `setTreeData` with nested children.
- `replaceRowId` moves nested tree `parentId` values and `hiddenRowIds` to the new id.
- `restoreState` no longer turns off column inference.
- Deferred reordering releases its hold when `treeData.filterMode` changes. Rows added during a hold follow the tree filter mode.
- An undo or redo listener that throws no longer skips the others or leaves the stacks out of step with the grid.
- `canUndo` and `canRedo` subscribers hear about dropped, stale and no-op steps.
- A custom undo action that throws goes back on its stack, and the error is rethrown.
- `destroy()` clears `onUndo` and `onRedo` listeners.
- `in` and `notIn` filters match a literal empty string by value when `isBlank` does not count it as blank.
- Smart fill no longer shifts `=...` text in columns where formulas are off.
- `a.0.b` and `a[0].b` count as the same field path, so edits through either re-sort and re-filter.
- `extractRangeValues` returns `[]` for NaN or infinite coordinates.
- `in` and `notIn` with the filter panel's `null` blank marker match rows a custom `isBlank` counts as blank.
- Changing `maxSelectedRows` emits, so the select-all checkbox refreshes.

React:

- Row changes made by a custom undo action are not recorded as new steps, so its redo survives.
- `onBeforeAction` no longer throws on a bigint filter value.
- `persistState` keeps saving with a bigint filter, and restores bigint filter values.
- `useCobaltGrid({ columns: [] })` keeps inferred columns when `[]` is a new array each render.
- `getRangeValues` reads bounds, headers and values from one state.
- `onHeaderClick` and `onHeaderContextMenu` work again after `hideHeader` is toggled.
- The filter panel refreshes when `isBlank` changes, and shows `(Blanks)` checked for custom blanks.
- Inferred columns refresh when `inferColumnTypes.infer` returns more than `dataType` or `title`.
- `initialViewportSize` clamps positive sizes below 1 pixel to 1.
- `useGridSelector` no longer writes refs during render, and keeps an equal result identical with an inline selector.

## [1.6.0] - 2026-12-12

The API is settled for the first npm publish, and the bugs found by four code reviews are fixed. This release breaks code written against 1.5. Nothing is on npm yet, so there are no deprecated aliases. Each break is listed below.

### Breaking

Core:

- `filterValueKey`, `foldCase`, `naturalCollator`, `RowPredicate`, `filterConditions`, `COMPONENT_FILTER_OPERATOR`, `compileColumnFilter`, `evaluateColumnFilter`, `evaluateCompoundFilter` and `QuickSearchCache` move to `@cobalt-grid/core/internal`, which semver does not cover.
- `buildGroupedRows`, `buildTreeRows`, `buildPivotTable`, `PivotResult`, `interleaveMasterDetailRows` and `ServerSideRowModel` are no longer exported. `createEnterprisePipelineHook` and `EnterpriseLabels` stay.
- `filterRows(rows, columns, query, options?)` takes a `FilterQuery`. A `GridState` or a `ServerBlockRequest` can be passed as it is. The seven-argument form is gone.
- `PivotConfig.expandedRows` is `expandedGroups`, and `defaultRowsExpanded` is `defaultExpanded`.
- Every core writer takes `(rows, columns, options?)`. `exportToJSON` takes `{ pretty }` in `JsonExportOptions`. `exportToPdfBytes` takes `title` in `PdfExportOptions`. `exportToXlsxBytes` and `exportToXlsxStream` no longer take a sheet name string: pass `{ sheetName }`. A non-object options argument throws.
- The core CSV `ExportOptions` is `CsvExportOptions`.
- `XlsxStreamSheet` takes only the options the streaming writer honours, `XlsxStreamSheetOptions`. The others are a type error.
- `parseInlineMarkdown` returns the text of a link to an unsafe address, such as `javascript:`, and no link node.
- `ColumnFilter.operator`, `FilterCondition.operator` and `FilterProblemReport.operator` are `FilterOperator | (string & {})`, because custom operator keys are stored there. A `switch` over them needs a `default`.
- `generateStateSchema` output changed. Column keys use `anyOf`, `filters.items` is closed, `pinnedColumns` lists each key, and `uniqueItems` and `propertyNames` are gone. Column titles are quoted data, cut to 60 characters.
- `SerializedGridState.version` is 2. It adds `compoundFilter`, `treeData` and `columnTotals`, and `pivot` is a `SerializedPivotConfig` without `processColumn`. Version 1 states still restore.

React:

- A state prop given a value and no callback is applied on mount and again whenever its value changes. It was applied only on mount, or never again for `zoom`, `density`, `expandedDetailRows` and `sideBar.open`. With its callback, the prop is fully controlled.
- `defaultZoom`, `defaultDensity`, `defaultExpandedDetailRows`, `sideBar.defaultOpen` and `defaultActiveSheetId` are removed. Use the value prop on its own.
- `onSelectionChanged` is `onSelectedRowIdsChange`.
- `onCellNotesChange` is `(notes, { rowId, colKey, text })` and `onMergedCellsChange` is `(merges)`, so a state setter can be passed straight in.
- `oldValue` and `newValue` are `before` and `after` in `EditChange`, `HeldEdit` and `BeforeCellChangeParams`. `HeldEdit` is `CellMutation & { row; column }`.
- `PasteBeforeParams.startRow` and `startColumn` are `rowIndex` and `colIndex`.
- `onRowMoved` is removed. Use `onRowsMoved`.
- `getContextMenuItems` is removed. Use `contextMenuItems(params, defaults)`.
- `renderOverlay` takes one `OverlayParams<T>` object with `kind`, `api` and `defaultNode`.
- `onCellValueChanged` gets the core `CellChangeSource`. React no longer exports its own.

Custom element and Vue:

- `cobalt-cells-changed` reports `source: 'formulaBar'` for a formula bar edit and `'cut'` for a cut. They were `'edit'` and `'clear'`. The Vue `CellsChangedDetail.source` is the core `CellChangeSource`.
- The packages depend on the exact version of `@cobalt-grid/core`, and of `@cobalt-grid/web-components` for Vue. All packages release together.

### Added

- `context` grid option. Column callbacks such as `valueGetter`, `valueFormatter`, `comparator` and `cellClass` get it as their last argument, and the engine has `getContext` and `setContext`. The React `context` prop is passed to it. Keep the object stable, because a new one works the rows out again.
- XLSX export writes hand-made merges through `merges`, and cell notes as Excel notes through `notes`. The React grid writes its `mergedCells` when `mergeCells` is on, and its `cellNotes` with `notes: true`.
- CSV and TSV export write grouped column headers with `groupHeaders: true`, as XLSX does.
- `ExportKind` has `'markdown'`. Copy as Markdown reports it to `onBeforeExport`.
- `safeHref`, `FilterQuery`, `JsonExportOptions`, `SerializedPivotConfig` and `CellChangeSource` (with `'drag'`) are exported from core.
- The element's `exportCSV`, `exportJSON`, `exportXLSX` and `exportPDF` take options: the writer's options plus `skipRow` and `processCell`. The Vue handle passes them on.
- The Vue wrapper declares `locale`, `currency`, `dir`, `floatingFilters`, `rowHeight` and `localeText`, has `selectedRowIds` on its handle, and re-emits every `cobalt-*` event with a typed detail.
- `HistoryManager.pushAction`, `HistoryAction`, `rowChangesFromEvent` and `placeRows` in core.

### Changed

- `onCellValueChanged` reports the real source: `'toggle'`, `'formulaBar'`, `'rowEdit'`, `'cut'`, `'revert'` or `'drag'`.
- `cobalt-zoom-change` fires on every real change, including when the `zoom` property is set.
- Pivot plans, columns and rows are kept between recomputes. Paging a 300,000-row pivot took about 190 ms and is now instant, and pivot columns keep their identity.
- `getFilterFacets` keeps its answer until its inputs change and shares the quick search cache. Server group rows are found through an index, not a scan.
- Status bar stats for a selection over 2,000 cells appear when the selection stops changing. The stats cap is 50,000 cells, down from 250,000.
- Copying more than 100,000 cells puts plain text on the clipboard without the HTML table.
- XLSX export with merges on a million rows takes about 3.7 s, down from 8.5 s, with half the memory.
- The formula sheet no longer checks every row on each view change, only when a formula reads the view.
- `restoreState` drops a repeated column key in `columnOrder`, `hiddenColumns` and `grouping.columns`.
- The codemod renames AG Grid's `onSelectionChanged` with no parameters to `onSelectedRowIdsChange`, and its hints describe the new controlled-prop rule.
- The benchmark guard compares against a baseline made on a GitHub runner.
- `docs/SUPPORT.md` describes lockstep releases.

### Fixed

Core and sync:

- `serializeState` output survives `structuredClone` and JSON.
- `restoreState` restores every pivot setting, the compound filter, tree expansion and column totals. It clears `expandLevel` when the saved state has none, and adds back columns missing from a saved `columnOrder` so they can still be moved.
- A total chosen from the column menu is kept by `serializeState`.
- Select-all with the `'filtered'` scope covers the filtered rows of grouped, tree and pivot grids.
- Select-all with `isRowSelectable` on a server source no longer scans the sparse row array, which could take minutes.
- `applyExternalUpdate` writes through the column `field`, including dot paths.
- `setPageSize` and `setPagination` keep the page size between 1 and 10,000 and ignore `NaN`.
- A server `blockSize` of 0 or a fraction no longer hangs the grid.
- `replaceRowId` keeps user pins and row heights. `removeRows` with unknown ids does nothing.
- `updateCell` runs `externalFilter` again, so an edited row that stops passing it leaves the view.
- `bigint` columns aggregate. `sum`, `min` and `max` stay `bigint` and `avg` is a number, in groups, trees, totals and pivots.
- The server data source cache works again after `refreshServerSide`.
- A refresh or `invalidate()` skips every block cached before it, not only the first block fetched again.
- A server grid in cursor mode no longer keeps old rows on show while it waits for a page it cannot fetch.
- `relative` date filters count from the new day after midnight, in the grid and in the server block cache.
- `restoreState` drops malformed pivot filters and unknown value aggregations, and rolls back when the recompute fails. With `only: ['filters']` it keeps the compound filter.
- Filter facets and pivot columns follow the new day for `relative` filters.
- `applyExternalUpdate` writes pushed values as data and does not run `valueSetter`.
- Pivot columns keep their identity across data changes when column subtotals are on.
- Changing a server group row's key no longer hides another cached row with the same id.
- `@cobalt-grid/sync` sends `relative` filters using the column's `filterParams.weekStartsOn`, and no longer ships its test helpers in `dist`.
- Undoing or redoing a row delete or add puts the row back beside its old neighbours, even after other rows have been added, removed or moved.

React:

- Merging and unmerging cells, and adding, changing or removing a note, are undo steps.
- Undoing or redoing a merge changes only that merge, so merges replaced from outside survive.
- A value-only `activeSheetId` for a sheet added later is applied once the sheet exists.
- The status bar no longer shows the last large selection's stats while a new one settles.
- A refused group band toggle stays in step with the columns under a controlled `columnState`.
- `api` keeps its identity with inline `renderFullWidthRow` and `isFullWidthRow`.
- Drag-select and fill-drag no longer lose their `mouseup` listener when rows change mid-drag.
- `onBeforeAction` is asked for row moves by mouse, key and touch, for Show all and Hide all, for filter Cancel and for collapsing a group band.
- Copy as Markdown goes through `onBeforeCopy` and `onBeforeExport`. With `exportAllFromServer`, `onBeforeExport` is asked before the server fetch.
- Right-clicking a pinned row before the menus have loaded opens the grid menu, not the browser menu.
- The HTML clipboard flavour no longer carries the formula loading mark.
- `quickSearch`, `sortModel`, `filters` and the other value props are no longer ignored after mount, and a controlled `quickSearch` no longer makes the toolbar search box jump back.
- `persistState` no longer leaves a hydrated grid hidden.
- `api` keeps its identity when `localeText` is an inline object.
- `aria-activedescendant` is set only while the active cell is drawn.
- Ctrl+Enter over a large selection no longer reads and looks up every old value when `checkEdits` is not set. A 10,000-row fill near the end of a million rows took 18 seconds.

Custom element and Vue:

- `v-model:rows` no longer resets the grid when the emitted rows come back through a ref.
- `columns`, `rows`, `localeText` and `zoom` set before the element is defined are applied, and win over inline JSON.
- Inline JSON is read once, so moving the element no longer wipes edits.
- An edit made before the editing code has loaded reports its change in `cobalt-cells-changed`.
- An export option passed as `undefined` keeps its default.

Docs:

- `docs/API.md` lost its corrupted `selectAllScope` row and its repeated `localeText`, `floating-filters`, server source and grouping rows.

## [1.5.1] - 2026-12-12

Smaller first loads, with no change to the API. The React grid's first load is 8.4 kB smaller (2.6 kB gzip) and the custom element's 3 kB smaller (0.6 kB gzip).

### Changed

- The React grid loads the code that writes export files on the first export, or with `preload('export')`. The cell and export menu entries load with the menus, and the chart's data model with the chart.
- The custom element loads the `paper`, `midnight`, `liquid-glass`, `compact-terminal` and `high-contrast` themes when first used. Until they arrive the grid shows the default theme. Call `preload('themes')` to have them ready. The element's `preload` takes `'themes'` as well as the core part names.

### Fixed

- Two end-to-end tests that could read the page before it was ready: the saved layout test in Firefox and the pivot subtotal test in WebKit.

## [1.5.0] - 2026-12-12

Smaller bundles again. The React grid's first load is 11.7 kB smaller (1.9 kB gzip), the custom element's 17.2 kB smaller (3 kB gzip) and core 12 kB smaller (1.4 kB gzip).

### Changed

- `formulasPart`, `exportPart`, `enterprisePart`, `textPart`, `createLazyPart` and `LazyPart` move from `@cobalt-grid/core` to `@cobalt-grid/core/internal`. They are plumbing for the grids. `preload`, `CorePart` and `LazyStatus` stay public.
- The formula sheet's evaluation and result cache load with the formula engine, not with the grid. Binding, showing and exporting formulas still work before it arrives.
- Private members of the engine, the formula sheet, the element and the sync client are native `#private` fields, which minifiers shorten. `GridEngine`, `FormulaSheet`, `FormulaEngine` and `SyncClient` tell Vue not to wrap them, so `ref()` and `reactive()` leave them alone. Do not wrap grid objects in any other `Proxy`.
- `FormulaSheet.attachEngine` throws a clear error when given an engine from another copy of `@cobalt-grid/core`.
- `FormulaSheet.engine` is read-only. Set it with `attachEngine`, which also gives the sheet its evaluator.

## [1.4.1] - 2026-12-12

Smaller first loads, with no change to the API. The custom element's first load is 8.2 kB smaller (3 kB gzip) and the React grid's 6.6 kB smaller (1.8 kB gzip).

### Changed

- Undo history, smart fill, the clipboard helpers and the selection statistics moved out of `spreadsheet-engine` into files of their own, so a first load no longer carries them. Every export keeps its name.
- The element's Markdown copy, and the React grid's smart fill and remote cursors, load when they are first used. The grid starts loading the smart fill when it is made. Called from code before it arrives, `applySmartFill` fills once it has and returns all zeros.
- The panels' column search box and show and hide all buttons, the popup placement of the drop-down editors, and the lazy editor stand-in are each written once.
- Development warnings are left out of the standalone element bundle. Apps that bundle the packages themselves still get them in development.
- The size check fails when code that only on-demand parts use reaches a first load, and reports the stylesheet.

### Fixed

- The clear buttons in search and filter boxes are named "Clear text", so they no longer share a name with the filter Clear button. That broke the browser tests of 1.4.0.
- A fill that cannot load its code says so, and a fill queued before the code arrives does not run once the grid has gone.
- The element's Markdown copy says so when its code cannot load.

## [1.4.0] - 2026-12-12

The 124 "Next" items of the roadmap, eleven small "Later" items, and fixes from a review of export and import. Almost all are React only: the custom element gets what comes from core. See [Not in the element](docs/API.md#not-in-the-element).

### Changed

- Grouping, tree data, pivot tables, detail rows and server-side rows load the first time a grid uses them. Until then the grid shows its loading state, never the rows ungrouped. A server render of such a grid shows the loading state.
- Typing with an input method, such as for Chinese, Japanese or Korean, opens the cell editor.
- Edits, undo and redo, and the size of a selection are said aloud through the live region.
- Ctrl+Shift+D still fills down, as before. Fill up, right and left have no key until `keyboardShortcuts` gives them one.
- `grandTotal` on a server-side grid now asks the server for totals: requests carry `aggregates`. Before, the option did nothing there.
- A new `serverSide` object passed on each render no longer reloads the rows. To change the source, call `engine.setServerSide` or give the grid a new `key`.
- Types are wider: `FilterOperator` has `relative`, `ServerAggregate.fn` and the aggregation names have the new statistics, and `CellDataType` has the new cell types. Code that covers every case must allow for them.
- `@cobalt-grid/sync` sends a relative date filter as the dates it covers.
- Node 22 is the lowest supported version. See [docs/SUPPORT.md](docs/SUPPORT.md) for React, Node and browser support.
- XLSX import returns the cached result of a formula again, as it did before 1.3. Pass `formulas: 'text'` for the formula text.

### Added

- **Columns.** Multi-sort rules, selecting columns from their headers, header heights, locks on position, pinning and visibility, switches for pinning, hiding, grouping, pasting and filling, columns shown only while their group is open or closed, autosize options, drag to pin or hide, wrapped and vertical headers, `headerComponent`, resetting columns and restoring part of a layout. Footers, `context` and column `meta`, inferred types, calculated columns from an expression, and cells for tags, links, images, avatars, buttons, masked text and Markdown.
- **Rows.** Drag several rows, by any part of the row, between grids, and into another group or parent. Row locks and keyboard moves, resizing rows, stripes and grid lines, density, pinning rows from the menu and with the selection, detail rows that size to their content or open one at a time, full-width rows, and overscan settings.
- **Selection and grouping.** Expand and collapse to a level, the scope of select-all and select-all over server rows, selecting a group with its rows, fill up, right and left with your own fill rules and a double-click to fill, grouping by year, quarter, month or a function, group row renderers, median, standard deviation, variance, range and unique values, totals chosen from the column menu, totals as a percentage, and copying selected rows.
- **Editing.** What starts an edit, where Enter and Tab go and what clicking away does, edits started and stopped from code, number limits and steps, drop-down options that depend on the row, Ctrl+Enter over the selection (`fillSelectionOnCtrlEnter`), and editors for long text, sliders, steppers, colours, masks and several values. Edits your app makes (`onCellEditRequest`), edits held until saved or reverted together, a server check before saving, and record forms for editing and adding rows.
- **Filtering.** Search options, accent folding, your own filter, filter settings with Apply and Reset, relative dates, sliders, date ranges, autocomplete and tick boxes, value counts, value lists from a server, an operator picker on floating filters, a filter builder with nested groups and a filters panel.
- **Pivot tables.** Sorting and changing the columns a pivot makes, a pivot switch, the records behind a cell, row and column subtotals, opening and closing groups, filters by label, value or top N, and a pivot panel.
- **Server data.** A callback for load errors, keeping old rows on show while new ones load, cache lifetime and your own cache, totals from the server, pages by number or cursor, exporting every row, and server-side tree data.
- **Export and charts.** Grouped headers, shaping values and skipping rows, frozen columns and outlines, merged cells, links and pictures in Excel, events before and after an export, `printGrid`, stacked and donut charts, and saving a chart as a picture.
- **Spreadsheet.** Coloured references, clicking cells into a formula, function suggestions, notes on cells, merging cells by hand, named ranges, and conditional formatting that users set.
- **Panels and theming.** Your own icons, toolbar and status bar items, tooltips, a strict content security policy and CSS layers, layouts saved to browser storage, full screen, and a side bar with columns, filters and pivot panels.
- **Keyboard and access.** Scroll, viewport and first-draw events, reading and restoring the scroll position, changing or turning off shortcuts, a callback that decides where the keyboard moves, actions that can be stopped before they happen, and reaching controls inside cells.
- **Developer experience.** Settings that follow props after mount, queued transactions, test ids and helpers, development warnings, plugins, and replaceable toolbar, formula bar and status bar.
- **Languages and tools.** Twelve more language packs, not yet checked by native speakers: Italian, Portuguese, Dutch, Polish, Russian, Turkish, Japanese, Korean, Simplified Chinese, Arabic, Hebrew and Swedish. A JSON Schema of the grid state for a model to fill in, a skill file and a private docs server for coding assistants, and an accessibility report in `docs/ACCESSIBILITY.md`.
- `engine.forEachRow`, `forEachFilteredRow` and `forEachVisibleRow` walk all rows, the filtered and sorted rows, or the page that shows. Return `false` to stop.
- A column's `sortByAbs` sorts numbers by absolute value, so `-5` comes after `3`.
- `readOnly` makes the whole grid read-only. It blocks typing, the formula bar, checkboxes, paste, cut, Delete, fill, row edits, record forms, row drags, and adding or removing rows. Copy, sort and filter still work.
- `clipboardJson` copies the selected rows as a JSON array of records and pastes a JSON array of records into the columns they name.
- `onColumnFilterChanged` reports one column's filter when it is set, changed or cleared. `onFilterOpened` and `onFilterClosed` report the column menu's filter tab and the side bar's filters panel. `<cobalt-grid>` raises `cobalt-column-filter-change`.
- `onGroupOpened` and `onGroupClosed` report a group or tree node opening or closing, including through `expandToLevel` and server-side groups, with its `groupKey` and `level`. `<cobalt-grid>` raises `cobalt-group-open` and `cobalt-group-close`.
- `api.getCellAtPoint` finds the cell under a point on the screen. `api.getCellRect` gives the box of a cell, for rows that are drawn and rows that are not.
- Clear buttons in the quick search, the toolbar search, floating filters, the filter menu, the filters panel, the filter builder and the columns search. The button empties the box through the normal change path and takes its name from the new `clearInput` text.
- `headerCheckAll` on a `boolean` column puts a check-all box in the header. It sets every editable cell of the filtered rows as one undo step, asks `onBeforeAction` with the new `checkAll` action, goes through `onBeforeCellChange`, and shows a mixed state.
- `highlightHoveredColumn` tints the header and cells of the column under the pointer, with the new `--cg-col-hover` variable.
- `copyButton` on a column shows a small button in each cell that copies it through the normal copy path.
- `formulas: 'text'` on XLSX import returns formula text instead of the cached result. `workbookFromXlsx` uses it.

### Fixed

- The side bar's columns panel, drags to pin or hide, and the toolbar's Clear filters are asked through `onBeforeAction` like the rest.
- Striped rows no longer hide the colour of selected, group and total rows.
- Masked values no longer show in group labels, value counts or announcements.
- XLSX export: merged cells no longer overlap when a `colSpan` meets a column that a `rowSpan` covers. A `rowSpan` no longer runs across a group row or drops a cell.
- `skipRow` now removes rows before formula references are written, so formulas still point at the right rows.
- `processCell` is given what a formula computes. A formula cell it leaves alone stays a formula in XLSX. Only cells it changes become text.
- The grid writes XLSX files of more than 50,000 rows in chunks, using about half the memory. Exports with merged cells, links, pictures, frozen columns, group headers, extra rows or column outlines keep the one-piece writer. A second export cannot start while one streams.
- XLSX import caps one part at 256 MiB and all parts together at 512 MiB.
- XLSX export caps pictures at 1,000 and 32 MiB per file, and stops decoding pictures once a cap is reached.
- The streaming XLSX writer opens the sheet part with ZIP64, so a sheet past 4 GiB no longer fails part way.
- Masked columns no longer export their raw value as a link or a picture.
- A `__proto__` column in CSV or XLSX import, or in JSON export, stays a normal column.
- An invalid `created` date no longer throws, and control characters are stripped from sheet names.

## [1.3.1] - 2026-12-11

### Changed

- Pasting or filling many cells in a server-side grid is far faster. 2,000 cells take about 2 ms, down from 500 ms.
- Excel exports of columns with a `cellStyle` take about a third less time.

### Fixed

- `<cobalt-grid>`: the filters of `datetime`, `time` and `bigint` columns offer date and number conditions.

## [1.3.0] - 2026-12-11

### Changed

- `<cobalt-grid>` grids that can be edited now take undo, redo, paste, cut, Delete and a fill handle with no new attribute. `no-fill-handle` turns the handle off.
- `<cobalt-grid>` shows a `select` column's label in place of its value.
- Excel exports carry the colours and fonts of a column's `cellStyle`. Pass `styles: false` to leave them out.
- `exportAs` takes options. `applySmartFill` and `commitCellEdit` return what happened.
- `ServerBlockResponse.totalRows` is optional, so code that reads it must allow for that.
- Types are wider: `groupHeader` may be a list of names, and `dataType` has five more values. Code that covers every case must allow for them.
- `@cobalt-grid/sync` reports a filter that uses OR as an error. It ignored it before.
- With group headers, `aria-rowindex` and `aria-rowcount` count their rows.

### Added

- **Touch and pen.** Resize and move columns, move rows, select, fill, edit and open menus by finger. Any drag scrolls at the edge of the grid.
- **Columns.** `groupHeader` takes a path for several header rows. `defaultColumn` and `columnTypes`. `sortCycle`. `fitColumns`. Column types `datetime`, `time`, `bigint`, `object` and `actions`.
- **Rows.** `getRowClass`, `getRowStyle`, `getRowHeight`, `rowSpacing`, `rowNumbers`, `selectionMode`, `selectRowOnClick`, `isRowSelectable`, and `height="auto"` with `minHeight` and `maxHeight`.
- **Editing.** `onCellEditStart`, `onCellEditStop` and `onBeforeCellChange`, `invalidEdits`, `valueParser`, searchable drop-downs with `searchable` and `loadOptions`, and `editMode="row"`.
- **Filtering.** Several conditions on a column, joined by AND or OR. `filterOperators`, `filterComponent` and `filterTest`. Combined filters go to the server as `compoundFilter`.
- **Find.** `enableFind` opens a find bar with Ctrl+F. `api.find`, `findNext`, `findPrevious` and `closeFind`.
- **Clipboard.** `onBeforeCopy`, `onBeforeCut`, `onBeforePaste`, `onBeforeDelete`, `processCopyValue`, `processPasteValue` and `pasteAddsRows`.
- **Export.** Choose all, selected or the page's rows, and which columns. `exportable: false` keeps a column out.
- **Totals.** `groupTotals` and `grandTotal`.
- **Server-side rows.** `updateRows`, `addRows` and `removeRows` make a server-side grid editable. A response can leave out `totalRows` and give `hasMore`.
- **Events and menus.** Events for cells, headers, groups, keys and columns. `activeCell` and `cellSelection` can be controlled. `contextMenuItems` and `columnMenuItems` change the menus, with submenus. `renderOverlay`, `renderLoadingCell`, `pageSizes`, `autoPageSize`, `pageButtons` and `renderPager`.
- **Accessibility.** `aria-label` and other attributes reach the grid, and `rowHeader` marks a column as row headers.
- **`<cobalt-grid>`.** Undo, paste, fill, row selection, a cell menu, a formula bar and an export menu. Built-in and custom cell renderers, spans, pinned rows, detail rows, group bands, a group panel, moving columns by drag, header keys and `serverSide`. `@cobalt-grid/vue` has cell and detail slots.

### Fixed

- Right to left: number columns were drawn away from their headers.
- JSON export no longer fails on a big integer.
- Swapping or removing a server-side source no longer leaves edits going to the old one.
- A CSV of formula cells is right when the grid is sorted.
- Deleting selected rows reports the new selection.

## [1.2.5] - 2026-12-11

### Fixed

- `CalendarView`: moving an event by keyboard no longer jumps back to the month the event began in.
- `CalendarView` with `onCreateItem` alone: clicking an event no longer adds one.
- `KanbanView`: choosing a lane in the edit box gives the lane as the data holds it, so a number stays a number.
- Opening and saving an item no longer reports text that only had spaces around it.

## [1.2.4] - 2026-12-11

### Added

- Items can be added, changed and deleted in `KanbanView`, `GanttView` and `CalendarView`, with `onEditItem`, `onCreateItem` and `onDeleteItem`. Views without them stay as they were.
- `CalendarView`: events can be dragged to another day, and `endField` draws an event on every day it covers.

### Changed

- The calendar's seven columns are always the same width.

## [1.2.3] - 2026-12-11

### Added

- Zoom from 50% to 200%. Set `enableZoom` on the React grid, or `zoom-control` on `<cobalt-grid>`, for Ctrl and the mouse wheel and a slider. `zoom`, `defaultZoom`, `onZoomChange` and `setZoom` control it from code.

### Fixed

- Dragging a column edge follows the pointer when the page puts the grid inside its own `zoom` or `scale()`, and automatic row heights are right there too.

## [1.2.2] - 2026-12-11

Nothing changes in the packages. The build workflows use actions that run on Node 24, and a release with no npm token skips publishing.

## [1.2.1] - 2026-12-11

### Fixed

- `cobalt-grid.css` is one file again. It imported `cobalt-workbook.css`, so a copy of it alone asked for a stylesheet that was not there.
- Excel export is three times faster. It had been slow since 1.1.1.

## [1.2.0] - 2026-12-11

The grid now downloads its larger parts when they are first needed. A page that uses `<CobaltGrid />` starts with 75 kB gzipped instead of 108 kB, and `<cobalt-grid>` with 56 kB instead of 84 kB.

### Breaking

- Formula results are not there the moment a grid first appears. Cells show `…` until formulas load. Call `await preload('formulas')` before you render if code reads them at once, and on both sides of a server render.
- `<cobalt-grid>` and the Vue wrapper: `exportXLSX()` and `exportPDF()` return promises.
- `useCobaltGrid` and the grid API: `formulaEngine` is `null` until formulas load. Use `await loadFormulas()` to get it. `exportAs` returns a promise.

### Added

- `preload()` fetches parts early, all of them or the ones you name.
- `@cobalt-grid/web-components/standalone`, for a page with no bundler: one script that fetches the rest from the folder beside it. The single-file bundle is still there.
- A message when a part cannot be downloaded, with Retry for formulas.

## [1.1.2] - 2026-12-11

### Changed

- Typing into a percent cell works as in Excel: `12.5`, `12.5%` and `0.125` all store `0.125`. A number below 1 is the ratio and any other a percentage. The editor and formula bar open on `12.5%`. Percent filters and natural-language queries read numbers the same way. Pasting, stored values and saved filters are unchanged.
- `importFromXlsx` throws for a `sheet` that does not exist. It used to return no sheets.
- Regular expression filters refuse patterns that could freeze the page. The rules are in the API reference, and some harmless patterns are refused as well.
- PDF export from the grid uses A4 unless the locale is for the US or Canada, or none is set.
- A plain row with a column named `data` is no longer taken for a wrapped `GridRow`.
- `<cobalt-grid>` draws booleans as checkboxes, and edits dates and choices with proper controls.
- The PHP example sends no CORS headers once `CG_TOKEN` is set, unless `CG_CORS_ORIGIN` names a site.

### Added

- Paste says what it left out: `pasteTSVAt` returns counts, `CobaltGrid` has `onPasteResult`, and the grid shows a short notice. The notice also covers clipboard failures and exports that were cut short.
- Text that a number or date column cannot read is kept, with a warning on the cell.
- `importFromCSV` and `importFromXlsx` return `warnings`. `importFromCSV` takes `decimal: ','`. XLSX writers take `onTruncate`.
- `locale` now reaches sorting, searching, formula dates, the status bar, charts, and the Kanban, Gantt and calendar views, which take `locale`, `localeText` and `weekStart`. Every fixed word in the React grid, its views and group and pivot labels goes through `localeText`. Natural-language queries read column names in any script.
- `validateFilter` and `engine.getFilterProblems()` say why a filter does nothing, and the grid marks its input. `restoreState` checks saved state and returns what it dropped.
- `<cobalt-grid>`: validators run, right-to-left layout, and safe import on a server.
- Codemod: `--strict`, and reports for skipped folders, `.vue` and `.html` files, and columns added later.

### Fixed

- Context menu Copy and Cut work on pages with no secure context. Dates and formula-like text copy to Excel as they are.
- The grid's CSV download holds the results of formulas.
- A Gantt row or calendar event with an unreadable date is shown and marked, not placed on a made-up day or dropped.
- `SyncClient` reports rows added while it was stopped, resyncs rather than hold unlimited events, and no longer trusts bad limits or keys from a server. A WebSocket error with no mutation id settles pending mutations.
- Columns and tree nodes named `constructor` or `__proto__`.
- Example servers: presence entries are bounded, and Postgres pool errors are logged.

### Security

- GitHub Actions are pinned to commits. In the release workflow only the publishing job can sign, and it runs no project code.

## [1.1.1] - 2026-12-11

Fixes from the first integrator, and from a search for other faults of the same kinds.

### Changed

- CSV and TSV export put a quote before text that starts with `=`, `+`, `-` or `@`, so a spreadsheet program does not run it. Pass `sanitizeFormulas: false` for the old behaviour. Numbers are left alone.
- XLSX export writes a formula live only if it uses built-in functions and cells in the same workbook. Others become text. The `formulas` option takes `'safe'`, `'all'` or `'none'`.
- A filter on a date column compares days.
- The Node example server refuses WebSockets and cross-origin requests from other sites once `authenticate` is set. The PHP example has its reset endpoint off unless `CG_CONFORMANCE=1`.

### Added

- `locale` and `currency` on the grid, on columns and on `<cobalt-grid>`. Numbers typed and pasted are read the way the locale writes them.
- `<cobalt-grid>` raises `cobalt-load` and `cobalt-load-error`, has `loadError`, and shows a message when a load fails. `loadFromUrl` resolves to a boolean.

### Fixed

- Dates no longer shift by a day in cells, editors, the clipboard, Excel, formulas, filters, smart fill, the calendar and Gantt views, and sync.
- `Date` values group, pivot, search and export as dates. `min` and `max` work on date columns. A set filter on dates lists each day once and survives being saved. Impossible dates such as 30 February stay as text on import.
- A set filter on a column of more than 5,000 values no longer hides rows whose value it did not list.
- Paste and fill in a server-side grid no longer report changes that were not made. `SyncClient` reports an edit to a row it does not hold.
- Currencies with no decimals, such as yen, show none. CSV import detects `;` in files with decimal commas. The grid's CSV download opens in Excel with accents intact.
- Clipboard failures are announced. A bad WebSocket message restarts the stream. Two HTML table headers that reduce to the same key both keep their data.
- A formula over a huge range, a wildcard with many stars, or a small workbook that unpacks to a vast empty sheet can no longer hang the page. Alignment and Markdown exports escape untrusted text.

## [1.1.0] - 2026-12-11

1.0.0 was never published to npm.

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

- Workbooks: `CobaltWorkbook` in React and `Workbook`, `workbookFromXlsx` and `workbookToXlsxBytes` in core. Sheet tabs to add, rename, duplicate, delete and reorder, and formulas across sheets. `CobaltGrid` and `useCobaltGrid` take `engine`, `formulaSheet` and `extendFormulaProvider`.
- Formulas: whole-column and whole-row references, sheet-qualified references, `OFFSET` and `INDIRECT`. Only the cells that depend on an edit are evaluated again.
- Live data in the grid: selection, the active cell and an open editor follow their rows. Rows hold their place during an edit. Cells show pending, rejected and changed-elsewhere states. `SyncClient` takes a conflict policy of `last-write-wins` or `ask`. Undo leaves out cells someone else has since changed. Remote cursors through the `remoteCursors` prop and `PresenceClient`.
- Server-side rows: in-place updates, stale blocks and lazy groups, with grouping as an optional part of the protocol. The Node reference server adds Postgres, authorisation, stream tokens, rate limits and presence.
- Controlled props in React, each with an `onChange` callback: sort, filters, quick search, grouping, pivot, pagination, column state, selection and expanded groups.
- Automatic row height and wrapped text, right-to-left layout through `dir`, and an automatic light and dark `theme`.
- Undo and redo for rows added, removed and moved, with insert and delete in the cell menu.
- The custom element has its own virtualised renderer with a column menu, filters, paging, range selection, keyboard navigation, copy and all seven themes.
- New packages `@cobalt-grid/vue` and `@cobalt-grid/codemod`, an Angular guide, starter projects in `examples/starters`, and a guide to server rendering in `docs/SSR.md`.
- XLSX: ZIP64 files import, and a streaming export writes very large sheets. PDF export can embed a TrueType font.
- Tooling: a rendering benchmark, a benchmark regression check, a Next.js smoke test and an API documentation check.

### Changed

- Formula references follow their records by default. They used to mean the visible position. Set `formulaReferences="positional"` for the old behaviour. `onCellValueChanged` now reports a formula with bound references, not as `A1` text.
- The custom element no longer renders a `<table>`. Code that reads `th` and `td` inside its shadow root must change.
- Numbers compare at 15 significant digits, as in Excel, so `=0.1+0.2=0.3` is true.
- The grid is `role="treegrid"` when it shows groups, a tree or master-detail rows.
- Some theme colours changed slightly to meet WCAG AA.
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
- Menus take focus when they open and give it back when they close. Copy and cut work in Firefox.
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
