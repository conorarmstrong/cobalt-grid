# Feature matrix: Cobalt Grid against AG Grid

This page lists AG Grid features by area and says whether Cobalt Grid supports each one. It exists to show evaluators what is missing. Where a feature is only partly there, the note says what is not. The last column says what the project plans to do about it.

Related pages: [Migration guide](MIGRATION_GUIDE.md), [API reference](API.md), [Keyboard and mouse](KEYBOARD.md), [Getting started](GETTING_STARTED.md).

## Contents

1. [How to read this page](#how-to-read-this-page)
2. [What was checked, and what was not](#what-was-checked-and-what-was-not)
3. [Rendering and scale](#rendering-and-scale)
4. [Columns](#columns)
5. [Rows](#rows)
6. [Sorting](#sorting)
7. [Filtering](#filtering)
8. [Editing](#editing)
9. [Selection and clipboard](#selection-and-clipboard)
10. [Grouping, aggregation, pivot, tree and master-detail](#grouping-aggregation-pivot-tree-and-master-detail)
11. [Import and export](#import-and-export)
12. [Charts and sparklines](#charts-and-sparklines)
13. [Chrome: menus, panels and status bar](#chrome-menus-panels-and-status-bar)
14. [Accessibility, keyboard and locale](#accessibility-keyboard-and-locale)
15. [Theming and frameworks](#theming-and-frameworks)
16. [Totals](#totals)
17. [Largest gaps](#largest-gaps)

## How to read this page

| Mark | Meaning |
| --- | --- |
| Supported | The feature exists in this repository and does what the AG Grid feature does, for the cases the note names. |
| Partial | Something close exists. The note says what is missing. |
| Missing | Nothing in the source does this. |

The "AG Grid edition" column says whether AG Grid sells the feature in its free Community edition or its paid Enterprise edition. It takes one of four values.

| Value | Meaning |
| --- | --- |
| Community, Enterprise | A page I read states it, or its example imports from `ag-grid-community` or `ag-grid-enterprise`. "Inferred" means it comes from the imports alone. |
| Not confirmed | I read the AG Grid page for the feature, and it does not state an edition. |
| Not checked | I did not read an AG Grid page for the feature. Its existence and edition are from general knowledge and are not confirmed here. |

The "Plan" column is filled for every feature marked Partial or Missing. It holds one of three things.

| Value | Meaning |
| --- | --- |
| A roadmap number | [ROADMAP.md](../ROADMAP.md) already covers it. Several numbers are listed when more than one item applies. |
| Proposed | Not yet on the roadmap. The cell gives the scope in one line and a size of small, medium or large. A proposal is a candidate, not a commitment. |
| Not planned | A reason is given. A client-side MIT grid should not try to do everything AG Grid does. |

Cobalt Grid marks come from the source and the docs in this repository. The pages that carry the detail are [API](API.md), [Keyboard and mouse](KEYBOARD.md), [Getting started](GETTING_STARTED.md) and the [migration guide](MIGRATION_GUIDE.md#what-has-no-equivalent). Every Cobalt Grid feature here is MIT licensed. Nothing is paid.

Unless a row says otherwise, Cobalt Grid features are in the React component. The custom element has fewer. See [its row](#theming-and-frameworks).

## What was checked, and what was not

AG Grid pages were read on 10 December 2026. The pages showed AG Grid version 37.0.0.

Pages read:

- Community versus Enterprise and the licensing page.
- Sorting, filtering overview, Set Filter, Advanced Filter and Multi Filter.
- Cell editing, undo and redo, row selection, cell selection, clipboard and Find.
- Row grouping, aggregation, pivoting, tree data, master detail and row numbers.
- Server-side model, infinite scrolling, row height, row spanning, row dragging and row pinning.
- Column groups, column menu, context menu, side bar and status bar.
- CSV export, Excel export, integrated charts and sparklines.
- Accessibility and right-to-left.

Known limits of this check:

- The AG Grid pages were fetched through a summarising tool, not read in full. Sub-feature lists come from page headings and summaries.
- The Community versus Enterprise page is short. It lists only a dozen headline features. Most editions here come from per-feature pages.
- A summary of the licensing page lists "Row Grouping and Multi-Column Sorting" together under Enterprise. The sorting page documents multi-column sort with no edition and its examples import from `ag-grid-community`. Multi-column sorting is marked Community (inferred). The two pages disagree.
- AG Grid pages mention PDF export in the export events and a related link. I did not read a PDF export page, so its edition is still not confirmed.
- A second pass on 10 December 2026 re-read the licensing, sorting, row spanning, row height, right-to-left, CSV export, filtering overview, text filter, external filter, row pinning and cell editing pages. The row selection page I tried returned an error, so selection rows are unchanged.
- The 321-item comparison with 12 grids, AG Grid included, made on 11 December 2026, was built in 1.3.0 to 1.7.0. What was built is in the [changelog](../CHANGELOG.md). Where this page and the changelog differ, trust the changelog.
- Pages not read are marked Not checked. AG Grid may have changed them since.

## Rendering and scale

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Row virtualisation | Community | Supported | Rows are recycled. Scroll scaling lifts the browser height limit. | - |
| Column virtualisation | Community | Supported | It switches off while `colSpan`, `rowSpan` or `autoMergeColumns` is in use. | - |
| Infinite row model | Community | Partial | Blocks load as the user scrolls, with sort, filter and search sent to your API. Every response must carry `totalRows`, so an unknown total is not possible. Read-only. Pagination is ignored. | Proposed: let a response omit `totalRows` and carry `hasMore`. Size: medium. |
| Server-side row model | Enterprise | Partial | Blocks load on demand, with sort, filter and search sent to your API. See the next four rows for what it lacks. | See the next four rows. |
| Server-side grouping and aggregation | Enterprise | Partial | Groups load lazily, one level at a time, with child counts, skeleton rows and sum, avg, min, max and count aggregates. The column menu does not offer "Group by" in this mode, and there is no server-side pivot. | - |
| Server-side pivot and tree data | Enterprise | Missing | Client-side only. | Not planned: each backend would need its own pivot and tree contract. Client-side pivot and tree cover data that fits in memory. |
| Server-side edits and transactions | Enterprise | Partial | Users cannot edit server-side cells in the grid. Your code can change a loaded row with `updateServerRow` and mark blocks stale. `@cobalt-grid/sync` does this for changes pushed by a server. | Proposed: editing server-side cells in the grid. Size: medium. |
| Viewport row model | Not checked | Missing | No such model. | Not planned: server-side blocks with pushed changes (3.10) serve the same need. |
| Client-side transactions | Not checked | Supported | `applyTransaction` takes `add`, `update`, `remove` and `merge`. | - |
| Cell flashing on change | Not checked | Partial | `flashOnChange` flashes a cell when its numeric value changes. There is no call to flash chosen cells. | Proposed: add `api.flashCells(rowIds, colKeys)`. Size: small. |
| Row animation | Not confirmed | Missing | The stylesheet has no row move animation. The AG Grid pages I read do not mention `animateRows`. | Not planned: rows are recycled, so move animation costs more than it gives. |
| Overlays for loading and no rows | Not checked | Supported | Loading, empty and error overlays, with a retry button. | - |

## Columns

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Pin left and right | Not checked | Supported | By definition, by menu or by `setColumnPinned`. | - |
| Resize | Not checked | Supported | Drag the edge, or `setColumnWidth`. | - |
| Autosize to content | Not checked | Supported | Double-click the edge or `api.autoSizeColumns`. It measures up to 300 rows and caps at 640 px. | - |
| Flex sizing | Not checked | Supported | `flex` shares spare width. | - |
| Reorder by drag | Not checked | Supported | `reorderable: false` locks one. | - |
| Show and hide columns | Not checked | Supported | Toolbar columns panel with search, and the column menu. | - |
| Column state save and restore | Not checked | Partial | `serializeState` covers order, widths, hidden, pinned, sort, filters, search, paging, grouping and pivot. It leaves out the compound filter, selection and expansion. | Proposed: add the compound filter and tree expansion to `serializeState`. Size: small. |
| Column groups | Community (inferred) | Partial | One band row only. `groupHeader` is one string per column. | Proposed: nested `groupHeader` paths with several band rows. Size: medium. |
| Nested column groups | Community (inferred) | Missing | Nested names are joined into one string. | Proposed: same item as column groups. Size: medium. |
| Open and close column groups with `columnGroupShow` | Community (inferred) | Missing | A band collapses to its first column. A child cannot choose when it shows. | Proposed: per-child `columnGroupShow`, after nested groups land. Size: small. |
| Column spanning | Not checked | Supported | `colSpan(row, rowIndex)`. Not resolved in server-side mode. | - |
| Value getter | Not checked | Supported | `valueGetter(row)`. Used for display, sort, filter, search, grouping and export. | - |
| Value setter | Not checked | Supported | `valueSetter(row, value)` returns the new record. | - |
| Value parser | Not checked | Missing | Typed text is converted by `dataType`. Custom parsing goes in `valueSetter`. AG Grid has `valueParser`. | Proposed: add `valueParser(text, row, column)` ahead of `valueSetter`. Size: small. |
| Value formatter | Not checked | Supported | `valueFormatter(value, row, column)`. | - |
| Cell data types | Not checked | Supported | Twelve types, including currency, percent, select, badge, progress and rating. | - |
| Custom cell renderer | Community | Supported | React only. `cellRenderer(params)` or `renderCell`. It is not called for group rows, so there is no group cell renderer. | - |
| Custom header component | Not checked | Partial | `headerRenderer` replaces the label only. Sorting, menu and resize stay built in. | Proposed: `headerComponent` that keeps built-in sort, menu and resize. Size: small. |
| Cell classes and styles | Not checked | Supported | `cellClass`, `cellStyle`, `headerClass`. | - |
| Row classes and styles | Not checked | Missing | There is no row class or row style callback. | Proposed: add `getRowClass` and `getRowStyle` callbacks. Size: small. |
| User-added calculated columns | Enterprise | Missing | Computed columns are defined in code with `valueGetter` or formulas. | Not planned: needs a formula editing UI. Define computed columns in code with `valueGetter` or formulas. |
| Column menu customisation | Enterprise | Missing | `suppressMenu` hides the menu per column. There is no callback to change its items. | Proposed: add `getColumnMenuItems` to add, remove or reorder items. Size: small. |

## Rows

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Pagination | Community | Partial | Page size selector and first, previous, next and last buttons. Client-side only. Custom pagination components are not supported. | Not planned: custom pager components are not worth the API. The built-in pager and `localeText` cover most needs. Server paging is the block loader. |
| Pinned top and bottom rows | Community | Supported | `pinnedTopRows`, `pinnedBottomRows`. They ignore sort, filter and paging. | - |
| Pin a row from the context menu | Enterprise | Missing | Pass pinned rows as props. | Not planned: pass `pinnedTopRows` from your own state and add a menu entry with `contextMenuItems`. |
| Row dragging | Community (inferred) | Partial | One row per drag, by a handle column, and it reorders the stored order. The visible order does not change while a sort is on. No multi-row drag, drag between grids or external drop zones. | Proposed: multi-row drag and a managed order that works while a sort is on. Size: medium. |
| Row spanning | Community (inferred) | Supported | `rowSpan`, and `autoMergeColumns` for equal neighbours. AG Grid needs `CellSpanModule`. | - |
| Variable row height by callback | Community | Partial | Fixed height, or `GridRow.height` per row. There is no callback. | Proposed: add `getRowHeight(row)`, built with 4.5. Size: small. |
| Wrapped text and auto row height | Not confirmed | Supported | `wrapText` and `autoHeight` on a column. AG Grid has both, and does not state an edition for them. | - |
| Full-width rows | Not checked | Missing | Detail rows span the width, but there is no full-width renderer for ordinary rows. | Proposed: a `fullWidthRow` predicate and renderer, reusing the detail row layout. Size: small. |
| Row numbers column | Enterprise | Missing |  | Proposed: a `rowNumbers` option that adds a pinned index column. Size: small. |
| Tooltips | Not checked | Partial | `tooltip` returns text for the native `title` attribute. No custom tooltip component and no timing options. | Proposed: custom tooltip renderer with show and hide delays. Size: small. |

## Sorting

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Single-column sort | Community | Supported | Click cycles ascending, descending, off. | - |
| Multi-column sort | Community (inferred) | Supported | Shift, Ctrl or Cmd click. A number shows the order. | - |
| Custom comparator | Community (inferred) | Supported | `comparator(a, b, rowA, rowB)`. | - |
| Natural and case-insensitive text order | Community (inferred) | Partial | Natural order is built in. There is no option for accent or case handling. The fast path ignores locale rules for ASCII text. | Proposed: a sort locale and accent option per column. Size: small. |
| Missing values first or last | Community (inferred) | Supported | `nullsPosition`. | - |
| Custom sort cycle (`sortingOrder`) | Community (inferred) | Missing | The cycle is fixed. AG Grid has `sortingOrder`. | Proposed: a `sortingOrder` option per column. Size: small. |
| Absolute-value sort | Community (inferred) | Missing | AG Grid sorts by absolute value with `sort: { direction, type: 'absolute' }`. | Not planned: a `comparator` does it in one line. |
| Post-sort callback | Community (inferred) | Partial | No dedicated callback. A pipeline hook runs after the sort. AG Grid has `postSortRows`. | Not planned: a pipeline hook already runs after the sort. |
| Sort from the keyboard | Not checked | Supported | Enter or Space on a focused header sorts it. Shift, Ctrl or Cmd adds to a multi-sort. | - |

## Filtering

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Text, number and date column filters | Community | Partial | Seventeen operators. The built-in UI sets one condition per column. Two conditions joined by AND or OR need the engine. AG Grid allows two in the UI by default. | Proposed: filter menu UI for two conditions joined by AND or OR. Size: medium. |
| Set filter | Enterprise | Partial | Value list with search and select all. It reads at most 5,000 distinct values and shows 400. No tree list. In server-side mode it lists only `options`. | Proposed: `getFilterValues` callback so the server-side set filter lists real distinct values. Size: medium. |
| Multi filter | Enterprise | Missing |  | Not planned: one filter kind per column is enough. The compound filter joins conditions. |
| Floating filters | Not confirmed | Supported | One input per column with a short syntax such as `>100` and `10..20`. | - |
| Quick filter | Not confirmed | Supported | Every word must match some column. Hidden columns are searched. Formatted text is not. | - |
| Advanced filter and filter builder | Enterprise | Partial | The engine takes nested AND and OR groups through `setCompoundFilter`. There is no builder and no type-ahead input. Server-side requests do not carry it. | Proposed: builder UI over `setCompoundFilter`, with server-side requests carrying it. Size: large. |
| External filter | Community (inferred) | Partial | No dedicated option. A pipeline hook can drop rows. AG Grid uses `isExternalFilterPresent` and `doesExternalFilterPass`. | Proposed: add `isExternalFilterPresent` and `doesExternalFilterPass`. Size: small. |
| Custom filter components | Not confirmed | Missing | The filter UI is built in. `filterType` picks its kind. | Proposed: `filterComponent` for React columns. Size: medium. |
| Filters tool panel | Enterprise | Missing | See [Chrome](#chrome-menus-panels-and-status-bar). | Proposed: a filters panel inside the side bar. Size: small. |
| Get and set the filter model | Not checked | Supported | `engine.setFilters`, `setColumnFilter` and `state.filters`. | - |

## Editing

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Cell editing | Community (inferred) | Supported | F2, Enter, typing or double-click. | - |
| Built-in cell editors | Not confirmed | Partial | Text, number, date and select, and click-to-toggle for booleans. No large-text or rich select editor. | Proposed: a large-text editor and a searchable select editor. Size: small. |
| Custom cell editors | Not confirmed | Supported | React only. `cellEditor(params)` calls `commit` or `cancel`. | - |
| Conditional editing | Not confirmed | Supported | `editable` can be a function of the row. | - |
| Full-row editing | Not confirmed | Missing | Editing is per cell. AG Grid has full-row editing and its events. | Proposed: edit a whole row, commit or cancel it as one step. Size: medium. |
| Batch editing | Not confirmed | Missing | Each edit commits at once. AG Grid has a batch editing mode. | Proposed: hold edits until a commit call, with one undo step. Shares code with full-row editing. Size: medium. |
| Validation | Not confirmed | Partial | Validators flag a cell with an error or warning after the edit. The invalid value is still saved. | Proposed: an option to refuse invalid values instead of saving them. Size: small. |
| Undo and redo | Not confirmed | Supported | Edits, paste, fill, clear, and rows added, removed or moved. 100 steps by default. Streaming transactions are left out on purpose. | - |
| Editing events | Community (inferred) | Partial | `onCellValueChanged` only. There are no events for editing started or stopped. AG Grid has seven editing events. | Proposed: `onCellEditingStarted` and `onCellEditingStopped`. Size: small. |
| Read-only edit mode | Not checked | Missing | Edits always write into the grid's own copy of the rows. | Proposed: `onCellEditRequest` with an option that skips the local write. Size: small. |
| Fill handle | Enterprise | Supported | Drag, or Ctrl + D. Continues numbers, dates, month and weekday names, text with a trailing number and formulas. | - |
| Delete a range, copy range down, bulk edit | Enterprise | Partial | Delete, Backspace and Ctrl + D work. There is no Ctrl + Enter bulk edit. | Proposed: Ctrl + Enter writes the typed value to the whole range. Size: small. |

## Selection and clipboard

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Multi-row selection with checkboxes | Community (inferred) | Supported | Header checkbox selects every page. Shift extends a range. | - |
| Single-row selection mode | Not confirmed | Missing | `enableRowSelection` is always multi-select checkboxes. The AG Grid single-row page returned an error, so its edition is unchecked. | Proposed: `selectionMode` of `single` or `multiple`. Size: small. |
| Select a row by clicking it | Not confirmed | Missing | A click selects a cell. Use the checkbox or Space. | Proposed: `selectOnClick` option, built with single-row mode. Size: small. |
| Row selectable callback | Not checked | Missing |  | Proposed: add `isRowSelectable(row)`. Size: small. |
| Group row selection that selects children | Not confirmed | Missing | Group and detail rows are not selectable. | Not planned: children can be filtered or collapsed, so the meaning is unclear. Select by row id from your own code. |
| Cell range selection | Enterprise | Supported | Drag, Shift and Ctrl click, multiple ranges, and keyboard extension. | - |
| Column selection from the header | Enterprise | Missing |  | Not planned: rare in practice. Range selection covers it. |
| Auto-scroll while dragging a range | Not checked | Missing | Scroll first, then Shift + click. | Proposed: scroll the body when the pointer nears an edge during a range drag. Size: small. |
| Copy and paste ranges | Enterprise | Supported | Tab-separated text and an HTML table. Round-trips with Excel and Google Sheets. Values are coerced by column type. | - |
| Cut | Enterprise | Supported | One undo step. | - |
| Copy with headers | Enterprise | Supported | Through the context menu. | - |
| Copy selected rows | Enterprise | Missing | Copy is the current range only. | Proposed: a copy action for the selected rows, not only the range. Size: small. |
| Clipboard processing callbacks | Enterprise | Missing | There are no hooks to change values on copy or paste. | Proposed: `processCellForClipboard` and `processCellFromClipboard`. Size: small. |
| Paste past the last row | Enterprise | Missing | The matrix is cut off. The grid does not add rows. | Proposed: an `onPasteOverflow` callback so the app can add rows. Size: small. |
| Paste from HTML | Not checked | Missing | Only the text format is read. | Not planned: Excel and Sheets also put tab-separated text on the clipboard. Reading HTML adds a sanitising burden. |

## Grouping, aggregation, pivot, tree and master-detail

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Row grouping | Enterprise | Partial | Multi-level groups with counts and aggregates. No group footers, no grand total row, no group display types, and client-side only. | Proposed: group footers and a grand total row. Group display types are not planned. Size: medium. |
| Row group panel | Enterprise | Supported | `showGroupPanel`, or "Group by" in the column menu. | - |
| Expand all and collapse all | Enterprise | Partial | Set `defaultExpanded` or `expandedGroups` through `setGrouping`. There is no one-call expand all. | Proposed: `expandAll` and `collapseAll` on the grouping and tree API. Size: small. |
| Aggregation functions | Enterprise | Supported | `sum`, `avg`, `min`, `max`, `count`, `first`, `last`, `distinctCount`, `median`, `stdDev`, `variance`, `range` and `uniqueValues`. | - |
| Custom aggregation functions | Enterprise | Supported | `CustomAggregationFn`, per column. | - |
| Pivot mode | Enterprise | Partial | `setPivot` builds pivot columns, row totals and a grand total. There is no pivot toggle or panel, no drag to pivot or value zones, and the output is read-only. | Proposed: pivot toggle and value and column zones in the side bar. Size: large. |
| Tree data | Enterprise | Supported | Paths or parent ids. Parent rows can show aggregates of their descendants, and those cells are read-only. A path prefix with no row becomes a group row. | - |
| Master-detail | Enterprise | Partial | A chevron opens a detail panel. The grid draws what `renderDetailRow` returns, and a nested `CobaltGrid` works. `masterDetail` is read once and cannot change after mount. The panel has one fixed height. | Proposed: allow `masterDetail` to change after mount and give each detail row its own height. Size: small. |
| Group, tree and pivot in the server-side model | Enterprise | Partial | Grouping only. See [Rendering and scale](#rendering-and-scale). | Tree and pivot are not planned, see above. |

## Import and export

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| CSV export through the API | Community | Supported | Raw or formatted values, custom delimiter, optional BOM and formula-injection guard. Also TSV, JSON, Markdown and HTML. | - |
| CSV export from the context menu | Enterprise | Supported | Under the export menu and the cell menu. | - |
| Excel export | Enterprise | Partial | Typed cells, number formats, styled and frozen header, autofilter, formulas, several sheets and outline levels. No cell colours or fonts from `cellStyle`. None of images, merged cells, hyperlinks, Excel tables, notes, page setup or protection appear in the writer. | Proposed: write `cellStyle` colours, fonts and borders as XLSX styles. Images and Excel tables are not planned. Size: medium. |
| PDF export | Enterprise | Yes | Text beyond Western European needs a font from you. Capped at 10,000 rows by default. Margins, orientation, colours, images, a cover page and right-to-left text are options. | Built in 1.7.0. |
| Export only selected or chosen columns | Community | Partial | Core functions take any rows and columns. The grid menu exports every processed row and the visible columns. | Proposed: export options for selected rows and column keys in the menu and toolbar. Size: small. |
| Export hooks for cell values and extra content | Community | Missing | There are no callbacks to prepend, append or rewrite exported content. | Proposed: `processCell`, `prependContent` and `appendContent` export callbacks. Size: small. |
| Import XLSX and CSV | Not checked | Supported | AG Grid has no importer that I found. This is extra, not a gap. | - |

## Charts and sparklines

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Integrated charts from a selection | Enterprise | Partial | One label column against one or more value columns, with up to 8 series. Five types: bar, line, area, pie and scatter. Pie uses the first series. | 4.9. More chart types are not planned. |
| Application-created charts, chart toolbar and tool panels | Enterprise | Missing | `IntegratedChart` is a drawer you can render. It has no tool panels and no customisation. | Not planned: chart authoring is a product of its own. Feed the grid data to a charting library. |
| Pivot and time-series charts, save and restore, image export | Enterprise | Missing |  | Not planned: same reason as above. |
| Sparklines | Enterprise | Supported | Line, area, bar and win-loss. AG Grid's page lists line, area, bar and column. | - |

## Chrome: menus, panels and status bar

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Column menu | Enterprise | Partial | Sort, pin, autosize, group by, hide, and filter and column tabs. No item customisation. It opens from the keyboard. | Proposed: same item as column menu customisation. Size: small. |
| Context menu | Enterprise | Partial | Copy, copy with headers, cut, paste, clear, chart and exports. `contextMenuItems` gets the built-in entries and returns the whole list, so it can also remove and replace them. The Menu key and Shift + F10 open it. | Done: `contextMenuItems(params, defaults)`. |
| Side bar and tool panels | Enterprise | Missing | The toolbar has a columns panel. There are no panels for grouping, pivot, values or filters, and no custom panels. | Proposed: a side bar with columns, filters and grouping panels, and custom panels. Size: large. |
| Status bar | Enterprise | Partial | Row counts, selection statistics and paging. The content is fixed. | Proposed: `statusPanels` option with custom content. Size: small. |
| Find | Enterprise | Missing | Quick search filters rows. It does not highlight matches or step between them. | Proposed: highlight matches of quick search and step between them. Size: medium. |
| Toolbar | Not checked | Supported | Search, undo and redo, chart, columns and export. `toolbarExtras` adds controls. | - |

## Accessibility, keyboard and locale

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| ARIA grid roles and live announcements | Community | Partial | Roles, `aria-sort`, `aria-activedescendant` and sort and filter announcements. Edits, selection and validation are not announced. No conformance report is published. | Proposed: announce edits, selection and validation. 2.2 covers the manual screen reader pass. Size: small. |
| Cell keyboard navigation | Community | Supported | Arrows, Home, End, Page Up and Down, Tab, F2, Enter and type to edit. | - |
| Header keyboard navigation | Community | Supported | Headers take focus. Sort, resize, reorder and the column menu work from the keyboard. See [Keyboard and mouse](KEYBOARD.md#header-navigation). | - |
| Right-to-left layout | Community (inferred) | Supported | `dir="rtl"` or `dir="auto"`, in the React component. AG Grid has `enableRtl`. | - |
| Text translation | Not checked | Partial | `localeText` replaces most strings. Fifteen language packs ship as entry points, unchecked by native speakers. The toolbar and formula `aria-label` values and the chart and view components are fixed English. | Proposed: route the remaining fixed English strings through `localeText`. Size: small. |
| Locale-aware number and date formats | Not checked | Supported | `locale` and `currency` on the grid or a column. The status bar and charts still follow the browser. | - |
| Reduced motion and forced colours | Not checked | Supported | Handled in the stylesheet. | - |

## Theming and frameworks

| Feature | AG Grid edition | Cobalt Grid | Note | Plan |
| --- | --- | --- | --- | --- |
| Themes and CSS styling | Community | Supported | Seven themes, `--cg-*` variables, an automatic light and dark pair, and a theme builder in the demo site. | - |
| React | Community | Supported | React 18 and 19. | - |
| Angular, Vue and plain JavaScript | Community | Partial | Through `<cobalt-grid>`, which is virtualised and has the column menu, filters, pinning, paging, range selection and keyboard navigation. It has undo, paste, row selection, a context menu and cell renderers, but lacks charts and more. See [Not in the element](API.md#not-in-the-element). Vue has a typed package. Angular has a guide. | 4.24 |
| Server-side rendering | Not checked | Supported | Tested with `renderToString`, hydration and a Next.js build. See [Server rendering](SSR.md). | - |

## Totals

Counts are of the rows above.

| Mark | Rows |
| --- | ---: |
| Supported | 55 |
| Partial | 37 |
| Missing | 35 |

A row counts for one, whatever its size. The totals are a rough guide, not a score.

## Largest gaps

1. No side bar or tool panels. Grouping, pivoting, values and filters are set in code or through the header.
2. The server-side row model is read-only. It has lazy server-side groups, but no pivot, tree data, edits or unknown total.
3. No nested column groups.
4. No group footers or grand total row.
5. Charts have five types and no tool panels.
6. Excel export is plain. No cell styles, images, merged cells or hyperlinks.
7. No filter builder, multi filter or custom filter components. The UI sets one condition per column.
8. The custom element lacks features the React component has, so Vue and Angular users get less.
9. No full-row or batch editing, and no value parser.
