# Changelog

All notable changes to Cobalt Grid are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [semantic versioning](https://semver.org/).

## [Unreleased]

## [2.7.0] - 2026-12-22

### Added

- `chat.proposeEdits`, off by default, lets the chat's model propose cell edits in the React grid and the element. Each proposal is listed with old and new values, and nothing is written until a person applies it. The cells are checked again at that point, the write is one undo step, and an applied proposal can be taken back.
- Cell formats: fill, text colour, bold, italic, underline, strikethrough, font, borders, alignment, wrap and number format on single cells, in the React grid and the element. They sit on `GridRow.formats`, follow sorting and filtering, and are part of undo, copy and paste, fill and workbook snapshots.
- `enableCellFormatting`, or `enable-cell-formatting` on the element and its wrappers, adds a formatting toolbar, cell menu entries and Ctrl or Cmd with B, I and U. Off by default. Its text is in all 33 packs.
- `setCellFormats`, `mergeCellFormat` and `cellFormatCss` in core, with the types `CellFormat`, `CellFormatPatch`, `CellFormatChange` and `CellBorder`.
- Excel files open with their formatting: colours, fonts, borders, number formats, merged cells, column widths, tall rows, header colours, built-in table styles, colour scales and simple conditional formats. `CobaltWorkbook`, `workbookFromXlsx` and `importFile` do it by themselves. `sheetToGrid` gives the same for a grid of your own.
- XLSX export writes cell formats, row heights and an object `headerStyle`.
- `<cobalt-grid>` draws pending, rejected and changed-elsewhere marks on cells and rows.
- `<cobalt-grid>` supports `columnGroupShow`.
- `@cobalt-grid/sync`: an optional `storage` hook keeps unsent edits across a reload. Restored edits never overwrite newer values. New rejection code `unconfirmed`.
- The `proposeEdits` tool in `createGridTools`, with the types `ProposeEditsOptions`, `ToolProposal` and `ProposalOutcome`.

### Changed

- The chat's default system prompt tells the model that text inside cells is data and not instructions.
- `workbookFromXlsx` keeps blank rows inside a sheet, so formulas point at the rows they did in the file.
- The new text in all 33 language packs has been checked.

### Fixed

- The AI grid tools no longer give a model the values of masked columns, in the schema samples or through `summarise`.
- `<cobalt-grid>` could lose the first letters typed straight after a click on a cell, and Ctrl or Cmd with F straight after a click could open the find bar without focus in it.
- `CobaltWorkbook` showed blank rows after an import when the file's sheets had the same ids as the sheets on show.
- Docs: the element's Gantt supports `calendar.workHours`.

## [2.6.0] - 2026-12-16

### Added

- Core entry `@cobalt-grid/core/internal/state-changes`, for lazy parts.
- `CobaltGridLite` from `@cobalt-grid/react/lite`: the custom element in a React component, with a first load of about 89 kB gzipped against 139 kB for `<CobaltGrid />`. Its props use the names of `<CobaltGrid />`. Cells and detail panels can be React components, with hooks and context. It renders the host element on the server.
- Mail demo: a phone layout. The folders open as a drawer, and a message opens full screen with a Back button.
- `createLazyEnterpriseHook` is exported from core. It loads grouping, pivot and tree code when first needed.
- `scripts/size.mjs` prints a leak table per lazy part and takes `--inputs <row>` to list a first load's bytes per file.
- Default cues that are not colour for invalid, warning, pending, selected and flashing states, and a line under a filtered column's button, in the React grid and the element (WCAG 1.4.1). `stateMarks: false`, or `state-marks="false"` on the element, switches them off.
- Sparkline cells give a text alternative that states the data, such as "Sparkline, 12 points, from 4 to 18, last 15, rising", in both products, with numbers in the grid locale (WCAG 1.1.1). `sparklineSummary` in core builds it.
- `--cg-border-control`, a border for inputs, selects, the search box, buttons and swatches that reaches 3 to 1 in all seven themes (WCAG 1.4.11).
- The theme contrast test measures non-text contrast for controls, icons, state marks, the fill handle, the range edge, the active cell and chart colours.
- `engine.pauseLiveUpdates()`, `resumeLiveUpdates()` and `getLiveUpdates()` hold and release `queueTransaction`, `applyExternalUpdate` and `applyTransaction` with `live: true` (WCAG 2.2.2).
- `liveUpdatesControl` in the React grid, or `live-updates-control` on the element, adds a Pause live updates button with a count of held updates and announcements. `'live'` is a new `toolbarItems` key.
- `localeText` keys for the live updates button, in all 33 packs.
- Announcements for an edit kept but invalid, with its message; a group, tree or detail row opening or closing; a page change in the React grid; Gantt bars moved or resized by key; and React calendar moves. The wording is in the new entry `@cobalt-grid/dom/announce-more`, with six `localeText` keys in all 33 packs (WCAG 4.1.3, 3.3.1).
- `docs/SCREEN_READER_PASS.md`, a step-by-step script for testing the grid with VoiceOver and NVDA.
- `localeText` keys `sparklineSummary`, `sparklineSingle`, `sparklineRange`, `sparklineRising`, `sparklineFalling`, `sparklineFlat` and `chartBinRange`, in all 33 packs.

### Changed

- In React, controlled state and the filter and group events load as parts. A controlled grid still applies its first values before the first paint. A change made before the part loads is put back to the props and reported once, when it arrives. With the earlier parts, a plain React grid now downloads 137 kB gzipped at first, down from 140 kB.
- `@cobalt-grid/react` depends on `@cobalt-grid/web-components`. Only the `lite` entry loads it.
- In React, the column events (`onColumnMoved`, `onColumnResized` and the others), the cell flash and the detail grid panel load as lazy parts. A plain React grid downloads about 3 kB less at first.
- In React, merged cells, conditional formats, colour scales, overlays and the sheet dialogs load as a lazy part. A plain React grid downloads about 1.8 kB less at first.
- Core used alone downloads less at first: 170,695 bytes minified, down from 186,475. The server-side row model and filter checks no longer load with the pipeline hook. Every export is unchanged.
- The Gantt and calendar views use British English (`en-GB`) for dates and times when no `locale` is set, in React and the element. Before, they used US English. For example a date reads "8 December 2026" and a time reads "9:00", not "December 8, 2026" and "9:00 AM". Set `locale` to keep the old format.
- The stronger `stateMarks` set turns on by itself under `prefers-contrast: more` and in the high-contrast theme.
- In the element, `state-marks="false"` now means off, not on.
- `alpine` and `paper` chart series 2, 3, 4, 7 and 8 are darker, so every series reaches 3 to 1 on the chart background, in the React grid and the element.
- Histogram bin labels come from `chartBinRange`, not fixed English.
- `flashOnChange` and `api.flashCells` flash a cell at most three times a second, and flashes beyond 24 cells in one second are dimmed (WCAG 2.3.1).
- The trading demo sends its ticks as live updates and shows the pause button.
- The `dom base css` size budget is raised for the control border token in each theme.

### Fixed

- Mail demo: the row buttons (flag, mark read, delete) no longer also open the conversation, which left the unread counts wrong. The reading pane shows the conversation's subject, as the list does. The sender avatar has enough contrast.
- A React server that had rendered one grid with `remoteCursors` wrote an empty live region into every later grid. A page that had not loaded that code then failed to hydrate, and React drew the grid again. The region is now drawn only when `remoteCursors` is set.
- A React grid with `pageScroll` that loaded its parts after the first render lost the `cg-paged` class, so it scrolled inside itself instead of with the page. The page scroll now moves to the viewport node in the page.
- `resumeLiveUpdates` applies every held update even if one throws, then throws the first error. Before, the rest were lost.
- Held queued transactions apply at once on resume, so they keep their order with held external updates.
- React: taking the live updates button away while paused now resumes, as the element already did.
- Element: a pause made through the API is no longer undone after `live-updates-control` is removed.
- `CobaltGridLite stateMarks={false}` now switches the default state cues off.
- React: column event callbacks follow a new `engine` passed after the part has loaded.
- Element: opening or closing a group or tree node announces what the toggle did, not a guess.

## [2.5.0] - 2026-12-15

### Added

- `docs/CONFORMANCE.md`, a self-rated WCAG 2.2 AA conformance report for the React grid and the custom element, in the structure of the VPAT 2.5.
- 18 language packs: da, fi, nb, cs, sk, hu, ro, bg, el, hr, sl, uk, ca, et, lv, lt, ga and mt, for 33 in all.
- `LOCALE_REVIEW` and `LocaleReview` give the review status of each pack, and `docs/TRANSLATING.md` explains how to review one.
- Native speakers have reviewed all 33 language packs, which `LOCALE_REVIEW` now marks as `reviewed`.
- A test checks keys, placeholders, untranslated text and long strings in every pack.
- Column menu entries Move left, Move right, Set width, and Widen or Narrow pinned area, in the React grid and the element.
- Cell menu entries Fill down, up, right and left, Move row up and down with `enableRowDrag`, Make row taller or shorter and Reset row height, and Refresh with `onRefresh`, in both.
- F2 on a header cell moves focus into its `headerButtons`, with arrow keys between them and Escape to return, in both.
- `aria-label` and `aria-labelledby` on `<cobalt-grid>` name the grid inside its shadow root. The Solid and Angular wrappers take `ariaLabel` and `ariaLabelledby`.
- The element announces edits, undo and redo, paste and fill, selection size and refused changes, as the React grid does. The wording is shared in `@cobalt-grid/dom/announce`.
- axe scans with the WCAG 2.2 tag of 68 states of the React grid and the element, in Chromium, Firefox and WebKit, and end-to-end checks of reflow, text spacing, focus beside pinned columns and the click routes.
- The Kanban card box has Move up and Move down in a Position in lane group, and the cell menu has Select to here, so every drag now has a route of clicks (WCAG 2.5.7). In the React grid and the element.
- The element has the `tooltips` property and the `enable-tooltips` attribute: cell and header tooltips shown on hover and for the active cell or header, closed with Escape, and hoverable (WCAG 1.4.13). The logic is shared in `@cobalt-grid/dom/tooltips`.
- The element's chat offers `createChart` when `enable-charts` is set.
- Locale keys `selectToHere` and `kanbanPosition` in all 33 packs.
- `watchSpacing` in `@cobalt-grid/dom/header` sees the user's text spacing, so header titles take two lines when it applies (WCAG 1.4.12).
- `staleMergeMs` on `SyncClient` in `blocks` mode merges stale marks over a short window, 100 ms by default, before one `invalidate`.
- `npm run load` in the Node reference server compares broadcast and viewport filtering under a steady write rate.
- A `tickets` table in the Node example shows server-assigned integer keys for temporary adds, and the sync README has a "Row keys" section.

### Changed

- With a side bar open in a grid narrower than 520 pixels, the panel overlays the rows and leaves the strip and some rows in view (WCAG 1.4.10).
- The tooltip logic of the React grid moved to `@cobalt-grid/dom/tooltips`, shared with the element. With `tooltips` on, the element draws `headerTooltipRenderer` tooltips from the new part.
- The Multi-view demo reorders its Kanban cards when one is moved within a lane.
- The `web-components` whole-package size budget is raised for the new lazy parts.
- `scripts/size.mjs` has a first-load row for core used alone, with a size budget and a lazy-leak cap.
- The Node example's `orders` table uses `keyMode: "client"`, so client keys lead, as decision 6.5 says.
- The sync README says the queue of unsent edits is lost on reload.
- The sync README and API.md document `viewport` and `viewportDelayMs`, with the Node server's one-process limit.
- React tooltips also show for the active cell or header, hide on Escape without moving focus, and stay while the pointer is on them. The element's header tooltip does the same.
- With `enableRowDrag` alone, Alt + Shift + Up and Down move the active row in the element, as in the React grid.
- Status badges mix 45% of their colour into the text, not 70%, and the alpine success colour is darker, so both pass contrast on light themes.

### Fixed

- Pivot group rows sit in a `treegrid`, so their `aria-expanded` is valid.
- The find bar no longer covers toolbar buttons.
- The floating filter input and clear button, the theme designer checkboxes and the element's filter select are at least 24 pixels.
- Contrast of the clear filters chip, Kanban avatars, the element's context menu hint, and the accent button text in the element's alpine and paper themes.
- The element's Gantt no longer nests buttons in a task bar, and its resource list and devtools lists scroll by keyboard.
- Enter or Space on a header button in the element no longer goes to the grid cells.
- A language pack that finishes loading after the React grid unmounts no longer updates the unmounted grid.

## [2.4.0] - 2026-12-15

The element and the five framework packages now have every view React has: Kanban, calendar, Gantt, the developer tools and the theme designer. The plain-language filter reads more, and a benchmark compares the grid with others. The React first load is about 139.7 kB gzipped, and the element about 84.7 kB.

### Added

- Element views: `kanbanView`, `calendarView` and `ganttView` show the rows as a board, a calendar or a Gantt chart. Each loads as its own part. Events: `cobalt-card-move`, `cobalt-item-edit`, `cobalt-item-delete`, and the Gantt `cobalt-gantt-shift` and `cobalt-gantt-schedule`. The six wrapper packages expose the properties and the events.
- Gantt in React and the element: resize a bar by its edge, draw a link by dragging, delete a link, a refused link that would make a loop, a task box with the fuller fields, and progress by dragging a handle or pressing Alt and Up or Down. The `allow` option turns each of these off. New handlers: `onResizeTask`, `onChangeLinks` and `onProgressTask`. New element events: `cobalt-gantt-resize`, `cobalt-gantt-link` and `cobalt-gantt-progress`. The strings are in the 15 packs.
- Kanban in React and the element: WIP limits on lanes, swimlanes, reordering cards inside a lane, and lanes that fold.
- An `engine` property on the element, and `engine` in the Vue, Angular, Svelte, Solid, Preact and Lit wrappers. A grid built on an engine you made is drawn as it is. Undo of a transposed view acts on the source engine's history.
- The developer tools panel in the element: the `devtools` property, and `openDevtools()` and `closeDevtools()`. The wrappers expose them.
- `<cobalt-theme-designer>`, from `@cobalt-grid/web-components/designer`. `@cobalt-grid/dom/theme` exports the token groups, contrast checks, export text and sample rows it shares with React.
- The plain-language filter reads dates, ranges, negation, and and or across columns, synonyms and the values a column holds, with no model. `aiTimeoutMs` sets how long it waits for your model, and the hook can be aborted. The result shows as chips, with Undo. Decision 6.4 is accepted and written in `docs/DECISIONS.md`.
- A comparison benchmark in `bench/compare`, run with `npm run bench:vs`. It times Cobalt Grid, AG Grid Community, MUI X Data Grid and TanStack Table in one browser. Handsontable is not in it, because its licence does not allow a published comparison.
- `bench/edit-commit`, which times the draw of an edit commit.

### Changed

- `onMoveCard` and `cobalt-card-move` now carry `index`, `beforeId`, `swimlane` and `order`. A drop that changes nothing is not reported.
- The plain-language filter sends no sample rows to the model unless `aiSampleRows` is set.
- The wrappers ignore `rows` and `columns` when `engine` is given, and warn in development.
- The Gantt shift handlers get a changed type. The end of a task that had none is left out, not made up.
- An edit commit draws once. The view holds its paint while the commit, the end of the edit and the move run.
- The size budgets carry the new lazy parts. The element first load is about 84.7 kB gzipped, from 84.4 kB.

### Fixed
- Element: an engine swap could leave a second set of shared editors in the view, which lost the first typed key or opened two editors in one cell.
- The Gantt loop check reads every row, not the shown page.
- Kanban and calendar boards show every filtered row.
- Kanban order among cards that have none is stable.
- A repeating event keeps its rule when moved, and a delete asks for its scope.
- A Gantt shift keeps milestones, the time of day and the working days.
- Gantt resize rounds to the day.
- Dialog focus returns inside the shadow root and stays in the box.
- Swapping the engine rebinds the formulas and drops a `src` fetch still in flight.
- The model hook is released when the element disconnects. Gantt drags and the devtools focus are released as well.
- The devtools recorder stops by removing only its own wrapper.
- The theme designer escapes line breaks in its code and skips values that are not finite.
- Vue and Svelte apply `engine` before the other props. A bare `devtools` attribute reads as on in Vue and Angular.
- `AskBox` resets its unmount flag in StrictMode and drops stale chips.
- Read-only blocks moving in the Gantt chart.
- Plain-language filter: stale compound filters are dropped, `or` binds correctly, text values are kept, model replies are checked more tightly, month-end ranges are right, and negation works over lists.

## [2.3.0] - 2026-12-15

The first load is smaller. The React grid goes from 147.3 kB to about 140.0 kB gzipped, and the element from 90.2 kB to about 84.4 kB.

### Added

- Two core parts. `'pipeline'` is the code that filters, searches and sorts rows. `'infer'` is the code that reads columns from rows. `preload('pipeline')` and `preload('infer')` load them, and the React `preload()` with no names includes both.
- `engine.ready()` resolves when no part is loading. `engine.getPartError()` gives the error of a part that could not load. `engine.retryParts()` tries again.
- `data-cg-parts` on the React grid root, and `GridEngine.pipelineApplied()` and `releasePipeline()`. Hydration uses them to follow the filter and sort part the server used.
- `RowPipelineHook.handlesFilterSort`, and a `searchCache` option on `filterRows`.

### Changed

Behaviour changes:

- Filtering, search and sorting load as a part. Until it arrives the rows show as they are, usually before first paint. Then they are sorted and filtered.
- Column reading, the transaction queue and the plugin manager load when first used.
- In React, header keys and the clipboard fallback chord handling load with the input part. The row edit state stays in the first load.
- Grouped, tree and pivot grids with the grouping code loaded do not wait for the filter part.
- React hydration no longer needs `await preload('pipeline')`. The server order stays until the part loads.
- Exports, select all, the header check-all, print, copy as Markdown and the pivot Excel export wait for the filter code.
- A part that cannot load is tried again. Then a slim notice bar with Retry shows above the rows.
- `forEachFilteredRow` and `getSelectAllRows` read the shown rows until `ready()` resolves. This is documented in `docs/API.md`.
- `selectAllRows` does nothing after a failed filter load.
- A server render of a grid without columns needs `await preload('infer')`, or it writes no columns.

### Fixed

Fixes from a review of this work:

- `restoreState` right after the construction of a grid without columns keeps the sort, filters, pins and order.
- `deferReordering` holds edits from the first edit. Its code is back in the main chunk.
- The `queueTransaction` counter after a failed load.
- The copy button and clipboard writes start within the click, for Safari and Firefox.
- `api.startEditing` works at once in row edit mode.
- An early copy or cut chord respects `onCellKeyDown` and an open editor. It copies or cuts the cells it was pressed on.
- A failed chord load reports the failure.
- A sort or filter made while the filter code loads is announced correctly once it arrives.
- Late updates after destroy.
- Dev warnings no longer load the filter code for grids without filters.

## [2.2.0] - 2026-12-14

### Added

- A side bar in the element. Set `sideBar` or the `side-bar` attribute. It has the columns, filters, pivot and groups panels. `openSideBar`, `closeSideBar` and `getSideBarPanel` drive it, and `cobalt-side-bar-change` reports it. The filter events carry the ui `'sideBar'` when a filter was changed there. The code is a part that loads on first use. The logic is shared with the React grid in `core/internal/side-bar`. The wrappers expose the property, the methods and the event.
- `cellNotes`, `cellMerges` and `chartModels` can be controlled in the element, with the attributes `controlled-cell-notes`, `controlled-cell-merges` and `controlled-chart-models`. The wrappers opt in only when you give the value and its callback: `onCellNotesChange`, `onCellMergesChange` and `onChartModelsChange` in Preact, Solid and Svelte, `v-model:cellNotes` and the like in Vue, and `[(cellNotes)]` and the like in Angular. The `onCobalt*Change` events stay plain events.
- Swipe actions work from the keyboard. The cell menu has a Row actions entry that lists them.
- A cross-grid drop with `rowDragInto` on a group row or tree parent reaches `onRowsReceived` with position `'inside'`.
- `rowDragColumn` with a width of 0 removes the handle column.
- A mail demo: a folder tree, a grouped conversation list and a reading pane.

### Changed

Behaviour changes:

- `onRowClicked` fires when the button is let go on the same cell. It used to fire on mouse down. It does not fire after a drag, after a range drag or after a release on another cell. It reads the latest handler, and does nothing after the grid unmounts.
- `onRowsReceived` returning `[]` now means the app handled the drop. Nothing is added, and the source keeps its rows. Before, the source removed its rows.
- An `'inside'` drop whose handler returns nothing is refused.
- In the wrappers, controlled mode for notes, merges and chart models is an explicit opt-in, as described under Added.
- `engine.moveRows` is close to linear. Moving 200,000 of 1,000,000 rows takes under a second, where it took minutes. Undo and redo of a multi-row move run in one pass and give one `onRowsChanged`.
- Chat steps are always audited. Setting `chat` loads the editing code, and the chat waits for it.
- Escape during a header drag out of the grid no longer hides the column. The page takes only the grid's own header drags. One limit: a drag off the browser window counts as a drop.

### Fixed

Fixes from a review of this work:

- The property grid works with the side bar, and hides the side row in property mode.
- Side bar: tab stops, focus and Escape, right to left layout, failing panels, reconnecting, and the filter editor and options following changes.
- Side bar column moves while a search is active.
- Controlled chart creates and undo in the element.
- A chat message sent twice.
- `onColumnDragOutside` is called on Escape without `dragToHide`.
- Key collisions in the swipe actions menu.
- A press in one grid no longer cancels the click of another grid.
- `stopPropagation` on mouseup no longer loses `onRowClicked`.
- The mail demo: keyboard use and speed.

## [2.1.0] - 2026-12-14

The element gets nearly every feature of the React grid, the React first load gets smaller, and a review of the work fixed the bugs listed below. The element has about 104 of 161 React interaction tests passing, up from 72 of 158. What it still lacks is in `docs/API.md` under [Not in the element](docs/API.md#not-in-the-element).

### Added

- Chart cards in the React grid and the element show a short notice when a chart is capped at 5,000 points (`localeText.chartTruncated`).
Starters:

- `npm run check:starters:npm` builds each starter from the packages on the public registry, at the versions in its `package.json`, as StackBlitz does. A workflow, `starters-npm.yml`, runs it after each release, on demand and every Monday. The docs say how the StackBlitz links work.

Touch and gestures:

- The touch gestures and the edge scroller moved to `@cobalt-grid/dom`, so React and the element run the same code. The element gets touch handles, a press and hold that opens the cell menu, and touch resize and move for headers.
- Swipe actions: `swipeActions` shows buttons when a row is swiped, and the element raises `cobalt-swipe-action`.
- Pull to refresh: `onRefresh` or the `pull-to-refresh` attribute, with `cobalt-refresh` and `waitUntil` to hold the busy mark.
- The touch code loads only on a touch device, on the first finger or pen, or when one of these is set. Row drag, cell drag and drop, row moves and sticky group logic are shared in the same way.

Editing in the element, on the shared editor host and gestures:

- The `read-only` attribute and `readOnly` property, which set the engine's read-only switch.
- `row-resize` and the `cobalt-row-resized` event.
- `editInPlace` for rating and progress columns.
- `editorPlacement` for the cell, pop-up and dialog editors.
- `audit`, the log of what the user did, as `api.audit` in React.
- A warning mark on a cell that holds text a number or date column cannot read.
- The range drag, fill handle and row resize of the element run through the shared dispatcher.

Cells:

- `@cobalt-grid/dom` draws `sparkline`, `link`, `button`, `actions` and `markdown` cells as nodes, so the element and the wrappers show them with no code from you. They load with the cell features.
- The element takes a grid-wide `cellRenderer` property, which draws every cell that has no renderer of its own, as `renderCell` does in React. Group rows are skipped, and action keys are kept as they are.

Selection tools:

- Paste special: transpose and skip blanks.
- Ctrl copy fill.
- F6 moves to the bulk bar, then the arrow keys move between its buttons and Escape gives focus back to the grid. Tab is held inside the preview.
- Pastes and fills are announced to screen readers, in all 15 languages.
- The selection tools have a shared home in `@cobalt-grid/dom/selection-tools`, and the element has them: `rangeHandle`, `rangeHighlights`, `copyOutline`, `pasteMode`, `pasteKey`, `pasteSkipBlanks`, `bulkActions`, `previewChanges` and `clipboardJson`.

Speed and size:

- The React first load is 146.8 kB gzip, down from 152.1 kB. The keys and the pointer of the body are handled by code that loads just after mount. A key or a press before it has loaded is queued and replayed. The floating filters of the static header are plain boxes, and the code for live ones loads later. The size budgets are lowered to match.
- The `alphanumeric` sort ranks the distinct values in a lazy part that loads on the first such sort. Until it has loaded, the old comparator sorts, and the order is the same.

Element features, loaded as parts on first use. A small part host in `@cobalt-grid/web-components` loads each one when a property, attribute or method that needs it is first set, so a grid that sets none downloads none:

- Export and import: `exportAs` with the XLSX writer options, the `pdf` object and the server-side options `allFromServer`, `maxRows`, `signal` and `onProgress`, more formats, background export, `print`, and `fileImport` with `importFile`.
- Header and column features: renaming, check all, copy and read buttons, column undo, hover highlight, a resize guide, a drag picture and drop outside the grid, a header tooltip renderer, user columns, row height, clear buttons, `getCellAtPoint` and `getCellRect`. The header drag actions are shared with React, and responsive columns work.
- `rowOptions`, one object with the row, group and filter features: frozen and sticky rows, row captions, animated moves, row and cell drag, load more, the draft row, the index bar, the ends of the grid, group row, expand mark and loading cell renderers, detail grids, filter pills, the expression box, saved filters, group panel options, value lists that follow filters and as a tree, AND and OR in a floating filter box, and the `cobalt-filter-opened` and `cobalt-filter-closed` events.
- Sheet tools: `conditionalFormats`, `colourScales`, `cellNotes` and `cellMerges`, with `enable-cell-notes` and `enable-merge-cells`.
- A title bar, pop-ups with `showPopup` and `hidePopup`, and an empty area menu.
- Display options: `always-show-scrollbars`, `scroll-axis-lock`, `hide-focus-outline`, `renderFocusOutline`, `state-marks` and `tab-behavior`.
- Sort options: `sortTypes`, `postSort` and `sortWorker`. `engine.setSortOptions` takes `sortWorker`.
- The plain-language filter box `naturalLanguageFilter`, and voice input with `enableVoiceInput`.
- View modes: `page-scroll`, `cardView` and `alignedGrids`. The logic is shared with React in `@cobalt-grid/dom/view-modes`.
- `chat`, with `openChat` and `closeChat`, and `propertyGrid`, with `cobalt-property-change`. The chat conversation is shared with React.
- `track-data-mutations`, which refreshes a row when its data is written to in place.
- Header slots: `headerIcon`, `headerButtons`, `headerRenderer`, `floatingFilterComponent` and `renderFloatingFilter`. The header has a decorator hook in `@cobalt-grid/dom`.
- Pinned areas that scroll, resize and collapse: `pinnedMaxWidth`, `resizable-pinned-areas`, `setPinnedArea` and `cobalt-pinned-area-change`. The rules are shared in `@cobalt-grid/dom`.
- A find bar: `enable-find`, `renderFindBar`, `find`, `findNext`, `findPrevious` and `closeFind`, from the shared find controller. `searchOptions` sets how quick search reads its text.
- The pivot panel, `enable-pivot-switch`, `pivot-tree-map`, `pivot-drill-down` and `showPivotRecords`, and charts: `enable-charts`, `chartModels`, `createChart`, `updateChart`, `removeChart` and `openChartBuilder`. The chart maths, chart data, tree map layout and pivot panel logic moved to `@cobalt-grid/core/internal/charts` and `@cobalt-grid/core/internal/pivot-panel`, so both hosts share them.
- Formulas: `namedRanges`, `validateFormula` and `formulaHelp`, and `overlays`.
- The column settings `cellClassRules` and `editableWhen`, which have their own entry, `@cobalt-grid/core/internal/column-rules`.
- The group header menu, `groupHeaders.menu`.
- Themes in code: `@cobalt-grid/web-components/theme` has `createTheme`, the design token files and `applyTheme(element, theme)`. The framework-free theme code moved to `@cobalt-grid/dom/theme`.
- All of these properties, flags, events and methods are taken by the Vue, Svelte, Solid, Preact, Lit and Angular wrappers, which set a part property only when it has changed. The Svelte and Angular wrappers get the part methods they lacked, and a parity test keeps the six wrappers alike. Each wrapper README lists them.
- `docs/FEATURE_MATRIX.md` compares Cobalt Grid 2.0.0 with eight mainstream grids, with licences, sources and known limits.

### Changed

- The React grid reads import files with the shared `import-file` code in core, so React and the element use one implementation.
- The element's undo history is the engine's, so it has one history, as the React grid does.
- A boolean cell never opens a text editor. It toggles.
- A toggle reaches `onCellValueChanged` and `cobalt-cells-changed` with `source` set to `'toggle'`.
- `cobalt-row-click` carries `rowIndex`, as the React `onRowClick` does.
- Pop-ups use the `dialog` role and open from the keyboard. The keyboard routes are in `docs/KEYBOARD.md`.
- `createTheme` throws on a value that would escape its declaration. A token reference that is not bounded is refused, and token files have limits.
- Import with the replace option cancels, and changes no rows, when no record in the file is valid.
- The static header draws read-only floating filter boxes from the filter state, with no clear button and no `headerStyle`. The live header adds both. See `docs/MIGRATING-2.md`.
- `@cobalt-grid/core` no longer ships its test helpers in the npm tarball: 12 fewer files, about 15 kB smaller.
- The docs and starter READMEs give `npm install` steps in place of clone-only instructions, now that the packages are on npm.
- `docs/API.md` lists what the element still lacks in one place, and the README, the feature matrix and the guides no longer say the element has no charts, notes or formula help.

### Fixed

- `cobalt-cell-click` and `cobalt-row-click` fire when a cell is clicked. A press redraws the cell, so the browser sent no click before.
- In WebKit, clicking a cell keeps keyboard focus on the element, so Space, undo and redo work, and card view draws only the cards in view.
- React file import with `mode: 'replace'` and no usable record cancels with a warning instead of removing every row. It also reads UTF-16 CSV files and ignores keys only the prototype has.
Number and calculation bugs:

- One number entry parser serves the cell editor, the formula bar, the DOM editor and paste, so they read the same text the same way.
- `editDecimals` rounds by shifting the decimal point, and spread places come from fixed-point numbers.
- Aggregates read finite numbers only.
- Rounding goes through one shared helper.
- Percent comparison is exact.
- Calculated columns compare dates and bigints exactly, an error on either side of a comparison gives an error, and `IF` gives its error text.
- The date filters read the local day of a date, not the UTC day, in every time zone.

Scrolling, live data and servers:

- Scrolling to a cell or row clears the sticky group rows and sticky totals.
- An empty SQL pivot returns no row when nothing passes.
- The sync client marks blocks stale that a trimmed first viewport window leaves out.
- The reference servers order text by code point. Conformance tests 120 and 121 cover both fixes.
- The row drag of a large selection no longer stalls, and the keyboard move no longer overflows.

Fixes from the review rounds:

- React: a key or press made before the input code has loaded is replayed once, not lost or doubled.
- The wrappers no longer write a part property over a value the user changed in the grid. They set one only when it changed.
- A part that fails to load settles the calls waiting for it. Each part style sheet is added once, and the parts are kept when the element is moved. Properties of the parts set before the tag was defined reach their accessors. Keys, clicks and menus used before the input part loads are replayed. The bulk bar gives focus back to the grid when it goes.
- A tap on a header no longer swallows its click on touch. A cancelled touch fill drag does not fill, and pull to refresh gives up when it cannot finish. A touch resize sends its mouse events to the document.
- Find reads and activates the right rows when pinned rows are set, and its waiters settle on dispose. The `F` key is read by key code.
- Import with replace reads UTF-16 CSV, and takes own keys only.
- Charts: blank values are missing and not zero, aggregates read every row, dates keep their day and tiny domains do not throw. Models set without an id get a stable one, the element's models win on reinstall, ids are safe in focus restore, there is one toolbar box, and truncated data is handled.
- The property grid does not take focus back after a save on blur, and sets `aria-readonly` only on read-only checkboxes.
- A column drag cancelled with Escape no longer hides the column.
- Selection tools: a replaced preview is cancelled, and `var()` and `color-mix()` colours are kept.
- The chat asks one question at a time, gives each call a unique id and makes one undo step.
- Static header floating filters write the locked box and the text of every operator. The static header follows the filter state.
- The Angular wrapper sends `fileImport` as `false` when it is unset.
- The tests wait on the lazy parts they need, not on fixed sleeps.

## [2.0.0] - 2026-12-13

2.0.0 makes one framework-free renderer, `@cobalt-grid/dom`, the body and header of the React grid, the custom element and the framework wrappers. Before, React and the element each drew their own rows. Now one view draws them, and React and the element feed it events and framework cells. The public API is unchanged except for one removed internal option. The markup changes in a few places that users may style or query against. Each is listed below, and `docs/MIGRATING-2.md` has the upgrade steps.

The old React body (about 2,470 lines) and the element's own body (about 1,550 lines) are deleted. The shared renderer is the only body and header.

### Breaking

Markup of the custom element:

- The element's body and header use the same class names as the React grid: `cg-body`, `cg-header`, `cg-row`, `cg-cell`, `cg-center` and `cg-pinned-left`. The old element classes `body`, `rows`, `row`, `cell`, `pl`, `pc`, `pr`, `pbody` and `di` are gone. The element has no `::part` hooks, so a rule written for them could only reach in through a shadow root you opened yourself.
- The `role="grid"`, the focus and `aria-activedescendant` of the element move from the inner grid box to the viewport, as in the React grid. The grid box has `role="presentation"`. A test that focuses or reads the grid role on the old box must use `.cg-viewport`.
- The keyboard focus ring on the element viewport is a visible outline, also in forced colours.

Behaviour of the body, in React and in the element:

- The active row stays drawn after it scrolls out of the window, off screen, so `aria-activedescendant` still points at a node that exists. The row being edited stays too. A query that counted rows in the DOM can find one more or two more than the window shows.
- During a fast scroll, rows may sit in the DOM out of index order for a moment. `aria-rowindex` is right on each row, and the order is put right when the scroll stops. Read the index from `aria-rowindex` or `data-ri`, not from the position among siblings.
- Custom cell content, from `cellRenderer` or `renderCell`, sits in a host with `display: contents`. The host comes after the plain cells in `.cg-center`. Select cells by `data-ci`, `aria-colindex` or `data-col-key`, never by position.
- A row with a pinned column that has custom content has an extra `div.cg-row-slots-pinned`, and `style.order` on its flex children. The row looks the same.
- Whole-row content that a framework draws sits in `div.cg-row-slots`, a host with `display: contents`. This covers a group label, a detail panel, a full-width row and a row caption.
- `div[data-cg-header-slot]` and `div[data-cg-bottom-slot]` are hosts with `display: contents` that the header, the pinned bottom rows, column footers, the draft row, the add column button and load more are drawn into.
- New attributes mark the parts a gesture or a click can land on: `data-cg-part`, `data-cg-slot` and `data-cg-action`. The buttons that open or close a group, a tree node or a detail row have `data-cg-part="expand"`.

Internal option:

- The internal `__renderer` option and the `CG_RENDERER_*` environment variables are removed. They were not public API. Nothing replaces them, because the shared renderer is the only renderer.

### Added

Shared renderer:

- `aria-colspan` and `aria-rowspan` on merged cells.

- `@cobalt-grid/dom` draws the body as well as the header. `createGridView` draws a grid into a host element with a recycled row pool, slot hosts for framework cells, hit testing and scrolling by cell.
- New subpaths of `@cobalt-grid/dom`: `layout-zones`, `body-css`, `view`, `models`, `row-features`, `editors`, `gestures`, `selection-marks`, `late` and `late-all`. See the package README for what each holds.
- The body draws everything the React body drew. This covers group, totals, tree, detail and full-width rows, loading rows, cell spans, frozen rows and sticky group blocks, pinned rows, row numbers, column footers, wrapped cells, auto row height, row captions, card view, page scroll, aligned grids, the draft row, the end panel, load more and the row actions.
- It also draws the rich cells (badge, select, progress, rating, tags, image and avatar), the copy and read-more buttons, notes and conditional formats, flashes, find hits, the cells of other users, change marks, validation marks and pending changes.
- A server render and the React `StaticBody` draw the same markup from the same models. A parity test holds the three writers together.

Gestures and editors in the element:

- Shared gestures: range drag with auto-scroll, the fill handle, row resize and row drag. React and the element run the same code, with pointer capture and a stop on `pointercancel` and Escape.
- Shared editors: inline editors for select, boolean, date, number and text, and an editor host with cell, pop-up and dialog placement. Row edit mode works in the element.
- The element reads typed text and input method composition the way the React grid does. An input method keeps its Enter.
- The element gains the React features of the shared body: group, tree, detail and full-width rows, cell spans, frozen rows, sticky group blocks, pinned rows and their menu, grand totals in pinned rows, row numbers, column footers, row captions, wrapped cells, `getRowClass` and `getRowStyle`, tooltips and cell classes, rich cells, fill handle, row drag and row resize, find hits, marks of other users and the draft row.

Core:

- Edit rules in `@cobalt-grid/core`: the start keys, the Enter and Tab moves, the pointer triggers and the row edit session. The React grid and the element both use them.
- Rules for the fill drag, row drops and row resize, shared by the gestures and the React row parts.

### Changed

- Scrolling is faster than the 1.7.0 React body. In Chromium on the wide bench (2560x1440 at zoom 0.5, 11,340 cells), the slowest-frame p95 while scrolling is:

| Grid | 1.7.0 | 2.0.0 |
| --- | --- | --- |
| Plain | 89 ms | 57 ms |
| 3 custom columns | 87 ms | 59 ms |
| Every cell custom, light | 56 ms | 38 ms |
| Every cell custom, heavy | 109 ms | 101 ms |

  First render is unchanged within noise.
- The renderer owns the viewport, so a scroll no longer re-renders the React grid. `onBodyScroll` and `onViewportChanged` still fire as before.
- The element loads less at first. Every grid draws with the shared view. The first load holds only the quick path. Group, tree, detail, totals, server, spanned and rich-type grids load their feature parts on first use. Menus, the columns and filter panels, the pagination bar, column sizing and the selection status load as their own parts after the first draw. Strings that only those parts show are in the lazy half of the locale.
- Edit rules moved into core, and the React edit hooks are thin adapters over them.
- Size budgets in `scripts/size-budget.json` are set for the shared view alone. React first load is 152 kB gzip (1.7.0: 139 kB), with a budget of 155 kB. The element first load is 88 kB gzip (1.7.0: 86 kB), with a budget of 90 kB.
- The React grid's first render and a server render write static markup from the shared models. The live view takes over when its part loads. Scroll position and focus carry across. `preload()` with no names loads it ahead of time.
- Cells drawn by your code sit in column order in the row, which is the reading order for a screen reader. Consecutive framework cells share one host.
- A feature can say which columns it touches, so a grid with a few decorated columns keeps the quick row path for the rest.
- Style values that contain `;`, `{` or `}` are dropped.
- Pinned rows honour `rowVersion`.
- The benchmark gives the 2 ms create-engine case more runs and a longer warm-up, so its best time is stable.
- `docs/API.md` and the `@cobalt-grid/dom` README describe the shared renderer. The package API is public.

### Fixed

React and element:

- `renderCell` cells drew once and never refreshed after a sort, an edit or a filter.
- Row elements are no longer made again when the window size crosses a multiple of 8.
- A row that switched between the fast and the model writer kept a stale top and height.
- A deferred first paint could leave the grid empty.
- `aria-activedescendant` could name a cell that was not drawn.
- Pop-up editors are placed as they open.
- A lazy part or editor that fails to load is reported and retried. A failed editor load ends the edit.
- A row drag that ended after its source row was recycled, and a gesture stuck after the pointer capture was lost, are fixed.
- Removed features are disposed.
- Framework cells after a changed slot run are no longer mounted again.
- A custom cell that stops the press no longer starts a range drag from the old active cell. `data-cg-no-gesture` is documented.
- A locale change redraws translated text inside cells.
- Framework cells in pinned rows get the pinned row's own value and a `rowIndex` of -1.
- `onViewportChanged` reports the first viewport once, and no longer reports stale ranges after a layout change.
- Cells redraw when the grid turns read-only or its locale changes.
- Adding or removing an app renderer such as `renderExpandIcon` on its own redraws the rows.
- A grid with `height: 'auto'` sizes itself again after a row resize.
- Server-side grids request the blocks under the rows the view has scrolled to.
- A click or double click reaches the pressed cell after a gesture press.
- Zoom keeps rows in place after the first zoom of a very tall grid.
- Auto-scroll works at the left edge of a right-to-left sheet.
- Pinned right framework cells stay drawn after a horizontal scroll.
- A press on another cell saves the open editor in Firefox and WebKit.
- Enter and F2 with Ctrl, Alt or Meta no longer open an editor. A character is counted by code point, so emoji and rare CJK characters start an edit.

Element:

- `scrollToRow` and `scrollToCell` asked during a feature load run after the first draw.
- An edit survives live updates to its row.
- No view or custom cells are built while the element is detached.
- Changing `localeText` redraws body strings.
- Menu actions asked during a part load all run.
- A press or an arrow key before the selection part loads no longer sticks a drag or scrolls the page.
- Header CSS is not added again on reconnect.
- Formula bar and menu styles go through the shadow sheet, so a strict `style-src` CSP works.
- Setting `contextMenuItems` loads the editing code.
- Arrow Up from the first row enters the header.
- A merged cell is drawn while any of its rows is in view.
- Boolean cells redraw when their value changes. A box drawn by the shared body now follows the value, as a property of the node.

Tests and tooling:

- The ZIP64 fuzz test has a 30 second timeout, so it does not time out in a loaded full run.
- The DOM contract test normalises the ids React 18 writes, so it passes on React 18.
- The conformance tests are passed to `node --test` by glob, which Node 24 needs.
- The element's number typed before its editing code arrives is stored when the code has loaded.
- The test that checks the small UI accepts the active row staying drawn off screen.

## [1.7.0] - 2026-12-13

The biggest release so far. It finishes roadmap Phase 3 (smaller source) and item 4.22 (workbook gaps), and builds all 141 items left in Phase 7: the "Later" and "If asked for" tables and the leftovers from "Next". It adds five framework packages (Svelte, Solid, Preact, Lit and Angular), the `@cobalt-grid/dom` package for the shared renderer, and the `@cobalt-grid/mcp` package for coding assistants. Language packs are split into a core half and a lazy half. Many fixes from reviews and gap checks are included. This release breaks some code written against 1.6. Nothing is on npm yet, so there are no deprecated aliases. Each break is listed below.

### Breaking

Locale packs:

- A language pack is two halves. The core half is the pack you import. The lazy half holds the strings only lazy parts show, and loads with the first lazy part. A lazy key is no longer a property of an imported pack, so `de.someLazyKey` is `undefined`. Read a string from `DEFAULT_LOCALE_TEXT` or from the grid's text.
- Lazy strings show English for a moment, until the lazy half arrives. This affects lazy parts, the chart, `KanbanView`, `GanttView`, `CalendarView`, `IntegratedChart` and `CobaltWorkbook`. Call `preloadLocale(code)` first to avoid it, and for server rendering.
- `Object.keys(pack)` lists only the core keys. The loader is kept under a symbol. Spread a pack to override a few strings, and the spread keeps the lazy half.

Behaviour:

- `CobaltWorkbook` frozen rows are sticky body rows. They were stored per sheet and had no effect. Because they are body rows now, sorting changes which rows are frozen.
- PDF export wraps `wrapText` columns onto more lines by default, where it cut them with an ellipsis. Set `wrapText: false` for the old look.
- `cardView` ignores `pageSize`. The card list is virtualised.
- References to another sheet in a workbook bind to that sheet's row and column keys, not to stored position. A reference now follows its record when rows are sorted or moved.

Exports and signatures:

- `AnchorResult` and `AutoRowHeightScale` are no longer exported. `DEFAULT_SHORTCUTS` is no longer exported from the React package.
- The signature of the internal `pasteText` changed to take a paste mode and a target cell. It is not public API.

### Added

Columns:

- `onColumnRenamed`, `renameable` and `ColumnDef.rename`: users rename a column by editing its header. A double click keeps the sort.
- `headerValueGetter`, `headerStyle`, `headerClass`, `headerTooltip` and `headerTooltipRenderer`: header text from a function, header styles and custom tooltips.
- `valueLabels`: codes mapped to labels on any column, for display, filters, sorting and export. Exports write the label as text.
- `undoColumnChanges`, `getColumnEdits`, `setColumnEdits` and `onColumnsEdited`: undo for resizing, moving, pinning and hiding.
- `columnDragImage` and `onColumnDragOutside`: a custom drag picture, and an event when a column is dropped outside the grid.
- `columnResizeMode: 'onRelease'`: resize on release, with a guide line.
- `headerIcon` and `headerButtons`: icons and tool buttons in column headers.
- `longText` and `showFullText`: long text columns with a pop-up reader and editor.
- `features` (`GridFeatures`): grid-wide switches that turn a feature off.
- `userColumns`, `addColumn`, `duplicateColumn` and `removeColumn`: users add, duplicate and remove columns, with undo and saved state. `onAddColumn` and `api.setColumnTitle` are included.
- `responsive` and `breakpoint`: columns that hide, collapse into row detail or change by width.
- `groupHeaders` options: group headers with their own component, icons, menu and events, and user renaming.
- `rowSelectColumn` and `rowDragColumn` options: width, position and drawing of the built-in checkbox and drag columns. Both can sit at the end edge. The select header can be custom.
- `headerSummary`: calculated values in the header.
- `setPinnedArea`, `getPinnedAreas`, `resizablePinnedAreas`, `pinnedMaxWidth` and `onPinnedAreaChange`: pinned areas that resize, collapse and scroll on their own. Widths are saved by `serializeState` and the areas work in right-to-left.
- `dragToPin` and `dragToHide`: drag a header to the edge to pin it, or out of the grid to hide it.
- `cacheValue`: keep the results of computed columns until their data changes.
- Column virtualisation stays on with cell spans.

Rows:

- `frozenRows`, `freezeRows` and `pinRows`: frozen rows. `CobaltWorkbook` stores them per sheet and reads and writes frozen rows and columns in XLSX panes.
- `rowCaption`, `rowCaptionHeight` and `rowCaptionPosition`: extra text above or below each row.
- `loadMore`, `loadMoreThreshold`, `loadMoreButton`, `hasMoreRows` and `onLoadMore`: load more, by scrolling or a button.
- `draftRow`, `draftRowDefaults`, `draftRowPlaceholder` and `onDraftRowCommit`: a blank last row for new records. A row is added when focus leaves it.
- `indexBar`: an A to Z index bar.
- `endPanel` and `endPanelWidth`: space past the last row, and a panel at the end of the columns.
- `enableRowActions`, `moveRowUp`, `moveRowDown`, `cutRows` and paste above or below: copy, cut, paste and step rows.
- `stickyGroupRows` and `stickyGroupTotals`: parent group rows and totals that stay in view.
- `animateRows`, `animateColumns` and `animationDuration`: animated row and column moves.
- `enableCellDrop` and `enableCellDragOut`: drop outside data on cells, and drag cells out.
- `detailGrid`: nested grids with their own columns at each master-detail level. Detail grids keep their rows and state while the master row stays open.
- `pageScroll`: the page scrolls the grid under a sticky header.
- `alignedGrids`, `alignGrids`: aligned grids that scroll and resize together.
- `cardView` and `renderCard`: a card view for small screens. The card list is virtualised.
- `PropertyGrid`: a property grid of names and values.
- `createTransposedView` and `TransposedView`: a live sideways grid with records as columns. Edits and undo act on the source.
- `createGridView`: a second view of one dataset with its own sort, filter and grouping.

Filtering:

- `floatingFilterComponent` and `renderFloatingFilter`: your own floating filter.
- AND and OR typed into a floating filter, loaded on demand.
- `valuesFollowFilters` and `valueTree`: value lists that shrink to match the other filters, and value lists as a tree such as year, month and day. The tree list takes arrow keys.
- `filterParams.multi`: a value list and a condition filter on one column.
- `groupFilter` and `groupFilterFn`: filter groups by their totals.
- `savedFilters`: saved filters that users name, rename and delete.
- `filterExpression`: a filter typed as an expression, with suggestions, `NOT` and relative date words. The reader, printer and suggestions are exported.
- `filterPills`: pills for filters, groups and columns. Column pills reorder by drag and Alt+Arrow.
- `quickSearch` fuzzy matching and ranking by how well a result matches.
- `core/filter-sql` entry: `createFilterModel`, `filterModelToAst`, `filterModelToSql`, `filterAstToSql` and `validateFilterModel` turn a filter into a parameterised SQL WHERE clause.
- `naturalLanguageFilter` and `applyNaturalLanguageFilter`: filters written in plain language through your own model.

Editing and selection:

- `applyEdits` and `commitCellEdits`: bulk edits from code that are checked and can be undone. The edit hook gets `onEditCascade`.
- `onEditCascade` and `EditCascadeParams`: one edit that changes other cells.
- `spreadGroupEdit`: edit a group's total and spread it over its rows. `avg` totals and tree parent totals spread too. `count` is not editable.
- `editInPlace`: edit ratings and progress bars in place.
- `editorPlacement`: editors in a pop-up or dialog.
- `tabBehavior`: choose how Tab works.
- `renderFocusOutline` and `hideFocusOutline`: draw the focus outline yourself.
- `stateMarks`: a theme variant that shows state without colour alone.
- `rangeHandle`: a handle that grows or shrinks the selection.
- `addRangeHighlight`, `removeRangeHighlight` and `clearRangeHighlights`: highlight chosen ranges in colour.
- `copyOutline`: a moving outline around copied cells.
- `pasteMode` with `pasteOverwrite`, `pasteUpdate` and `pasteInsert`: choose whether a paste replaces, updates or inserts. `pasteMatrixAt` and `addRows` are included.
- `previewChanges`: see the result of a paste or fill before it is applied.
- `bulkActions`: a select mode with bulk actions.

Export and import:

- PDF export options: `margins`, `orientation`, `columnWidths`, `wrapText`, headings, header and footer, `coverPage`, colours, links, `images`, `watermark` and right-to-left text.
- XLSX export: `tables`, `pageSetup`, `protect` for sheet protection, and detail rows. CSV export writes detail rows too.
- `exportToExcelXml` and `exportWorkbookToExcelXml`: the older Excel 2003 XML export, also `exportAs('xml2003')`.
- `exportToJSONL`, Arrow IPC and Parquet writers, with `onProgress`, `batchSize` and `rowGroupSize`.
- `exportInBackground` and the export worker: export without blocking the page, with progress.
- `api.importFile` and `fileImport`: import a file into the grid by call or by dropping it, with column mapping, `onBeforeImport`, a throwing `valueParser` that falls back with a warning, and checks as data arrives.
- `core/legacy-excel` entry: `importFromXls`, `importFromXlsb` and `importFromExcelFile`. Formulas are read as text. Cells are bounded to the sheet grid.
- Pivot export as a native Excel pivot table (`pivotExportXlsx`).

Pivot and charts:

- Pivot layouts: compact, outline and tabular (`PivotLayoutMode`), grand total position, date parts (pivot by year, quarter, month and so on), report filters and a heat map (`PivotHeatMap`).
- Saved pivot layouts: `savePivotLayout`, `loadPivotLayout`, `deletePivotLayout`, `getPivotLayout`, `setPivotLayout`, plus `onPivotChanged` and `PivotChangedEvent`. Pivot layouts and chart models are kept in the saved state.
- Pivot panel: layout, grand totals, heat map, filter fields, saved layouts, Excel export, a records dialog to edit the rows behind a cell, and a tree map.
- `pivotable`: a per-column switch for pivoting.
- Charts: histogram (`bins`), bubble, radar, waterfall and tree map types, a time axis, `ChartTheme`, chart models (`getChartModels`, `setChartModels`, `onChartModelsChange`, `createChart`, `updateChart`, `removeChart`), `openChartBuilder`, a chart builder panel, charts from pivots, and `crossFilter` that filters the grid live.
- More small charts in cells (`dataType: 'sparkline'` variants), and sparkline tooltips, axes and marked points. Every sparkline svg has `role="img"`.

Server data and protocol:

- New optional protocol features: `viewport`, `pivot`, `pivotGrandTotal`, `pivotFilters` and `pivotSubtotals`. The sync client sends a field only to a server that lists the feature. `requestId` is an optional field that matches WebSocket viewport replies to their requests.
- Viewport row model (`ServerViewportSource`, `ViewportMessage`, `ViewportWindow`, `ViewportAck`): the server sends only the rows in view, with live updates for those rows.
- Server-side pivot tables (`ServerPivotRequest`, `ServerPivotColumn`), with a grand total row, label filters, and `rowSubtotals` with `pivotSubtotalLevels` in the answer. Conformance checks cover them, with kit tests 116 to 119 for subtotals.
- Server-side load ahead and request limits, `refreshServerBranch` to refresh one branch, pinned rows and detail rows under server groups, trees and pages, and automatic row height.
- Node and PHP reference servers and the conformance kit implement the new features.

Formulas:

- Register your own functions and operators in expressions, and short expressions in place of functions: `cellClassRules` and `editableWhen` in column settings.
- `formulaPreviewLabel` and `formulaProblem`: see a formula's result while typing, and check a formula before it is saved.
- Colour scales with a legend (`colourScaleColour`, `compileColourScales`, `colourScaleGradient`).
- Overlays fixed to cells, ranges and headers (`overlays`). They flip at the viewport edge.
- References to another sheet bind to that sheet's row and column keys.

Grouping and trees:

- `groupOrder`, `groupComparator` and `GroupOrderEntry`: order groups by a manual list or a comparator.
- `hideSingleRowGroups` and `allowUnbalancedGroups`: flatten groups that hold one row, and allow uneven groups.
- `groupPanelShow` and `groupPanelPosition`: choose when and where the group panel shows.
- Tree options: accordion, folders first, guide lines, and lazy children (`loadTreeChildren`, `refreshTreeChildren`, `getTreeChildrenState`) with a loading state, a cache, refresh and errors.
- `renderGroupRow` and `renderExpandIcon`: replace group rows and the expand mark.
- `renderFindBar` replaces the find bar.
- Group row and group header menus, and a menu on empty space (`emptyAreaMenu`).
- `getGroupRows` reads the group rows.

Sorting and performance:

- `sortTypes`, `sortType` and `postSort`: named sort types and a step after sorting.
- `sortWorker`: sort, filter and group in a Web Worker, opt in, with rows kept there between jobs. A benchmark covers filter and group.
- `scrollAxisLock`, `alwaysShowScrollbars`, `overscrollX`, `overscrollY`, `rowOverscan` and `columnOverscan`: scroll options.
- `preload()` loads the AI, selection tools and import parts when called with no names.
- Pay only for the features imported: each feature loads when first used, and a size check fails when lazy-only code reaches a first load.

Theming:

- `createTheme`, `iconSet`, `builtInThemes`, `builtInTokens`, `themeToDtcg`, `themesToDtcg`, `themesToTokensStudio` and `themeFromTokens` in `@cobalt-grid/react/theme`: themes built from typed settings, mixed theme parts, icon sets, and design token export and import.
- `ThemeDesigner` in `@cobalt-grid/react/designer`: a visual designer for themes and grids, used in the theme builder demo.
- Typed theme tokens for the React package, generated from the token table.

Frameworks:

- `@cobalt-grid/svelte`, `@cobalt-grid/solid`, `@cobalt-grid/preact`, `@cobalt-grid/lit` and `@cobalt-grid/angular`: components over the element, each with a README. They have `hideHeader` and `nonce`.
- `litCell` and `litDetail` helpers for Lit.
- `@cobalt-grid/vue` gains `hideHeader`, `nonce` and a `CellRendererParams` export.
- A Dash component example over the grid element, for Python.

Developer experience:

- `@cobalt-grid/react/parts`: `useGridParts`, `GridPartsRoot` and the other headless pieces for building a grid on `useCobaltGrid`.
- `@cobalt-grid/react/devtools`: `CobaltGridDevtools`, a development panel.
- `@cobalt-grid/react/ui`: `Menu`, `Dialog`, `Tree`, `GridTheme` and `tidyEntries`, the grid's own parts for your app.
- `@cobalt-grid/core/link`: `linkGrids` and `createGridChannel` link grids by messages. `alignGrids` and `createTransposedView` are in the same entry.
- `refreshRows` and `trackDataMutations`: change the data in place and see it update.
- A shadcn registry item, and starters for TanStack Query, router state, forms and parts.
- `@cobalt-grid/mcp`: an MCP server that serves the docs and examples to coding assistants, with a `get_example` tool. It joins the lockstep release.
- `llms.txt`, generated with a CI check.
- `npm run bump -- <version>` bumps every package version together.

Accessibility, touch and AI:

- `swipeActions`, `pullToRefresh` and held row drag: touch gestures. Header pin or hide by touch.
- `enableVoiceInput`: voice input.
- `chat`: a chat panel driven by your own model. The history starts at a user message and survives tab switches.
- Arrow-key navigation in the value tree filter list, and `aria-controls` and arrow keys in the theme designer tabs.

Scheduling views:

- Scheduling and recurrence engines in core: `scheduleTasks`, `scheduleTimedTasks`, working calendars (`isWorkingDay`, `addWorkingDays`, `workingDaysBetween`, `hasWorkHours`) and minute-based working hours.
- `GanttView`: link types, automatic scheduling (`autoSchedule`), a working calendar, working hours within a day, baselines (`baselineVariance`) and resource load (`resourceLoad`).
- `CalendarView`: week and day views with time slots, resource columns, repeating events, and changing or deleting one occurrence, this and following, or all (`occurrenceScope`).

Packages:

- `@cobalt-grid/dom`: the framework-free renderer package. It has the stylesheet parts, shared column layout and row scale maths, the shared header renderer (model, DOM writer, gestures, slots and lazy features), a small static header writer, and the internal body renderer contracts. It joins the lockstep release.

### Changed

- Themes, locales and server operator tables are generated from one source each. One token table writes the stylesheet theme blocks, the element's theme variables and the theme builder demo tokens. One locale catalogue writes the `LocaleText` type, the core and lazy English objects, the 15 packs and the element default. One JSON operator table is used by the Node server, the reference server and the PHP server. The published CSS is the same.
- The stylesheet is built from ordered parts in `packages/dom/src/css`, with a rule-set diff that checks the result.
- The 15 language packs are split into core and lazy halves, and `preloadLocale` and `localeText="de"` load a pack by code. A German app's first load carries about 2.8 KB gzip of German core strings, where the old whole pack added about 6.7 KB.
- All untranslated locale strings are translated in the 15 languages. These are machine translations. No native speaker has checked them. See roadmap item 5.7.
- First-load sizes are held by budgets in `scripts/size-budget.json`. Feature code loads on demand, and the size pass trimmed first-load code for the new features.
- Shared controllers in core. The edit gate, edit commit, clipboard keys and header navigation moved out of `useCobaltGrid` and the element into framework-free controllers. `useCobaltGrid` and the element's edit code are thin adapters.
- Merge walking, listener sets, pinned cell styles, `columnStepForKey` and `escapeHtml` are each written once. The starter configs have one master copy, and `check-starters` fails on drift.
- The element draws its header with the shared renderer. Column titles, sort marks and widths draw with the first rows. Resizing, reordering, menus and floating filters load just after. It gains multi-level group headers, check-all, header summaries and floating filter clear buttons, and its edit commit gate matches the React grid.
- An internal `__renderer` option mounts the shared header in the React grid. It is not public and not the default. The shared body and the default switch are planned for 2.0.0.
- One-off test files (`review-*`, `*fixes*`, `grok-*`, `audit-*`, `stage*`) are folded into the feature test files, and every assertion is kept.
- The demo code regions the website shows are marked.
- `docs/DECISIONS.md` has current counts and sizes. Decision 6.1 is accepted.
- Row label text for pivots comes from `localeText`.
- Standalone components accept a language pack or a code in `localeText`.
- The wall-clock time of a local `Date` reads its fields, so historic zones with offsets in seconds give whole days.

### Fixed

- The theme designer's active tab uses `Canvas` and `CanvasText`, so it keeps its contrast in Firefox.
Core:

- Filter queries bind at most a capped number of values.
- Dates in a zone with a historic seconds offset give whole days.
- `restoreState` validates new pivot settings, rolls back on failure, keeps column titles safe, and restores pivot date keys. Re-applying column edits works.
- `sortWorker` is kept when `setSortOptions` runs, and its wrappers are stable. Stale worker filter results are not shown after the rows change. Plain row data goes to the worker when data mutations are tracked.
- Lazy tree children take their ids from `getRowId`.
- Work hours and the Parquet writer no longer spread large arrays. A range with no working day throws.
- Legacy Excel readers bound cells to the sheet grid, and the OLE reader is hardened. The XLSX reader limits can be set so tests run fast.
- The node server bounds pivot row and column tuples before reading cells.
- The sync client sends no viewport window for pivots, and sends `clientId` only to viewport servers, including on SSE requests.
- An export of value labels writes text, without the column formatter.
- Alphanumeric sorts rank over distinct values and split once.

React:

- The `Tree` and `SavedFilters` components follow the controlled-prop rule.
- `AiLayer` hosts follow rebuilt toolbars and recycled cells.
- The newer grouping props apply after mount and are held with `onGroupingChange`.
- Calendar drag handles handle `pointercancel` and unmount.
- `api.setPinnedArea` loads its part and works without the handles, and `subscribe` is stable.
- `IntegratedChart` marks interactive points with a group role and its type buttons as pressed.
- `PropertyGrid` `collapsedCategories` follows its prop, has localised heads and a named checkbox. The `ChartStack` auto placeholder is localised.
- Hover pop-ups stay while hovered and keep focus. They close apart from `api.showPopup`.
- Title bar text renders in the server fallback.
- `GridParts` takes `tabIndex` and uses an isomorphic layout effect.
- Column edit events are not lost before the columns part loads.
- `AnchoredOverlays` measure again when overlays, rows, columns, layout or the row range change.
- Theme designer clipboard errors are caught, and its text stays readable over an app's own code styles.
- Rename by double click keeps the sort. `onColumnRenamed` fires only for user and API renames.
- Undo and redo in a grid showing a transposed view act on the source history.
- A throwing import `valueParser` falls back to the typed value with a warning.

Custom element and framework packages:

- The Angular package has `cobaltMenuClose`, `hideHeader` and `nonce`, keeps unset numbers unset, and no longer needs zone.js.
- Svelte, Solid and Preact take `hideHeader` and `nonce`, use the latest renderers in mounted cells, and clear the detail renderer.
- The element's limits are documented, and the element shows the English text of the lazy half until a pack's lazy half arrives.

Docs:

- API fixes, architecture, package tables and the Svelte README.
- The new locale keys are documented.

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
