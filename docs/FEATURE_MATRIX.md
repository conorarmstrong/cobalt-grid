# Feature matrix: Cobalt Grid against AG Grid

This page lists AG Grid features by area and says whether Cobalt Grid supports each one. It exists to show evaluators what is missing. Where a feature is only partly there, the note says what is not.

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

Cobalt Grid marks come from the source and the docs in this repository. The pages that carry the detail are [API](API.md), [Keyboard and mouse](KEYBOARD.md), [Getting started](GETTING_STARTED.md) and the [migration guide](MIGRATION_GUIDE.md#what-has-no-equivalent). Every Cobalt Grid feature here is MIT licensed. Nothing is paid.

Unless a row says otherwise, Cobalt Grid features are in the React component. The custom element is far smaller. See [its row](#theming-and-frameworks).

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
- A summary of the licensing page lists "Row Grouping and Multi-Column Sorting" together under Enterprise. The sorting page says nothing about an edition. I could not settle it, so multi-column sorting is marked Not confirmed.
- The context menu page lists PDF export among its default items. I did not find a PDF export page, so I could not confirm that AG Grid has a PDF export.
- Pages not read are marked Not checked. AG Grid may have changed them since.

## Rendering and scale

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Row virtualisation | Community | Supported | Rows are recycled. Scroll scaling lifts the browser height limit. |
| Column virtualisation | Community | Supported | It switches off while `colSpan`, `rowSpan` or `autoMergeColumns` is in use. |
| Infinite row model | Community | Partial | Blocks load as the user scrolls, with sort, filter and search sent to your API. Every response must carry `totalRows`, so an unknown total is not possible. Read-only. Pagination is ignored. |
| Server-side row model | Enterprise | Partial | The same flat block loader as above. See the next four rows for what it lacks. |
| Server-side grouping and aggregation | Enterprise | Partial | Groups load lazily, one level at a time, with child counts, skeleton rows and sum, avg, min, max and count aggregates. The column menu does not offer "Group by" in this mode, and there is no server-side pivot. |
| Server-side pivot and tree data | Enterprise | Missing | Client-side only. |
| Server-side edits and transactions | Enterprise | Missing | Cell edits are not applied to server rows. Call `refreshServerSide()` after changing data. |
| Viewport row model | Not checked | Missing | No such model. |
| Client-side transactions | Not checked | Supported | `applyTransaction` takes `add`, `update`, `remove` and `merge`. |
| Cell flashing on change | Not checked | Partial | `flashOnChange` flashes a cell when its numeric value changes. There is no call to flash chosen cells. |
| Row animation | Not confirmed | Missing | The stylesheet has no row move animation. |
| Overlays for loading and no rows | Not checked | Supported | Loading, empty and error overlays, with a retry button. |

## Columns

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Pin left and right | Not checked | Supported | By definition, by menu or by `setColumnPinned`. |
| Resize | Not checked | Supported | Drag the edge, or `setColumnWidth`. |
| Autosize to content | Not checked | Supported | Double-click the edge or `api.autoSizeColumns`. It measures up to 300 rows and caps at 640 px. |
| Flex sizing | Not checked | Supported | `flex` shares spare width. |
| Reorder by drag | Not checked | Supported | `reorderable: false` locks one. |
| Show and hide columns | Not checked | Supported | Toolbar columns panel with search, and the column menu. |
| Column state save and restore | Not checked | Partial | `serializeState` covers order, widths, hidden, pinned, sort, filters, search, paging, grouping and pivot. It leaves out the compound filter, selection and expansion. |
| Column groups | Community (inferred) | Partial | One band row only. `groupHeader` is one string per column. |
| Nested column groups | Community (inferred) | Missing | Nested names are joined into one string. |
| Open and close column groups with `columnGroupShow` | Community (inferred) | Missing | A band collapses to its first column. A child cannot choose when it shows. |
| Column spanning | Not checked | Supported | `colSpan(row, rowIndex)`. Not resolved in server-side mode. |
| Value getter | Not checked | Supported | `valueGetter(row)`. Used for display, sort, filter, search, grouping and export. |
| Value setter | Not checked | Supported | `valueSetter(row, value)` returns the new record. |
| Value parser | Not checked | Missing | Typed text is converted by `dataType`. Custom parsing goes in `valueSetter`. |
| Value formatter | Not checked | Supported | `valueFormatter(value, row, column)`. |
| Cell data types | Not checked | Supported | Twelve types, including currency, percent, select, badge, progress and rating. |
| Custom cell renderer | Community | Supported | React only. `cellRenderer(params)` or `renderCell`. It is not called for group rows, so there is no group cell renderer. |
| Custom header component | Not checked | Partial | `headerRenderer` replaces the label only. Sorting, menu and resize stay built in. |
| Cell classes and styles | Not checked | Supported | `cellClass`, `cellStyle`, `headerClass`. |
| Row classes and styles | Not checked | Missing | There is no row class or row style callback. |
| User-added calculated columns | Enterprise | Missing | Computed columns are defined in code with `valueGetter` or formulas. |
| Column menu customisation | Enterprise | Missing | `suppressMenu` hides the menu per column. There is no callback to change its items. |

## Rows

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Pagination | Community | Partial | Page size selector and first, previous, next and last buttons. Client-side only. Custom pagination components are not supported. |
| Pinned top and bottom rows | Community | Supported | `pinnedTopRows`, `pinnedBottomRows`. They ignore sort, filter and paging. |
| Pin a row from the context menu | Enterprise | Missing | Pass pinned rows as props. |
| Row dragging | Community (inferred) | Partial | One row per drag, by a handle column, and it reorders the stored order. The visible order does not change while a sort is on. No multi-row drag, drag between grids or external drop zones. |
| Row spanning | Not confirmed | Supported | `rowSpan`, and `autoMergeColumns` for equal neighbours. |
| Variable row height by callback | Community | Partial | Fixed height, or `GridRow.height` per row. There is no callback. |
| Wrapped text and auto row height | Not confirmed | Missing | Cells are one line and clip. |
| Full-width rows | Not checked | Missing | Detail rows span the width, but there is no full-width renderer for ordinary rows. |
| Row numbers column | Enterprise | Missing | |
| Tooltips | Not checked | Partial | `tooltip` returns text for the native `title` attribute. No custom tooltip component and no timing options. |

## Sorting

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Single-column sort | Community | Supported | Click cycles ascending, descending, off. |
| Multi-column sort | Not confirmed | Supported | Shift, Ctrl or Cmd click. A number shows the order. |
| Custom comparator | Not confirmed | Supported | `comparator(a, b, rowA, rowB)`. |
| Natural and case-insensitive text order | Not confirmed | Partial | Natural order is built in. There is no option for accent or case handling. The fast path ignores locale rules for ASCII text. |
| Missing values first or last | Not confirmed | Supported | `nullsPosition`. |
| Custom sort cycle (`sortingOrder`) | Not confirmed | Missing | The cycle is fixed. |
| Absolute-value sort | Not confirmed | Missing | |
| Post-sort callback | Not confirmed | Partial | No dedicated callback. A pipeline hook runs after the sort. |
| Sort from the keyboard | Not checked | Missing | Headers are not focusable. Call `toggleSort` from your own control. |

## Filtering

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Text, number and date column filters | Not confirmed | Partial | Sixteen operators. The built-in UI sets one condition per column. Two conditions joined by AND or OR need the engine. |
| Set filter | Enterprise | Partial | Value list with search and select all. It reads at most 5,000 distinct values and shows 400. No tree list. In server-side mode it lists only `options`. |
| Multi filter | Enterprise | Missing | |
| Floating filters | Not confirmed | Supported | One input per column with a short syntax such as `>100` and `10..20`. |
| Quick filter | Not confirmed | Supported | Every word must match some column. Hidden columns are searched. Formatted text is not. |
| Advanced filter and filter builder | Enterprise | Partial | The engine takes nested AND and OR groups through `setCompoundFilter`. There is no builder and no type-ahead input. Server-side requests do not carry it. |
| External filter | Not confirmed | Partial | No dedicated option. A pipeline hook can drop rows. |
| Custom filter components | Not confirmed | Missing | The filter UI is built in. `filterType` picks its kind. |
| Filters tool panel | Enterprise | Missing | See [Chrome](#chrome-menus-panels-and-status-bar). |
| Get and set the filter model | Not checked | Supported | `engine.setFilters`, `setColumnFilter` and `state.filters`. |

## Editing

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Cell editing | Not confirmed | Supported | F2, Enter, typing or double-click. |
| Built-in cell editors | Not confirmed | Partial | Text, number, date and select, and click-to-toggle for booleans. No large-text or rich select editor. |
| Custom cell editors | Not confirmed | Supported | React only. `cellEditor(params)` calls `commit` or `cancel`. |
| Conditional editing | Not confirmed | Supported | `editable` can be a function of the row. |
| Full-row editing | Not confirmed | Missing | Editing is per cell. |
| Batch editing | Not confirmed | Missing | Each edit commits at once. |
| Validation | Not confirmed | Partial | Validators flag a cell with an error or warning after the edit. The invalid value is still saved. |
| Undo and redo | Not confirmed | Partial | Covers edits, paste, fill and clear, 100 steps by default. Row adds, removes and transactions are not recorded. |
| Editing events | Not confirmed | Partial | `onCellValueChanged` only. There are no events for editing started or stopped. |
| Read-only edit mode | Not checked | Missing | Edits always write into the grid's own copy of the rows. |
| Fill handle | Enterprise | Supported | Drag, or Ctrl + D. Continues numbers, dates, month and weekday names, text with a trailing number and formulas. |
| Delete a range, copy range down, bulk edit | Enterprise | Partial | Delete, Backspace and Ctrl + D work. There is no Ctrl + Enter bulk edit. |

## Selection and clipboard

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Multi-row selection with checkboxes | Community (inferred) | Supported | Header checkbox selects every page. Shift extends a range. |
| Single-row selection mode | Not confirmed | Missing | `enableRowSelection` is always multi-select checkboxes. |
| Select a row by clicking it | Not confirmed | Missing | A click selects a cell. Use the checkbox or Space. |
| Row selectable callback | Not checked | Missing | |
| Group row selection that selects children | Not confirmed | Missing | Group and detail rows are not selectable. |
| Cell range selection | Enterprise | Supported | Drag, Shift and Ctrl click, multiple ranges, and keyboard extension. |
| Column selection from the header | Enterprise | Missing | |
| Auto-scroll while dragging a range | Not checked | Missing | Scroll first, then Shift + click. |
| Copy and paste ranges | Enterprise | Supported | Tab-separated text and an HTML table. Round-trips with Excel and Google Sheets. Values are coerced by column type. |
| Cut | Enterprise | Supported | One undo step. |
| Copy with headers | Enterprise | Supported | Through the context menu. |
| Copy selected rows | Enterprise | Missing | Copy is the current range only. |
| Clipboard processing callbacks | Enterprise | Missing | There are no hooks to change values on copy or paste. |
| Paste past the last row | Enterprise | Missing | The matrix is cut off. The grid does not add rows. |
| Paste from HTML | Not checked | Missing | Only the text format is read. |

## Grouping, aggregation, pivot, tree and master-detail

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Row grouping | Enterprise | Partial | Multi-level groups with counts and aggregates. No group footers, no grand total row, no group display types, and client-side only. |
| Row group panel | Enterprise | Supported | `showGroupPanel`, or "Group by" in the column menu. |
| Expand all and collapse all | Enterprise | Partial | Set `defaultExpanded` or `expandedGroups` through `setGrouping`. There is no one-call expand all. |
| Aggregation functions | Enterprise | Supported | `sum`, `avg`, `min`, `max`, `count`, `first`, `last` and `distinctCount`. |
| Custom aggregation functions | Enterprise | Supported | `CustomAggregationFn`, per column. |
| Pivot mode | Enterprise | Partial | `setPivot` builds pivot columns, row totals and a grand total. There is no pivot toggle or panel, no drag to pivot or value zones, and the output is read-only. |
| Tree data | Enterprise | Partial | Paths or parent ids. No aggregation up the tree. A path prefix with no row becomes a group row that cannot collapse. |
| Master-detail | Enterprise | Partial | A chevron opens a detail panel. The grid draws what `renderDetailRow` returns, and a nested `CobaltGrid` works. `masterDetail` is read once and cannot change after mount. The panel has one fixed height. |
| Group, tree and pivot in the server-side model | Enterprise | Missing | See [Rendering and scale](#rendering-and-scale). |

## Import and export

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| CSV export through the API | Community | Supported | Raw or formatted values, custom delimiter, optional BOM and formula-injection guard. Also TSV, JSON, Markdown and HTML. |
| CSV export from the context menu | Enterprise | Supported | Under the export menu and the cell menu. |
| Excel export | Enterprise | Partial | Typed cells, number formats, styled and frozen header, autofilter, formulas, several sheets and outline levels. No cell colours or fonts from `cellStyle`. None of images, merged cells, hyperlinks, Excel tables, notes, page setup or protection appear in the writer. |
| PDF export | Not confirmed | Supported | Latin-1 text only. Other characters print as `?`. Capped at 10,000 rows by default. |
| Export only selected or chosen columns | Community | Partial | Core functions take any rows and columns. The grid menu exports every processed row and the visible columns. |
| Export hooks for cell values and extra content | Community | Missing | There are no callbacks to prepend, append or rewrite exported content. |
| Import XLSX and CSV | Not checked | Supported | AG Grid has no importer that I found. This is extra, not a gap. |

## Charts and sparklines

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Integrated charts from a selection | Enterprise | Partial | One value column against one label column, at most 24 points. Five types: bar, line, area, pie and scatter. No negative values. |
| Application-created charts, chart toolbar and tool panels | Enterprise | Missing | `IntegratedChart` is a drawer you can render. It has no tool panels and no customisation. |
| Pivot and time-series charts, save and restore, image export | Enterprise | Missing | |
| Sparklines | Enterprise | Supported | Line, area, bar and win-loss. AG Grid's page lists line, area, bar and column. |

## Chrome: menus, panels and status bar

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Column menu | Enterprise | Partial | Sort, pin, autosize, group by, hide, and filter and column tabs. No item customisation. Pointer only. |
| Context menu | Enterprise | Partial | Copy, copy with headers, cut, paste, clear, chart and exports. `getContextMenuItems` only adds entries. The menu key does not open it. |
| Side bar and tool panels | Enterprise | Missing | The toolbar has a columns panel. There are no panels for grouping, pivot, values or filters, and no custom panels. |
| Status bar | Enterprise | Partial | Row counts, selection statistics and paging. The content is fixed. |
| Find | Enterprise | Missing | Quick search filters rows. It does not highlight matches or step between them. |
| Toolbar | Not checked | Supported | Search, undo and redo, chart, columns and export. `toolbarExtras` adds controls. |

## Accessibility, keyboard and locale

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| ARIA grid roles and live announcements | Community | Partial | Roles, `aria-sort`, `aria-activedescendant` and sort and filter announcements. Edits, selection and validation are not announced. No conformance report is published. |
| Cell keyboard navigation | Community | Supported | Arrows, Home, End, Page Up and Down, Tab, F2, Enter and type to edit. |
| Header keyboard navigation | Community | Missing | Headers are not focusable. Sorting, the column menu and resizing need a pointer. |
| Right-to-left layout | Not confirmed | Missing | |
| Text translation | Not checked | Partial | `localeText` replaces most strings. Only English ships. The toolbar and formula `aria-label` values and the chart and view components are fixed English. |
| Locale-aware number and date formats | Not checked | Partial | Built-in formats are en-US numbers and ISO dates. Use `valueFormatter`. |
| Reduced motion and forced colours | Not checked | Supported | Handled in the stylesheet. |

## Theming and frameworks

| Feature | AG Grid edition | Cobalt Grid | Note |
| --- | --- | --- | --- |
| Themes and CSS styling | Community | Partial | Seven themes and `--cg-*` variables. There is no theme builder yet. |
| React | Community | Supported | React 18 and 19. |
| Angular, Vue and plain JavaScript | Community | Partial | Through `<cobalt-grid>`, a plain table. It has no virtualisation, column menu, set filter, selection, pinning, resizing, reordering or keyboard navigation. It shows 500 rows. There are no typed wrappers. |
| Server-side rendering | Not checked | Missing | Not tested. |

## Totals

Counts are of the rows above.

| Mark | Rows |
| --- | ---: |
| Supported | 47 |
| Partial | 37 |
| Missing | 43 |

A row counts for one, whatever its size. The totals are a rough guide, not a score.

## Largest gaps

1. No side bar or tool panels. Grouping, pivoting, values and filters are set in code or through the header.
2. The server-side row model is read-only. It has lazy server-side groups, but no pivot, tree data, edits or unknown total.
3. Headers cannot be reached by keyboard. Sorting, the column menu and resizing need a pointer.
4. No wrapped text and no automatic row height.
5. No nested column groups and no right-to-left layout.
6. Charts are one series, with five types and no tool panels.
7. Excel export is plain. No cell styles, images, merged cells or hyperlinks.
8. No filter builder, multi filter or custom filter components. The UI sets one condition per column.
9. The custom element is a small table, so Vue and Angular users get a much weaker grid than React users.
10. No full-row or batch editing, and no value parser.
