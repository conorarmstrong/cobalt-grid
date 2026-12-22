# API reference

This page lists the public surface of the core and React packages, the custom element, and parts of the sync package. Every name, type and default here was checked against the source in `packages/`. Where a limit applies, it is stated next to the item.

Related pages: [Getting started](GETTING_STARTED.md), [Architecture](ARCHITECTURE.md), [Theming](THEMING.md), [Keyboard and mouse](KEYBOARD.md), [Formula reference](FORMULA_REFERENCE.md), [Migration guide](MIGRATION_GUIDE.md).

## Contents

1. [Packages and imports](#packages-and-imports)
2. [CobaltGrid props](#cobaltgrid-props)
3. [Column definitions](#column-definitions)
4. [Renderer, editor and menu types](#renderer-editor-and-menu-types)
5. [CobaltGridApi and useCobaltGrid](#cobaltgridapi-and-usecobaltgrid)
6. [Panels, toolbar and tooltips](#panels-toolbar-and-tooltips)
7. [Core data types](#core-data-types)
8. [GridState](#gridstate)
9. [GridEngine](#gridengine)
10. [Changing data in place](#changing-data-in-place), [Linking grids](#linking-grids), [Building a grid from parts](#building-a-grid-from-parts), [Developer tools](#developer-tools)
11. [Server-side row model](#server-side-row-model)
12. [Row transactions](#row-transactions)
13. [Data pipeline helpers](#data-pipeline-helpers)
14. [Input and output](#input-and-output)
15. [HistoryManager](#historymanager)
16. [AuditGovernanceManager](#auditgovernancemanager)
17. [FormulaEngine](#formulaengine)
18. [Spreadsheet helpers](#spreadsheet-helpers), [Sheet tools](#sheet-tools)
19. [Views, plugins and AI helpers](#views-plugins-and-ai-helpers)
20. [Migration converters](#migration-converters)
21. [Standalone React components](#standalone-react-components)
22. [Workbook](#workbook)
23. [The custom element](#the-custom-element)
24. [localeText keys](#localetext-keys)
25. [Supporting core types](#supporting-core-types)
26. [The sync package](#the-sync-package)
27. [Framework packages](#framework-packages)
28. [The light React component](#the-light-react-component)

## Packages and imports

| Package | Entry | What it exports |
| --- | --- | --- |
| `@cobalt-grid/core` | `index.ts` | Everything in sections 6 to 19: types, `GridEngine`, pipeline functions, `FormulaEngine`, I/O, history, audit, migrations, virtualisers. No runtime dependencies. |
| `@cobalt-grid/core/link` | `grid-link.ts` | `linkGrids` and `createGridChannel`, with their types. See [Linking grids](#linking-grids). Not in the main entry. |
| `@cobalt-grid/react` | `index.ts` | `CobaltGrid`, `CobaltWorkbook`, `Sparkline`, `IntegratedChart`, `KanbanView`, `GanttView`, `CalendarView`, `useCobaltGrid`, `DEFAULT_LOCALE_TEXT`, `preloadLocale`, `Icon`, and their types. |
| `@cobalt-grid/react/parts` | `parts.ts` | Headless pieces for building your own grid on `useCobaltGrid`. See [Building a grid from parts](#building-a-grid-from-parts). Not loaded by the main entry. |
| `@cobalt-grid/react/ui` | `ui.ts` | `Menu`, `Dialog`, `Tree`, `GridTheme` and `tidyEntries`, the grid's own menu, dialog and tree for your app. See [Menu, dialog and tree parts](#menu-dialog-and-tree-parts). Not loaded by the main entry. |
| `@cobalt-grid/react/devtools` | `devtools.ts` | `CobaltGridDevtools`, a panel for development. See [Developer tools](#developer-tools). Not loaded by the main entry. |
| `@cobalt-grid/react/theme` | `theme.ts` | `createTheme`, `iconSet`, the token names and types, and the DTCG and Tokens Studio export and import. See [Themes in code](#themes-in-code). Not loaded by the main entry. |
| `@cobalt-grid/react/lite` | `lite.ts` | `CobaltGridLite`, a light React component over `<cobalt-grid>`. See [The light React component](#the-light-react-component). Not loaded by the main entry, and the main entry is not loaded by it. |
| `@cobalt-grid/react/designer` | `designer.ts` | `ThemeDesigner`, a visual designer for themes and grids. See [Theme designer](#theme-designer). Not loaded by the main entry. |
| `@cobalt-grid/react/styles.css` | CSS | Required. All grid styling and the `--cg-*` variables. |
| `@cobalt-grid/web-components` | `index.ts` | `CobaltGridElement`, `defineCobaltGridElement`, `WebComponentTheme`, `LocaleText`. Importing the package registers `<cobalt-grid>`. |
| `@cobalt-grid/core/filter-sql` | `filter-sql.ts` | `createFilterModel`, `filterModelToAst`, `filterModelToSql`, `filterAstToSql`, `FilterModelError` and their types. Turns the grid's filters into a parameterised SQL WHERE clause. Its own entry, so a page that does not build queries never downloads it. See [Filter model and SQL](#filter-model-and-sql). |
| `@cobalt-grid/core/data-worker` | `data-worker.ts` | The module a Web Worker runs for `sortWorker`. See [Sorting, filtering and grouping in a worker](#sorting-filtering-and-grouping-in-a-worker). |
| `@cobalt-grid/core/legacy-excel` | `legacy-excel.ts` | `importFromXls`, `importFromXlsb` and `importFromExcelFile`, the readers of the older Excel files. Its own entry, so a page that does not read those files never downloads them. See [Older Excel files](#older-excel-files). |

| `@cobalt-grid/vue`, `@cobalt-grid/svelte`, `@cobalt-grid/solid`, `@cobalt-grid/preact`, `@cobalt-grid/angular`, `@cobalt-grid/lit` | `index.ts` | Thin wrappers over `<cobalt-grid>`. See [Framework packages](#framework-packages). |
| `@cobalt-grid/web-components/standalone` | `cobalt-grid.js` | The element and core for a page with no bundler. It fetches other parts from the `chunks` folder beside it. |
| `@cobalt-grid/web-components/bundle` | `cobalt-grid.bundle.js` | The element and core in one file. |

Install a package with `npm install @cobalt-grid/react`, or the name of the package you need. See [Getting started](GETTING_STARTED.md#install).

### Loading parts on demand

Formulas, Excel and PDF export, menus, charts and the searchable drop-down editor are downloaded when first used. See [Loading on demand](GETTING_STARTED.md#loading-on-demand).

| Name | Package | Description |
| --- | --- | --- |
| `preload(...parts)` | all three | Loads parts before they are needed, or every part when none is named. Resolves when they are ready and rejects if one cannot be loaded. |
| `GridPart` | react | `'formulas' \| 'export' \| 'menus' \| 'chart' \| 'search' \| 'find' \| 'touch' \| 'editors' \| 'filters' \| 'filterBuilder' \| 'filterTools' \| 'pivotPanel' \| 'formulaAssist' \| 'sheetDialogs' \| 'sidebar' \| 'panels' \| 'expression' \| 'content' \| 'footer' \| 'infer' \| 'pipeline' \| 'columns' \| 'rowDrag' \| 'viewModes' \| 'propertyGrid'`. What `preload` takes in React. `'search'` is the searchable drop-down editor and `'editors'` the ready-made editors of a column's `editor`. `'filters'` and `'filterBuilder'` are the standalone [FiltersPanel and FilterBuilder](#filterspanel-and-filterbuilder). `'formulaAssist'` is the help while a formula is typed. `'sheetDialogs'` is the note editor and the conditional formatting panel. `'sidebar'` is the side bar. `'panels'` is the code behind `tooltips`, `enableFullScreen` and `persistState`. `'expression'` reads calculated columns and draws their form, `'content'` draws tags, links, pictures, avatars, buttons and Markdown, `'footer'` draws column footers, `'infer'` reads column types from the data and loads the code that reads columns from rows, and `'pipeline'` is the code that filters, searches and sorts rows, see [Filtering and sorting load as a part](#filtering-and-sorting-load-as-a-part). `'columns'` is the code for header drags that pin and hide, `selectColumnOnHeaderClick`, `headerHeight: 'auto'`, `headerComponent` and `columnGroupShow`. `'rowDrag'` is row dragging. `'extras'` is the code behind `titleBar`, `popups`, `emptyAreaMenu`, `scrollAxisLock` and `alwaysShowScrollbars`, which `preload()` with no names loads too. `'export'` also loads the code that writes export files. |
| `CorePart` | core, web-components | `'formulas' \| 'export' \| 'enterprise' \| 'infer' \| 'pipeline' \| 'text'`. What `preload` takes elsewhere. `'enterprise'` is the code for grouping, tree data, pivot, master-detail and server-side rows. It loads when an option turns one of them on. `'pipeline'` is the code that filters, searches and sorts rows. It loads at once when a grid is made with a filter, a quick search or a sort on, or when one is set, and at idle for other grids. See [Filtering and sorting load as a part](#filtering-and-sorting-load-as-a-part). `'infer'` is the code that reads columns from the rows. It loads only for a grid that was given no columns. `'text'` is the CSV, JSON and Markdown writers. |
| `ElementPart` | web-components | `CorePart \| 'themes'`. What the element's `preload` takes. `'themes'` is the variables of `paper`, `midnight`, `liquid-glass`, `compact-terminal` and `high-contrast`. It loads when a grid uses one of them, and the grid shows the default theme until it arrives. `obsidian`, `alpine` and `auto` are in the first load. |
| `FORMULA_LOADING` | react | The `…` a formula cell reads as while formulas load. |
| `FORMULA_PENDING` | core | The symbol `FormulaSheet.evaluate` gives while the sheet has no engine. |
| `FormulaSheet` | core | `StableFormulaSheet` without its engine. `engine` is `null` until you call `attachEngine(engine)`. It binds, shows and exports formulas without one. |
| `LazyStatus` | core | `'idle'`, `'loading'`, `'ready'` or `'failed'`. How far a part that loads on demand has got. |

## CobaltGrid props

`CobaltGridProps<T>` extends `GridOptions<T>` with `columns` replaced by `CobaltGridColumn<T>[]`. `T` is the row data type and defaults to `Record<string, unknown>`.

### Props defined by the component

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `columns` | `CobaltGridColumn<T>[]` | required | Column definitions. A new array identity calls `engine.setColumns`, so memoise it. |
| `defaultColumn` | `ColumnDefaults<CobaltGridColumn<T>>` | none | Settings every column starts from, such as `{ width: 120, sortable: false }`. A column's own settings, and those of its `type`, win over these. The merge runs again only when the settings change, not when the object is a new one with the same settings, so an inline object is fine. See [Defaults and types for columns](#defaults-and-types-for-columns). |
| `columnTypes` | `ColumnTypes<CobaltGridColumn<T>>` | none | Named sets of column settings. A column picks them with `type: 'name'` or `type: ['a', 'b']`. A later name wins over an earlier one, and the column's own settings win over all. A name nobody defined is ignored. |
| `engine` | `GridEngine<T>` | none | An engine you own, such as a workbook sheet's. The grid then leaves its lifetime to you and does not destroy it on unmount. |
| `formulaSheet` | `StableFormulaSheet<T>` | none | A formula sheet you own, such as a workbook sheet's. The grid uses it and its `FormulaEngine` instead of making its own, so other code reads the same bound formulas. |
| `extendFormulaProvider` | `(base: FormulaCellProvider) => FormulaCellProvider` | none | Wraps the formula provider, for example to reach other sheets. Used in stable formula mode. |
| `theme` | `CobaltGridThemeSetting` | `'obsidian'` | One of `'obsidian'`, `'alpine'`, `'liquid-glass'`, `'compact-terminal'`, `'high-contrast'`, `'midnight'`, `'paper'`. Adds the class `cg-theme-<name>` to the root. Also `'auto'`, or `{ light, dark }` with two theme names (type `CobaltGridAutoTheme`), to follow `prefers-color-scheme`. `'auto'` is `{ light: 'alpine', dark: 'obsidian' }`. See [Theming](THEMING.md#built-in-automatic-theme). |
| `height` | `number \| string` | `540` | Root height. A number is pixels. A string is used as a CSS value. `'auto'` makes the grid as tall as its rows. See [Automatic grid height](#automatic-grid-height). |
| `pageScroll` | `boolean` | `false` | The page scrolls the grid. See [Page scroll](#page-scroll). |
| `cardView` | `boolean \| CobaltGridCardView<T>` | none | Shows each row as a card when the grid is narrow. See [Card view](#card-view). |
| `alignedGrids` | `(AlignedGrid \| null \| undefined)[]` | none | Other grids that scroll sideways and change columns with this one. See [Aligned grids](#aligned-grids). |
| `minHeight` | `number \| string` | none | Least height of the root, in pixels or as a CSS length. Meant for `height="auto"`. |
| `maxHeight` | `number \| string` | none | Most height of the root, in pixels or as a CSS length. Meant for `height="auto"`. Past it the grid scrolls and still draws only the rows in view. |
| `className` | `string` | `''` | Extra class names on the root element. Not applied to popovers, which render in a portal. |
| `dir` | `'ltr' \| 'rtl' \| 'auto'` | `'ltr'` | Layout direction. `'rtl'` mirrors the grid. `'auto'` follows the `dir` attribute of the document and updates when it changes. See [Right-to-left layout](#right-to-left-layout). |
| `style` | `React.CSSProperties` | none | Inline style on the root, merged after `height`. Also copied onto popovers, so `--cg-*` overrides placed here reach menus. |
| `showToolbar` | `boolean` | `true` | Search box, undo and redo, chart toggle, columns panel and export menu. |
| `showFormulaBar` | `boolean` | `false` | Address box and input that mirror the active cell. Enter commits, Escape reverts. While it has focus and holds a formula, it shows the formula's result beside it. See [Typing a formula](#typing-a-formula). |
| `showFloatingFilters` | `boolean` | `false` | A filter input row under the header. See [floating filter syntax](GETTING_STARTED.md#floating-filter-quick-syntax). |
| `showStatusBar` | `boolean` | `true` | Row counts, selection statistics and pagination controls. |
| `showGroupPanel` | `boolean` | `false` | A bar above the header. Drop a column header on it to group by that column. |
| `groupPanelShow` | `'always' \| 'onlyWhenGrouping' \| 'never'` | none | When the group panel shows. `'onlyWhenGrouping'` shows it only while rows are grouped. When set it takes the place of `showGroupPanel`. Without it, the panel follows `showGroupPanel`, and is `'always'` when `groupPanelPosition` is `'sideBar'`. See [Group panel](#group-panel). |
| `groupPanelPosition` | `'top' \| 'sideBar'` | `'top'` | Where the group panel is. `'sideBar'` puts it in the side bar as a Row groups panel, and needs `sideBar`. |
| `filterPills` | `boolean \| Array<'filters' \| 'groups' \| 'columns'>` | off | A bar of pills above the header for the filters, the grouped columns and the shown columns. See [FilterPills](#saved-filters-the-expression-box-and-pills). The element has it as `filterPills` in `rowOptions`. |
| `enableContextMenu` | `boolean` | `true` | Right-click menu on body cells. |
| `enableColumnMenu` | `boolean` | `true` | Menu button on each header, and right-click on a header. |
| `userColumns` | `boolean` | `false` | Adds Add column, Duplicate column and Remove column to the column menu (keys `addColumn`, `duplicateColumn`, `removeColumn`, with `separatorColumns` before them). See [Adding, duplicating and removing columns](#adding-duplicating-and-removing-columns). |
| `enableColumnTotals` | `boolean` | `false` | Adds a Total entry (key `columnTotal`, with `separatorTotal` before it) to the column menu. It lists the functions that suit the column, with the current one ticked: for a numeric column sum, average, min, max, count, median, standard deviation, variance, range and distinct count, for any other count, distinct count and unique values. The names of the first five are the status bar's `sum`, `avg`, `min`, `max` and `count`. It sets what the column shows on group rows, totals rows and the grand total. Shown only when grouping, `groupTotals`, `grandTotal` or an aggregating tree shows totals, and not for server-side rows or a pivot. Calls `engine.setColumnAggFunc`. |
| `enableCharts` | `boolean` | `true` | Shows the Chart toolbar button and the "Chart selection" menu entry. |
| `enableRowSelection` | `boolean` | `false` | Adds a checkbox column. 38 px wide. The checkbox is disabled for a row `isRowSelectable` refuses, and the header box is left out in `selectionMode: 'single'`. |
| `selectRowOnClick` | `boolean` | `false` | Click a row to select it. In multiple mode Shift selects the rows back to the last one clicked and Ctrl or Cmd toggles a row. A plain click selects that row alone. It adds no checkbox column, and works with or without `enableRowSelection`. Space selects the active row from the keyboard. Rows `isRowSelectable` refuses are skipped. See [Row selection](#row-selection). |
| `rowNumbers` | `boolean \| { width?: number }` | `false` | A column at the start edge, after the drag and checkbox columns, that numbers the rows. See [Row numbers](#row-numbers). |
| `testIds` | `boolean` | `false` | Puts `data-row-id` on each row and `data-col-key` on each cell, so tests can find them. Header cells always have `data-col-key`. Read when a row is drawn. See [Test helpers](#test-helpers). |
| `selectColumnOnHeaderClick` | `boolean` | `false` | A header click selects the cells of the column and no longer sorts. Shift selects the columns from the active cell's column, and Ctrl or Cmd adds the column to the selection. Ctrl + Space selects the active cell's column. Sort with Enter on a header, or from the column menu. |
| `headerHeight` | `number \| 'auto'` | theme | The height in pixels of the row of column names. It sets `--cg-header-height` on the header. Without it the theme decides, 38 px or 30 px when compact. `'auto'` grows the row to fit columns with `wrapHeader` or a vertical `headerOrientation`, measured from the column titles and widths, and never below the theme's height. The grid measures the header, so the rows keep their place. |
| `groupHeaderHeight` | `number` | `28` | The height in pixels of each row of group headers. It sets `--cg-group-header-height`. |
| `floatingFilterHeight` | `number` | `32` | The height in pixels of the floating filter row. It sets `--cg-filter-row-height`. |
| `autoSizeOptions` | `AutoSizeOptions` | none | How the column menu, a double click on a resize handle, `fitColumns: 'content'` and `api.autoSizeColumns` fit columns to content. `skipHeader` leaves the header text out. `ignoreOutliers` ignores cells wider than the third quartile plus 1.5 times the spread between the quartiles. `measureCell` gives the width of one cell in pixels, or `undefined` to keep the grid's. See [AutoSizeOptions](#autosizeoptions). |
| `dragToPin` | `boolean` | `false` | Drag a column header to within 40 px of the start or end edge of the grid and drop it to pin it there. The edge is shaded while the header is over it. A pinned column dropped on an unpinned one is unpinned, as before. Columns with `lockPinned` or `pinnable: false` are left alone. Mouse, pen and touch: by touch, hold the header and drag. The column menu (Alt + Down on a header, then Pin left or Pin right) does the same from the keyboard. |
| `dragToHide` | `boolean` | `false` | Drag a column header out of the grid and drop it to hide it. The last visible column, and columns with `lockVisible` or `hideable: false`, stay. Mouse, pen and touch: by touch, hold the header and drag it out. The column menu (Alt + Down on a header, then Hide column) does the same from the keyboard. Escape cancels a mouse drag. While a header is held outside the grid the page takes the drag, so the pointer shows the move cursor over areas that take no drops, and a drop onto a text field outside the grid does not insert the header text. Only header drags are taken, not files or text from elsewhere. See [Cancelling a header drag](KEYBOARD.md#cancelling-a-header-drag). |
| `features` | `GridFeatures` | none | Switches that turn a feature off for the whole grid. See [Grid-wide feature switches](#grid-wide-feature-switches). |
| `rowSelectColumn` | `RowSelectColumnOptions<T>` | none | The width and drawing of the checkbox column that `enableRowSelection` adds. See [Checkbox and drag columns](#checkbox-and-drag-columns). |
| `rowDragColumn` | `RowDragColumnOptions<T>` | none | The width and drawing of the handle column that `enableRowDrag` adds. See [Checkbox and drag columns](#checkbox-and-drag-columns). |
| `columnResizeMode` | `'live' \| 'onRelease'` | `'live'` | `'live'` changes the width as the pointer moves. `'onRelease'` draws a guide line that follows the pointer, kept inside `minWidth` and `maxWidth`, and sets the width when the button is released. `onColumnResized` fires as it does for a live drag, with `finished` true once. |
| `groupHeaders` | `GroupHeaderOptions` | none | The look and behaviour of the group headers that `groupHeader` makes: your own component, icons, events and renaming. See [Group header options](#group-header-options). |
| `getRowClass` | `(row: GridRow<T>) => string \| undefined \| null \| false` | none | A class name for a row. Runs for body, group and pinned rows. See [Row class and style](#row-class-and-style). |
| `getRowStyle` | `(row: GridRow<T>) => React.CSSProperties \| undefined \| null` | none | An inline style for a row. Runs for body, group and pinned rows. The row keeps its own position, height and width. See [Row class and style](#row-class-and-style). |
| `enableRowDrag` | `boolean` | `false` | Adds a drag handle column. 30 px wide. Dropping moves the row in the underlying row order with `engine.moveRow`. The cell menu has Move row up and Move row down, for a click in place of a drag. |
| `enableFillHandle` | `boolean` | `true` | Shows the fill handle on the selection's bottom-right cell. Double-clicking it fills down as far as the data beside the selection goes. The cell menu has Fill down, Fill up, Fill right and Fill left, for a click in place of a drag. |
| `enableRowDrag` | `boolean` | `false` | Adds a drag handle column. 30 px wide. Dropping moves the row in the underlying row order with `engine.moveRow`. Alt + Shift + Up and Down move the active row from the keyboard. The cell menu has Move row up and Move row down, which skip locked rows and do nothing under a sort or a group, for a click in place of a drag. |
| `rowDragEntireRow` | `boolean` | `false` | Drag a row by any part of it, not only the handle. The handle column stays unless `rowDragColumn.width` is `0`. Needs `enableRowDrag`. A row being edited cannot be dragged. Dragging with the mouse then starts a row drag instead of selecting a range. See [Dragging rows](#dragging-rows). |
| `rowDragMultiple` | `boolean` | `false` | Dragging a selected row drags every selected row, which land together in their grid order. Needs `enableRowDrag`. Drops then land before or after the row under the pointer. See [Dragging rows](#dragging-rows). |
| `rowDragGroup` | `string` | none | Grids with the same group name accept each other's dragged rows. Set it on both grids. See [Dragging rows](#dragging-rows). |
| `rowDragMode` | `'move' \| 'copy'` | `'move'` | `'copy'` makes a drag to another grid leave the rows behind. With `'move'`, holding Ctrl (Option on a Mac) copies. |
| `rowDragInto` | `boolean` | `false` | Dropping on a group row, or on a row in another group, sets the grouped columns of the dragged rows to that group's values. In a tree built with `treeData.parentIdField`, the middle half of a row puts the dragged rows under it and the top and bottom quarters move them beside it. The grid refuses the whole drop if a column is not editable, `onBeforeCellChange` refuses a change, or a row would go under itself. Needs `enableRowDrag`. See [Dragging rows](#dragging-rows). |
| `canRowDrop` | `(params: RowDropParams<T>) => boolean` | none | Return `false` to refuse a drop. Called while the pointer moves over a row, so keep it quick. |
| `isRowLocked` | `(row: GridRow<T>) => boolean` | none | Return `true` for a row that cannot be dragged, moved from the keyboard or dropped on. Other rows can still pass it. |
| `onRowsMoved` | `(params: RowsMovedParams) => void` | none | After rows are moved inside this grid by a drag or Alt + Shift + Up or Down. Gets `rowIds`, `targetRowId` and `position`. |
| `onRowsReceived` | `(params: RowsReceivedParams<T>) => GridRow<T>[] \| false \| void` | none | Rows are dropped here from another grid. Return other rows to add those, `false` to refuse the drop, or an empty array when you handled the drop yourself: nothing is added and the source grid removes nothing, so you move the data. A drop with `position: 'inside'` must return rows or an empty array, and is refused when it returns nothing. Without it the rows are added with the same data, and a row whose id is taken gets `-copy` added to it. With `rowDragInto`, a drop on a group row or tree parent comes here with `position: 'inside'` and is refused without it. |
| `enableRowResize` | `boolean` | `false` | Users drag the bottom edge of a row, over the leading columns (row numbers, checkbox, drag handle, or the first 16 px when there are none), to set its height between 16 and 800 px. Double click clears it. Alt + Shift + Page Up and Page Down change the active row by 10 px and Alt + Shift + Home clears it. The cell menu has Make row taller, Make row shorter and Reset row height, which do the same by click. A set height beats `height`, `getRowHeight` and automatic height. It is kept by row id for the life of the grid and is not undone. Does nothing for rows from a server. |
| `onRowResized` | `(params: RowResizedParams) => void` | none | After a user sets or clears a row's height. Gets `rowId` and `height`, which is `null` when cleared. |
| `stripedRows` | `boolean` | theme | `true` shades every other row, even in a theme with no stripe. `false` takes the stripes away. Unset keeps the theme's own. |
| `showRowLines` | `boolean` | `true` | `false` hides the line under each row. |
| `showColumnLines` | `boolean` | `true` | `false` hides the lines between columns, in the header, the filter row and the body. |
| `density` | `GridDensity` | none | `'compact'`, `'standard'` or `'comfortable'`: row height at 75%, 100% or 125% of `rowHeight` (never under 16 px). Applied on mount and again when it changes. With `onDensityChange` too, it is controlled. See [Row density](#row-density). |
| `onDensityChange` | `(density: GridDensity) => void` | none | After a user steps to another density with the toolbar button. |
| `showDensityToggle` | `boolean` | `false` | Adds a toolbar button that shows the density and steps standard, compact, comfortable. The change is announced. |
| `columnOverscan` | `number \| 'all'` | `2` | Columns drawn left and right of the visible ones. `'all'` draws every column, so keep it for few columns. The React grid only. See [Scrolling](#scrolling). |
| `alwaysShowScrollbars` | `boolean` | `false` | Shows the scrollbars all the time, in place of the thin ones some systems fade out. The grid draws them, in the theme's colours. See [Scrolling](#scrolling). |
| `scrollAxisLock` | `boolean` | `false` | A wheel or trackpad gesture scrolls one direction at a time, the one it starts in. See [Scrolling](#scrolling). |
| `titleBar` | `GridTitleBar<T>` | none | A bar above the grid with a title, your own content and buttons. See [Title bar](#title-bar). |
| `popups` | `GridPopupOptions<T>` | none | Pop-ups on body cells, rows and headers, on hover or click. See [Pop-ups](#pop-ups). |
| `emptyAreaMenu` | `boolean \| ((params: EmptyAreaMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[])` | none | A menu for a right click on the empty space of the grid, such as below the last row. `true` shows the built-in entries. See [Menus on group rows, group headers and empty space](#menus-on-group-rows-group-headers-and-empty-space). |
| `columnOverscan` | `number \| 'all'` | `2` | Columns drawn left and right of the visible ones. `'all'` draws every column, so keep it for few columns. The React grid only. |
| `pinnedMaxWidth` | `number \| { left?: number; right?: number }` | none | The most width, in pixels, a pinned area takes. Pinned columns that come to more scroll inside it. One number holds both areas. See [Pinned areas](#pinned-areas). The element has it as the `pinnedMaxWidth` property. It is not in right-to-left grids in React. |
| `resizablePinnedAreas` | `boolean` | `false` | Draws a handle on the inner edge of each pinned area, in the header. Drag it to set the width, double click to collapse or open the area. The column menu of a pinned column has Widen pinned area and Narrow pinned area, which move the edge by 48 px for a click. See [Pinned areas](#pinned-areas). The element has it as the `resizable-pinned-areas` attribute. |
| `onPinnedAreaChange` | `(event: PinnedAreaChangeEvent) => void` | none | A pinned area was resized or collapsed, by its handle or `api.setPinnedArea`. The event is `{ side: 'left' \| 'right', width: number \| null, collapsed: boolean }`. |
| `enableRowPinning` | `boolean` | `false` | Adds Pin to top and Pin to bottom to the row menu (Unpin all rows too, once any row is pinned), and a menu on a pinned row with Unpin row. Acts on the selected rows when the row is selected. See [Pinning rows](#pinning-rows). |
| `pinSelectedRows` | `'top' \| 'bottom'` | none | Selected rows stay pinned to the top or bottom while they are selected. Unselecting a row in the pinned zone puts it back. |
| `animateRows` | `boolean` | `false` | Slides rows to their new place when the order changes. See [Animated moves](#animated-moves). |
| `animateColumns` | `boolean` | `false` | Slides columns to their new place when they are moved, shown or hidden. |
| `animationDuration` | `number` | `200` | The length of those moves in milliseconds. |
| `enableCellDragOut` | `boolean` | `false` | Lets a selected range be dragged out of the grid as text, tab-separated values and a table. See [Dragging cells out and dropping data on cells](#dragging-cells-out-and-dropping-data-on-cells). |
| `enableCellDrop` | `boolean` | `false` | Lets text, a table or a text file be dropped on a cell and pasted from there. |
| `stickyGroupRows` | `boolean` | `false` | Keeps the group rows above the rows in view under the header while their children scroll. Nested groups stack. See [Sticky group rows and totals](#sticky-group-rows-and-totals). |
| `stickyGroupTotals` | `boolean` | `false` | Keeps the totals row of each group the view is inside at the foot of the grid until its own row comes into view. Needs `groupTotals: 'bottom'`. |
| `frozenRows` | `number` | `0` | Keeps the first rows in view while the rest scroll. They stay in the body and edit like any row. See [Frozen rows and row captions](#frozen-rows-and-row-captions). |
| `rowCaption` | `(row: GridRow<T>) => ReactNode` | none | A line of text above or below each row it returns something for. Not a detail row. |
| `rowCaptionPosition` | `'above' \| 'below'` | `'below'` | Where `rowCaption` goes. |
| `rowCaptionHeight` | `number` | `20` | The height of the caption line in pixels, added to the row. |
| `onLoadMore` | `() => void \| Promise<unknown>` | none | Called when the last row in view is within `loadMoreThreshold` rows of the end, once for each row count. Ignored for server-side rows. See [Load more, draft rows and the ends of the grid](#load-more-draft-rows-and-the-ends-of-the-grid). |
| `hasMoreRows` | `boolean` | `true` | `false` stops `onLoadMore` and removes the Load more button. |
| `loadMoreThreshold` | `number` | `10` | How many rows from the end the scroll must reach to call `onLoadMore`. |
| `loadMoreButton` | `boolean` | `false` | Shows a Load more button under the last row in place of loading on scroll. |
| `draftRow` | `'top' \| 'bottom' \| { position: 'top' \| 'bottom'; commit?: 'enter' \| 'onLeave' }` | none | An inline row for a new record. Enter or the add button adds it, after the column validators pass. With `commit: 'onLeave'` it is also added when focus leaves the row with something typed. |
| `draftRowDefaults` | `Partial<T>` | none | Values every record from the draft row starts with. |
| `onDraftRowCommit` | `(record: T) => T \| false \| void` | none | Runs before the draft row is added. `false` refuses it, and a record replaces it. |
| `indexBar` | `boolean \| string` | none | A vertical A to Z bar that scrolls to the first row starting with a letter. `true` uses the sorted column or the first. A string is a column key. |
| `onAddColumn` | `() => void` | none | Shows an add column button at the end of the header and calls this when it is pressed. |
| `endPanel` | `ReactNode` | none | A panel past the last column, below the header. |
| `endPanelWidth` | `number` | `240` | The width of `endPanel` in pixels. |
| `overscrollX` | `number` | `0` | Space in pixels to scroll past the last column. |
| `overscrollY` | `number` | `0` | Space in pixels to scroll past the last row. |
| `enableRowActions` | `boolean` | `false` | Adds Cut rows, Paste rows above and below, and Move row up and down to the cell menu, and Alt + Shift + Up and Down to step the row. See [Row actions](#cutting-pasting-and-stepping-rows). |
| `onRowsPinned` | `(params: { rowIds: RowId[]; position: 'top' \| 'bottom' \| null }) => void` | none | After a user pins or unpins rows with the menu. `null` means unpinned. |
| `isFullWidthRow` | `(row: GridRow<T>) => boolean` | none | Rows this returns `true` for are drawn by `renderFullWidthRow` as one panel across the grid, in place of their cells. Group, detail and totals rows are never full width. |
| `renderFullWidthRow` | `(params: { row: GridRow<T>; rowIndex: number }) => React.ReactNode` | none | Draws a full-width row. Needs `isFullWidthRow`. The row stays in the data: it sorts, filters, selects and exports as any row. No cell is drawn, so there is no active cell or editor on it. The panel is `aria-colspan` the width of the columns. |
| `expandedDetailRows` | `RowId[]` | none | The open detail rows, by master row id. Applied on mount and again when the list changes. With `onExpandedDetailRowsChange` too, it is controlled: a click calls the callback and the grid waits for the new list. See [Detail rows](#detail-rows). |
| `onExpandedDetailRowsChange` | `(rowIds: RowId[]) => void` | none | A user opened or closed a detail row. Gets every row that is open after the change. |
| `onRowsDragEnd` | `(params: RowsDragEndParams<T>) => void` | none | A drag of rows ended and no grid took the rows. Gets `rows`, `dropEffect` and the `target` element under the pointer. Use it to take rows dropped on your own target. |
| `enableFillHandle` | `boolean` | `true` | Shows the fill handle on the selection's bottom-right cell. The cell menu has Fill down, Fill up, Fill right and Fill left, for a click in place of a drag. |
| `rangeHandle` | `boolean` | `false` | The handle at the corner of the selection grows or shrinks the selection when dragged, in place of the fill handle. It works in a read-only grid. See [Selection tools](#selection-tools). |
| `rangeHighlights` | `RangeHighlight[]` | none | Ranges drawn in a colour, like the selection. See [Selection tools](#selection-tools). |
| `copyOutline` | `boolean` | `false` | Draws a moving outline round the cells of the last copy or cut, until Escape, a paste, an edit or a change of the rows. |
| `pasteMode` | `PasteMode` | `'overwrite'` | What a paste does with its rows: `'overwrite'`, `'update'` or `'insert'`. See [Selection tools](#selection-tools). |
| `pasteKey` | `string` | none | The column key that `pasteMode="update"` matches rows on. Default: the column the paste starts in. |
| `pasteSkipBlanks` | `boolean` | `false` | A blank cell in what is pasted leaves the cell under it as it is. See [Selection tools](#selection-tools). |
| `bulkActions` | `boolean \| (BulkActionName \| BulkAction<T>)[]` | none | A bar that shows while rows are selected. `true` gives Export and Delete. See [Selection tools](#selection-tools). |
| `previewChanges` | `boolean` | `false` | Shows the cells a paste or fill would change, and waits for Enter or Escape before writing. |
| `enableFind` | `boolean` | `false` | Ctrl or Cmd+F over the grid opens a find bar, and `api.find` works. See [Find](#find). |
| `highlightHoveredColumn` | `boolean` | `false` | Tint the header and cells of the column under the pointer. It adds the class `cg-col-hover` in the DOM and draws no row again, so it costs nothing on a pointer move. The colour is `--cg-col-hover`. A cell drawn while the pointer rests takes the tint on the next move. |
| `rowHeight` | `number` | theme default | Row height in px. Falls back to `defaultRowHeight`, then 28 for `compact-terminal`, then 36. Applied live. With an automatic theme, the theme in effect decides. |
| `zoom` | `number` | none | How large the sheet is drawn, from `0.5` to `2`. `1` is full size. Toolbars, the status bar and menus keep their size. Applied on mount and again when it changes. With `onZoomChange` too, it is controlled. Default `1`. |
| `enableZoom` | `boolean` | `false` | Lets the user zoom, with Ctrl and the mouse wheel over the sheet, and with a slider in the status bar. While it is on, Ctrl and the wheel no longer zoom the page there. |
| `onZoomChange` | `(zoom: number) => void` | none | Fired when the user or `setZoom` asks for another zoom. |
| `measureRow` | `RowMeasurer<T>` | DOM measurer | Replaces the function that measures a rendered row for [automatic row height](#automatic-row-height). For tests, where there is no layout. |
| `autoMergeColumns` | `string[]` | none | Column keys whose vertically adjacent identical values are merged into one tall cell. |
| `rowOptions` | `RowOptions<T> \| null` | Get or set. The row, group and filter options of the element, with the names of the React grid's props. See [Row options](#row-options). Setting any of them loads their code once. |
| `loading` | `boolean` | `false` | Shows a loading overlay. For data you fetch yourself. Server-side mode shows its own overlay until the first block arrives. |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | none | Overrides for UI strings, a language pack, or the code of a pack such as `'de'`, which loads that pack on demand. See [localeText keys](#localetext-keys) and [Locale packs](#locale-packs). |
| `remoteCursors` | `RemoteCursor[]` | none | Other users' active cells. See [Remote cursors](#remote-cursors). |
| `toolbarExtras` | `React.ReactNode` | none | Rendered at the end of the toolbar. |
| `toolbarItems` | `ToolbarItem<T>[]` | all, in the usual order | Which parts the toolbar holds, and in what order. See [Toolbar and status bar](#toolbar-and-status-bar). |
| `liveUpdatesControl` | `boolean` | `false` | Adds a Pause live updates button to the toolbar, for WCAG 2.2.2. While paused the engine holds streamed updates and the button shows how many wait. With `toolbarItems`, put `'live'` in the list instead. See [Pausing live updates](#pausing-live-updates). |
| `statusBarItems` | `StatusBarItem<T>[]` | `['rows', 'stats', 'pager', 'zoom']` | Which parts the status bar holds, and in what order. |
| `icons` | `IconOverrides` | none | Your own icons in place of the built-in ones. See [Icons](#icons). |
| `tooltips` | `boolean \| TooltipOptions` | off | Tooltips the grid draws, in place of the browser's. See [Tooltips](#tooltips). |
| `persistState` | `string \| PersistStateOptions` | off | Saves the layout to browser storage as it changes and applies it on load. See [Saving the layout](#saving-the-layout). |
| `enableFullScreen` | `boolean` | `false` | A toolbar button, and `setFullScreen`, to fill the screen with the grid. |
| `onFullScreenChange` | `(on: boolean) => void` | none | Fired when the grid enters or leaves full screen. |
| `sideBar` | `boolean \| SideBarOptions<T>` | off | A side bar of panels beside the rows. See [Side bar](#side-bar). |
| `renderGroupRow` | `(params: GroupRowRendererParams<T>) => React.ReactNode` | none | Draws a whole group row as one panel across the grid, in place of its label, chevron and aggregate cells. It gets the same params as `groupRowRenderer`, and `toggle` opens or closes the group. The row stays a group row: it opens, closes and exports as before. Totals rows are not drawn by it. |
| `renderExpandIcon` | `(params: ExpandIconParams<T>) => React.ReactNode` | none | Draws the mark that opens and closes a row group, a tree node or a master-detail row, in place of the chevron. The button around it stays and does the toggling. `params.defaultNode` is the mark the grid draws, which is a spinner while a lazy tree node loads. |
| `renderFindBar` | `(params: FindBarRenderParams<T>) => React.ReactNode` | none | Replaces the find bar. It shows while find is open (`enableFind`), and gets the query, the match count and position, and `onQuery`, `onNext`, `onPrev` and `onClose` to drive the find. `defaultNode` is the built-in bar. |
| `renderFloatingFilter` | `(params: FloatingFilterParams<T>) => React.ReactNode` | none | Replaces the filter box of a column in the floating filter row. It gets the column, its filters, `setFilter(filter \| null)` and `defaultNode`. Columns that are not filterable get no box. |
| `groupRowRenderer` | `(params: GroupRowRendererParams<T>) => React.ReactNode` | none | Draws the label of a group row, in place of the field name, value and count. The chevron stays. Called once for the row. A click inside it still opens or closes the group unless you stop it, or call `toggle` yourself. For the aggregate cells use a column's `groupCellRenderer`. |
| `renderCell` | `(params: CellRendererParams<T>) => React.ReactNode` | none | Grid-wide cell renderer. A column's own `cellRenderer` wins. Not called for group rows. A press on a button, input, select, textarea, link or contenteditable inside the cell does not start a range drag. Put `data-cg-no-gesture` on any other element that should not start one. |
| `renderDetailRow` | `(row: GridRow<T>) => React.ReactNode` | none | Content of an expanded master-detail row. Without it the row's data is shown as JSON. |
| `detailGrid` | `DetailGridConfig` | none | A grid with its own columns in the detail panel of every master row, nested to as many levels as you like. See [Detail grids](#detail-grids). |
| `onGridReady` | `(api: CobaltGridApi<T>) => void` | none | Called once after mount. |
| `onBodyScroll` | `(params: BodyScrollParams) => void` | none | The sheet scrolled, from the user or the API. At most one call a frame. `params` is `{ top, left, direction }`. `top` and `left` are pixels of the sheet, so they match `api.scrollTo` and are not the scroll bar's own position in a scaled grid. `direction` is `{ vertical: 'up' \| 'down' \| null, horizontal: 'start' \| 'end' \| null }`. |
| `onViewportChanged` | `(params: ViewportChangedParams) => void` | none | The rows or columns in view changed. `params` is `{ firstRow, lastRow, firstColumn, lastColumn }`, indexes into `visibleRows` and `visibleColumns`. A row or column only partly in view counts. Columns pinned to an edge are always in view. Not called while there are no rows. |
| `onFirstDataRendered` | `(params: { rowCount: number }) => void` | none | Called once, when rows are first drawn. With `serverSide` it waits for the first block. |
| `apiRef` | `React.MutableRefObject<CobaltGridApi<T> \| null>` | none | Receives the API object. |
| `onCellValueChanged` | `(changes: CellMutation[], source: CellChangeSource) => void` | none | After an edit, paste, fill, clear, undo or redo. `source` is a `CellChangeSource`: `'edit'`, `'formulaBar'`, `'toggle'`, `'paste'`, `'cut'`, `'clear'`, `'fill'`, `'undo'`, `'redo'`, `'rowEdit'`, `'revert'`, `'drag'`, `'api'`, `'cascade'` or `'spread'`. It is the same value `onBeforeCellChange` was given. |
| `onSelectedRowIdsChange` | `(selectedRowIds: RowId[]) => void` | none | When the checkbox row selection changes. Not called on mount. Controlled with `selectedRowIds`. |
| `onRowClicked` | `(row: GridRow<T>, rowIndex: number) => void` | none | When the primary button is let go after a press on a body cell, so it is a click. A press that becomes a drag, such as a row drag with `rowDragEntireRow`, does not fire it. Nor does a press let go over another cell, as a range drag is, or a press that is only a right click. The latest `onRowClicked` runs, and not one from a grid that has gone. The cell is still selected on the press itself. Before 2.2 this fired on mouse down. |
| `onRowDoubleClicked` | `(row: GridRow<T>, rowIndex: number) => void` | none | On double click of a body cell. |
| `onRowsChanged` | `(event: RowsChangedEvent<T>) => void` | none | After rows are added, removed, moved or re-keyed, whatever the cause: the engine API, a transaction, or a row drag (source `'drag'`). Cell edits are not reported here. See [Row keys and row events](#row-keys-and-row-events). |
| `onPasteResult` | `(result: PasteResult) => void` | none | After a paste, with `{ applied, skipped, unparsed }` counts of cells, `rowsAdded` when `pasteAddsRows` added rows and `refused` when it could not. See [Paste, notices and lost data](#paste-notices-and-lost-data). |
| `onBeforeCopy` | `(params: CopyBeforeParams) => boolean \| void` | none | Before a copy reaches the clipboard, from Ctrl or Cmd+C, the context menu or a clipboard event. `params` is `{ text, range }`. Return `false` to stop it. See [Clipboard hooks](#clipboard-hooks). |
| `onBeforeCut` | `(params: CopyBeforeParams) => boolean \| void` | none | As `onBeforeCopy`, for a cut. `false` stops the copy and the clearing. |
| `onBeforePaste` | `(params: PasteBeforeParams) => boolean \| string[][] \| void` | none | Before a paste is applied. `params` is `{ text, rows, rowIndex, colIndex }`. Return `false` to stop it, or a matrix of text to paste instead of `rows`. |
| `onBeforeDelete` | `(params: DeleteBeforeParams) => boolean \| void` | none | Before the Delete or Backspace key, or Clear cells in the context menu, blanks cells. `params` is `{ ranges }`. Return `false` to stop it. |
| `onBeforeAction` | `(params: BeforeActionParams) => boolean \| void` | none | Before the user sorts, filters, moves, resizes, pins or hides a column, or drags a row. Return `false` to stop it. See [Stopping an action](#stopping-an-action). |
| `processCopyValue` | `(params: ProcessCopyParams<T>) => unknown` | none | Changes each cell as it is copied or cut, in the text and the HTML. `params` is `{ value, row, column, rowIndex, colIndex }`. Return the value to copy. The formula guard runs after it. |
| `fillOperation` | `(params: FillOperationParams<T>) => unknown` | none | Your own fill rule. Called for each cell a drag of the fill handle, a double-click on it, Ctrl + D, Ctrl + R or their Shift forms is about to write. `params` is `{ values, index, direction, row, column, rowIndex, colIndex }`: `values` are the raw source cells of that line from first to last, `index` counts from the first source cell and is negative before it, and `direction` is `'up'`, `'down'`, `'left'` or `'right'`. Return the value, `null` to blank the cell, or `undefined` to leave that cell to the built-in series. Edits go through the usual edit gate and are one undo step. |
| `processPasteValue` | `(params: ProcessPasteParams<T>) => unknown` | none | Changes each cell's text as it is pasted. `params` is `{ value, row, column, rowIndex, colIndex }`. Return a string to have the column read it as usual, any other value to store it as it is, or `undefined` to keep the pasted text. |
| `pasteAddsRows` | `boolean \| NewPasteRow<T>` | `false` | A paste that runs past the last row adds rows. `true` adds `{}` and gives the key through `getRowId` or an `id` field. A function `({ index, rowIndex }) => T` makes each new record. See [Paste that adds rows](#paste-that-adds-rows). |
| `clipboardJson` | `boolean` | `false` | Copy and cut put a JSON array of records on the clipboard, one per row of the range, keyed by column key. Paste reads a JSON array of records the same way. It fills the run of visible columns from the active cell whose keys the records have, and a missing key pastes as blank. Text that is not a JSON array of records pastes as a table. The HTML copy is as before. |
| `onPasteResult` | `(result: PasteResult) => void` | none | After a paste, with `{ applied, skipped, unparsed }` counts of cells. See [Paste, notices and lost data](#paste-notices-and-lost-data). |
| `contextMenuItems` | `(params: ContextMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]` | none | Gets the cell menu, with a `key` on each built-in entry, and returns the whole list. See [Menus](#menus). |
| `columnMenuItems` | `(params: ColumnMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]` | none | The same for the general tab of the column menu. See [Menus](#menus). |
| `renderOverlay` | `(params: OverlayParams<T>) => React.ReactNode` | none | Replaces what shows over the rows. See [Overlays and loading cells](#overlays-and-loading-cells). |
| `renderLoadingCell` | `(params: LoadingCellParams<T>) => React.ReactNode` | none | Replaces the grey bar in a cell of a row that the server has not sent yet. |
| `pageSizes` | `Array<number \| 'all'>` | `[25, 50, 100, 250, 500]` | The page sizes in the list. `'all'` puts every row on one page and follows the row count as filters change. See [Pager](#pager). |
| `autoPageSize` | `boolean` | `false` | Sets the page size to the rows that fit, and again when the grid is resized. Hides the size list. See [Pager](#pager). |
| `pageButtons` | `boolean` | `false` | Shows numbered page buttons, with gaps, in place of "Page x of y". See [Pager](#pager). |
| `renderPager` | `(params: PagerParams) => React.ReactNode` | none | Replaces the pager in the status bar. See [Pager](#pager). |
| `plugins` | `readonly CobaltGridPlugin<T>[]` | none | Plugins for this grid. See [Plugins in the React grid](#plugins-in-the-react-grid). |
| `renderToolbar` | `(params: GridPartParams<T>) => React.ReactNode` | none | Replaces the toolbar. `params` is `{ api, defaultNode }`. Return `defaultNode` to keep it, wrap it, or return `null` for nothing. Shows only while `showToolbar` is on. |
| `renderFormulaBar` | `(params: GridPartParams<T>) => React.ReactNode` | none | As `renderToolbar`, for the formula bar. Shows only with `showFormulaBar`. |
| `renderStatusBar` | `(params: GridPartParams<T>) => React.ReactNode` | none | As `renderToolbar`, for the status bar. Shows only while `showStatusBar` is on. Use `renderPager` to change only the pager. |
| `onBeforeExport` | `(params: ExportEventParams) => boolean \| void` | none | Called before an export writes its file or opens the print dialog. Return `false` to cancel it. |
| `onAfterExport` | `(params: ExportEventParams) => void` | none | Called after an export has written its file. |
| `fileImport` | `boolean \| GridImportOptions<T>` | `false` | Import a file dropped on the grid. `true` uses the default options. A notice says how many rows were added and how many were left out, and `onImport` is called. The grid shows a dashed outline while a file is over it. Nothing happens for a read-only grid or one fed by a server. See [Importing a file](#importing-a-file). |
| `onImport` | `(result: GridImportResult<T>) => void` | none | An import ended, from `api.importFile` or a dropped file. Gets what was added and left out. |
| `exportAllFromServer` | `boolean` | `false` | Server-side grids: every export fetches all the rows from the server first. See [Exporting every row from the server](#exporting-every-row-from-the-server). |
| `enablePivotSwitch` | `boolean` | `false` | Shows a Pivot button in the toolbar that switches between the pivot and the normal view. It shows once `pivot.valueColumns` has an entry, and keeps the pivot settings while it is off. See [Pivot tables](#pivot-tables). |
| `onPivotDrillDown` | `(params: PivotDrillParams<T>) => void` | none | Adds Show records to the menu of a pivot cell. Called with the records the cell was made from. See [Pivot tables](#pivot-tables). |
| `onPivotChanged` | `(event: PivotChangedEvent) => void` | none | Called after the pivot settings change by any means, and after a saved pivot layout is saved, deleted or replaced. The same event as the engine function `onPivotChanged`. The code that listens loads with the pop-ups, so a grid without the prop does not carry it. |
| `onCellClick` | `(params: CellEventParams<T>) => void` | none | A click on a body cell. See [Events](#events). |
| `onCellDoubleClick` | `(params: CellEventParams<T>) => void` | none | A double click on a body cell. |
| `onCellContextMenu` | `(params: CellEventParams<T>) => void` | none | A right click on a body cell. The grid still opens its own menu when `enableContextMenu` is on. |
| `onCellKeyDown` | `(params: CellKeyEventParams<T>) => void` | none | A key pressed while the grid has focus, for its active cell. Runs before the grid's own keys. `event.preventDefault()` stops them. |
| `keyboardShortcuts` | `KeyboardShortcuts` | none | Moves or switches off the grid's own keys. See [Changing keys](#changing-keys). |
| `navigateToNextCell` | `(params: NavigateParams<T>) => NavigateResult` | none | Decides where an arrow key, Home, End, Page Up, Page Down, a Ctrl combination of those, or Tab moves. See [Changing keys](#changing-keys). |
| `tabBehavior` | `'cells' \| 'leave'` | `'cells'` | What Tab does in the body. `'cells'` moves to the next cell, wrapping to the first cell of the next row, and leaves the grid after the last cell, as before. `'leave'` never takes Tab: focus moves on to the next control on the page, and the arrow keys move between cells. `navigateToNextCell` is not asked about Tab then. Tab inside an editor is not changed. See [Changing keys](#changing-keys). |
| `hideFocusOutline` | `boolean` | `false` | Hides the built-in outline of the active cell, the focused header cell and the focused body. Draw your own with `renderFocusOutline`, or restyle the built-in one with the `--cg-focus-width`, `--cg-focus-style`, `--cg-focus-color` and `--cg-focus-offset` variables. See [Drawing the focus outline](#drawing-the-focus-outline). |
| `renderFocusOutline` | `(params: FocusOutlineParams<T>) => ReactNode` | none | Draws the outline of the active cell yourself. The result sits inside the cell, over its content, in a box that ignores the pointer and is hidden from assistive tech. It is added to the cell just after the grid draws it, from a part that loads on first use, so the first paint of the cell has the built-in outline unless `hideFocusOutline` is set. `FocusOutlineParams` has `rowIndex`, `colIndex`, `column`, `row` and `editing`. It is not called for header cells. The element has the `renderFocusOutline` property, which returns a DOM node or text. |
| `stateMarks` | `boolean` | unset | How states show without colour (WCAG 1.4.1). Unset draws a small default cue for each state that would be colour only. `true` adds the stronger set of patterns, lines, arrows and shapes. `false` draws neither, for an app that draws its own. Unset also turns the stronger set on under `prefers-contrast: more` and in the high-contrast theme. It works with every theme. See [State without colour alone](#state-without-colour-alone). The element has it as the `state-marks` attribute: absent is unset, present is `true` and `state-marks="false"` is `false`. |
| `enableVoiceInput` | `boolean \| { lang?: string }` | `false` | Adds a microphone to the search box and to the editor of a text cell, for dictation with the browser's speech recognition. The button is disabled, with a reason, in a browser that has none. The grid makes no request itself, but the browser may send the audio to its own speech service, so tell your users. `lang` is a BCP 47 tag, default the page's language. See [Voice, plain-language filters and chat](#voice-plain-language-filters-and-chat). The element has it as the `enable-voice-input` attribute and the `enableVoiceInput` property. |
| `naturalLanguageFilter` | `NaturalLanguageFilterHook \| true` | none | Adds a box to the end of the toolbar for filters written in plain words. Your own model turns the words into filters, the grid checks them against the columns, and the built-in reader answers when the model fails, times out or gives something the grid refuses. `true` uses the reader alone. The applied filters show as chips, with an Undo button. See [Voice, plain-language filters and chat](#voice-plain-language-filters-and-chat). The element has the property `naturalLanguageFilter` too. |
| `chat` | `ChatOptions` | none | Adds a Chat panel to the side bar, in which your own model drives the grid with tools. The side bar opens with just the chat when `sideBar` is not set. See [Voice, plain-language filters and chat](#voice-plain-language-filters-and-chat). The element has the property `chat` too, with a panel the toolbar opens: see [Chat in the element](#chat-in-the-element). |
| `aiSampleRows` | `number` | `5` for the chat, `0` for the plain-language filter | How many rows of sample values go to your model in the schema, 0 to 5. The plain-language filter sends no data values unless you set this. Use `0` in the chat to send none. |
| `aiTimeoutMs` | `number` | `20000` | Milliseconds the plain-language filter waits for your model before the built-in reader answers. `0` waits for ever. The element has the property too. |
| `swipeActions` | `SwipeActions<T>` | none | Buttons a row shows when a finger or pen swipes it sideways. `left` shows at the right edge after a swipe to the left, and `right` at the left edge after a swipe to the right. A swipe is touch and pen only, and the cell menu lists the same buttons for the keyboard. See [Swipe actions and pull to refresh](#swipe-actions-and-pull-to-refresh). The element has the same property. |
| `onRefresh` | `() => void \| Promise<unknown>` | none | Called when a finger pulls the grid down at the top and lets go past a short distance. A busy mark shows until the promise settles. The pull is touch only. The cell menu has a Refresh entry that calls the same function, for a click in place of a pull. See [Swipe actions and pull to refresh](#swipe-actions-and-pull-to-refresh). The element has the same property and a `cobalt-refresh` event. |
| `focusCellControls` | `boolean` | `false` | Enter on a cell that holds a link, button or input drawn by `renderCell` or `cellRenderer` moves focus to the first one, and Escape returns focus to the grid with the cell still active. Tab and Shift + Tab then move between the cell's controls and on. A cell you can edit still opens its editor, and group rows still toggle. Controls with `tabindex="-1"` are skipped. |
| `onCellMouseEnter` | `(params: CellEventParams<T>) => void` | none | The pointer moves onto a cell. |
| `onCellMouseLeave` | `(params: CellEventParams<T>) => void` | none | The pointer leaves a cell, for another cell, other parts of the grid, or outside it. |
| `onHeaderClick` | `(params: HeaderEventParams<T>) => void` | none | A click on a column header. Sorting still runs. |
| `onHeaderContextMenu` | `(params: HeaderEventParams<T>) => void` | none | A right click on a column header. |
| `onGroupClick` | `(params: GroupEventParams<T>) => void` | none | A click on a group row. |
| `onGroupOpened` | `(event: GroupOpenEvent) => void` | none | A group or tree node is opened, by a click, a key, `expandToLevel`, the engine or a controlled `expandedGroups`. See [Filter and group events](#filter-and-group-events). |
| `onGroupClosed` | `(event: GroupOpenEvent) => void` | none | A group is closed. |
| `onColumnFilterChanged` | `(event: ColumnFilterChangedEvent) => void` | none | The filter of one column is set, changed or cleared. `onFiltersChange` gets the whole list. |
| `onFilterOpened` | `(event: FilterMenuEvent) => void` | none | The Filter tab of a column menu, or the side bar's filters panel, is shown. |
| `onFilterClosed` | `(event: FilterMenuEvent) => void` | none | That filter box goes away, or its menu or panel closes. |
| `onColumnMoved` | `(event: ColumnMovedEvent) => void` | none | A column changes place. See [Column events](#column-events). |
| `onColumnResized` | `(event: ColumnResizedEvent) => void` | none | A column changes width. |
| `onColumnPinned` | `(event: ColumnPinnedEvent) => void` | none | A column is pinned or unpinned. |
| `onColumnVisibilityChanged` | `(event: ColumnVisibilityEvent) => void` | none | A column is hidden or shown. |
| `onColumnRenamed` | `(event: ColumnRenamedEvent) => void` | none | A column's title changes: the user renames it, `engine.setColumnTitle` is called, or the rename box is used. A new title in the `columns` prop is not reported. The event is `{ colKey, title, previousTitle }`. See [Renaming columns](#renaming-columns). |
| `onColumnsEdited` | `(event: ColumnsEditedEvent) => void` | none | A user column was added, duplicated or removed, from the menu, the api or by undo and redo. The event is `{ kind: 'added' \| 'duplicated' \| 'removed', colKey, copyOf? }`. See [Adding, duplicating and removing columns](#adding-duplicating-and-removing-columns). |
| `onColumnDragOutside` | `(event: ColumnDragOutsideEvent) => void` | none | A column header is dropped outside the grid. The event is `{ colKey, clientX, clientY }`. It is sent with or without `dragToHide`, and Escape does not send it. The page takes the header drag while it is outside the grid, as with `dragToHide`. Mouse and pen only. |
| `columnDragImage` | `(params: { column: ColumnDef<T> }) => HTMLElement \| string \| null \| undefined` | none | The picture shown under the pointer while a header is dragged, in place of the browser's. Text is drawn in a small label. An element is used as it is, and does not need to be in the page. `null` keeps the browser's picture. Mouse and pen only. |
| `undoColumnChanges` | `boolean` | `false` | Records resizing, moving, pinning, hiding and showing columns as undo steps. See [Undoing column changes](#undoing-column-changes). |
| `aria-label` | `string` | none | The accessible name of the grid. It goes on the element with the `grid` role, the scrolling body, and not on the outer element. Without a name or `aria-labelledby`, screen readers announce an unnamed grid. |
| `aria-labelledby` | `string` | none | The id of an element that names the grid. Goes on the grid element. |
| `aria-describedby` | `string` | none | The id of an element that describes the grid. Goes on the grid element. |
| `id` | `string` | none | The `id` of the outer element. |
| `data-*` | `string \| number \| boolean` | none | Any `data-` attribute, such as `data-testid`. Goes on the outer element. |
| `rootProps` | `React.HTMLAttributes<HTMLDivElement>` | none | Other attributes and event handlers for the outer element, such as `title`, `onFocus` or `role`. Its `className` is added to the grid's classes and its `style` is merged after `style`. The grid's own `ref`, `dir` and `data-theme` win. Any other `aria-*` attribute goes on the grid element. |
| `namedRanges` | `Record<string, string>` | none | Names for ranges, such as `{ Sales: 'B2:B10' }`, so a formula can say `=SUM(Sales)`. Each range is `A1` text read against the grid as it is when the prop changes, and is bound to row and column keys then, so a name keeps its cells through sorting and filtering. A name reads in any case. A name that is not valid, or a range that is not a cell, a range of cells, whole columns or whole rows, is left out. The names also appear in the formula suggestions. Exports write the range a name stands for. See [Sheet tools](#sheet-tools). |
| `cellNotes` | `CellNote[]` | none | Notes on cells, each `{ rowId, colKey, text }`. A cell with a note has a coloured corner, a tooltip and an `aria-description`. Controlled with `onCellNotesChange`. With only `cellNotes` it is applied again when it changes by value. |
| `onCellNotesChange` | `(notes: CellNote[], change: { rowId: RowId; colKey: ColumnKey; text: string \| null }) => void` | none | A note is added, changed or removed. `notes` is the whole list. `change` names the note that moved, and its `text` is `null` for a removed note. |
| `enableCellNotes` | `boolean` | `false` | Adds Add note, Edit note and Delete note to the cell menu, and opens the note editor with Shift+F2 on the active cell. Notes in `cellNotes` are drawn whatever this is set to. |
| `mergedCells` | `CellMerge[]` | none | Cells drawn as one. Each is `{ rowId, colKey, rowSpan, colSpan }`, with the top left cell named and the block running over the rows and columns that follow it in the current view. Covered cells keep their data and are not drawn. Controlled with `onMergedCellsChange`. With only `mergedCells` it is applied again when it changes by value. An XLSX export with `mergeCells` on writes them as merged cells. Column virtualisation stays on: a merged cell whose first column is scrolled out of view is still drawn. Not used in server-side mode. |
| `onMergedCellsChange` | `(merges: CellMerge[]) => void` | none | The user merged or unmerged cells. `merges` is the whole list. |
| `enableMergeCells` | `boolean` | `false` | Adds Merge cells and Unmerge cells to the cell menu, for the selected range. |
| `enableCellFormatting` | `boolean` | `false` | Adds a toolbar that formats the selected cells, with Ctrl or Cmd and B, I or U and entries in the cell menu. Formats are drawn whatever this is set to. Not for server-side rows. See [Cell formats](#cell-formats). |
| `conditionalFormats` | `ConditionalFormat[]` | none | Rules that style cells by their value. Controlled with `onConditionalFormatsChange`. With only `conditionalFormats` it is applied again when it changes by value. |
| `onConditionalFormatsChange` | `(params: { formats: ConditionalFormat[] }) => void` | none | The user added or removed a rule. `formats` is the whole list. |
| `colourScales` | `ColourScale[]` | none | Shades the numbers of a column between two or three colours. See [Colour scales](#colour-scales). |
| `overlays` | `GridOverlay[]` | none | Your own content fixed to cells, ranges and column headers, following them as the grid scrolls, sorts and resizes. See [Overlays](#overlays). |
| `enableConditionalFormatting` | `boolean` | `false` | Adds Conditional formatting to the cell menu. It opens a panel to list, add and remove rules. |
| `context` | `unknown` | none | Your own data. It comes back as `context` in the params of `cellRenderer`, `renderCell`, `cellEditor`, `renderLoadingCell` and `footerRenderer`, and from `api.getContext()` for callbacks that get `api`. The column callbacks that read cells get it as their last argument, see [Props inherited from GridOptions](#props-inherited-from-gridoptions). The grid never reads it. A new value (by identity) goes to the engine with `setContext`, which works the rows out again, so keep it stable and do not build it inline in a render that repeats often. Ignored when you pass your own `engine`: call `engine.setContext`. |
| `inferColumnTypes` | `boolean \| InferTypesOptions<T>` | `false` | Gives a data type to each column that has none, read from the first 200 rows. See [Column types from the data](#column-types-from-the-data). |
| `enableCalculatedColumns` | `boolean` | `false` | A toolbar button that opens a form to add a column from an expression. Needs `showToolbar`. See [Calculated columns](#calculated-columns). |
| `defaultCalculatedColumns` | `CalculatedColumn[]` | none | The calculated columns to start with. Read once. |
| `onCalculatedColumnsChange` | `(columns: CalculatedColumn[]) => void` | none | Gets the whole list after one is added or removed, by the form or the api. Keep it to bring the columns back later. |
| `defaultChartModels` | `ChartModel[]` | none | The charts to start with, as saved from `onChartModelsChange` or `api.getChartModels`. Read once. See [Charts from code](#charts-from-code). |
| `onChartModelsChange` | `(models: ChartModel[], change: ChartModelsChange) => void` | none | Gets the whole list of chart models after a chart is created, changed or removed, or the list is restored. `change` is `{ type: 'created' \| 'updated' \| 'removed' \| 'restored'; id?: string }`. Keep the list to bring the charts back later. |
| `hideHeader` | `boolean` | `false` | Omits the header row (and group header and floating filter rows) while keeping pinned top rows, layout height, ARIA row counts and keyboard navigation accurate. |
| `enableCellTextSelection` | `boolean` | `false` | Allows native browser text selection inside grid cells (`user-select: text`) without hijacking pointer drag into range selection. |
| `initialViewportSize` | `ViewportSize` | `{ width: 960, height: 420 }` | Starting viewport width and height used during SSR and before `ResizeObserver` measures the container. `ViewportSize` is `{ width?: number; height?: number }`. |
| `onUndo` | `HistoryEventListener` | none | Called after an undo step is applied, with a `HistoryEvent`. |
| `onRedo` | `HistoryEventListener` | none | Called after a redo step is applied, with a `HistoryEvent`. |

Any `aria-*` attribute not listed above is also put on the grid element. Neither these attributes nor `rootProps` reach the engine, so they never change its options.

### Touch and pen

Fingers and pens work as well as the mouse. Nothing needs turning on. The mouse behaves as before, including drag and drop of headers and rows.

| Gesture | Result |
| --- | --- |
| Tap a cell | Select it. |
| Double tap a cell | Edit it. A group row, or the first cell of a row with children, opens or closes. |
| Drag one finger on the body | Scroll, as the browser does. It does not select. |
| Press and hold a cell | Open the cell menu (`enableContextMenu`), with the cell chosen as for a right click. |
| Drag a corner handle | Extend the selection. Two round handles sit at the top start and bottom end corners. They show once the last press on the grid was by a finger or a pen, and go when the mouse is used. The root gets the class `cg-touch` while they show. |
| Drag the fill handle | Fill. See [Fill](KEYBOARD.md#fill). It has a larger target for a finger. |
| Drag the end of a header | Resize the column. The touch target is the last 22px of the header, or less on a narrow column. Double tap there to fit the column to its content. |
| Press and hold a header, then drag | Move the column. Drop it on another header, or on the group panel to group by it. The column being moved is marked, a label follows the finger, and the target shows where it will land. `reorderable: false` stops this. |
| Press and hold a header, then lift | Open the column menu (`enableColumnMenu`). |
| Drag a header quickly | Scroll the sheet. Headers take the touch, so the grid scrolls it by hand and without momentum. |
| Drag a row handle | Move the row (`enableRowDrag`). With `rowDragMultiple`, every selected row moves with it. |
| Press and hold a row, then drag | Move the row, with `enableRowDrag` and `rowDragEntireRow`. A label follows the finger and the row under it takes the drop, as for the handle. Let go without moving and the cell menu opens, as for a plain press and hold. |
| Press and hold a header, then drag to the start or end edge | Pin the column there, with `dragToPin`. The edge is shaded while the finger is within 48 px of it. |
| Press and hold a header, then drag out of the grid | Hide the column, with `dragToHide`. The label fades while the finger is outside. The last visible column stays. |
| Swipe a row sideways | Show its buttons, with `swipeActions`. |
| Pull down at the top | Refresh, with `onRefresh`. |

Buttons, chips, expand arrows and the fill handle can be hit within at least 24px. With a coarse pointer, or once a finger or a pen has been used on the grid, the room is 44px. The look does not change, except that the column menu button shows all the time where there is no hover.

While a selection, the fill handle, a row or a column is dragged, the sheet scrolls when the pointer is within 32px of an edge of the scrolling area, or past it. This works for the mouse, a finger and a pen. The speed rises with the distance, from a slow crawl to 2400px a second, in pixels of the sheet, so zoom does not change how fast rows go by. In a scaled sheet of very many rows the speed is in rows too, not in scroll bar pixels. It follows the screen, so it is right in a right-to-left grid.
| `onCellEditStart` | `(params: CellEditStartParams<T>) => boolean \| void` | none | Before a cell editor opens. Return `false` to stop it. Not called with `editMode="row"`. See [Editing events and checks](#editing-events-and-checks). |
| `onCellEditStop` | `(params: CellEditStopParams<T>) => void` | none | When a cell editor closes, after the value is saved or the edit is cancelled. |
| `onBeforeCellChange` | `(params: BeforeCellChangeParams<T>) => BeforeCellChangeResult` | none | Before each cell a user changes is written. Return `false` to refuse it or `{ value }` to store another value. Covers the editor, formula bar, boolean toggle, paste, cut, clear, fill, undo, redo and row edit. |
| `invalidEdits` | `'keep' \| 'block' \| 'revert'` | `'keep'` | What happens to a typed or pasted value that a validator or the unreadable-entry check rejects. A formula that cannot be read counts too. |
| `validateFormula` | `(params: ValidateFormulaParams<T>) => string \| false \| null \| void` | none | Asked about each typed or pasted formula. Return a message, or `false`, to refuse it, and `invalidEdits` decides what that does. See [Editing events and checks](#editing-events-and-checks). |
| `editMode` | `'cell' \| 'row'` | `'cell'` | `'row'` opens an editor in every editable cell of the row and saves them together. |
| `onRowEditStart` | `(params: RowEditStartParams<T>) => boolean \| void` | none | Before a row edit opens. Return `false` to stop it. |
| `onRowEditStop` | `(params: RowEditStopParams<T>) => boolean \| void` | none | When a row edit ends. Return `false` from a save to keep the editors open. |
| `onCellEditRequest` | `(params: CellEditRequestParams<T>) => void` | none | Request mode. A user's change is not written. This is called once for the action with `{ changes, source }`, and your app changes the rows it passes in. See [Edits that wait](#edits-that-wait). |
| `holdEdits` | `boolean` | `false` | Keeps what a user changes unsaved, marked, until `saveEdits` or `revertEdits`. See [Edits that wait](#edits-that-wait). |
| `onSaveEdits` | `(params: SaveEditsParams<T>) => void \| boolean \| Promise<void \| boolean>` | none | Called by `saveEdits` with every held cell. Return `false`, or reject, to keep them held. |
| `checkEdits` | `(params: CheckEditsParams<T>) => EditCheckResult \| Promise<EditCheckResult>` | none | Asked before a cell editor, the formula bar, a row edit, Ctrl or Cmd with Enter over a selection, or the record form writes, and may take time. A string, `{ message }` or `false` refuses. |
| `editTrigger` | `EditTrigger` | `'doubleClick'` | What starts an edit with the pointer. `'doubleClick'`, `'click'` for one click on a cell, `'secondClick'` for a click on the cell that is already the only one selected, or `'keyboard'` for none. Typing, F2 and Enter start an edit in every mode. A click that ends a drag, or has Shift, Ctrl, Cmd or Alt held, never starts one. |
| `editEnterMoves` | `EditEnterMoves` | `'down'` | Where the active cell goes when Enter ends an edit: `'down'`, `'right'` or `'stay'`. Shift moves the other way. Not used in `editMode="row"`. |
| `editTabMoves` | `EditEnterMoves` | `'right'` | Where the active cell goes when Tab ends an edit: `'right'`, `'down'` or `'stay'`. Shift moves the other way. Not used in `editMode="row"`. |
| `editBlur` | `EditBlur` | `'commit'` | What clicking away from an editor does. `'commit'` saves the value, `'cancel'` drops it. Switching to another window never cancels. Not used in `editMode="row"`. Built-in and ready-made editors follow it. A custom `cellEditor` follows it through `cancelOnBlur`. |
| `fillSelectionOnCtrlEnter` | `boolean` | `false` | Ctrl or Cmd with Enter in a cell editor saves the value into every editable cell of the selection, as one undo step. Without it, that key does what Enter does. |

#### Editing events and checks

`CobaltGridEditingProps<T>` is the type of the editing props above, for code that passes them on. `InvalidEdits` is `'keep' | 'block' | 'revert'`. `EditTrigger` is `'doubleClick' | 'click' | 'secondClick' | 'keyboard'`. `EditEnterMoves` is `'down' | 'right' | 'stay'`. `EditBlur` is `'commit' | 'cancel'`.

`onCellEditStart` gets `CellEditStartParams`: `row`, `column`, `rowIndex`, `colIndex`, `value` (the raw value, or the formula text) and `initialText` (the character typed to start the edit, or `null`). Return `false` and no editor opens. `onCellEditStop` gets `CellEditStopParams`: the same position fields, `value` (what the cell holds now), `cancelled` (Escape, or the row or column went away) and `changed`. A blocked save, see `invalidEdits`, does not close the editor, so it fires no stop.

`onBeforeCellChange` gets `BeforeCellChangeParams`: `row`, `column`, `before` (a formula shows as `A1` text), `after` (after `valueParser` and the built-in parsing) and `source`, a `CellChangeSource`:

| `source` | Change |
| --- | --- |
| `'edit'` | The cell editor. |
| `'formulaBar'` | The formula bar. |
| `'toggle'` | A boolean checkbox or the Space key. |
| `'paste'` | A paste. |
| `'cut'` | The clearing half of a cut. |
| `'clear'` | Delete, Backspace and the context menu. |
| `'fill'` | The fill handle, a double-click on it, and Ctrl + D, Ctrl + R and their Shift forms. |
| `'undo'`, `'redo'` | Undo and redo. |
| `'rowEdit'` | Saving a row edit or a record form. |
| `'revert'` | `revertEdits`. Like undo, it can be refused but not changed, and `invalidEdits` does not apply. |
| `'drag'` | A row dropped into a group, which writes the grouped column. |
| `'api'` | `applyEdits`. |
| `'cascade'` | A cell another cell's `onEditCascade` changed. |
| `'spread'` | A row that took its share of a group total edited on the group row. |

Return `false` to refuse the cell. Return `{ value }` to store that value instead, which is then checked by `invalidEdits`. Anything else lets the change through. The callback must answer at once: a promise is not awaited and counts as no answer. A callback that throws refuses the cell. It is not called for a value that is the same as the cell's.

Each cell is asked on its own. A refused cell is left out and the others go ahead. A whole paste, fill, cut, clear or row edit is still one undo step and one `onCellValueChanged`. A refused paste or fill cell is counted in `skipped`. Undo and redo ask for each cell of the step with `before` as what the cell holds and `after` as what it would go back to. They can refuse only, since `{ value }` is ignored. A refused cell is dropped from the step, as one changed by someone else is, and the rest of the step runs. The dropped cell is not undone later.

`invalidEdits` uses the column `validators` and the unreadable-entry check (text a number or date column cannot read). A validator with severity `'warning'` never counts as invalid. The mode applies to the editor, the formula bar, paste, fill and row edit. It does not apply to the toggle, cut, clear, undo or redo, which write values the user did not type.

**Checking a formula.** With `enableFormulas`, a typed or pasted entry that starts with `=` is also read before it is saved. A formula that cannot be read, such as `=(1+`, counts as invalid, and the message says why: `The formula cannot be saved. Expected closing parenthesis`. `invalidEdits` then decides what happens, as for a validator: with `'keep'` it is stored, with `'block'` the editor or formula bar stays open with the message, and with `'revert'` the old value comes back. Reading needs the formula code and the formula help part, which loads at once when `invalidEdits` is not `'keep'`. A formula entered before they have loaded is not read. `validateFormula` adds your own check. It gets `{ formula, row, column }`, where `formula` is the text as typed, with `A1` references. Return a message, or `false`, to refuse it. Anything else passes it. A check that throws refuses. It runs after the built-in reading, and only for text that starts with `=` in a column where formulas are on. `ValidateFormulaParams` is the type of its argument. The message is the `formulaProblem` key with the reason as `{detail}`, or `formulaProblemMessage` on `useCobaltGrid`. A refusal with no message has an empty reason.

- `'keep'` stores the value and marks the cell, as before.
- `'block'` keeps the editor open, marks it `aria-invalid`, shows the message in the grid notice and announces it. Enter or Tab tries again. Escape cancels. A click on another cell does not leave the editor. In the formula bar the text stays and focus stays. In a row edit the row stays open with the bad editors marked. The first one takes focus.
- `'revert'` closes the editor, keeps the old value and shows the `editReverted` notice with the message. In a row edit only the bad cells go back.

Paste and fill in `'block'` or `'revert'` skip a bad cell. It counts in `skipped` of `PasteResult` and in the paste notice, which a fill also shows. Validators see the row as it would be with the new values, including other cells of the same paste or row edit, when the column has no `valueGetter` that hides them.

`valueParser` on a column turns text into a value for typing, the formula bar and paste, before the built-in parsing. It gets the text, the row and the column. A value it returns that is not text is stored as it is, with no further parsing, so `null` clears the cell. Text it returns is read by the built-in parsing, as if it had been typed. `undefined` leaves the original text to the built-in parsing. Text that starts with `=` is a formula when `enableFormulas` is on, and the parser does not see it. An option picked from a drop-down is a value already and skips the parser. A parser that throws is ignored. Percent, locale numbers and dates are read by the built-in parsing, so a parser can stay simple: return `'12'` and the column still decides what that means.

**Row editing.** With `editMode="row"`, Enter, F2 or a double click opens an editor in every editable cell of the row, including checkboxes for boolean columns. The cell you started in has focus. Tab and Shift + Tab move between the editors and wrap round. Enter saves the whole row as one undo step, one `onCellValueChanged` (source `'edit'`) and one `onRowEditStop`. Escape cancels all. Clicking a cell in another row saves the row first. A click in the same row, or outside the grid, leaves the editors open. `onRowEditStop` gets `{ row, changes, cancelled }`. `changes` is the list of cells that will be written. Return `false` for a save to keep the editors open, for example while you confirm with the user. Validation modes apply to the whole row at save time. Each cell still goes through `onBeforeCellChange` with source `'rowEdit'`. The cell events `onCellEditStart` and `onCellEditStop` do not fire in row mode. An editor scrolled out of view, under column virtualisation, keeps its draft and shows it again when it returns. A cell the user did not touch is never written.

#### Edits that wait

Four props, typed as `EditFlowOptions<T>`, let an edit wait for your app, a person or a server. None changes anything until you set it.

**Request mode.** With `onCellEditRequest` the grid never writes a user's change. After `onBeforeCellChange` and `invalidEdits` have run, it calls `onCellEditRequest({ changes, source })` once for the whole action, an edit, paste, fill, clear or row edit. Each change is `EditChange`: `row`, `column`, `before` and `after`. You change the rows you pass in, and the grid shows them. The grid keeps no undo history for changes it did not make, so Ctrl + Z does nothing in this mode. A paste does not add rows. A new record from the record form is not added either: `onCellEditRequest` is called with `source: 'add'`, a `row` that has no key and an `before` of `undefined` in each change, and you add the record to the rows you pass in. When a row edit or a selection edit is refused as a whole, for example because one cell is invalid, nothing is requested. An `before` that is a formula shows as A1 text, as `after` does.

**Held edits.** With `holdEdits` an edit is written and shown as before, and is one undo step as before. The cell is marked, with an outline, upright text and the hidden text `changeUnsaved` for screen readers. A bar at the bottom shows how many cells are unsaved, with Save changes and Revert changes buttons. `api.saveEdits()` passes every held cell to `onSaveEdits` as `{ changes }`, each a `HeldEdit` with `rowId`, `colKey`, `row`, `column`, `before` (what the cell held before its first held change) and `after`. It resolves `true` when the save went through. `false`, or a rejection, keeps the cells held and shows `heldFailed`. A cell edited while the save runs stays held, with the saved value as its new starting point. Without `onSaveEdits` a save only clears the marks. `api.revertEdits()` puts every cell back as one undo step. Each cell passes `onBeforeCellChange` with source `'revert'`, and a refused cell stays held. A cell edited back to its old value, or undone, is no longer held. Server-side rows write to the server at once, so with `holdEdits` they refuse edits. `getHeldEdits()` lists the held cells and `heldEdits` gives `{ count, saving, failed }`.

**Checks that wait.** `checkEdits` gets `{ changes, source }` where `source` is `'edit'` (the cell editor, the formula bar, a row edit and Ctrl or Cmd with Enter), `'record'` or `'add'`. Return nothing or `true` to pass. Return a string, `{ message }` or `false` to refuse. A thrown error or rejection refuses, with its message. In the cell editor the editor stays open while the check runs and the cell shows it is waiting. A refusal keeps it open with the message, as `invalidEdits="block"` does. Escape, or a click on another cell, drops the answer. Unchanged values are not checked. The check runs before `onBeforeCellChange` and `invalidEdits`. A row edit, the formula bar and Ctrl or Cmd with Enter are checked once with all their changes. In a row edit the editors stay open while it runs. It does not run for paste, fill or the toggle.

**Record form.** `api.editRecord(rowId)` opens a form with a field for each column, in the same box the Kanban, Gantt and calendar views use. `api.addRecord(defaults?)` opens it for a new record, with `defaults` as the start. Number, date, boolean and select columns get the matching input. Columns the user cannot edit show their value and are not changed. Saving checks each changed field against the column `validators` and the unreadable-entry check, always blocking, then runs `checkEdits`, then writes. An edit is one undo step and goes through `onBeforeCellChange` with source `'rowEdit'`. An add goes through it too, then adds the row as one undo step. Escape closes the form, and Tab stays inside it. The form loads the first time it is used. No key opens it. Call the methods from a toolbar button, an actions column or a menu entry. A server-side grid needs a data source with `updateRows` to edit and `addRows` to add. Without them the form is read only, or does nothing for an add.

#### Formula edits in onCellValueChanged

In stable formula mode, the default, a formula edit is reported with bound references, not as `A1` text. A cell that the user typed as `=B1*2` arrives in `after` as something like `=[R-1|qty]*2`. Each reference is a pair of a row id and a column key, so it names a record and a column, not a screen position. Keys are percent encoded where they hold `%`, `|`, `[`, `]`, `$`, `"`, `*`, `!` or `'`, and a leading `$` on either half marks an absolute reference. A whole column is `[*|qty]:[*|qty]`.

Store that text, and send it to a server. `@cobalt-grid/sync` sends it as it is. It means the same thing in every browser and after any sort, filter or insert. Two things follow:

- Row ids must be the same in every browser. Supply `getRowId`, or an `id` field, from your data. The fallback `row-<index>` depends on the order of the array, so two browsers can give one record different ids and the stored reference would then point at the wrong row.
- With `formulaReferences="positional"`, the value is the `A1` text the user typed, and it reads the visible grid each time.

See [FormulaEngine](#formulaengine) for `bindFormulaReferences`, which turns `A1` text into this form.

### Swipe actions and pull to refresh

```tsx
<CobaltGrid
  swipeActions={{
    left: [{ key: 'delete', label: 'Delete', tone: 'danger', onAction: ({ row }) => remove(row.id) }],
    right: [{ key: 'star', label: 'Star', onAction: ({ row }) => star(row.id) }],
  }}
  onRefresh={() => reload()}
/>
```

`SwipeActions<T>` has `left` and `right`, each a list of `SwipeAction<T>`. The names are the direction of the swipe: `left` shows at the right edge after a swipe to the left. A `SwipeAction` has `key` (the button's `data-swipe-action`), `label`, `tone` (`'default'`, `'primary'` or `'danger'`), `visible(params)` (return `false` to leave it out for a row) and `onAction(params)`. `params` is `SwipeActionParams<T>`: `row` and `rowIndex`. The buttons are real buttons in a group named by the `swipeActionsLabel` text.

A swipe past 40 percent of the buttons' width opens them. A press elsewhere, a scroll, or a button closes them. Group, detail, total and pinned rows do not swipe. The row's own press and hold still opens the cell menu.

A keyboard or screen reader user reaches the same buttons from the cell menu (Shift + F10, the Menu key or a right click). It has a Row actions entry (the `swipeActionsLabel` text) that lists the buttons of both sides, `left` first, with their labels. A `'danger'` button is drawn in the danger colour. Choosing one runs the action's `onAction` with the same `params`, and in the element fires `cobalt-swipe-action`, as a swipe does. `visible` is honoured, and group, detail and total rows have no entry. The element needs the `context-menu` attribute. There is no extra key on the focused row, because Alt + Shift + Up and Down already move a row. See [Swipe actions from the keyboard](KEYBOARD.md#swipe-actions-from-the-keyboard).

While `swipeActions` is set the rows take horizontal drags and let the browser scroll up and down (`touch-action: pan-y`). Scroll a wide grid sideways by dragging its header, which scrolls by hand. A mouse user has no swipe, so offer the same actions another way, such as `enableRowActions`.

`onRefresh` needs the sheet scrolled to the top. Pulling down shows a bar with "Pull to refresh", then "Release to refresh" past 64 px, and "Refreshing" with a spinner from release until the promise settles. A refresh that throws or rejects ends the same way. It does not run again while one is busy. The bar's text is the `pullToRefresh`, `releaseToRefresh` and `refreshing` locale strings.

Both live in the touch part, which loads when a grid sets either prop, with the first finger, or when the page is idle. The element has both: see [Touch and pen in the element](#touch-and-pen-in-the-element).

### Touch and pen in the element

`<cobalt-grid>` takes touch and pen input from the same code as the React grid. The gestures are the ones in [Touch and pen](#touch-and-pen) that the element has: tap, double tap to edit, press and hold for the cell menu (with the `context-menu` attribute), the two corner handles that extend the selection, the fill handle, resizing and moving a column by its header, and edge scrolling while a drag is held at the edge. Right-to-left grids mirror the handles, the swipe and the edges. The element has no touch row drag, so the row handle and press and hold to lift a row do nothing, and a header drag does not pin, hide or group. Row drag with a mouse is `enableRowDrag` in `rowOptions`.

The code is its own download. It loads when the device reports a touch screen (`any-pointer: coarse`), when the app sets `swipeActions` or `onRefresh` or turns on `pull-to-refresh`, or with the first finger or pen to touch the grid. A grid used with a mouse never loads it. While it is in, the root of the grid has the class `cg-root`, and `cg-touch` once the last press was a finger or a pen.

| Name | Type | Description |
| --- | --- | --- |
| `swipeActions` | `SwipeActions<T>` | Property. Buttons a row shows when a finger or pen swipes it sideways, as in React. `onAction` is optional here. Setting it loads the touch code. |
| `onRefresh` | `() => void \| Promise<unknown>` | Property. Called when a finger pulls the grid down at the top and lets go. The busy mark shows until the promise settles. Setting it loads the touch code. |
| `pull-to-refresh` | boolean attribute | Turns pull to refresh on with no function. Listen for `cobalt-refresh`. |
| `cobalt-refresh` | `{ waitUntil(promise) }` | Event. A pull is released past the distance. Pass a promise to `waitUntil` to keep the busy mark until it settles. It fires in addition to `onRefresh`. |
| `cobalt-swipe-action` | `{ key, rowId, row, rowIndex }` | Event. A swipe action button is pressed. It fires in addition to the action's `onAction`. |

The strings of the buttons and the bar are the `swipeActionsLabel`, `pullToRefresh`, `releaseToRefresh` and `refreshing` entries of `localeText`. The Vue, Svelte, Solid, Preact and Angular wrappers take `swipeActions`, `onRefresh` and `pullToRefresh`, and re-emit both events. In Lit, set the properties on the element and listen for the events.

### Voice, plain-language filters and chat

None of these ships a model, an API key or a network call. Your code is the only thing that talks to a model, and the grid checks everything it brings back.

**Voice.** `enableVoiceInput` adds a microphone button to the search box and beside the editor of a text cell. Press it, speak, and the words go into the box or the editor as they firm up. In an editor they are added after the text already there, and the editor stays open for you to check them and press Enter. The button uses the browser's own speech recognition, so it needs a browser that has one. Without it the button is disabled and says so. The button is a toggle with `aria-pressed`, and a screen reader hears "Listening" while it is on. Chrome and Safari may send the audio to their own speech service: the grid does not and cannot control that.

**Plain-language filters.** `naturalLanguageFilter` adds a box to the end of the toolbar. It is added to the toolbar element after the grid draws it, so it shows only with `showToolbar`. Give it `async (text, schema, call) => FilterModel`, where `schema` is an `AIGridSchema` (column keys, titles, types and options), `call.signal` is an `AbortSignal` and a `FilterModel` is a list of `ColumnFilter`. The grid sends the model the phrase and the column schema, and nothing else. It sends no cell values unless you set `aiSampleRows` above 0, and then up to that many sample rows. The answer goes through `validateFilterModel`: unknown columns and operators, text for a number column, dates that are not dates, unsafe regexes, long lists and anything that is not a plain object are refused. The grid never runs anything a reply holds. If every filter passes they replace the column filters. If any fails, if the hook throws, or if it takes longer than 20 seconds, nothing from it is applied, the signal is aborted and the built-in reader (`applyNaturalLanguageQuery`) answers instead. The grid ships no model and no API key: the hook is your code, and it talks to your own model. `true` skips the model and uses the reader alone.

What was applied shows as chips beside the box, such as `Revenue > 100000` and `or Sales Region is EMEA`, and as a line of text that a screen reader announces. The chips are hidden from a screen reader so it hears the text once. An Undo button puts the filters, the search, the sort, the grouping and the selection back as they were. A filter from a model is recorded in the audit log as an AI action. The element has the property `naturalLanguageFilter`, with the same box, chips and Undo button, and the Vue, Angular, Svelte, Solid, Preact and Lit packages pass it through. Its code downloads the first time the property has a value.

What the built-in reader understands, in English. It needs no model and sends nothing anywhere.

| Kind | Examples |
| --- | --- |
| Dates | `due today`, `due date last week`, `due date this month`, `last 7 days`, `last 3 months`, `next 2 weeks`, `before 5 March`, `after 2024-03-01`, `since March`, `until Q2`, `on or before today`, `in March`, `in March 2024`, `in 2023`, `Q1 2024`, `between 1 May and 15 May`, `from 1 April to 30 April`. Named ranges such as last week stay live, because they become a `relative` condition. Other dates become `yyyy-mm-dd`. A date without a year is in the current year. Numeric dates such as `3/4/2024` follow the column's `locale`, and month names are English and the locale's own. |
| Numbers | `over 100k`, `at least 5`, `no more than 20`, `up to 20`, `min 5`, `max 20`, `between 10 and 20`, `from 10 to 20`, `10-20`, `5 or more`, `5+`, `10 or less`, `is positive`, `1.5 million`, `2 thousand`, `100 dollars`. On a percent column `>10`, `>10%` and `>0.1` mean the same. Numbers follow the column's `locale`, so `over 1.234,5` in German is 1234.5. |
| Negation | `region is not EMEA`, `region isn't EMEA`, `region except EMEA`, `region excluding EMEA`, `not EMEA`, `revenue not over 60k`, `revenue is not between 40k and 70k`, `name does not contain cloud`, `name without cloud`, `status is not empty`, `region not in EMEA, AMER`. `not EMEA or AMER` and `not EMEA, AMER` negate every value in the list. `not EMEA and APAC` negates only EMEA, because `and` starts a new condition. |
| Several columns | `region is EMEA and revenue over 100k`, `region is EMEA, revenue over 100k`, `region is EMEA or revenue over 100k`, `revenue under 10k or over 200k`. `and` binds tighter than `or`, so `region is EMEA and revenue over 100k or revenue under 10k` is (EMEA and over 100k) or under 10k. An `or` between columns sets a compound filter, and an `or` that goes on with the column just before it, when that condition is not joined by `and` to an earlier one, adds a condition to that column's filter. A later phrase that filters a column the compound filter names drops the compound filter. |
| Missing and present | `deals without a status`, `rows with an owner`, `status is empty`. |
| Column names | A column is found by its title, its key or its field, in any case, in the singular or plural, by any run of words in its title (`region` for `Sales Region`), by the start of its first word (`rev` for a column titled Revenue), and by a few common synonyms (`cost` for a column titled Price, `qty` for Quantity, `town` for City). It does not guess when two columns fit. |
| Values | A word that is a value in a column is a filter on that column, without naming the column: `EMEA`, `emea or apac`, `not Berlin`, `Berlin except Todo`, `EMEA deals with revenue over 100k`. Only text and select columns whose values repeat are searched, with at most 200 distinct values, and a value that two columns hold is skipped. Values are matched as whole words, in any case, and written as the column holds them. |
| Other | Sort, top N, group, hide and show columns, clear and search, as before. Words it cannot read become a quick search. |

The commands stay English. A phrase it cannot read changes nothing, or becomes a quick search when no clause was understood.

The same logic is in core for any framework:

| Name | Description |
| --- | --- |
| `applyNaturalLanguageFilter(engine, text, options?)` | Async. Runs `options.ask` (a `NaturalLanguageFilterHook`), checks the answer, applies it, or falls back to the reader unless `options.fallback` is `false`. `options.sampleRows` (0 to 5, default 0) sets how many rows of sample values the model gets. `options.timeoutMs` (default 20000, 0 or a value that is not finite waits for ever) is how long to wait for the model. Returns a `NaturalLanguageFilterResult`: `ok`, `source` (`'model'`, `'parser'` or `'none'`), `filters`, `rejected`, `summary`, `chips` (one short text for each applied condition), `error`, `action` and `undo()`. |
| `validateFilterModel(model, columns)` | Returns a `FilterModelCheck`: `filters` that passed, rebuilt from their known fields, and `rejected`, each with its `reason`. Never throws. |
| `FilterModel`, `NaturalLanguageFilterHook`, `NaturalLanguageFilterCall`, `NaturalLanguageFilterOptions`, `RejectedFilter` | Types. `NaturalLanguageFilterCall` is `{ signal: AbortSignal }`, the third argument of the hook. |

**Chat.** `chat` takes `{ onAsk }` and adds a Chat panel to the side bar. `onAsk(messages, tools)` gets the conversation as `ChatMessage[]`, which starts with a system message holding your `systemPrompt` (or a default) and the schema, and the `GridToolDefinition[]` it may call. Send both to your own endpoint, and return a `ChatReply`: `content` for the user, `toolCalls` for the grid (each a `ChatToolCall` with `id`, `name` and `arguments`, where `id` may be left out), or both. Each tool call is validated and run, its result goes back to `onAsk` as a `tool` message, and the loop repeats up to `maxToolRounds` times (default 4) until the model answers without a tool call. At most 8 calls from one reply run.

The tools are `filter` (replace or add), `sort`, `group`, `select` (by condition or id, up to `maxSelect` rows, default 1000), `summarise` (sum, avg, min, max or count of a column over the rows shown, optionally for each value of another) and `createChart`. A call that names an unknown column, an unsortable or ungroupable column, a value a column cannot read, or a tool you left out with `allow` is refused with a message and changes nothing. Every step that changes the grid shows an Undo button. `summarise` and `select` refuse server-side rows, which are not all loaded.

Every call, applied or refused, is recorded in `api.audit` as an `AuditEntry` with `actor: 'ai'`, `action: 'ai-tool'` and `approved` set to whether it ran. An undo from the panel is logged as a `'undo'` by the user. `ChatOptions` has `onAsk`, `systemPrompt`, `actorLabel` (names the assistant in the log), `allow`, `maxToolRounds`, `maxSelect` and `proposeEdits`.

The tools work without React:

| Name | Description |
| --- | --- |
| `createGridTools(engine, options?)` | Returns `GridTools`: `definitions` (a `GridToolDefinition` has `name`, `description`, JSON Schema `parameters` and `mutates`), `schema()` and `run(call)`. `run` takes a `GridToolCall` (`name` and `arguments`, an object or JSON text), never throws, and returns a `GridToolResult`: `ok`, `message`, optional `data`, an `undo()` for tools that change the grid and a `proposal` for `proposeEdits`. |
| `GridToolsOptions` | `actorLabel`, `audit` (an `AuditGovernanceManager`), `allow`, `createChart` (a function that draws a `GridChartSpec` and may return a function that removes it, without which the tool is not offered), `proposeEdits` (a `ProposeEditsOptions`, which needs `audit` too), `maxSelect` and `sampleRows`. |
| `ProposeEditsOptions` | `commit(edits, label)` writes the approved cells and returns `{ mutations }`, as `api.commitCellEdits` does. `canEdit(column, row)` replaces the check that a cell is editable. |
| `ToolProposal` | `id` (as in `audit.getProposals()`), `changes` (`rowId`, `colKey`, `title`, `before`, `after`), and `approve()`, `reject()` and `rollback()`. Each returns a `ProposalOutcome`, `{ ok, message }`, and never throws. Call `approve` only after a person has agreed. |
| `GridToolName`, `GridChartSpec`, `GridChartType` | Types. |

**Edits from the assistant.** Set `chat.proposeEdits` to `true` to offer one more tool, `proposeEdits`. It is off by default. The model gives a one-line summary, and either `edits` (row id, column key and value for each cell) or `where` and `set`, which puts the same values in every row shown that matches. It never writes to the grid. The panel lists each cell with its old and new value, and nothing changes until a person presses Apply. Cancel rejects the proposal, and an applied one has an Undo button.

- One bad cell refuses the whole proposal: an unknown row or column, a cell the user could not edit, a value the column cannot read, a value a validator or a `select` column's `options` rule out, a formula, a cell that holds a formula, or more than 100 cells.
- Every cell is checked again on Apply. If one has changed, or can no longer be edited, nothing is written and the panel says which.
- Apply writes through the grid's own edit path, so `onBeforeCellChange`, `onCellEditRequest`, validation, the change events and undo work as for a user edit. It is one undo step. `onBeforeCellChange` can still refuse single cells, and the panel then says how many.
- Undo puts the cells back only while they still hold what the proposal wrote.
- The proposal and the decision are in the audit log as `'ai-proposal'`, then `'ai-approved'`, `'ai-rejected'` or `'ai-rolled-back'`. The next question tells the model what was decided.
- Rows from a server-side row model are refused.

The model sees only the schema, your `aiSampleRows` and what the tools answer, so it does not know row ids unless you put them in your prompt. `where` and `set` need none.

What a later version could add: streaming replies and saved conversations. The grid does not have them in React or in the element.

The element has the chat too, as the `chat` property. It uses the same conversation code, the same tools and the same safety rules: see [Chat in the element](#chat-in-the-element).

### Right-to-left layout

Set `dir="rtl"` for a mirrored grid. `dir="auto"` reads the `dir` attribute on `<html>`, or on `<body>` when `<html>` has none, and follows later changes. The grid sets `dir` on its root and on its popovers, so menus inherit it.

What mirrors:

- Column order runs right to left. The first column sits at the right edge.
- Pinned left becomes pinned start, on the right. Pinned right becomes pinned end, on the left. The values `'left'` and `'right'` in `pinned` keep their names and mean start and end.
- Arrow Left and Arrow Right swap. Home and End still go to the first and last column. See [Keyboard](KEYBOARD.md).
- Column resize and move mirror, by drag and by keyboard.
- The fill handle, range edges, tree indentation, group chevrons, the group panel, the toolbar and the status bar mirror.
- Menus open on the correct side of their anchor and clamp to the window.

Columns with `dataType` `number`, `currency` or `percent` stay left to right inside their cells. They sit at the end side of the cell.

Scroll positions follow the browser. In right-to-left, `scrollLeft` is zero at the right edge and negative towards the left in current browsers. The grid turns it into a distance from the start edge, and also copes with older browsers that count the other way, so the column virtualisation behaves the same in both directions. Your own code that sets `scrollLeft` on the viewport must use the browser's sign. Prefer `api.scrollToCell`.

### Remote cursors

`remoteCursors` takes a list of other users' active cells. The grid draws an outline and a name label on each. It does not know where the list comes from, and does not depend on `@cobalt-grid/sync`. See [Presence in the sync package](../packages/sync/README.md#presence) for a source.

```ts
interface RemoteCursor {
  rowKey: string;    // the row id, as a string
  columnKey: string; // the column key
  userName: string;
  color: string;     // any CSS colour: outline and label background
}
```

- Rows match by `String(row.id)`. A cursor on a row or column that is not shown is ignored.
- The mark never takes clicks or focus, and does not change the cell's size.
- Several users on one cell give one outline, in the first user's colour, and one label each.
- Each marked cell carries a text description for screen readers, such as "Sam Ortiz is on this cell". It is read when the cell is focused.
- A polite live region says when a user joins or leaves. It does not announce moves, and it says nothing about the users already present when the grid first renders. Changes are batched for one second.
- The colours and label are themed with CSS variables. See [Remote cursors](./THEMING.md#remote-cursors) in the theming guide.

```tsx
<CobaltGrid
  rows={rows}
  columns={columns}
  remoteCursors={[{ rowKey: '9001', columnKey: 'total', userName: 'Sam Ortiz', color: '#e11d48' }]}
/>
```

### Props inherited from GridOptions

`GridOptions<T>` is defined in core. In the React component these props are read in two different ways.

| Prop | Type | Default | Behaviour after mount |
| --- | --- | --- | --- |
| `rows` | `Array<T \| GridRow<T>>` | `[]` | Live. A new array identity calls `engine.setRows`. Grid edits are written to the engine, not back into your array. |
| `pinnedTopRows` | `Array<T \| GridRow<T>>` | none | Live. A new array identity calls `engine.setPinnedTopRows`. |
| `pinnedBottomRows` | `Array<T \| GridRow<T>>` | none | Live. A new array identity calls `engine.setPinnedBottomRows`. |
| `defaultRowHeight` | `number` | `36` | Live through `rowHeight`. Minimum 12 in the engine. |
| `locale` | `string` | none | Live. BCP 47 locale for numbers and dates, such as `'en-IE'`. Without it numbers use en-US and dates are `yyyy-mm-dd`. A column's own `locale` wins. It also drives text sort order, case folding in search and text filters (Turkish `İ`), numeric dates in formulas and filters, numbers in natural-language queries, and the PDF page size. |
| `context` | `unknown` | none | Your own data. The engine gives it as the last argument of the column callbacks that read cells: `editable`, `valueGetter`, `valueSetter`, `valueFormatter`, `valueParser`, `comparator`, `groupBy`, `colSpan`, `rowSpan`, `cellClass`, `cellStyle`, `tooltip` and `filterTest`. A callback that ignores it works as before. `getContext()` returns it and `setContext(value)` changes it, which works the rows out again. The grid never reads it. `columns` from `getState()` are then copies whose callbacks add the context, so compare columns by `key`. |
| `currency` | `string` | `'USD'` | Live. Currency code for currency columns that set none. |
| `autoHeight` | `boolean` | `false` | Size rows to fit every column that sets `wrapText: true`. A column's own `autoHeight` overrides it. See [automatic row height](#automatic-row-height). |
| `getRowHeight` | `(row: GridRow<T>) => number \| undefined` | none | Live. The height of a row in pixels, or `undefined` for the default. See [Row height and spacing](#row-height-and-spacing). |
| `rowSpacing` | `number` | `0` | Live. Pixels of space between rows. See [Row height and spacing](#row-height-and-spacing). |
| `selectAllScope` | `SelectAllScope` | `'filtered'` | Live. What the select-all box and `selectAllRows` cover: `'filtered'` is every row that passes the filters, on all pages, `'page'` is the rows of the page shown, and `'all'` is every row whatever the filters. With a server-side source that has `getRowIds`, the first and last also cover rows not loaded yet. See [Row selection](#row-selection). |
| `groupSelectsChildren` | `boolean` | `false` | Live. Group rows and tree parents get a checkbox that selects every row under them, collapsed or not. It shows mixed when some are selected. Space does the same on the active group row. Not for server-side groups or `selectionMode: 'single'`. See [Row selection](#row-selection). |
| `rowOverscan` | `number \| 'all'` | `6` | Live. Rows drawn above and below the visible ones. A larger number draws more at once and shows fewer blank rows in a fast scroll. `'all'` draws every row and turns row virtualization off, so keep it for small sets. See [Scrolling](#scrolling). |
| `sortTypes` | `Record<string, (a, b, rowA, rowB) => number>` | none | Live. Your own named sort types. A column picks one with `sortType`. See [Sort types and the step after sorting](#sort-types-and-the-step-after-sorting). |
| `postSort` | `(rows: GridRow<T>[], context: PostSortContext<T>) => GridRow<T>[]` | none | Live. Runs after sorting and gives back the rows in the order to show. See [Sort types and the step after sorting](#sort-types-and-the-step-after-sorting). |
| `sortWorker` | `SortWorkerOptions` | none | Sorts large row sets in a Web Worker, and with `filter` and `group` filters and groups them there too. See [Sorting, filtering and grouping in a worker](#sorting-filtering-and-grouping-in-a-worker). |
| `selectionMode` | `'single' \| 'multiple'` | `'multiple'` | Live. `'single'` keeps at most one row selected. See [Row selection](#row-selection). |
| `isRowSelectable` | `(row: GridRow<T>) => boolean` | none | Live. Return `false` to stop a row being selected. See [Row selection](#row-selection). |
| `enableFormulas` | `boolean` | on | Live. Formula evaluation is skipped only when this is exactly `false`. |
| `formulaReferences` | `FormulaReferenceMode` | `'stable'` | Read each render. `'stable'` binds a reference such as `A1` to a row key and a column key when the formula is entered, so it follows its record through sorting, filtering, paging, inserts and column changes. `'positional'` reads `A1` as the first visible row and column each time. See [Formula edits in onCellValueChanged](#formula-edits-in-oncellvaluechanged). |
| `getRowId` | `(data: T, index: number) => RowId` | `data.id`, else `row-<index>` | Read once at creation. Used by both row models. |
| `strictRowKeys` | `boolean` | `false` | Read once at creation. Throws `RowKeyError` for a row with no real key and for a repeated key. See [Row keys and row events](#row-keys-and-row-events). |
| `trackDataMutations` | `boolean` | `false` | Read once at creation, or change it with `engine.setTrackDataMutations`. Hands out each row's `data` as a Proxy, so a write to it refreshes the row. In the element it is the `track-data-mutations` attribute. See [Changing data in place](#changing-data-in-place). |
| `defaultColumnWidth` | `number` | `150` | Read once at creation. |
| `sortCycle` | `Array<SortDirection \| null>` | `['asc', 'desc', null]` | Live. The order a header click, Enter on a header and `engine.toggleSort` go through, where `null` is unsorted. `['desc', 'asc', null]` starts with descending. A cycle without `null` never returns to unsorted from the header, and the column menu still has Clear sort. A column's own `sortCycle` wins. The column menu lists only the directions the cycle holds, in its order. |
| `multiSortKey` | `'any' \| 'shift' \| 'ctrl' \| 'always' \| 'never'` | `'any'` | Live. Which gesture adds a column to a multi-column sort, for a header click and for Enter or Space on a header. `'any'` takes Shift, Ctrl or Cmd. `'shift'` takes Shift only. `'ctrl'` takes Ctrl or Cmd. `'always'` makes every plain click add to the sort. `'never'` keeps one sorted column, and `engine.toggleSort(key, true)` then sorts by that column alone. |
| `maxSortColumns` | `number` | none | Live. The most columns a multi-column sort holds. Adding one more drops the oldest. It limits `toggleSort` and header gestures. `setSortModel` sets exactly the model you pass. |
| `readOnly` | `boolean` | `false` | Live. Blocks every change a person can make: typing, the formula bar, checkboxes, paste, cut, Delete, Clear cells, fill, the fill handle, row edit mode, Insert row and Delete rows, and a paste that adds rows. Copy, sort, filter and undo of earlier steps still work. Calls to the engine or the hook, such as `engine.updateCell`, are not blocked. `isCellEditable(col, row, treeData, readOnly)` gives the same answer. `state.readOnly` and `engine.setReadOnly(boolean)` read and change it. |
| `fitColumns` | `'width' \| 'content'` | none | Live. `'width'` scales the columns that can be resized so that together they fill the grid, as the grid or the window changes size. Columns with `resizable: false`, columns with `flex`, and columns the user has resized keep their width and the rest share what is left, within each column's `minWidth` and `maxWidth`. Turning it off brings back the set widths. `'content'` fits columns to what they hold once, when rows first arrive, as `api.autoSizeColumns` does. A column the user resized is left alone. Neither counts as the user's own resize. |
| `sortModel` | `SortModelItem[]` | `[]` | Initial value, or controlled with `onSortModelChange`. See [Controlled props](#controlled-props). |
| `filters` | `ColumnFilter[]` | `[]` | Initial value, or controlled with `onFiltersChange`. See [Controlled props](#controlled-props). |
| `compoundFilter` | `CompoundFilter \| null` | `null` | Live. A changed filter is applied, compared by its content, and removing it clears the filter. Ignored when you pass your own `engine`. |
| `quickSearch` | `string` | `''` | Initial value, or controlled with `onQuickSearchChange`. See [Controlled props](#controlled-props). |
| `pagination` | `Partial<PaginationState>` | `{ enabled: false, pageIndex: 0, pageSize: 50 }` | Initial value, or controlled with `onPaginationChange`. See [Controlled props](#controlled-props). |
| `grouping` | `Partial<GroupingState>` | `{ columns: [], expandedGroups: {}, defaultExpanded: true }` | Initial value, or controlled with `onGroupingChange`. See [Controlled props](#controlled-props). |
| `treeData` | `Partial<TreeDataConfig<T>>` | `{ enabled: false, defaultExpanded: true }` | Live. A change calls `engine.setTreeData`. An inline object with the same settings is not a change, and a new function such as `getDataPath` is not either: the engine calls the latest one you passed. Removing the prop turns tree data off. Ignored when you pass your own `engine`. |
| `pivot` | `Partial<PivotConfig>` | `{ enabled: false, showRowTotals: true, showGrandTotal: true }` | Initial value, or controlled with `onPivotChange`. See [Controlled props](#controlled-props). |
| `masterDetail` | `Partial<MasterDetailConfig<T>>` | `{ enabled: false, detailHeight: 220 }` | Live. A change calls `engine.setMasterDetail`, with the same rules as `treeData`. Removing the prop turns master-detail off. Ignored when you pass your own `engine`. |
| `maxUndoHistory` | `number` | `100` | Initial value only. |
| `asyncTransactionWaitMillis` | `number` | `50` | Initial value only. How long `engine.queueTransaction` collects transactions before it applies them. See [Queued transactions](#queued-transactions). |
| `groupTotals` | `'top' \| 'bottom'` | none | A totals row at that end of each open group. Follows the prop when it changes. See [Group and grand totals](#group-and-grand-totals). |
| `grandTotal` | `'top' \| 'bottom'` | none | A pinned totals row for the filtered rows, over all pages. Follows the prop when it changes. See [Group and grand totals](#group-and-grand-totals). |
| `serverSide` | `ServerDataSource<T>` | none | Live only when it turns on or off: a source after none starts server-side rows, and removing it goes back to client rows. A new object while a source is set is ignored, since an inline one is new on every render and each swap drops the blocks fetched so far. To swap the source, call `engine.setServerSide`, or mount the grid again with a new `key`. Ignored when you pass your own `engine`. |
| `ignoreAccents` | `boolean` | `false` | Live. Quick search and text conditions treat `e` and `é` as the same letter. A column's `filterParams.ignoreAccents` wins. Regular expressions and set filters are not changed. See [Filter settings and search](#filter-settings-and-search). |
| `searchOptions` | `QuickSearchOptions` | none | Live. How quick search reads its text: any word, quoted phrases, exclusions and chosen columns. A new object with the same settings is not a change. |
| `externalFilter` | `((row: GridRow<T>) => boolean) \| null` | none | Live. Your own test, applied with the column filters and quick search. Return `true` to keep the row. A new function replaces the old one. It has no effect on a server-side grid. See [Filter settings and search](#filter-settings-and-search). |
| `hiddenRowIds` | `Iterable<RowId>` | none | Live. Excludes the given row keys from the visible row pipeline (sorting, filtering, grouping, pagination, facets and select-all) without modifying filters. |
| `maxSelectedRows` | `number` | none | Live. Caps how many rows can be selected at once across clicks, Shift-range selection, group selection and select-all. Deselection is always allowed. |
| `maxSelectedCells` | `number` | none | Live. Caps how many cells a range selection can span, clamping ranges from start toward end. |
| `isBlank` | `IsBlankFn` | `v == null \|\| v === ''` | Live. Decides which cell values count as blank for `isEmpty`, `isNotEmpty` and filter facets. A column's `isBlank` or `filterParams.isBlank` wins. |

"Initial value only" means the engine is created once from the first render's props. To change these later, call the engine through `apiRef` or `onGridReady`, for example `api.engine.setPivot({ enabled: true, ... })`.

### Controlled props

These state slices can be controlled. Each has a value prop and a change callback.

| Prop | Type | Description |
| --- | --- | --- |
| `sortModel` | `SortModelItem[]` | Sort state. Controlled with `onSortModelChange`. |
| `onSortModelChange` | `(sortModel: SortModelItem[]) => void` | The sort changed. |
| `filters` | `ColumnFilter[]` | Column filters. Controlled with `onFiltersChange`. |
| `onFiltersChange` | `(filters: ColumnFilter[]) => void` | The column filters changed. |
| `quickSearch` | `string` | Quick search text. Controlled with `onQuickSearchChange`. |
| `onQuickSearchChange` | `(quickSearch: string) => void` | The search text changed. |
| `grouping` | `Partial<GroupingState>` | Grouping columns and `defaultExpanded`. Controlled with `onGroupingChange`. |
| `onGroupingChange` | `(grouping: CobaltGroupingChange) => void` | The grouping columns or `defaultExpanded` changed. |
| `expandedGroups` | `Record<string, boolean>` | Open and closed state per group key. Controlled with `onExpandedGroupsChange`. |
| `onExpandedGroupsChange` | `(expandedGroups: Record<string, boolean>) => void` | A group was opened or closed. |
| `pivot` | `Partial<PivotConfig>` | Pivot settings. Controlled with `onPivotChange`. |
| `onPivotChange` | `(pivot: PivotConfig) => void` | The pivot settings changed. |
| `pagination` | `Partial<PaginationState>` | Page index, page size and whether paging is on. Controlled with `onPaginationChange`. |
| `onPaginationChange` | `(pagination: PaginationState) => void` | The page or page size changed. |
| `columnState` | `Partial<CobaltColumnState>` | Column order, widths, pinning and visibility. Fields you leave out are not controlled. Controlled with `onColumnStateChange`. |
| `onColumnStateChange` | `(columnState: CobaltColumnState) => void` | The column layout changed. |
| `selectedRowIds` | `RowId[]` | Selected row ids. Controlled with `onSelectedRowIdsChange`. |
| `onSelectedRowIdsChange` | `(selectedRowIds: RowId[]) => void` | The checkbox selection changed. |
| `activeCell` | `CobaltCellAddress \| null` | The active cell, by row id and column key. `null` means none. Controlled with `onActiveCellChange`. |
| `onActiveCellChange` | `(activeCell: CobaltCellAddress \| null) => void` | The active cell changed. |
| `cellSelection` | `CobaltCellRange[]` | The selected blocks of cells, by row id and column key. Controlled with `onCellSelectionChange`. |
| `onCellSelectionChange` | `(cellSelection: CobaltCellRange[]) => void` | The selected cells changed. |

A slice is controlled when its value prop and its callback are both given.

- **Controlled.** The grid shows the prop. When the user, or code calling the engine, asks for a change, the grid calls the callback with the requested value and keeps showing the prop. Update the prop to accept the change. Leave it alone to refuse.
- **Uncontrolled.** Without a value prop the grid owns the state and still calls the callback after each change.
- **Value without callback.** The prop is applied on mount, and applied again whenever it changes by value. Between changes the user and the engine API can change the state, and the grid still calls the callback. So `quickSearch={text}` from a search box outside the grid works, with no `default*` twin. A new array or object with the same content is not a change.

| Given | Behaviour |
| --- | --- |
| Neither | The grid owns it and still calls `onXChange`. |
| `X` only | Applied on mount, and applied again when the prop changes by value. Between changes the user and the API can change it. |
| `X` and `onXChange` | Controlled. The grid reports the request and shows the prop. |

The same rule holds for `zoom`, `density`, `expandedDetailRows`, `sideBar.open`, `CobaltWorkbook`'s `activeSheetId`, `cellNotes`, `mergedCells` and `conditionalFormats`. None of them has a `default` twin. `defaultCalculatedColumns`, `defaultColumn` and `defaultSheets` stay, because they are not state with a controlled mode.
- A new array or object that equals the current state by value does nothing, so inline literals are safe. The comparison is by value, not by identity.
- A callback fires only when the value changes. It is not called on mount.
- Programmatic engine calls are reported and, for controlled state, undone in the same way as user actions.
- The engine can adjust a value, for example a page index past the last page. The callback then receives the adjusted value.

`grouping`, `pivot`, `pagination` and `columnState` are partial. A field you leave out is not controlled. `grouping` controls `columns` and `defaultExpanded`, and also `groupOrder`, `groupComparator`, `groupFilter`, `groupFilterFn`, `hideSingleRowGroups` and `allowUnbalancedGroups` when it lists them. The callback reports only `columns` and `defaultExpanded`, but with the callback these other fields are held to the prop too. Set one to `undefined` to clear it. A function is called as it is now, so an inline one is not stale, but swapping it does not sort again by itself. The `treeData` prop follows its value after mount in the same way. Use `expandedGroups` for the open and closed state of groups, and the `expandedGroups` inside `grouping` is ignored once that slice is controlled. `columnWidths` controls the widths you list. Pass the callback value straight back to control everything.

`CobaltCellAddress` is `{ rowId: RowId; colKey: ColumnKey }`. `CobaltCellRange` is `{ start: CobaltCellAddress; end: CobaltCellAddress }`. Cells are named by id and key, not by index, so a selection stays on its cells when the rows are sorted or filtered. A cell whose row or column is not shown cannot be selected, so the grid clears it. Setting `activeCell` also sets `cellSelection` to that one cell, so when you control both, update both from their callbacks.

`CobaltColumnState` is `{ columnOrder: ColumnKey[]; columnWidths: Record<ColumnKey, number>; hiddenColumns: ColumnKey[]; pinnedColumns: Record<ColumnKey, 'left' | 'right' | null> }`. `CobaltGroupingChange` and `CobaltGridControlledProps` are exported too.

```tsx
const [sort, setSort] = useState<SortModelItem[]>([]);
<CobaltGrid rows={rows} columns={columns} sortModel={sort} onSortModelChange={setSort} />
```

The hook behind this is `useControlledGridState(engine, props)`. The component calls it for you. Changing a controlled filter or search resets the page to the first page in the engine, as it always has. If `pagination` is uncontrolled, that reset applies.

## Column definitions

`CobaltGridColumn<T>` is `ColumnDef<T>` plus three React hooks. `ColumnDef` lives in core and is the type the engine uses.

### ColumnDef

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `key` | `string` | required | Unique column id. Used in sort, filter, pin and width state. |
| `title` | `string` | required | Header text. Also the default tooltip. |
| `field` | `(keyof T & string) \| (string & {})` | `key` | Property read from the row data. Supports dot paths (`address.city`) and bracket array indices (`albums[0].title`, `matrix[1][2]`) for reading and writing. |
| `dataType` | `CellDataType` | text behaviour | Selects the renderer, editor, filter type and formatting. See [column data types](GETTING_STARTED.md#column-data-types) and [Date and time, big integer and object columns](#date-and-time-big-integer-and-object-columns). |
| `width` | `number` | `150` | Starting width in px. |
| `minWidth` | `number` | `60` for flex, `48` for resize | Lower bound. |
| `maxWidth` | `number` | no limit for flex, `1200` for resize | Upper bound. |
| `flex` | `number` | none | Share of spare viewport width. Ignored once the user has resized the column. |
| `pinned` | `'left' \| 'right' \| null` | `null` | Initial pin. Engine state in `pinnedColumns` overrides it. |
| `hidden` | `boolean` | `false` | Initially hidden. |
| `sortable` | `boolean` | `true` | Set `false` to disable header and menu sorting. The engine itself does not check it. |
| `filterable` | `boolean` | `true` | Set `false` to remove the floating filter and menu filter. Sparkline columns never show filters. |
| `editable` | `boolean \| ((row: GridRow<T>) => boolean)` | `false` | Allows editing, paste, fill and clear. Not honoured for `boolean` through the editor: boolean cells toggle with a click or Space. |
| `resizable` | `boolean` | `true` | Shows the resize handle. |
| `reorderable` | `boolean` | `true` | Makes the header draggable. |
| `align` | `'left' \| 'center' \| 'right'` | right for number, currency and percent; centre for boolean; else left | Cell and header alignment. |
| `groupHeader` | `string \| string[]` | none | Columns that share a value form a band above the header. A band with more than one column can be collapsed, which hides all but its first column. An array is a path from the outermost group to the innermost, such as `['Sales', 'Q1']`, and gives one row of bands for each level. A column with a shorter path has an empty cell on the rows it lacks. Groups at each level collapse on their own. A group with the same name under two parents is two groups. See [Nested column groups](#nested-column-groups). |
| `type` | `string \| string[]` | none | Names of the grid's `columnTypes` that this column starts from. |
| `sortCycle` | `Array<SortDirection \| null>` | grid's `sortCycle` | The sort order of this column's header click, as for the grid prop. |
| `actions` | `(row: GridRow<T>) => RowAction<T>[]` | none | For `dataType: 'actions'`. The buttons and menu entries of one row. See [Row actions](#row-actions). |
| `valueGetter` | `(row: GridRow<T>, context?) => unknown` | none | Computed value. Used for display, sorting, filtering, search, grouping and export. |
| `cacheValue` | `boolean` | `false` | Keeps what `valueGetter` gives for each row until that row changes. See [Keeping computed values](#keeping-computed-values). |
| `valueSetter` | `(row: GridRow<T>, value: unknown, context?) => T` | writes `field ?? key` | Returns the new row data after an edit. |
| `onEditCascade` | `(params: EditCascadeParams<T>) => EditCascadeChange[] \| void` | none | One edit that changes other cells. Called after an edit of this column's cell is checked, with `{ row, column, before, after, context }`. Return the other cells to change as `{ rowId?, colKey, value }`, where `rowId` is the edited row when left out. They are written with the edit as one undo step and one `onCellValueChanged`. Each goes through `onBeforeCellChange` with source `'cascade'` and the `invalidEdits` check. If one is refused or invalid, the whole edit is: nothing is written, and `invalidEdits="block"` keeps the editor open with the message. Runs for the cell editor, the formula bar, toggles, `commitCellEdit` and row edits. It does not run for paste, fill, clear, `applyEdits` or the cells it changes itself. The cells need not be `editable`. A callback that throws changes nothing extra. With `onCellEditRequest` the app is asked for the edit, then again with source `'cascade'`. |
| `spreadGroupEdit` | `'proportional' \| 'even'` | none | Lets a user edit this column's total on a group row and spreads the new total over the rows in the group, however deep, as one undo step. `'proportional'` keeps each row's share of the old total, and splits evenly when the old total is zero or a row is negative. `'even'` gives each row the same amount. Needs `aggFunc: 'sum'` or `'avg'`, and `editable: true` on the column. With `'avg'` the rows are spread so that their average becomes the new value, and a row with a blank cell is left out of the average and not written. A `'count'` total cannot be edited. A tree parent can be edited too, when the tree has `aggregate` on: its leaf descendants take the spread. Rows the user cannot edit keep their value and the others take what is left. Numbers keep as many decimal places as the old values and the new total, or `editDecimals`, and the last row takes the rounding so the parts add up. Every row goes through `onBeforeCellChange` with source `'spread'` and the `invalidEdits` check. If one is refused or invalid, nothing is written. Double click, F2 or Enter on the cell opens the editor. Not used in `editMode="row"` or on totals rows, which cannot be edited. |
| `valueFormatter` | `(value: unknown, row: GridRow<T>, column: ColumnDef<T>, context?) => string` | by `dataType` | Display text. Also used by formatted CSV, Markdown, HTML and PDF export. |
| `comparator` | `(a, b, rowA, rowB, context?) => number` | built-in | Custom sort. Blank values are placed before the comparator is called. |
| `sortType` | `SortTypeName` | `'natural'` | A named way to sort: `'natural'`, `'caseInsensitive'`, `'alphanumeric'`, or a name from the grid's `sortTypes`. An unknown name sorts as `'natural'`. Ignored when `comparator` is set. See [Sort types and the step after sorting](#sort-types-and-the-step-after-sorting). |
| `sortByAbs` | `boolean` | `false` | Sorts numbers by absolute value, so `-5` comes after `3`. The sign does not break ties between equal sizes, so row order decides. Ignored when `comparator` is set. Blank values are placed as usual. |
| `sortCollation` | `SortCollationOptions` | none | Per-column `Intl.Collator` options for text sorting (`sensitivity`, `caseFirst`, `ignorePunctuation`, `numeric`). Ignored when `comparator` is set. |
| `formulas` | `boolean` | `true` | Set `false` to treat `=...` values in this column as literal text even when `enableFormulas` is on. Use `defaultColumn: { formulas: false }` with `formulas: true` on chosen columns to opt in per column. |
| `aggFunc` | `AggregationFnName \| CustomAggregationFn<T>` | none | Aggregate shown on group rows. Pivot value columns carry their own `aggFunc`. |
| `groupBy` | `'year' \| 'quarter' \| 'month' \| ((value: unknown, row: GridRow<T>) => unknown)` | none | What rows are grouped by when this column is a grouping column, in place of the cell value. The three names read a date cell and group by `2024`, `2024 Q1` or `2024-03`. A function gets the cell value and the row and returns the value to group by. `null` and `undefined`, and a cell that is not a date for the three names, fall in the blank group. The group key is built from the value returned, as `when=2024-03`. Groups appear in the order the rows hold, so sort the column for time order. Not used by pivot or server-side groups. |
| `pivotable` | `boolean` | `true` | `false` keeps the column out of the pivot panel, and out of the lists of a layout given to `setPivotLayout` or `loadPivotLayout`. `engine.setPivot` does not check it. See [Pivot tables](#pivot-tables). |
| `totalAs` | `'percentOfTotal' \| 'percentOfParent'` | none | With `aggFunc`, shows the total of a group, and of a group totals row, as text in percent of a whole, such as `25%`: `'percentOfTotal'` of the same aggregate over every filtered row, `'percentOfParent'` of the group it sits in, which is the whole for the top level. The text is formatted with the column's `locale` and `decimals` (one decimal by default). A group whose whole is zero or not a number shows `null`. Row groups only, not tree, pivot or server-side groups. The grand total row keeps its own value. |
| `options` | `SelectOption[]` | none | Choices for `select` and `badge`. |
| `currency` | `string` | grid's `currency`, then `'USD'` | ISO currency code for `currency`. |
| `locale` | `string` | grid's `locale` | BCP 47 locale for this column's numbers and dates, such as `'en-IE'`. Numbers typed and pasted are read the same way. |
| `decimals` | `number` | `2` currency, `1` percent, none for number | Fraction digits. |
| `sparkline` | `SparklineConfig` | line chart | Options for `sparkline`. |
| `validators` | `CellValidator<T>[]` | none | Checked after each committed edit. See below. |
| `valueParser` | `(text: string, row: GridRow<T>, column: ColumnDef<T>, context?) => unknown` | none | Turns typed, formula bar and pasted text into a value, before the built-in parsing. See [Editing events and checks](#editing-events-and-checks). |
| `searchable` | `boolean` | `false` | With `options`, the editor is a drop-down you can type in to narrow the list. See [Searchable drop-down](#searchable-drop-down). |
| `loadOptions` | `(query: string, row: GridRow<T>) => Promise<SelectOption[]>` | none | Fetches the options of a searchable drop-down as the user types. Replaces the list from `options`. |
| `colSpan` | `(row: GridRow<T>, rowIndex: number) => number` | none | Columns this cell spans. Clipped at the grid edge and never over a group or detail row. |
| `rowSpan` | `(row: GridRow<T>, rowIndex: number) => number` | none | Rows this cell spans. Same clipping. |
| `cellClass` | `string \| ((value: unknown, row: GridRow<T>) => string)` | none | Extra class on the cell. |
| `cellStyle` | `(value: unknown, row: GridRow<T>) => Record<string, string \| number> \| undefined` | none | Inline style for the cell. Width and position set by the grid win. An XLSX export writes the parts a spreadsheet can show. See [XLSX cell styles](#xlsx-cell-styles). |
| `exportable` | `boolean` | `true` | Set `false` to leave the column out of every export, `exportAs` with a `columns` list and Copy as Markdown. |
| `lockPosition` | `boolean` | `false` | Keeps the column where it is. A person cannot drag or key it elsewhere, and cannot make a move that shifts it. `engine.moveColumn` still moves it. |
| `lockPinned` | `boolean` | `false` | Keeps the column pinned or unpinned as it is. The pin entries leave its menu, and a move cannot take it into another pinned zone. `engine.setColumnPinned` still works. |
| `lockVisible` | `boolean` | `false` | Keeps the column shown or hidden as it is. Hide is disabled in its menu and its checkbox in the columns panel is disabled. `engine.setColumnHidden` still works. |
| `pinnable` | `boolean` | `true` | Set `false` to take the pin entries out of the column's menu. Same effect as `lockPinned` on the menu. |
| `hideable` | `boolean` | `true` | Set `false` to disable Hide in the column's menu and its checkbox in the columns panel. Same effect as `lockVisible`. |
| `groupable` | `boolean` | `true` | Set `false` to take Group by out of the column's menu, and to refuse a drop on the group panel. `engine.setGrouping` still groups by it. |
| `pasteable` | `boolean` | `true` | Set `false` to skip the column when pasting. Its cells keep their values and count in `skipped`. |
| `fillable` | `boolean` | `true` | Set `false` to skip the column when filling with the fill handle or the keyboard. |
| `columnGroupShow` | `'open' \| 'closed'` | none | With `groupHeader`: show the column only while its innermost group is open, or only while it is collapsed. Columns of that group with neither setting always show. A group with any such column does not keep its first column when it collapses, so leave at least one column that always shows. A `'closed'` column starts hidden, as groups start open. It uses the same hidden state as the columns panel. |
| `tooltip` | `(value: unknown, row: GridRow<T>) => string \| undefined` | none | Native `title` text for the cell. A validation message takes priority. |
| `headerClass` | `string \| ((params: HeaderParams<T>) => string \| undefined)` | none | Extra class on the header cell. A function gets `{ column, context }`. |
| `headerStyle` | `Record<string, string \| number> \| ((params: HeaderParams<T>) => Record<string, string \| number> \| undefined)` | none | Inline style on the header cell. The grid's own width and position win over it. |
| `headerValueGetter` | `(params: HeaderParams<T>) => string` | none | Works out the header text in place of `title`. The result is the column's title in the header, menus, aria labels and exports. It runs again when `context` or the columns change. A title the user typed with `renameable` wins over it. |
| `headerTooltip` | `string \| ((params: HeaderParams<T>) => string \| undefined)` | none | The tooltip of the header cell, in place of `description`. A function gets `{ column, context }`. |
| `description` | `string` | none | Header `title` text. Falls back to `title`. |
| `renameable` | `boolean` | `false` | Lets the user rename the column: double click its header, or choose Rename column in its menu. See [Renaming columns](#renaming-columns). |
| `responsive` | `ColumnResponsive` | none | Lets the column give way when the grid is narrow: `{ minWidth?, hide?, priority? }`. See [Responsive columns](#responsive-columns). The element reads it too: see Responsive columns under [Header and column features](#header-and-column-features). |
| `headerSummary` | `ColumnFooter<T>` | none | A value worked out over the rows that pass the filters and shown under the title in the header. It takes the settings of `footer`. See [Column footers](#column-footers). |
| `valueLabels` | `Record<string, string> \| ((value: unknown) => string \| undefined)` | none | Names for the codes in the column. Cells, the set filter, copy, find and the grid's exports show the label, and a code with no label shows as it is. `valueFormatter` still wins. Sorting, filtering and the stored value keep using the codes. |
| `exportLabels` | `boolean` | `true` | With `valueLabels`: set `false` to write the codes, not the labels, in exports. |
| `flashOnChange` | `boolean` | `false` | Flash the cell when its value changes. Green when the number rises or stays level, red when it falls. 0.9 s. A cell flashes at most three times a second. See [Flash limits](#flash-limits). |
| `wrapText` | `boolean` | `false` | Wrap long text onto several lines. The row keeps its height and clips the overflow, unless the column also takes part in automatic height. |
| `headerCheckAll` | `boolean` | `false` | A check-all box in the header of a `boolean` column. It sets every editable cell of the filtered rows, on every page, and skips read-only cells. It asks `onBeforeAction` with `checkAll`, then goes through `onBeforeCellChange` with the source `toggle`, and is one undo step. With `holdEdits` the cells are held, and with `onCellEditRequest` the app gets one request and the data is left alone. It shows `aria-checked="mixed"` when some editable cells are checked. It is off when no cell can be edited. |
| `copyButton` | `boolean` | `false` | A small button in each cell that copies the cell. It shows when the pointer is over the cell or the cell is active. It uses the same text as a copy of that one cell, so `onBeforeCopy` can stop it and `processCopyValue` changes it. The name is `copyCell` from `localeText`. |
| `autoHeight` | `boolean` | none | Size each row to fit this column. Implies `wrapText` unless `wrapText` is `false`. Overrides the grid option. |
| `filterType` | `'text' \| 'number' \| 'date' \| 'set' \| 'bigint'` | from `dataType` | Which filter UI to offer. `'bigint'` compares exact whole numbers beyond `Number.MAX_SAFE_INTEGER`. |
| `isBlank` | `IsBlankFn` | grid's `isBlank` | Column-level predicate deciding which values count as blank for filtering and facets. |
| `filterOperators` | `Array<FilterOperator \| CustomFilterOperator>` | the usual list for the type | The conditions the filter menu offers. A built-in name keeps that condition, in this order. An object `{ key, label, test(value, filterValue, row), valueless? }` adds your own. `label` is not translated. See [Own conditions and filter components](#own-conditions-and-filter-components). |
| `filterComponent` | `(params: FilterComponentParams) => ReactNode` | none | React only. Your own filter tab for the column. It gets `{ column, value, onChange, close }`. `onChange(undefined)`, `null` or `''` clears the filter. It stores its value under the operator `custom`, and `filterTest` decides which rows pass. |
| `floatingFilterComponent` | `(props: FloatingFilterComponentParams) => ReactNode` | none | React only. The element has `renderFloatingFilter`, for every column. Your own control for this column's cell in the floating filter row, in place of the box. It is rendered as a component, so hooks work in it. It gets `{ column, filter, filters, setFilter }`. `setFilter(filter)` replaces the column's filter, and `setFilter(null)` clears it. `colKey` is filled in for you. It shows only with `showFloatingFilters`. |
| `filterTest` | `(value, filterValue, row, context?) => boolean` | none | The test for a `filterComponent` filter. Without it, that filter matches every row and `getFilterProblems` reports an unknown operator. |
| `filterParams` | `FilterParams` | none | Settings for this column's filter: match rules, allowed characters, date limits, buttons, named date ranges, another control, your own value list and counts. See [Filter settings and search](#filter-settings-and-search). |
| `suppressMenu` | `boolean` | `false` | Hides the menu button and the header right-click menu. |
| `footer` | `string \| ColumnFooter<T>` | none | A cell under the column in a band that stays at the bottom. A string is a fixed label. See [Column footers](#column-footers). |
| `meta` | `Record<string, unknown>` | none | Your own notes on the column. The grid never reads them, and every callback that gets the column gets them. |
| `content` | `CellContent<T>` | none | Settings for the `link`, `image`, `avatar`, `button` and `masked` types. See [Tags, links, pictures and more](#tags-links-pictures-and-more). |
| `expression` | `string` | none | Makes the column calculated, from other columns, such as `{price} * {qty}`. It is not editable. A `valueGetter` of your own wins. See [Calculated columns](#calculated-columns). |
| `cellClassRules` | `Record<string, string \| ((value, row, context?) => boolean)>` | none | Class names that apply to a cell when a test passes, such as `{ low: '{stock} < 5' }`. A string is an expression and a function gets the value and the row. Added to what `cellClass` gives. See [Short expressions in column settings](#short-expressions-in-column-settings). |
| `editableWhen` | `string` | none | An expression that must be true for a cell to be editable, such as `{status} <> "locked"`. It adds to `editable`. See [Short expressions in column settings](#short-expressions-in-column-settings). |

### Row class and style

`getRowClass(row)` and `getRowStyle(row)` run for body, group and pinned rows. The class is added to the row after the grid's own classes. The style is applied under the grid's own `top`, `height` and `width`, so a style cannot move a row.

```tsx
<CobaltGrid
  getRowClass={(row) => (row.data?.overdue ? 'is-overdue' : undefined)}
  getRowStyle={(row) => (row.kind === 'group' ? { fontWeight: 700 } : undefined)}
/>
```

A row is drawn again only when its class, or the content of its style, changes. A callback that returns a new object each time, with the same content, costs a comparison and no redraw. The callbacks run for the rows in view on each render of the grid, so keep them cheap. Group rows have no `data`. Check `row.kind`.

### Dragging rows

`enableRowDrag` adds a handle column. By default one row is dragged by its handle and dropped on another row, which moves it to that row's place. These props change that. Using none of them keeps the default.

- `rowDragMultiple`: dragging a selected row drags every selected row. They land together, in their grid order. The pointer then picks the edge: a line shows whether they land before or after the row under it.
- `rowDragEntireRow`: any part of the row is the handle. Mouse drags then start a row drag, so selecting a range with the mouse is off. Keyboard and touch selection still work. To drop the handle column as well, set `rowDragColumn={{ width: 0 }}`. A press on a row that becomes a drag does not fire `onRowClicked`.
- `rowDragInto`: drops on groups and tree parents change the rows' data. In a grouped grid every row and group header is a target, and the edits are the grouped cells. In a tree, the parent field must be a column (it may be hidden) and `getDataPath` trees cannot be dropped into. The edits are cell edits: they go through `onBeforeCellChange` with source `'rowEdit'`, are one undo step, and are refused whole if any is refused. The position is `'inside'`.
- `canRowDrop` and `isRowLocked`: rules. A locked row cannot be dragged, moved by key or dropped on. Other rows can still pass it.
- Alt + Shift + Up and Down move the active row, or every selected row with `rowDragMultiple`, one place in the shown order. A locked row is stepped over. The move is announced. This is the keyboard way to move rows.
- By touch, drag the row handle, or hold a row and drag with `rowDragEntireRow`. With `rowDragMultiple` a held or dragged selected row carries every selected row. See [Touch and pen](#touch-and-pen).
- `rowDragGroup`: grids with the same name swap rows. Drag from one grid and drop on the other. The rows move, or copy with `rowDragMode="copy"` or Ctrl (Option on a Mac) held. The target adds copies of the rows with the same data, and the source removes its rows when the drag ends. They are two edits in two grids, so each grid has its own undo step. Use `onRowsReceived` to change or refuse the rows. The receiving grid asks its own `canRowDrop`, and refuses a drop on a locked, detail or total row. With `rowDragInto` it also takes a drop on a group row, or on the middle of a tree row, but only when `onRowsReceived` is set: it is called with `position: 'inside'` and `targetRowId` of the group or parent, `canRowDrop` is asked with `'inside'` and is the place to refuse a target that takes no children, and the grid makes no cell edits for the dropped rows. Return the rows with the group or parent field set to add them, and the source removes its copies when the drag ends. Return an empty array when you have handled the drop yourself: the grid adds nothing and the source removes nothing, so your code moves and removes the data. Returning nothing refuses an inside drop. Without `rowDragInto`, or without `onRowsReceived`, such a drop is refused. A drop below the last row adds the rows at the end. A grid fed by a server refuses drops, and its rows can only be copied out.
- `onRowsDragEnd`: for dropping rows outside any grid. The drag also carries `text/plain`, the ids one per line, which another page element can read in its own `drop` handler. Row data is not put in the drag data.

Every drag or key move is one undo step and fires `onRowsChanged` with source `'drag'` or `'key'`. Moving rows with `engine.moveRows` does the same without the pointer. The order is the stored order, so while a sort is active the shown order does not change. Rows from a server cannot be moved. A move of 200,000 rows takes well under a second. Undoing or redoing a move of more than one row fires one `onRowsChanged` event with every step in `moved`, not one event for each row.

```ts
interface RowDropParams<T> { rows: GridRow<T>[]; rowIds: RowId[]; targetRowId: RowId; position: RowDropPosition | 'inside' }
interface RowsMovedParams { rowIds: RowId[]; targetRowId: RowId; position: RowDropPosition | 'inside' }
interface RowsReceivedParams<T> { rows: GridRow<T>[]; sourceGridId: string; mode: 'move' | 'copy'; targetRowId: RowId | null; position: RowDropPosition | 'inside' }
interface RowsDragEndParams<T> { rows: GridRow<T>[]; dropEffect: 'none' | 'copy' | 'move' | 'link'; target: Element | null }
```

`CobaltGridRowDragProps<T>` is the interface that holds these props.

### Row density

`density` scales the row height: compact is 75%, comfortable 125%. It applies to `rowHeight`, the theme height and `defaultRowHeight`. A row with its own `height`, a `getRowHeight` answer, or a height a user set keeps it. `CobaltGridDensityProps` holds these props.

### Detail rows

`masterDetail` turns on the expand arrow in the first column and the detail panel under an open row. Besides `enabled`, `detailHeight` and `isRowMaster`, three settings change how the panels size and open. They are read when the grid is made, like the rest of `masterDetail`.

- `autoDetailHeight`: each panel is measured and the row takes the height of its content, at least 24 px. It follows the content as it changes. `detailHeight` is the height until the first measure. Needs layout, so it does nothing on the server.
- `getDetailHeight(row)`: a height for one master row, used before `detailHeight`. A measured height wins over both.
- `singleOpen`: opening one detail row closes the others.

`expandedDetailRows` sets which rows are open. Without it the grid keeps the list itself. With only the list, it is applied on mount and again when it changes. With `onExpandedDetailRowsChange` too, the list is controlled. `CobaltGridDetailRowProps` holds these props.

#### Detail grids

`detailGrid` draws a grid in the detail panel of every master row, with its own columns, and turns master-detail on. `renderDetailRow` wins when both are given. A `DetailGridConfig` is `{ columns, getRows, detailGrid?, gridProps? }`.

- `columns`: the columns of the detail grid.
- `getRows(master)`: the rows for a master row. It gets the master row as a `GridRow`, and may return a promise. The detail grid shows its loading state until it settles, and stays empty when it rejects. It is called once for each open master row. A panel that scrolls out of the window and back keeps its rows and its own sort and filters, and closing the master row drops them, so the next open calls it again.
- `detailGrid`: the config of the next level. Every row of the detail grid then has an expand arrow, and the levels nest as deep as you write them. Limit the rows that open with `gridProps.masterDetail.isRowMaster`.
- `gridProps`: other props for the detail grid, such as `rowHeight`, `theme`, `enableRowSelection` or `masterDetail` (for the `detailHeight` of the next level, or its `isRowMaster`).

The height of a panel is the grid's `masterDetail.detailHeight` (default 220), or `autoDetailHeight`, as for any detail row.

```tsx
<CobaltGrid
  rows={customers}
  columns={customerColumns}
  detailGrid={{
    columns: orderColumns,
    getRows: (customer) => fetchOrders(customer.id),
    detailGrid: { columns: lineColumns, getRows: (order) => order.data.lines },
  }}
/>
```

The code of the detail grid loads when the first panel opens. The element takes `detailGrid` in `rowOptions`, with a `<cobalt-grid>` in each panel. See [Row options](#row-options).

### Pinning rows

Pinned rows from `pinnedTopRows` and `pinnedBottomRows` are set in code. These props and methods pin rows of the data. A pinned row stays in `rawRows` and `processedRows`, and so in exports, counts and select all. It leaves `visibleRows` and shows in the pinned zone, after the rows from the options, in the order it was pinned. In the zone it is read-only, and sort and filter do not move it. Pinning reaches the pinned zone only: a grouped grid still counts the row in its group, and paging counts it in its page. For a keyboard route, select rows with Space and set `pinSelectedRows`, or open the row menu with Shift + F10. `CobaltGridRowPinningProps` holds these props.

### Frozen rows and row captions

`frozenRows` keeps the first rows of the grid in view while the rest scroll under them, as freezing rows does in a spreadsheet. The rows stay in the body, so they are selected, edited, sorted, filtered and undone like any row, and they keep their place in `A1` references. This is different from [pinned rows](#pinning-rows), which leave the body and are read-only. A frozen row is one of the first rows in the shown order, so a sort or filter changes which rows are frozen. Keyboard moves and `api.scrollToRow` leave a row below the frozen rows, never under them. Default 0.

`rowCaption(row)` draws a line of text above or below each row that returns something. It is part of the row, so it moves, selects and scrolls with it, and it is not a [detail row](#detail-rows): there is nothing to open. `rowCaptionPosition` is `'above'` or `'below'` (default `'below'`). `rowCaptionHeight` is the height of the line in pixels (default 20), added to the height of a row that has a caption. Whether a row has a caption is read when the row is measured, so a caption that appears later needs the rows measured again, for example by changing `rows`. Group, total and detail rows have no caption.

#### Sticky group rows and totals

`stickyGroupRows` keeps the group rows you are inside at the top of a grouped grid. Scroll through the children of a group and its row stays under the header, with the rows of the groups it sits in above it, outermost first. They stack under any frozen rows. A group row that is next in view is not copied. `stickyGroupTotals` does the same at the foot for the totals rows of `groupTotals: 'bottom'`, innermost above outermost, and a totals row leaves the foot when its own row comes into view.

The held rows are copies drawn for the eye. They are hidden from assistive tech, and open and close their group when clicked. Keyboard moves and `api.scrollToRow` leave a row clear of them. The stack changes at group edges without the next group pushing the old one out. Only client-side grouping is covered, not tree data, pivots or server-side groups. The element takes both in `rowOptions`. The code loads with the first grid that sets one of the props.

#### Animated moves

`animateRows` slides rows to their new place after a change of order: a sort, a filter, a group opening or closing, a row move or a live update. `animateColumns` does the same for columns that are moved, shown or hidden. Each is a short animation from the old place to the new, run with the Web Animations API on the rows and cells in view, so it works on the same elements the grid already draws. `animationDuration` sets the length, default 200 ms, and 0 turns the moves off.

Scrolling does no work for it, and only drawn rows and cells move: a row that comes into view from outside is not animated, and at most 800 elements move at once. Nothing moves for a user who prefers reduced motion (`prefers-reduced-motion: reduce`), or in a browser without `Element.animate`. Changing a column's width does not animate, and pinned columns stay put. The element takes them in `rowOptions`. The code loads with the first grid that sets one of the props.

#### Dragging cells out and dropping data on cells

`enableCellDragOut` lets the selected range leave the grid by a native drag. Press on a cell of a range of two or more cells and drag. To drag one selected cell, hold Alt (Option on a Mac). A click that does not drag still selects the cell, as it did. The drop target gets three formats: `text/plain` and `text/tab-separated-values`, both from the same text that Copy makes, and `text/html` as a table of that text, without cell styles. `onBeforeCopy` can refuse it, and then no drag starts. The drag copies and never removes cells. Dropped on a cell of a grid that has `enableCellDrop`, even this one, it pastes.

`enableCellDrop` pastes what is dropped on a cell, starting at that cell, by the same code as a paste. `onBeforePaste`, `processPasteValue`, column types and validation, `onPasteResult`, the paste notice and undo all apply, and a read-only grid refuses. The text is the dropped `text/plain`. Without it, it is the first table in the dropped `text/html`, and without that, the text of the first dropped file when it is `text/*` or ends in `.csv`, `.tsv` or `.txt` and is under 5 MB. The cell under the pointer has the class `cg-drop-cell`. A drag of rows from `enableRowDrag` is left alone, and a file goes to `fileImport` when that is set.

The element takes both in `rowOptions`. Their code loads with the first grid that sets one.

`CobaltGridRowExtrasProps<T>` holds `frozenRows`, `animateRows`, `animateColumns`, `animationDuration`, `enableCellDragOut`, `enableCellDrop`, `stickyGroupRows`, `stickyGroupTotals`, `rowCaption`, `rowCaptionPosition`, `rowCaptionHeight` and the props of the next two sections.

### Load more, draft rows and the ends of the grid

`onLoadMore` is called when the rows run low, so you can add more. It fires once for each row count, when the last row in view is within `loadMoreThreshold` rows of the end (default 10). Return a promise to show the loading state. `hasMoreRows` set to `false` stops it. `loadMoreButton` shows a Load more button under the last row in place of loading on scroll. It works with plain rows, and is ignored for server-side rows, which load in blocks.

`draftRow` (`'top'` or `'bottom'`) draws an inline row for a new record, pinned under the header or above the footer. Each editable column has a text box. Press Enter in a box, or the add button, to add the row. The text is read as pasted text is, so a number column takes `1,200` as a number. A column validator, or text a number or date column cannot read, refuses the row and shows the message, and the typed text stays. Escape clears the draft. The row is added with `engine.addRow`, so it is one undo step, goes through a server's `addRows` and fires `onRowsChanged`. An empty draft adds nothing. `draftRowDefaults` gives values every new record starts with. `onDraftRowCommit(record)` runs before the row is added: return `false` to refuse it, or a record to add that one instead. The draft row is left out of a read-only grid, and of a server-side grid whose data source has no `addRows`. `draftRow` can be an object, `{ position, commit }`. With `commit: 'onLeave'` the draft becomes a real row as soon as focus leaves the row with something typed, with no Enter: the column validators and `onDraftRowCommit` apply as for Enter, it is one undo step, and an empty draft adds nothing. Moving between the boxes of the row, or to its add button, is not leaving. When a value does not pass, the message shows, the typed text stays and focus is not pulled back. The default `commit` is `'enter'`.

`indexBar` draws a vertical bar of the letters A to Z, and `#` for anything else, at the edge of the grid. Pressing a letter, or dragging over the bar, scrolls to the first row whose value starts with it. A letter with no rows jumps to the next letter that has some. `true` reads the sorted column, or the first column when none is sorted. A string is a column key. It reads the shown values as text, and expects the rows to be sorted by that column.

`onAddColumn` draws a `+` button at the end of the header and calls it when pressed. Adding the column is up to you, for example with `engine.setColumns`. `endPanel` is a panel past the last column, below the header. It scrolls sideways with the columns, and `endPanelWidth` is its width in pixels (default 240). `overscrollX` and `overscrollY` are space in pixels to scroll past the last column and the last row (default 0).

### Cutting, pasting and stepping rows

`enableRowActions` adds row entries to the cell menu and the keys that step a row. It does not need `enableRowDrag`, and loads with the same code.

- Cut rows: copies the selected rows, or the row the menu opened on, as text and removes them. The rows are removed only once the clipboard holds them. One undo step.
- Paste rows above and Paste rows below: read the clipboard text as one new row for each line, with the cells going into the visible columns from the first, and insert them next to the row. They are read as a paste reads them. They are one undo step, with the label Paste. Unlike a cell paste, they are not checked by column validators or `onBeforeCellChange`.
- Move row up and Move row down, with Alt + Shift + Up and Down for the active row. They change the stored order, so they are off while a sort or a group hides it, and for server-side rows. One undo step each.

Copying rows is the existing Copy selected rows entry. The entries are left out of a read-only grid. `contextMenuItems` sees them under the keys `cutRows`, `pasteRowsAbove`, `pasteRowsBelow`, `moveRowUp` and `moveRowDown`.

### Resizing rows

`enableRowResize` lets users set a row's height by dragging its bottom edge. The grip sits over the leading columns and shows a row-resize cursor. While dragging, the row follows the pointer. The rows below move when it is released, so a long list stays smooth. `engine.setRowHeight` does the same from code. `CobaltGridRowResizeProps` holds these props.

### Row selection

Three props decide how rows are selected. They combine freely.

- `enableRowSelection` adds the checkbox column.
- `selectRowOnClick` selects a row when you click it. Use it alone for selection with no checkbox column.
- `selectionMode: 'single'` keeps one row. Selecting another replaces it. Shift has no range, and the select-all box is left out. Ctrl or Cmd with a click on the selected row clears it.

In multiple mode a click selects that row alone, Shift with a click selects the range from the last row clicked or toggled, and Ctrl or Cmd with a click toggles one row. Space toggles the active row, and Shift with Space adds the range, as with the checkbox. Selected rows carry `aria-selected`, and `onSelectedRowIdsChange` and `selectedRowIds` follow.

`groupSelectsChildren` puts a checkbox on group rows and tree parents. It selects the rows under the group, found from the filtered rows, so a collapsed group counts too. A group with no selectable row reads as none.

`selectAllScope` sets what the select-all box covers. The box shows as checked when every selectable row in that scope is selected. With a server-side source, give the data source `getRowIds` to cover rows that are not loaded.

`isRowSelectable(row)` returns `false` for a row that must not be selected. The row's checkbox is disabled, and the row is skipped by a click, a Shift range, Space, the select-all box, `engine.toggleRowSelection`, `engine.selectAllRows` and `engine.setSelectedRowIds`. Taking a row out of the selection is always allowed. Group and detail rows are never selectable. The select-all box counts the rows the function allows, and is worked out again when the function changes or rows change, so define it with `useCallback` on a large set.

### Row numbers

`rowNumbers` adds a pinned column at the start edge, after the drag handle and checkbox columns. In a right-to-left grid it is on the right. It also appears, blank, in the band, floating filter and pinned rows, so every row lines up.

- Numbers count records in view order, from 1, so a sort or filter renumbers them. They continue across pages: the first row of page 2 with a page size of 10 is 11. Group and detail rows have no number.
- The cells have `role="rowheader"`. The corner cell in the header is a button named by `rowNumbersCorner`.
- Click a number to select every cell in that row. Drag down or up over numbers to select several rows, Shift with a click extends from the active row, and Ctrl or Cmd adds another range. The corner selects all cells. Shift with Space selects the active row's cells when `enableRowSelection` and `selectRowOnClick` are both off.
- The numbers are not a column, so they are left out of copies and of every export.
- The width is 48 px, wider when the count needs more digits. `{ width }` fixes it.

### Row height and spacing

`getRowHeight(row)` gives a row its height in pixels. Return `undefined` for the default. The order is: the row's own `height`, then `getRowHeight`, then a height measured by [automatic row height](#automatic-row-height), then `rowHeight`. A row `getRowHeight` sizes is not measured. Answers that are not a positive number are ignored. The function is read when rows change and when the function itself changes. If it only answers differently, give it a new identity. A function made again on every render is harmless: it is asked once per render and the grid redraws only if a height changed. The rows in the pinned areas use it as well. Set the height with this prop and not with `row.height` when it follows your own state.

`rowSpacing` leaves a gap of that many pixels under every row. The gap counts in scrolling, in keyboard paging and in the virtualiser, so scroll positions stay exact. A row's drawn height is its height without the gap. Pinned rows have no gap.

With neither prop, rows are the uniform height and the virtualiser keeps its constant-time path. With `getRowHeight`, the engine asks for every row when rows change, which is linear in the number of rows. Changing either prop keeps the row at the top of the view where it is, and it works with scaled scrolling on very tall grids and with a zoomed sheet.

### Automatic grid height

`height="auto"` makes the grid as tall as its toolbar, header, rows and status bar, so a short list takes little room and the page flows on after it. `minHeight` and `maxHeight` hold it in range, as pixels or any CSS length. Past `maxHeight` the grid scrolls, and only the rows in view are drawn, as with a fixed height.

Without a number of pixels in `maxHeight`, the grid stops growing at the height of its first 100 rows. This cap means a set of 200,000 rows never draws all at once. A grid with an empty set keeps the height of three rows, so its message has room. Set `maxHeight` to a pixel number to choose where it stops, or a CSS length such as `'70vh'`.

### Page scroll

`pageScroll` lets the page scroll the grid, in place of the grid scrolling inside a box. The grid is as tall as all its rows, and the header stays under the top of the window as the page moves. Only the rows in the window are drawn, so a long list stays quick. `height` is ignored, and `minHeight` and `maxHeight` are not.

```tsx
<CobaltGrid rows={rows} columns={columns} pageScroll />
```

- The scroll bar of the window moves the rows. Sideways scrolling stays in the grid, and its bar is at the foot of the grid.
- The keyboard, `scrollToRow`, `scrollToCell`, `scrollTo` and `getScrollPosition` work as before. `getScrollPosition().top` is the distance of the top of the grid above the top of the window, and `scrollTo` scrolls the window.
- The sheet is its full height, which a browser limits to about 30 million pixels. That is about a million rows at 30 pixels each, so a grid of more rows needs a fixed height.
- The grid works out the rows in the window from the window's size and scroll. Put it in the page, not in a box of its own that scrolls.
- The code loads as the part `'viewModes'`, the first time a grid sets `pageScroll`, `cardView` or `alignedGrids`.
- The element has it as the `page-scroll` attribute: see [Page scroll, cards and aligned grids in the element](#page-scroll-cards-and-aligned-grids-in-the-element).

### Card view

`cardView` draws each row as a card in place of the table when the grid is narrower than its breakpoint, 600 pixels unless set. It is for small screens. The grid is hidden, not removed, so its state is kept, and the table returns when the width grows.

```tsx
<CobaltGrid rows={rows} columns={columns} cardView />
<CobaltGrid rows={rows} columns={columns} cardView={{ breakpoint: 480, titleColumn: 'name', fields: ['city', 'total'] }} />
```

The cards are the grid's own rows, so the toolbar search, column filters, sort and selection are the same as in the table. A sort box above the cards picks a sortable column, and a button beside it flips the direction. A card shows the first column as its title and the other shown columns as name and value, as the table would show them. Group and detail rows are not drawn.

- The list is one tab stop. Up Arrow and Down Arrow move between cards, Home and End go to the first and last, and Enter and Space select the card when `enableRowSelection` is on. A card has `role="option"`, and the list has `role="listbox"`.
- The first 50 cards are drawn, and a Load more button adds the next 50. `End` draws all of them. Cards that are not on screen are not painted.
- A grid in the card view is measured by its own width, not the window's, so it also works in a narrow side panel.

| `CobaltGridCardView` option | Description |
| --- | --- |
| `breakpoint` | Cards show when the grid is narrower than this, in pixels. Default 600. |
| `titleColumn` | The key of the column whose text is the title. Default the first shown column. |
| `fields` | The keys of the columns shown on a card, in order. Default every shown column except the title. |
| `pageSize` | Not used any more. The list draws only the cards in view, with space for the rest, so there is no page of cards and no Load more button. |
| `renderCard` | `(params: CardRenderParams<T>) => ReactNode`. Draws the inside of a card. The card keeps its box, its key handling and its selection. |

`CardRenderParams<T>` is `{ row, rowIndex, title, fields, selected }`, where `fields` lists `{ column, text }` for each field. The button text uses the `sortBy` and `loadMore` keys of `localeText`. The element has the card view too, with `renderCard` drawing into a node: see [Page scroll, cards and aligned grids in the element](#page-scroll-cards-and-aligned-grids-in-the-element).

### Aligned grids

`alignedGrids` links grids that sit one above another, such as a main grid with a summary grid under it. They scroll sideways together and share column widths, order, visibility and pinning. A column in one grid matches a column with the same key in the other, so a summary grid may have fewer columns. The first grid in the list sets the starting layout of the others.

```tsx
const [main, setMain] = useState<CobaltGridApi<Order> | null>(null);
const [totals, setTotals] = useState<CobaltGridApi<Total> | null>(null);

<CobaltGrid rows={orders} columns={columns} alignedGrids={[totals]} onGridReady={setMain} />
<CobaltGrid rows={sums} columns={sumColumns} alignedGrids={[main]} onGridReady={setTotals} hideHeader />
```

- Give each grid the others. The columns follow a change made in any grid that is in the link, but the scroll of a grid is passed on only by the grid that lists the others.
- `AlignedGrid` is what an entry needs: the `engine`, `getScrollPosition` and `scrollTo` of a grid, so its `api` is one.
- The element takes other elements in its `alignedGrids` property.
- The entries are the `api` of each grid from `onGridReady`. An entry that is `null` or `undefined` is skipped, so state that is still empty is fine.
- A grid scrolls the others only when it has moved them by a pixel or more, so they do not echo each other.
- Row numbers, the checkbox column and a vertical scroll bar change where columns start. Hide the bar of the lower grid, or give the grids the same utility columns, so the columns line up.
- The same linking without a grid is `alignGrids(engines, options?)` in `@cobalt-grid/core/link`. It works on engines, so it is the same for `useCobaltGrid` and the custom element's engine, though scrolling is not an engine matter. `options` is `{ widths?, order?, visibility?, pinning? }`, each on unless `false`. It returns a function that ends the link. `AlignGridsOptions` is the type of the options.

### Automatic row height

A column takes part when it sets `autoHeight: true`, or when the grid option `autoHeight` is on and the column sets `wrapText: true`. A column with `wrapText: false` never takes part. When no visible column takes part, nothing changes and rows stay at the uniform height.

```tsx
<CobaltGrid
  rows={rows}
  columns={[
    { key: 'id', title: 'ID', pinned: 'left' },
    { key: 'note', title: 'Note', width: 260, autoHeight: true },
  ]}
/>
```

How it works:
- Rendered rows are measured after each render, and again when the content resizes, with a `ResizeObserver`. Row height is the tallest taking-part cell, never below the row height.
- Heights are cached by row id. A height is re-measured when the value of a taking-part column, the width of a taking-part column, the font or the row height changes. Until then a stale height serves as the estimate.
- Rows that have not been measured use the row height as their estimate. When rows above the first visible row are measured, the grid moves `scrollTop` by the difference so the visible rows stay put. This also works on very tall grids with scroll scaling.
- A row with its own `height` keeps it. Group, detail and pinned rows are not measured.
- The browser's own scroll anchoring is turned off on the viewport while this is active.

Limits:
- Only rendered cells are measured. A taking-part column that is scrolled out horizontally counts once it has been on screen.
- Server-side row model grids are measured too. Rows that have not arrived keep the row height, and a measured row keeps its height when its block leaves the cache and comes back. The scroll range is worked out from the heights known, so it can shift a little as rows are measured. Flat, grouped and paged server-side grids work. A grid with a very large row count does the sum over every row each time rows arrive, so keep it to a few hundred thousand rows.
- Merged and spanned cells are not measured.
- Cells with a custom renderer are measured by their first element, so the renderer should let that element size itself.

`measureRow` replaces the DOM measurer. It receives the row element and the row, its index and the taking-part columns, and returns the needed height per column key, or `null`.

```ts
type RowMeasurer<T> = (
  rowEl: HTMLElement,
  ctx: { row: GridRow<T>; rowIndex: number; columns: ColumnDef<T>[] }
) => Map<ColumnKey, number> | null;
```

`RowMeasureContext<T>` is the second argument: `{ row: GridRow<T>; rowIndex: number; columns: ColumnDef<T>[] }`. `useAutoRowHeight(options)` takes `UseAutoRowHeightOptions<T>` and returns `AutoRowHeight`, `{ enabled, version, windowKeyRef }`. `version` changes whenever measured heights change. The component calls the hook for you.

The core exports the pieces: `isAutoHeightColumn`, `isWrapColumn`, `RowHeightCache`, `rowValueSignature`, `virtualToScrollTop` and `scrollTopToVirtual`. The React package exports `useAutoRowHeight` and `measureRowFromDom`.

Column virtualisation stays on with `colSpan`, `rowSpan` and `autoMergeColumns`. A spanning cell whose first column is scrolled out of view is drawn too, so the widest `colSpan` sets how many extra columns a row draws. The element still draws every centre column in a grid with spans. Spans are not resolved in server-side mode.

Validators return `ValidationResult \| boolean \| string`. `true`, `undefined` and `null` pass. `false` fails with the message "Invalid value for <title>". A string fails with that message. An object fails when `valid` is `false` and may set `severity: 'warning'`. A validator that throws is treated as a failure. Validation runs over all rows on mount, whenever the `rows` or `columns` prop changes identity, and after each committed edit, paste, fill, clear, undo and redo. Changes made directly through `engine` calls such as `applyTransaction` do not trigger it.

### CobaltGridColumn additions

| Field | Type | Description |
| --- | --- | --- |
| `cellRenderer` | `(params: CellRendererParams<T>) => React.ReactNode` | Replaces the built-in rendering for the column. Not called for group rows. |
| `groupCellRenderer` | `(params: CellRendererParams<T>) => React.ReactNode` | Draws this column's cell on group rows, where `row` is the group row and `value` its aggregate. Not used for the cell that holds the group label, which `groupRowRenderer` draws, or for totals rows. |
| `cellEditor` | `(params: CellEditorParams<T>) => React.ReactNode` | Replaces the built-in editor. You must call `commit` or `cancel`. |
| `headerTooltipRenderer` | `(params: { column: ColumnDef<T>; text: string; context?: unknown }) => React.ReactNode` | Draws the tooltip of this column's header in place of its text. `text` is what the tooltip would say. Needs the `tooltips` prop. A renderer that throws is not caught. |
| `headerRenderer` | `(column: ColumnDef<T>) => React.ReactNode` | Replaces the header label. Sorting, menu and resize still work. |
| `editor` | `'largeText' \| 'slider' \| 'stepper' \| 'color' \| 'mask' \| 'multiSelect'` | A ready-made editor in place of the plain box. See [Ready-made editors](#ready-made-editors). Ignored when `cellEditor` is set or the column is `searchable`. |
| `editInPlace` | `boolean` | For `rating` and `progress` columns. The stars or bar edit in place. A click on a star sets the rating. A click or drag on the bar sets the progress, and the value is written when the mouse is released, so a drag is one undo step. With the cell active, `0` to `5` set a rating, and `+` and `-` step a rating by 1 or a progress by `step` (default 10). A click does not move the active cell. It goes through `editable`, `valueSetter`, `onBeforeCellChange` (source `'edit'`) and `invalidEdits`, and is one undo step. F2, Enter and a double click still open the plain editor. Off by default. |
| `editorPlacement` | `'cell' \| 'popup' \| 'dialog'` | Where this column's editor opens. `'cell'` is the default. `'popup'` floats the editor under the cell, or over it when there is no room. `'dialog'` shows it in a modal dialog named for the column. Any editor works, including `cellEditor` and the ready-made ones. Keys, checks and undo are the same. A click on the backdrop or outside the pop-up saves or cancels as `editBlur` says. Not used in `editMode="row"`. The code loads with the ready-made editors. |
| `optionsFor` | `(row: GridRow<T>) => SelectOption[]` | Options that depend on the row. Used in place of `options` for that row: in the cell label, the drop-down, the searchable drop-down and the `'multiSelect'` editor. Called for each drawn cell, so keep it quick. It does not check that a pasted value is one of the row's options. |
| `min` | `number` | The smallest number the column takes when edited. Typing, the arrow keys, the slider and the stepper all keep to it. A number outside is set to the limit. Applies to number, currency and percent columns. |
| `max` | `number` | The largest number the column takes when edited. Works as `min`. |
| `step` | `number` | How far Up and Down move a number in the editor, and the step of the slider and stepper. Without it the arrow keys do nothing in a plain number editor. |
| `editDecimals` | `number` | Rounds edited numbers to this many decimal places before they are stored. Unlike `decimals`, which only formats, this changes the stored value. |
| `mask` | `string` | The pattern of a `'mask'` editor. `#` takes a digit, `A` a letter, `*` either, and any other character is fixed text. For example `(###) ###-####`. |
| `headerComponent` | `(params: HeaderComponentParams<T>) => React.ReactNode` | Draws the whole content of the header cell and places the sort mark, filter button and menu button itself, so the grid draws none of them. Click, drag, resize, keyboard sorting and the right-click menu stay with the cell. A click inside the component also reaches the cell and sorts, so call `stopPropagation` on controls of your own. It replaces `headerRenderer`. See [HeaderComponentParams](#headercomponentparams). |
| `wrapHeader` | `boolean` | `false` | Lets the header text wrap onto several lines, in place of an ellipsis. Give the row room with the grid's `headerHeight`, or `'auto'`. A column spanned by a group header already shares the group's cell: see `groupHeader`. |
| `headerOrientation` | `'horizontal' \| 'vertical'` | `'horizontal'` | `'vertical'` runs the header text from bottom to top, for narrow columns. Use `headerHeight: 'auto'` or a number tall enough for the title. |
| `headerIcon` | `React.ReactNode` | none | An icon drawn before the header text. It is hidden from screen readers. Ignored with `headerComponent`. |
| `headerButtons` | `HeaderButton<T>[]` | none | Small buttons after the header text, such as a help or settings button. Each has `key`, `icon`, `label` (the accessible name and tooltip), `onClick({ column, event })` and an optional `hidden(column)`. A click on a button does not sort. The buttons are not in the Tab order, which would add a stop to every header. From the keyboard, focus a header cell and press F2 to move into its first button. Left and Right (Home and End) move between the buttons, Enter or Space presses one, and Escape returns to the header cell. See [Header navigation](KEYBOARD.md#header-navigation). Ignored with `headerComponent`. |
| `longText` | `boolean` | `false` | The cell keeps to one line and shows a small button, on hover and on the active cell, that opens a pop-up with the whole text. Alt and Enter opens it from the keyboard. An editable column with no `editor` or `cellEditor` edits in the large text pop-up. See [Long text](#long-text). |
| `rowHeader` | `boolean` | The cells of this column name their row. They get `role="rowheader"` instead of `gridcell`, so a screen reader reads the cell as the heading of its row. The header stays a `columnheader`. |
| `footerRenderer` | `(params: { column, value, text, context? }) => React.ReactNode` | Draws the column's footer cell. `value` is the aggregate and `text` the text the grid would show. A renderer that throws shows `text`. |

### CellDataType

`'text' \| 'number' \| 'currency' \| 'percent' \| 'date' \| 'boolean' \| 'select' \| 'badge' \| 'sparkline' \| 'progress' \| 'rating' \| 'custom' \| 'datetime' \| 'time' \| 'bigint' \| 'object' \| 'actions' \| 'tags' \| 'link' \| 'image' \| 'avatar' \| 'button' \| 'masked' \| 'markdown'`

### Column footers

A column with `footer` gets a cell in a band under the rows. The band stays at the bottom while the rows scroll, lines up with the columns, and scrolls sideways with them. It is below any pinned bottom rows. Its code loads the first time a grid has a footer, and until then an empty band holds its place.

```tsx
{ key: 'region', title: 'Region', footer: 'Total' },
{ key: 'amount', title: 'Amount', dataType: 'currency', footer: { aggFunc: 'sum' } },
{ key: 'amount', title: 'Largest', footer: { aggFunc: 'max', label: 'Max' } },
```

`ColumnFooter<T>`:

| Field | Type | Description |
| --- | --- | --- |
| `aggFunc` | `AggregationFnName \| CustomAggregationFn<T>` | Worked out over the data rows that pass the filters, from raw cell values. Not worked out for server-side rows, which are only partly loaded. Then the value is `undefined`. |
| `label` | `string` | Text before the value, such as the word Total. Alone, it is the whole cell. |
| `format` | `(params: ColumnFooterParams<T>) => string` | Replaces the text of the value. The label still goes before it. A `format` that throws gives no text. |

`ColumnFooterParams<T>` is `{ column, value, rows }`. Without `format`, the value is shown as the column shows its cells, except that `count` and `distinctCount` are plain numbers. Cells are aligned as the column's are. Columns with no `footer` have an empty cell. Group, totals and detail rows are not counted. The band is a row named by the `columnFooter` text. Use `footerRenderer` to draw the cell yourself.

`computeColumnFooters(columns, rows, { aggregate? })` gives one `ColumnFooterCell` (`{ text, value }`) or `null` for each column. `hasColumnFooters(columns)` and `footerOf(column)` read the setting.

### Column types from the data

`inferColumnTypes` gives a `dataType` to each column that has none. It reads the first 200 non-empty values of the `rows` prop, once per column, when rows with values first arrive, and keeps the answer, so live data does not change a type later. A column with a `dataType`, after `defaultColumn` and `columnTypes` are applied, is never touched. The reading code loads on first use, so columns get their type a moment after the first draw.

| Values | Type |
| --- | --- |
| All booleans | `boolean` |
| All finite numbers | `number` |
| All bigints | `bigint` |
| All `Date` objects or ISO text, none with a time | `date` |
| The same, some with a time | `datetime` |
| All arrays of text | `tags` |
| All other objects or arrays | `object` |
| Anything mixed, text, numbers written as text, formulas | no change |

Pass an object to change this: `{ sample?: number, infer?: (values, column) => CellDataType \| Partial<ColumnDef> \| undefined }`. `sample` is how many rows to read, up to 5000. `infer` runs first, with the non-empty values it found. A data type name sets `dataType`. An object is merged into the column, so `{ type: 'money' }` picks a set from `columnTypes`. `undefined` leaves it to the built-in rules. A rule that throws is ignored. Your own types are `columnTypes`. See [Defaults and types for columns](#defaults-and-types-for-columns). The column's own settings win over what is inferred. The core functions are `inferColumnType(column, rows, options?)`, `builtInColumnType(values)`, and `inferColumnsFromRows(rows, options?)` (with `InferColumnsOptions<T>`). When `columns` is omitted or empty on `GridEngine`, `useCobaltGrid` or `<CobaltGrid />`, columns are inferred from the row data automatically.

### Tags, links, pictures and more

| `dataType` | Value | What it shows |
| --- | --- | --- |
| `tags` | An array, or text split at commas | One pill for each value. `options` give the labels and colours. Copied, exported, searched and edited as labels joined by a comma and a space. Pasted text is split at commas and each part that names an option, by label or value, becomes its value. Sorted by that text. |
| `link` | An address | A link. Only `http:`, `https:`, `mailto:`, `tel:` and relative addresses are followed. Any other, such as `javascript:`, shows as text. `content.url` gives the address when the value is not it, and `content.text` the words. |
| `image` | An address | A small picture that fits the row. Only `http:`, `https:`, `blob:`, relative addresses and `data:` raster images (PNG, JPEG, GIF, WebP, AVIF, BMP) are shown. SVG `data:` and every other scheme is not. `content.url` and `content.text` (the description) are as for `link`. |
| `avatar` | A name | A round picture, or the initials when there is no picture or it fails to load, then the name. The picture is from `content.url`, checked as for `image`. `content.text` replaces the name. |
| `button` | Anything | A button named by `content.text`, else the column title. `content.onClick({ value, row, column })` runs when it is pressed, and `content.disabled` greys it. It holds no data: it is left out of exports and copies, and is never editable. |
| `masked` | Text | Dots in place of the text, `\u2022`. `content.keep` characters at the end stay readable, and `content.maskChar` changes the dot. At most 16 dots are drawn, so the length is hidden. The real value is kept and edited. Copy, every export, search and text filters see the dots. |
| `markdown` | Text | Bold (`**x**`), italic (`*x*`), strike-through (`~~x~~`), code (`` `x` ``), links (`[text](address)`) and line breaks. Nothing else is read: headings, lists and HTML stay as text, and an image shows its description. It never makes HTML: the cell is built from elements, so text such as `<script>` shows as it is. A link address goes through the same check as `link` (`safeHref`), and a link that fails is left as its text. Text past 2000 characters is cut. |

Links and buttons are the same controls as [row actions](#row-actions). Enter on the cell moves focus to the control, the arrow keys move between controls, and Escape gives focus back to the grid. See [KEYBOARD.md](KEYBOARD.md#row-actions-cells). The code that draws these types loads when the first cell needs it, and until then a cell shows its text.

`CellContent<T>` is `{ url?, text?, onClick?, disabled?, keep?, maskChar? }`. `url(value, row)` and `text(value, row)` return a string. Core has `tagValues`, `tagItems`, `tagsText`, `parseTagsText`, `maskText`, `parseInlineMarkdown`, `markdownPlainText` and `safeHref(href)`. `MarkdownNode` and `TagItem` are their types. `safeHref` returns the trimmed address when it is relative or starts with `http:`, `https:`, `mailto:` or `tel:`, and `undefined` for any other scheme, such as `javascript:`. `parseInlineMarkdown` applies it, so the `href` of every `link` node is safe to use. A `tags` cell is edited as comma-separated text.

### Calculated columns

A column with `expression` shows a value worked out from the other columns of its row:

```tsx
{ key: 'total', title: 'Total', dataType: 'currency', expression: '{price} * {qty}' }
```

Names in braces are column keys or titles, matched without regard to case. The column is not editable, and a `valueGetter` of your own replaces the expression. A column can use another calculated column. One that uses itself, however far round, shows `#CYCLE!`. An expression that cannot be read shows `#NAME?`. Its code loads on first use, so until then the cells are empty.

The language is parsed and walked, never run as script, so an expression reaches nothing but the row's values. Operators from loosest to tightest: `=` `<>` `<` `<=` `>` `>=` (also `==` and `!=`), `&` joins text, `+` `-`, `*` `/` `%`, `^`, and a leading `-` or `+`. Text is in double or single quotes, and `true` and `false` are booleans. A blank cell counts as 0 in sums. Text that is a number is read as one. Functions: `IF`, `IFERROR`, `AND`, `OR`, `NOT`, `ABS`, `ROUND`, `FLOOR`, `CEILING`, `SQRT`, `POWER`, `MOD`, `MIN`, `MAX`, `SUM`, `AVERAGE`, `LEN`, `UPPER`, `LOWER`, `TRIM`, `CONCAT`, `LEFT`, `RIGHT` and `ISBLANK`. `IF` and `IFERROR` only work out the branch they use. A value that cannot be worked out is the text `#DIV/0!`, `#VALUE!` or `#NUM!`, and it passes on to anything that uses it. An expression is at most 500 characters.

### Short expressions in column settings

`expression` stands in for a `valueGetter`. Two more settings take an expression in place of a function:

```tsx
{ key: 'stock', title: 'Stock', cellClassRules: { low: '{value} < 5', out: '{value} = 0' }, editableWhen: '{status} <> "locked"' }
```

`cellClassRules` maps a class name to a test. The class is added to the cell when the test is true, or is a number that is not 0. A rule can also be a function `(value, row, context?) => boolean`. The classes are added after the ones `cellClass` gives. In an expression `{value}` is the cell's own value, unless a column has that name. Other columns are read as in `expression`, and a calculated column can be read too. A rule that cannot be read, or that throws, does not apply.

`editableWhen` adds a test to `editable`: a column that is not editable stays so, and a calculated column is never editable. A test that cannot be read makes the cells not editable. The expression code loads on first use, as part `'expression'`. Until then no class is added and `editableWhen` is not applied. Not in the custom element.

### Your own functions and operators

The expression language takes functions and binary operators of your own. Register them before a grid reads its expressions: an expression that is already read keeps what it found.

```ts
import { registerExpressionFunction, registerExpressionOperator } from '@cobalt-grid/core';

registerExpressionFunction('DISCOUNT', (price, pct) => Number(price) * (1 - Number(pct) / 100));
registerExpressionOperator('contains', { level: 'compare', apply: (a, b) => String(a).includes(String(b)) });
// {name} contains "ada"   DISCOUNT({price}, 10)
```

`registerExpressionFunction(name, fn)` adds a function, or replaces a built-in one other than `IF`, `IFERROR`, `AND` and `OR`. A name is letters, digits, `_` and `.`, and does not start with a digit. It is read without regard to case. The function gets the evaluated arguments.

`registerExpressionOperator(symbol, operator)` adds a binary operator. `operator` is an `ExpressionOperator`: `level` and `apply(left, right)`. `ExpressionOperatorLevel` is `'compare'`, `'concat'`, `'add'`, `'multiply'` or `'power'`. An operator binds as the built-in ones of its level do, from left to right except `power`. A symbol is letters, such as `contains`, read without regard to case and only where an operator can stand, so a name that opens a call is still a function. Or it is punctuation other than quotes, brackets, `{`, `}`, `,` and `.`, such as `~=` or `<=>`. The longest symbol is read first. The built-in symbols cannot be taken, and a symbol that is not allowed throws.

Both return a function that removes what was added. A thrown error in a function or an operator gives `#VALUE!`. A returned error text such as `#N/A` passes on like any other error. Registration is global to the page.

With `enableCalculatedColumns` the toolbar gets a button that opens a form: a name, an expression, buttons that insert a column name, a choice of a text result (the default is a number), and the list of columns added so far with a button to remove each. A refused expression says why under the box. Added columns go at the end. The same is available from code: `api.addCalculatedColumn(column)`, `api.removeCalculatedColumn(key)` and `api.getCalculatedColumns()`. `onCalculatedColumnsChange` gets the whole list on each change, and `defaultCalculatedColumns` brings it back.

`CalculatedColumn` is `{ key, title, expression, dataType? }`. `addCalculatedColumn` resolves with `{ ok: true }` or `{ ok: false, problem }`, where `problem.code` is `'duplicateKey'`, `'noTitle'`, `'cycle'`, `'empty'`, `'syntax'`, `'unknownColumn'`, `'unknownFunction'`, `'tooDeep'` or `'tooLong'`. `AddCalculatedColumnResult` and `CalculatedColumnProblem` are those types. In core, `compileExpression(source, resolve)` returns `{ ok: true, refs, evaluate(read) }` or `{ ok: false, problem }`. `ExpressionProblem`, `ExpressionErrorCode`, `CompiledExpression` and `MAX_EXPRESSION_LENGTH` go with it.

### Defaults and types for columns

`defaultColumn` and `columnTypes` are merged under each column's own settings, so a table of similar columns says things once:

```tsx
<CobaltGrid
  defaultColumn={{ resizable: true, minWidth: 80 }}
  columnTypes={{
    money: { dataType: 'currency', currency: 'EUR', align: 'right' },
    id: { width: 70, sortable: false },
  }}
  columns={[
    { key: 'id', title: 'Id', type: 'id' },
    { key: 'total', title: 'Total', type: 'money', width: 140 },
  ]}
/>
```

Order of precedence, lowest first: `defaultColumn`, each name in `type` in order, the column. A setting left out, or set to `undefined`, comes from the layer below. Settings are replaced as a whole and not merged inside, so a column's `validators` replaces a type's. A column that gets nothing from either is the same object as the one you passed. The helpers `resolveColumn` and `resolveColumns` do the same merge outside the component.

### Nested column groups

A `groupHeader` path puts the column under a group at each level:

```tsx
{ key: 'q1net', title: 'Net', groupHeader: ['Sales', 'Q1'] }
```

The header gets one row for each level of the deepest path. A band spans the neighbouring columns that share the group at its level and every group above it, and never crosses between the left pinned, centre and right pinned zones. Moving a column out of a group splits the band into two cells, and collapsing either hides the same columns, since a group is all columns that share its path. A group of more than one column has a chevron and `aria-expanded`. Collapsing it hides all its columns but the first. Collapsing a group inside another keeps its columns hidden when the outer group expands again. Each band cell is a `columnheader` with `aria-colindex` for its first column and `aria-colspan` when it spans more. The rows of bands have `aria-rowindex` from 1, the column names come after them, and the body rows and `aria-rowcount` follow on. Grids with no band keep `aria-rowindex` 2 for the first row. The helpers `groupPath`, `groupDepth`, `groupBands` and `columnsInGroup` give the same cells outside the component. Keyboard use is in [Header navigation](KEYBOARD.md#header-navigation).

### Grid-wide feature switches

`features` turns features off in one place. Each switch is on unless set to `false`. A switch only takes a feature away. It wins over a column's own `sortable`, `filterable` and the like, and over the `enable` props.

```tsx
<CobaltGrid features={{ sorting: false, resizing: false, charts: false }} ... />
```

| Switch | Turns off |
| --- | --- |
| `menus` | The column menu and the cell menu, as `columnMenu` and `contextMenu` both off |
| `columnMenu` | The menu button on each header, and the right-click and keyboard menu on a header |
| `contextMenu` | The right-click menu on body cells |
| `charts` | The Chart button and the Chart selection entry |
| `fillHandle` | The fill handle |
| `find` | The find bar |
| `sorting` | Sorting from the header, the keyboard and the menu. `engine.setSortModel` still sorts. |
| `filtering` | Filtering from the header, the floating filters and the menu |
| `resizing` | Dragging a header edge to resize, and the double click that fits the column |
| `moving` | Moving columns by dragging and by keyboard |
| `pinning` | Pinning from the menu, and `dragToPin` |
| `hiding` | Hiding from the menu, and `dragToHide` |
| `grouping` | Grouping rows from the menu and the group panel |

The switches are not in the element. Use the column options and the attributes there.

### Checkbox and drag columns

`rowSelectColumn` and `rowDragColumn` change the two columns that `enableRowSelection` and `enableRowDrag` add at the start edge. By default they stay before the row numbers and pinned left. With `position: 'right'` a column sits at the end edge instead, after the right pinned columns. The checkbox column is next to the columns and the drag column at the very edge. Start and end follow the text direction, so both flip with `direction: 'rtl'`. The row numbers always stay at the start edge.

| Option | Type | Description |
| --- | --- | --- |
| `width` | `number` | Width in pixels. 38 for the checkbox column and 30 for the drag column. `0` takes the column away: it has no room and no edge. For the drag column, set `rowDragEntireRow` too, so rows are still dragged, by any part of them. |
| `position` | `'left' \| 'right'` | The edge the column sits at. Default `'left'`, the start edge. `'right'` is the end edge. |
| `renderHeader` | function | The checkbox column only. The content of its header cell, in place of the select all box. It gets `RowSelectHeaderParams`: `allSelected`, `indeterminate`, `single`, `selectAll(selected?)` and `checkbox`, the grid's own box (null in single selection), ready to place. |
| `render` | function | The content of each row's cell, in place of the checkbox or the grip. The cell keeps its width, its position and, for the drag column, its drag source. |

`RowSelectColumnOptions.render` gets `RowSelectCellParams`: `row`, `rowIndex`, `selected`, `indeterminate`, `selectable`, `toggle(shiftKey?)` and `checkbox`, the grid's own box, ready to place. `RowDragColumnOptions.render` gets `RowDragCellParams`: `row`, `rowIndex`, `draggable` and `handle`, the grid's grip or null. A render function is read when a row is drawn, so pass one that keeps its identity.

### Group header options

`groupHeaders` styles the cells above the column names that `groupHeader` makes. All of it is optional.

| Option | Description |
| --- | --- |
| `render(params)` | Draws the content of a group header cell in place of the name and arrow. `params.chevron` is the grid's arrow, ready to place. A click and the right click stay with the cell, and a click on a button or link you draw is left alone. |
| `icon(params)` | An icon before the name. Ignored when `render` is set. |
| `rename` | Double click, or F2 on a focused group header, opens the name for editing. Enter keeps it, Escape leaves it, and an empty name brings the original back. |
| `names` | The names users gave, by group key. Set it to own them. Left out, the grid keeps them for its lifetime. |
| `onRename({ key, level, name, previousName })` | A user renamed a group. |
| `onClick(params, event)` | A click on a group header. A group that can close still closes. |
| `onContextMenu(params, event)` | A right click. The browser menu is stopped, so open your own. |
| `menu` | A menu for the right click: `true` for the built-in entries, or a function that gets `(params, defaults)` and returns the list. See [Menus on group rows, group headers and empty space](#menus-on-group-rows-group-headers-and-empty-space). `onContextMenu` still runs first. |

`render` gets `GroupHeaderRenderParams`, which is `GroupHeaderParams` and `chevron`. `GroupHeaderParams` holds `name`, the one shown, `key`, `level`, `collapsible`, `collapsed` and `toggle()`. A group's `key` is its name, and for a nested group the names of it and its parents joined as the engine's `groupKeyAt` joins them. A rename changes what is drawn. It does not change `groupHeader` on the columns or the export.

### Long text

A column with `longText` keeps its cells to one line. The small button in the cell, or Alt and Enter on the active cell, opens a pop-up under the cell with the whole text, wrapped, that can be selected and copied. Escape and a click outside close it. An Edit button shows when the cell can be edited, and it opens the large text editor. That editor is a pop-up under the cell, as the `'largeText'` editor is, and a `longText` column uses it unless `editor` or `cellEditor` says otherwise. The names `showFullText`, `readerEdit` and `readerClose` come from `localeText`. The reader and editor load on first use. The element has the button and the reader, with a Close button. It has no Edit button, no Alt and Enter key and no large text editor.

### Date and time, big integer and object columns

| `dataType` | Value | Shown | Edited as |
| --- | --- | --- | --- |
| `datetime` | A `Date`, or ISO text such as `2026-03-01T10:30` or `2026-03-01 10:30:15`. A number is not read. | By the column's `locale`, or `yyyy-mm-dd hh:mm`. Seconds are shown only when not zero. | The browser's date and time input. Typed or pasted text such as `3/1/2026 2:30 PM` is read by the locale's day order and stored as `yyyy-mm-ddThh:mm`, with seconds and a zone when the text had them. |
| `time` | `HH:mm`, `HH:mm:ss`, `h:mm pm`, or a `Date` or ISO text by its clock time | By the locale, or `HH:mm`. | The browser's time input. Stored as `HH:mm` or `HH:mm:ss`. |
| `bigint` | A `bigint`, a whole `number`, or text of digits with a sign and the locale's grouping | Digits grouped by the locale, never rounded. Right aligned. | Text. Stored as a `bigint`. A fraction is not a whole number, so it stays text and gets the unreadable warning. |
| `object` | Any object or array | JSON text, or what `valueFormatter` returns. | Not editable unless `editable` is set. Then JSON text, stored as the parsed object or array. Text that is not JSON for an object stays text with the unreadable warning. |

Dates and times are read as [`toWallClockMs`](#data-pipeline-helpers) reads them: a `Date` at exactly midnight UTC is that UTC day and any other `Date` is its clock time in the user's zone, and text with no zone keeps the clock time it spells out. Text with a zone is an instant, shown in the user's zone. Text that is not ISO is shown as it is.

- Sorting: by instant for `datetime`, by time of day for `time`, exactly for `bigint` (two integers past 2^53 that differ by one stay in order), and by JSON text for `object`. Values that cannot be read sort with the empty cells.
- Filtering: `datetime` and `time` use the date filter operators. The menu filter takes a day and an optional time, and a filter that names only a day matches every time on it. Typing `>2026-03-01 08:00` in the floating filter works as for dates. `bigint` filters compare exactly and offer the number operators. `object` filters as text on its JSON.
- Search, copy and CSV: text as above. Copy writes `yyyy-mm-ddThh:mm` for a `Date` in a `datetime` column, digits for a `bigint` and JSON for an `object`, all of which a paste reads back.
- Export: CSV, Markdown, HTML and PDF use the formatted text. XLSX writes `datetime` and `time` as real date and time cells, a `bigint` as a number when it is within 2^53 and as text when it is not, since a spreadsheet number would round it, and an `object` as JSON text. JSON export writes a `bigint` as a string.
- A paste or edit that cannot be read keeps its text and gets the warning `cannotReadDateTime`, `cannotReadTime`, `cannotReadBigInt` or `cannotReadObject`.

### Row actions

A column with `dataType: 'actions'` holds buttons for each row and no data:

```tsx
{
  key: 'ops',
  title: '',
  dataType: 'actions',
  width: 160,
  actions: (row) => [
    { key: 'edit', label: 'Edit', onSelect: (r) => openEditor(r.id) },
    { key: 'docs', label: 'Open', href: `/items/${row.id}` },
    { key: 'del', label: 'Delete', inMenu: true, onSelect: (r) => remove(r.id) },
  ],
}
```

Each `RowAction` is `{ key, label, icon?, onSelect?, disabled?, href?, inMenu? }`. Actions without `inMenu` are buttons in the cell. Those with `inMenu` go into a menu opened by a "More actions" button, which only appears when there are any. `icon` is the name of one of the grid's icons or a short text such as an emoji, and a button with an icon uses `label` as its accessible name and tooltip. `href` makes the button a link. Only `http:`, `https:`, `mailto:`, `tel:` and relative addresses are followed, and any other scheme, such as `javascript:`, leaves the action as a button that does nothing. `onSelect` runs when the action is chosen and is not called when it is `disabled`. An action in the menu with an `href` runs `onSelect`, then goes to the address. Group, detail and loading rows have no actions, and an `actions` function that throws shows none.

The column cannot be sorted, filtered, edited, searched, copied (it copies as an empty cell) or exported, whatever `sortable`, `filterable` and `editable` say. The buttons are not in the tab order. See [Row actions in KEYBOARD.md](KEYBOARD.md#row-actions-cells) for the keys.

### RowAction

| Field | Type | Description |
| --- | --- | --- |
| `key` | `string` | Names the action. Unique within one row. A repeat is dropped. |
| `label` | `string` | The visible text and the accessible name. |
| `icon` | `string` | A grid icon name, or text. |
| `onSelect` | `(row: GridRow<T>) => void` | Runs when the action is chosen. |
| `disabled` | `boolean` | Shows the button disabled. |
| `href` | `string` | Makes the action a link. |
| `inMenu` | `boolean` | Puts the action in the overflow menu. |

### AutoSizeOptions

| Field | Type | Description |
| --- | --- | --- |
| `skipHeader` | `boolean` | Leave the header text out of the measure. Default `false`. |
| `ignoreOutliers` | `boolean` | Ignore cells wider than the third quartile plus 1.5 times the spread between the quartiles. Fewer than four cells are all kept. Default `false`. |
| `measureCell` | `(params: AutoSizeCellParams<T>) => number \| undefined` | The width of one cell in pixels, in place of the grid's measure. `undefined` keeps the grid's. It runs for each sampled cell, up to 300 rows, so keep it quick. |

`AutoSizeCellParams` is `{ row, column, value, text, width }`. `text` is what the cell shows and `width` is the grid's own measure with padding.

### HeaderComponentParams

| Field | Type | Description |
| --- | --- | --- |
| `column` | `ColumnDef<T>` | The column. |
| `title` | `string` | The column title. |
| `sortDirection` | `SortDirection \| null` | The sort on this column, or `null`. |
| `sortOrder` | `number \| null` | The column's place in a multi-column sort, from 1. `null` when it is not sorted. |
| `sortCount` | `number` | How many columns the sort holds. |
| `filtered` | `boolean` | A filter is set on the column. |
| `sortable` | `boolean` | `sortable` is not `false`. |
| `toggleSort` | `(multi?: boolean) => void` | Sorts as a header click does. `multi` adds the column to the sort. |
| `openMenu` | `(anchor: Element, tab?: 'general' \| 'filter') => void` | Opens the column menu below `anchor`. Does nothing when `enableColumnMenu` is off or the column sets `suppressMenu`. |
| `sortIndicator` | `React.ReactNode` | The grid's own sort arrow and order number. `null` when the column is not sorted. |
| `filterButton` | `React.ReactNode` | The grid's filter button. `null` when no filter is set. |
| `menuButton` | `React.ReactNode` | The grid's menu button. `null` when the menu is off for this column. |

### AggregationFnName

`'sum' \| 'avg' \| 'min' \| 'max' \| 'count' \| 'first' \| 'last' \| 'distinctCount' \| 'median' \| 'stdDev' \| 'variance' \| 'range' \| 'uniqueValues'`. A `CustomAggregationFn<T>` is `(values: unknown[], rows: GridRow<T>[]) => unknown`. `sum`, `avg`, `min` and `max` read numeric values and numeric strings and skip the rest. `avg`, `min` and `max` return `null` when nothing is numeric. `count` and `distinctCount` skip blank values. `median`, `stdDev`, `variance` and `range` read numeric values in the same way. `range` is the largest minus the smallest, and `median` is the mean of the middle two for an even count. `stdDev` and `variance` are the sample figures, divided by n - 1, and give `null` for fewer than two numbers. `uniqueValues` is each different non-blank value as text, in the order first seen, joined with a comma and a space. These five keep every value, so a tree with `aggregate` hands each parent a slice, as `distinctCount` does.

### SelectOption

| Field | Type | Description |
| --- | --- | --- |
| `label` | `string` | Shown text. |
| `value` | `string \| number \| boolean` | Stored value. |
| `color` | `string` | Badge colour. Any CSS colour. Used by `badge` only. |

### SparklineConfig

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `type` | `'line' \| 'area' \| 'bar' \| 'winloss' \| 'bullet' \| 'pie' \| 'timeline' \| 'arrows'` | required | Chart style. `bullet` reads its values as the result, the target, and then the limits of the bands behind the bar. `pie` draws each positive value as a slice. `timeline` puts a dot at each value on a line, from the lowest to the highest. `arrows` draws an arrow up for a positive value, down for a negative one and a dash for zero. |
| `color` | `string` | `var(--cg-accent)` | Line, area, bar, bullet and arrow colour. |
| `negativeColor` | `string` | `#ef4444` | Colour of negative bars and down arrows. |
| `fillOpacity` | `number` | `0.22` | Area fill opacity. |
| `showPoints` | `boolean` | `false` | Dots on line and area charts. |
| `tooltip` | `boolean` | `false` | Shows each value in a tooltip when the pointer is over its point, bar, slice, dot or arrow. |
| `markers` | `Array<'min' \| 'max' \| 'first' \| 'last'>` | none | Marks these points: a dot on line and area charts, and the colour of the bar on bar and win and loss charts. Also colours the dots of a timeline. |
| `minColor` | `string` | `#ef4444` | Colour of the `min` marker. |
| `maxColor` | `string` | `#22c55e` | Colour of the `max` marker. `first` and `last` use `color`. |
| `axis` | `boolean` | `false` | Draws a line at zero, or along the bottom when the values do not reach zero. For line, area, bar and win and loss charts. |
| `max` | `number` | the largest value | For `bullet`: the value that fills the bar. |

The new types, `tooltip`, `markers` and `axis` are in the React grid and `Sparkline`. The custom element draws every sparkline as a line, bar or win and loss chart and leaves these out.

### Several conditions on a column

The filter menu lets a user add conditions to a column and join them with AND or OR. They are stored as one `ColumnFilter`: the first condition in `operator`, `value` and `valueTo`, and the rest in `extraConditions`, joined to it by `extraLogic`. `{ colKey: 'qty', operator: 'lt', value: 10, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 90 }] }` is `qty < 10 OR qty > 90`. A filter without them is unchanged, and so is a saved state from before: `serializeState` writes them in `filters`, and `restoreState` drops a filter when any of its conditions has an unknown operator.

Each condition follows the column's own rules. A percent column stores ratios, a number column reads numbers in its `locale`, and a date column compares days. `validateFilter` and `getFilterProblems` check every condition, and report the operator of the one at fault. The floating filter box cannot show several conditions. It then shows them as text, read only, and leaves them alone. Several filters on one column, set from code with `setFilters`, all apply, and the menu shows them as conditions joined by AND. A natural language query on a column replaces every filter on it.

### Own conditions and filter components

`filterOperators` picks which conditions the menu offers for a column and adds your own:

```tsx
{
  key: 'name',
  title: 'Name',
  filterOperators: [
    'contains',
    'equals',
    { key: 'vowel', label: 'Starts with a vowel', valueless: true, test: (value) => /^[aeiou]/i.test(String(value)) },
  ],
}
```

The filter is stored with `operator: 'vowel'`. A column's own condition is known only to that column, so `restoreState` keeps it while the column is there and drops it otherwise. A `test` that throws counts as no match. In server-side mode the grid cannot run `test`. The operator is sent by its key with its `value`, inside `filters` or `compoundFilter`, and your data source decides what it means. `@cobalt-grid/sync` sends it as it is and the reference servers answer `bad_request`.

`filterComponent` replaces the filter tab. It is a component, called as a function, so do not use hooks in it directly. Render a component of your own from it when you need state:

```tsx
{
  key: 'qty',
  title: 'Qty',
  filterComponent: ({ value, onChange, close }) => <MinQty value={value} onChange={onChange} close={close} />,
  filterTest: (cell, min) => Number(cell) >= Number(min),
}
```

The value goes to `onChange`, and is stored as `{ operator: 'custom', value }`. The tab has a Clear button of its own. `filterTest` runs for every row. In server-side mode the filter is sent with `operator: 'custom'` and the value. The floating filter box is read only for these filters.

### Filter settings and search

`ColumnDef.filterParams` holds the settings of one column's filter. All are optional, and a column without it filters as before.

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `caseSensitive` | `boolean` | `false` | Text conditions tell capitals apart. A condition's own `caseSensitive` wins. The menu writes it into each filter it makes, so a server sees it. |
| `ignoreAccents` | `boolean` | grid `ignoreAccents` | Text conditions treat `e` and `é` as the same letter. Letters with no accent, such as `ø` and `ß`, are not changed. Regular expressions and set filters are not changed. |
| `trimInput` | `boolean` | `false` | The menu removes spaces from the start and end of what is typed. |
| `allowedChars` | `string` | none | A regular expression that one typed character must match, such as `'[0-9.,-]'`. Other characters are dropped as they are typed. An expression that is invalid is ignored. |
| `minDate`, `maxDate` | `string \| Date` | none | The limits of the date boxes in the menu. A date outside them marks the box invalid and is left out of the filter. |
| `buttons` | `FilterButton[]` | none | Buttons under the conditions, in the order given. Without `'apply'`, conditions apply as you type, as they always did. With it they apply on Apply, or on Enter in a box. `'clear'` empties the boxes and changes nothing else. `'reset'` empties them and removes the filter. `'cancel'` puts back the filter the menu opened with, and closes it. Not shown with `control`, and not on the value list. Without `buttons` the menu has its Clear button. |
| `defaultOperator` | `FilterOperator \| string` | first offered | The condition a new row starts with, if the column offers it. It also starts the floating filter picker. |
| `relativeDates` | `boolean \| RelativeDate[]` | off | Offer the `relative` condition on a date column, with all named ranges or those listed. |
| `weekStartsOn` | `0 \| 1 \| 2 \| 3 \| 4 \| 5 \| 6` | `1` | The first day of the week for `thisWeek`, `lastWeek` and `nextWeek`. 0 is Sunday. |
| `floatingOperator` | `boolean` | `false` | A condition picker beside the floating filter box. The box then holds only the value, so `>` is not read as a condition. `between` takes `5..10`. The picker offers the same conditions as the menu, and the box and picker follow filters set elsewhere. A column with several filters, or a set filter, falls back to the usual box. |
| `control` | `FilterControl` | none | Replaces the condition tab. `'slider'` is two range inputs over the column's lowest and highest number and sets `between`. `'dateRange'` is From and To dates, and a list of named ranges when `relativeDates` is on. `'autocomplete'` is a box with the column's values as suggestions: a name from the list sets `equals` and other text sets `contains`. `'checkbox'` cycles any, ticked and not ticked on a boolean column. The value list tab is not offered. |
| `values` | `Array<unknown \| FilterValueOption> \| ((params: FilterValuesParams) => Promise<Array<unknown \| FilterValueOption>>)` | the column's values | The value list, in your order and with your labels. An entry is a value, or `{ value, label }`. A function is called when the menu opens and again 250 ms after the user stops typing in the search box, with the text typed. It is meant for a server, which narrows the list. It shows a loading line, and an error line with Retry. An answer to an older call is dropped. Ticking a value keeps the values in the filter that the answer does not list. With `values`, the list tab is always offered, and server-side grids get a list too. |
| `valueCounts` | `boolean` | `false` | Show how many rows hold each value, among the rows the column's own filter is not hiding. It reads every row when the menu opens and when other filters change. Server-side grids show no counts. |
| `valuesFollowFilters` | `boolean` | `false` | List only the values that some row passing the other filters and the quick search still holds, so the list shrinks as other filters change. A value the column's own filter names stays listed, so it can be changed. It reads every row when the menu opens and when other filters change. Not for server-side grids or a `values` function. |
| `multi` | `boolean` | `false` | The filter menu shows the value list and the conditions together, and both filter the column, so a row must pass both. They are stored as two filters on the column: a set filter (`in` or `notIn`) and a condition filter. Without it the menu has a tab for each and keeps one. Ignored with `control` or a `filterComponent`. |
| `valueTree` | `boolean \| ((value: unknown) => string[] \| null)` | `false` | Show the value list as a tree, with a three-state box on every node. `true` groups a date column as year, month and day. A function gives the path of a value from the top down, such as `['Europe', 'Ireland']`, or `null` to list the value at the top by itself. A branch box ticks every value under it. The filter is the same `in` or `notIn` filter. Searching opens the tree and keeps matching branches. With `valueCounts`, a branch shows the rows under it. The tree follows the ARIA tree pattern: Tab reaches one item, Up and Down move through the open items, Home and End go to the first and last, Right opens a branch or goes to its first child, Left closes a branch or goes to its parent (Right and Left swap in a right-to-left grid), and Space ticks or unticks the item and everything under it. Not for a `values` function. |

A `relative` condition is stored as `{ operator: 'relative', value: 'thisWeek' }`. It is read when the filter runs, from the local date, as a range of whole days. It works on `date` and `datetime` columns, and a `datetime` compares days. A filter kept over midnight moves to the new day the next time the grid filters or asks for rows. A server-side grid sends it as it is, and your data source works out the dates. A new day counts as a new query, so cached blocks and the data source `cache` are not reused across midnight. `@cobalt-grid/sync` sends the dates the name covers today, counting weeks from the column's `filterParams.weekStartsOn`. A name that is not a `RelativeDate` matches nothing, and `getFilterProblems` reports `unknownRelativeDate`.

`GridOptions.ignoreAccents`, `searchOptions` and `externalFilter` are grid-wide. `searchOptions` is a `QuickSearchOptions`:

| Setting | Type | Default | Description |
| --- | --- | --- | --- |
| `match` | `'all' \| 'any'` | `'all'` | `'all'`: every word must be found in the row. `'any'`: one word is enough. |
| `phrases` | `boolean` | `false` | Read `"two words"` as one term. Without it quotes are plain characters. |
| `exclude` | `boolean` | `false` | Read `-word` as a word the row must not hold. `-"two words"` leaves out a phrase. A lone `-` is plain text. A search of exclusions only keeps every other row. |
| `columns` | `ColumnKey[]` | every column with text | Search only these columns. |
| `mode` | `'exact' \| 'fuzzy'` | `'exact'` | `'fuzzy'` finds a word that holds typos: letters wrong, missing or added. See [Fuzzy search](#fuzzy-search). |
| `typos` | `number` | by length | With `mode: 'fuzzy'`, the most typos one word may hold. Default 0 for a word of under 4 letters, 1 for under 8, and 2 for longer. |
| `rank` | `boolean` | `false` | Orders the rows that match by how well they match, best first. See [Ranking search results](#ranking-search-results). |

Search matches the text the cells show, without case. With `match: 'any'` and exclusions, a row needs one of the words and none of the excluded ones. Server-side grids send the typed text as it is in `quickSearch`, and your data source decides what it means.

`externalFilter` is your own test, called once per row each time the rows are filtered. Keep it cheap, and keep its identity steady with `useCallback` or a function outside the component, because a new function filters again. When what it reads changes without the function changing, call `engine.refreshExternalFilter()`.

```tsx
const [region, setRegion] = useState('EMEA');
const onlyRegion = useCallback((row: GridRow<Sale>) => row.data.region === region, [region]);
<CobaltGrid rows={sales} columns={columns} externalFilter={onlyRegion} ignoreAccents searchOptions={{ match: 'any', phrases: true, exclude: true }} />
```

The custom element's filter menu does not show these buttons, controls, value lists or the condition picker. The match rules of a column's `filterParams` still apply to its filters.

### Fuzzy search

`searchOptions={{ mode: 'fuzzy' }}` makes quick search find a word that holds typos. Each word may be found with letters wrong, missing or added, so `alexandar` finds Alexander. A word of under 4 letters must match exactly, one of 4 to 7 letters may hold 1 typo, and a longer one 2. `typos` sets the most for every word. A word of over 30 letters must match exactly. A word never matches across two cells. Words to leave out with `exclude` must still be there exactly, and `match`, `phrases` and `columns` work as before.

The matcher takes one pass over each row's text whatever the word, and runs on 100,000 rows of two short columns in under 100 ms in the tests. Its code loads with the row features, just after the grid is drawn. Until it has loaded the search is exact, and the rows are filtered again when it arrives. It does not order rows by how close they are: rows stay in the grid's own order.

### Filter model and SQL

`@cobalt-grid/core/filter-sql` turns the grid's filters into data a server can read, and into a parameterised SQL WHERE clause. It is not part of the main entry.

A `FilterModel` is `{ version: 1, filters, compoundFilter?, quickSearch? }`. It is plain JSON, and the same shape as the filter part of a `ServerBlockRequest`, so a request body can go straight in. `createFilterModel(query)` makes one from a grid state or any object that holds some of the three. `version` is optional on input and must be `1` when given. A model of another version is refused.

| Function | Signature | Notes |
| --- | --- | --- |
| `createFilterModel` | `(query: { filters?, compoundFilter?, quickSearch? }) => FilterModel` | Writes the versioned model. An empty compound filter and an empty search are left out. |
| `filterModelToAst` | `(model: unknown, options: FilterSqlOptions) => FilterAst \| null` | Checks a model that may be untrusted JSON, and returns a tree of tests a data source can walk. `null` when nothing is filtered. Throws `FilterModelError` for what it cannot trust. |
| `filterAstToSql` | `(ast: FilterAst \| null, options: { dialect: SqlDialect; paramOffset?: number }) => { sql: string; params: unknown[] }` | Writes the SQL for an AST. |
| `filterModelToSql` | `(model: unknown, options: FilterSqlOptions & { dialect: SqlDialect; paramOffset?: number }) => { sql: string; params: unknown[] }` | Both steps. `sql` goes after `WHERE`, and is `1 = 1` when nothing is filtered. |

```ts
import { filterModelToSql } from '@cobalt-grid/core/filter-sql';

const { sql, params } = filterModelToSql(body, {
  dialect: 'postgres',
  columns: {
    name: { type: 'text', searchable: true },
    qty: { type: 'number' },
    shipped: { type: 'date', name: 'orders.shipped_on' },
  },
});
const rows = await db.query(`SELECT * FROM orders WHERE ${sql} LIMIT 100`, params);
```

`FilterSqlOptions`:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `columns` | `Record<string, FilterSqlColumn>` | required | The columns a model may name, by key. A key that is not here is refused, so list only the columns the caller may read. `FilterSqlColumn` is `{ type: 'text' \| 'number' \| 'boolean' \| 'date', name?, searchable?, weekStartsOn? }`. `name` is the database column, default the key, and may be `table.column`. It must be letters, digits and `_` in dot separated parts, and is quoted for the dialect. `searchable` puts a text column in quick search. |
| `dialect` | `'postgres' \| 'mysql' \| 'sqlite' \| 'mssql'` | none | Needed by `filterModelToSql`. Sets the quoting and the placeholders: `$1`, `?` or `@p1`. |
| `allowRegex` | `boolean` | `false` | Allow the `regex` operator, on `postgres` and `mysql` only. The pattern is the database's own, so bound its cost yourself. |
| `search` | `{ match?: 'all' \| 'any' }` | `'all'` | How quick search combines its words. |
| `now` | `Date` | now | What counts as today for `relative` filters. |
| `maxConditions` | `number` | `500` | A model with more conditions is refused. |
| `maxDepth` | `number` | `16` | A compound filter nested deeper is refused. |
| `paramOffset` | `number` | `0` | Continues the numbering of placeholders in a query you have started. |

A model that binds more than 2000 values in all, such as several long lists, is refused. This limit is fixed.

The operators and the column types they take are those of the [operator table](PROTOCOL.md#filtering), and a test keeps the two in step. Rules:

- Every value is a bound parameter. A column name never comes from the model: it comes from `columns`. A `contains`, `startsWith` or `endsWith` value has `%` and `_` escaped.
- A blank cell is `NULL`, and for a text column also `''`. It passes `isEmpty` and fails the other operators, as in the table. `in` and `notIn` follow the table for `null` members.
- Values are checked against the column type: a number column takes numbers or numeric text, a date column takes `yyyy-mm-dd` text or a `Date`, a boolean column takes booleans. Databases with no boolean type get `0` and `1`.
- `between` puts the lower value first. A `relative` filter becomes a `between` over the days it covers today.
- Text conditions ignore case unless `caseSensitive` is `true`. They use `LOWER` on both sides, so SQLite folds ASCII letters only.
- Several conditions on one column, and compound filters, become `AND` and `OR` groups with brackets. A column's own operator, `custom` and anything else that is not in the table is refused.
- Quick search is each word matched against every `searchable` column with `LIKE`, words joined by `AND` or `OR`.

`FilterModelError` carries a message that is safe to return to the caller as a `400`.

| Name | Description |
| --- | --- |
| `FILTER_MODEL_VERSION` | The version `createFilterModel` writes, `1`. |
| `FILTER_SQL_OPERATORS` | The operators and the column types each takes, as in the protocol's operator table. |
| `FilterSqlType` | `'text' \| 'number' \| 'boolean' \| 'date'`. |
| `FilterSql` | `{ sql: string; params: unknown[] }`. |
| `FilterAst` | A `FilterAstCondition`, a `FilterAstSearch` or a `FilterAstGroup`. |
| `FilterAstCondition` | `{ kind: 'condition', colKey, column, type, operator, value?, valueTo?, caseSensitive }`. `column` is the database name. A `relative` operator is already a `between`. `in` and `notIn` hold an array. |
| `FilterAstSearch` | `{ kind: 'search', words: string[], match: 'all' \| 'any', columns: string[] }`. `columns` are database names. |
| `FilterAstGroup` | `{ kind: 'and' \| 'or', nodes: FilterAst[] }`. |
### Sort types and the step after sorting

A column sorts text and numbers in natural order unless you say otherwise. `sortType` names another way:

| Name | Order |
| --- | --- |
| `'natural'` | The default: numbers inside text count as numbers, case and accents are ignored. |
| `'caseInsensitive'` | Plain text order without case. `a10` comes before `a2`. |
| `'alphanumeric'` | Runs of digits compare as numbers and the rest as text without case. `v2` comes before `v10`, and text comes after a number. |

Add your own with the grid's `sortTypes`, a map from name to a comparator that takes `(a, b, rowA, rowB)`. A blank value is placed before the comparator is called, as with a column `comparator`, which wins over `sortType`. An unknown name sorts as `'natural'`. Keep the `sortTypes` object steady between renders, because a new one sorts again.

`postSort(rows, { sortModel, columns, quickSearch })` runs after sorting, with or without a sort, on the filtered rows and before grouping and paging. Return the rows in the order to show, for example to keep a total row last. A result that is not an array is ignored. Call `engine.setSortOptions` again after something it reads has changed. In the React grid the engine gets a function that never changes and calls your latest one. Adding or removing `postSort`, or the names in `sortTypes`, sorts again. A new inline function does not, so call `engine.setSortOptions` when what it reads has changed.

```tsx
const sortTypes = { length: (a: unknown, b: unknown) => String(a).length - String(b).length };
<CobaltGrid rows={rows} columns={[{ key: 'name', title: 'Name', sortType: 'length' }]} sortTypes={sortTypes}
  postSort={(rows) => [...rows.filter((r) => !r.data.isTotal), ...rows.filter((r) => r.data.isTotal)]} />
```

Named sort types, `postSort` and ranking load with the row features, which load when the page is quiet or when one of these is used. Until they arrive the rows sort the plain way, and then sort again. The public `sortRows` function does not read `sortType`.

### Ranking search results

With `searchOptions: { rank: true }`, the rows that match a quick search are ordered by how well they match, best first. Each search word scores 3 when it is the whole text of a cell, 2 when the text starts with it and 1 when it is found inside the text, taking the best cell. A row's score is the sum over the words. More matching cells breaks a tie, and then the column sort does. It is off by default, needs a search, and does nothing for a server-side grid, where your data source decides the order.

### Keeping computed values

A column with `cacheValue: true` keeps what its `valueGetter` (or `expression`) gives for each row until that row changes. Sorting, filtering, drawing and export then read it from memory. An edit replaces the row, so only that row is worked out again. Use it only when the value depends on the row alone. A value that reads other rows, a `context` that changes without `setContext`, or anything outside the grid goes stale, so call `engine.invalidateCaches()` after such a change. It pays when the getter costs more than about a microsecond: `scripts/benchmark.mjs` sorts and filters 100,000 rows four times on a getter of about that cost and takes 280 ms without it and 120 ms with it. A getter that costs less is faster without the cache.

### Sorting, filtering and grouping in a worker

`sortWorker` moves the sort of a large row set off the page, and with `filter` and `group` its filters and groups too. Opt in with a worker that runs `@cobalt-grid/core/data-worker`:

```ts
const worker = () => new Worker(new URL('@cobalt-grid/core/data-worker', import.meta.url), { type: 'module' });
<CobaltGrid rows={rows} columns={columns} sortWorker={{ worker, minRows: 50000, filter: true, group: true }} />
```

| Option | Type | Description |
| --- | --- | --- |
| `worker` | `Worker \| (() => Worker)` | The worker, or a function that makes it. |
| `minRows` | `number` | The fewest rows worth sending away. Default 50000. |
| `filter` | `boolean` | Also filter and search in the worker. Default `false`. |
| `group` | `boolean` | Also work out groups and their aggregates in the worker. Default `false`. |

State updates are asynchronous in this mode. After `setSortModel`, `setFilters`, `setQuickSearch` or `setGrouping` the setting changes at once, but the rows keep their last order, filter and groups until the worker answers, and the grid draws again then. Code that reads `visibleRows` or `filteredRowCount` straight after the call sees the old rows. The default is the synchronous path, and any job the worker cannot take runs on the page as before.

A job goes to the worker when there are at least `minRows` rows and every column it reads has a plain field and the built-in behaviour:

- Sort: no `valueGetter`, `comparator`, `sortType`, `tags` or `masked` type in the sorted columns.
- Filter: also no `valueFormatter`, `filterTest`, `isBlank` or `valueLabels` function, for the filtered columns, or for every column when there is a quick search. No `externalFilter` or `isBlank` grid option, and no fuzzy search. A column setting that is a function and does not affect what a cell holds is left out of the copy sent to the worker.
- Group: group columns with no `groupBy`, the same plain columns, and aggregate columns whose `aggFunc` is a name and that have no `totalAs`. `groupOrder`, `groupComparator`, `groupFilter`, `hideSingleRowGroups`, `groupTotals` and the open and closed state still run on the page, from the groups the worker made.

The rows go to the worker once, and again when the rows being worked on change, such as after an edit. An answer to a filter or a sort is a list of positions in rows the worker holds already, so a sort of the rows that match, and a grouping of the rows that match and are sorted, send no rows. The worker does the bucketing and the aggregates of a grouping, and the page builds the group rows from the answer. If the rows cannot be copied to the worker, or a setting of a job cannot, that job stays on the page.

While a new answer is on its way, a filter shows its last result, or all the rows before there is one, and grouping shows its last groups, or the rows ungrouped.

Measured with `node scripts/bench-sort-worker.mjs 1000000` on 1,000,000 rows of four fields, in Node with a worker thread. Milliseconds the main thread was blocked by the call, then until the rows were in place, which includes the time the main thread spent taking the answer in:

| Job | On the page, blocked | Worker, blocked | Worker, until placed (taking the answer in) |
| --- | --- | --- | --- |
| Sort, a number column, first | 174 | 408 | 1261 (18) |
| Sort, a number column, later | 174 | 5 | 273 (11) |
| Sort, a text column, first | 242 | 374 | 1259 (15) |
| Sort, a text column, later | 242 | 7 | 296 (13) |
| Filter, a number, half the rows match, first | 29 | 368 | 1016 (5) |
| Sort the rows that match | 95 | 2 | 147 (7) |
| Group the rows that match by region, closed | 194 | 6 | 299 (2) |
| Filter, a second condition on text | 98 | 2 | 180 (1) |

The first job pays for copying the rows to the worker, which blocks the page for longer than a quick filter would take on the page. After that the page is free while the worker works. A number filter that takes 30 ms on the page is not worth sending away, so use the worker for rows you filter and sort more than once, and for text and compound filters.

### Scrolling

`rowOverscan` and `columnOverscan` set how many rows and columns are drawn beyond the visible ones. A larger number draws more at once and shows fewer blank areas in a fast scroll. `alwaysShowScrollbars` keeps the scrollbars on screen, in place of the thin ones some systems fade out. `scrollAxisLock` keeps a wheel or trackpad gesture on the direction it started in, so a little sideways drift while scrolling down does nothing. The direction frees itself 160 ms after the last wheel event. A pinch zoom (Ctrl and wheel) is left alone. These two load with the extras part.

### Title bar

`titleBar` draws a bar above the toolbar:

| Field | Type | Description |
| --- | --- | --- |
| `title` | `ReactNode` | The heading. |
| `subtitle` | `ReactNode` | A line of smaller text under it. |
| `children` | `ReactNode \| ((api: CobaltGridApi<T>) => ReactNode)` | Your own content between the title and the buttons. |
| `actions` | `TitleBarAction<T>[]` | Buttons at the end of the bar. |

A `TitleBarAction` is `{ key, label, icon?, iconOnly?, onClick(api), disabled? }`. `icon` is the name of one of the grid's icons. With `iconOnly` the label is the accessible name and the tooltip. `disabled` is a boolean or a function of the api. The bar is not part of a server render. An empty bar of the same height holds its place until the code has loaded.

### Pop-ups

`popups` shows your content in a pop-up on a body cell, a row or a header:

| Field | Type | Description |
| --- | --- | --- |
| `trigger` | `'hover' \| 'click'` | `'hover'` (default) opens after the pointer rests on the target and closes when it leaves the grid or the grid scrolls. `'click'` opens on a click. |
| `delay` | `number` | Milliseconds the pointer rests before a hover pop-up opens. Default 400. |
| `cell` | `(params: CellPopupParams<T>) => ReactNode` | Content for a body cell: `{ row, column, rowIndex, colIndex, value, api }`. Return nothing for no pop-up. |
| `row` | `(params: { row, rowIndex, api }) => ReactNode` | Content for a row, shown over any cell that `cell` gave nothing for. |
| `header` | `(params: HeaderPopupParams<T>) => ReactNode` | Content for a column header: `{ column, colIndex, api }`. |

A pop-up sits under its target, stays inside the window, and closes on a press outside it and on Escape. Use the `click` trigger for a pop-up with buttons or links, because a hover pop-up closes a moment after the pointer leaves the grid, unless the pointer is on the pop-up. A hover pop-up does not take focus. For your own trigger, call `api.showPopup(target, content, { label })`. `target` is an element, or `{ x, y }` in window coordinates, and `label` names the pop-up for screen readers. `api.hidePopup()` closes it.

### Menus on group rows, group headers and empty space

A right click on a group row opens the cell menu with four entries first: `groupToggle` (Collapse group or Expand group), `groupExpandAll`, `groupCollapseAll` and the separator `separatorGroupRows`. `contextMenuItems` can change them like the others.

`groupHeaders.menu` adds a menu to the group headers above the columns. Its entries are `toggleGroup` (when the group can close), `autosizeGroup`, `hideGroup` and, with `rename`, `renameGroup`. Pass a function to change them: it gets the `GroupHeaderParams` and the entries, and returns the whole list.

`emptyAreaMenu` opens a menu for a right click on the empty space of the grid: below the last row, or beside the columns. Its entries are `clearFilters` and `clearSort` (when they apply), `autosizeAll`, `separatorExport`, `exportXlsx` and `exportCsv`. Pass a function to change them: it gets `{ api, x, y }` and the entries. A click on a cell keeps the cell menu.

### Menu, dialog and tree parts

`@cobalt-grid/react/ui` exports the grid's own menu, a dialog and a tree, in the grid's look. Import the grid's stylesheet too, and put them inside `GridTheme` or give `Dialog` a `theme`.

| Export | Description |
| --- | --- |
| `GridTheme` | `{ theme?, dir?, className?, style?, children }`. A wrapper that carries the theme's colours, fonts and sizes, so `Menu`, `Tree` and your own markup that uses the `--cg-` variables look like the grid. |
| `Menu` | The grid's menu. `{ items: MenuEntry[], onDone, allowShiftTab? }`. It has the ARIA menu pattern, submenus, type-ahead and the arrow keys. It does not float: place it yourself. `onDone` is called after an entry runs, and on Tab. See [MenuEntry](#menuentry). |
| `tidyEntries(items)` | Drops separators that lead, trail or follow another separator. |
| `Dialog` | A modal dialog in a portal. See the table below. |
| `Tree` | A tree with the ARIA tree pattern. See the table below. |

`Dialog` props: `open`, `onClose` (Escape, and a press on the backdrop), `title`, `footer`, `theme` (default `'obsidian'`), `dir`, `disableBackdropClose`, `label` (the name when there is no `title`) and `children`. It takes focus when it opens, keeps Tab inside it and gives focus back when it closes. A `data-autofocus` element inside gets the focus first.

`Tree` props: `nodes` (`TreeNode[]`, each `{ id, label, children?, disabled? }`), `expanded` and `onExpandedChange` (`expanded` alone sets the open nodes on mount and again when it changes, with the callback it is controlled), `defaultExpanded`, `selected` and `onSelect(id, node)` (the same rule), `label` and `className`. Arrow Up and Down move between nodes. Right opens a node or moves into it, Left closes it or moves to its parent, in a right-to-left layout the other way round. Home and End go to the ends, and Enter or Space chooses the node.

### Bundle size and loading parts

A page pays for a feature when it uses it. The large features (formulas, the export writers, grouping, pivot, tree data, master-detail and server rows, and the menus, filters and chart code of the React grid) are separate files that a bundler loads when first needed, and `preload()` loads them early. Measured with esbuild splitting on the built packages, minified and gzipped:

| Import | Loaded at once | Loaded later |
| --- | --- | --- |
| `import { GridEngine } from '@cobalt-grid/core'` | about 36 KB gzipped | the export writers, the row features and the other parts, when used |
| the same, plus `exportToCSV` | about 37.6 KB (1.5 KB more) | the same |
| `import { CobaltGrid } from '@cobalt-grid/react'` | about 140 KB, with React left out | formulas, export, row features, filtering and sorting, menus, filters, charts and the rest, when used |

So an app that never uses formulas, export, pivot or charts does not download them, and no extra import is needed for that. What an import cannot drop: the engine still holds the state of those features (for example `pivot` in `GridState`), and a bundler that cannot split files, such as one that builds a single script, puts the on-demand parts into the one file. Both parts and the first-load size are checked by `scripts/size.mjs`. The open question of separate public entry points for each feature is item 6.2 of the roadmap. `@cobalt-grid/core/legacy-excel`, `@cobalt-grid/core/link`, `@cobalt-grid/react/parts`, `@cobalt-grid/react/ui`, `@cobalt-grid/react/devtools`, `@cobalt-grid/react/theme` and `@cobalt-grid/react/designer` already are.

### Filtering and sorting load as a part

The code that filters, searches and sorts rows is the part `'pipeline'`. A grid with no filter, no quick search and no sort never needs it, and the grids ask for it at idle so it is there before a user sorts. A grid made with a filter, a quick search or a sort on asks for it in the same turn, in its first render in React and as it connects in the element. When a filter, a quick search, an `externalFilter` or a sort is on and the part has not loaded, the rows are pending. They show as they are, not yet filtered or sorted, and `engine.isLoadingParts()` is `true`. The selection, the active cell, the editing cell and the page index are kept. When the part arrives the rows are laid out again and subscribers are told. A grid with rows to show draws no loading overlay for this.

This means `getState()` straight after `setFilters`, `setQuickSearch`, `setSortModel` or `toggleSort` can hold unfiltered or unsorted rows until the part has loaded. `engine.ready()` resolves when no part is loading, so the rows are filtered and sorted and the columns are read. It rejects with the error when a part could not be loaded. The exports and select all wait for it. Once it has, every call gives its rows in the same turn, as before. Wait with `await preload('pipeline')` from `@cobalt-grid/core` where that matters, for example before a test reads the rows.

A grid that groups, shows tree data or pivots, and has its grouping code loaded, does not wait for this part. That code filters and sorts its own rows. Such a grid is never pending for a filter, a quick search or a sort. The rows are the same as with the part loaded.

A server render of a grid whose first state has a sort, filters or a quick search writes sorted and filtered markup only when the part has loaded there, for example after `await preload('pipeline')`. Without it the server writes the rows unfiltered and unsorted, with `isLoadingParts()` `true`. In React the server writes the grid's id on the grid root as `data-cg-parts`, followed by the word `pipeline` when this part laid out the rows. The browser's first render lays out the same rows, whatever it has loaded. When the server used a part this page has not loaded, the grid starts loading it and the server markup stays as it is, without a hydration warning, until the part arrives. Then the grid takes over. When the page has a part the server did not use, the first render shows the rows pending as the server wrote them, and the grid lays them out as they are right after hydration. If the part cannot be loaded, the first render lays out its own rows and React may report a hydration mismatch. `preload('pipeline')` before hydrating avoids any wait, and `preload()` with no names includes it. Only `CobaltGrid` does this. A grid built on `useCobaltGrid` alone must still load the part before it hydrates. The element has no server render.

Some calls answer from what has loaded. `getFilterFacets` gives empty counts until the part has loaded and then the real ones. `getFilterProblems` finds an unknown column or operator at once, and the invalid regex, refused regex, unreadable `between` and unknown relative date problems when the part has loaded. `restoreState` needs no part. It drops an unknown column or operator as before. The standalone `filterRows`, `sortRows` and `validateFilter` are plain functions and need no part.

A grid given no columns reads them from the rows with the part `'infer'`. It loads when such a grid is made, and the grid has no columns until it has arrived, then draws again. `restoreState` called meanwhile waits for the columns, then applies the whole state, so a saved sort, filter, pin or order is not dropped. Its report is empty at that call. A server render of a grid without columns needs `await preload('infer')` first, or it writes no columns. The same name works in `@cobalt-grid/react`, where it also loads the code that reads column types for `inferTypes`. `inferColumnsFromRows` itself is a plain function and needs no part.

A part that fails to load is tried again after 0.4, 1.5 and 4 seconds. After the last try the engine keeps the error, `engine.getPartError()` returns it, `isLoadingParts()` is `false` and subscribers are told. The rows stay as they are, usable and not filtered or sorted, and the React grid and the element show a slim notice bar above the grid with the message and a Retry button. The bar does not cover the rows. It is announced once as an alert, then it stays as a status. `engine.retryParts()` tries again, and `engine.ready()` rejects until it works. A server-side block error still covers the rows.

The calls that read rows at once, `forEachFilteredRow`, `getSelectAllRows` and the `processedRows` of the state, read the rows that are shown. While a part is pending or has failed with a filter, a quick search or a sort on, those rows may be unfiltered and unsorted. They are right once `await engine.ready()` has resolved. The grid's own paths that act on filtered rows wait for it, or do nothing if it rejects. These are select-all, the header check-all box, the exports, print, copy as Markdown and the pivot Excel export. Do the same in your own code before a bulk action.

## Renderer, editor and menu types

### CellRendererParams

| Field | Type | Description |
| --- | --- | --- |
| `value` | `unknown` | The value. For formula cells this is the computed result. |
| `formattedValue` | `string` | Output of `valueFormatter` or the data type formatter. |
| `row` | `GridRow<T>` | The row. |
| `column` | `ColumnDef<T>` | The column. |
| `rowIndex` | `number` | Index in `state.visibleRows`. |
| `colIndex` | `number` | Index in `state.visibleColumns`. |
| `context` | `unknown` | The grid's `context` prop. |

### GroupRowRendererParams

| Field | Type | Description |
| --- | --- | --- |
| `row` | `GridRow<T>` | The group row. |
| `rowIndex` | `number` | Index in `state.visibleRows`. |
| `value` | `unknown` | The value the group is made of. `null` or empty for the blank group. |
| `field` | `string \| undefined` | Key of the column the group is made from. |
| `title` | `string` | Title of that column. |
| `count` | `number` | Rows under the group. |
| `depth` | `number` | Nesting level, from 0. |
| `expanded` | `boolean` | Whether the group is open. |
| `toggle` | `() => void` | Opens or closes the group. |
| `aggregates` | `T` | The group's aggregates, by column field. |

### ExpandIconParams

What `renderExpandIcon` is given.

| Field | Type | Description |
| --- | --- | --- |
| `row` | `GridRow<T>` | The group, tree or master row. |
| `rowIndex` | `number` | Index in `state.visibleRows`. |
| `kind` | `'group' \| 'tree' \| 'detail'` | What the mark opens. |
| `expanded` | `boolean` | Whether it is open. |
| `loading` | `boolean` | A tree node whose children are loading. |
| `failed` | `boolean` | A tree node whose children failed to load. |
| `defaultNode` | `React.ReactNode` | The mark the grid draws. |

### FindBarRenderParams

What `renderFindBar` is given: `api`, `defaultNode`, and the find's state and controls.

| Field | Type | Description |
| --- | --- | --- |
| `query` | `string` | The text being found. |
| `onQuery` | `(text: string) => void` | Sets the text. The search runs as it changes. |
| `count` | `number` | Matches found so far. |
| `index` | `number` | The current match from 0, or -1. |
| `done` | `boolean` | False while the search is still running. |
| `capped`, `cap` | `boolean`, `number` | True when more matches were found than `cap`, the most that are kept. |
| `onNext`, `onPrev` | `() => void` | Step to the next or previous match. |
| `onClose` | `() => void` | Closes the find and clears its marks. |
| `focusTick` | `number` | Goes up each time Ctrl+F is pressed, to put the cursor back in your box. |

### FloatingFilterParams

What `renderFloatingFilter` is given for one column.

| Field | Type | Description |
| --- | --- | --- |
| `column` | `ColumnDef<T>` | The column. |
| `colIndex` | `number` | Its index among the columns drawn. |
| `filter` | `ColumnFilter \| undefined` | The filter on the column when it is one condition. |
| `filters` | `ColumnFilter[]` | Every filter on the column. |
| `setFilter` | `(filter: ColumnFilter \| null) => void` | Sets the column's filter. `null` clears it. |
| `api` | `CobaltGridApi<T>` | The grid's api. |
| `defaultNode` | `React.ReactNode` | The box the grid draws. |

### CellEditorParams

| Field | Type | Description |
| --- | --- | --- |
| `value` | `unknown` | The raw value. The formula text when the cell holds a formula. |
| `initialText` | `string \| null` | The character typed to start editing, or `null`. |
| `row` | `GridRow<T>` | The row. |
| `column` | `ColumnDef<T>` | The column. |
| `commit` | `(value: unknown, move?: EditMove) => void` | Saves and closes. String values are coerced by column type, as for the built-in editor. |
| `cancel` | `() => void` | Closes without saving. |
| `error` | `string \| undefined` | Set when `invalidEdits="block"` refused the last commit. The editor is still open. Show the message. |
| `errorTick` | `number \| undefined` | Goes up each time a commit is blocked. A custom editor that stops after one `commit` should accept another when this changes, and take focus back. |
| `autoFocus` | `boolean \| undefined` | In row editing, `true` for the editor that should have focus. Focus when it becomes `true`. |
| `rowMode` | `boolean \| undefined` | `true` in row editing. Then `commit` keeps the value as a draft and the editor stays open. `move` of `'right'` or `'left'` goes to the next or previous editor. `'down'` or `'up'` saves the row. |
| `draft` | `unknown` | In row editing, the value this editor held before it scrolled out of view, if any. |
| `onDraft` | `(value: unknown) => void \| undefined` | In row editing, call it as the editor's value changes, so the value survives scrolling out of view. |
| `cancelOnBlur` | `() => boolean \| undefined` | Call it when the editor loses focus to something else. When it answers `true` (the grid's `editBlur="cancel"`), call `cancel` and not `commit`. |
| `commitRange` | `(value: unknown) => void \| undefined` | Present with `fillSelectionOnCtrlEnter`. For Ctrl or Cmd with Enter: saves the value into every editable cell of the selection, as one undo step. Absent in row editing. With one cell selected it saves that cell. |
| `assist` | `FormulaAssistContext \| undefined` | For the built-in editor only: the hooks for formula help, which a custom `cellEditor` can ignore. See [Typing a formula](#typing-a-formula). |
| `context` | `unknown` | The grid's `context` prop. |

`EditMove` is `'down' \| 'up' \| 'right' \| 'left' \| null`. It moves the active cell after the edit.

### Searchable drop-down

A column with `searchable: true` and `options`, or with `loadOptions`, edits in a combobox. Its code loads the first time one opens, as menus and charts do, and `preload('search')` loads it early. The list opens in a popover beside the cell, so the grid never clips it. It follows the cell as the grid scrolls, opens above when there is no room below, lines up with the start edge of the cell in right-to-left grids and uses the cell's drawn position under zoom.

With `options` and `searchable`, typing narrows the list to labels that contain the text, ignoring case. With `loadOptions`, the editor asks for the list when it opens and then a quarter of a second after typing stops, with the text typed. It shows a loading line, an empty line, or an error line with a Try again button. An answer to an older query is dropped. `loadOptions` also fills the label of the current value when the answer holds it. The cell value is the chosen option's `value`.

The input has `role="combobox"` with `aria-expanded`, `aria-controls`, `aria-activedescendant` and `aria-autocomplete="list"`. The list is a `listbox` of `option`s. A hidden status line announces loading, the number of options, no matches and errors. Keys are in [Keyboard](KEYBOARD.md#editing).

### Ready-made editors

Set `editor` on a `CobaltGridColumn` to open one of these in place of the plain box. Their code loads the first time one opens, or sooner with `preload('editors')`. Each takes the column's `editable` and goes through the same checks as any edit, so `onBeforeCellChange`, `invalidEdits`, undo and `onCellEditStop` all work. Each follows `editBlur` and `editEnterMoves`.

| `editor` | What it is | Stores |
| --- | --- | --- |
| `'largeText'` | A multi-line box in a pop-up under the cell. Enter saves, Shift + Enter adds a line. The hint is read out with the box. | Text |
| `'slider'` | A range slider with its value beside it, from `min` to `max` (default 0 to 100) in `step`s. | A number |
| `'stepper'` | A number box with a minus and a plus button. Up and Down also step. `step` defaults to 1, and `min` and `max` apply. | A number |
| `'color'` | A colour swatch and a box for the colour text. | The text, such as `#ff8800` |
| `'mask'` | A text box that fits what is typed to `mask`. | The masked text, even when it is not complete |
| `'multiSelect'` | A list of the column's `options` with a tick on each picked one. Space ticks, Enter saves, arrows move. | An array of option values, in the order of `options` |

A time of day already has an editor: use `dataType: 'time'`, which opens the browser's time input. For `multiSelect` use `dataType: 'object'`. Such a column shows the labels of its option values in the cell, joined by commas, in copy, find and exports. A saved selection that matches what was there leaves the cell as it was and adds no undo step. Every editor is named after the column title. The list editor is a combobox with a status line that says how many are picked.

**Several cells at once.** With `fillSelectionOnCtrlEnter`, Ctrl or Cmd + Enter in any built-in or ready-made editor saves the value into every editable cell of the selection, as one undo step and one `onCellValueChanged`. Each cell is parsed by its own column and goes through `onBeforeCellChange` with source `'edit'`. Cells that cannot be edited, boolean cells and sparkline cells are skipped. With `invalidEdits="block"` a value that fails keeps the editor open. It does nothing different with one cell selected. In row editing it is the same as Enter. Without the prop it is the same as Enter in every editor.

### Bulk edits from code

`api.applyEdits(changes, options?)` writes many cells at once, checked as a user edit would be and as one undo step. Each change is `{ rowId, colKey, value }`. A value is parsed as typed text is, so a formula can be given as A1 text. A change that holds the value already, or names a row or column the grid does not have, is left out.

```ts
const result = api.applyEdits(
  [
    { rowId: 1, colKey: 'qty', value: 5 },
    { rowId: 2, colKey: 'qty', value: -1 },
  ],
  { undoLabel: 'Import stock' }
);
// result.invalid: [{ rowId: 2, colKey: 'qty', message: '...' }]
```

`ApplyEditsOptions`:

| Field | Type | Description |
| --- | --- | --- |
| `validate` | `boolean` | Default `true`. Each change goes through `onBeforeCellChange` with source `'api'`, then the column validators and the unreadable-entry check, whatever `invalidEdits` says. A read-only grid refuses every change. With `false` the changes are written as they are, still as one undo step. |
| `undoLabel` | `string` | The name of the undo step. Default `'Bulk Edit'`. |

The result is a `CellEditsResult`: `{ ok, mutations, invalid, refused, requested }`.

Changes that are refused or invalid are left out and the rest are written. `ok` is true when none was refused or invalid. `mutations` lists the cells written. `refused` counts the cells `onBeforeCellChange` refused. `invalid` lists the cells that failed a check, each with `rowId`, `colKey` and `message`. One `onCellValueChanged` and one audit entry cover the whole call. With `onCellEditRequest` the app gets one request and nothing is written, and `requested` is true. With `holdEdits` the cells are held. Column `onEditCascade` does not run.

### ContextMenuParams

| Field | Type | Description |
| --- | --- | --- |
| `row` | `GridRow<T> \| undefined` | Row under the pointer. |
| `column` | `ColumnDef<T> \| undefined` | Column under the pointer. |
| `rowIndex` | `number` | Index in `visibleRows`. |
| `colIndex` | `number` | Index in `visibleColumns`. |
| `api` | `CobaltGridApi<T>` | The grid API. |

### PivotDrillParams

| Field | Type | Description |
| --- | --- | --- |
| `row` | `GridRow<T>` | The pivot row. It can be a subtotal row or the grand total. |
| `column` | `ColumnDef<T>` | The column of the cell. A column the pivot made gives the records of that cell. A row group column gives every record of the row. |
| `records` | `GridRow<T>[]` | The records the cell was made from, after the pivot's filters, in the order the pivot read them. |
| `api` | `CobaltGridApi<T>` | The grid API. |

### ColumnMenuParams

| Field | Type | Description |
| --- | --- | --- |
| `column` | `ColumnDef<T>` | The column whose menu opens. |
| `colIndex` | `number` | Index in `visibleColumns`. |
| `api` | `CobaltGridApi<T>` | The grid API. |

### MenuEntry

`MenuEntry` is a union of an item and a separator. The built-in cell menu holds Copy, Copy with headers, Cut, Paste, Clear cells, Chart selection (when `enableCharts`), and the Excel and CSV exports. Use `contextMenuItems` to add, remove or replace entries.

| Variant | Field | Type | Description |
| --- | --- | --- | --- |
| item | `kind` | `'item'` | Optional. |
| item | `key` | `string` | Optional stable name. Every built-in entry has one. |
| item | `label` | `string` | Required. |
| item | `onSelect` | `() => void` | Runs when the item is chosen, and then the menu closes. Not needed for an item with `items`. |
| item | `items` | `MenuEntry[]` | Makes the item open a submenu. |
| item | `icon` | `IconName` | Optional. Ignored when `checked` is set. |
| item | `shortcut` | `string` | Optional text on the right. |
| item | `checked` | `boolean` | Shows a tick in the icon slot. |
| item | `disabled` | `boolean` | Greys the item. |
| item | `danger` | `boolean` | Uses the danger colour. |
| separator | `kind` | `'separator'` | A divider. |
| separator | `key` | `string` | Optional stable name. |

#### Menus

`contextMenuItems(params, defaults)` and `columnMenuItems(params, defaults)` get the built-in entries and return the whole list, so you can remove, reorder, change or add entries. A separator that ends up first, last or next to another separator is left out.

Keys of the cell menu: `copy`, `copyWithHeaders`, `cut`, `paste`, `clearCells`, `selectToHere`, `fillDown`, `fillUp`, `fillRight`, `fillLeft`, `insertRowAbove`, `insertRowBelow`, `deleteRows`, `moveRowUp` and `moveRowDown` (with `enableRowDrag` or `enableRowActions`), `rowTaller`, `rowShorter` and `rowResetHeight` (with `enableRowResize`), `chartRange`, `pivotShowRecords`, `refresh` (with `onRefresh`), `exportXlsx`, `exportCsv`, and the separators `separatorExtend`, `separatorFill`, `separatorRows`, `separatorRowActions`, `separatorRowHeight`, `separatorPivot`, `separatorChart`, `separatorRefresh`, `separatorExport` and `separatorCustom`. Entries are present only when they apply: the row entries are missing for group rows and server-side data, `chartRange` needs `enableCharts`, and a fill entry shows when the selection has more than one row or column along that way, and `selectToHere` shows when it would change the range. Select to here extends the range from its first cell to the cell the menu opened on, as Shift and click does, for a finger that has no Shift key. A long press on a cell opens the menu, and it keeps the first cell even though the press moves the selection. The select to here, fill, move row, row height and refresh entries are the clicks for the fill handle, the row drag handle, the edge of a row and pulling the grid down, so a user who cannot drag has a route. See [Pointer alternatives to dragging](ACCESSIBILITY.md#pointer-alternatives-to-dragging).
Keys of the cell menu: `copy`, `copyWithHeaders`, `copyRows`, `cut`, `paste`, `clearCells`, `insertRowAbove`, `insertRowBelow`, `deleteRows`, `chartRange`, `exportXlsx`, `exportCsv`, and the separators `separatorRows`, `separatorChart`, `separatorExport` and `separatorCustom`. Entries are present only when they apply: the row entries are missing for group rows and server-side data, and `chartRange` needs `enableCharts`.

Keys of the column menu: `sortAsc`, `sortDesc`, `clearSort`, `pinLeft`, `pinRight`, `unpin`, `pinnedAreaWider` and `pinnedAreaNarrower` (with `resizablePinnedAreas`, for a pinned column), `moveColumnLeft` and `moveColumnRight` (not for a column with `reorderable: false`), `setColumnWidth` (not for a column with `resizable: false`; it opens a number box, and Enter or Apply sets the width within `minWidth` and `maxWidth`), `autosizeColumn`, `autosizeAll`, `renameColumn` (only for a `renameable` column), `addColumn`, `duplicateColumn` and `removeColumn` (with `userColumns`, after `separatorColumns`), `groupBy`, `ungroup`, `hideColumn`, and the separators `separatorSort`, `separatorMove`, `separatorSize`, `separatorGroup` and `separatorHide`. Move left and Move right follow the screen, so they swap in a right-to-left grid. They are the clicks for dragging a header, and Set width is the click for dragging its edge.

A submenu opens with a click, the pointer, Enter, Space or the arrow key that points away from the start edge: Right in a left-to-right grid and Left in a right-to-left grid. The other arrow, or Escape, closes it and puts focus back on its parent entry. A submenu opens beside its parent, switches sides and moves up or down to stay on screen. Menus use the ARIA menu pattern: `role="menu"`, `role="menuitem"`, and `aria-haspopup`, `aria-expanded` and `aria-controls` on entries with a submenu. See [Keyboard](./KEYBOARD.md).

### Events

The cell, header and group events are delegated: the grid adds one listener each, and only for an event you handle, so scrolling costs nothing extra. Rows and cells are read when an event fires.

`CellEventParams<T>`, for `onCellClick`, `onCellDoubleClick`, `onCellContextMenu`, `onCellMouseEnter` and `onCellMouseLeave`:

| Field | Type | Description |
| --- | --- | --- |
| `row` | `GridRow<T>` | The row. |
| `column` | `ColumnDef<T>` | The column. |
| `rowIndex` | `number` | Index in `visibleRows`. |
| `colIndex` | `number` | Index in `visibleColumns`. |
| `value` | `unknown` | The cell value, with formulas worked out. |
| `event` | `MouseEvent` | The browser's event. For `onCellMouseLeave` it is the event that ended the hover. |
| `api` | `CobaltGridApi<T>` | The grid API. |

`CellKeyEventParams<T>` is the same with `event: KeyboardEvent`. `onCellKeyDown` fires when the grid itself has focus and a cell is active, not while a cell editor or a header cell has focus. It runs before the grid's own keys. If it calls `event.preventDefault()`, the grid ignores the key.

`HeaderEventParams<T>` has `column`, `colIndex`, `event` and `api`. It is sent for the header cell, not for its sort, menu and resize controls. `onGroupClick` gets `GroupEventParams<T>`: `row` (the group row), `rowIndex`, `groupKey`, `groupField`, `groupValue`, `expanded` (before the click), `event` and `api`. `GridEventHandlers<T>` lists the nine callbacks.

#### Filter and group events

`onColumnFilterChanged`, `onGroupOpened` and `onGroupClosed` report a change whatever caused it: the user, a menu, the engine API or a controlled prop. Nothing is sent for the state the grid starts with.

| Event type | Fields |
| --- | --- |
| `ColumnFilterChangedEvent` | `colKey`, `filter`. `filter` is the column's `ColumnFilter` now, or `null` once it is cleared. A change to another column sends nothing for this one. |
| `FilterMenuEvent` | `ui`, `colKey`. For `onFilterOpened` and `onFilterClosed`. `ui` is `'columnMenu'`, the Filter tab of a column menu, with its `colKey`, or `'sideBar'`, the side bar's filters panel, with no `colKey`. Switching to another tab, closing the menu or opening another side bar panel calls `onFilterClosed`. Floating filters are always in view, so they send no open or close. A `FiltersPanel` or `FilterBuilder` you place yourself is yours to report. Use `onColumnFilterChanged` for the filters they set. |
| `GroupOpenEvent` | `groupKey`, `level`. `groupKey` is the group key, or the row id of a tree node. `level` is the depth, `0` for the outermost. |

A group is reported when it is on show both before and after the change, so a group that comes into view as its parent opens is not. Row groups, tree data and server-side groups and trees are covered, and `expandToLevel`, `expandAll` and `collapseAll` report each group they change. Changing the grouping columns sends no event. `onGroupClick` is the click on a group row, and `onGroupOpened` or `onGroupClosed` follows it when the click toggles the group. `FilterGroupEventHandlers` lists the five callbacks.

#### Column events

`onColumnMoved`, `onColumnResized`, `onColumnPinned` and `onColumnVisibilityChanged` report a change whatever caused it: the user, a menu, the engine API or a controlled `columnState`. Nothing is sent for the state the grid starts with. A change that a controlled parent refuses is not sent.

| Event type | Fields |
| --- | --- |
| `ColumnMovedEvent` | `colKey`, `fromIndex`, `toIndex`. Places in the full column order, hidden columns included. |
| `ColumnResizedEvent` | `colKey`, `width`, `finished`. While the user drags, `finished` is `false`. It is `true` once at the end of the drag. Other causes send one event with `finished: true`. |
| `ColumnPinnedEvent` | `colKey`, `pinned` (`'left'`, `'right'` or `null`). |
| `ColumnVisibilityEvent` | `colKey`, `visible`. |

`ColumnEventHandlers` lists the four callbacks. `ScrollEventHandlers` lists `onBodyScroll`, `onViewportChanged` and `onFirstDataRendered`.

### Stopping an action

`onBeforeAction` is asked before something the user does with the grid's own controls. It gets one `BeforeActionParams`, told apart by `action`. Return `false` to stop it. Anything else lets it through. Calls made with `api` or `api.engine` are not asked, so your own code is never blocked. Copy, cut, paste, delete and cell changes have `onBeforeCopy`, `onBeforeCut`, `onBeforePaste`, `onBeforeDelete` and `onBeforeCellChange`.

| `action` | Other fields | When |
| --- | --- | --- |
| `'sort'` | `colKey`, `multi` for a header click or key. `sortModel` when the column menu sets a whole sort. | Header click, Enter on a header, column menu. |
| `'filter'` | `colKey` (`null` for Clear filters), `filter` (`null` to remove). | A floating filter, the column menu. A floating filter asks as the user types. |
| `'columnMove'` | `colKey`, `targetKey`, `position` (`'before'` or `'after'`). | Dragging a header, the move keys. |
| `'columnResize'` | `colKey`, and `width` for a key press. | A resize drag asks once, when it starts, without `width`. The resize keys ask for each step. Autosize from a handle double click or the column menu asks once for each column, without `width`. |
| `'columnPin'` | `colKey`, `pinned`. | Column menu. |
| `'columnRename'` | `colKey`, `title` (`null` when the name is cleared). | The rename box of a `renameable` column. |
| `'columnVisibility'` | `colKey`, `visible`. | Column menu, columns panel including Show all and Hide all (asked once for each column), the group band collapse (asked for each column it hides or shows). A column you refuse stays as it is. |
| `'rowMove'` | `rowId`, `targetRowId`. | Dragging a row, with a mouse or a finger, and Alt + Shift + Up or Down. Asked for each row that moves. Also asked for a drop on a group or a tree parent. |
| `'checkAll'` | `colKey`, `checked`. | The check-all box of a column with `headerCheckAll`. The cell changes still go through `onBeforeCellChange`. |

The toolbar and empty-grid Clear filters buttons ask as `'filter'`. Grouping by dragging to the panel and column group buttons do not ask.

### Changing keys

`keyboardShortcuts` is an object of `ShortcutAction` names. Mod means Ctrl or Cmd in the table. Each value is a `ShortcutKeys`: a key such as `'Ctrl+Shift+Z'`, a list of keys, or `false` to switch the action off. An action you leave out keeps its keys. Pass a new object to change them, as the grid reads it by identity.

| Action | Default keys | What it does |
| --- | --- | --- |
| `undo` | Mod + Z | Undo. |
| `redo` | Mod + Shift + Z, Mod + Y | Redo. |
| `selectAll` | Mod + A | Select every cell. |
| `find` | Mod + F | Open the find bar, with `enableFind`. |
| `fillDown` | Mod + D | Fill the selection down from its first row. |
| `fillRight` | None | Fill right from the first column of the selection. Off until you set a key, so the browser keeps Ctrl + R. |
| `fillLeft` | None | Fill left from the last column of the selection. Off until you set a key. |
| `fillUp` | None | Fill up from the last row of the selection. Off until you set a key. |
| `startEdit` | Enter, F2 | Open the editor, or open or close a group or tree row. |
| `clearCells` | Delete, Backspace | Blank the selected cells. |
| `contextMenu` | The Menu key, Shift + F10 | Open the cell menu. |
| `columnMenu` | Alt + Down | Open the column menu. |
| `focusBulkBar` | F6 | Move focus from the grid to the bulk actions bar, while the bar shows. |

Write a key as modifiers and a key joined by `+`. The modifiers are Ctrl, Cmd, Meta and Mod, which all mean Ctrl or Cmd as everywhere else in the grid, then `Shift` and `Alt`. The key is a `KeyboardEvent.key` value, or a letter, not case sensitive. Space, Esc, Del, Up, Down, Left and Right are accepted as names for those keys. Modifiers must match exactly, so `'Ctrl+K'` does not fire for Ctrl + Shift + K. A set action replaces its default keys. To keep one and add another, list both. A key that has no action does nothing. Copy, cut and paste follow the browser's own clipboard events and cannot be changed here. Arrow keys, Home, End, Page Up, Page Down and Tab are steered with `navigateToNextCell`. Keys in an editor, the find bar and menus are not changed.

`tabBehavior: 'leave'` stops the grid taking Tab, so `navigateToNextCell` is not asked about it and Shift + Tab leaves too. Use it where the grid is one stop in a form and the arrow keys are enough.

`navigateToNextCell` gets `NavigateParams`: `key`, `previousCell`, `nextCell`, `event` and `api`. `nextCell` is where the grid would go, which is `previousCell` at an edge, and `null` for Tab at the last cell or Shift + Tab at the first, where focus would leave the grid. Return a `{ rowIndex, colIndex }` to go there instead. Return `false` or `null` to stay, which for Tab keeps focus in the grid. Return nothing to let the grid go on. Shift extends the selection to the cell you return, as it does for the grid's own move. The result type is `NavigateResult`. To handle other keys, use `onCellKeyDown`.

### Drawing the focus outline

The active cell has the class `cg-cell-active`, a focused header cell has `cg-header-focused`, and the root has `cg-no-focus-outline` when `hideFocusOutline` is set. The built-in outline reads four variables, each with the old look as its fallback:

| Variable | Default | Meaning |
| --- | --- | --- |
| `--cg-focus-width` | `2px` | Outline width. |
| `--cg-focus-style` | `solid` | Outline style. |
| `--cg-focus-color` | `var(--cg-accent)` | Outline colour. |
| `--cg-focus-offset` | `-2px` | Outline offset. A negative value draws it inside the cell. |

For a look CSS cannot make, set `hideFocusOutline` and return your own element from `renderFocusOutline`. The element fills the cell and ignores the pointer, so it does not change how cells are clicked. Keep a clear visible cue for keyboard users: WCAG 2.4.7 asks for a visible focus.

### State without colour alone

Each state has a second cue that is not a colour. There are two sets.

The default set is on when `stateMarks` is unset. It is small, so the grid looks much as it did:

| State | Default cue besides colour |
| --- | --- |
| Invalid or rejected cell | A wavy line under the text, with the corner mark and outline it already had. |
| Warning cell | A dotted line under the text, so a warning differs from an error in shape. |
| Pending change | Italic text. The React grid italicises a pending cell in its base style, so `stateMarks: false` leaves that alone. |
| Selected row | A 3 pixel bar at the start edge of the row. A row with a ticked check box does not get it, because the box already says it. |
| Flash up or down | An up or down arrow in the corner. It fades with the flash. The new value stays in the cell and the grid announces changes made by someone else. |
| Filtered column | A line under the filter button. |
| Selected range, active cell, sorted column | None needed. A range has an edge line, the active cell an outline and a sort has an arrow. |

`stateMarks: true` adds the class `cg-state-marks` to the root. Each state then has a stronger cue:

| State | Cue besides colour |
| --- | --- |
| Selected row | A diagonal hatch over its cells, and a bar at the start edge. |
| Selected range | A dashed edge on every cell. |
| Invalid or rejected cell | A wavy underline under the text, a dashed outline and a larger corner mark. |
| Warning cell | A dotted underline, a dotted outline and a larger corner mark. |
| Pending change | A dashed outline, with the italic text it already had. |
| Flash up or down | An up or down arrow and a line at the top or bottom edge. |
| Sorted column | A bold, underlined title beside the arrow. |
| Filtered column | A heavy double border on the filter button. |
| Active cell | A thicker outline. |

`stateMarks: false` adds the class `cg-no-cues`, which switches the default set off, and draws no stronger set. Use it when your own styles draw each state.

When `stateMarks` is unset, the stronger set also turns on while the system asks for more contrast (`prefers-contrast: more`) and in the high-contrast theme, in the React grid and the element. A value you pass wins over both.

It is a variant of the stylesheet, not a ninth theme, so it works with all seven. Under `forced-colors: active` the system colours apply as before. In the custom element the attribute is `state-marks`. Without it the default set shows, `state-marks` or `state-marks="true"` is `true`, and `state-marks="false"` is `false`. Before this attribute meant only on, so `state-marks="false"` was also on. The framework wrappers set the attribute by presence, so they can turn the stronger set on but not off.

### Announcements

The grid has one polite live region. It says:

- A sort, a filter, a rejected change and a change made by someone else, as before.
- A cell edit: `announceEdited` names the column and the new value, cut to 60 characters. A paste says `announcePasted` and a fill says `announceFilled`, each with the count. Other batches say `announceCellsChanged`. Undo and redo say `announceUndone` and `announceRedone`.
- A kept edit that failed a validator, with `invalidEdits` left at `'keep'`: `announceEditedInvalid` takes the usual text as `{text}` and the message of the cell as `{message}`, such as `Budget set to -5. Invalid: must be 0 or more`. A warning is not an error and is not said. With `'block'` the message is already announced as a notice.
- A group, tree or detail row that opens or closes: `announceGroupExpandedCount` says the group, its column and its value, and how many rows are under it, such as `Region Europe expanded, 12 rows`. A group that closes says `announceGroupCollapsed`. A tree row or a detail row says its first column and `announceGroupExpanded` or `announceGroupCollapsed`. The grid says it from the change in its state, so a click, a key, a menu and a call such as `engine.toggleGroupExpanded` all say it, and a detail row that the app controls with `expandedDetailRows` says it when the app has opened it. A change of several rows at once, such as expand all, says nothing. The code that words it loads when the grid mounts, and the strings it needs load the first time the grid has grouping, a tree, detail rows, pages or a validator.
- A page change in the React grid, `announcePage`, such as `Page 2 of 14`, a quarter of a second after the last change, so holding a key says only the last page. A change in the page count, which is the data changing, says nothing. The element does not need this, as the label of its pager is a live region.
- The Gantt view, in the React grid and in the element, when a bar is moved or has an edge changed by a key or by the shift buttons: `ganttMoved` says the task and its new start and end, `ganttMovedStart` the start of a milestone or a task with no end, and `ganttResized` the new dates after a change of an edge. The dates are written with the locale of the view, and keys pressed in a row say only the last. A drag is not announced. A change of progress by key says `ganttProgressSet`.
- The calendar, in the React view and in the element, when an event is moved by a key, or by a drag in the week and day views: `calMoved` says the event and its new date.
- The size of a selection of more than one cell, `announceSelection`, a quarter of a second after it stops changing, so a drag does not read out every size.
- Anything the grid shows as a notice, such as a value a validator refused or a paste that skipped cells.

Pass `localeText` to change the wording. The text of one cell as it becomes the active cell comes from the cell itself, through `aria-activedescendant`.

The wording of what a cell edit and a selection say is shared code, `@cobalt-grid/dom/announce`: `changeAnnouncement(changes, source, columns, t)` returns the text for a batch of changes or `null`. `selectionAnnouncement(ranges, t)` returns the text for a selection of several cells or `null`. `SELECTION_DELAY` is the 250 milliseconds the selection waits, and `AnnounceKey` is the keys the two read. The wording of what loads later is in `@cobalt-grid/dom/announce-more`, so the first load does not carry it: `invalidAnnouncement(text, changes, source, errors, t)` returns the text of a single kept edit with the message of the error it left on its cell, from the grid's `validationErrors`, or the text as it is, `expandAnnouncement(row, expanded, columns, t)` returns the text for a group, tree or detail row, `pageAnnouncement(pageIndex, pageCount, t, locale?)` the text for a page, `ganttAnnouncement(kind, title, start, end, locale, t)` the text for a task moved or resized, and `calendarAnnouncement(title, date, t)` the text for an event moved. `coalesced(say, delay?)` returns a function that says only the last text after the pause, 250 milliseconds unless `delay` says otherwise, with `cancel`.

The custom element says the same things, in the polite live region inside its shadow root, with the same texts and `localeText` keys. It also says a refused change with `announceChangeRejected`. A refusal with the code `undo_dropped` reads the `undoDropped` text. The code that says them downloads the first time one is said. Neither the React grid nor the element has a switch to turn these off.

### Overlays and loading cells

`renderOverlay({ kind, api, defaultNode })` is called for each message over the rows. `kind` is `'loading'`, `'empty'` (no rows), `'noMatches'` (filters or search hide every row) or `'error'` (a server-side load failed). `defaultNode` is the built-in content, so you can return it unchanged. The grid keeps the overlay element and its `role`, so the message is still announced. Return `null` to show nothing. The built-in `noMatches` message already has a Clear filters button.

`renderLoadingCell({ rowIndex, colIndex, column, context })` replaces the grey bar in a cell of a server-side row that has not arrived. `LoadingCellParams<T>` is that object, `OverlayParams<T>` is `GridPartParams<T>` (`api` and `defaultNode`) plus `kind`, and `OverlayKind` is the union of the four kinds.

### Pager

With `pagination.enabled`, the status bar shows a pager.

- `pageSizes` is the list of sizes. A number is a count of rows. `'all'` puts every row on one page, shows as the `pageAll` text, and follows the row count as filters change. A size set by other means that is not on the list is added to it. `PageSizeOption` is `number | 'all'`.
- `autoPageSize` sets the size to the rows that fit in the body of the grid, and recomputes it when the grid is resized. The page that holds the first row on show stays in view. Scrolling does not change it. The size list is hidden. With a controlled `pagination`, accept the change in `onPaginationChange`.
- `pageButtons` shows numbered buttons, the first and last page, the pages beside the current one, and a gap in place of the rest. The current page has `aria-current="page"`. Each button is named with the `goToPage` text, and the group with `pagerLabel`.
- `renderPager(params)` replaces the whole pager. `PagerParams` has `pageIndex` (from zero), `pageSize`, `pageCount`, `rowCount` (after filtering), `pageSizes`, `allSelected`, `setPageIndex(pageIndex)` and `setPageSize(size)`, where `size` is a number or `'all'`.

### Other exported types

`RemoteCursor`, `CobaltGridTheme`, `ExportFormat` (`'csv' \| 'xlsx' \| 'xml2003' \| 'json' \| 'jsonl' \| 'arrow' \| 'parquet' \| 'pdf'`), `ExportOptions`, `GridImportOptions`, `GridImportResult`, `ImportFormat`, `ImportedWorkbook`, `CopyBeforeParams`, `PasteBeforeParams`, `DeleteBeforeParams`, `ProcessCopyParams`, `ProcessPasteParams`, `NewPasteRow`, `LocaleText`, `LocaleKey`, `IconName`, `ChartType`, `ChartDatum`, `ChartSeries`, `ChartModel`, `ChartTheme`, `GanttZoom`, `UseCobaltGridResult`, `UseCobaltGridOptions`.

Types of the sorting, pop-up, title bar and menu features: `SortTypeName` (`'natural' \| 'caseInsensitive' \| 'alphanumeric'` or your own name), `PostSortContext` (`{ sortModel, columns, quickSearch }`) and `SortWorkerOptions` from core, and `GridTitleBar`, `TitleBarAction`, `GridPopupOptions`, `CellPopupParams`, `HeaderPopupParams`, `PopupTarget`, `ShowPopupOptions`, `EmptyAreaMenu`, `EmptyAreaMenuParams`, `DialogProps`, `TreeNode`, `TreeProps` and `GridThemeProps` from React.

Each standalone component also exports its props type: `SparklineProps`, `IntegratedChartProps`, `KanbanViewProps`, `GanttViewProps` and `CalendarViewProps`. Their props are listed under [Standalone React components](#standalone-react-components).

## Development warnings

When `NODE_ENV` is `development`, the grid logs a `console.warn` for settings that look wrong. Each message is logged once. Nothing runs in any other build, and no warning can throw or change how the grid behaves. A plain browser page with no `process` logs nothing. The checks load on demand, so they add nothing to the first load.

| Warning | When |
| --- | --- |
| Repeated column key, or a column with no key | Creation and `setColumns`. |
| Two rows share a key | Creation and `setRows`, over the first 50,000 rows. Without `strictRowKeys` the grid keeps both rows. |
| Rows with no `id` and no `getRowId` | Creation and `setRows`. Each key is then the row's position, so keys move between records on a sort or insert. |
| `treeData` is on with neither `getDataPath` nor `parentIdField` | Creation and `setTreeData`. |
| Grouping or sorting uses a column that does not exist | Creation, `setColumns` and `setGrouping`. |
| A filter does nothing useful | See `getFilterProblems`. |
| `columns` or `serverSide` is a new object on 10 renders within 2 seconds | The React component. Define them outside the component or wrap them in `useMemo`. |

## Test helpers

Pure DOM functions for tests, exported from the React package. Each takes the grid element or a container around it. Set `testIds` on the grid first. A virtualised grid draws only the rows in view, so a row outside the view returns `null`.

| Function | Returns |
| --- | --- |
| `getGridRow(scope, rowId)` | The row element, or `null`. |
| `getGridCell(scope, rowId, colKey)` | The cell element, or `null`. |
| `getGridCellText(scope, rowId, colKey)` | The trimmed text of the cell, or `null`. |
| `getGridHeaderCell(scope, colKey)` | The header cell. Works without `testIds`. |
| `getRenderedRowIds(scope)` | The ids of the drawn rows as text, in document order. |

```tsx
render(<CobaltGrid rows={rows} columns={columns} testIds />);
expect(getGridCellText(container, 7, 'name')).toBe('Ada');
```
## Panels, toolbar and tooltips

### Toolbar and status bar

`toolbarItems` is a list. A name picks a built-in part, and `{ key, render }` adds one of your own. `render` gets `{ api }`. Without the prop the toolbar is as it always was. `'fill'` is the gap that pushes what follows it to the far end: the items before it sit in the first group and the rest in the second. Without `'fill'` all items share one group.

| Name | Part |
| --- | --- |
| `'search'` | The search box. |
| `'clearFilters'` | The button that clears filters. It shows only while a filter is set. |
| `'fill'` | The gap. |
| `'undo'`, `'redo'` | The history buttons. |
| `'chart'` | The chart button. It shows only with `enableCharts`. |
| `'columns'` | The columns menu. |
| `'export'` | The export menu. |
| `'fullScreen'` | The full screen button. It shows only with `enableFullScreen`, and is in the default list then. |
| `'live'` | The Pause live updates button. It is in the default list with `liveUpdatesControl`. |
| `'extras'` | `toolbarExtras`. |

`statusBarItems` works the same way, with `'rows'` (row count, selection, held rows and loading), `'stats'` (the selection's count, sum, average, minimum and maximum), `'pager'` and `'zoom'`. A part that has nothing to show, such as `'pager'` without `pagination`, draws nothing.

| Type | Description |
| --- | --- |
| `ToolbarKey` | The built-in toolbar names above. |
| `StatusBarKey` | The built-in status bar names. |
| `CustomBarItem<T>` | `{ key: string; render: (params: BarItemParams<T>) => React.ReactNode }`. |
| `BarItemParams<T>` | `{ api: CobaltGridApi<T> }`. |
| `ToolbarItem<T>` | `ToolbarKey` or `CustomBarItem<T>`. |
| `StatusBarItem<T>` | `StatusBarKey` or `CustomBarItem<T>`. |

### Icons

`icons` maps an icon name to an element, or to a function of `{ name, size }` that returns one. The grid draws it in a box of the built-in icon's size, inside the same buttons and menus, so colour, direction and spacing are unchanged. Icons you do not list stay as they are. The names are those of `IconName`, such as `search`, `filter`, `undo`, `redo`, `chart`, `columns`, `download`, `close`, `sortAsc`, `sortDesc`, `pin`, `group`, `expand`, `collapse`, `sideBar` and `pivot`. Right-to-left layouts mirror the arrows and chevrons for you.

| Type | Description |
| --- | --- |
| `IconOverrides` | `Partial<Record<IconName, IconOverride>>`. |
| `IconOverride` | `React.ReactNode` or `(params: { name: IconName; size: number }) => React.ReactNode`. |

### Renaming columns

A column with `renameable: true` turns its header title into a box on a double click, and its menu gets Rename column. Enter or leaving the box saves, Escape cancels, and empty text goes back to the column's own title. The name is the column's `title` everywhere, which includes the header, menus, aria labels and exports. It is kept when `columns` change and is saved by `serializeState` as `columnTitles`. `onColumnRenamed` reports it. `onBeforeAction` is asked first, as `'columnRename'`. A double click that starts a rename puts the sort back as it was before its clicks. `engine.setColumnTitle` renames any column from code.

### Adding, duplicating and removing columns

With `userColumns`, the column menu gets Add column, Duplicate column and Remove column. The same is done from code, for any engine, with `addColumn(engine, options)`, `duplicateColumn(engine, colKey, options)` and `removeColumn(engine, colKey)`, which give promises because the code loads when first used. The React `api` has the same three methods without the engine.

- `addColumn` makes an empty, editable and renameable column that keeps its values in the rows, under its key. Options: `key` (made up as `column1`, `column2` when left out or taken), `title`, `dataType` (text when left out), `width`, `after` (a column key, last when left out) and `initialValue` (written to every row). It resolves with the key.
- `duplicateColumn` copies a column, its values and its place beside it. A column worked out by a `valueGetter` is copied as it is, without values. Options: `key` and `title` (the source's title and " copy" when left out). It resolves with the new key, or null when the column is not there.
- `removeColumn` takes a column away, whether the app gave it or a user added it. Its values stay in the rows. Sorting, filters and grouping on it are dropped, and undo does not bring them back. Removing a user column removes its copies. It resolves with false when the column is not there.

Each call is one undo step, which brings the column back in its place. The columns the app gives in `columns` keep their definitions: user columns are added after them each time `columns` are set, and removed columns stay removed. `serializeState` saves them as `columnEdits`, which is `{ added: UserColumnSpec[], removed: ColumnKey[] }`. A `UserColumnSpec` is `{ key, title?, dataType?, width?, copyOf? }`. `restoreState` reads it, leaves out what is not valid and reports it in `dropped`. The values live in the rows, so save the rows to keep them. `engine.getColumnEdits()` gives the edits, or null, and `engine.setColumnEdits(edits)` sets them without undo. `onColumnsEdited` reports changes. Not for server-side grids, which have no rows here to hold the values.

### Responsive columns

`responsive` on a column lets it give way when the grid is narrow. The grid's own width is used, as the grid measures it, so a grid in a narrow panel reacts too. `ColumnResponsive` is:

| Field | Type | Description |
| --- | --- | --- |
| `minWidth` | `number` | The column leaves the grid while the grid is narrower than this many pixels. |
| `hide` | `boolean` | Hides the column for good while it is left out. Without it the column is collapsed: its value shows in the row's detail. |
| `priority` | `number` | Leaves columns out, highest number first, until the rest fit the grid. 0 or missing means the column is never left out for lack of room. When numbers repeat, the column further along goes first. |

A column that is left out is not in `visibleColumns`, so cell positions, keyboard moves and selection follow the columns on show. What the user hid, and what `serializeState` saves, are not touched. Columns that are collapsed are listed, with their titles and formatted values, in a detail row under each row, which a toggle in the first column opens. The grid turns detail rows on for this, unless the app has them on. When the app has `renderDetailRow` too, the collapsed columns come first and the app's content follows. The rules run in a part that loads when a column has `responsive`. `responsiveColumns(columns, gridWidth, available, widthOf, skip)` from core works out the same for your own use. The element reads the same `responsive` option: see [Header and column features](#header-and-column-features).

### Pinned areas

A pinned area is the group of columns pinned to one side. `pinnedMaxWidth` holds each area to a width. Pinned columns that come to more scroll inside it: with the wheel sideways or with Shift, and to the active cell when the keyboard moves into the area. The centre then starts where the area ends.

`resizablePinnedAreas` draws a handle on the inner edge of each area, in the header. Drag it to set the width of the area, up to its columns. Arrow keys move it 16 pixels. The column menu of a pinned column has Widen pinned area and Narrow pinned area (keys `pinnedAreaWider` and `pinnedAreaNarrower`), which move the edge by 48 pixels for a click in place of a drag. A double click, or Enter, collapses the area, and does the same again to open it. A collapsed area shows none of its columns and the handle stays. `api.setPinnedArea(side, { width, collapsed })` does the same from code: `width` is pixels, or null to go back to `pinnedMaxWidth`. `onPinnedAreaChange` reports every change. `PinnedAreas` is `{ left?: PinnedAreaSetting; right?: PinnedAreaSetting }`, and `PinnedAreaSetting` is `{ width: number | null; collapsed: boolean }`. The widths the user sets are held by the engine: `engine.getPinnedAreas()` and `engine.setPinnedAreas({ left?, right? })` read and set them as `{ width, collapsed }` for each side, `serializeState` saves them as `pinnedAreas` (only when one is set) and `restoreState` brings them back. The group header bands above a pinned area move and are cut to it with its columns. It works in right-to-left grids, where the left area is on the right and the handles, arrow keys and wheel follow the screen. The element has the same rules: see [Pinned areas that scroll, resize and collapse](#pinned-areas-that-scroll-resize-and-collapse).

### Undoing column changes

`undoColumnChanges` records resizing, moving, pinning, hiding and showing columns as steps in the same history as cell edits, so Ctrl+Z, `undo` and the toolbar put the layout back. A drag of a resize handle is one step, as width changes of one column less than a second apart are merged. A move that also changes the zone of a column is one step. Changes made while `columns` are replaced, and the changes undo and redo make, are not recorded. The history is shared, so a column change ends any redo of earlier cell edits. Outside React, call `trackColumnHistory(engine)`. It returns a `ColumnHistoryTracker`, which is `{ dispose }`. Width changes of one column less than a second apart make one step.

### Header values

`headerSummary` shows a value under the title of a column, over the rows that pass the filters, and keeps it up to date as filters and edits change. It takes the settings of `footer`: `aggFunc`, `label` and `format`. It is not worked out for server-side rows. Giving any column one makes the header row taller. Its code loads when first used.

`headerClassOf(column, context)`, `headerStyleOf(column, context)` and `headerTooltipOf(column, context)` read `headerClass`, `headerStyle` and `headerTooltip` as the grid does, for code that draws its own header. `HeaderParams<T>` is `{ column, context? }`.

### Tooltips

`tooltips` turns on tooltips the grid draws, in place of the browser's. `true` takes the defaults. One set of listeners serves every cell, so nothing is added per cell. A tooltip shows for a cell, or a header, whose text is cut off, and for text a column's `tooltip`, a header's `description` or a cell message supplies. The tooltip of the active cell or header shows too, after `showDelay`, when the grid has keyboard focus, and goes when the active cell moves or the focus leaves. It hides on Escape with the focus where it was, and does not show again for that cell until the pointer or the active cell has moved to another. It hides when the pointer leaves, on a click and on scroll. The pointer may move onto it, and it stays while the pointer is there, for a short moment after leaving the cell. The cell or header names it with `aria-describedby` while it shows. The browser's own tooltip is held back while the grid's is in charge, and put back after.

| `TooltipOptions` member | Type | Default | Description |
| --- | --- | --- | --- |
| `showDelay` | `number` | `400` | Milliseconds the pointer rests before the tooltip shows. |
| `hideDelay` | `number` | `0` | Milliseconds a tooltip stays up before it hides. `0` keeps it until the pointer leaves. |
| `onlyWhenTruncated` | `boolean` | `false` | Show a tooltip only where the text is cut off, whatever text it would hold. |
| `render` | `(params: TooltipParams) => React.ReactNode` | the text | Replaces the content. `TooltipParams` is `{ text, kind: 'cell' \| 'header', element }`. |

The custom element has the same `tooltips`, as a property or the `enable-tooltips` attribute. See [Tooltips in the element](#tooltips-in-the-element). Without it the element leaves the browser's `title` on cells and headers, and draws a tooltip only for a column with `headerTooltipRenderer`.

### Saving the layout

`persistState` takes a storage key, or `PersistStateOptions`. It saves what `serializeState` holds: column order, widths, visibility and pinning, sort, filters, paging, grouping and pivot. It saves a short time after the last change, and applies the saved layout before the first paint in the browser. Storage that is full, blocked or holds something unreadable is ignored. What `restoreState` cannot apply, such as a column that no longer exists, is skipped. Rows and cell values are never saved. On a server nothing is read or written. `api.clearSavedState()` forgets the layout.

| `PersistStateOptions` member | Type | Default | Description |
| --- | --- | --- | --- |
| `key` | `string` | required | The storage key. Give each grid its own. |
| `storage` | `StateStorage` | `window.localStorage` | Any object with `getItem`, `setItem` and `removeItem`, such as `sessionStorage`. |
| `delay` | `number` | `300` | Milliseconds to wait after a change before saving. |
| `onRestore` | `(report: RestoreReport) => void` | none | Called once after a saved layout is applied, with what was left out. |

### Side bar

`sideBar` adds a strip of buttons at one edge of the rows. A button opens its panel beside the rows, and the rows narrow to make room. `true` shows the panels the grid provides. The panel code loads as a separate part, `'sidebar'`, so grids without a side bar do not carry it. While it loads, the strip's place is held, so the rows do not jump. With `persistState` the grid stays hidden until the saved layout is applied, which waits for the `'panels'` part; call `preload('panels')` early to avoid the wait. Each button is a toggle with `aria-expanded`. Escape inside an open panel closes it and gives focus back to its button.

| `SideBarOptions` member | Type | Default | Description |
| --- | --- | --- | --- |
| `panels` | `Array<string \| SideBarPanel<T>>` | every panel the grid provides | A name picks a panel the grid provides. An object is a panel of your own. A name the grid does not provide is left out. |
| `open` | `string \| null` | `null` | The key of the open panel, or `null` for none. Applied on mount and again when it changes. With `onOpenChange` too, it is controlled. |
| `onOpenChange` | `(key: string \| null) => void` | none | Fired when a panel opens or closes. |
| `position` | `'start' \| 'end'` | `'end'` | The edge it sits on. It follows the layout direction. |
| `width` | `number` | `280` | Width of the open panel in pixels. |
| `savedFilters` | `boolean \| SavedFiltersOptions` | off | Shows a saved filters list at the top of the filters panel. `true` keeps the list in memory. |
| `filterExpression` | `boolean` | `false` | Shows the filter expression box at the top of the filters panel. |

A panel of your own is `SideBarPanel<T>`: `{ key, title, icon?, render }`. `icon` is an `IconName` or any element, and `render` gets `SideBarPanelParams<T>`: `{ api, engine, state, t, close }`.

The panels the grid provides are `'columns'`. The columns panel lists every column with a checkbox to show or hide it, buttons to move it up or down and to group by it, and a drag handle to reorder. Columns can also be dragged from a header into its areas. Its Pivot mode checkbox switches pivoting on. The Row groups area holds the grouping columns, and in pivot mode the Values area holds each value column with its aggregation, and the Column labels area holds the pivot columns. Every chip has a remove button.

| Type | Description |
| --- | --- |
| `PanelProps<T>` | The props of this section, as one type. |
| `PanelApi` | The api members of this section. |
| `SideBarOptions<T>` | The `sideBar` object. |
| `SideBarPanel<T>` | A panel of your own. |
| `SideBarPanelParams<T>` | What a panel's `render` is given. |
| `PersistStateOptions` | The `persistState` object. |
| `StateStorage` | The storage `persistState` writes to. |
| `TooltipOptions`, `TooltipParams` | The `tooltips` object and what `render` is given. |

### Full screen

`enableFullScreen` adds a button to the toolbar, and `api.setFullScreen(true)` does the same. The grid uses the browser's full screen mode, and menus and tooltips draw inside it. Where the browser has none, or refuses, as on iPhone, the grid fills the window instead and Escape leaves it. `onFullScreenChange` fires on either.

### Content security policy and CSS layers

The grid needs no `unsafe-inline` for styles, no `unsafe-eval` and no workers. React sets styles through the DOM, which a policy allows. The custom element adds its CSS as constructable style sheets. In a browser without them it adds a `<style>` element and copies the element's `nonce` attribute to it, so list that nonce in `style-src`. A page rendered on a server writes `style` attributes into its markup, and `style-src-attr` must allow those or the page must be rendered in the browser.

`@cobalt-grid/react/styles.layered.css` holds the same rules inside the layer `cobalt-grid`, so your own unlayered CSS wins without a higher specificity. It imports `cobalt-grid.css`, so keep the two files in one folder. Use it in place of `styles.css`.

## Cell positions

`getCellAtPoint` and `getCellRect` use the same row heights, column widths, pinned columns, scroll position and zoom the grid draws with. They do not read the DOM cells, so a row that is not drawn has a box too.

```tsx
const cell = api.getCellAtPoint(e.clientX, e.clientY);
if (cell) {
  const box = api.getCellRect(cell); // `cell` has a `rowId` and a `colKey`
  showTip(box.left, box.bottom);
}
```

- Both are in screen pixels, as `getBoundingClientRect` gives. A box can lie outside the grid when its cell is scrolled out of sight.
- `getCellRect` takes a row id or a row index, and a column key. The index is into `visibleRows`, and the row id must be on the current page.
- A pinned column keeps its place as the grid scrolls, so a pinned cell is always inside the grid. A column pinned right stays at the end edge.
- In a right-to-left grid the first column is at the right edge.
- `CellLocation` is `{ rowId, colKey, rowIndex, colIndex }`. In a grid tall enough for the scroll bar to be scaled, the position follows the last scroll frame drawn.
- A detail row and a full-width row have no cells, so `getCellRect` returns `null` for them and `getCellAtPoint` finds nothing there. Row heights from `getRowHeight`, row resizing, row spacing and detail rows sized to content are followed.
- Pinned top and bottom rows and the header are not cells of the body, so a point over them finds nothing, and the header and pinned rows are counted in where the body starts.
- Merged cells are not followed. A cell covered by a span is found as itself.

## Find

With `enableFind`, Ctrl or Cmd+F while the grid has focus opens a small bar over the top right of the grid: a box, `n of m`, previous and next buttons and close. Enter goes to the next match and Shift+Enter to the previous. Escape closes the bar and puts focus back on the grid. The bar loads when it is first opened.

- It searches the text the cells show, such as `1,234.50` or a badge label, and not the stored value. A formula cell matches on its result. The match is plain text, blind to case.
- It searches every row left after filters and quick search, including rows that are not drawn, and every visible column. Group rows and columns that draw no text, such as ratings, progress bars, checkboxes and sparklines, have nothing to find. It hides no rows.
- A match is a cell. The current match becomes the active cell and is scrolled into view. With pagination it moves to the right page.
- Text the grid draws itself has each hit marked. A cell that a `cellRenderer` or `renderCell` draws is tinted but its content is not changed, because only your renderer knows how to mark it.
- The search runs in slices of about 8 ms, so a grid of a million rows stays responsive and the count grows as it goes. It keeps at most 10,000 matching cells (`FIND_MATCH_CAP`), then stops and says so.
- It starts again, keeping the current match, when the data, columns or page change.
- In the server-side row model it searches the rows loaded so far.
- On a paged grid, a formula cell on another page matches on its formula text, because formulas that refer to cells by position are worked out for the page shown.

## CobaltGridApi and useCobaltGrid

`CobaltGridApi<T>` is the object given to `onGridReady` and `apiRef`. It is a stable proxy: its own methods are fixed, and every other property is read live from the latest `useCobaltGrid` result. So `api.state` is always current.

### Methods defined by the component

| Member | Signature | Description |
| --- | --- | --- |
| `scrollToCell` | `(rowIndex: number, colIndex: number) => void` | Scrolls the minimum distance to show the cell. Indexes are into `visibleRows` and `visibleColumns`. |
| `find` | `(text: string) => Promise<number>` | Opens the find bar and searches. Needs `enableFind`, otherwise it resolves `0`. Resolves with the number of matching cells when the search ends. The first match becomes the active cell. See [Find](#find). |
| `findNext`, `findPrevious` | `() => void` | Move to the next or previous match, wrapping round. |
| `closeFind` | `() => void` | Closes the bar and clears the highlights. |
| `getContext` | `() => unknown` | The grid's `context` prop, as it is now. |
| `flashCells` | `(cells: FlashCellRef[], options?: FlashOptions) => void` | Flashes cells for a while. A cell is `{ rowId, colKey }`. `options.duration` is in milliseconds, from 50 to 60000, default 900. `options.tone` is `'up'` (green), `'down'` (red) or `'neutral'` (the accent colour, the default). A cell not in view flashes when it scrolls into view, until its time is up. Cells that do not exist are ignored, as are those past 5000 in one call. Flashing a cell again starts it over, unless it started a flash less than 334 ms ago. See [Flash limits](#flash-limits). The flash is not announced and is not drawn with `prefers-reduced-motion`. `FlashCellRef` and `FlashOptions` are the types. |
| `addRangeHighlight` | `(highlight: RangeHighlight) => void` | Draws a range in a colour. A highlight with the same `id` is replaced. |
| `removeRangeHighlight` | `(id: string) => void` | Removes a highlight made with `addRangeHighlight`. Highlights from the `rangeHighlights` prop stay. |
| `clearRangeHighlights` | `() => void` | Removes every highlight made with `addRangeHighlight`. |
| `addCalculatedColumn` | `(column: CalculatedColumn) => Promise<AddCalculatedColumnResult>` | Adds a column from an expression. See [Calculated columns](#calculated-columns). |
| `removeCalculatedColumn` | `(key: string) => void` | Removes a column added that way. Columns from the `columns` prop are not removed. |
| `getCalculatedColumns` | `() => CalculatedColumn[]` | The columns added so far, and those in `defaultCalculatedColumns`. |
| `createChart` | `(model: ChartModel) => ChartModel` | Adds a chart drawn from the grid's rows and loads the chart code. Gives back the model with its `id`. A model with an `id` already in use replaces that chart. See [Charts from code](#charts-from-code). |
| `updateChart` | `(id: string, changes: Partial<ChartModel>) => boolean` | Changes a chart. False when there is no chart with that `id`. |
| `removeChart` | `(id: string) => boolean` | Removes a chart. False when there is no chart with that `id`. |
| `getChartModels` | `() => ChartModel[]` | The models of the charts made by `createChart`, the chart builder or `defaultChartModels`. Plain data, so it can be saved as JSON. Do not change the list. |
| `setChartModels` | `(models: ChartModel[]) => void` | Replaces every chart with these models. Fires `onChartModelsChange` with type `'restored'`. |
| `openChartBuilder` | `(id?: string) => void` | Opens the chart builder to make a chart, or to change the chart with this `id`. |
| `copySelectedRows` | `(options?: { headers?: boolean }) => Promise<boolean>` | Copies the rows ticked in the row selection to the clipboard as tab-separated text, in view order, over the visible columns. Selected rows on other pages, and group, detail and totals rows, are left out. `onBeforeCopy` can stop it. Resolves with `true` when the text reached the clipboard. The cell menu has the same as Copy selected rows. |
| `getCellAtPoint` | `(clientX: number, clientY: number) => CellLocation \| null` | The cell under a point on the screen, as `{ rowId, colKey, rowIndex, colIndex }`. `null` over the header, the scroll bars, a gap between rows and past the last row or column. It works for any row on show, drawn or not. See [Cell positions](#cell-positions). |
| `getCellRect` | `(cell: { colKey } & ({ rowId } \| { rowIndex })) => DOMRect \| null` | The box of a cell on the screen, in `clientX` and `clientY` pixels. `null` for a row or column that is not shown. See [Cell positions](#cell-positions). |
| `showPopup` | `(target: PopupTarget, content: ReactNode, options?: ShowPopupOptions) => void` | Shows your content in a pop-up under an element, or at a point in the window (`{ x, y }`). One at a time: a new one replaces the last. See [Pop-ups](#pop-ups). |
| `hidePopup` | `() => void` | Closes the pop-up that `showPopup` opened. |
| `scrollToRow` | `(rowIndex: number, align?: 'start' \| 'nearest') => void` | `'start'` (default) puts the row at the top. `'nearest'` moves the minimum distance. The index is clamped. |
| `getScrollPosition` | `() => ScrollPosition` | The scroll position as `{ top, left }`, in pixels of the sheet. In a scaled grid of very many rows `top` is the position on the full sheet. `left` is a distance from the start edge in both directions. |
| `scrollTo` | `(position: Partial<ScrollPosition>) => void` | Scrolls to a pixel position of the sheet. Leave out `top` or `left` to keep that axis. Values are clamped by the browser. To restore a position, pass what `getScrollPosition` returned once the rows are in place. With `serverSide`, rows past those loaded do not exist yet. |
| `autoSizeColumns` | `(colKeys?: string[]) => void` | Fits columns to content. Omit the argument to fit every visible column. Measures the header and up to 300 visible rows plus pinned rows. Skips `sparkline` and `progress`. Capped at 640 px. |
| `autoSizeColumns` | `(colKeys?: string[], options?: AutoSizeOptions) => void` | Fits columns to content. Omit `colKeys` to fit every visible column. `options` overrides the grid's `autoSizeOptions` for this call. Measures the header and up to 300 visible rows plus pinned rows. Skips `sparkline` and `progress`. Capped at 640 px. |
| `resetColumns` | `(parts?: ColumnResetPart[]) => void` | As the engine's `resetColumns`. Resetting visibility also opens every collapsed group header and hides `columnGroupShow: 'closed'` columns again. |
| `exportAs` | `(format: ExportFormat, filenameOrOptions?: string \| ExportOptions) => Promise<void>` | Downloads a file. A string is the filename without extension, default `grid-export`. With no options it exports all processed rows, not only the current page, and the visible columns. Pass `ExportOptions` to choose rows and columns. See [Choosing what to export](#choosing-what-to-export). CSV uses formatted values. The XLSX sheet is named `Data`. | The format `'xml2003'` writes the older Excel XML, as `.xml`, from values: a formula is written as what it computes.
| `importFile` | `(file: Blob, options?: GridImportOptions<T>) => Promise<GridImportResult<T>>` | Reads a CSV, TSV, JSON or XLSX file, or an `.xls` or `.xlsb` file with `options.readers`, into the grid's rows. The `fileImport` options are the defaults. Rejects when the file cannot be read, no header matches a column, or the grid is read only or fed by a server. See [Importing a file](#importing-a-file). || `autoSizeColumns` | `(colKeys?: string[], options?: AutoSizeOptions) => void` | Fits columns to content. Omit `colKeys` to fit every visible column. `options` overrides the grid's `autoSizeOptions` for this call. Measures the header and up to 300 visible rows plus pinned rows. Skips `sparkline`, `progress` and `actions`. Capped at 640 px. |
| `fitColumns` | `(mode?: 'width' \| 'content') => void` | Fits the columns once. `'width'` scales the columns that can be resized to fill the grid, and `'content'` fits them to what they hold. Without `mode` it uses the grid's `fitColumns`, else `'width'`. Columns the user resized, columns with `flex` and, for `'width'`, columns with `resizable: false` are left alone. The widths are not counted as the user's own. |
| `addColumn` | `(options?: AddColumnOptions) => Promise<ColumnKey>` | Adds an empty column of the user's. See [Adding, duplicating and removing columns](#adding-duplicating-and-removing-columns). |
| `duplicateColumn` | `(colKey: ColumnKey, options?: DuplicateColumnOptions) => Promise<ColumnKey \| null>` | Copies a column with its values, beside it. Null when the column is not there. |
| `removeColumn` | `(colKey: ColumnKey) => Promise<boolean>` | Removes a column, with one undo step. False when the column is not there. |
| `setPinnedArea` | `(side: 'left' \| 'right', change: { width?: number \| null; collapsed?: boolean }) => void` | Sets the width of a pinned area or collapses it. See [Pinned areas](#pinned-areas). |
| `exportAs` | `(format: ExportFormat, filename?: string) => Promise<void>` | Downloads a file. Filename without extension, default `grid-export`. Exports all processed rows, not only the current page, and the visible columns. CSV uses formatted values. The XLSX sheet is named `Data`. |
| `startEditing` | `(rowIndex: number, colIndex: number) => void` | Opens the editor if the cell is editable. Boolean and sparkline cells never open an editor. |
| `editRecord` | `(rowId: RowId) => void` | Opens the record form for a row. See [Edits that wait](#edits-that-wait). |
| `addRecord` | `(defaults?: Partial<T>) => void` | Opens the record form for a new record. |
| `startEditing` | `(rowIndex: number, colIndex: number) => boolean` | Opens the editor if the cell is editable. Boolean and sparkline cells never open an editor. True when an editor opened. False when the cell cannot be edited or `onCellEditStart` stopped it. |
| `stopEditing` | `(cancel?: boolean) => boolean` | Ends the open edit. Without `cancel` the editor's value is saved, as when focus leaves it. With `cancel` it is dropped. False when the edit stays open, as when `invalidEdits="block"` refused the value. True when no edit was open. In row editing it saves or cancels the row. |
| `getEditingCell` | `() => { rowIndex: number; colIndex: number; rowId: RowId; colKey: string } \| null` | The cell being edited, or `null`. In row editing it is the cell that has focus. |
| `setZoom` | `(zoom: number) => void` | Sets the zoom, from `0.5` to `2`. With a `zoom` prop it only fires `onZoomChange`. |
| `focus` | `() => void` | Moves keyboard focus to the grid body. |
| `setFullScreen` | `(on: boolean) => void` | Enters or leaves full screen. Needs `enableFullScreen`. |
| `isFullScreen` | `() => boolean` | True while the grid is full screen. |
| `openSideBar` | `(key?: string) => void` | Opens a side bar panel. Without a key it opens the first. |
| `closeSideBar` | `() => void` | Closes the open side bar panel. |
| `getSideBarPanel` | `() => string \| null` | The key of the open side bar panel, or `null`. |
| `clearSavedState` | `() => void` | Forgets the layout saved by `persistState`. |

### Members from useCobaltGrid

| Member | Type | Description |
| --- | --- | --- |
| `engine` | `GridEngine<T>` | The engine. Use it for anything not exposed as a prop. |
| `state` | `GridState<T>` | The current state. |
| `formulaEngine` | `FormulaEngine \| null` | The grid's formula engine, or `null` until formulas have loaded. |
| `loadFormulas` | `() => Promise<FormulaEngine>` | Loads formulas if need be and gives the grid's engine. To add a function: `const fe = await api.loadFormulas(); fe.registerFunction(name, fn); api.engine.invalidateCaches();` |
| `formulaStatus` | `LazyStatus` | How far the formula download has got. |
| `history` | `HistoryManager` | Undo and redo stacks. |
| `audit` | `AuditGovernanceManager` | Audit log and proposals. |
| `getEvaluatedValue` | `(rowIndex: number, colIndex: number) => unknown` | Display value. Formula results are computed, and read `'…'` while formulas load. Errors come back as their code, such as `'#DIV/0!'`. |
| `getRawFormulaOrValue` | `(rowIndex: number, colIndex: number) => unknown` | The stored value, or the formula text. |
| `commitCellEdit` | `(rowId: RowId, colKey: ColumnKey, nextValue: unknown, label?: string, source?: CellChangeSource) => EditOutcome` | Writes one cell, records history and an audit entry, runs validation and fires `onCellValueChanged` with the same `source`. Asks `onBeforeCellChange` with `source`, default `'edit'`, and applies `invalidEdits` for sources that are typed. Does nothing when the value is unchanged or the row is not in the client-side row array. Returns `{ status }`: `'applied'`, `'unchanged'`, `'refused'`, or `'blocked'` or `'reverted'` with a `message`. |
| `commitCellEdits` | `(edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[], label: string, confirm?: (mutations: CellMutation[]) => boolean, source?: 'rowEdit' \| 'revert') => CellEditsResult` | Writes several cells as one undo step and one `onCellValueChanged`, with source `'rowEdit'` for `onBeforeCellChange`. `confirm` sees the cells that will be written and can stop the write by returning `false`. Returns `{ ok, mutations, invalid, refused }`, where each `invalid` entry has `rowId`, `colKey` and `message`. With `invalidEdits="block"` nothing is written when a cell is invalid. The row editor uses it. |
| `applyEdits` | `(changes: { rowId: RowId; colKey: ColumnKey; value: unknown }[], options?: ApplyEditsOptions) => CellEditsResult` | Writes cells from code as one undo step, one audit entry and one `onCellValueChanged` with source `'api'`. See [Bulk edits from code](#bulk-edits-from-code). |
| `heldEdits` | `HeldEditsState` | `{ count, saving, failed }` for `holdEdits`. |
| `getHeldEdits` | `() => HeldEdit<T>[]` | The cells changed and not saved, each with what it held before its first change. |
| `isEditHeld` | `(rowId: RowId, colKey: ColumnKey) => boolean` | True when the cell is held. |
| `saveEdits` | `() => Promise<boolean>` | Passes the held cells to `onSaveEdits`. `true` when saved. `false` when the save failed or one is already running. |
| `revertEdits` | `() => void` | Puts every held cell back as one undo step. |
| `runCheck` | `(params: CheckEditsParams<T>, fallback: string) => Promise<string \| null>` | Runs `checkEdits`. Resolves to the refusal message or `null`. Absent without `checkEdits`. |
| `applySmartFill` | `(sourceRange: CellRange, targetRange: CellRange, preview?: (changes: PreviewChange[]) => void, copy?: boolean) => PasteResult` | Fills the target from the source. Skips non-editable cells. The fill code loads on its own when the grid is made. A call that comes before it arrives fills once it has loaded and returns all zeros. Cells refused by `onBeforeCellChange` or held back by `invalidEdits` count as `skipped`. Pass `preview` to get the cells that would change, and write none. With `copy`, the source cells are repeated and no series is continued. A formula still has its references shifted. |
| `copyRangeToTSV` | `(range: CellRange, includeHeaders?: boolean, guardFormulas?: boolean) => string` | Evaluated values as tab-separated text. With `guardFormulas`, a text cell that is not a formula and starts with `=` gets a leading `'`, so Excel reads it as text. Text that already starts with `'` before such a character gets one more. The grid uses this for its clipboard copy. |
| `pasteMatrixAt` | `(startRowIndex: number, startColIndex: number, matrix: string[][], options?: PasteOptions) => PasteResult` | As `pasteTSVAt`, for text already read into rows and cells. Applies `processPasteValue` and `pasteAddsRows`. `options` is a `PasteOptions`: `rowIndexes` places each pasted row on a row on show, with -1 to skip one. `addRows` adds rows for the pasted rows that run past the last row on show, as `pasteAddsRows` does, even when that is off. `preview` is called with the `PreviewChange` list and nothing is written. `skipBlanks` leaves the cell under a blank pasted cell as it is. |
| `pasteTSVAt` | `(startRowIndex: number, startColIndex: number, tsvText: string) => PasteResult` | Pastes a matrix at a position. Skips non-editable cells, group rows, detail rows and cells past the last row or column. Values are coerced by column type. Removes one leading `'` from a cell that starts with `'` and then `=`, `+`, `-` or `@`, which undoes `guardFormulas`. Returns counts of cells. |
| `valuesForExport` | `(rows: GridRow<T>[], columns: ColumnDef<T>[]) => GridRow<T>[]` | Rows with each formula cell holding its computed value. The CSV download uses it. In positional mode a row that is not on the current page keeps its formula text. |
| `clearRanges` | `(ranges: CellRange[], label?: string, source?: 'clear' \| 'cut') => void` | Blanks editable cells as one undoable step. `false` for boolean columns, `null` otherwise. `source` is what `onBeforeCellChange` and `onCellValueChanged` see, default `'clear'`. |
| `insertRow` | `(index?: number) => RowId \| null` | Adds a blank row at a position in `rawRows`, at the end when omitted, with source `'ui'`. One undoable step. Returns the new key, or `null` if the engine refused it. |
| `deleteRows` | `(rowIds: RowId[]) => void` | Removes rows with source `'ui'`. One undoable step. |
| `getRangeValues` | `(range: CellRange, options?: RangeValuesOptions<T>) => unknown[][]` | Reads any rectangular range of cell values as a 2D array (evaluating formulas by default). |
| `pushUndoAction` | `(label: string, action: HistoryAction) => HistoryEntry` | Pushes a custom undoable/redoable action onto the grid's undo stack. |
| `undo` | `() => void` | Undoes the last history entry, including row adds, removes and moves. See [Undoing row changes](#undoing-row-changes). Cells that someone else has changed since are left out and marked with an `undo_dropped` rejection. |
| `redo` | `() => void` | Redoes it. |
| `canUndo` | `boolean` | Whether an undo entry exists at the time of the render. |
| `canRedo` | `boolean` | Likewise for redo. |
| `formulaSeen` | `{ current: boolean }` | Becomes `true` once any formula cell has been evaluated. |

### useCobaltGrid

`useCobaltGrid<T>(options: UseCobaltGridOptions<T>): UseCobaltGridResult<T>`. `UseCobaltGridOptions<T>` is `GridOptions<T>` plus `onCellValueChanged`, `onBeforeCellChange`, `invalidEdits`, `onCellEditRequest`, `holdEdits`, `onSaveEdits`, `checkEdits`, `onRowsChanged`, `onUndo`, `onRedo`, `processCopyValue`, `processPasteValue`, `pasteAddsRows`, `labels` (an `EnterpriseLabels` for blank groups and pivot headers, which `<CobaltGrid />` fills from `localeText`) and `unreadableMessage?: (column: ColumnDef<T>) => string`, the text of the warning on a cell whose text a number or date column could not read (English when omitted). `validateFormula` and `formulaProblemMessage?: (detail: string) => string`, the text for a formula that cannot be read, given the reason, or for one `validateFormula` refused with no message, given an empty reason (English when omitted). The result has `previewFormula(text: string, at: CellAddress | null)`, which reads formula text as typed and works it out as if the cell at `at` held it, storing nothing. It gives `FormulaPreview`, which is `{ ok: true, value }` or `{ ok: false, message }`, or `null` until formulas have loaded or when the cell takes none. `FormulaEngine.probe(formula, provider, origin?, evaluate?)` and `FormulaSheet.probe(typed, row, column, evaluate?)` do the same without React, and `evaluate: false` only reads. The hook creates the engine, registers `createEnterprisePipelineHook`, keeps `rows`, `columns`, `pinnedTopRows` and `pinnedBottomRows` in step with props, and exposes the editing operations above. It also follows `engine.replaceRowId`: undo history and the audit log are pointed at the new key before `onRowsChanged` fires. Use it to drive your own renderer. `<CobaltGrid />` calls it internally.

`useGridSelector<T, R>(engine: GridEngine<T>, selector: GridStateSelector<T, R>, equalityFn?: GridSelectorEqualityFn<R>): R` subscribes a React component to a slice of `GridState<T>` via `useSyncExternalStore`, re-rendering only when the selected value changes according to `equalityFn` (`Object.is` by default). Also available on the engine as `engine.subscribeSelector(selector, listener, equalityFn?)`.

## Core data types

### GridRow

| Field | Type | Description |
| --- | --- | --- |
| `id` | `RowId` (`string \| number`) | Unique id. |
| `data` | `T` | The record. |
| `kind` | `'data' \| 'group' \| 'detail' \| 'pinned-top' \| 'pinned-bottom' \| 'loading'` | Defaults to `'data'`. |
| `depth` | `number` | Nesting level for groups and trees. |
| `groupKey`, `groupField`, `groupValue`, `groupChildCount` | `string`, `ColumnKey`, `unknown`, `number` | Set on group rows. |
| `treePath` | `string[]` | Path of a tree row. |
| `parentId` | `RowId \| null` | Parent in adjacency-list trees. |
| `hasChildren`, `isExpanded` | `boolean` | Tree and group state. |
| `masterRowId` | `RowId` | On detail rows, the owning master row. |
| `height` | `number` | Per-row height override in px. |
| `formulas` | `Record<ColumnKey, string>` | Formula text per column, for example `{ total: '=SUM(B1:B5)' }`. A string value that starts with `=` works as well. |
| `total` | `'group' \| 'grand'` | Set on a totals row. See [Group and grand totals](#group-and-grand-totals). |

Plain records passed as `rows` are wrapped. The id comes from `getRowId`, then `data.id`, then `row-<index>`. The fallback index is the row's position in the array given to `setRows` (or the initial rows), and rows added later continue the count. It is not stable across `setRows` calls with reordered data, so supply real ids. `createGridRowsFromRecords(records, getRowId?)` does the wrapping yourself. Its type parameter must extend `Record<string, unknown>`, so declare row shapes with `type` rather than `interface` when you use it. `isGridRow(item)` tests for the wrapped form. A record is wrapped only when every key it has is a `GridRow` key, so a table with a column called `data` is not mistaken for wrapped rows. A record that has only the keys `id` and `data`, with an object in `data`, still counts as wrapped.

### Sorting, filtering and pagination

| Type | Fields |
| --- | --- |
| `SortModelItem` | `colKey: ColumnKey`, `direction: 'asc' \| 'desc'`, `nullsPosition?: 'first' \| 'last'`. Blanks go last when `nullsPosition` is omitted, in both directions. |
| `ColumnFilter` | `colKey`, `operator: FilterOperator` or the key of a column's own condition, `value?`, `valueTo?` (for `between`), `caseSensitive?` (default `false`), and for several conditions on one column `extraConditions?: FilterCondition[]` and `extraLogic?: 'AND' \| 'OR'` (default `'AND'`). |
| `FilterCondition` | `operator`, `value?`, `valueTo?`, `caseSensitive?`. One condition of a `ColumnFilter`, without its column. |
| `CustomFilterOperator` | `key: string`, `label: string`, `test: (value, filterValue, row) => boolean`, `valueless?: boolean`. A column's own condition. See `ColumnDef.filterOperators`. |
| `FilterComponentParams` | `column`, `value`, `onChange(value)`, `close()`. What a React `filterComponent` is given. |
| `FloatingFilterComponentParams` | `column`, `filter?: ColumnFilter`, `filters: ColumnFilter[]`, `setFilter(filter: Omit<ColumnFilter, 'colKey'> \| null)`. What a React `floatingFilterComponent` is given. |
| `CompoundFilter` | `logic: 'AND' \| 'OR'`, `conditions: Array<ColumnFilter \| CompoundFilter>`. Nests to any depth. The [FilterBuilder](#filterspanel-and-filterbuilder) edits it, and the grid menus do not. Set one with `setCompoundFilter`. To tell the two apart in a `conditions` list, test `'logic' in condition`. A `ColumnFilter` has `extraLogic`, not `logic`. |
| `PaginationState` | `enabled: boolean`, `pageIndex: number` (zero based), `pageSize: number`. |
| `FilterParams` | The settings of `ColumnDef.filterParams`. See [Filter settings and search](#filter-settings-and-search). |
| `FilterButton` | `'apply' \| 'reset' \| 'clear' \| 'cancel'`. A button of the filter menu. |
| `FilterControl` | `'slider' \| 'dateRange' \| 'autocomplete' \| 'checkbox'`. The control `FilterParams.control` picks. |
| `FilterValueOption` | `value: unknown`, `label?: string`. One entry of `FilterParams.values`. |
| `FilterValuesParams` | `column`, `search: string`. What a `FilterParams.values` function is given. |
| `RelativeDate` | `'today' \| 'yesterday' \| 'tomorrow' \| 'thisWeek' \| 'lastWeek' \| 'nextWeek' \| 'thisMonth' \| 'lastMonth' \| 'nextMonth' \| 'thisQuarter' \| 'lastQuarter' \| 'nextQuarter' \| 'thisYear' \| 'lastYear' \| 'nextYear' \| 'last7Days' \| 'last30Days' \| 'next7Days' \| 'next30Days'`. The value of a `relative` condition. |
| `QuickSearchOptions` | `match?: 'all' \| 'any'`, `phrases?: boolean`, `exclude?: boolean`, `columns?: ColumnKey[]`, `mode?: 'exact' \| 'fuzzy'`, `typos?: number`. See `GridOptions.searchOptions`. |
| `FilterFacets` | `counts: Map<unknown, number>`, `min: number \| string \| null`, `max: number \| string \| null`. What `engine.getFilterFacets` returns. |

`FilterOperator` is `'contains' \| 'notContains' \| 'equals' \| 'notEquals' \| 'startsWith' \| 'endsWith' \| 'gt' \| 'gte' \| 'lt' \| 'lte' \| 'between' \| 'in' \| 'notIn' \| 'isEmpty' \| 'isNotEmpty' \| 'regex' \| 'relative'`.

How the operators behave is described under [Filtering](GETTING_STARTED.md#filtering).

### Grouping, tree, pivot and master-detail

| Type | Fields |
| --- | --- |
| `PivotConfig` | `enabled`, `rowGroupColumns: ColumnKey[]`, `pivotColumns: ColumnKey[]`, `valueColumns: Array<{ colKey, aggFunc, label? }>`, `showRowTotals?`, `showGrandTotal?`, `sortColumns?`, `processColumn?`, `rowSubtotals?`, `columnSubtotals?`, `expandedGroups?`, `defaultExpanded?`, `filters?`, `layout?: PivotLayoutMode`, `grandTotalRow?: 'top' \| 'bottom'`, `grandTotalColumn?: 'left' \| 'right'`, `filterColumns?: ColumnKey[]`, `heatMap?: boolean \| PivotHeatMap`. The pivot is active only when `enabled` is true and `valueColumns` is not empty. See [Pivot tables](#pivot-tables). |
| `PivotLayoutMode` | `'compact' \| 'outline' \| 'tabular'`. How the row labels are laid out. |
| `PivotHeatMap` | `{ colours?: [string, string] \| [string, string, string], scope?: 'table' \| 'column' }`. Colours are hex, low to high. Default `['#ffffcc', '#fd8d3c', '#bd0026']` and `'table'`. |
| `PivotChangedEvent` | `{ type: 'config' \| 'layouts', pivot: SerializedPivotConfig, layouts: string[] }`. What `onPivotChanged` is given. |
| `PivotColumnParams` | `{ column, kind: 'value' \| 'rowTotal' \| 'subtotal', pivotValues: string[], valueColumn, aggFunc }`. What `processColumn` is given. |
| `PivotFilter` | `{ colKey, label?, values?, total?, top? }`. See [Pivot filters](#pivot-filters). |
| `PivotLabelOperator` | `'equals' \| 'notEquals' \| 'contains' \| 'notContains' \| 'startsWith' \| 'endsWith'`. |
| `PivotTotalOperator` | `'gt' \| 'gte' \| 'lt' \| 'lte' \| 'equals' \| 'notEquals' \| 'between'`. |
| `SelectAllScope` | `'filtered' \| 'page' \| 'all'`. See `selectAllScope`. |
| `FillDirection` | `'up' \| 'down' \| 'left' \| 'right'`. |
| `FillRuleCell` | `rowIndex`, `colIndex`, `direction: FillDirection`, `index: number` (from the first source cell, negative before it), `values: unknown[]` (the raw source cells of the line). |
| `SmartFillOptions` | `{ isFormulaColumn?: (colIndex: number) => boolean }`. Options for `computeSmartFill`. |
| `FillRule` | `(cell: FillRuleCell) => unknown`. The value for the cell, or `undefined` to leave it to the built-in fill. |
| `FillOperationParams<T>` | `values`, `index`, `direction`, `row: GridRow<T>`, `column: ColumnDef<T>`, `rowIndex`, `colIndex`. See `fillOperation`. |
| `GroupingState` | `columns: ColumnKey[]`, `expandedGroups: Record<string, boolean>`, `defaultExpanded?: boolean`, `expandLevel?: number`. `expandLevel` replaces `defaultExpanded` for groups with no entry in `expandedGroups`: a group opens when it is nested less than `expandLevel` deep. Group keys look like `region=EMEA` and nested keys join with `::`. `groupOrder?: Record<ColumnKey, string[]>`, `groupComparator?: (a: GroupOrderEntry, b: GroupOrderEntry) => number`, `hideSingleRowGroups?: boolean` and `allowUnbalancedGroups?: boolean` shape the groups. `groupFilter?: GroupFilter[]` and `groupFilterFn?: (group: GroupOrderEntry) => boolean` keep only the groups that pass a test of their aggregates. See [Ordering and shaping groups](#ordering-and-shaping-groups). |
| `GroupPanelShow` | `'always' \| 'onlyWhenGrouping' \| 'never'`. See [Group panel](#group-panel). |
| `GroupOrderEntry` | `column: ColumnKey`, `label: string`, `value: unknown`, `count: number`, `depth: number`, `aggregates: Record<string, unknown>`. What `groupComparator` is given for each of the two groups. |
| `TreeDataConfig<T>` | `enabled`, `getDataPath?: (data: T) => string[]`, `idField?`, `parentIdField?`, `childrenField?: keyof T & string`, `getSubRows?: (data: T) => readonly T[] \| undefined \| null`, `filterMode?: TreeFilterMode`, `expandedIds?: Record<string, boolean>`, `defaultExpanded?`, `expandLevel?: number` (as on `GroupingState`, for tree depth), `aggregate?: boolean`. Supports path arrays (`getDataPath`), adjacency lists (`parentIdField`), or nested child lists (`childrenField` / `getSubRows`). `TreeFilterMode` is `'strict' \| 'includeParents' \| 'includeChildren' \| 'includeBoth'` (default `'strict'`). `aggregate` is off by default. See [Tree aggregation](#tree-aggregation). `accordion?`, `foldersFirst?` and `guideLines?` are described in [Tree options](#tree-options). `getChildren?`, `hasChildren?` and `loadState?` load children when a node opens, as in [Lazy tree children](#lazy-tree-children). |
| `PivotConfig` | `enabled`, `rowGroupColumns: ColumnKey[]`, `pivotColumns: ColumnKey[]`, `valueColumns: Array<{ colKey, aggFunc, label? }>`, `showRowTotals?`, `showGrandTotal?`. The pivot is active only when `enabled` is true and `valueColumns` is not empty. |
| `MasterDetailConfig<T>` | `enabled`, `detailHeight?` (default 220), `isRowMaster?: (row) => boolean`, `getDetailHeight?: (row) => number \| undefined` (a height for one detail row, before `detailHeight`), `singleOpen?` (open one detail row at a time), `autoDetailHeight?` (detail rows take the height of their content) and `measuredHeights?` (set by `setDetailHeight`). See [Detail rows](#detail-rows). |

When a pivot is active it takes over: grouping, tree data and master-detail are skipped. When tree data is enabled, grouping is skipped.

#### Pivot tables

Everything below is off or unchanged until you set it. A pivot with none of these settings builds the rows and columns it always has.

- **Switch.** `engine.setPivot({ enabled })` turns the pivot on and off and keeps the other settings, so turning it on again brings back the same pivot. Set `enablePivotSwitch` for a toolbar button that does it.
- **Sort the result.** A sort on a column the pivot made, by a header click, `engine.toggleSort(key)` or `sortModel`, orders the pivot rows. Their keys look like `pivot::2024::revenue::sum`, and a row total is `pivot::TOTAL::revenue::sum`. A sort on a source column still orders the records first, as before. With `rowSubtotals`, groups are ordered by their own totals and rows within each group. The grand total stays last. `sortColumns: 'desc'` reverses the order of the columns made from `pivotColumns`. A blank label is last either way.
- **Change the columns.** `processColumn` is called for every column the pivot makes, with a `PivotColumnParams`, and may return settings to change, such as `title`, `width` or `align`. The `key` cannot change. It runs each time the pivot is built, so keep it quick. When `pivot` is controlled, pass the same function each render, for example from `useCallback`, because a new function counts as a change.
- **Records behind a cell.** `getPivotRecords(row, column?)` returns the records a pivot row or cell was made from, as the rows after the pivot's filters. Give a column the pivot made for one cell, or no column for the whole row. It works for subtotal rows, subtotal columns and the grand total, and returns an empty list for a row that is not from a pivot. With `onPivotDrillDown`, the menu of a pivot cell gets Show records. Use `contextMenuItems` to add your own entry.
- **Subtotals.** With two or more `rowGroupColumns`, `rowSubtotals: 'top' | 'bottom'` adds a row for each group above the last column, placed above or below its rows. These are group rows (`kind: 'group'`) with a `groupKey` that starts `pivot-group::`, and show the totals of the group in each value column. With two or more `pivotColumns`, `columnSubtotals: 'start' | 'end'` adds a column for each group of pivot columns, at the start or end of the group, titled Total and the label of the group. With columns subtotalled, a made column puts its parent labels in `groupHeader` as a path, so the header has a row for each level.
- **Open and close groups.** A subtotal row has a chevron. Click it, or press Enter or Space on it, as with grouped rows. `expandedGroups` holds the state by `groupKey`, and `defaultExpanded` (default `true`) is the state of a group not listed. `engine.toggleGroupExpanded(groupKey)` flips one group and `engine.setPivotRowsExpanded(open)` sets them all. A closed group shows only its own row. Column groups open and close from the header row above them, as other column groups do. A closed group keeps its subtotal column, and the other columns are hidden through `hiddenColumns`. `engine.getPivotColumns()` lists every column the pivot makes, hidden or not.
- **Grand total.** A row that is not a subtotal, last by default. `grandTotalRow: 'top'` puts it first. `showGrandTotal: false` leaves it out. `grandTotalColumn: 'left'` moves the row-total columns, which are the grand total of each row, to just after the row labels and pins them left. `showRowTotals: false` leaves them out.
- **Layout.** `layout` sets how the row labels look with two or more `rowGroupColumns`. `'tabular'` (default) gives each its own column and repeats the labels, as before. `'outline'` also gives each its own column, adds a group row for each parent above its records (as `rowSubtotals: 'top'`, unless you set `rowSubtotals`) and leaves the parent labels of a record blank. `'compact'` makes the same group rows but puts every level in one column, `pivot::rows`, titled Row Labels (the `pivotRowLabels` text), with the records indented by their depth. Compact cannot be sorted by its column. Sort on a value column instead.
- **Parts of a date.** A field key `orderDate::year` is a part of the date column `orderDate`, for `rowGroupColumns`, `pivotColumns`, `filterColumns`, `filters` and `valueColumns`. The parts are `year` (`2024`), `quarter` (`2024 Q1`), `month` (`2024-03`), `week` (`2024-W09`, ISO week and ISO year) and `day` (`2024-03-07`), as text that sorts in time order. Any column works, and a value that is not a date is blank. `PIVOT_DATE_PARTS` (and its type `PivotDatePart`), `pivotDateKey(colKey, part)`, `parsePivotDateKey(key)` and `pivotDatePart(part, value)` build and read them. The part names and the titles `Order Date (Year)` are English.
- **Report filters.** `filterColumns` lists fields that only narrow the records, and take no row or column. A `PivotFilter` on one of them, usually `{ colKey, values }`, keeps the records whose label is listed. `pivotFieldLabels(rows, columns, key)` gives the labels of a field for a list of choices.
- **Heat map.** `heatMap: true`, or a `PivotHeatMap`, shades the cells of the value columns by size. `'table'` runs one scale over every value cell, `'column'` one for each column. Row totals, subtotals and the grand total are not shaded. `pivotHeatMap(pivot, columns, rows)` gives the scale and the smallest and largest numbers (`PivotHeatMapInfo`), which `ColourScaleLegend` can draw as a key. The panel does this.

#### Pivot filters

`pivot.filters` narrows the records the pivot is made from. Filters run in order and each one sees the records the one before left, so the totals and the grand total follow. Each filter names a column in `rowGroupColumns` or `pivotColumns`, and may set several of these, which must all pass:

| Field | Description |
| --- | --- |
| `label` | `{ operator: PivotLabelOperator, value }`. Keeps labels that pass the test. Case is ignored. |
| `values` | The labels to keep. A missing value is `(Blank)`. |
| `total` | `{ by?, operator: PivotTotalOperator, value, value2? }`. Keeps labels whose total passes. The total is the aggregate of `valueColumns[by]` (default 0) over the label's records. `value2` ends a `between`. |
| `top` | `{ n, by?, bottom? }`. Keeps the `n` labels with the largest total, or the smallest with `bottom`. Labels are ranked among those under the same parents, so a filter on the second row group keeps the top `n` of each parent. |

A filter on a column that is not in `rowGroupColumns`, `pivotColumns` or `filterColumns` is ignored. These filters are separate from the grid's own filters, which still apply first.

#### Pivot panel

`PivotPanel` is a React component that sets the pivot of an engine. It is not part of the grid and has no side bar of its own, so put it in any side bar or page. It has a switch for the pivot view, the row layout, where the grand total row and the grand total column go, a heat map switch with its key, a list of every column with the area it is in (Not used, Rows, Columns, Values or Filters), the areas with each field's order and the function of each value, a list of values to tick for each field in Filters, saved layouts (a name to save under, and a list to load or delete from), an Export to Excel button and a live region that says where a field went. A column with `pivotable: false` is not listed. A date column also lists its year, quarter, month, week and day. Fields can be dragged to an area, or moved with the lists and the up and down buttons. Everything the mouse does the keyboard does. Its code is a lazy part, `'pivotPanel'`, and loads when the component first shows.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `engine` | `GridEngine<T>` | required | The engine of the grid. Get it from `onGridReady` or `apiRef.current.engine`. |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | none | The same as the grid: overrides, a language pack, or a code such as `'de'`. |
| `theme` | `CobaltGridThemeSetting` | `'obsidian'` | Match the grid's `theme`. |
| `dir` | `'ltr' \| 'rtl'` | the page's | Text direction. |
| `className`, `style` | `string`, `React.CSSProperties` | none | Added to the panel. |

`PivotPanelProps<T>` is the type of the props.

#### Pivot layouts and events

These are functions of an engine, exported from `@cobalt-grid/core`. They are not methods, so a grid that does not use them does not carry them.

| Function | Description |
| --- | --- |
| `getPivotLayout(engine)` | The pivot settings as a `SerializedPivotConfig`: without `processColumn`, safe to store as JSON. |
| `setPivotLayout(engine, layout)` | Applies a layout in the way `restoreState` does, and returns a `RestoreReport` of what did not fit the columns, such as a missing field. A column with `pivotable: false` does not fit. The layout replaces the settings: what it does not name goes back to its default. Whether the pivot is on is kept unless the layout names `enabled`. |
| `savePivotLayout(engine, name)` | Saves the settings now under a name, replacing a layout of that name. |
| `loadPivotLayout(engine, name)` | Applies a saved layout, as `setPivotLayout` does. Returns null when there is none of that name. |
| `deletePivotLayout(engine, name)` | Forgets a layout. Returns whether there was one. |
| `getPivotLayoutNames(engine)` | The names, in the order they were first saved. |
| `getPivotLayouts(engine)` | Copies of the saved layouts, by name. Store them, for example as JSON. |
| `setPivotLayouts(engine, layouts)` | Replaces the saved layouts with these, for example ones you stored. Returns a `RestoreReport` for entries that are not objects. |
| `onPivotChanged(engine, listener)` | Calls `listener` with a `PivotChangedEvent` after the pivot settings change by any means, such as `setPivot`, `setPivotLayout` or `restoreState` (`type: 'config'`), and after a layout is saved, deleted or replaced (`type: 'layouts'`). `pivot` holds the settings now and `layouts` the names. Returns a function that stops listening. A listener that throws does not stop the others or undo the change. |

`restoreState` reads a date part such as `when::year` as a field of its column, and keeps `layout`, `grandTotalRow`, `grandTotalColumn`, `filterColumns` and `heatMap` as given, without checking their values. The saved layouts belong to the engine and are not part of `serializeState`, so `persistState` does not keep them. Keep them with `getPivotLayouts` and `setPivotLayouts`. The pivot panel has a saved layouts list that uses them.

#### Records behind a cell, tree map and Excel export

`PivotRecordsDialog` shows the records behind a pivot cell in a table, and lets people edit them. Show it from `onPivotDrillDown`, with `records` from its parameters. A cell of a column whose `editable` is true can be changed, with Enter or by leaving the cell, and Escape puts back what was there. The change goes to the data with `engine.updateCell`, so the pivot builds again. A number column reads a number and marks text it cannot read as invalid. The records stay listed by key after an edit, even if the new value moves one out of the cell. The dialog is a plain section, so put it in a modal, a popover or a side bar of your own. Its code is the `'pivotPanel'` lazy part.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `engine` | `GridEngine<T>` | required | The engine of the grid. |
| `records` | `GridRow<T>[]` | required | The records to list, from `PivotDrillParams` or `getPivotRecords(row, column?)`. |
| `title` | `string` | the `pivotDrillTitle` text | Name of the dialog. |
| `onClose` | `() => void` | none | Called by the Close button and by Escape. Without it there is no Close button. |
| `localeText`, `theme`, `dir`, `className`, `style` | as `PivotPanel` | | |

`PivotRecordsDialogProps<T>` is the type of the props.

`PivotTreeMap` draws a tree map from the pivot of an engine: one rectangle for each row of the pivot, nested by the row group columns and sized by one value. It is SVG, follows the pivot, and draws nothing but a message while the pivot is off or has no row group column. Group rows, the grand total and values of zero or less are not drawn. The size is the row total of the value when `showRowTotals` is on, and otherwise the sum of its columns. Its code is the `'pivotPanel'` lazy part.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `engine` | `GridEngine<T>` | required | The engine of the grid. |
| `valueIndex` | `number` | `0` | Which of the pivot's `valueColumns` sizes the cells. |
| `width`, `height` | `number` | `600`, `320` | Size of the drawing in pixels. |
| `locale` | `string` | the browser's | BCP 47 locale for the numbers. |
| `onCellClick` | `(path: string[]) => void` | none | Called with the labels of a cell, outermost group first, when it is clicked or chosen with Enter or Space. |
| `localeText`, `theme`, `dir`, `className`, `style` | as `PivotPanel` | | |

`PivotTreeMapProps<T>` is the type of the props. `pivotTreeMapLeaves(pivot, sourceColumns, pivotColumns, rows, valueIndex?)` gives the rows as `PivotTreeMapLeaf` values, `{ path: string[], value: number }`, for a chart of your own. Another chart type for the grid's charts is not added here.

`exportPivotToXlsx(rows, columns, pivot, options?)` writes an `.xlsx` with a native Excel pivot table: a Pivot sheet, a Data sheet with the records, and the pivot cache and table parts, so Excel opens a pivot it can refresh and change. `rows` are the records before the pivot and `columns` their columns. It returns `{ bytes, warnings }`. The pivot's `filters` are applied to the records written, because Excel cannot hold a top N or a total test. Row groups, pivot columns and `filterColumns` (as page fields) become the table's fields, in order. A parts-of-a-date field becomes a column of the Data sheet. Values become data fields: `sum`, `avg`, `min`, `max`, `count`, `stdDev` and `variance` map to Excel's, and a value with another function is left out and listed in `warnings`. `layout`, `rowSubtotals` and `showRowTotals` are kept. A grand total at the top or the left, `heatMap`, `columnSubtotals` and `processColumn` are not, and `warnings` says so. Excel is told to refresh the pivot when the file opens, and the Pivot sheet holds the values from `table`, for viewers that do not build pivots. The XML was checked against the spreadsheet schema by unzipping it and testing its parts and relationships. It was not opened in Excel by this library, so open the file once in Excel before relying on it. `XlsxPivotOptions` is `{ dataSheetName?: string, pivotSheetName?: string, pivotName?: string, table?: { columns, rows }, created?: Date }`. `table` is the pivot as the grid shows it, `engine.getPivotColumns()` and the rows of `engine.getState().processedRows`, and gives the values on the Pivot sheet. Without it that sheet holds only the report filters until Excel refreshes, and `XlsxPivotExport` is `{ bytes: Uint8Array, warnings: string[] }`. The pivot panel has an Export to Excel button that writes the records the grid has after its filters.
#### Property grid

`PropertyGrid` is a React component that shows one object as rows of names and values, with an editor for each value by its type. Properties are grouped under headings that open and close. It is built on the grid, so it has the grid's look, keyboard and themes. Its code is a lazy part, `'propertyGrid'`, and loads when the component first shows.

```tsx
const [doc, setDoc] = useState({ title: 'Report', pages: 12, public: false, size: { width: 4 } });

<PropertyGrid
  object={doc}
  onChange={(next) => setDoc(next)}
  schema={{
    title: { category: 'General', description: 'Shown in the header' },
    pages: { category: 'General', min: 1, max: 99 },
    public: { category: 'Access' },
    'size.width': { label: 'Width', category: 'Layout' },
  }}
/>
```

A click on a value opens its editor. Enter saves and moves down, Escape leaves, and leaving the box saves. A flag toggles with one click. The object is never changed: `onChange` gets a copy with the edit made, so keep it in state and give it back. With no `schema`, every key of the object is shown and typed by its value, so a number is `number`, a `true` is `boolean` and a `Date` is `date`.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `object` | `Record<string, unknown>` | required | The object shown. |
| `schema` | `PropertySchema` | every key | The properties to show, by key, in row order. A key with dots, as `size.width`, reaches into a nested object. |
| `onChange` | `(next, change: PropertyChange) => void` | none | An edit was saved. `next` is a copy of the object. `change` is `{ key, value, previous }`. |
| `readOnly` | `boolean` | `false` | Nothing can be edited. |
| `nameTitle`, `valueTitle` | `string` | Property and Value | The heads of the two columns. Without them the heads are words of the `localeText` language. |
| `hideHeader` | `boolean` | `false` | Leaves out the row of heads. |
| `collapsedCategories` | `string[]` | none | Categories that are closed. It is set on mount and again when the list changes, and a click on a heading opens or closes it between. |
| `nameWidth` | `number` | `220` | The width of the name column. |
| `theme`, `height`, `minHeight`, `maxHeight`, `className`, `style`, `dir`, `locale`, `localeText` | as the grid | as the grid | Passed to the grid. |

`PropertySpec` sets one property.

| Setting | Description |
| --- | --- |
| `label` | The name shown. Default the key, as `Max rows` for `maxRows`. |
| `type` | `'text'`, `'number'`, `'boolean'`, `'select'`, `'date'`, `'color'` or `'longText'`. Default read from the value, or `'select'` when there are `options`. |
| `category` | The heading it sits under. Properties with none come first, with no heading. |
| `description` | Shown as the hint of the name. |
| `options` | The choices of a `select`: a value, or `{ value, label }`. |
| `min`, `max`, `step` | The limits of a `number`. |
| `readOnly` | This property cannot be edited. |
| `format` | `(value) => string`. The text shown for the value. |
| `validate` | `(value) => string \| null \| undefined`. Called before a value is saved. A message refuses it, shows on the editor and keeps it open. |

`PropertyType`, `PropertyOption`, `PropertySchema`, `PropertyChange` and `PropertyGridProps` are the types. A date edit keeps a `Date` as a `Date` and a string as a string. The element has the property grid as the `propertyGrid` property: see [Property grid in the element](#property-grid-in-the-element).

#### Tree aggregation

Set `treeData.aggregate` to `true` and parent rows show an aggregate of their leaf descendants. It uses the same `aggFunc` on each column as row grouping, so the built-in names and custom functions both work. The default is `false`, and then tree output is unchanged.

- A leaf is a row with no children. Only leaves are aggregated. Intermediate parents are not double counted.
- A parent can carry its own data. In a column with an `aggFunc`, the parent shows the aggregate and its own value is not included. Other columns keep the parent's own values. The input row is not changed. Only the parent row in the output has the new values.
- An aggregate cell on a parent row is read-only, whatever the column's `editable` says. That is a parent row, in a column with an `aggFunc`, while `aggregate` is on. Other columns on the parent stay editable, and so do leaf rows. Typing, paste, fill, clear and the formula bar all skip these cells. `isCellEditable(col, row, treeData)` and `isTreeAggregateCell(col, row, treeData)` from `@cobalt-grid/core` give the same answer. `engine.updateCell` is a programmatic write and does not apply the check.
- In a path tree, a filler parent with no row of its own is a `group` row. Its aggregates sit in `data`, and `data.name` holds the label.
- Rows that share a path with another row are leaves of the shared node's parent.
- Aggregates cover the whole subtree, including rows hidden by a collapsed ancestor. Expanding or collapsing never changes them.
- Aggregates follow filtering. They cover the rows that survive filters and quick search. A parent that is filtered out is not shown. In a path tree its filler stands in and aggregates the matching rows. In a parent id tree its matching children become roots.
- Results are written to the column's `field`, or its `key` when there is no `field`. If two aggregated columns share a field, the later column wins. A `valueGetter` is used to read leaf values, but the result is still written to the field.

Cost is one pass over the tree. `sum`, `avg`, `min`, `max` and `count` merge child totals, `first` and `last` read the ends of the leaf range, and `distinctCount` and custom functions receive a slice of the leaf values and rows under each parent. Custom functions therefore cost the size of each subtree. Float sums are added in tree order, so they can differ in the last digits from a flat sum of the same values.

#### Ordering and shaping groups

Row groups appear in the order their first row has, so they follow the sort of the rows. These settings on `grouping` change that. All are off or empty by default, and then groups are built as before.

- **`groupOrder`.** `{ region: ['North', 'South'] }` puts those groups first, in that order, at the level of the `region` column. It names groups by their label, as in the group key: `(Blank)` is the blank group, and a date made into a month by `groupBy` is `2024-03`. The groups it does not name follow, in the order of `groupComparator` or, without one, of the rows. The order does not depend on the rows, so it holds when rows are added, edited or replaced. It is saved by `serializeState` and read by `restoreState`.
- **`groupComparator`.** `(a, b) => number`, given two `GroupOrderEntry` values: the column, the label, the value, the row count, the depth and the group's aggregates. It orders the groups of every level that `groupOrder` does not name, so `(a, b) => Number(b.aggregates.sales) - Number(a.aggregates.sales)` puts the biggest group first. It is a function, so it is not saved.
- **Changing it.** `engine.setGrouping({ groupOrder })` sets the order of every column. Set it to `undefined` to go back to the order of the rows.
- **`hideSingleRowGroups`.** A group that holds one row is not drawn. The row sits where the group would, one level in from its parent. The group's totals row goes with it.
- **`allowUnbalancedGroups`.** A row with no value for a grouping column stops at that level, after the groups of that level, in place of a `(Blank)` group. In a grid grouped by `region` then `team`, a row with a region and no team sits under its region, beside the team groups.

- **`groupFilter`.** A list of `GroupFilter` conditions. A `GroupFilter` is a column filter (`colKey`, `operator`, `value`, `valueTo`, `extraConditions`) that is read against the group's aggregate of that column, so `{ colKey: 'sales', operator: 'gt', value: 1000 }` keeps the groups whose sales total is over 1000. Conditions are joined by AND. `aggFunc` picks how the column is aggregated for the test, for a column that has no `aggFunc` or to test another one, such as `'count'` or `'max'`. `level` tests only the groups at that depth, where `0` is the outermost. A group that fails is dropped with its rows and its totals row. The test runs on every level, so nested groups drop on their own. The aggregates are those of the rows that pass the column filters. An unknown column is ignored. `groupFilter` is saved by `serializeState` and read by `restoreState`.
- **`groupFilterFn`.** `(group: GroupOrderEntry) => boolean`, given the same entry as `groupComparator`. It runs after `groupFilter`, and a group it rejects is dropped. It is a function, so it is not saved.

The `grouping` prop of `CobaltGrid` and `useCobaltGrid` reads these settings when the grid is made. To change them later, use `engine.setGrouping`.

#### Tree options

Off by default. Set them on `treeData`:

- **`accordion`.** Opening a node closes the open nodes beside it, so one branch is open at each level. It applies to a click, a key and `toggleTreeNodeExpanded`. `expandAll` and `expandToLevel` are not limited by it.
- **`foldersFirst`.** Under each parent, rows that have children come before rows that have none. The sort stays within each part. It works for every tree mode.
- **`guideLines`.** The React grid draws a vertical line for each level of indent, with CSS in the colour of `--cg-border-strong`. The element draws them too, from `treeData.guideLines` on the engine.
- **Open events.** `onGroupOpened` and `onGroupClosed` report tree nodes too, including the nodes an accordion closes. See [Filter and group events](#filter-and-group-events).

#### Group panel

`showGroupPanel` shows a bar above the header that takes dropped column headers. `groupPanelShow` (`GroupPanelShow`: `'always'`, `'onlyWhenGrouping'` or `'never'`) decides when it shows, so `'onlyWhenGrouping'` keeps a clean grid until rows are grouped from the column menu. `groupPanelPosition="sideBar"` moves it into the side bar as a Row groups panel: a list of the grouped columns, each with a remove button, and a list to add a column. It needs `sideBar`. With `groupPanelShow` `'onlyWhenGrouping'` the panel's tab shows only while rows are grouped. `sideBar.panels` may also name `'groups'` to put the panel in the side bar without moving the top bar. The default list of `sideBar: true` does not include it.

#### Lazy tree children

`treeData.getChildren(parent)` loads the children of a row the first time it opens, for a tree that is held in the browser but fetched by node. It works with `parentIdField`, `childrenField` and `getSubRows`. It is not used with `getDataPath`.

```tsx
<CobaltGrid
  rows={rootFolders}
  columns={columns}
  treeData={{
    enabled: true,
    parentIdField: 'parentId',
    getChildren: (parent) => fetch(`/api/folders/${parent.id}/children`).then((r) => r.json()),
    hasChildren: (folder) => folder.childCount > 0,
  }}
/>
```

- Every row without children shows an opener, unless `hasChildren(data)` says it has none. A row that has loaded and got no children becomes a leaf.
- Opening the row asks for its children. The row shows a spinner, and `row.loadingChildren` is `true`, until they arrive. The rows are added to the grid under the parent, so they sort, filter, select and aggregate as any row. They are not part of undo.
- With `parentIdField`, the engine sets that field on each child to the parent's key. With `childrenField` or `getSubRows`, a child may bring its own nested rows, and they open as the tree's defaults say.
- Rows that have not loaded stay closed whatever `defaultExpanded` and `expandLevel` say. A row set to open in `expandedIds` loads when the grid starts.
- The answer is kept. Closing and opening again does not ask again. `engine.refreshTreeChildren(id)` takes out what was loaded under one node and asks again if it is open. Without an id it does this for every node. New rows from `setRows` forget everything that was loaded.
- When `getChildren` rejects, the row shows an error mark and has `row.childrenError`. Opening it again, or `engine.loadTreeChildren(id)`, tries again. An answer that arrives after the rows were replaced or refreshed is dropped.
- `engine.getTreeChildrenState(id)` gives `{ status: 'idle' | 'loading' | 'loaded' | 'error', error? }`. `treeData.loadState` holds the same by id and is kept by the engine. Do not set it.
- The node id is the row id, or the `idField` value with `parentIdField`, as in `expandedIds`.
- A loaded row gets its id from the grid's `getRowId`, then `idField`, then `id`, then its place under the parent.

A later version could page the children of a large node, and give a progress count of its own.

### Cells and ranges

| Type | Fields |
| --- | --- |
| `CellAddress` | `rowIndex`, `colIndex`, `rowId?`, `colKey?`. Indexes are into `visibleRows` and `visibleColumns`. The engine fills `rowId` and `colKey` when you set an address, and keeps the indexes in step with them. See [selection follows the row](#selection-and-editing-state). |
| `CellRange` | `start: CellAddress`, `end: CellAddress`. Either corner may be larger. |
| `CellUpdate` | `rowId`, `colKey`, `value`. |
| `CellMutation` | `rowId`, `colKey`, `before`, `after`. |
| `ValidationResult` | `valid: boolean`, `message?`, `severity?: 'error' \| 'warning'`. |

### Row keys and row events

Every row has a `RowId`, a string or a number. It comes from `getRowId`, a `GridRow`'s own `id`, or the record's `id` field, in that order. A plain record with none of these gets the positional key `row-<index>`. That key means a different record in a different browser, so a grid that is kept in step with a server should turn on `strictRowKeys`.

| Option or type | Description |
| --- | --- |
| `GridOptions.strictRowKeys` | Off by default. When `true`, the engine throws a `RowKeyError` for a row with no real key (no `getRowId` result, no `id`, or an empty value) and for a key that is already in use. This covers the constructor, `setRows`, `addRow`, `applyTransaction` and server-side blocks. A rejected call changes nothing. Pinned rows are not checked. In a server block the key is checked within the block only. |
| `RowKeyError` | `code: 'missing-key' \| 'duplicate-key'`, `rowId?` (the repeated key), `index?` (position in the input). The message says what to fix. |
| `RowsChangedEvent<T>` | `source: string`, `added: Array<{ row, index }>`, `removed: Array<{ row, index }>`, `moved: Array<{ rowId, fromIndex, toIndex }>`, `replaced: Array<{ oldId, newId }>`. Positions are into `rawRows`. `added` indexes are after the change and `removed` indexes are before it. |

`source` is `'api'` for direct engine calls, `'transaction'` for `applyTransaction`, `'drag'` for a row drag in the React grid, or the value you pass. One call gives one event. Inside `engine.batch` events are held until the outermost batch has been applied, then delivered in order. `setRows` replaces the whole data set and does not fire. Cell edits do not fire; use `onCellValueChanged`.

### Undoing row changes

`useCobaltGrid` records row adds, removes and moves as undo steps beside cell edits. This covers `addRow`, `removeRows`, `moveRow`, a row drag (source `'drag'`), the context menu (source `'ui'`) and `applyTransaction` with a custom `source`. One engine event is one step, so removing three rows is one undo.

Undo puts removed rows back at their original positions with their data and formulas. It removes added rows and moves moved rows back. Redo repeats the change. Restored rows are selected and the active cell moves to the first of them. After a row goes away the active cell is kept inside the grid.

Undo and redo fire `onRowsChanged` with source `'undo'` or `'redo'`. They also write `'undo'` and `'redo'` audit entries. They do not fire `onCellValueChanged` unless the step also holds cell edits.

These never enter the undo stack:

- Changes with a remote source, as `isRemoteRowSource` reports: `'cobalt-sync'` (what `@cobalt-grid/sync` uses), `'remote'` and `'remote:...'`.
- The steps undo and redo make themselves (sources `'undo'` and `'redo'`).
- `applyTransaction` with the default source `'transaction'`, so streaming data does not fill history. Pass your own `source` to make a transaction undoable.
- Re-keying with `replaceRowId`. History follows the new key instead.

`setRows` does not fire and does not clear history. A row restored by undo is skipped when its key is already in use.

`engine.insertRows(entries: Array<{ row: GridRow<T>, index: number }>, source?: string)` puts rows back at known positions, in ascending index order, and fires one `onRowsChanged` event. It throws `RowKeyError` for a repeated key when `strictRowKeys` is on.

### SerializedGridState

Returned by `serializeState`. Fields: `version` (currently `2`), `columnOrder`, `columnWidths`, `hiddenColumns`, `pinnedColumns`, `sortModel`, `filters`, `compoundFilter`, `quickSearch`, `pagination`, `grouping`, `treeData` (`expandedIds`, `defaultExpanded`, `expandLevel`), `columnTotals`, `columnTitles` (only when a column was renamed), `pinnedAreas` (only when a pinned area has a width or is collapsed), `columnEdits` (only when users added, duplicated or removed a column) and `pivot`. `pivot` is a `SerializedPivotConfig`, which is `PivotConfig` without `processColumn`, so the snapshot survives `structuredClone` and JSON. It does not include selection, expanded master rows or the rows. `restoreState` accepts older versions and reports a newer one in `dropped`, applying the parts it knows.
Returned by `serializeState`. Fields: `version` (currently `2`), `columnOrder`, `columnWidths`, `hiddenColumns`, `pinnedColumns`, `sortModel`, `filters`, `compoundFilter`, `quickSearch`, `pagination`, `grouping`, `treeData` (`expandedIds`, `defaultExpanded`, `expandLevel`), `columnTotals`, `columnTitles` (only when a column was renamed), `columnEdits` (only when users added, duplicated or removed a column), `pivotLayouts` (only when a pivot layout is saved, by name, as `SerializedPivotConfig` values), `chartModels` (only when the grid has charts made from models) and `pivot`. `pivot` is a `SerializedPivotConfig`, which is `PivotConfig` without `processColumn`, so the snapshot survives `structuredClone` and JSON. It does not include selection, expanded master rows or the rows. `restoreState` accepts older versions and reports a newer one in `dropped`, applying the parts it knows.

## GridState

`engine.getState()` and `api.state` return a `GridState<T>`. Treat it as read-only. The engine replaces the object on each notification, so compare by `version` or `dataVersion` rather than by field identity.

| Field | Type | Description |
| --- | --- | --- |
| `rawRows` | `GridRow<T>[]` | Rows as stored. Empty in server-side mode. |
| `processedRows` | `GridRow<T>[]` | After filter, sort and pipeline hooks (group, tree, pivot, master-detail), before pagination. Sparse in server-side mode. |
| `visibleRows` | `GridRow<T>[]` | The page that is shown. Row indexes in `CellAddress` refer to this array. Sparse in server-side mode: unloaded rows are holes. |
| `pinnedTopRows`, `pinnedBottomRows` | `GridRow<T>[]` | Pinned rows. They ignore sort, filter and pagination. |
| `columns` | `ColumnDef<T>[]` | All column definitions. |
| `visibleColumns` | `ColumnDef<T>[]` | Visible columns in display order: pinned left, centre, pinned right. A pivot replaces these with generated columns. |
| `columnOrder` | `ColumnKey[]` | Order before pin zones are applied. |
| `columnWidths` | `Record<ColumnKey, number>` | Explicit widths. |
| `resolvedWidths` | `Record<ColumnKey, number>` | Final pixel widths after flex distribution. |
| `hiddenColumns` | `Set<ColumnKey>` | Hidden keys. |
| `pinnedColumns` | `Record<ColumnKey, PinPosition>` | Pin overrides. |
| `sortModel` | `SortModelItem[]` | Active sorts, in priority order. |
| `filters` | `ColumnFilter[]` | Column filters. At most one per column from the UI. Several conditions on one column are one filter, with `extraConditions`. A column can hold more than one filter when you set them from code. All apply, and the filter menu shows them as conditions joined by AND. |
| `compoundFilter` | `CompoundFilter \| null` | Compound filter. |
| `quickSearch` | `string` | Search text. |
| `pagination` | `PaginationState` | Paging. |
| `grouping` | `GroupingState` | Grouping. |
| `totals` | `TotalsState` | `{ groupTotals: TotalsPosition \| null; grandTotal: TotalsPosition \| null }`. Set from the `groupTotals` and `grandTotal` options. |
| `treeData` | `TreeDataConfig<T>` | Tree configuration. |
| `pivot` | `PivotConfig` | Pivot configuration. |
| `masterDetail` | `MasterDetailConfig<T>` | Master-detail configuration. |
| `expandedMasterRows` | `Set<RowId>` | Master rows whose detail is open. |
| `selectedRowIds` | `Set<RowId>` | Checkbox selection. |
| `activeCell` | `CellAddress \| null` | Focused cell. |
| `selectionRanges` | `CellRange[]` | Cell ranges. The last one is the current range. |
| `editingCell` | `CellAddress \| null` | The cell being edited. |
| `readOnly` | `boolean` | True while the grid is read-only. See `readOnly` in the options. |
| `validationErrors` | `Record<string, ValidationResult>` | Keyed by `validationCellKey(rowId, colKey)`, which is `<rowId>::<colKey>`. |
| `pendingChanges` | `PendingChangesState` | Optimistic changes a server has not accepted, and the reasons for refused ones. See [Pending, confirmed and rejected changes](#pending-confirmed-and-rejected-changes). |
| `totalRowCount` | `number` | Rows before filtering. In server-side mode, the server's `totalRows`. |
| `filteredRowCount` | `number` | Rows after filtering. |
| `reorderHeld` | `boolean` | True while changed rows are held out of place. See [Deferred reordering](#deferred-reordering). |
| `reorderHeldCount` | `number` | Rows changed since the hold began that may be out of place. |
| `pageCount` | `number` | Pages. `1` when pagination is off. |
| `version` | `number` | Bumps on every notification. |
| `dataVersion` | `number` | Bumps only when row data changes. |
| `serverSide` | `ServerSideState` | `{ enabled, loading, initialLoad, error }`, and `editable`, `moreRows` and `showingPrevious` when set. `initialLoad` is true until the first block arrives. |

## GridEngine

`GridEngine<T>` is the headless store. It has no DOM dependency. Construct it with `new GridEngine<T>(options: GridOptions<T>)`. A bare engine does not group, pivot, build trees or interleave detail rows. Register the combined hook for those:

```ts
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '@cobalt-grid/core';

type Sale = { id: number; region: string; revenue: number };

const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];
const rows: Sale[] = [
  { id: 1, region: 'EMEA', revenue: 10 },
  { id: 2, region: 'APAC', revenue: 5 },
];

const engine = new GridEngine<Sale>({ columns, rows });
engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
engine.setGrouping({ columns: ['region'] });
console.log(engine.getState().visibleRows.length); // 4: two group rows and their two children
```

`RowPipelineHook<T>` has two optional functions: `transformRows(rows, state)` and `transformColumns(columns, state)`. Hooks run in registration order after filter and sort and before pagination. It also has `filterRows` and `sortRows`, which a hook can give to filter and sort the rows it lays out, and `handlesFilterSort(state)`. A hook that returns `true` from `handlesFilterSort` for a state does all the filtering and sorting of that state in `filterRows` and `sortRows`, so the grid does not wait for the part `'pipeline'`. It also has `treeOps`, a `TreeOps<T>` that the grouping code sets for accordion siblings and `treeData.getChildren`. Leave it out in your own hooks.

### Lifecycle, state and batching

| Method | Signature | Description |
| --- | --- | --- |
| `destroy` | `() => void` | Removes state and row listeners and the server-side subscription. |
| `getState` | `() => GridState<T>` | Current state. |
| `subscribe` | `(listener: (state: GridState<T>) => void) => () => void` | Adds a listener. Returns the unsubscribe function. |
| `onRowsChanged` | `(listener: (event: RowsChangedEvent<T>) => void) => () => void` | Listens for rows being added, removed, moved or re-keyed. Returns the unsubscribe function. `destroy` removes these listeners too. See [Row keys and row events](#row-keys-and-row-events). |
| `getVirtualizer` | `() => GridVirtualizer<T>` | The 2D virtualiser. |
| `registerPipelineHook` | `(hook: RowPipelineHook<T>) => () => void` | Adds a hook and recomputes. Returns a function that removes it. |
| `batch` | `<R>(fn: () => R) => R` | Runs several mutations with one recompute and one notification. Batches nest. |
| `recompute` | `(notify?: boolean, scope?: 'all' \| 'rows' \| 'columns') => void` | Re-derives state. `notify` defaults to `true`, `scope` to `'all'`. Normally called for you. |

### Data

| Method | Signature | Description |
| --- | --- | --- |
| `setRows` | `(rows: Array<T \| GridRow<T>>) => void` | Replaces all rows. Does not fire `onRowsChanged`. With `strictRowKeys` it throws before replacing anything. |
| `refreshRows` | `(rowIds: Iterable<RowId>) => number` | Tells the engine that the data of these rows was changed in place. See [Changing data in place](#changing-data-in-place). Returns how many rows it refreshed. |
| `addRow` | `(row: T \| GridRow<T>, index?: number, source?: string) => GridRow<T>` | Adds one row. Appends when `index` is omitted or out of range. `source` defaults to `'api'`. With `strictRowKeys` it throws on a missing or taken key. |
| `removeRows` | `(rowIds: RowId[], source?: string) => void` | Removes rows and drops them from the selection. Unknown ids are ignored. |
| `moveRow` | `(fromRowId: RowId, toRowId: RowId, source?: string) => boolean` | Moves a row in the stored order. Returns `false` if either id is unknown. While a sort is active the visible order does not change. |
| `moveRows` | `(rowIds: RowId[], targetRowId: RowId, position: RowDropPosition, source?: string) => boolean` | Moves rows to land together before or after a target row, keeping their order. One `onRowsChanged` event, so one undo step. Returns `false`, and changes nothing, when the target is missing or one of the rows, or when the rows come from a server. `RowDropPosition` is `'before' \| 'after'`. |
| `setRowHeight` | `(rowId: RowId, height: number \| null) => boolean` | Gives a row a height of at least 12 px, or with `null` takes it back. It beats `height`, `getRowHeight` and automatic height. Kept by row id. Returns `false` when nothing changed or the rows come from a server. |
| `setRowOverscan` | `(overscan: number \| 'all') => void` | Sets how many rows are drawn beyond the visible ones. The React grid calls it for `rowOverscan`. |
| `getRowOverscan` | `() => number` | The rows drawn beyond the visible ones. Infinite when every row is drawn. |
| `getRowHeightOverrides` | `() => ReadonlyMap<RowId, number>` | The heights set with `setRowHeight`. |
| `pinRows` | `(rowIds: RowId[], position: 'top' \| 'bottom' \| null) => number` | Pins rows, or with `null` unpins them. Returns how many changed. Rows keep the order they were pinned in. With server-side rows only a row that has loaded can be pinned, and the pinned row is a copy: the row stays in its place in the result. |
| `getPinnedRowIds` | `() => ReadonlyMap<RowId, 'top' \| 'bottom'>` | The rows pinned with `pinRows`. |
| `getRowPin` | `(rowId: RowId) => 'top' \| 'bottom' \| undefined` | Where a row is pinned by `pinRows` or by `setPinSelectedRows`. |
| `setPinSelectedRows` | `(position: 'top' \| 'bottom' \| null) => void` | Keeps selected rows pinned while they are selected. Every selection change then works the rows out again, so on a very large grid it costs a pass over the rows each time. The React grid calls it for `pinSelectedRows`. |
| `replaceRowId` | `(oldId: RowId, newId: RowId, source?: string) => boolean` | Swaps a row's key in place. The row keeps its position and data. Returns `false` if `oldId` is not a row or the keys are equal. Throws `RowKeyError` if `newId` is already used. See below. |
| `applyTransaction` | `(tx: RowTransaction<T>) => RowTransactionResult<T>` | Adds, updates and removes in one pass. See [Row transactions](#row-transactions). |
| `queueTransaction` | `(tx: RowTransaction<T>) => Promise<RowTransactionResult<T>>` | Collects transactions for `asyncTransactionWaitMillis`, then applies them in order as one batch. See [Queued transactions](#queued-transactions). Held while live updates are paused. |
| `pauseLiveUpdates` | `() => void` | Holds live updates: `queueTransaction`, `applyExternalUpdate` and `applyTransaction` with `live: true`. Nothing else is held. See [Pausing live updates](#pausing-live-updates). |
| `resumeLiveUpdates` | `() => number` | Applies the held updates in the order they came, as one batch, and returns how many there were. Returns 0 when updates were not paused. |
| `getLiveUpdates` | `() => { paused: boolean; held: number }` | Whether live updates are paused, and how many calls are held. The engine raises no event when this changes. |
| `flushTransactions` | `() => void` | Applies the queued transactions now. |
| `updateCell` | `(rowId: RowId, colKey: ColumnKey, value: unknown) => boolean` | Writes one cell. Returns `false` if the row or column is unknown. Uses `valueSetter` when present. Does not touch history or audit. |
| `updateCells` | `(updates: CellUpdate[]) => number` | Writes many cells with one recompute. Returns how many applied. |
| `setPinnedTopRows`, `setPinnedBottomRows` | `(rows: Array<T \| GridRow<T>>) => void` | Replaces pinned rows. |
| `getRowById` | `(rowId: RowId) => GridRow<T> \| undefined` | Constant-time lookup in the stored rows. |
| `forEachRow`, `forEachFilteredRow`, `forEachVisibleRow` | `(fn: (row: GridRow<T>, index: number) => boolean \| void) => void` | Calls `fn` for each row of `rawRows`, `processedRows` or `visibleRows`, in order. Return `false` to stop. The server-side holes in the last two are skipped. `index` is the place in that list. `forEachFilteredRow` reads the rows shown, which may be unfiltered until `ready()` resolves. |
| `setReadOnly` | `(readOnly: boolean) => void` | Turns the grid's `readOnly` switch on or off. |
| `setTrackDataMutations` | `(on: boolean) => void` | Turns `trackDataMutations` on or off after the engine was made, for the rows it holds and for the rows it gets later. The element calls it for its `track-data-mutations` attribute. |
| `getColumn` | `(colKey: ColumnKey) => ColumnDef<T> \| undefined` | Finds a definition. |
| `getCellValue` | `(row: GridRow<T>, colKey: ColumnKey) => unknown` | Raw value through `valueGetter`, `field` or `key`. Not the computed value of a formula. |
| `formatCellValue` | `(row: GridRow<T>, colKey: ColumnKey) => string` | Display text. |
| `getDistinctValues` | `(colKey: ColumnKey, limit?: number) => unknown[]` | Distinct raw values in natural order, for set filters. `limit` defaults to 5000. Blanks appear once as `null`, first. Objects are skipped. |

`replaceRowId` is for rows created under a temporary key that the server then replaces with its own. These follow the row to the new key:

- `selectedRowIds` and `expandedMasterRows`.
- `activeCell`, `editingCell` and `selectionRanges`, where their `rowId` matches. Their `rowIndex` is not changed.
- Validation errors for the row.
- Tree expansion in `treeData.expandedIds`, when nodes are keyed by row id (path mode, or parent mode without `idField`). With `parentIdField` and no `idField`, children whose parent field holds the old key are rewritten to the new key, so the tree stays joined. Those rewrites are not reported as events.

Undo history and the audit log live outside the engine. In React, `useCobaltGrid` swaps them for you. If you keep your own `HistoryManager` or `AuditGovernanceManager`, listen with `onRowsChanged` and call their `replaceRowId`. Group expansion is keyed by group value, not by row, and is not affected. A call fires one `onRowsChanged` event with `replaced` set.

### Sorting

| Method | Signature | Description |
| --- | --- | --- |
| `setSortModel` | `(sortModel: SortModelItem[]) => void` | Replaces the sort model. |
| `toggleSort` | `(colKey: ColumnKey, multi?: boolean) => void` | Goes to the next step of the column's sort cycle: ascending, descending, off by default. With `multi` the other sorts are kept. |
| `getSortCycle` | `(colKey?: ColumnKey) => ReadonlyArray<SortDirection \| null>` | The cycle for a column: its own `sortCycle`, else the grid's, else `['asc', 'desc', null]`. Entries that are not `'asc'`, `'desc'` or `null` are dropped, and so are repeats. |
| `setSortCycle` | `(cycle?: Array<SortDirection \| null>) => void` | Changes the grid's `sortCycle`. |
| `setMultiSort` | `(rule: { key?: MultiSortKey; max?: number }) => void` | Changes `multiSortKey` and `maxSortColumns`. |
| `isMultiSortGesture` | `(e: SortGesture) => boolean` | True when a click or key press with these modifiers adds to a multi-column sort under `multiSortKey`. |
| `ready` | `() => Promise<void>` | Resolves when no part the grid needs is loading: the rows are filtered and sorted and the columns are read. Rejects with the error when a part could not be loaded. See [Filtering and sorting load as a part](#filtering-and-sorting-load-as-a-part). |
| `getPartError` | `() => Error \| null` | The error of a part that could not be loaded after three tries, or `null`. |
| `retryParts` | `() => void` | Tries again to load a part that failed. Does nothing when none did. |
| `refreshOrder` | `() => void` | Settles held rows into their sorted and filtered place. Does nothing when nothing is held. See [Deferred reordering](#deferred-reordering). |
| `setDeferReordering` | `(on: boolean) => void` | Turns the hold-until-refresh option on or off. Turning it off settles held rows. |

### Filtering and search

| Method | Signature | Description |
| --- | --- | --- |
| `setQuickSearch` | `(query: string) => void` | Sets the search text and returns to page 1. |
| `setFilters` | `(filters: ColumnFilter[]) => void` | Replaces column filters and returns to page 1. |
| `setColumnFilter` | `(filter: ColumnFilter \| null, colKey?: ColumnKey) => void` | Sets or clears the filter for one column. Pass `null` plus `colKey` to clear. |
| `setCompoundFilter` | `(compoundFilter: CompoundFilter \| null) => void` | Sets the compound filter. |
| `setSortOptions` | `(options: { sortTypes?, postSort?, sortWorker? }) => void` | Changes the named sort types, the step after sorting and the sort worker, then sorts again. A setting left out goes back to none. The grid props of the same names call it. Needs the grid's row hook, which the React grid and the element add. A bare engine adds it with `registerPipelineHook(createEnterprisePipelineHook())`. |
| `setFilterOptions` | `(options: { ignoreAccents?, searchOptions?, externalFilter? }) => void` | Changes how filters and quick search match, then filters again and returns to page 1. A setting left out goes back to its default. The grid props of the same names call it. |
| `refreshExternalFilter` | `() => void` | Runs `externalFilter` again. Call it after something the function reads has changed. |
| `getFilterFacets` | `(colKey: ColumnKey) => FilterFacets` | Rows per value, and the smallest and largest value, of a column, among the rows that pass every other filter, quick search and `externalFilter`. Counts are keyed as a set filter keys values. Empty on a server-side grid. It reads every row, but the answer is kept until the rows, columns, filters, search or filter options change, so asking again is free. Do not change the returned map. |
| `getFilterProblems` | `() => FilterProblemReport[]` | The filters, and the conditions of the compound filter, that do nothing useful. Each is `{ colKey, operator, reason }`. `reason` is a `FilterProblem`: `unknownColumn`, `unknownOperator`, `invalidRegex`, `regexTooLong`, `regexUnsafe`, `unreadableBetween` or `unknownRelativeDate`. Setting a filter never throws. In development, with `NODE_ENV` set to `development`, each distinct problem is also logged once with `console.warn`. |
| `clearFilters` | `() => void` | Clears column filters, the compound filter and quick search. |
| `setPagination` | `(partial: Partial<PaginationState>) => void` | Merges paging settings. |
| `setPageIndex` | `(pageIndex: number) => void` | Zero based. Clamped during recompute. |
| `setPageSize` | `(pageSize: number) => void` | Held to 1 to 10000, the range `restoreState` accepts. A number that is not finite is ignored. Returns to page 1. |

### Columns

| Method | Signature | Description |
| --- | --- | --- |
| `setColumns` | `(columns: ColumnDef<T>[]) => void` | Replaces definitions. Keeps user order and user-set widths for keys that still exist. An empty list infers columns from the rows, as at creation. |
| `getFormat` | `() => { locale?, currency? }` | The locale and currency set for the whole grid with the options or `setFormat`. |
| `getContext` | `() => unknown` | The `context` option, as it is now. |
| `setContext` | `(context: unknown) => void` | Changes the `context` the column callbacks are given, and works the rows out again. |
| `setColumnWidth` | `(colKey: ColumnKey, width: number) => void` | Clamps to `minWidth` (default 48) and `maxWidth` (default 1200). Marks the column as user-sized, so it leaves flex distribution. |
| `setColumnPinned` | `(colKey: ColumnKey, pin: PinPosition) => void` | `'left'`, `'right'` or `null`. |
| `setColumnHidden` | `(colKey: ColumnKey, hidden: boolean) => void` | Shows or hides one column. |
| `setColumnsHidden` | `(colKeys: ColumnKey[], hidden: boolean) => void` | Several columns, one layout pass. |
| `moveColumn` | `(fromKey: ColumnKey, toKey: ColumnKey) => void` | Moves a column to the target's position. It adopts the target's pin zone. |
| `resetColumns` | `(parts?: ColumnResetPart[]) => void` | Puts the column layout back as the column definitions give it: order, `width`, `hidden` and `pinned`. `parts` is a list of `'order'`, `'widths'`, `'visibility'` and `'pinning'` and resets only those. Sorting, filters and grouping stay. A width the user set stops counting as theirs. |
| `canMoveColumn` | `(fromKey: ColumnKey, toKey: ColumnKey, position?: 'before' \| 'after') => boolean` | Whether a person may make this move. `false` for a column with `reorderable: false` or `lockPosition`, for a move that would shift a `lockPosition` column, and for a `lockPinned` column moved into another pinned zone. The header drag, the keyboard move and the touch drag ask it. `moveColumn` does not. |

### Selection and editing state

| Method | Signature | Description |
| --- | --- | --- |
| `setActiveCell` | `(address: CellAddress \| null) => void` | Sets the active cell and resets the range to that cell. |
| `setSelectionRanges` | `(ranges: CellRange[]) => void` | Replaces the ranges. |
| `setEditingCell` | `(address: CellAddress \| null) => void` | Opens or closes the editor state. |
| `toggleRowSelection` | `(rowId: RowId, selected?: boolean) => void` | Toggles, or sets when `selected` is given. Does not select a row `isRowSelectable` refuses. In single mode selecting replaces the selection. |
| `selectAllRows` | `(selected: boolean) => void` | Selects every row `isRowSelectable` allows within `selectAllScope`, by default across all pages, or clears. With a server-side source that has `getRowIds`, it then adds the ids the server returns, unless the selection changed meanwhile. Group and detail rows are never selected. Selects nothing in single mode. |
| `setSelectedRowIds` | `(rowIds: Iterable<RowId>) => void` | Replaces the selection, skipping rows `isRowSelectable` refuses. Keeps the first id in single mode. |
| `isRowSelectable` | `(row: GridRow<T> \| undefined) => boolean` | True when the row may be selected. |
| `getSelectionMode` | `() => 'single' \| 'multiple'` | The current selection mode. |
| `getGroupSelection` | `(row: GridRow<T>) => 'none' \| 'some' \| 'all' \| null` | With `groupSelectsChildren`, how many rows under a group row, or a tree parent and its descendants, are selected. `null` for any other row. Rows `isRowSelectable` refuses are not counted. |
| `getGroupRows` | `(row: GridRow<T>) => GridRow<T>[]` | The data rows under a group row, however deep and whether the group is open or closed, after the filter. Under a tree parent, the leaf descendants. Empty for any other row and for server-side groups. |
| `toggleGroupSelection` | `(row: GridRow<T>, selected?: boolean) => boolean` | With `groupSelectsChildren`, selects the rows under a group or tree parent, or clears them when all are selected. `selected` forces one. Returns false when the row is not such a parent. One change of the selection. |
| `getSelectAllScope` | `() => SelectAllScope` | What select-all covers. |
| `getSelectAllRows` | `() => GridRow<T>[]` | The rows select-all covers, before `isRowSelectable` is applied. They are the rows shown, so they may be unfiltered until `ready()` resolves. |
| `setSelectionOptions` | `(options: { selectionMode?, isRowSelectable?, selectAllScope?, groupSelectsChildren? }) => void` | Changes the mode, the function or the scope of select-all. Moving to single mode keeps one selected row. The React grid calls it for you. |
| `getSelectableVersion` | `() => number` | Changes whenever `isRowSelectable` is replaced. For callers that cache counts of selectable rows. |
| `setValidationErrors` | `(errors: Record<string, ValidationResult>) => void` | Replaces the error map. |

Selection follows the row. After every row or column recompute, the engine re-resolves the active cell, the editing cell and every range from `rowId` and `colKey` to new indexes. An insert, a remove, a sort, a filter, a column move or a pushed change keeps each address on the same record and column. The rules:

- The active cell whose row or column has gone moves to the nearest valid index. It is cleared when no rows or columns remain.
- The editing cell whose row or column has gone is cleared, which closes the editor.
- A range is two corners, and each corner follows its own record. The range is the rectangle between the two corners in the new order. If the rows between them are no longer contiguous, it still spans corner to corner and covers whatever sits between them now.
- A range with one lost corner moves that corner to the nearest valid index. A range with both corners lost is dropped.
- Rows that leave the current page count as gone.
- The server-side row model is not re-anchored, because its rows load in blocks.

`setActiveCell`, `setSelectionRanges` and `setEditingCell` fill a missing `rowId` or `colKey` from the indexes, so addresses you pass in without them still follow the row. `selectedRowIds` was always keyed by id.

The React grid also holds the viewport still. When rows are inserted or removed above the viewport, the row at the top stays where it is on screen. This does not apply at the very top, after a sort, filter, search or page change, when that row is gone, or when scroll scaling is active.


### Pending, confirmed and rejected changes

An optimistic change is shown at once but is not final until a server accepts it. The engine only records the state. Whatever talks to the server calls these methods. `@cobalt-grid/sync` does so for every change it queues.

A `ChangeTarget` is `{ rowId, colKey? }`. With `colKey` it names a cell. Without it, a whole row.

| Method | Signature | Description |
| --- | --- | --- |
| `markPending` | `(target: ChangeTarget) => void` | The change is waiting for the server. Clears an earlier rejection for the target. |
| `confirmChange` | `(target: ChangeTarget) => void` | The server accepted it. Clears the pending mark and any rejection. |
| `rejectChange` | `(target: ChangeTarget, reason: ChangeReason, restore?: { value: unknown }) => void` | The server refused it. Clears the pending mark and records the reason. With `restore` and a cell target, the server value is written back to the cell. |
| `clearRejection` | `(target: ChangeTarget) => void` | Forgets the recorded reason. |

`ChangeReason` is `{ code?: string; message: string }`. `code` is the protocol error code, such as `validation_failed`.

`GridState.pendingChanges` is a `PendingChangesState`:

| Field | Type | Description |
| --- | --- | --- |
| `cells` | `Record<string, true>` | Pending cells, keyed `<rowId>::<colKey>`. |
| `rows` | `Record<string, true>` | Pending rows, keyed by row id. |
| `rejections` | `Record<string, ChangeRejection>` | The latest refusal for a cell (`<rowId>::<colKey>`) or a row (row id). A `ChangeRejection` is a `ChangeReason` plus `rowId`, `colKey` and `seq`. A refused row add stays here after the row is removed. |
| `rejectionSeq` | `number` | Counts rejections. The latest has this `seq`. |
| `elsewhere` | `Record<string, ChangedElsewhere>` | Cells whose value changed elsewhere while their editor was open, keyed `<rowId>::<colKey>`. A `ChangedElsewhere` is `{ rowId, colKey, value, version? }`. |

`changeKey(rowId, colKey?)` builds the keys. `replaceRowId` carries the marks to the new id.

The React grid draws these states. A pending cell gets `cg-cell-pending` and `aria-busy="true"`, plus text for screen readers from the `changePending` key. A pending row gets `cg-row-pending` and `aria-busy`. A rejected cell gets `cg-cell-rejected`, a corner marker and the reason as its `title`. A rejected row gets `cg-row-rejected`. Every rejection is announced through the live region with `announceChangeRejected`. The colour of the pending marks is `--cg-pending`. See [Theming](THEMING.md).

A cell marked by `elsewhere` gets `cg-cell-elsewhere`, a corner marker and the `changedElsewhere` text as its `title`. The grid announces it with `announceChangedElsewhere`. A refusal with the code `undo_dropped` is shown with the `undoDropped` text, whatever its `message`.

`@cobalt-grid/sync` marks a cell pending when an edit is queued and a row pending when an add or move is queued. It confirms on acknowledgement, unless a later change to the same target is still queued. It rejects with the protocol `error.code` and `error.message` of the operation, or `bad_request` and the transport message when the whole request fails. A rejected add is removed from the engine and its reason is kept under the row key. A conflict that `conflictPolicy` resolves by sending the edit again is pending again. The custom element does not expose these states yet.

### Changes from outside

A change made by someone else must not disturb the user's own edit. These methods give a data source two guarantees: an open editor keeps its text, and undo knows which cells others have changed. `@cobalt-grid/sync` uses them. The engine has no dependency on it, and any other source can call them.

| Method | Signature | Description |
| --- | --- | --- |
| `applyExternalUpdate` | `(rowId: RowId, fields: Record<ColumnKey, unknown>, options?: { version?: number; source?: string }) => boolean` | Merges field values into a row. Values are written as given through the column's `field` or dot path. The column's `valueSetter` does not run, because a push is data and not a user edit. The value for the cell whose editor is open is not written. It is kept in `pendingChanges.elsewhere` with `version`. Returns `false` when the row is not held. `source` is reported on `onRowsChanged`. |
| `getChangedElsewhere` | `(target: { rowId; colKey }) => ChangedElsewhere \| undefined` | The value held back for a cell. |
| `takeChangedElsewhere` | `(target: { rowId; colKey }) => ChangedElsewhere \| undefined` | Returns the held value and forgets it. The caller decides what the cell shows. |
| `trackExternalChanges` | `(cells: Array<{ rowId; colKey }>) => number` | Starts noting changes to these cells and returns a stamp. |
| `changedExternallySince` | `(rowId: RowId, colKey: ColumnKey, stamp: number) => boolean` | True when `applyExternalUpdate` changed a tracked cell after the stamp was taken. |

While a held value exists, the grid keeps the editor's text. When the editor closes, the engine waits one microtask. If nobody has taken the held value by then, the edit was cancelled and the held value is written to the cell. A commit takes it first, through `onCellValueChanged`, so the code that handles the commit decides between the user's value and the held one. `@cobalt-grid/sync` does this with its conflict policy.

`useCobaltGrid` tracks the cells of every history step. Pushed changes use `applyExternalUpdate` and never enter history. On `undo` or `redo`, a mutation whose cell was changed from outside since the step was recorded, or last run, is left out. The cell gets a rejection with the code `undo_dropped` and no change is sent for it. A step with nothing left is dropped. The other cells of a step still run.

### Grouping, tree, pivot and master-detail

| Method | Signature | Description |
| --- | --- | --- |
| `setGrouping` | `(grouping: Partial<GroupingState>) => void` | Merges grouping settings. |
| `toggleGroupExpanded` | `(groupKey: string) => void` | Flips one group. A key that starts `pivot-group::` flips a pivot row group. |
| `toggleGroupExpanded` | `(groupKey: string) => void` | Flips one group. |
| `setColumnTitle` | `(colKey: ColumnKey, title: string \| null) => void` | Gives a column a title of the user's, over `title` and `headerValueGetter`. `null` or empty text goes back to them. Kept when the columns are set again, and saved by `serializeState` as `columnTitles`. |
| `getColumnTitles` | `() => Record<ColumnKey, string>` | The titles set with `setColumnTitle`. The same object until one changes. |
| `getPinnedAreas` | `() => PinnedAreas` | The width and collapsed state set for each pinned area, as `{ left?, right? }` of `{ width: number \| null, collapsed: boolean }`. The same object until one changes. |
| `setPinnedAreas` | `(areas: PinnedAreas) => void` | Sets them. A side left out has none. Saved by `serializeState` as `pinnedAreas`. See [Pinned areas](#pinned-areas). |
| `getColumnEdits` | `() => ColumnEdits \| null` | The columns users added, duplicated and removed, or null while there are none. The same object until they change. |
| `setColumnEdits` | `(edits: ColumnEdits \| null) => void` | Sets those columns over the app's, without an undo step. Kept when the columns are set again. Use `addColumn`, `duplicateColumn` and `removeColumn` for undo. |
| `setColumnAggFunc` | `(colKey: ColumnKey, aggFunc: AggregationFnName \| null \| undefined) => void` | Sets the total a column shows on group rows, totals rows and the grand total, over the column's own `aggFunc`. `null` shows none, `undefined` goes back to the column's own. The choice is kept when the columns are set again, and is saved by `serializeState` as `columnTotals`. |
| `expandAll` | `() => void` | Opens every group, or every tree node when tree data is on. Forgets what the user opened or closed before. Does nothing for server-side groups, whose keys are not all known. |
| `collapseAll` | `() => void` | Closes every group or tree node. |
| `expandToLevel` | `(level: number) => void` | Opens the groups or tree nodes nested less than `level` deep and closes the rest. `1` opens the top level, so its children show. Sets `expandLevel` on the grouping state or tree config. Server-side groups only close. |
| `setTotals` | `(totals: Partial<TotalsState>) => void` | Turns group totals rows and the grand totals row on, moves them or turns them off with `null`. See [Group and grand totals](#group-and-grand-totals). |
| `setTreeData` | `(treeData: Partial<TreeDataConfig<T>>) => void` | Merges tree settings. |
| `toggleTreeNodeExpanded` | `(nodeId: string) => void` | Flips one tree node. With `treeData.accordion` it closes the open nodes beside it when it opens. With `treeData.getChildren` it loads the children of a node that has not loaded. |
| `loadTreeChildren` | `(nodeId: string) => Promise<void>` | Loads the children of a node with `treeData.getChildren`. Does nothing for a node that has loaded or is loading, and asks again after a failure. Never rejects. See [Lazy tree children](#lazy-tree-children). |
| `refreshTreeChildren` | `(nodeId?: string) => void` | Takes out the rows `getChildren` loaded under a node, or under every node, and loads them again where the node is open. |
| `getTreeChildrenState` | `(nodeId: string) => { status: 'idle' \| 'loading' \| 'loaded' \| 'error'; error?: unknown }` | Where a node's `getChildren` stands. |
| `setPivot` | `(pivot: Partial<PivotConfig>) => void` | Merges pivot settings. |
| `setPivotRowsExpanded` | `(open: boolean) => void` | Opens or closes every row group of a pivot with `rowSubtotals`. |
| `getPivotColumns` | `() => ColumnDef<T>[]` | Every column the pivot makes, including ones hidden by a closed column group. Empty when the pivot is off. |
| `toggleMasterRowExpanded` | `(rowId: RowId) => void` | Opens or closes a master row's detail. |
| `setMasterDetail` | `(config: Partial<MasterDetailConfig<T>>) => void` | Merges master-detail settings: `enabled`, `detailHeight` and `isRowMaster`. Rows are worked out again. |
| `toggleMasterRowExpanded` | `(rowId: RowId, expanded?: boolean) => void` | Opens or closes a master row's detail, or sets it when `expanded` is given. With `singleOpen`, opening one closes the others. |
| `setExpandedMasterRows` | `(rowIds: Iterable<RowId>) => void` | Replaces the open detail rows. With `singleOpen` only the first id is kept. Does nothing when the set is the same. |
| `setDetailHeight` | `(masterRowId: RowId, height: number \| null) => void` | Gives a detail row the height its content needs, at least 24 px, or with `null` takes it back to `getDetailHeight` or `detailHeight`. The React grid calls it for `autoDetailHeight`. |
| `setMasterDetail` | `(config: Partial<MasterDetailConfig<T>>) => void` | Merges master-detail settings: `enabled`, `detailHeight`, `isRowMaster`, `getDetailHeight`, `singleOpen` and `autoDetailHeight`. Rows are worked out again. |

### Layout

| Method | Signature | Description |
| --- | --- | --- |
| `setViewportWidth` | `(width: number) => void` | Width available to columns. Drives `flex`. The React component calls it for you. |
| `setDefaultRowHeight` | `(height: number) => void` | Minimum 12. |
| `setRowHeightResolver` | `(resolver: ((row: GridRow<T>, index: number) => number \| undefined) \| null) => void` | Supplies measured row heights. A row's own `height` wins. `null` restores the uniform fast path. Ignored in server-side mode. |
| `refreshRowHeights` | `() => void` | Rebuilds the row offsets from the resolver and notifies listeners, with no filter or sort work. |
| `getDefaultRowHeight` | `() => number` | Current default. |
| `setRowHeightFn` | `(fn: ((row: GridRow<T>) => number \| undefined) \| null) => void` | Sets `getRowHeight`. Listeners are told only when a row's height changed. |
| `getRowHeightFn` | `() => ((row: GridRow<T>) => number \| undefined) \| null` | The current `getRowHeight`. |
| `getFixedRowHeight` | `(row: GridRow<T>) => number \| undefined` | The height from the row's own `height` or `getRowHeight`, before any measured height. |
| `setRowSpacing` | `(spacing: number) => void` | Pixels between rows. Counted in the virtualiser's row heights. |
| `getRowSpacing` | `() => number` | Current spacing. |
| `getColumnWidth` | `(colKey: ColumnKey) => number` | Resolved width, then explicit width, then the default. |
| `getFitColumns` | `() => 'width' \| 'content' \| undefined` | The `fitColumns` mode. |
| `setFitColumns` | `(mode?: 'width' \| 'content') => void` | Changes the mode. `'width'` takes effect on the next layout, and `undefined` brings back the set widths. `'content'` is carried out by the component. |
| `fitColumnsToWidth` | `() => void` | Scales the columns that can be resized to fill the viewport once, and keeps the widths as set widths. Skips user-sized and `flex` columns. |
| `setFittedWidth` | `(colKey: ColumnKey, width: number) => void` | Sets a width as a fit and not as the user's own, so it clamps to `minWidth` and `maxWidth` but does not leave flex or `fitColumns`. Does nothing for a user-sized column. |
| `isColumnSizedByUser` | `(colKey: ColumnKey) => boolean` | True after `setColumnWidth` or a drag on the handle. |

### Server-side

| Method | Signature | Description |
| --- | --- | --- |
| `ensureRowsLoaded` | `(startRow: number, endRow: number) => void` | Loads the blocks covering both inclusive row indexes. Safe to call on every scroll frame. |
| `setServerSide` | `(source: ServerDataSource<T> \| null) => void` | Swaps the data source after the engine was made. The cached blocks are dropped, answers still in flight are ignored and the first block loads at once. `null` goes back to client-side rows. |
| `fetchServerRows` | `(options?: ServerFetchOptions) => Promise<ServerFetchResult<T>>` | Reads every row for the sort, filters and search now in use, from the data source, a block after another. Nothing is cached and the grid is not touched. Rejects with an error named AbortError when `signal` aborts. See [Exporting every row from the server](#exporting-every-row-from-the-server). |
| `refreshServerSide` | `() => void` | Drops every cached block and refetches the current viewport. |
| `updateServerRow` | `(rowId: RowId, patch: Partial<T>) => boolean` | Merges `patch` into a loaded row, found by key, without a refetch. Returns `false` when no cached block holds the row. |
| `markServerBlocksStale` | `(blocks?: number[]) => void` | Marks cached blocks stale, all of them when `blocks` is omitted. Their old rows stay on screen. Stale blocks in view refetch at once and the rest when next in view. The scroll position is kept. A failed refetch keeps the old rows and the stale mark. |
| `markServerGroupsStale` | `(paths?: unknown[][]) => void` | Server-side grouping. Marks the group levels on the path of each given row stale. A path is the row's group values, outermost group column first. Every level from the outermost to the rows of the innermost group is marked. With no paths, every level is marked. Stale levels keep their old rows and refetch when in view. |
| `refreshServerBranch` | `(path: unknown[]) => void` | Server-side grouping or tree data. Refetches one branch. `path` is the group values, or the row ids for tree data, down to the group or row, outermost first. The levels under it, its own rows included, and the levels above it, whose count and totals can change, are marked stale. Branches beside it keep their rows. Stale levels in view refetch at once and keep their old rows on show until the new ones arrive. A closed branch refetches when it is next opened. An empty path marks every level. It also clears the data source's `cache`. |
| `setServerTotalRows` | `(total: number) => void` | Corrects the total row count and drops blocks that start past it. Every block response also sets the total. |
| `getServerSideInfo` | `() => { blockSize: number; cachedBlocks: number; pendingBlocks: number; staleBlocks: number }` | Cache statistics. |
| `isServerSide` | `() => boolean` | Whether a data source was supplied. |
| `serverEditing` | `() => { update: boolean; add: boolean; remove: boolean }` | Which of `updateRows`, `addRows` and `removeRows` the data source has. See [Editing server-side rows](#editing-server-side-rows). |

### Persistence

| Method | Signature | Description |
| --- | --- | --- |
| `serializeState` | `() => SerializedGridState` | Snapshot of column and query state. |
| `getStateExtra` | `(key: StateExtraKey) => SerializedGridState[K]` | The saved data of a part outside the engine, which `serializeState` includes and `restoreState` sets without checking it. `StateExtraKey` is `'pivotLayouts'` or `'chartModels'`. The saved pivot layouts and the React grid's chart models keep their data here, and check it when they read it. |
| `setStateExtra` | `(key, value) => void` | Sets what `getStateExtra` gives and tells subscribers, so `persistState` saves it. `undefined` takes it away. |
| `restoreState` | `(snapshot: Partial<SerializedGridState>, options?: { only?: Array<keyof SerializedGridState> }) => RestoreReport` | Applies the fields that are present, after checking them. Columns must exist, filter operators and sort directions must be known, `pageSize` must be a whole number from 1 to 10000 and widths must be finite and above zero. Anything else is left out and listed in `dropped` as `{ path, reason }`. A regex filter that is refused is kept and shows in `getFilterProblems`. Widths restored for a `flex` column are ignored until the user resizes that column. Restoring `filters` also clears the compound filter unless the snapshot has one. A column the saved `columnOrder` leaves out goes last. | `only` applies just the named fields of the snapshot, so a saved view can restore its columns and leave the sort and filters as they are.

## Changing data in place

By design, the grid does not watch the objects you give it. Rows are plain objects that the engine shares with you. A write such as `row.price = 5` changes the object and nothing else, so sort, filter, totals and formulas still hold the old answer. The ways to change data are `updateCell`, `updateCells` and `applyTransaction`, or `setRows` with new rows. There are two more for code that changes the objects directly.

### refreshRows

`engine.refreshRows(rowIds)` says that these rows were changed in place. The engine reads them again and runs filter, sort, quick search, totals and formulas. It returns the number of rows it found, in the rows or the pinned rows. Unknown ids are ignored. It notifies once.

```ts
const row = engine.getRowById(7)!;
row.data.price = 5;
engine.refreshRows([7]);
```

The cost is a pass over all rows, as for a change of sort, whatever the number of ids. Cell edits through `updateCell` take a faster path where they can. Group several changes into one call, or put them in `engine.batch`.

### trackDataMutations

With `trackDataMutations: true` in the grid options or the `CobaltGrid` props, the engine does the call for you. It hands out each row's `data` as a Proxy. A write to it, at any depth, such as `row.data.price = 5`, `delete row.data.note` or `row.data.tags.push('a')`, marks the row. The rows marked in one tick are refreshed together in the next microtask, with one call of `refreshRows`.

```tsx
const api = useCobaltGrid<Order>({ rows, columns, trackDataMutations: true });
api.engine.getRowById(7)!.data.price = 5; // the grid updates on its own
```

What this costs and changes:

- Change the data the grid gives back, from `engine.getRowById`, `state.rawRows` or an event. A write to the original objects you passed in is not seen, because they are not the proxies.
- The data is no longer the same object as the one you passed. `row.data === original` is false. The proxy leaves the original object changed too, so both show the same values.
- Every read of a row goes through the proxy, and a nested object is wrapped when it is read. Expect reads to cost a few times more. Turn it on for grids of thousands of rows, not hundreds of thousands.
- Only plain objects and arrays are tracked. A `Date`, a `Map` or an instance of your own class is returned as it is, and a change inside it is not seen.
- Each refresh costs a pass over all rows. A loop that writes to a thousand rows is one refresh. A write every frame to one row is one pass every frame.
- The refresh is asynchronous. The state is updated in the next microtask. Call `refreshRows` yourself to update at once.
- The edits the grid makes itself, such as a typed cell, keep their tracking.
- It is read once, when the engine is made. It is off by default and nothing changes for a grid without it.

For anything the engine cannot see, such as a `valueGetter` that reads an outside value, use `invalidateCaches()`.

## Linking grids

`linkGrids` is in its own entry, `@cobalt-grid/core/link`, so a page that does not link grids does not load it. It makes what is selected in one grid drive another, for master and detail across two grids on a page. It works on engines, so it is the same for `useCobaltGrid`, the `CobaltGrid` `engine` prop and the custom element. `createGridChannel` is a small message bus for the cases that need more than two grids.

```tsx
import { linkGrids } from '@cobalt-grid/core/link';

const customers = useCobaltGrid<Customer>({ rows: customerRows, columns: customerColumns, enableRowSelection: true });
const orders = useCobaltGrid<Order>({ rows: orderRows, columns: orderColumns });

useEffect(() => linkGrids(customers.engine, orders.engine, { match: { from: 'id', to: 'customerId' } }), [customers.engine, orders.engine]);
```

Tick a customer and the orders grid shows that customer's orders. Tick two and it shows both. Clear the ticks and it shows all orders again.

| Name | Description |
| --- | --- |
| `linkGrids(source, target, options?)` | Starts the link and returns a function that ends it. The function also removes the filter that `match` set. The link runs once at once, so the target starts in step. |
| `LinkGridsOptions.from` | What counts as the selection. `'selectedRows'` is the ticked rows, in the order they were ticked. It is the default. `'activeRow'` is the row of the active cell. |
| `LinkGridsOptions.match` | `{ from, to }`. Keeps the target to rows whose `to` column holds the value of the `from` column in a selected source row. It sets one `in` filter on `to`, which replaces a filter the user set on that column. The source value is read as the grid shows it, so a `valueGetter` counts. |
| `LinkGridsOptions.whenEmpty` | With `match`, what the target shows when nothing is selected. `'all'` clears the filter and shows every row. It is the default. `'none'` shows no rows. |
| `LinkGridsOptions.apply` | `(rows, target) => void`. Called with the selected rows after each change, to do anything else to the target. It runs after `match`. |
| `LinkGridsOptions.channel`, `topic` | Also publishes each change to a `GridChannel`. `topic` defaults to `'cobalt-grid:selection'`. |
| `GridLinkMessage` | What is published: `{ rows, ids }`, the selected rows of the source and their keys. |
| `createGridView(source, options?)` | A second view of the rows of `source`. See [Two views of one dataset](#two-views-of-one-dataset). |
| `createTransposedView(source, options?)` | A live sideways view of `source`, with records as columns. See [A live sideways grid](#a-live-sideways-grid). |
| `TransposedView` | What it returns: `{ engine, destroy }`. |
| `TransposedViewOptions` | `{ labelColumn?, fieldTitle?, fieldWidth?, recordWidth?, options? }`. |
| `alignGrids(engines, options?)` | Keeps the column widths, order, visibility and pinning of several engines the same. See [Aligned grids](#aligned-grids). |
| `AlignGridsOptions` | `{ widths?, order?, visibility?, pinning? }`. |
| `GridView<T>` | What it returns: `{ engine, destroy }`. |
| `createGridChannel()` | Makes a `GridChannel`. |
| `GridChannel` | `publish(topic, payload)` and `subscribe(topic, listener)`, which returns an unsubscribe function. Topics are strings. Nothing is kept, so a subscriber hears only what is published after it joins. |

A change is passed on only when the selected keys change. Editing a cell of a selected row does not run the link again. One source can have many links, and a target can have links from several sources if each uses its own column in `match`.

### Linking grids in the element

The link takes engines, and each element holds one as `gridEngine`, so `linkGrids` works on elements as it is, with no attribute or property. Link when both elements are in the page, and call the function it returns when either leaves.

```js
import { linkGrids } from '@cobalt-grid/core/link';

const customers = document.querySelector('#customers');
const orders = document.querySelector('#orders');
customers.setAttribute('row-selection', '');
const unlink = linkGrids(customers.gridEngine, orders.gridEngine, { match: { from: 'id', to: 'customerId' } });
```

Every option and the rules above are the same. `alignedGrids` keeps the columns and the sideways scroll of elements in step: see [Page scroll, cards and aligned grids in the element](#page-scroll-cards-and-aligned-grids-in-the-element).

### An engine you made, in the element

The element makes its own engine. Set `engine` to show one you made instead, such as a transposed view or the engine of a workbook sheet. It works before the element is in the page and after.

```js
import { createTransposedView } from '@cobalt-grid/core/link';

const view = createTransposedView(main.gridEngine, { labelColumn: 'name' });
sideways.engine = view.engine; // a second <cobalt-grid>
// later
sideways.engine = null; // back to the element's own engine
view.destroy();
```

- Who destroys it: you do. The element never destroys an engine it was given. It stops following it when the element leaves the page, and follows it again when it is back. Clear `engine` or give the element another one before you destroy yours, as the element would draw a stopped engine.
- Switching: setting another engine, or `null`, takes the grid back to a fresh state on the new engine. An open editor closes. The undo history is the new engine's own. The parts that are on, such as the side bar, start again on the new engine. Selection and scroll are not carried over. `null` goes back to the engine the element made, with the rows it had.
- Attributes and the engine: an attribute that is there is applied to the engine you gave: `locale`, `currency`, `read-only`, `quick-search`, `pagination`, `page-size`, `row-height` and `track-data-mutations`. An attribute that is not there leaves the option of your engine as it is. So `read-only` is not turned off by its absence. Remove an attribute that was there and the element puts back its default.
- `columns` and `rows` set on the element go to the engine it shows now. Do not set them with an engine you made. Set the data on your engine.
- `gridEngine` is the same engine as `engine`, and stays read-only.
- Undo and redo: a grid that shows the `engine` of `createTransposedView` undoes and redoes the source's history. Ctrl+Z and Ctrl+Y, `undo()`, `redo()`, `canUndo`, `canRedo` and the Undo and Redo buttons act on the source, so an undo in the sideways grid takes the edit back in the source grid and in itself. This is the same as the React grid.
- The wrappers take it as a prop named `engine`: Vue, Preact and Solid as a prop, Svelte as a prop (keep the engine out of `$state`, or use `$state.raw`), Angular as `[engine]`, and Lit as `.engine=${engine}`. With `engine`, the Vue, Svelte, Angular, Solid and Preact wrappers ignore `rows` and `columns`, as the engine you made holds the data. In development they log one warning if you give both. The engine goes in first, so `serverSide`, `masterDetail` and `autoMergeColumns` still reach it. Remove `engine` and `rows` and `columns` apply to the element's own engine. Vue takes an engine held in a `ref` or `reactive`. Lit sets an object or array binding again on every render and has no such rule, so with Lit pass `engine` alone.

### A live sideways grid

`createTransposedView(source, options?)` makes an engine that shows the visible rows of `source` as columns and its visible columns as rows, so a record reads down the page. It is not a copy, as `transposeGrid` makes. It follows the source, and edits go back to it.

```tsx
import { createTransposedView } from '@cobalt-grid/core/link';

const view = useMemo(() => createTransposedView(main.engine, { labelColumn: 'name' }), [main.engine]);
useEffect(() => () => view.destroy(), [view]);

<CobaltGrid engine={view.engine} />
```

- A change to a cell, an added or removed row, a sort, a filter or a hidden column of the source shows in the view. A record becomes a column, titled by the text of `labelColumn`, or the first shown column, or `Row n`. The column of field names is pinned left.
- A cell of the view is editable where the source cell is. The text typed is read as the source column reads it, so a number column takes `12`. The write is a cell edit of the source, which goes through its `valueSetter`, so the source's events apply. It is also one step of the source's undo history, and the view's `undo`, `redo`, `canUndo` and `canRedo` are the source's, so an undo in either grid takes the edit back in both. In React, Ctrl+Z and Ctrl+Y, `api.undo()`, `api.redo()` and the toolbar buttons of a grid that shows the view act on the source's history. The view engine has `historySource`, which is the source, typed as `SharedHistory` (`canUndo`, `canRedo`, `undo`, `redo` and `changedExternallySince`). The view's own history stays empty.
- Cells are shown as the source shows them, with its formatter. Every cell opens the plain text editor, since a row mixes field types.
- Group, detail, action and button columns are left out. Group rows of the source are not shown.
- Each change to the source sets the rows of the view, so keep it to a few hundred records. Use `engine.batch` for many edits.

| Option | Description |
| --- | --- |
| `labelColumn` | The key of the column whose text titles each record column. |
| `fieldTitle` | The title of the column of field names. Default Field. |
| `fieldWidth` | Its width. Default 170. |
| `recordWidth` | The width of each record column. Default 145. |
| `options` | Other `GridOptions` of the view's engine, except `rows` and `columns`. `readOnly` follows the source unless set. |

### Two views of one dataset

`createGridView(source, options?)` makes a second engine that shares the rows of `source` and has everything else of its own: sort, filters, quick search, grouping, tree data, pagination, selection and, if you pass `options.columns`, columns. Use it for two grids on one dataset, such as a flat list and a grouped summary. `options` is any `GridOptions` except `rows`.

```tsx
import { createGridView } from '@cobalt-grid/core/link';

const main = useCobaltGrid<Order>({ rows, columns });
const summary = useMemo(() => createGridView(main.engine, { grouping: { columns: ['region'], expandedGroups: {} } }), [main.engine]);
useEffect(() => () => summary.destroy(), [summary]);

<CobaltGrid engine={main.engine} />
<CobaltGrid engine={summary.engine} />
```

- A cell edit, an added, removed or moved row, `setRows` and a replaced key in either engine show in the other. Sort, filters, grouping, selection and the active cell do not.
- The view starts with the rows of `source` and, without `options.columns`, its columns. It has the grouping, tree and pivot code, so those options work in it.
- Each change to the rows of one engine sets the rows of the other, which costs the size of the data. Keep it to a few views, and use `engine.batch` for many edits.
- The `onRowsChanged` and cell events fire in the engine that was changed. The other engine gets its rows replaced, so its `onRowsChanged` does not fire. Undo history is per engine. Server-side data is not shared.
- `destroy()` stops the sharing and destroys the view's engine. It leaves `source` as it is.

## Building a grid from parts

`@cobalt-grid/react/parts` has the pieces of a grid with no look of their own, for a page that needs its own markup. `useCobaltGrid` runs the engine, which sorts, filters and works out the rows in view. The parts draw them. A shared renderer that does not depend on React is planned. These parts are thin, so code written with them keeps working when it arrives.

```tsx
import { useCobaltGrid } from '@cobalt-grid/react';
import { GridPartsBody, GridPartsHeader, GridPartsRoot } from '@cobalt-grid/react/parts';

function Table({ rows }: { rows: Row[] }) {
  const api = useCobaltGrid<Row>({ rows, columns });
  return (
    <GridPartsRoot api={api} height={360}>
      <GridPartsHeader />
      <GridPartsBody />
    </GridPartsRoot>
  );
}
```

The parts have only the structure and the styles they need to work: positions, sizes and the sticky header. Colours, borders and fonts are yours. Every part passes other props, such as `className`, `style` and event handlers, to its element.

| Name | Description |
| --- | --- |
| `GridPartsRoot` | The scrolling container, with `role="grid"`. Props: `api` (the result of `useCobaltGrid`), `rowHeight` in pixels (default 32), `height` (default 400) and the props of a `div`, such as `aria-label`, which names the grid. It takes `tabIndex={0}` so the scrolling area can be reached with the keyboard, and a `tabIndex` of yours replaces it. It reads its size, tracks the scroll position and gives both to the parts inside it. It sets the engine's default row height. |
| `GridPartsHeader` | The header row, sticky at the top. Its `children` is a function `(column) => node` that draws each header cell. The default draws a `GridPartsHeaderCell` for each visible column. |
| `GridPartsHeaderCell` | One header cell. Props: `column` and optional `children`. A click sorts, and Shift, Ctrl or Cmd adds the column to the sort. It sets `aria-sort`. The default content is the title and a sort mark. A column with `sortable: false` does not sort. |
| `GridPartsBody` | The rows. Only the rows in view and a few around them are drawn. Its `children` is a function `(row, index) => node`. The default draws a `GridPartsRow` for each. |
| `GridPartsRow` | One row, placed by its offset. Props: `row`, `index` and optional `children`. It has `data-row` with the row key, and `data-selected` when the row is selected. The default content is a `GridPartsCell` for each visible column. |
| `GridPartsCell` | One cell. Props: `row`, `column` and optional `children`. The default content is the formatted value. It has `data-col` with the column key. |
| `useGridParts()` | The shared context: `api`, `scrollTop`, `viewportHeight`, `rowHeight` and `width`. Throws outside a `GridPartsRoot`. |
| `useVirtualRows(api, scrollTop, viewportHeight)` | The rows in a scroll window, as `{ items, totalHeight }`. Each item has `row`, `index`, `top` and `height`. Use it to make a scroller of your own. |
| `GridPartsRootProps`, `GridPartsHeaderProps`, `GridPartsHeaderCellProps`, `GridPartsBodyProps`, `GridPartsRowProps`, `GridPartsCellProps`, `VirtualRows` | The types of the above. |

What this first version does not have: virtual columns, cell editing, keyboard movement, range selection, column resizing and moving, pinned columns and rows, and grouping rows. The engine does these, so they can be added with your own handlers, for example `api.engine.toggleRowSelection(row.id)` in a row's `onClick`. The `react-parts` starter shows a small grid made this way. It is React only. The custom element does not have the parts.

## Themes in code

`@cobalt-grid/react/theme` builds a theme from typed settings, mixes parts of the built-in themes, swaps icon sets, and reads and writes design token files. The main entry does not load it. See [Theming](THEMING.md#themes-in-code) for the guide.

```tsx
import { CobaltGrid } from '@cobalt-grid/react';
import { createTheme } from '@cobalt-grid/react/theme';

const theme = createTheme({ base: 'alpine', colours: 'midnight', icons: 'bold', accent: '#e11d48', density: 'compact' });

<CobaltGrid rows={rows} columns={columns} {...theme.props} />;
```

`createTheme(options?: CreateThemeOptions): CobaltTheme`. Later steps win: `base`, then `colours`, `inputs` and `density`, then `accent`, `fontFamily`, `fontMono`, `fontSize` and `radius`, then `tokens`. An unknown theme, icon set, density or token name throws.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `name` | `string` | `'custom'` | The name of the theme. It makes the class `cg-custom-<name>`. |
| `base` | `BuiltInThemeName` | `'obsidian'` | The built-in theme to start from. It is also the grid's `theme` prop. |
| `colours` | `BuiltInThemeName` | the base | Take every colour, chart colour, shadow and `color-scheme` of this theme. |
| `inputs` | `BuiltInThemeName` | the base | Take the control shape of this theme, which is `--cg-radius` and `--cg-radius-sm`. |
| `icons` | `IconSetName \| IconOverrides` | built-in | An icon set by name, or your own map as for the grid's `icons` prop. |
| `density` | `ThemeDensity` | `'default'` | `'compact'` (row 28, 12px type, 8px padding), `'comfortable'` (row 44, 14px type, 16px padding) or `'default'`, which keeps the base's. |
| `rowHeight` | `number` | from `density` | A row height in pixels. It wins over `density`. Must be above 0. |
| `accent` | `string` | the base's | The accent colour. `--cg-accent-soft` and `--cg-range-bg` become tints of it, and `--cg-accent-contrast` becomes black or white, whichever reads better. A value that is not hex or `rgb()` sets `--cg-accent` alone. |
| `fontFamily` | `string` | the base's | `--cg-font-family`. |
| `fontMono` | `string` | the base's | `--cg-font-mono`. |
| `fontSize` | `string \| number` | the base's | `--cg-font-size`. A number is pixels. |
| `radius` | `string \| number` | the base's | `--cg-radius`. A number is pixels and also sets `--cg-radius-sm` to 60 percent of it. |
| `tokens` | `Partial<ThemeTokens>` | none | Any token by name, set last. |

`CobaltTheme` has these members.

| Member | Type | Description |
| --- | --- | --- |
| `name`, `base`, `className` | `string`, `BuiltInThemeName`, `string` | As above. |
| `tokens` | `ThemeTokens` | A value for every token. |
| `style` | `CSSProperties` | Only the tokens that differ from the base, for the grid's `style` prop. |
| `icons`, `iconSet` | `IconOverrides \| undefined`, `IconSetName \| undefined` | The icon map, and its set name when it came from one. |
| `density`, `rowHeight` | `ThemeDensity`, `number \| undefined` | The density, and the row height it implies. |
| `options` | `CreateThemeOptions` | The options it was made from, with `name` and `base` filled in. |
| `props` | `ThemeGridProps` | `{ theme, style, icons?, rowHeight? }`. Spread it on `CobaltGrid`. |
| `css(selector?)` | `string` | A rule with every token. The default selector is `.cg-vars.<className>`. |

Other exports of `@cobalt-grid/react/theme`:

| Name | Description |
| --- | --- |
| `builtInTokens(name)` | Every token of a built-in theme. |
| `builtInThemes()` | Every built-in theme as a `CobaltTheme`, by name. |
| `THEME_TOKEN_NAMES`, `ThemeTokenName`, `ThemeTokens` | The tokens, as a list, a union type and a record. Generated from `scripts/theme-tokens.json`, so a new token is a new type member. |
| `BUILT_IN_THEME_NAMES`, `BuiltInThemeName`, `THEME_TITLES` | The built-in themes and their titles. |
| `TOKEN_PART`, `ThemePart` | The part each token belongs to: `'colours'`, `'typography'`, `'inputs'` or `'density'`. |
| `iconSet(name)`, `ICON_SET_NAMES`, `IconSetName` | The icon sets: `'cobalt'` (the built-in icons, an empty map), `'bold'` (heavy strokes with square ends) and `'duotone'` (light strokes with a tint inside closed shapes). The map is made once and shared. |
| `ThemeGridProps`, `ThemeDensity` | The types of `props` and `density`. |
| `themeToDtcg(theme, options?)` | A theme as a Design Tokens Community Group file. |
| `themesToDtcg(themes, options?)`, `builtInThemesToDtcg(options?)` | Several themes in one DTCG file, one top-level group each. |
| `themesToTokensStudio(themes)`, `builtInThemesToTokensStudio()` | A Tokens Studio file: a token set for each theme, with `$themes` and `$metadata`. |
| `themeFromTokens(file, options?)` | Turns a DTCG or Tokens Studio file, as an object or JSON text, into a `CobaltTheme`. Throws on JSON that does not parse or is not an object. |
| `TokenFile`, `TokenExportOptions`, `ThemeFromTokensOptions` | The types of those. |

`TokenExportOptions.valueFormat` is `'string'` (default, colours and sizes as CSS text) or `'object'` (the objects of the 2025.10 DTCG draft: `{ colorSpace, components, alpha, hex }` and `{ value, unit }`).

`ThemeFromTokensOptions`:

| Option | Type | Description |
| --- | --- | --- |
| `theme` | `string` | Which theme to read from a file that holds several: the top-level group (DTCG) or token set (Tokens Studio). Default the first. Throws if it is not there. |
| `base` | `BuiltInThemeName` | The built-in theme to start from. Default the one in the file, then `'obsidian'`. |
| `name` | `string` | The name of the theme. Default the one in the file, then the group or set name. |
| `map` | `Record<string, ThemeTokenName>` | Your own token paths, such as `Colors.Brand.Primary`, to theme tokens. Not case sensitive. |
| `onSkip` | `(path, reason) => void` | Called for each token that is not used, because the name is not a theme token or the value cannot be read. |

## Theme designer

`ThemeDesigner` from `@cobalt-grid/react/designer` is a visual designer for themes and grids. The main entry does not load it, and its own code loads when the first one is drawn. It shows a preview grid with a contrast check, and three tabs. Theme has the base, colours, controls, icon set and density, then an editor for every token: a colour picker for hex colours, a number input for pixel sizes and a text box for the rest. Grid has toggles for common options and the props to copy. Export gives CSS, `createTheme` code, DTCG tokens and Tokens Studio tokens, and has a box to import a token file. The interface is in English only. `ThemeDesignerProps` is the type of its props.

```tsx
import { ThemeDesigner } from '@cobalt-grid/react/designer';

<ThemeDesigner initial={{ base: 'alpine' }} onChange={(theme, gridProps) => save(theme.options, gridProps)} />;
```

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `initial` | `CreateThemeOptions` | obsidian | The theme to start from. Read once, when the designer is drawn. |
| `rows` | `Record<string, unknown>[]` | a sample table | The rows of the preview grid. |
| `columns` | `CobaltGridColumn[]` | sample columns | The columns of the preview grid. Use with `rows`. |
| `height` | `number` | `380` | The height of the preview grid in pixels. |
| `onChange` | `(theme: CobaltTheme, gridProps: Record<string, boolean>) => void` | none | Called when the theme or the grid options change, and once when first drawn. `gridProps` holds only the options that differ from the grid's defaults. |
| `className`, `style` | `string`, `CSSProperties` | none | For the outer element. |

The grid options it toggles are `showToolbar`, `showStatusBar`, `showFormulaBar`, `showFloatingFilters`, `showGroupPanel`, `enableRowSelection`, `enableColumnTotals`, `rowNumbers`, `showRowLines`, `showColumnLines` and `stripedRows`. Changing the base theme or the colours clears edits to single tokens.

## Developer tools

`CobaltGridDevtools` is a panel for development that shows what the engine is doing. Import it from `@cobalt-grid/react/devtools`. The main entry does not load it, so an app that does not import it does not ship it.

```tsx
import { CobaltGridDevtools } from '@cobalt-grid/react/devtools';

const api = useCobaltGrid<Row>({ rows, columns });
return (
  <>
    <CobaltGrid engine={api.engine} columns={columns} />
    <CobaltGridDevtools api={api} />
  </>
);
```

It starts as a small button. The panel is a separate file that loads the first time it is opened. It has three tabs.

| Tab | Shows |
| --- | --- |
| State | Rows, rows after filter and sort, rows shown, columns, sort, filters, quick search, page, selected rows, the active cell, the state and data versions, `cacheVersion` and whether undo and redo are possible. |
| Timings | How often `engine.recompute` ran, by scope, and the time of the last, the slowest and all of them. Also how many changes the engine announced. |
| Events | A log of the last 200 changes: sort, filter, search, page, selection, active cell, editor, column layout, data, row events, undo and redo. |

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `api` | `{ engine: GridEngine<T> }` | required | The result of `useCobaltGrid`, or anything with the grid's `engine`. |
| `defaultOpen` | `boolean` | `false` | Open the panel at first. |
| `force` | `boolean` | `false` | Show it when `NODE_ENV` is `production`. Without it the component renders nothing in a production build and does not watch the engine. |

To time `recompute`, the panel wraps that one method on the engine and takes the wrapper off when the component unmounts. Use one panel for each grid. The timings include the work of everything that ran inside the call. `CobaltGridDevtoolsProps` is the type of the props. The component is React only. The element has the same panel as the `devtools` property: see [Developer tools in the element](#developer-tools-in-the-element).

## Server-side row model

Pass a `ServerDataSource` as the `serverSide` option. The grid then keeps no client-side rows. It asks for fixed-size blocks as the user scrolls and sends sort, filter and search state with each request.

| Type | Fields |
| --- | --- |
| `ServerDataSource<T>` | `getRows: (request: ServerBlockRequest) => Promise<ServerBlockResponse<T>>`, `blockSize?: number` (default 100), `maxCachedBlocks?: number` (default 20), `keepPreviousRows?: boolean`, `tree?: ServerTreeOptions<T>`, `paging?: 'page' \| 'cursor'`, `cacheTtl?: number`, `cache?: ServerBlockCache<T>`, `loadAhead?: number`, `maxConcurrentRequests?: number`, `requestDelay?: number`, `viewport?: ServerViewportSource<T>`, `pivot?: boolean`, `pivotSubtotals?: boolean`, `levels?: ServerLevelOptions[]`, `customAggregates?: boolean`, `onLoadError?: (error: ServerLoadError) => void`, and to allow edits `updateRows?`, `addRows?`, `removeRows?` and `onEditError?`. See [Editing server-side rows](#editing-server-side-rows). `getRowIds?: (query) => Promise<RowId[]>` lets select-all cover rows not loaded yet: it resolves with the id of every row that passes the query, which has the fields of `ServerBlockRequest` without `startRow` and `endRow`. With `selectAllScope: 'all'` its filters and search are empty. It is not called for server-side groups or when `selectAllScope` is `'page'`. If it fails, the rows loaded stay selected. |
| `ServerBlockRequest` | `startRow: number` (inclusive), `endRow: number` (exclusive, `startRow + blockSize`), `sortModel: SortModelItem[]`, `filters: ColumnFilter[]` (one condition each), `compoundFilter?: CompoundFilter \| null`, `quickSearch: string`, `groupColumns: ColumnKey[]`, for server-side grouping `groupKeys?: unknown[]` and `aggregates?: ServerAggregate[]`, with `paging` the fields `page?: number`, `pageSize?: number` and `cursor?: unknown`, and with `tree` the field `treePath?: RowId[]`, and with `pivot` the field `pivot?: ServerPivotRequest`. |
| `ServerBlockResponse<T>` | `rows: T[]`, `totalRows?: number`, `hasMore?: boolean`, `nextCursor?: unknown`, `grandTotal?: Record<ColumnKey, unknown>`, for a group level `groups?: ServerGroup[]`, and for a pivot `pivotColumns?: ServerPivotColumn[]`, `pivotSubtotalLevels?: number[]`. Leave out `totalRows` when the server cannot count. See [Unknown total](#unknown-total). |
| `ServerGroup` | `key: unknown` (`null` for empty cells), `count: number`, `aggregates?: Record<ColumnKey, unknown>`. |
| `ServerAggregate` | `colKey: ColumnKey`, `fn: 'sum' \| 'avg' \| 'min' \| 'max' \| 'count'`, and with `customAggregates` also `'first' \| 'last' \| 'distinctCount' \| 'custom'`. |

Behaviour to know:

- `compoundFilter` is sent only when there is something for it. That is a compound filter set with `setCompoundFilter`, or a column filter with several conditions. Then it holds the whole of that part, with `logic: 'AND'` over its parts, and a column filter with several conditions is one part with its own `extraLogic` as `logic`. `filters` then holds only the single-condition filters. A change to `compoundFilter` drops the cache and refetches, like a change to `filters`. Your `getRows` must apply `compoundFilter`, or refuse the request. One that ignores it shows more rows than the filter allows.
- A column's own conditions and `filterComponent` filters are sent by key, in `filters` or inside `compoundFilter`, with the operator you named, or `custom`. The grid cannot run them on the server. Your `getRows` decides what they mean.
- `@cobalt-grid/sync` puts only what protocol version 1 can say on the wire. It flattens an AND-only `compoundFilter` into `filters`, so `qty > 1 AND qty < 5` becomes two filters on one column, which the protocol allows. It does not send an OR. A request with an OR over several conditions rejects with a `bad_request` error, and the grid shows its error overlay with the reason. Operators the server does not know, such as a column's own, go on the wire by key and the server answers `bad_request`. See [the protocol](PROTOCOL.md#filtering).
- A change to sort, filters, quick search or group columns drops the cache and starts again from the top. A response that arrives for an older query is discarded.
- A rejected `getRows` shows the error overlay with a Retry button and leaves the cache unchanged.
- `keepPreviousRows: true` on the data source keeps the rows of the last query on show while a new sort, filter, search or refresh loads, in place of loading rows. They are dropped when every block asked for first under the new query has arrived. A failed load keeps them, with the error overlay, and a retry works as usual. An answer to a query that was replaced is discarded as always. While they show, `state.serverSide.showingPrevious` is `true`, the viewport has `aria-busy` and the data attribute `data-cg-previous`, and the rows cannot be edited. Flat grids only: with group columns the loading rows show as before. The engine methods `setQuery(query)`, `getGrandTotal()`, `isShowingPrevious()`, `getPreviousRow(index)` and `getPreviousBlocks()` back it.
- Cache. `cacheTtl` is the time in milliseconds a loaded block is trusted. An older block keeps showing and is fetched again when it is next in view, as a stale block is. `cache` is a `ServerBlockCache` that keeps responses outside the grid. It is asked first for each block, by a key made from the whole request, so a block seen under the same sort and filter is not asked for again, even after the query changed and came back. A block that is stale, or fetched after `refreshServerSide()`, skips the lookup, and the response is kept either way. `refreshServerSide()` also calls `cache.clear()` when it exists. `createServerCache({ ttl?, maxEntries? })` is a cache in memory, with a lifetime in milliseconds for each entry and a limit of 200 entries by default, the least recently used going first. A cache must not be shared between data sources that serve different data. An answer from the cache for a query that has since changed is discarded like any other.
- Load ahead and request limits, for flat grids without `paging`. `loadAhead` is a number of blocks to fetch past the rows in view, in the direction of the scroll: down while the viewport moves down, up while it moves up. It stops at the last block once the total is known. `maxConcurrentRequests` is the most blocks asked for at once. Blocks over the limit wait, those in view going first, and go out as earlier requests finish. `requestDelay` is a number of milliseconds to wait after the viewport moves before asking for blocks it has not asked for yet. A fast scroll then sends one request at the end, for the rows it stops on. The first blocks of a sort, filter or search are never held back. All three are off by default.
- Pinned rows. `pinnedTopRows` and `pinnedBottomRows` work as they do for client rows, and so does the grand total row. `pinRows` pins a row that has loaded. The pinned row is a copy in the pinned zone, taken when it was pinned, and the row stays in its place in the result. A pinned row is kept when its block leaves the cache.
- Detail rows. With `masterDetail` a server-side grid puts a detail row under each open master row, and the rows after it move down. The row a position on screen shows is its position less the detail rows above it, and the grid works out which blocks to ask for from that. An open master row is remembered by id, so its detail row stays when its block leaves the cache. A new sort, filter or search keeps the ids that are open and shows their detail rows as the master rows arrive. Detail rows work under server-side groups, trees and pages as well. There the rows move as groups open and close and as the page changes, so the grid finds the open master rows again in the rows on show. A master row whose block has left the cache has no detail row until it loads again, and a page shows only the detail rows of its own rows.
- Automatic row height works with server-side rows. See [automatic row height](#automatic-row-height). `getRowHeight` and a row's own `height` also apply to the rows that have arrived.
- `levels` sets `blockSize` and `maxCachedBlocks` for each level of server-side groups. Index 0 is the outermost groups, and the index after the last group column is the rows. A level left out uses the data source's own values.
- `onLoadError(params)` on the data source is called for each failed load of the query now in use. `params` is a `ServerLoadError`: `error` (what `getRows` rejected with), `message`, `startRow` and `endRow` (the rows in view that were being loaded), `query` (the sort, filter and search it was asked under) and `retry()`. `retry` asks for the same rows again, and does nothing once the query or the data source has changed. A failure that answers an old query or an old data source is not reported. A callback that throws is ignored.
- Row ids come from `getRowId(data, index)` when it is set, where `index` is the position in the whole result set. Otherwise they come from the record's `id` property, or `ssrm-<index>` when it has none. With `strictRowKeys`, a block with a missing key, or a key repeated inside the block, fails to load and shows the error overlay.
- Rows are not stored in `rawRows`. Without `updateRows` the grid is read-only: cells do not edit, and paste, fill, clear and undo do nothing. Call `refreshServerSide()` after changing data on the server. With `updateRows`, see [Editing server-side rows](#editing-server-side-rows).
- Groups load on demand. See [Server-side grouping](#server-side-grouping). The column menu still hides "Group by" in this mode, so set `grouping.columns` in the options or with `setGrouping`.
- Pagination is ignored, unless the data source sets `paging`. See [Pages](#pages). The set filter lists only a column's `options`.
- `exportAs` exports only the rows that are currently loaded, unless `allFromServer` is set.

### Editing server-side rows

Give the data source `updateRows`, `addRows` or `removeRows` and the grid sends edits to the server. Each is optional and works alone. Without `updateRows` cells stay read-only, without `addRows` and `removeRows` the insert and delete row menu items are hidden.

| Member | Signature | Description |
| --- | --- | --- |
| `updateRows` | `(changes: ServerRowChange<T>[]) => Promise<ServerEditResult \| void>` | Called with the edited cells, one entry per row. One call covers one edit, paste, fill, clear, undo or redo. |
| `addRows` | `(rows: T[], options?: { index?: number }) => Promise<ServerEditResult \| void>` | Called by the insert row menu items and `engine.addRow`. The row is `{}`. `index` is the place the user chose in a flat grid. The server may put the row elsewhere. |
| `removeRows` | `(ids: RowId[]) => Promise<ServerEditResult \| void>` | Called by the delete row menu item and `engine.removeRows`. |
| `onEditError` | `(error: ServerEditError) => void` | Called when the server refuses a change or a call fails. |

| Type | Fields |
| --- | --- |
| `ServerRowChange<T>` | `id: RowId`, `changes: Record<ColumnKey, unknown>` (the new value of each edited cell, by column key), `row: T` (the row as shown, with the edit applied). |
| `ServerEditResult` | `rejected?: ServerRefusal[]`, `totalRows?: number` (for `addRows` and `removeRows`, the new row count). |
| `ServerRefusal` | `id: RowId`, `colKey?: ColumnKey` (leave out to refuse every edited cell of the row), `message: string`, `code?: string`, `value?: unknown` (what the cell goes back to). |
| `ServerPivotRequest` | `rowColumns: ColumnKey[]`, `pivotColumns: ColumnKey[]`, `valueColumns: Array<{ colKey, fn }>`, `rowTotals?: boolean`, `sortColumns: 'asc' \| 'desc'`, `grandTotal?: boolean`, `filters?: Array<{ colKey, values: string[] }>` and `rowSubtotals?: 'top' \| 'bottom'`. The pivot the grid asks the server for. See [Server-side pivot](#server-side-pivot). |
| `ServerPivotColumn` | A column the server made: `key`, `title`, `groupHeader?`, `valueColumn`, `kind?: 'value' \| 'total'` and `pivotValues?`. Sent in `ServerBlockResponse.pivotColumns`. |
| `ServerViewportSource<T>` | `setViewport(request: ServerBlockRequest): void` and `connect(receive: (push: ServerViewportPush<T>) => void): (() => void) \| void`. See [Viewport row model](#viewport-row-model). |
| `ServerViewportPush<T>` | `startRow: number`, `rows: T[]`, `totalRows?: number` and `grandTotal?`. Rows the server sends for the window. |
| `ServerBlockCache<T>` | `get(key: string)`, returning a `ServerBlockResponse<T>`, `undefined`, or a promise of either, `set(key: string, response)` and `clear?()`. |
| `ServerTreeOptions<T>` | `hasChildren: (data: T) => boolean`. |
| `ServerLevelOptions` | `blockSize?: number`, `maxCachedBlocks?: number`. |
| `ServerCacheOptions` | `ttl?: number` (milliseconds, default no limit), `maxEntries?: number` (default 200). `createServerCache(options)` returns a `ServerBlockCache` in memory. |
| `ServerLoadError` | `error: unknown`, `message: string`, `startRow: number`, `endRow: number`, `query: Omit<ServerBlockRequest, 'startRow' \| 'endRow'>`, `retry: () => void`. |
| `ServerEditError` | `kind: 'update' \| 'add' \| 'remove'`, `message: string`, `code?: string`, `rowIds?: RowId[]`. |

How an edit goes:

1. The cell shows the new value at once and is marked pending, as for [pending changes](#pending-confirmed-and-rejected-changes).
2. Resolving `updateRows` with nothing accepts every change. A rejected promise refuses all of them, using the error's `message` and a string `code`.
3. An accepted cell is confirmed. A refused cell goes back to `value` when the refusal has one, otherwise to what it held before the edit, and `pendingChanges.rejections` records the reason. The row and cell show it as they do for sync.
4. An edit stays in place when its block leaves the cache and comes back. The block is drawn with the pending values over it.
5. A second edit to a cell whose first edit is still in flight waits, and goes out after the first is answered, so the server sees them in order. If the first is refused, the newer value stays and is sent next. If that is refused too, the cell goes back to what it held before the first edit. Edits to other cells go at once.
6. After an accepted edit the grid refetches blocks in view when the edited column is sorted or filtered on, or when quick search is on. A grouped grid refetches its levels, because counts and totals move.
7. `addRows` and `removeRows` mark every block stale, refetch what is in view and correct the total. Give `totalRows` in the result to correct it before the refetch. A removed row shows as pending until the server answers, and is dropped from the selection when it accepts. A refused remove marks the row as rejected.

Things to know:

- Rows need stable keys, as `id` or `getRowId` gives. Edits are matched to rows by key, and the fallback `ssrm-<index>` key changes with the sort.
- Paste, fill, clear, undo and redo reach the server through the same call as a typed edit. Undo sends the earlier value as a new edit. An edit the server refused stays in the undo history.
- Adding and removing rows is not recorded for undo.
- Server-side groups edit too. A group row, and a totals row, never edit.
- `@cobalt-grid/sync` is unchanged. It still pushes into the grid through `updateServerRow` and `markServerBlocksStale`.

### Viewport row model

Give the data source a `viewport` and the server sends the rows in view. The grid does not ask for each block. It tells the server which blocks are in view and draws what the server sends.

1. When the grid starts, and again whenever the blocks in view change or go stale, it calls `viewport.setViewport(request)`. `request.startRow` and `request.endRow` are the first row of the first block in view and the last row of the last block, and the rest is the query: sort, filter, search. With `loadAhead` the window is wider.
2. `viewport.connect(receive)` is called once, when the grid takes the data source. Call `receive({ startRow, rows, totalRows })` for each push. The first push of a window should hold all of its rows and the `totalRows`. A later push can be as small as one row, for a change.
3. Rows outside the window are dropped from the grid as the window moves, and rows pushed for blocks outside it are ignored. The server should stop sending them. A new sort, filter or search sends the window again.
4. `connect` can return a function that stops the pushes. The grid calls it when the data source is swapped with `setServerSide`.

`getRows` is still required, because exports with `allFromServer` and `getRowIds` use it. It is not called to fill the grid. The viewport model is for flat grids. With group columns, tree data, `paging` or a pivot the grid asks with `getRows` as before. A stale block, from `markServerBlocksStale` or `cacheTtl`, sends the window again and waits for the server to push it. `@cobalt-grid/sync` does not set `viewport`: its `viewport` option on `createServerDataSource` is the protocol's [viewport](PROTOCOL.md#viewport-optional), which narrows pushed changes and still reads blocks with `getRows`.

### Server-side pivot

Set `pivot: true` on the data source, and turn on the grid's `pivot`, and the server pivots. Every request has `pivot` set, `groupColumns` is empty, and the answer is the pivoted rows, with the columns the pivot made.

- `ServerBlockRequest.pivot` is `{ rowColumns, pivotColumns, valueColumns, rowTotals?, sortColumns, grandTotal?, filters?, rowSubtotals? }`, taken from `pivot.rowGroupColumns`, `pivot.pivotColumns`, `pivot.valueColumns` (each as `{ colKey, fn }`), `pivot.showRowTotals` and `pivot.sortColumns`. The request also carries the sort, filters and quick search, which apply to the rows before they are pivoted.
- Answer with one row for each combination of values of `rowColumns`, in `rows`. Each row has the values of `rowColumns` by column key, and a field for each column in `pivotColumns`. `totalRows` is the number of pivoted rows, and blocks page them as usual.
- Answer with `pivotColumns` in every response: the columns the pivot made, in the order to show them. A `ServerPivotColumn` has a `key`, which is also its field in each row, a `title`, an optional `groupHeader`, the `valueColumn` it works out and `kind: 'total'` for a column that totals across the pivot columns. The grid shows the row columns first, pinned to the left, then these columns, with total columns pinned to the right. It takes the latest `pivotColumns` it was given.
- A sort on a column the pivot made goes to the server by its `key`. The grid names pivoted rows by their `rowColumns` values, not by `getRowId`.
- A pivot request has `grandTotal: true` unless the pivot's `showGrandTotal` is off. Answer with `grandTotal` in the response: a value for each column the pivot made, by its `key`. The grid pins it as the grand total row, where `grandTotalRow` says. A pivot `filters` entry that lists labels (`values`) on a text column is sent as `filters`, where `(Blank)` is an empty cell, and the rows are filtered before they are pivoted. Filters by a label test, a total or top N are not sent.
- Subtotals. With `pivotSubtotals: true` on the data source, `pivot.rowSubtotals` and two or more `rowGroupColumns`, the request has `rowSubtotals: 'top' | 'bottom'`. The answer then has the subtotal rows among its `rows`, and `pivotSubtotalLevels`, one number for each row: `0` for a row of the pivot, `k` for the subtotal of the rows that share the first `k` row columns. A subtotal row has the values of those `k` row columns, `null` for the rest and a value for every column the pivot made. The grid shows it as a totals row, indented by its level, labelled Total and the value. Subtotal rows count in `totalRows` and are paged like the others. They do not open or close, because the server pages the rows. A server orders sibling groups by the sort items, a row column only at its own level. With `@cobalt-grid/sync` it follows the server's `features.pivotSubtotals`. See [the protocol](PROTOCOL.md#subtotals).
- Group columns are ignored while it is on. `columnSubtotals` and `processColumn` are not sent or applied. A column menu can still hide a pivot column.
- Without `pivot: true` on the data source the grid's pivot is ignored for server-side rows, as before.
- With `@cobalt-grid/sync`, the data source says it can pivot when the server's table information has `features.pivot`. The wire has `sum`, `avg`, `min`, `max` and `count`. A pivot with another function rejects with a `bad_request` error. See [the protocol](PROTOCOL.md#pivot-optional).

### Pages

Set `paging` on the data source, and turn on the grid's `pagination`, and the grid shows one page at a time with the pager. Each page is one request of `pagination.pageSize` rows, in place of blocks, so `blockSize` is ignored. Nothing changes without `paging`, where `pagination` is still ignored for server-side data.

- `paging: 'page'` asks by number. The request has `page` (from 0), `pageSize`, and `startRow` and `endRow` as always, so a server that pages by offset needs no change. Any page can be reached from any other. Pages already seen stay in the cache, up to `maxCachedBlocks`.
- `paging: 'cursor'` asks for a page with the `cursor` that the page before it returned as `nextCursor`. The first page has no `cursor`. A response with `nextCursor` has a next page, even without `hasMore`. Without `nextCursor`, or with `null`, it is the last page. Only the pages seen and the next one can be reached, so `state.pageCount` is the number of pages seen plus the next, and a page number beyond that goes back to the last that can be asked for. The last page button goes to the next page. A refresh, or a change to the sort, filter or search, forgets the cursors and goes back to the first page.
- The response may give `totalRows`, and then `state.pageCount` is the real number of pages. Without it the pager grows as pages are seen, as in [Unknown total](#unknown-total).
- A change to the page size drops the cache and asks again, and answers to the old size are discarded. A change to sort, filters or search drops the pages as before.
- `state.visibleRows` and `state.processedRows` hold the rows of the page, with holes until it arrives. `state.totalRowCount` and `state.filteredRowCount` are the rows on all pages.
- Flat grids only. With group columns the grid loads groups as before.
- `@cobalt-grid/sync` does not set `paging`.

### Server-side tree data

Turn on `treeData.enabled` and give the data source a `tree` option, and the tree loads one level at a time:

1. The first request has `treePath: []`. Answer with the top rows as usual, with `totalRows`, or `hasMore` for an unknown total.
2. `tree.hasChildren(data)` says for each row of a response whether it has children. The grid draws the expand arrow for those rows, closed.
3. When the user opens a row, the grid shows loading rows for its children at once and asks for them with `treePath` holding the ids of the rows on the way down, such as `['a', 'a1']`. Answer with the children in the same shape. The ids must tell rows apart within a level, and should be stable, so set `getRowId` or send an `id`.
4. Every level has its own block cache, sized by `blockSize` and `maxCachedBlocks`, or by `levels` (index 0 is the top rows, 1 the children of a top row, and so on). Closing a row keeps what was loaded.

Rows start closed and `treeData.defaultExpanded` is ignored. A row is open when `treeData.expandedIds` has its id set to `true`. `toggleTreeNodeExpanded(id)` works as before, and so do the arrow and the keyboard.

- A change to sort, filters or search drops every level and loads the top rows again. Whether a filter keeps the parents of matching rows is for your server to decide. A response for an older query is discarded.
- Rows are ordinary data rows. They edit, select and copy as any server-side row does, and edits go through `updateRows` by id. An add or remove marks every level stale. Stale levels in view fetch again, and keep their old rows meanwhile.
- `markServerGroupsStale()` marks the levels stale, and `refreshServerSide()` drops them. Rows that were open open again as their parents arrive.
- Turning `treeData.enabled` on or off with `setTreeData` refetches.
- Without `tree`, `treeData` works on the rows the grid holds, as before. Group columns are ignored while the tree is on. Pagination, `paging` and `keepPreviousRows` do not apply to it.
- Parent rows do not take aggregates from the grid. Send them in the row data.
- `@cobalt-grid/sync` does not set `tree`.

### Unknown total

A response may leave out `totalRows`. Say whether more follows with `hasMore`.

- `hasMore: true` on a full block means more rows follow. A block that is not full, or a response with neither field, is the last.
- The grid shows the rows it knows and one block of loading rows after them. The scroll range grows as blocks arrive. Jumping to the end loads the next block, not every block. The number of rows read is `state.totalRowCount`, and `state.serverSide.moreRows` is `true` while more follow.
- The status bar shows `n+`, and `aria-rowcount` is `-1`, which the ARIA specification gives for an unknown count.
- Group levels work the same, one level at a time, including the groups themselves.
- A response with `totalRows` ends the unknown state at once. `setServerTotalRows` does too.
- An export holds only the rows loaded, and says so, unless it fetches all rows. See [Exporting every row from the server](#exporting-every-row-from-the-server).
- `@cobalt-grid/sync` always has a total, because its protocol requires one.

### Totals from the server

A server-side grid cannot add up rows it does not hold, so the server does it.

- With `grandTotal` on, every request carries `aggregates`: one `{ colKey, fn }` for each column whose `aggFunc` is `sum`, `avg`, `min`, `max` or `count`. Answer with `grandTotal` in the response, the value of each asked column by column key, over every row that passes the filters and search. The grid pins it as the grand totals row, at the top or bottom as set. Send it with every block of the first level. A response without it leaves the last value, until the sort, filter, search or group columns change. Then the row goes until a response brings a new one. `keepPreviousRows` keeps the old value until then.
- A grouped grid reads `grandTotal` from the response for the outermost level, and still gets the group values from each group's `aggregates`.
- `customAggregates: true` on the data source asks for every column's `aggFunc`, not only the five. The names `first`, `last` and `distinctCount` go as they are. A column whose `aggFunc` is a function goes as `fn: 'custom'`, because only the server can run it. The server decides what each means and answers by column key. Without the option nothing changes in the requests.
- Group totals rows (`groupTotals`) are not drawn for server-side groups.
- `@cobalt-grid/sync` sends only the five functions, only for grouped requests, and does not carry a grand total, because protocol version 1 has none.

### Server-side grouping

Set `grouping.columns` on a grid that has a data source. The grid then asks for one level at a time:

1. The first request has `groupColumns` set and `groupKeys: []`. Answer with `groups`, one `{ key, count }` per group, and `rows: []`. `totalRows` is the number of groups. The grid shows them as collapsed group rows with their counts.
2. When the user opens a group, the grid shows skeleton rows for its children at once and asks for them with `groupKeys` holding the group values on the way down, such as `['Acme']`. Fewer keys than `groupColumns` asks for the groups of the next column. As many asks for the rows of the innermost group, which you answer with `rows` as usual.
3. Every group keeps its own block cache, sized by `blockSize` and `maxCachedBlocks`. Closing a group keeps what was loaded.

`aggregates` lists the columns whose `aggFunc` is `sum`, `avg`, `min`, `max` or `count`. Return the values in each group's `aggregates`, keyed by column key, and they show on the group row. Other aggregation functions are not sent, unless the data source sets `customAggregates`.

Server-side groups start closed. `defaultExpanded` is ignored. A group is open only when `grouping.expandedGroups` has its key set to `true`. The key is `` `${column}=${JSON.stringify(value)}` `` joined by `::` for nested levels, such as `status="open"::active=true`, and `status=null` for the group of empty cells. `toggleGroupExpanded(groupKey)` works as for client-side groups.

If the server answers a grouped request with plain `rows`, the grid shows them as a flat list. `@cobalt-grid/sync` sends group columns only to servers that set `features.grouping`, as [the protocol](PROTOCOL.md#grouping-optional) says.

When data changes on the server, call `markServerGroupsStale(paths)` with the group values of the rows that changed. The sync package does this for pushed changes.

`ServerGroupTree<T>` holds the group levels and their block caches. It is the `groups` member of the enterprise engine. Its public methods are `subscribe(listener)`, `reset()`, `setQuery(query)`, `getGrandTotal()`, `bypassCache()`, `getCachedBlockCount()`, `getStaleBlockCount()`, `markStale(paths?)` and `updateRow(rowId, patch)`. You rarely need it directly.


## Group and grand totals

`groupTotals` adds a totals row at the top or bottom of each open group. `grandTotal` pins one totals row for all the filtered rows, at the top or bottom of the grid. Both use each column's `aggFunc`, so a column with none shows nothing. Set them as options or props, or call `engine.setTotals`.

| Type or function | Description |
| --- | --- |
| `TotalsPosition` | `'top' \| 'bottom'`. |
| `TotalsState` | `{ groupTotals: TotalsPosition \| null; grandTotal: TotalsPosition \| null }`, the `totals` member of `GridState`. |
| `withGrandTotal(rows, total, at)` | Puts the grand totals row into a list of pinned rows, or takes it out when `total` is `null`. Returns the same array when nothing changes. |
| `labelTotalRows(rows, columns)` | Writes each totals row's label into the first of `columns` that has no `aggFunc`, so a CSV carries it. The exports use it. |

- A group totals row is a `GridRow` with `kind: 'group'`, `total: 'group'` and the label in `groupValue`. It has no `groupKey`, so it cannot be opened or closed. It reuses the aggregates worked out for its group row, so nothing is aggregated twice. A collapsed group has none.
- The grand totals row is a pinned row with `total: 'grand'`, in `pinnedTopRows` or `pinnedBottomRows`. It is built once for a set of filtered rows, so opening a group or changing the page does not work it out again. It covers every page. Rows you pin yourself stay, the grand total sits outside them.
- Totals rows are not editable, selectable or sortable, are not counted in `filteredRowCount` and `totalRowCount`, and take no part in A1 formula row numbering. They can be copied. The label is the first visible column with no `aggFunc`.
- A CSV and an XLSX file hold the group totals rows where they are, and the grand total as the first or last row. Other formats hold the group totals rows only.
- The labels come from `localeText`: `pivotTotal` ("Total {name}", with the group's value as the name) and `pivotGrandTotal`. With your own engine, `createEnterprisePipelineHook({ labels })` sets them.
- Works with client-side grouping at any depth, with no grouping (a grand total only) and with pagination. Left out for tree data and pivots, which keep their own totals. Server-side grids take the grand total from the server. See [Totals from the server](#totals-from-the-server).
- The custom element draws group totals rows. It does not draw the pinned grand total, because it has no pinned rows.
- A pipeline hook may have `grandTotal(rows, state)` that returns the grand totals row or `null`, and `serverGrandTotal(values, state)` for the values a server gave. The enterprise hook has both.

## Row transactions

`engine.applyTransaction(tx)` applies updates, then removes, then adds, and runs the pipeline once.

| Field | Type | Description |
| --- | --- | --- |
| `update` | `Array<T \| GridRow<T>>` | Rows matched by id. Unknown ids are dropped and listed in `unmatchedUpdates`. The data replaces the row's data, or is shallow-merged when `merge` is `true`. |
| `remove` | `RowId[]` | Ids to remove. Removed rows leave the selection. |
| `add` | `Array<T \| GridRow<T>>` | New rows. |
| `addIndex` | `number` | Insert position. Appends when omitted or out of range. |
| `merge` | `boolean` | Merge `update` payloads into existing data. Also applies to rows that `upsert` turns into updates. |
| `upsert` | `boolean` | An `add` whose key already exists becomes an update of that row, so replaying a transaction is harmless. A key repeated inside `add` is folded into one row, the last one winning. A key that the same transaction removes is added as new. Off by default; without it, adding an existing key creates a second row. |
| `source` | `string` | Reported on the `onRowsChanged` event. Default `'transaction'`. |
| `live` | `boolean` | Marks the transaction as live data, so `engine.pauseLiveUpdates()` holds it. A held transaction returns an empty result. Off by default. |

`RowTransactionResult<T>` has these fields.

| Field | Type | Description |
| --- | --- | --- |
| `added` | `GridRow<T>[]` | Rows added. |
| `updated` | `GridRow<T>[]` | Rows changed by `update`, and adds that `upsert` turned into updates. |
| `removed` | `GridRow<T>[]` | Rows removed. |
| `unmatchedUpdates` | `RowId[]` | Keys in `update` that matched no row. |
| `unmatchedRemoves` | `RowId[]` | Keys in `remove` that matched no row. |

An empty transaction does not notify. A transaction that only updates fires no row event, because no row was added, removed or moved. With `strictRowKeys`, a missing or duplicate key throws a `RowKeyError` before anything is changed. Strict mode accepts an add of a key that the same transaction removes.

### Queued transactions

A feed that sends many small updates a second can call `engine.queueTransaction(tx)` instead of `applyTransaction`. Transactions queued within `asyncTransactionWaitMillis` (a `GridOptions` field, default 50) are applied together, in the order they were queued, inside one `engine.batch`. That costs one pipeline pass and one notification for the whole burst.

- The promise resolves with that transaction's own `RowTransactionResult`.
- A transaction that fails, for example a repeated key under `strictRowKeys`, rejects its own promise and changes nothing. The others still run.
- `engine.applyTransaction` first applies anything queued, so a direct call never overtakes a queued one.
- `engine.flushTransactions()` applies the queue at once. `destroy` drops it and rejects what was waiting.
- `onRowsChanged` fires once for each queued transaction, after the batch is applied.
- Queued transactions are not undoable unless you give them a `source`, as with `applyTransaction`.

### Pausing live updates

Data that updates for more than five seconds needs a way to pause (WCAG 2.2.2). `engine.pauseLiveUpdates()` holds what a feed sends, and `engine.resumeLiveUpdates()` applies it, in order, as one batch.

- Held: `queueTransaction`, `applyExternalUpdate` and `applyTransaction` with `live: true`. A held `queueTransaction` promise settles once it has been resumed and applied.
- Not held: edits by the user, `updateCell`, and any `applyTransaction` without `live`. The user can edit while paused. A held update that comes later wins on resume.
- `@cobalt-grid/sync` pushes of another client's field changes go through `applyExternalUpdate`, so they are held. Adds, removes and moves from sync are not.
- `engine.getLiveUpdates()` returns `{ paused, held }`. `held` counts calls, not rows. Held updates are kept in memory until resume.
- `liveUpdatesControl` on `CobaltGrid`, or the `live-updates-control` attribute on `<cobalt-grid>`, adds the button. It reads Pause live updates, then Resume live updates, with `Updates waiting: 12` beside it while paused. Pausing and resuming are announced in the live region. The button is opt-in, because the grid cannot tell a feed from other changes. Without it, the page that calls `pauseLiveUpdates` must draw its own control. With `toolbarItems`, add `'live'` where it should sit. The button shows what the engine holds, so a pause made from code shows too. Removing the attribute resumes.
- The text is the `liveUpdatesPause`, `liveUpdatesResume`, `liveUpdatesWaiting`, `announceLiveUpdatesPaused` and `announceLiveUpdatesResumed` keys of `localeText`.

### Flash limits

`flashOnChange` and `api.flashCells` never flash a cell more than three times in any second (WCAG 2.3.1). A cell starts a new flash at most once every 334 ms. A change inside that time joins the flash that is showing and does not restart it. When 24 cells have started a flash within one second, the flashes after that are drawn at about a third of the strength, so a busy table does not strobe. Under `prefers-reduced-motion` the flash is cut as before.

### Deferred reordering

A row should not jump away while someone is editing. Two `GridOptions` control this.

| Option | Default | Behaviour |
| --- | --- | --- |
| `holdRowsWhileEditing` | `true` | While a cell editor is open (`state.editingCell` is set), `updateCell`, `updateCells` and `applyTransaction` write the new values but leave the row where it was. A row does not move under the sort, leave the filter or join it. The rows settle when the edit ends. |
| `deferReordering` | `false` | Holds every change, with or without an editor, until `engine.refreshOrder()` is called. The React grid shows the count and a "Refresh order" button in the status bar while rows are held and no editor is open. |

While rows are held:

- The held order is the old order with the new values. A held row shows its current data.
- A row removed by a transaction leaves the grid at once.
- A new row that passes the filter goes after the nearest row before it in raw order, or first if there is none. So a row added at the top stays at the top. A new row that fails the filter stays out.
- `state.reorderHeld` is `true` and `state.reorderHeldCount` is the number of rows changed since the hold began. An edit to a column that no sort or filter reads is not counted. A batch of updates may count rows that did not need to move.
- Changing the sort, filters, quick search or columns settles the rows at once, because the user asked for a new order. So does `setRows`, `moveRow` and `invalidateCaches`.
- `replaceRowId` keeps a held row in its place under the new key.
- `refreshOrder()` settles every held row and notifies. The result equals a new engine given the same rows, sort and filters.
- The hold is a separate view over the current rows. It never writes to the memoised filter and sort stages, so releasing it cannot leave them stale. While a hold exists, each recompute costs one pass over the rows.
- Server-side mode ignores both options.

## Data pipeline helpers

These pure functions power the engine and can be used on their own.

| Function | Description |
| --- | --- |
| `getCellValue(row, column)` | Raw value through `valueGetter`, `field` or `key`, with dot-path support. |
| `formatCellValue(value, row, column)` | Display text. `valueFormatter` first, then the data type formatter (`true` or `false`, numbers, currency and dates). Uses the column's `locale`, or en-US numbers and `yyyy-mm-dd` dates without one. |
| `toISODate(value)` | The calendar day of a `Date` or date text as `yyyy-mm-dd`, or `null`. A `Date` at exactly midnight UTC is that UTC day. Any other is its day in local time. |
| `toWallClockMs(value)` | The date and time a value shows, as milliseconds whose UTC fields hold it, or `null`. |
| `numberToEditText(n, locale)`, `normalizeNumberText(text, locale)` | A number as the locale types it, and typed text in the form JavaScript reads. |
| `filterRows(rows, columns, query, options?)` | Applies column filters, the compound filter and quick search. `query` is a `FilterQuery`: `{ filters?, compoundFilter?, quickSearch? }`. A `GridState` or a `ServerBlockRequest` is one, so a mock server can call `filterRows(stored, columns, request)`. `options` is a `FilterRowsOptions`: `ignoreAccents?`, `now?` (the moment `relative` conditions count from), `search?` (a `QuickSearchOptions`) and `external?` (your own test). |
| `FilterQuery`, `FilterRowsOptions` | The types of the `query` and the `options` of `filterRows`. |
| `computeFacets(rows, columns, filters, compound, quickSearch, options, column)` | What `engine.getFilterFacets` runs: counts per value and the range of one column, among the rows that pass every filter except the column's own. Returns a `FilterFacets`. |
| `validateFilter(filter, columns)` | Why a filter does nothing useful, as a `FilterProblem`, or `null`. Never throws. |
| `regexRefusal(pattern)` | `'regexTooLong'`, `'regexUnsafe'` or `null`. Refuses a pattern longer than 200 characters, a repeated group (`*`, `+` or `{n,m}` above 1) that holds a quantifier or a quantified group, a repeated group with alternatives that do not each start with a different plain character, and more than three open-ended quantifiers in all. It is cautious and does not prove a pattern safe. It does not look at back references. |
| `createFindSearch({ rows, columns, pattern, text, cap? })` | Returns a `FindSearch`, a find that runs in slices. `step(budgetMs)` searches for that long and returns `done`. `matches` lists `FindCell` entries, `{ rowIndex, colIndex }`, by row and then column. `capped` is true when it stopped at the cap. |
| `findPattern(query)` | A case-blind regular expression for plain text, or `null` for empty text. |
| `findCellText(value, row, column)` | The text a cell shows, or `''` for a column that draws none. |
| `FIND_MATCH_CAP` | `10000`. The most matches a find keeps. |
| `sortRows(rows, columns, sortModel)` | Stable multi-column sort. Returns the input array when nothing sorts. |
| `resolveColumn(column, defaultColumn?, columnTypes?)`, `resolveColumns(columns, defaultColumn?, columnTypes?)` | The merge behind `defaultColumn` and `columnTypes`. They return the input when nothing changes. `ColumnDefaults` and `ColumnTypes` are the types of the two. |
| `resolveSortCycle(column, gridCycle?)`, `nextInSortCycle(cycle, current)`, `DEFAULT_SORT_CYCLE` | The sort cycle a column uses, the step after `current` in it (`null` is unsorted), and the default. |
| `groupPath(column)`, `groupDepth(columns)`, `groupKeyAt(path, level)`, `groupBands(columns, level, zoneOf?)`, `columnsInGroup(all, key, level)` | Nested column groups. The path of a column, the rows of bands the columns need, the key that names a group together with those above it, the cells of one row of bands (`GroupBand`: `{ name, key, level, start, span }`), and the keys of the columns under a group. `Grouped` is `{ groupHeader?: string \| string[] }`. |
| `isRichType(dataType)`, `readDateTime(value)`, `readTime(value)`, `readBigInt(value, locale?)`, `isSafeBigInt(big)`, `dayOfMs(ms)` | Reading the `datetime`, `time`, `bigint` and `object` types. `readDateTime` gives the wall clock milliseconds as `toWallClockMs` does, for a `Date` or ISO text only. `readTime` gives seconds since midnight. `readBigInt` gives a `bigint` or `null`. `isSafeBigInt` is true within 2^53. `dayOfMs` is midnight of the day. |
| `formatDateTime(ms, locale?)`, `formatTime(seconds, locale?)`, `formatBigInt(big, locale?)`, `objectText(value)`, `timeToText(seconds)`, `dateTimeToEditText(ms)` | Showing them. `objectText` is JSON that never throws and writes a cycle as `[circular]` and a `bigint` as text. |
| `cellText(value, column)`, `cellCopyText(value, column)`, `richSortValue(column, value)`, `dataColumns(columns)` | The text of a raw value for search and export, the text that goes on the clipboard (`undefined` when the type copies as it always did), what a sort compares, and the columns without `actions` columns, which every exporter leaves out. |
| `paginateRows(rows, pagination)` | Returns `{ pageRows, pageCount, clampedPageIndex }`. |
| `computeAggregation(aggFunc, values, rows)` | One aggregate. |
| `getPivotRecords(row, column?)` | The records a pivot row or cell was made from. See [Pivot tables](#pivot-tables). |
| `resolveCellSpans(rows, columns)` | Resolves `colSpan` and `rowSpan` into a `Map<'row:col', CellSpanInfo>`. |
| `createEnterprisePipelineHook(options?)` | The hook that applies pivot, tree, grouping and master-detail. `options.labels` is an `EnterpriseLabels`. The hook has `setLabels(labels)`, and the engine needs `invalidateCaches()` after it to show them. |
| `createLazyEnterpriseHook(options?)` | The same hook, but the code that does the work loads only when grouping, tree data, pivot or master-detail is switched on. It does nothing until then, and the rows are laid out again when the code has arrived. It also loads when the page is idle. It takes the same `options.labels` and has the same `setLabels(labels)` and `getLabels()`. Use it with a bare engine to keep that code out of your first load. |
| `EnterpriseLabels` | `{ blank?, all?, total?(name), grandTotal?, rowLabels? }`. The words for a blank group, the pivot column shown when nothing is pivoted, a pivot row-total column, the pivot grand total and the row label column of a compact pivot. They default to `(Blank)`, All, Total X, Grand Total and Row Labels. Group keys and pivot column keys stay English whatever you set, because saved state refers to them. |


## Input and output

All functions are pure and run in the browser or Node. None need a third-party library.

### Text formats

| Function | Signature | Notes |
| --- | --- | --- |
| `exportToCSV` | `(rows, columns, options?: CsvExportOptions<T>) => string` | Lines end in `\r\n`. Detail and loading rows are skipped. `options.detailRows` writes lines under a row, as the XLSX option of that name does. |
| `exportToTSV` | `(rows, columns, options?: Omit<CsvExportOptions<T>, 'delimiter'>) => string` | CSV with a tab delimiter. |
| `exportToJSON` | `(rows, columns, options?: JsonExportOptions) => string` | Records keyed by column `key`, raw values. `JsonExportOptions.pretty` defaults to `true`. |
| `exportToJSONL` | `(rows, columns) => string` | JSON Lines: the same objects as `exportToJSON`, one per line, each ending in a line feed. Empty for no rows. Loads on first use in the grids. |
| `exportToMarkdown` | `(rows, columns, options?: TableTextOptions) => string` | GitHub table. Pipes and line breaks are escaped. |
| `exportToHTML` | `(rows, columns, options?: TableTextOptions) => string` | `thead` and `tbody`, escaped. |
| `importFromCSV` | `(text, options?: CsvImportOptions) => { headers, records, delimiter, warnings }` | RFC 4180 parser. Strips a BOM. With `inferTypes: true` records hold numbers, booleans and `Date` objects. Otherwise strings. `warnings` lists a row with more cells than headers (the extras are dropped) and a quote that is never closed (the rest of the file is read into it). |
| `detectDelimiter` | `(text) => string` | Chooses among `,` `;` tab and `\|`. Falls back to `,`. |

`CsvExportOptions`:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `includeHeaders` | `boolean` | `true` | Write a header row. |
| `formatted` | `boolean` | `false` | Use display text instead of raw values. |
| `delimiter` | `string` | `','` | Field separator. |
| `sanitizeFormulas` | `boolean` | `true` | Prefix `'` to text cells that start with `=`, `+`, `-`, `@`, tab or carriage return, which blocks spreadsheet formula injection. Numbers are left alone. |
| `bom` | `boolean` | `false` | Prepend a UTF-8 byte order mark so Excel detects the encoding. |
| `groupHeaders` | `boolean` | `false` | With headers: one row for each level of `groupHeader` above the column names. A group's name is in its first column and the rest of its cells are empty. |

`TableTextOptions`: `formatted?: boolean`, default `true`. `CsvImportOptions`: `delimiter?: string` (a single character, or `'auto'`; default `','`), `hasHeaders?: boolean` (default `true`), `inferTypes?: boolean` (default `false`), `decimal?: '.' | ','` (default `'.'`). With `decimal: ','` and `inferTypes`, `1,5` reads as 1.5 and `1.234,50` as 1234.5. `ImportWarning` is `{ row?: number; message: string }`. `row` counts lines of data from 1, the header being row 1.

### XLSX

| Function | Signature | Notes |
| --- | --- | --- |
| `exportToXlsxBytes` | `(rows, columns, options?: XlsxExportOptions<T>) => Uint8Array` | One sheet. `options.sheetName` is the sheet name, `CobaltGrid` by default. |
| `exportWorkbookToXlsxBytes` | `(sheets: XlsxSheet<T>[], options?: XlsxWorkbookOptions) => Uint8Array` | Several sheets. |
| `importFromXlsx` | `(input: Uint8Array \| ArrayBuffer, options?: XlsxImportOptions) => Promise<{ sheets: XlsxImportSheet[]; warnings: ImportWarning[] }>` | Needs `DecompressionStream` for deflated entries (current browsers, Node 18 or later). Rejects on a corrupt archive, and on a `sheet` option that matches no sheet. `warnings` lists cells outside the sheet bounds, a cell with no closing tag (it and every later cell are skipped) and a sheet whose part is missing from the file. Reads ZIP64 archives. A formula cell returns its cached result. It returns `=` text only when the file holds no result, or when `formulas: 'text'` is set. A shared formula cell with no formula text keeps its cached value either way. |
| `exportWorkbookToXlsxStream` | `(sheets: XlsxStreamSheet<T>[], options?: XlsxStreamOptions) => AsyncGenerator<Uint8Array>` | Streaming export. Yields the `.xlsx` as chunks. Rows are read one at a time, so memory stays flat however many rows there are. |
| `exportToXlsxStream` | `(rows, columns, options?) => AsyncGenerator<Uint8Array>` | One sheet. `rows` is any iterable or async iterable. Options are `XlsxStreamSheetOptions`, `XlsxStreamOptions`, `sheetName` and `maxOutlineLevel`. |
| `xlsxStreamToReadableStream` | `(chunks: AsyncIterable<Uint8Array>) => ReadableStream<Uint8Array>` | Wraps a chunk sequence in a web stream. Pulls a chunk only when the consumer asks. Throws where `ReadableStream` does not exist. |

`XlsxSheetOptions<T>` (also part of `XlsxExportOptions` and `XlsxSheet`):

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `headerStyle` | `boolean` | `true` | Bold header with a fill. |
| `freezeHeader` | `boolean` | `true` | Freeze the header row. |
| `autoFilter` | `boolean` | `false` | Add an autofilter over the header. |
| `columnWidths` | `boolean` | `true` | Write widths from `ColumnDef.width`. |
| `groupOutline` | `boolean` | `true` | Write outline levels from `GridRow.depth`, up to 7. |
| `formulaValue` | `(row, column, formula) => unknown` | none | Supplies the cached result stored beside a formula. |
| `styles` | `boolean` | `true` | Write what a column's `cellStyle` gives as cell styles. Set `false` to leave them out. See [XLSX cell styles](#xlsx-cell-styles). |
| `formulas` | `'safe' \| 'all' \| 'none'` | `'safe'` | Which formulas are written live. `'safe'` writes those that use only built-in functions and cells in the workbook, as tested by `isSelfContainedFormula(formula)`, and the rest as text. Cell data can come from people you do not trust. The grid uses `'none'` when `enableFormulas` is `false`. |

`XlsxWorkbookOptions`: `compress?: boolean` (default `false`, stored entries; `true` uses fixed-Huffman DEFLATE), `creator?: string` (default `'Cobalt Grid'`), `created?: Date`, `onTruncate?: (info: XlsxTruncation) => void`. `onTruncate` runs once, after the file is built, and only when something was cut. `XlsxTruncation` is `{ rowsDropped: number; cellsTruncated: number }`: rows past the sheet limit of 1,048,576, and cells cut to 32,767 characters. The streaming writers take it too and call it before the last chunk. `XlsxExportOptions<T>` adds `sheetName?: string`. `XlsxSheet<T>` adds `name`, `rows`, `columns`. `XlsxImportOptions`: `headerRow?: boolean` (default `true`), `sheet?: string \| number` (a name or zero-based index), `formulas?: 'values' \| 'text'` (default `'values'`: a formula cell gives its cached result, and its `=` text only when the file has no result; `'text'` gives the `=` text whenever the cell has a formula). `XlsxImportSheet`: `name`, `headers: string[]`, `rows: Record<string, unknown>[]` (fully empty rows omitted), `matrix: unknown[][]` (every cell from A1 to the last used cell, empty cells `null`), `frozenRows: number` (rows frozen under the header by a frozen pane, 0 when there is none, or every frozen row when `headerRow` is off). `frozenColumns: number` (columns frozen at the left by a frozen pane, from its `xSplit`, 0 when there is none). `workbookFromXlsx` passes them to the sheet's `frozenRows` and `frozenColumns`.

Export notes:

- Number formats are written for `currency`, `percent`, `date` and for `number` when `decimals` is set. Currency symbols are known for USD, EUR, GBP, JPY, CNY, INR, KRW, CAD and AUD. Other codes print as `"CODE "`.
- Dates are written as UTC-based Excel serial numbers. A `Date` with a time part gets a date-time format.
- Group rows write their label in the first column in bold.
- A cell holding a formula, either through `GridRow.formulas` or a string starting with `=`, is written as a formula. Cached results come from `formulaValue`. The workbook asks Excel to recalculate on load.
- Formula references are moved down one row on export, because row 1 of the file is the header and the grid counts data rows from 1. `importFromXlsx` reverses this when `headerRow` is on, and returns the formula text when you pass `formulas: 'text'`, so a round trip keeps formulas intact.
- Sheet names are cleaned to 31 characters and made unique. Limits: 1,048,576 rows and 32,767 characters per cell.

Streaming export notes:

- `XlsxStreamSheet<T>` is `XlsxStreamSheetOptions<T>` plus `name`, `columns`, `rows` (an `Iterable` or `AsyncIterable` of `GridRow<T>`, read once) and `maxOutlineLevel?: number` (0 to 7, default 0). The sheet header is written before any row, so the deepest outline level has to be declared. With the default, rows get no outline levels. `XlsxStreamSheetOptions<T>` is the sheet options the streaming writer honours: `formulas`, `headerStyle`, `freezeHeader`, `autoFilter`, `columnWidths`, `groupOutline`, `formulaValue` and `styles`. A sheet option not in that list, such as `merges`, is not available to it.
- `XlsxStreamOptions` extends `XlsxWorkbookOptions` with `zip64?: boolean` (default `false`) and `chunkSize?: number` (characters of XML gathered per chunk, default 65536). `compress` works as in the synchronous writer. Each chunk is compressed on its own, so files are a little larger than from `exportToXlsxBytes`.
- Strings are written inline, not in a shared string table, so no table grows with the data. The sheet has no `dimension` element. The styles and workbook parts come last in the archive, because they depend on the rows.
- Entries use ZIP data descriptors, so sizes are not needed up front. ZIP64 central directory records are written when the central directory offset or the entry count passes the 32-bit limit. Set `zip64: true` to always write them and to announce ZIP64 in every local header. The sheet part always announces ZIP64 in its local header, so a sheet can pass 4 GiB without a failure part way through the stream. The other parts are small and stay in plain ZIP format unless `zip64` is set. An entry opened without ZIP64 on the internal ZIP writer that grows past 4 GiB still throws an error that asks for `zip64: true`, because its local header is already written.
- The output of `exportToXlsxBytes` and `exportWorkbookToXlsxBytes` is unchanged.
- `importFromXlsx` still reads the whole file into memory and builds a dense matrix. It limits one sheet to 25,000,000 cells, one part to 256 MiB and all the parts of one file to 512 MiB, so streaming export does not lift the limits for reading.

### PDF

`exportToPdfBytes(rows, columns, options?: PdfExportOptions): Uint8Array`. `PdfExportOptions.title` is the heading and the document title. `PdfExportOptions.pageSize` is `'letter'` (default) or `'a4'`. `PdfExportOptions.pageLabel(page, pages)` and `truncatedLabel(shown, total)` replace the fixed strings `Page 1 of 3` and `Showing first 10000 of 12000 rows`. `pdfPageSizeForLocale(locale)` gives `'a4'` unless the locale's region is the US or Canada, or there is no locale. The React grid uses it with its `locale` and takes the two strings from `localeText`. `title` defaults to `'Cobalt Grid Export'`. `PdfExportOptions.maxRows` defaults to `10000`. A note on the last page says when rows were cut. Output is PDF 1.4 with Helvetica. Text is WinAnsi, so characters outside Latin-1 and common punctuation print as `?`, unless you pass `PdfExportOptions.font`. Tables with more than six columns use landscape unless `orientation` says otherwise. Column widths follow `ColumnDef.width`, clamped to 40 to 400. Numeric types are right aligned unless `align` is set, and `align: 'center'` centres. Group rows are bold and the first column is indented by depth. With no layout option the output is as it was before the options below were added.

Page and table layout:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `margins` | `number \| { top?, right?, bottom?, left? }` | `36` | Page margins in points. A number sets all four sides. |
| `orientation` | `'auto' \| 'portrait' \| 'landscape'` | `'auto'` | `'auto'` uses landscape for more than six columns. |
| `columnWidths` | `Record<string, number>` | none | Column widths in points, by column key. The other columns share the rest of the page in proportion to their `width`. When the fixed widths leave too little room, or are all there is and too wide, they are scaled to fit the page. |
| `fontSize` | `number` | `9` | Font size of the table, from 4 to 48. Row height follows it. |
| `wrapText` | `boolean` | by column | `true` wraps every column onto more lines in place of cutting it with an ellipsis, and `false` wraps none. Left out, a column wraps when its `wrapText` is `true`. Text breaks at spaces, and inside a word wider than the cell. A line break in the text starts a new line. A row takes the height of its tallest cell, and moves to the next page when it does not fit. |
| `maxLines` | `number` | `8` | With wrapping: the most lines in a cell. The last line ends in an ellipsis when there is more. |
| `onProgress` | `(done, total) => void` | none | Called after each page of the table with the rows laid out and the total. |

Headings, headers, footers and the cover page:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `subtitle` | `string` | none | A line under the title on the first page. |
| `header` | `string \| PdfBand` | none | A line at the top of every page. A string is centred. `PdfBand` is `{ left?, centre?, right? }`. |
| `footer` | `string \| PdfBand` | page label | A line at the foot of every page. It replaces the page label, so use `{page}` and `{pages}` in it. |
| `date` | `Date` | now | The date for `{date}`, written `2026-01-05`. |
| `coverPage` | `boolean \| PdfCoverPage` | none | A first page with a large title, then `subtitle` and `lines`. `true` uses the export title. The cover has no header or footer and is not counted in `{page}` or `{pages}`. The title block is then left off the first table page. |

The text of a header or footer may hold `{page}`, `{pages}`, `{title}` and `{date}`. `PdfCoverPage` is `{ title?: string; subtitle?: string; lines?: string[] }`.

Colours, links, pictures and watermarks. A colour is `#rgb`, `#rrggbb`, `rgb(r, g, b)` or one of `black`, `white`, `red`, `green`, `blue`, `yellow`, `gray`, `grey`, `silver`, `orange`, `purple`, `navy`, `teal`, `maroon`, `lime`, `aqua` and `fuchsia`. Other values are ignored.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `headerBackground` | `string` | none | Fill of the header row. |
| `headerColor` | `string` | black | Text colour of the header row. |
| `stripeColor` | `string` | none | Fill of every second data row. |
| `gridLineColor` | `string` | none | Colour of a thin line under each row. |
| `cellStyle` | `(params: PdfCellStyleParams) => PdfCellStyle \| null \| undefined` | none | Gets `{ value, row, column, rowIndex }`. Returns `{ color?, background?, bold? }`. A callback that throws leaves the cell unstyled. |
| `styles` | `boolean` | `false` | Read each column's own `cellStyle` for `color`, `backgroundColor` (or `background`) and `fontWeight`. `cellStyle` of the options wins. |
| `hyperlinks` | `boolean \| (params) => string \| null \| undefined` | `false` | Make links of text that starts with `http://`, `https://` or `mailto:`, or of the address the function returns. Other schemes are never written. A link is blue and underlined and the text is a link annotation. |
| `images` | `boolean \| (params) => string \| null \| undefined` | `false` | Draw a picture in a cell that holds a `data:image/png` or `data:image/jpeg` base64 URL, or the URL the function returns. It keeps its shape inside the cell and the cell holds no text. A JPEG is written as it is. A PNG is written without being decoded, so it must have no alpha channel and no interlacing, with 8 or 16 bits for grey and colour, or a palette. Other pictures, GIFs included, are left out and the cell shows its text. Pictures over 4 MB are left out, and a file holds at most 500. |
| `imageHeight` | `number` | `28` | The height of a picture in points. A row with a picture is that high plus 4. |
| `watermark` | `string \| PdfWatermark` | none | Text across every page. `PdfWatermark` is `{ text, size?, color?, opacity?, angle? }`, with a size of 64, colour `#808080`, opacity `0.18` and angle `45` degrees by default. |

Right-to-left text. With `font`, Hebrew, Arabic and other right-to-left text is put in reading order for each cell, header and heading, following the Unicode bidirectional algorithm for one paragraph with no embedded controls (UAX #9 rules W1 to W7, N1, N2, I1, I2 and L2). Numbers stay left to right inside right-to-left text, and brackets are mirrored. A cell's direction is that of its first letter that has one. Arabic letters are joined into isolated, initial, medial and final forms, with the lam-alef ligature, by reading the Arabic presentation forms the platform lists. Joiners (U+200C and U+200D) are used, then dropped. Marks such as vowel signs do not break a join. The font must have the characters. When it has no glyph for a presentation form, the plain letter is drawn in its place, unjoined, and a ligature falls back to its two letters. Text copied from the file comes out as the plain letters. Without `font`, Hebrew and Arabic print as `?`, as all text beyond Latin-1 does. `rtl: true` lays the table out right to left: the first column is at the right, the title, subtitle and footer text start at the right, and text is aligned right unless a column's `align` says otherwise. The React grid sets it when its `dir` is `rtl`. Truncation with an ellipsis is done on the text before it is reordered, so a right-to-left cell loses its end. Not supported: Indic and other scripts that need glyph substitution or reordering, Arabic kashida justification, contextual alternates and mark positioning from the font's own tables, isolates and embeddings in the text, and bidirectional text in a column that is not wide enough for one word.

`PdfExportOptions.font` is a TrueType font as a `Uint8Array`. It must have `glyf` outlines. OpenType files with CFF outlines and `.ttc` collections throw an error. With it, all text is set in that font, embedded as a Type0 font with a CIDFontType2 descendant, Identity-H encoding and a ToUnicode map, so Greek, Cyrillic, CJK and other text prints and can be selected and searched. Core reads the `cmap`, `hmtx` and `head` tables itself to map characters to glyphs and to measure text for fitting and ellipsis. Only the glyphs used are embedded, and glyph indexes are kept. The font stream is not compressed, because the platform compression API is asynchronous and the writer is synchronous. Bold is simulated by stroking the glyphs. A character the font lacks prints as the font's `?` glyph, or its missing-glyph box if it has none. You are responsible for the font licence, and for checking that it allows embedding. Ligatures other than Arabic lam-alef, combining marks and other complex-script shaping are not supported, so text is one glyph per code point apart from Arabic joining. Hebrew and Arabic are reordered, see right-to-left text above. Without `font` the output is unchanged.

## HistoryManager

Undo and redo stacks of cell mutations. It records and returns entries. It does not apply them. `useCobaltGrid` applies them to the engine.

| Member | Signature | Description |
| --- | --- | --- |
| `constructor` | `(maxDepth?: number, onChange?: () => void)` | `maxDepth` defaults to 100, minimum 1. `onChange` runs when undo or redo changes the stacks without returning a step to apply, or when a step is put back. `GridEngine` uses it to notify subscribers. |
| `push` | `(label: string, mutations: CellMutation[]) => HistoryEntry \| null` | Adds an entry and clears the redo stack. Returns `null` for an empty list. The oldest entry is dropped past `maxDepth`. |
| `undo` | `(isStale?: StaleCheck, deferEvent?: boolean) => HistoryEntry \| null` | Pops the latest entry and moves it to the redo stack. With `isStale`, mutations it flags are left out of the entry and listed in `entry.dropped`. An entry left with no mutations is not offered for redo. With `deferEvent`, `onUndo` listeners are not told until you call `emitApplied`. |
| `redo` | `(isStale?: StaleCheck, deferEvent?: boolean) => HistoryEntry \| null` | The reverse. |
| `emitApplied` | `(direction: 'undo' \| 'redo', entry: HistoryEntry) => void` | Tells `onUndo` or `onRedo` listeners that a step taken with `deferEvent` has been applied. The grids call it only after the step went through, so a step that throws and is put back is never reported. |
| `canUndo`, `canRedo` | `() => boolean` | Whether an entry exists. |
| `getUndoCount`, `getRedoCount` | `() => number` | Stack sizes. |
| `clear` | `() => void` | Empties both stacks. |
| `replaceRowId` | `(oldId: RowId, newId: RowId, parentIdField?: string) => number` | Points every undo and redo mutation and held row at the new key. Rows held in a step whose `parentId`, or `data[parentIdField]`, is the old key follow the new one. Returns how many mutations and row keys changed. `useCobaltGrid` calls it when `engine.replaceRowId` runs. |

| `pushRows` | `(label: string, rowChanges: RowChange[], mutations?: CellMutation[]) => HistoryEntry \| null` | Adds a step made of row adds, removes or moves, with any cell edits that go with it. Returns `null` for an empty list. |
| `pushAction` | `(label: string, action: HistoryAction) => HistoryEntry` | Adds a step that is not about cells or rows, such as merging cells. `HistoryAction` is `{ undo: () => void; redo: () => void }`. The caller runs `entry.action.undo()` or `.redo()` after `undo()` or `redo()` returns the entry. The React grid does this for merges and notes. |
| `cancelUndo`, `cancelRedo` | `(entry: HistoryEntry) => void` | Puts a step back where it was before `undo()` or `redo()` returned it. Call it when applying the step fails. The grids do this when a custom action, a row change or a cell write throws, then rethrow. |
| `onUndo`, `onRedo` | `(listener: HistoryEventListener) => () => void` | Subscribe to undo or redo events. A listener that throws does not stop the others, and its error is rethrown in a microtask. `HistoryEventListener` is `(event: HistoryEvent) => void`, where `HistoryEvent` is `{ direction: 'undo' \| 'redo'; entry: HistoryEntry; isAction: boolean; undoCount: number; redoCount: number }`. |

`HistoryEntry` is `{ id, label, timestamp, mutations: CellMutation[], rowChanges?: RowChange[], stamp?, dropped? }`. `stamp` is a value from `engine.trackExternalChanges`. `StaleCheck` is `(mutation: CellMutation, entry: HistoryEntry) => boolean`. `RowChange` is `{ kind: 'add' \| 'remove', row: GridRow, index: number, prev?: RowId \| null, next?: RowId \| null }` or `{ kind: 'move', rowId, fromIndex, toIndex }`. Indexes are positions in `rawRows`: after the change for adds, before it for removes. `prev` and `next` are the keys of the nearest rows beside the change that were not part of it, `null` at an edge. `replaceRowId` also rewrites rows and neighbour keys held in `rowChanges`.

`rowChangesFromEvent(event, rawRows)` turns a `RowsChangedEvent` into `RowChange[]` with `prev` and `next` filled in. Call it from `onRowsChanged`, while `rawRows` is the state after the change. `placeRows(rawRows, changes)` gives the `{ row, index }` entries for `engine.insertRows` that put adds or removes back beside `prev`, else beside `next`, else at `index`. Undo and redo in the grids use both, so a deleted row returns beside its old neighbours after other rows were added, removed or moved.

`isRemoteRowSource(source: string): boolean` is true for `'cobalt-sync'`, `'remote'` and any source starting `'remote:'`.

## AuditGovernanceManager

An append-only log of edits plus a review workflow for proposed changes, such as ones suggested by a language model. Everything it returns is a copy.

| Member | Signature | Description |
| --- | --- | --- |
| `record` | `(entry: Omit<AuditEntry, 'id' \| 'timestamp'>) => AuditEntry` | Appends a log entry. |
| `getLog` | `() => AuditEntry[]` | Copy of the log. |
| `createAIProposal` | `(actorLabel: string, summary: string, changes: GovernedProposal['changes']) => GovernedProposal` | Stores a `pending` proposal and logs it. Changes are not applied. |
| `getProposals` | `() => GovernedProposal[]` | Copies of all proposals. |
| `approveProposal` | `(proposalId: string, applyChange: (rowId, colKey, value) => void) => boolean` | Applies each change's `after` value through your callback and marks the proposal `approved`. Returns `false` unless the status is `pending`. If the callback throws, applied changes are reverted and the error is rethrown. |
| `rejectProposal` | `(proposalId: string) => boolean` | Marks a pending proposal `rejected`. Nothing is applied. |
| `rollbackProposal` | `(proposalId: string, applyChange) => boolean` | Restores each `before` value, in reverse order, for an `approved` proposal. Marks it `rolled-back`. |
| `replaceRowId` | `(oldId: RowId, newId: RowId) => number` | Rewrites the row key in every logged change and every proposal, so approval and rollback still find the row after `engine.replaceRowId`. Returns how many changes were rewritten. Called for you by `useCobaltGrid`. |

`GovernedProposal`: `id`, `actorLabel`, `summary`, `changes: Array<{ rowId, colKey, before, after }>`, `status: 'pending' \| 'approved' \| 'rejected' \| 'rolled-back'`, `createdAt`.

`AuditEntry`: `id`, `timestamp`, `actor: 'user' \| 'ai' \| 'system'`, `actorLabel?`, `action` (including `'ai-tool'`, a call from the chat tools), `summary`, `changes`, `approved?`, `rolledBack?`. `action` is one of `'cell-edit'`, `'batch-edit'`, `'row-add'`, `'row-delete'`, `'formula-edit'`, `'paste'`, `'fill'`, `'undo'`, `'redo'`, `'ai-proposal'`, `'ai-approved'`, `'ai-rejected'`, `'ai-rolled-back'`. The grid records edits, formula edits, paste, fill, clear (as `'batch-edit'`), undo and redo. Row adds, removes and moves are logged as `'row-add'`, `'row-delete'` and `'row-move'`, with an empty `changes` list.

The `applyChange` callback is yours. If you pass `engine.updateCell`, the change does not enter undo history. Use `api.commitCellEdit` if you want history and an extra audit entry.

## FormulaEngine

Zero-dependency formulas: tokeniser, recursive-descent parser, evaluator, dependency graph and cycle detection. Function names and behaviour are listed in the [formula reference](FORMULA_REFERENCE.md). Rows and columns passed to the engine are zero based. `A1` is `{ row: 0, col: 0 }`.

```ts
import { FormulaEngine, isFormulaError } from '@cobalt-grid/core';

const sheet = [[1], [2], [3]];
const fe = new FormulaEngine();
const result = fe.evaluate(
  '=SUM(A1:A3)',
  { getRawCellValue: (row, col) => sheet[row]?.[col] },
  { row: 0, col: 1 }
);
console.log(isFormulaError(result) ? result.code : result); // 6
```

| Member | Signature | Description |
| --- | --- | --- |
| `evaluate` | `(formula: string, provider: FormulaCellProvider, origin?: { row; col }, visiting?: Set<string>) => unknown` | Evaluates a formula. A string that does not start with `=` is returned unchanged. Pass `origin` so cycles are detected. Errors come back as `FormulaError` values, not exceptions. |
| `registerFunction` | `(name: string, fn: FormulaFunction) => void` | Adds or replaces a function. Names are upper-cased. |
| `getRegisteredFunctions` | `() => string[]` | Sorted function names, built-in and custom. |
| `beginPass` | `() => void` | Starts memoising results across `evaluate` calls. |
| `endPass` | `() => void` | Stops memoising. |
| `invalidate` | `() => void` | Clears the pass memo. Call it when data changes while a pass is open. |
| `setLocale` | `(locale: string \| undefined) => void` | Sets the locale that decides how numeric dates are read. In a day-first locale `3/5/2024` is the 3rd of May, and `3.5.2024` and `3-5-2024` are read as dates too. Without one it is month first. `DOLLAR` is not affected. The grid sets it from its `locale`. `StableFormulaSheet` has the same method. |
| `parse` | `(formula: string) => ASTNode` | Parses with an AST cache of up to 20,000 entries. The node type is not exported. |
| `extractDependencies` | `(formula: string) => string[]` | Cell keys (`'row:col'`, zero based) the formula reads. Ranges are expanded. |
| `updateDependencies` | `(row: number, col: number, formula: string \| undefined) => void` | Records edges in the dependency graph. |
| `getAffectedCells` | `(row: number, col: number) => Array<{ row; col }>` | Cells that depend on a cell, in topological order. |

`FormulaCellProvider` is `{ getRawCellValue(row, col): unknown; getFormula?(row, col): string | undefined }`. `FormulaFunction` is `(args: unknown[], ctx?: FormulaCallContext) => unknown`. Range arguments arrive as arrays of rows. `FormulaCallContext` is `{ refs, origin? }`, where `refs` gives per-argument range bounds (`FormulaRefInfo`: `row1`, `col1`, `row2`, `col2`) or `null`. A custom function is not called when an argument is an error. The first error is returned instead.

Registering a function does not re-render cells that already evaluated. Register before data loads, or trigger a data change afterwards.

Errors: `FormulaError` has `code` and an optional `detail`. `FormulaErrorCode` is `'#DIV/0!' \| '#VALUE!' \| '#REF!' \| '#NAME?' \| '#N/A' \| '#NUM!' \| '#NULL!' \| '#CIRC!' \| '#ERROR!'`.

Helpers: `isFormulaError(value)`, `colIndexToLetter(index)`, `colLetterToIndex(letters)`, `parseCellRef(ref)`, `formatCellRef(coord)`, `cellKey(row, col)`, `shiftFormulaReferences(formula, dRow, dCol)` (moves relative references and keeps `$` absolute ones), and `BUILTIN_FORMULA_FUNCTIONS`.

`VOLATILE_FUNCTIONS` lists the built-in functions that give a new result on every call: `NOW`, `TODAY`, `RAND`, `RANDBETWEEN`, `OFFSET` and `INDIRECT`.

`FormulaReferenceMode` is `'stable' | 'positional'`, the type of the `formulaReferences` option. `bindFormulaReferences(text, rows, columns)` turns `A1` text into bound references. It reads `A1` against the ordered list of `{ id }` rows and `{ key }` columns you give it, and returns text such as `=[R-1|qty]*2`. Text that does not start with `=` comes back unchanged. A single reference, or a range start, outside the lists becomes `#REF!`. A range end past the data is clamped to the last row or column.

The React grid does not use the dependency graph. It evaluates each visible cell lazily when it renders. See [Architecture](ARCHITECTURE.md#the-formula-engine).

## Spreadsheet helpers

| Function | Description |
| --- | --- |
| `normalizeRange(range)` | Returns `{ minRow, maxRow, minCol, maxCol }`. |
| `isCellInRanges(rowIndex, colIndex, ranges)` | Hit test. |
| `computeSelectionStats(ranges, getValue)` | Returns `{ count, numericCount, sum, avg, min, max }`. Overlapping ranges count each cell once. |
| `computeSmartFill(sourceRange, targetRange, getValue, rule?, options?)` | Returns `FillCellResult[]` (`{ rowIndex, colIndex, value }`). Continues numeric progressions, ISO dates and `Date` values (daily or monthly), weekday and month names, text with a trailing number, and shifts relative formula references. Anything else repeats the source cyclically. `rule` is a `FillRule`, asked first for each cell. `options.isFormulaColumn(colIndex)` says where formulas are on; a string starting with `=` in any other column is literal text and is copied, not shifted (default: every column). |
| `serializeRangeToTSV(range, getValue, headers?)` | Tab-separated text with Excel-style quoting. |
| `extractRangeValues(range, getValue, options?)` | Reads a rectangular range as a 2D `unknown[][]` array. `ExtractRangeValuesOptions` is `{ headers?: string[]; rowCount?: number; colCount?: number }`. |
| `isColumnFormulaEnabled(column, gridFormulas?)` | Returns whether formulas are enabled for `column` given `gridFormulas` (default `true`). |
| `parseClipboardMatrix(text)` | Parses quoted tab-separated text into `string[][]`. |
| `isUnreadableEntry(value, column)` | True when a number or date column holds text that could not be read as one. Formulas, empty text and values that are not text give false. |
| `coerceNumberEntry(text, column)` | Reads typed text in a number, currency, percent, progress or rating column as `coercePastedValue` does, so the React grid, the formula bar, the element and paste store the same number. Blank text is `null`. Text that is not a finite number stays as typed. A percent column takes a number below 1 as the ratio and any other as a percentage. |
| `coercePastedValue(raw, column)` | Converts text to the column's type. Handles currency symbols, thousands separators, percent signs, accounting negatives, booleans and several date forms. Strings starting with `=` pass through. |
| `validateCellValue(value, row, column)`, `validateGridRows(rows, columns, getValue)`, `revalidateGridRows(previous, changedRows, columns, getValue)`, `validationCellKey(rowId, colKey)` | Validation. |
| `moveAddress(current, dRow, dCol, rowCount, colCount)` | Moves an address, clamped to the grid. |

## Plugins in the React grid

The `plugins` prop takes a list of `CobaltGridPlugin<T>`. After the first draw the grid registers each one with a `PluginManager` on its engine. This works with an engine you pass in as well.

- `pipelineHook` joins the row pipeline. Its `transformRows` and `transformColumns` run after the grid's own hooks, in list order.
- `onInit(engine)` runs once the plugin is registered. `onStateChange(state, engine)` runs on every state notification, so keep it short.
- `onDestroy()` runs when the list changes, the grid unmounts or the plugin is removed.
- A new array holding the same plugin objects is not a change. Keep plugins in a constant or in `useMemo`, because a new plugin object stops the old one and starts the new one.
- A plugin whose `onInit` throws is left out. The error is logged with `console.error` and the grid still draws.
- A plugin has no server render, because plugins start in an effect.
- The custom element has no `plugins` prop. Call `new PluginManager(element.gridEngine)` yourself.

```tsx
const audit: CobaltGridPlugin = { name: 'audit', onStateChange: (s) => log(s.sortModel) };
<CobaltGrid rows={rows} columns={columns} plugins={[audit]} />
```
## Sheet tools

These make the grid behave more like a spreadsheet. None of them is on until you use its prop, and none loads code at first draw.

`SheetToolProps` is the type of the notes, merge, conditional format, `colourScales` and `namedRanges` props, for code that passes them on.


### Arrow, Parquet and JSON Lines

`exportToArrowBytes(rows, columns, options?: ArrowExportOptions): Uint8Array` writes an Arrow IPC file, the format that pyarrow, DuckDB, Polars and Arrow JS read. `exportToParquetBytes(rows, columns, options?: ParquetExportOptions): Uint8Array` writes a Parquet file. Both are in the part of the library that loads on first use, and both write the raw values, as `exportToJSON` does. A masked column is written as its masked text.

A column is written with one type: `float64` (Parquet `DOUBLE`) for numbers, `int64` for big integers that fit, `bool` for booleans, `timestamp[ms, UTC]` (Parquet `TIMESTAMP(MILLIS, UTC)`) for `Date` values, and `utf8` (Parquet `STRING`) for text. A column that holds more than one kind of value, or objects, is written as text, with objects as JSON and dates as ISO strings. A missing value is null. A date column whose values are strings stays text. Column names are the column keys. Group rows, detail rows and rows still loading are left out, so the file holds data rows only.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `ArrowExportOptions.batchSize` | `number` | `65536` | Rows in each record batch. |
| `ArrowExportOptions.onProgress` | `(done, total) => void` | none | Called after each batch. |
| `ParquetExportOptions.rowGroupSize` | `number` | `65536` | Rows in each row group. |
| `ParquetExportOptions.onProgress` | `(done, total) => void` | none | Called after each row group. |

The Parquet file uses PLAIN encoding and no compression, with one data page for each column in a row group, and it holds no statistics, dictionaries or nested types. It is larger than a compressed file. A column with no missing values is `REQUIRED`, and any other is `OPTIONAL`. The Arrow file is the file format with the footer, version 5 metadata, no compression and no dictionaries. In the React grid, `exportAs('arrow')`, `exportAs('parquet')` and `exportAs('jsonl')` write `.arrow`, `.parquet` and `.jsonl` files. They have no menu entry. The custom element has the same formats in `exportAs`, and the methods `exportArrow`, `exportParquet` and `exportJSONL`.

### Exporting in the background

`exportInBackground(rows, columns, options: BackgroundExportOptions): Promise<BackgroundExportResult>` writes a file and reports progress, off the main thread when you give it a Web Worker.

| Option | Type | Description |
| --- | --- | --- |
| `format` | `BackgroundExportFormat` | `'csv'`, `'json'`, `'jsonl'`, `'xlsx'`, `'pdf'`, `'arrow'` or `'parquet'`. |
| `writer` | `Record<string, unknown>` | Options for the writer of the format: `CsvExportOptions`, `JsonExportOptions`, `XlsxExportOptions`, `PdfExportOptions`, `ArrowExportOptions` or `ParquetExportOptions`. |
| `onProgress` | `(progress: ExportProgress) => void` | `ExportProgress` is `{ phase: 'prepare' \| 'write' \| 'done', done, total }`, in rows. |
| `signal` | `AbortSignal` | Stops the export. The promise rejects with an error whose `name` is `'AbortError'`. A worker you made is stopped. |
| `worker` | `Worker \| (() => Worker)` | A worker that runs `@cobalt-grid/core/export-worker`, or a function that makes one. A worker the function made is stopped when the export ends. Left out, the export runs on the main thread. |
| `chunkSize` | `number` | Rows written before the main thread pauses. Default `5000`. |

The result is `{ bytes, mimeType, extension, worker }`, where `worker` is `true` when a worker wrote the file. To start the worker with a bundler that understands `new URL`: `new Worker(new URL('@cobalt-grid/core/export-worker', import.meta.url), { type: 'module' })`.

A worker gets rows and columns as plain data, because functions cannot be sent to it. The main thread first works out each cell, in chunks, so `valueGetter` and `valueFormatter` still apply. PDF and formatted CSV get the text the grid shows. The other formats get the raw values. Dates and big integers are sent as they are. What cannot go to a worker is lost: XLSX styles, notes, merges and formulas, and the options that are functions. An option that holds a function, such as `pageLabel`, makes the export run on the main thread, as does a worker that fails to start, a message that cannot be copied, or an error from the worker. Use `footer` text with `{page}` and `{pages}` in place of `pageLabel` to keep a PDF in the worker.

On the main thread, CSV and JSON Lines are written chunk by chunk and XLSX through the streaming writer, with a pause between chunks so the page can draw, and `done` counts the rows written or read. JSON, PDF, Arrow and Parquet are written in one block, which blocks the page for its length, and report progress only from the writers that have `onProgress`, which are PDF, Arrow and Parquet. Use a worker for those. In the React grid, `exportAs(format, { background })` calls this, see [Choosing what to export](#choosing-what-to-export).

### Typing a formula

While a cell editor holds text that starts with `=`:

- Each cell or range the formula names is outlined on the grid, in one of six colours. The same cells always get the same colour. A line under the editor shows the formula with the same colours. Whole columns and rows are outlined where they are drawn.
- Typing the start of a function name lists matching functions. Names from `namedRanges` are listed too. Up and Down choose, and Enter or Tab completes, adding `(` after a function. Escape closes the list and leaves the edit open.
- The line under the editor also shows the arguments of the function the caret is in, with the current one in bold. A hint is shown for the common functions. Any function still completes.
- A click or drag on a cell puts it in the formula, as `A1` or `A1:B3`, when the caret follows an operator, an opening bracket or a comma. Dragging again replaces the reference just added. Anywhere else a click ends the edit as before. Typing a reference is the keyboard route.
- The list is a combobox: the editor gets `role="combobox"`, `aria-expanded`, `aria-controls` and `aria-activedescendant`, and the hint is its `aria-describedby`.

- The result shows under the editor as you type, as `= 30`, or the reason the formula cannot be read in the error colour. It is worked out as if the cell held the formula, and nothing is stored until the edit is saved. An error such as `#DIV/0!` shows as its code, and a list shows its first value and an ellipsis. The formula bar shows the same beside its input while it has focus. Nothing shows for text that is not a formula. The text is plain: `valueFormatter` is not applied. With `formulaReferences="positional"` the formula is worked out without a cell of its own.

The code loads when the first formula is typed, as part `'formulaAssist'`. The outlines and the hint line are in the grid body and a popup in the grid root, so a zoomed or right-to-left grid shows them in place. Suggestions and clicking cells are not in the formula bar. The custom element has this for the cell editor, with `formula-help`. See [Features that load on demand](#features-that-load-on-demand).

`@cobalt-grid/core/internal` holds the text tools these use (`findEditRefs`, `pointSlot`, `callContext` and others). They are not public.

### Named ranges

`namedRanges` on the grid, or `setNames` on a `FormulaSheet` you own, give ranges names that formulas can use. `setNames(names: Record<string, string> | undefined)` replaces every name. It does nothing when `names` holds what it held last time, so it is safe to call on every draw.

Each range is `A1` text read against the current view: `B2:B10`, `$A$1`, `C:C` or `2:4`. It is bound to row and column keys when the names change, so a name keeps its cells through sorting and filtering. A name or range that cannot be used is left out. `isValidRangeName(name)` is true for letters, digits, underscores and dots, not starting with a digit, that are not a cell address such as `Q4` and not `TRUE` or `FALSE`.

A name is replaced by its range where the formula is read, outside strings and function calls. A name works in the same sheet only. `forExport` and the XLSX export write the range, since a file has no names of ours.

### Notes

`CellNote` is `{ rowId: RowId; colKey: ColumnKey; text: string }`. A note belongs to a row id, so it follows its row.

| Function | Description |
| --- | --- |
| `cellNoteKey(rowId, colKey)` | The key `noteMap` uses. |
| `noteMap(notes)` | A `Map` of key to text. A blank note is left out and a later note on a cell wins. |
| `withCellNote(notes, rowId, colKey, text)` | The list with one cell set. Blank text or `null` removes the note. |

The note editor is a panel with a text box and Save, Delete note and Cancel. Ctrl or Cmd with Enter saves. Notes are not part of undo and redo.

### Merged cells

`CellMerge` is `{ rowId: RowId; colKey: ColumnKey; rowSpan: number; colSpan: number }`. `CellBlock` is `{ r0, c0, r1, c1 }`, zero based positions in the current view.

| Function | Description |
| --- | --- |
| `mergeBlock(merges, rows, columns, block)` | The list with `block` merged and any merge it overlaps replaced. `null` for one cell, a block off the grid or one that runs over a group or detail row. |
| `unmergeBlock(merges, rows, columns, block)` | The list without the merges that touch `block`. The same array when none do. |
| `applyCellMerges(spans, merges, rows, columns)` | Adds merges to the `Map` that `resolveCellSpans` gives, and returns it. A merge is cut short at the grid edge and at a group or detail row, and left out when it would touch a cell another span owns. |

Merging does not change any data, so it is not an edit and not part of undo. Sorting or filtering changes which rows follow the top left cell, so a merge suits a grid whose order is fixed. The cell menu entries are not offered in server-side mode, where merges are not drawn.

### Cell formats

A cell can have a format of its own: a fill, a font, borders, alignment and a number format, as in a spreadsheet. Formats live on the row, beside its data, so they follow the row through sorting, filtering and grouping.

```tsx
const rows = [
  { id: 1, data: { item: 'Rent', cost: 1200 }, formats: { cost: { fill: '#ffff00', bold: true, numberFormat: '#,##0.00' } } },
];

<CobaltGrid rows={rows} columns={columns} enableCellFormatting />
```

`enableCellFormatting` adds the toolbar. It works on the selected cells that can be edited, and hides in a read-only grid. A format applied is one undo step. Copy, paste and fill inside the page take formats along, and a copy carries them to Excel. A cell that refuses a value keeps its format. A paste from Excel, a transposed paste and the `insert` and `update` paste modes bring values only.

`CellFormat` holds only what is set:

| Member | Type | Description |
| --- | --- | --- |
| `fill`, `color` | `string` | Background and text colour, `#rrggbb`. On a fill with no `color`, the text is black or white, whichever reads better. |
| `bold`, `italic`, `underline`, `strikethrough` | `boolean` | Font style. |
| `fontSize` | `number` | In points. |
| `fontFamily` | `string` | A font name. |
| `align` | `'left' \| 'center' \| 'right'` | Horizontal alignment. |
| `verticalAlign` | `'top' \| 'middle' \| 'bottom'` | Vertical alignment. |
| `wrap` | `boolean` | Wraps the text. The row keeps its height. |
| `numberFormat` | `string` | An Excel number format code, such as `0.00%`. It wins over the column's own format. |
| `borderTop`, `borderRight`, `borderBottom`, `borderLeft` | `CellBorder` | `{ style, color }`. |

| Function | Description |
| --- | --- |
| `setCellFormats(engine, changes, label?)` | Changes the formats of cells as one undo step and returns how many changed. A `CellFormatChange` is `{ rowId, colKey, format }`. `format` is a `CellFormatPatch`: `null` for a member clears it, and `null` for the whole format clears the cell. It does not check whether a cell can be edited. A transposed view and other views made from a grid return 0: format the source instead. |
| `mergeCellFormat(format, patch)` | The format a patch gives. |
| `cellFormatCss(format, onScreen?)` | The inline style for a format. With `onScreen`, text on a fill gets a readable colour. |
| `formatNumberCode(value, code, dataType?, locale?)` | The text of a value in an Excel number format code, with the separators of the locale. A masked column ignores the number format of its cells. |

`CellFormatHost` is the part of the engine that `setCellFormats` uses.

A conditional format is drawn over a cell's format, and a cell's format over the column's `cellStyle`. When `rows` changes, a plain record with its own key keeps the formats its row had. A key is taken to mean the same record, so when you load different data that uses the same keys, pass each row as `{ id, data }` to start without formats. A row left out of `rows` loses its formats, so filter in the grid to keep them. A row passed as `{ id, data }` has the formats it is given. A cut leaves the format of its source.

To save formats, keep `engine.getState().rawRows` with their `formats`, or use a `Workbook`, whose snapshots hold them.

### Showing an Excel file with its formatting

`importFromXlsx` gives values. `sheetToGrid` turns one of its sheets into what a grid needs to look like the file:

```tsx
const { sheets } = await importFromXlsx(await file.arrayBuffer());
const { columns, rows, merges, conditionalFormats, colourScales } = sheetToGrid(sheets[0]);

<CobaltGrid rows={rows} columns={columns} mergedCells={merges} conditionalFormats={conditionalFormats} colourScales={colourScales} readOnly />
```

On the element, set `merges` as `cellMerges`. A light theme suits these files best, since their colours are picked for white paper. `SheetGrid` is that result. The sheet's `look` holds what was read, as `SheetLook`, with its colour rules as `SheetRule[]`. `CobaltWorkbook` and `workbookFromXlsx` do this for every sheet, and `importFile` keeps the cell formats of the rows it adds.

| Read from the file | Not read |
| --- | --- |
| Fills, fonts, borders, alignment, wrap and number formats, with theme and indexed colours | Pattern and gradient fills, which are read as one colour or left out, and rich text inside a cell |
| Merged cells, column widths, hidden columns and rows taller than usual | Images, charts and shapes |
| Conditional formats that compare a value or text, and colour scales, where they cover a whole column | Rules with a formula, data bars, icon sets and rules on part of a column |
| The built-in table styles, in colours close to those of Excel | Custom table styles |

`.xls` and `.xlsb` files give values without formats. Blank rows inside the sheet are kept, so formulas point at the right rows. The rows of `importFromXlsx` leave them out, as before.

### Conditional formatting

A rule is a filter condition and a style. The test uses the same operators and reads values as the column filter does, so `gt`, `between`, `contains`, `isEmpty` and the others behave as they do there.

`ConditionalFormat` extends `FilterCondition` (`operator`, `value`, `valueTo`, `caseSensitive`) with:

| Member | Type | Description |
| --- | --- | --- |
| `id` | `string` | Names the rule. |
| `columns` | `ColumnKey[]` | The columns it applies to. Left out, every column. |
| `style` | `ConditionalFormatStyle` | `{ color?, backgroundColor?, bold?, italic?, strikethrough? }`. Colours are any CSS colour. |

| Function | Description |
| --- | --- |
| `compileConditionalFormats(rules, columns)` | One function `(row, column) => Record<string, string> \| undefined` that gives the inline style of a cell. Each rule is compiled once. Every matching rule applies, and a later rule wins where two set the same property. The cost of a cell is one test per rule that names its column. |
| `conditionalFormatCss(style)` | The inline style for a `ConditionalFormatStyle`. |
| `isConditionalFormat(value)` | True for an object with an `id`, an `operator` and a `style`. |

A rule's style is drawn over the column's `cellStyle`. The panel offers three colour pairs with a contrast of at least 4.5 to 1, bold and strikethrough. Rules read the value in the row's data, so a cell that holds a formula is tested on its formula text.

### Colour scales

`colourScales` shades the numbers of a column between two or three colours, as the cells of a heat map do. It is read-only: there is no panel, so set it from code.

```tsx
<CobaltGrid colourScales={[{ id: 'sales', columns: ['sales'], colours: ['#f8696b', '#ffeb84', '#63be7b'] }]} />
```

`ColourScale` is `{ id, columns?, colours, min?, mid?, max? }`:

| Member | Type | Description |
| --- | --- | --- |
| `id` | `string` | Names the scale. |
| `columns` | `ColumnKey[]` | The columns it applies to. Left out, every column. A cell that holds no number is left alone. |
| `colours` | `[string, string] \| [string, string, string]` | Low and high, or low, middle and high. Hex colours, `#rgb` or `#rrggbb`. |
| `min` | `number \| 'min'` | The number that gets the first colour. Default `'min'`, the smallest in the column. |
| `mid` | `number \| 'median' \| 'mid'` | For three colours, the number that gets the middle one. Default `'median'`. `'mid'` is halfway between the ends. |
| `max` | `number \| 'max'` | The number that gets the last colour. Default `'max'`, the largest in the column. |

A number outside `min` and `max` gets the colour of the nearer end. The text colour is black or white, whichever reads better on the shade. Each column's numbers are read again when the rows change, and the style is drawn under a conditional format that matches the cell. A later scale wins where two apply to a column. The code loads with the rest of the sheet tools, as part `'sheetDialogs'`.

`ColourScaleLegend` draws a key for a scale: a bar that blends the colours with the lowest, middle and highest numbers under it. It draws nothing for a scale it cannot read or without numbers.

| Prop | Type | Description |
| --- | --- | --- |
| `scale` | `ColourScale` | The scale to show. |
| `domain` | `ColourScaleDomain` | The numbers it runs between: `{ min, mid?, max }`. Give this, or `values`. |
| `values` | `Iterable<unknown>` | The column's values, from which the domain is worked out as the grid does. |
| `format` | `(value: number) => string` | How a number is written. Default: the number. |
| `label` | `string` | A title above the bar. |
| `ariaLabel` | `string` | The text a screen reader gets. Default: the numbers. |
| `className`, `style` | | For the outer box, which has the class `cg-colour-legend`. |

`ColourScaleLegendProps` is the type of the props. The core functions work without a grid:

| Function | Description |
| --- | --- |
| `colourScaleDomain(scale, values)` | The `ColourScaleDomain` for these values, skipping what is not a finite number. `null` when there are none. |
| `colourScaleColour(scale, domain, value)` | The `#rrggbb` colour a number gets, or `null` when a colour cannot be read. |
| `colourScaleGradient(scale, direction?)` | A CSS `linear-gradient` across the colours. Direction default `'to right'`. Empty when a colour cannot be read. |
| `compileColourScales(scales, columns, rows)` | One function `(row, column) => Record<string, string> \| undefined` that gives the background and text colour of a cell. |
| `isColourScale(value)` | True for an object with an `id` and two or three hex colours. |

### Overlays

`overlays` fixes your own content to a cell, a range of cells or a column header. The content follows its anchor as the grid scrolls, sorts, filters, resizes and moves columns.

```tsx
<CobaltGrid overlays={[
  { id: 'tip', anchor: { type: 'cell', rowId: 7, colKey: 'price' }, content: <Badge>Check</Badge> },
  { id: 'sum', anchor: { type: 'header', colKey: 'price' }, content: <Spark />, placement: 'above' },
]} />
```

`GridOverlay` is `{ id, anchor, content, placement?, className?, style? }`:

| Member | Type | Description |
| --- | --- | --- |
| `id` | `string` | Names the overlay. |
| `anchor` | `OverlayAnchor` | `{ type: 'cell', rowId, colKey }`, `{ type: 'range', from, to }` where `from` and `to` are an `OverlayCell` (`{ rowId, colKey }`), or `{ type: 'header', colKey }`. |
| `content` | `ReactNode \| ((box: OverlayBox) => ReactNode)` | What to draw. A function gets `{ width, height }`, the size of the anchor. |
| `placement` | `'cover' \| 'below' \| 'above'` | `'cover'` (default) fills the anchor. `'below'` and `'above'` sit against its edge at its start, at least as wide as it. At the edge of the grid's viewport they flip: below to above, above to below, and start to end, when the other side has more room. |
| `className`, `style` | | For the box that holds the content. The grid sets its position and size. |

A cell or range is found by row id and column key, so it stays on its row when the grid sorts. A range that is partly off screen is drawn over the part that shows. An overlay is not drawn while its row is filtered out, scrolled out of the drawn rows, or its column is hidden. Overlays on cells go under the header, so a cell scrolled beneath it is covered. Overlays on headers go over it. Keys, copy, cut and paste in an overlay do not reach the grid, so an input in one works as it should. The box takes pointer events, so a `'cover'` overlay blocks clicks on its cells: set `pointerEvents: 'none'` in `style` to let them through.

The position is read from the drawn cells after each draw and on scroll, so a header overlay can trail a fast scroll by a frame. Not drawn: sides other than above and below, and flipping near an edge. The overlay code loads when the list is first not empty. The element has `overlays` too, with node content and an object `style`: see [Features that load on demand](#features-that-load-on-demand). Its sides other than above and below, and flipping near an edge, are not drawn.

## Views, plugins and AI helpers

These are core utilities. The React component uses `PluginManager` for its `plugins` prop and none of the others. The demos show how to wire them.

| Item | Description |
| --- | --- |
| `PluginManager<T>` | `new PluginManager(engine)`. `register(plugin)`, `unregister(name)`, `list()`, `destroyAll()`. A `CobaltGridPlugin<T>` has `name`, optional `version`, `pipelineHook`, `onInit(engine)`, `onStateChange(state, engine)`, `onDestroy()`. A plugin whose `onInit` throws is unregistered. |
| `transposeGrid(rows, columns, labelColumnKey?)` | Returns `{ columns, rows }` where each original column becomes a row. Values are formatted text. |
| `computeAutoMergeSpans(rows, columns, autoMergeColumns)` | Map of `'row:col'` to `{ rowSpan, covered }`. Used by `autoMergeColumns`. |
| `applyNaturalLanguageQuery(engine, query)` | Parses plain English into sort, filter, group, search, column and reset operations and applies them. Returns an `NLQueryAction` (`type`, `summary`, optional `actions`, and `chips`, one short text for each condition applied). It reads dates, number ranges, negation, `and` and `or` across columns, values the columns hold and synonyms of column titles: see [Voice, plain-language filters and chat](#voice-plain-language-filters-and-chat) for the list. Unrecognised text becomes a quick search. The commands stay English: `sort`, `filter`, `top`, `over`, `between` and the rest are not translated. Column names can be in any script, so `Größe`, `Prénom` and `名前` match. Numbers follow the column's `locale`, so `over 1,5` in German is 1.5. Any currency symbol is accepted before or after a number. Where the comma is the decimal point, list items are separated by a comma and a space. A date without a year is in the current year, and a named range such as `last week` is counted from the time of the call. |
| `generateAISchema(columns, rows, sampleLimit?)` | Returns an `AIGridSchema`: column descriptors with sample values and a JSON Schema for a row. `sampleLimit` defaults to 5. |
| `generateStateSchema(columns)` | Returns a JSON Schema (draft 2020-12) for the part of the grid's state a model may fill in: `sortModel`, `filters`, `quickSearch`, `columnOrder`, `hiddenColumns`, `pinnedColumns`, `grouping.columns` and `pagination`. Column keys are limited to the grid's columns (`anyOf` with a `const` for each), each described as `Column titled "Price", type number`. The title is cut to 60 characters on one line and quoted, because it is data. Filter operators include the columns' own, except a key that is not a letter followed by letters, digits, `_` or `-` (41 characters at most). With no columns, the properties that name a column are left out. The schema uses only the keywords `type`, `enum`, `const`, `anyOf`, `properties`, `required`, `additionalProperties`, `items`, `minimum`, `maximum` and `description`. It makes no claim about any provider's strict mode. Pass the model's answer to `engine.restoreState`. It checks the answer again and returns what it left out in `dropped`, including a column key it was given twice in `columnOrder`, `hiddenColumns` or `grouping.columns`. |
| `AIPromptActionRegistry<T>` | `register(action)`, `list()`, `execute(actionId, ctx, governance?)`. When a governance manager is passed and the action returns changes, they become a pending proposal. |
| `CellFormatStore` | In-memory cell colours and merges: `setCellStyle`, `getCellStyle`, `clearCellStyle`, `mergeCells(rowIndex, colIndex, rowSpan, colSpan)`, `unmergeCells`, `getMerge`. |
| `GridVirtualizer`, `AxisVirtualizer` | The virtualisers. `AxisVirtualizer` has `update`, `getTotalSize`, `getOffsetForIndex`, `getSizeForIndex`, `findIndexAtOffset`, `getRange`. |

## Migration converters

`fromAgGridColumns`, `fromAgGridOptions`, `fromMuiDataGridColumns`. See the [migration guide](MIGRATION_GUIDE.md) for exactly which fields they map. `fromAceGridColumns` and `fromAceGridOptions` also exist. They convert the plain `AceGridColumnLike` shape and copy `key`, `title`, `width`, `minWidth`, `maxWidth`, `flex`, `dataType`, `groupHeader`, `editable`, `sortable`, `filterable`, `pinned`, `hidden` and `align`.

## Standalone React components

These use the `--cg-*` variables. Outside a grid they fall back to a dark palette. To theme them, wrap them in an element with classes `cg-vars` and a theme class such as `cg-theme-alpine`.

### FiltersPanel and FilterBuilder

Two components that sit beside the grid and are driven by its engine, so they fit a side bar or a dialog. Pass `api.engine`, or the engine from `useCobaltGrid`. Their code loads the first time one is drawn, as the parts `'filters'` and `'filterBuilder'`, and they draw nothing until it has. `preload('filters', 'filterBuilder')` loads them early. They use the `--cg-*` variables, so put them inside an element with the grid's theme classes.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `engine` | `GridEngine<T>` | required | The engine whose filters are shown and edited. |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | English | Words for the labels. Pass the grid's `localeText`. |
| `locale` | `string` | none | `FiltersPanel` only. BCP 47 locale for the numbers in value counts. |
| `className` | `string` | none | Added to the root element. |
| `savedFilters` | `boolean \| SavedFiltersOptions` | off | `FiltersPanel` only. Shows saved filters above the columns. |
| `expression` | `boolean` | `false` | `FiltersPanel` only. Shows the filter expression box above the columns. |

`FiltersPanel` (props type `FiltersPanelProps`) shows a quick search box, a box that narrows the column list, and every filterable column. A column's name opens the same editor its filter menu has, with its `filterParams`, under the name. A column with a filter shows what it does beside its name, and a button that removes it. Clear filters clears column filters, the compound filter and quick search. The panel follows changes made elsewhere.

`FilterBuilder` (props type `FilterBuilderProps`) edits `engine.getState().compoundFilter`. A group joins its rows by AND or OR. Add condition adds a row: a column, a condition and a value. Add group nests a group, which starts with the other join. Changes apply after a short pause, and a row not yet filled in is left out of the filter and kept in the form. A condition it cannot edit, such as a value list, is shown as text and kept in the filter. A column filter with several conditions shows as a group. The builder follows a compound filter set elsewhere, and clearing filters empties it. In server-side mode the compound filter goes to your `getRows` with each request.

Every control is a native input, select or button, in the tab order. The groups are `role="group"` with a name.

### Saved filters, the expression box and pills

Three more components for the filters. They are driven by an engine as `FiltersPanel` is, load as the part `'filterTools'`, draw nothing until it has loaded, and are React only as components. The element has them as `filterPills`, `filterExpression` and `savedFilters` in `rowOptions`. `className` and `localeText` are taken as above.

`SavedFilters` (props type `SavedFiltersProps`) names the current filters, lists them, and applies, renames or deletes one. A saved filter, `SavedFilter`, is `{ name, filters, compoundFilter, quickSearch }`: the column filters, the compound filter and the quick search. Save is off while no filter is set. Saving under a name already in the list, ignoring capitals, replaces that filter. A name is applied with a click, and the one that matches the current filters is marked. Renaming to a name that is taken does nothing. The list lives in one of three places, given by `SavedFiltersOptions`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `storageKey` | `string` | none | Keeps the list under this key. It is read when the component draws and written on every change. |
| `storage` | `StateStorage` | `window.localStorage` | Where `storageKey` is kept. |
| `value` | `SavedFilter[]` | none | The list, for a parent that keeps it. Alone, it sets the list on mount and again when it changes, and the user can edit it between. With `onChange`, the component shows it and asks for changes through the callback. |
| `onChange` | `(list: SavedFilter[]) => void` | none | Called with the new list after a save, rename or delete. |

With none of these the list is kept in memory while the component is drawn. `<FiltersPanel savedFilters />` and the side bar option `savedFilters` show the same list inside the filters panel. Applying a saved filter uses `engine.restoreState`, so a filter on a column that no longer exists is left out.

`FilterExpressionBox` (props type `FilterExpressionBoxProps`) is a one-line box for the compound filter. Type `[Price] > 100 AND [Region] = "EMEA"` and it sets `engine.setCompoundFilter`. The rules are these.

- Columns are written in square brackets by title, key or field, without regard to capitals. A bare word works when it has no spaces.
- Conditions are `=`, `!=`, `>`, `>=`, `<`, `<=`, `contains`, `not contains`, `starts with`, `ends with`, `matches` (a regular expression), `in (a, b)`, `not in (a, b)`, `between a and b`, `is empty` and `is not empty`. On a date column a named range works too: `[Due] is today`, `is yesterday`, `is tomorrow`, `is this week`, `is last month`, `is next quarter`, `is this year`, `is last 7 days` and `is next 30 days` (also with `=`). It makes a `relative` condition, so it follows the day. The words and `AND`, `OR` can be in any case.
- `NOT` (or `!`) in front of a condition or a bracket turns it around: `NOT [Price] > 100` is `[Price] <= 100`, and `NOT ([A] = 1 AND [B] = 2)` is `[A] != 1 OR [B] != 2`. It binds tighter than `AND`. `NOT between` becomes a pair of `<` and `>`. A condition with no opposite, such as `starts with`, `matches` or a date range, gives an error. The filter keeps the turned-around conditions, so the line shows them that way.
- `AND` binds tighter than `OR`, and brackets group. Text values are in single or double quotes, and a bare word is text too. A number column takes numbers, and a number may end in `%` to mean a share of one.
- A line that reads is applied after a short pause, and an empty box clears the filter. A line that does not read is coloured with the error underlined and explained below the box, and the filter stays as it was.
- Columns, conditions, values and `AND` or `OR` are suggested at the caret as you type. The Up and Down keys move, Enter or Tab takes one and Escape closes the list. Values come from the column's distinct values.
- A filter set elsewhere shows as text. One that a line cannot say, such as a custom operator, leaves the box empty with a note, and typing replaces it. The box edits only the compound filter, not the column filters.

`FilterPills` (props type `FilterPillsProps`) is a bar of pills for what is applied: one for the quick search, one for each column with a filter, one for the compound filter, one for each grouped column and one for each shown column. The grid draws it above the header with `filterPills`. The props are `engine`, `localeText`, `locale` for the numbers in the editor, `className` and `sections`, a list of `'filters'`, `'groups'` and `'columns'` that picks the rows and their order.

- The label of a pill opens an editor under the bar. A filter pill, and a column pill, opens the same editor as the filter menu. A group pill opens a list to change its column. The search pill opens a text box and the expression pill opens the expression box. Clicking the label again, the Close button or Escape closes it.
- The x on a pill removes the filter or grouping, or hides the column. A list at the end of the groups row adds a group, and one at the end of the columns row shows a hidden column again.
- Group pills and column pills drag into a new order. With the keyboard, Alt and the Left or Right arrow moves the focused pill, and a polite message says where it went. Moving a column pill moves the column, as dragging its header does, and a column that cannot move stays. The arrows follow the reading direction.
- Every control is a button or a select in the tab order, the rows are `role="group"` with a name and the bar is a region.

The expression reader and printer are not public API. The standalone components are the supported way to use them.

### Sparkline

`<Sparkline values={[...]} config={...} width={110} height={24} />`

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `values` | `number[]` | required | Data points. Renders nothing when empty. |
| `label` | `string` | `'Sparkline'` | Accessible name. The grid passes the text of `sparklineSummary`, which gives the count, the range, the last value and the trend. An app that draws the component itself should pass a label that says what the data shows. |
| `config` | `SparklineConfig` | `{ type: 'line' }` | See [SparklineConfig](#sparklineconfig). |
| `width` | `number` | `110` | SVG width in px. |
| `height` | `number` | `24` | SVG height in px. |

`sparklineSummary(values, type, t, locale?)` is the function that writes the text alternative the grid gives a sparkline cell. It has no framework in it, and the React grid and the custom element both use it. `t` is a `SparklineText`, any function with the shape of the grid's translator, `(key, vars?) => string`. It reads the `sparkline*` texts above. The text gives the count of finite values, the lowest and highest, the last value and the trend from the first value to the last. A `pie` or `bullet` chart has no trend, so it gives the count and the range. One value gives the value alone. Numbers are written with `locale`. It returns the `sparklineLabel` text when there is no finite value.

### IntegratedChart

An SVG chart drawer. The grid shows it for "Chart selection". It plots at most the first 24 points and the first 8 series.

The value axis always includes zero. Bars grow up or down from the zero line, and areas fill between the line and zero. Negative and mixed values are drawn correctly. Pie charts show positive values only. A negative value gets no slice.

When the selection covers more than one numeric column, the grid passes one series per column, named after the column title. The chart then shows a legend and draws the series together. Bars are grouped. Lines, areas and scatter points are overlaid. Pie charts use the first series only. A single numeric column behaves as before.

The SVG has `role="img"`, an accessible name and a `<desc>` that lists every plotted value as text. The legend, chart type names and text alternative come from `localeText`. The grid passes its own `locale` and `localeText`, and formats values in the format of the column each series comes from: currency and percent columns, columns with `decimals`, and columns with a `valueFormatter`. The axis uses the format of the first series, and does not run a `valueFormatter`.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `data` | `ChartDatum[]` | required | `{ label: string; value: number; x?: number; size?: number; key?: unknown }`. `x` is the position of a bubble, or the time in milliseconds on a time axis. `size` is the size of a bubble. `key` is what the point stands for, handed back by `onPointClick`. |
| `series` | `ChartSeries[]` | none | `{ name: string; values: number[] }`. `values[i]` lines up with `data[i]`. When set, these are plotted in place of `data[].value`, and `data` supplies the labels. Missing or non-finite values count as 0. |
| `type` | `ChartType` | required | `'bar' \| 'line' \| 'area' \| 'pie' \| 'scatter' \| 'stacked' \| 'donut' \| 'histogram' \| 'bubble' \| 'radar' \| 'waterfall' \| 'treemap'`. See [the chart types](#the-chart-types). A chart has a Download picture button that saves a PNG. |
| `title` | `string` | `chartTitle` text, `'Integrated Chart'` | Drawer title. |
| `locale` | `string` | browser locale | BCP 47 locale for numbers. |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | none | Overrides for the chart's text. See [localeText keys](#localetext-keys). |
| `formatValue` | `(value: number, series: number, index?: number) => string` | `value.toLocaleString(locale)` | Text for a value. `index` is left out for an axis tick. |
| `height` | `number` | `220` | SVG height in px. |
| `theme` | `ChartTheme` | none | Colours, fonts and gridlines. See [Chart themes](#chart-themes). |
| `timeAxis` | `boolean` | `false` | Places points by `data[].x`, a time in milliseconds, in date order, with ticks on round dates in UTC: hours, days, weeks starting on a Monday, months or years. Needs every point to have an `x`. For bar, line, area and scatter charts. Plots up to 200 points. |
| `bins` | `number` | square root of the count | The number of bins of a histogram. |
| `selectedIndex` | `number \| null` | `null` | The point drawn as chosen. The others fade. |
| `onPointClick` | `(index: number, datum: ChartDatum) => void` | none | Called when a bar, slice, cell, bubble or point is clicked, or activated with Enter or Space. Makes them focusable buttons. `index` counts in the plotted order, which is date order on a time axis. |
| `onClearSelection` | `() => void` | none | Shows a clear-filter button while `selectedIndex` is set. |
| `onSettings` | `() => void` | none | Shows a Chart settings button. The grid uses it to open the chart builder. |
| `onTypeChange` | `(type: ChartType) => void` | none | Called when a type button is pressed. The component does not hold the type itself. |
| `onClose` | `() => void` | none | Shows a close button when set. |

#### The chart types

The first seven are as before. The others:

- `histogram` counts the values of the first series, or of `data[].value`, into equal bins, `bins` of them. It reads up to 5000 values. Its axis counts values and does not use `formatValue`.
- `bubble` reads x, y and size from the first three series. With one series it uses `data[].x` for x, the series for y and `data[].size` for size. Bubble area grows with size.
- `radar` draws each series as a polygon on one axis for each point. Negative values count as zero. A radar needs at least three points to be a polygon.
- `waterfall` plots the first series as steps from a running total, green for a rise and red for a fall, and closes with a bar for the total. The colours are `--cg-chart-positive` and `--cg-chart-negative`.
- `treemap` fills the box with cells whose area follows the first series. Zero and negative values get no cell. Cells show a label when they are big enough.

#### Chart themes

A chart reads its look from CSS variables, so a theme or a style rule can set them. `theme` sets the same variables on the chart from an object. Fields you leave out keep the grid theme's value.

| `ChartTheme` field | Variable | Default | What it sets |
| --- | --- | --- | --- |
| `colors` | `--cg-chart-1` to `--cg-chart-8` | accent, then green, blue, amber, pink, purple, teal and orange | Series and slice colours, in order. The first 8 are used. |
| `fontFamily` | `--cg-chart-font-family` | `var(--cg-font-family)` | Font of the chart's text. |
| `fontSize` | none | `10` | Size of axis and label text in px. The legend is one px larger. |
| `textColor` | `--cg-chart-text` | `var(--cg-text)` | Legend, slice labels and the chart's own text. |
| `mutedColor` | `--cg-chart-muted` | `var(--cg-text-muted)` | Axis labels. |
| `gridColor` | `--cg-chart-grid` | `var(--cg-border)` | Gridlines. |
| `axisColor` | `--cg-chart-axis` | `var(--cg-border-strong)` | The zero line and the edge above the chart. |
| `background` | `--cg-chart-bg` | `var(--cg-surface)` | Background of the chart, and the hole of a donut. |
| `positiveColor` | `--cg-chart-positive` | `var(--cg-success)` | Rises in a waterfall. |
| `negativeColor` | `--cg-chart-negative` | `var(--cg-danger)` | Falls in a waterfall. |

`chartThemeVars(theme)` gives the style object, for a chart you draw yourself. The picture a chart saves has the variables filled in.

### Charts from code

A chart model describes a chart drawn from the grid's own rows. It is plain data, so a list of them can be saved as JSON and restored. `api.createChart(model)` adds one under the grid and loads the chart code. The Chart button's drawer has a Chart settings button, and `api.openChartBuilder()` opens the same panel: a chart type, where the data comes from, a title, the category column, the series columns, how rows are combined, a time axis, and whether a click filters the grid, with a preview that follows each change. Adding the chart from the panel is the same as `createChart`.

```ts
const chart = api.createChart({ type: 'bar', category: 'region', series: ['revenue'], aggregation: 'sum', crossFilter: true });
api.updateChart(chart.id!, { type: 'donut' });
localStorage.charts = JSON.stringify(api.getChartModels());
api.setChartModels(JSON.parse(localStorage.charts));
```

`ChartModel`:

| Field | Type | Default | Description |
| --- | --- | --- | --- |
| `id` | `string` | made up | Names the chart. Made up as `chart-1` and so on when missing. |
| `type` | `ChartType` | required | The chart type. |
| `title` | `string` | `chartTitle` text | Title. |
| `source` | `'rows' \| 'pivot'` | `'rows'` | `'rows'` is the grid's rows after filters. `'pivot'` is the result of the pivot: its first non-pivot column is the category and its value columns, without totals, are the series. Grand total and subtotal rows are left out. Without an active pivot the chart is empty. |
| `category` | `string` | the first text column | Column key of the category. |
| `series` | `string[]` | the first number column | Column keys of the series, at most 8. |
| `aggregation` | `'none' \| 'sum' \| 'avg' \| 'count' \| 'min' \| 'max'` | `'none'` | `'none'` plots a point for each row. The others combine the rows that share a category. `count` counts rows. |
| `timeAxis` | `boolean` | `false` | With a date column as the category: places points by date. Rows with no date are left out. |
| `bins` | `number` | square root of the count | Bins of a histogram. The chart builder has a Bins box for a histogram. |
| `crossFilter` | `boolean` | `false` | A click on a bar, slice or point filters the grid to that category with an `equals` filter on the category column, or on the pivot's first row column. The chart keeps showing every category and marks the chosen one, drawn live from the rows that pass every filter except its own, so edits show, and a Clear chart filter button and a second click remove the filter. It replaces any other filter on that column, and lets go when the filter is cleared from elsewhere. Not for histograms. |
| `theme` | `ChartTheme` | none | See [Chart themes](#chart-themes). |
| `height` | `number` | `220` | Height in px. |

The chart models are part of `serializeState` (as `chartModels`) and of `persistState`, and `restoreState` brings them back, leaving out what has no `type`. A chart reads the grid's rows after filters, in the visible columns, so a filter set elsewhere changes it. It plots up to 24 points, or 200 on a time axis. The saved models do not hold the selection chart, which follows the selected range. The chart models are not part of `persistState`.

`ChartAggregation` is the type of `aggregation`. `ChartModelsChange` is `{ type: 'created' | 'updated' | 'removed' | 'restored'; id?: string }`. React only as props. The custom element draws charts as a part: see `enable-charts` and `chartModels` under [The custom element](#the-custom-element).

### KanbanView

Cards grouped into lanes by a field. The component does not change your data. Update `rows` in `onMoveCard`. It also takes the [editing props](#editing-in-the-views). Alt with Left or Right moves the focused card to the next lane, Alt with Up or Down moves it up or down in its lane, and Alt with Shift and Up or Down moves it to the next swimlane. The keys work when the card can be opened or `onMoveCard` is set. The box that opens on a card has a Position in lane group with Move up and Move down buttons when `onMoveCard` is set and the lane holds another card. They put the card one place earlier or later in its lane and swimlane with the same call as Alt and Up or Down, for a user who cannot drag. The box opens when `onEditItem` or `onDeleteItem` is set. The arrows are turned round in right-to-left text. See [Limits, swimlanes, order and folding](#limits-swimlanes-order-and-folding-in-the-kanbanview).

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `rows` | `GridRow<T>[]` | required | Data rows. Group and detail rows are ignored. |
| `laneField` | `ColumnKey` | required | Field that picks the lane. Missing values go to the unassigned lane. |
| `titleField` | `ColumnKey` | required | Card title. |
| `subtitleField` | `ColumnKey` | none | Second line. |
| `badgeField` | `ColumnKey` | none | Small badge. |
| `progressField` | `ColumnKey` | none | Progress bar. |
| `lanes` | `string[]` | in order of first appearance | Lane order. |
| `onMoveCard` | `(rowId: RowId, nextLane: string, move: KanbanMove) => void` | none | Called when a card is dropped on a lane, or put in another place in its lane or another swimlane, by drag or by keyboard. `move` says where. A move that changes nothing is not reported. |
| `wipLimits` | `Record<string, number>` | none | The most cards a lane should hold, by lane name. The count shows as `count/limit`. A lane with more cards than its limit is marked and its label says it is over the limit. |
| `wipBlock` | `boolean` | `false` | Refuses a move into a lane that already holds its limit, and shows a message. A move inside a lane is never refused. `onMoveCard` is not called for a refused move. |
| `swimlaneField` | `ColumnKey` | none | A second field whose value is the swimlane of a card, a row of lanes. A card with no value is in `Unassigned`. |
| `swimlanes` | `string[]` | in order of first appearance | Swimlane order. A value in the data that is not here gets a swimlane after them. |
| `orderField` | `ColumnKey` | none | A number field that sets the order of the cards in a lane. A card without a number comes last. `move.order` is then a number that puts the card between its new neighbours. |
| `collapsible` | `boolean` | `false` | Adds a button to each lane, and to each swimlane, that folds it away. A folded lane shows its name and count and takes no drop. |
| `collapsedLanes` | `string[]` | none | The lanes that start folded. Pass another list to start the folding again from it. |
| `collapsedSwimlanes` | `string[]` | none | The swimlanes that start folded. |
| `onCollapse` | `(change: KanbanCollapse) => void` | none | Called when a lane or a swimlane is folded or opened. `change` is `{ lane, collapsed }` or `{ swimlane, collapsed }`. |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | none | Overrides for the view's text. The unassigned lane shows the `kanbanUnassigned` text. `onMoveCard` still receives `Unassigned`. |

#### Limits, swimlanes, order and folding in the KanbanView

`KanbanMove` is `{ index, beforeId, swimlane?, order?, renumber? }`. `index` is the place of the card among the cards of its new lane and swimlane, counted without the card itself, so 0 is first. `beforeId` is the id of the card it now stands before, or `null` when it is last. `swimlane` is set when the board has `swimlaneField`. `order` is set when it has `orderField`. Cards with no order value sort after those that have one. A card put among them cannot take a number that fits, so `renumber` lists `{ id, order }` for the other cards of the lane, and `order` is the card's own: write them all and every card of the lane has an order. `renumber` is also set when two neighbours share a number. Without `orderField`, a card put elsewhere in its lane still calls `onMoveCard` with `index` and `beforeId`, for an app that keeps the order in `rows`, and the view does not announce the new place, because it cannot tell whether you wrote it. The view never changes your data: write the lane, the swimlane and the order, or move the row in your array by `beforeId`, and pass `rows` again. `KanbanCollapse` is `{ lane?, swimlane?, collapsed }`.

```tsx
<KanbanView
  rows={rows} laneField="stage" titleField="title" lanes={['Todo', 'Doing', 'Done']}
  wipLimits={{ Doing: 3 }} wipBlock
  swimlaneField="team" orderField="rank" collapsible
  onMoveCard={(id, lane, move) => update(id, { stage: lane, ...(move.swimlane && { team: move.swimlane }), rank: move.order })}
/>
```

- The count of a lane is every card in it, across the swimlanes. The count of a swimlane shows beside its name.
- Dropping on a lane puts the card where it was dropped. A drop with no sizes to measure puts it last.
- Alt and Shift with Up or Down skips folded swimlanes, and Alt with Left or Right skips folded lanes.
- A refused move shows its message above the board with `role="alert"`. Moves, and changes of place, are announced through a polite live region with `kanbanMoved`, `kanbanMovedSwimlane` and `kanbanReordered`.
- Each lane and swimlane is a group named by `kanbanLaneLabel`, `kanbanLaneLimit`, `kanbanLaneOver` or `kanbanSwimlaneLabel`. A fold button has `aria-expanded` and is named by `kanbanCollapse` or `kanbanExpand`.

### GanttView

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `rows` | `GridRow<T>[]` | required | Data rows. Shows "No scheduled items to display." when there are none. |
| `titleField` | `ColumnKey` | required | Task name. |
| `startField` | `ColumnKey` | required | Start date. Parsed with `Date.parse`. A row with an unparseable start is listed with a `ganttNoDates` mark and no bar. It does not move the timeline. |
| `endField` | `ColumnKey` | required | End date. An unparseable end becomes start plus 4 days. |
| `progressField` | `ColumnKey` | none | Percent complete, 0 to 100. Without it bars show as complete. |
| `groupField` | `ColumnKey` | none | Groups tasks into collapsible phase rows. |
| `ownerField` | `ColumnKey` | none | Owner shown on the bar. |
| `dependencyField` | `ColumnKey` | none | Row ids this task depends on, as an array or a comma-separated string. Drawn as arrows. An id can carry a link type and a lag, as `7SS+2`. See [Link types](#link-types-and-automatic-scheduling). |
| `milestoneField` | `ColumnKey` | none | Truthy marks a milestone. Without it, a task whose start equals its end is a milestone. |
| `todayDate` | `string` | today | Date of the "Today" marker, as `YYYY-MM-DD`. |
| `onShiftTask` | `(rowId: RowId, nextStart: string, nextEnd?: string) => void` | none | Called with `YYYY-MM-DD` dates when a bar is dragged or nudged by the day buttons. With a `calendar` the task keeps the number of working days it takes and starts on a working day. A time of day is kept, and a milestone ends where it starts. `nextEnd` is left out when the row had no end, so none is made up. Without it bars are not draggable. |
| `onResizeTask` | `(rowId: RowId, nextStart: string, nextEnd: string, edge: 'start' \| 'end') => void` | none | Called when the user changes the start or the end of a task by dragging an edge of its bar, or with Alt, Shift and Left or Right Arrow (and Ctrl as well for the start). The edge snaps to a day, to a week at the month scale, and to the working days of `calendar`. With working hours it moves by whole working days of work. An edge cannot pass the other. Without it the edges cannot be changed. |
| `onProgressTask` | `(rowId: RowId, progress: number) => void` | none | Called when the user sets how much of a task is done, in percent from 0 to 100. A handle under the bar is dragged, and snaps to steps of 5. Alt with Up Arrow or Down Arrow on a focused bar sets it 10 points up or down, and the new value is announced. A milestone has no handle. The view does not change your rows. Leave it out and the progress cannot be changed. |
| `allow` | `GanttAllow` | all on | Which actions are on: `{ move?, resize?, link?, progress?, edit?, create?, delete? }`, each on unless it is `false`. `false` turns off the action of its callback even when you pass one: `move` is `onShiftTask`, `resize` is `onResizeTask`, `link` is `onChangeLinks`, `progress` is `onProgressTask`, and `edit`, `create` and `delete` are `onEditItem`, `onCreateItem` and `onDeleteItem`. `true` gives no callback to an action that has none. |
| `onChangeLinks` | `(change: GanttLinkChange) => void` | none | Called when the user adds a link by dragging from the handle at an end of a bar to another bar, or with the Link to box, or removes one by selecting it and pressing Delete. `change` is `{ rowId, action, predecessorId, type, links, value }`: `rowId` is the task that waits, `predecessorId` is always text, `String(row.id)`, so compare it with that when row ids are numbers, `links` are all its links now and `value` is the same as dependency text, such as `a, bSS+2`. The type comes from the ends joined: end to start is `FS`, start to start `SS`, end to end `FF`, start to end `SF`. A drag from an end handle to the left half of a bar is finish to start. A link that makes a loop, or that is there already, is refused with a message above the chart and this is not called. The checks use the rows the chart shows. Without it links cannot be changed. |
| `calendar` | `WorkCalendar` | none | The working week and the holidays. Days off are shaded, and with `autoSchedule` durations count working days only. With `workHours` set, see [Working hours](#working-hours-in-the-gantt). |
| `autoSchedule` | `boolean` | `false` | Plans the dates from the links. See [Link types](#link-types-and-automatic-scheduling). |
| `constraintField` | `ColumnKey` | none | Holds a constraint: `asap`, `snet`, `fnet`, `snlt`, `fnlt`, `mso` or `mfo`. Used with `autoSchedule`. |
| `constraintDateField` | `ColumnKey` | none | Holds the date the constraint refers to. A constraint with no date is ignored. |
| `baselineStartField` | `ColumnKey` | none | Start the task had when the baseline was set. |
| `baselineEndField` | `ColumnKey` | none | End the task had when the baseline was set. A thin bar under the task shows the baseline, and a figure beside it shows how many working days late (red, `+2d`) or early (`-1d`) the task is. |
| `resourceField` | `ColumnKey` | none | The resources of a task: `Ann, Bob:50%`, an array of names, or an array of `{ name, units }`. |
| `showResourceLoad` | `boolean` | `false` | Draws the hours of each resource, a day at a time, below the timeline. A day over the hours a working day holds is red. The panel loads when first used. |
| `onSchedule` | `(changes: ScheduleChange[]) => void` | none | Called when the user presses the apply button, with the tasks whose planned dates differ from the rows. The button shows only when this is given and something differs. |
| `locale` | `string` | none | BCP 47 locale for weekday names. Without it they are English. |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | none | Overrides for the view's text. |
| `weekStart` | `number` | from `locale`, else Monday | First day of the week, 0 (Sunday) to 6. It decides which day is labelled on the week and month scales. The default comes from `Intl.Locale` week info where the browser has it. |

Zoom (`'day' \| 'week' \| 'month'`) and the critical path toggle are internal controls. Without `autoSchedule` the critical path is a heuristic: it highlights tasks that have dependencies or that end within a day of the latest end. With `autoSchedule` it is the computed one.

`ScheduleChange` is `{ rowId: RowId; start: string; end: string }`, with `YYYY-MM-DD` dates.

#### Link types and automatic scheduling

A dependency can say how two tasks relate. Write it after the id, with an optional lag in working days: `7FS`, `7SS+2`, `7FF-1d`, `7SF`. The types are `FS` (finish to start, the default), `SS` (start to start), `FF` (finish to finish) and `SF` (start to finish). The field may also hold objects, `{ id, type, lag }`. A lag is only read after a type, so an id such as `task-1` stays whole. Arrows leave and enter the sides of the bars that the type names, without `autoSchedule` too.

With `autoSchedule` the view plans the dates and draws the plan. It does not change your rows. A task with no predecessor starts on its own start. A task with predecessors starts as soon as they allow, on a working day, and its own stored dates are ignored, so a task that must not start before a date needs a constraint. The duration is the working days between the stored start and end, both included, with a least of one. A task with no end takes one day. A task that `milestoneField` marks takes none. A task with no start is planned only if it has predecessors. A task covers its last day, so a one day task starts and ends on the same day.

When the plan differs from your rows, the toolbar shows an apply button if `onSchedule` is given. Write the dates it passes to your rows, and the button goes away.

A task that cannot meet a constraint stays where the links put it, gets a red outline and is named in a status line. Circular links are shown as an alert that names the tasks around the loop, and the tasks are drawn from their stored dates.

The same engine is in core, as pure functions with no DOM. See [Scheduling functions](#scheduling-functions).

### CalendarView

| Prop | Type | Description |
| --- | --- | --- |
| `rows` | `GridRow<T>[]` | Data rows. |
| `titleField` | `ColumnKey` | Event title. |
| `dateField` | `ColumnKey` | Event date, placed on the calendar day it shows. |
| `endField` | `ColumnKey` | Last day of the event. With it an event is drawn on every day it covers. |
| `year` | `number` | Initial year. |
| `month` | `number` | Initial month, zero based (0 is January). |
| `locale` | `string` | BCP 47 locale for the month and weekday names. Without it they are British English (en-GB). |
| `localeText` | `Partial<LocaleText> \| LocaleCode` | Overrides for the view's text. |
| `weekStart` | `number` | First day of the week, 0 (Sunday) to 6. The default comes from `locale` through `Intl.Locale` week info where the browser has it, else Sunday. |
| `view` | `CalendarMode` | The view it opens in: `'month'` (default), `'week'` or `'day'`. |
| `views` | `CalendarMode[]` | The views the user can switch between. Default only `view`, and then there is no switcher. With more than one, buttons for each and a Today button show. |
| `date` | `string` | The day the week and day views open on, as `YYYY-MM-DD`. Default the first of `month`. |
| `slotMinutes` | `number` | Minutes in a slot of the week and day views. Default 30. Dragging snaps to it. |
| `dayStartHour` | `number` | First hour shown, 0 to 23. Default 0. |
| `dayEndHour` | `number` | Last hour shown, 1 to 24. Default 24. |
| `resourceField` | `ColumnKey` | Holds the resource of an event, one name. The day view has a column for each resource, and one for events that have none. The week view has those columns under each day. |
| `resources` | `string[]` | The resources, in the order of their columns. Default those the events name, in the order met. |
| `recurrenceField` | `ColumnKey` | Holds a repeat rule as RRULE text, such as `FREQ=WEEKLY;BYDAY=MO,WE`. See [Repeating events](#repeating-events). |
| `exceptionField` | `ColumnKey` | Holds the occurrences to leave out, as an array or a comma separated string of dates and times. Changing or deleting one occurrence writes here. |
| `occurrenceScope` | `'ask' \| 'one' \| 'following' \| 'all'` | Which occurrences a move, resize or delete of one occurrence reaches. Default `'ask'`, which opens a box with the choices. See [Repeating events](#repeating-events). |

`CalendarMode` is `'month' | 'week' | 'day'`.

Previous and next buttons change the month inside the component. It is read-only unless you pass the [editing props](#editing-in-the-views). With `onEditItem`, dragging an event moves it, and so does Alt with an arrow key: a day, or a week for Up and Down. Both dates move, so it keeps its length. With `onCreateItem`, clicking a day adds an event. An event with a date that cannot be read is listed under the month, below the `calUndated` heading. Only the events of the month shown are drawn.

#### Week and day views

In the week and day views `dateField` holds the start with a time, as `2026-12-08T09:30`, and `endField` the end with a time. An event with a start and no end lasts an hour. An event whose start is a plain date is an all day event, drawn in a strip above the time slots, and `endField` is then its last day. Times are the wall clock, with no time zone arithmetic.

Overlapping events sit side by side. With `onEditItem`, dragging an event moves it, snapped to a slot, and dragging its bottom edge changes its end. In the week view a drag to another column changes the day. With `resourceField` a drag to another resource column changes the resource, in the day view and, under each day, in the week view. From the keyboard, Alt with Up or Down moves an event a slot, Alt with Left or Right a day (or a resource column), and Alt and Shift with Up or Down resizes it. Moving keeps the form of the field: a `Date` stays a `Date`, and a string keeps its shape. With `onCreateItem`, clicking an empty slot opens the add box with that time and resource filled in, and the toolbar has an add button. The edit box takes a date and time for a timed event, and a field for the repeat rule and the resource when those fields are set. A click that does not drag opens the event. The week and day code loads when first used.

#### Repeating events

With `recurrenceField` an event repeats in all three views. A repeating event is the first occurrence plus a rule. A rule that cannot be read leaves the event as a single one. The rules are read by `expandRecurrence`. See [Repeating events in core](#repeating-events-in-core).

Moving or resizing one occurrence, by mouse or keyboard in any view, saving the edit box of one occurrence, and deleting one from its edit box, reach `occurrenceScope`. With `'ask'` a box offers the choices, and Cancel does nothing. The edit box of an occurrence shows that occurrence's own date and end. A change to the rule in it is a change to the series and is not asked about. For `'all'` and `'following'`, a rule that names weekdays or days of the month moves with the start: `BYDAY=MO,WE` moved one day is `TU,TH`, and `BYMONTHDAY=15` is `16`. A rule that cannot move, such as `BYDAY=2MO` or a `BYMONTH` the move would leave, moves only the one occurrence, as `'one'` does, when `exceptionField` is set. Deleting `'following'` from a later occurrence writes an edit and needs `onEditItem`. From the first occurrence it deletes the row and needs `onDeleteItem`. A column for a `resource` that is not in `resources` is added after those listed, so no event is hidden.

| Scope | What is written |
| --- | --- |
| `'one'` | `onEditItem(id, { [exceptionField]: ... })` adds the occurrence to the exceptions, then `onCreateItem(values)` adds a detached event: a copy of the row with the new time, with no rule and no exceptions. Deleting writes only the exception. Needs `exceptionField`, and `onCreateItem` to change. |
| `'following'` | `onEditItem(id, { [recurrenceField]: ... })` ends the series before the occurrence with `UNTIL`, and drops later exceptions. `onCreateItem(values)` adds a copy of the row that starts at the occurrence with the rest of the rule, a `COUNT` that is what is left, and the later exceptions. At the first occurrence it is a change to the whole series. Deleting from the first occurrence calls `onDeleteItem`. |
| `'all'` | As before: the first occurrence moves, so the whole series moves by the same amount, and delete calls `onDeleteItem(id)`. |

A scope the callbacks cannot write falls back to `'all'`, and then the box is not shown. The detached event is a copy of every field of the row, so give it a new id in `onCreateItem`. The edit box of an occurrence still edits the whole series. The element has these scopes as `occurrenceScope` on its calendar view: see [Kanban and calendar views in the element](#kanban-and-calendar-views-in-the-element).

### Editing in the views

`KanbanView`, `GanttView` and `CalendarView` all take `ViewEditProps`. They never change your data. Each callback says what the user asked for, and you update `rows`. Leave one out and the user cannot do that.

| Prop | Type | Description |
| --- | --- | --- |
| `onEditItem` | `(rowId: RowId, changes: Record<string, unknown>) => void` | The user changed an item. `changes` holds the fields that differ. A `Date` or ISO date comes back in the form it had, so a time of day is kept. Another form of date comes back as `YYYY-MM-DD`. An emptied field is `null`. |
| `onCreateItem` | `(values: Record<string, unknown>) => void` | The user added an item. `values` holds the fields they filled in. You give it an id. |
| `onDeleteItem` | `(rowId: RowId) => void` | The user deleted an item, and confirmed it. |
| `fieldLabels` | `Record<string, string>` | Labels for the edit box, by field. Without one the field's name is used, as `Start date` for `startDate`. |

```tsx
<CalendarView
  rows={tasks.map((t) => ({ id: t.id, data: t }))}
  titleField="title"
  dateField="start"
  endField="end"
  year={2026}
  month={11}
  onEditItem={(id, changes) => setTasks((all) => all.map((t) => (t.id === id ? { ...t, ...changes } : t)))}
  onCreateItem={(values) => setTasks((all) => [...all, { id: crypto.randomUUID(), ...values } as Task])}
  onDeleteItem={(id) => setTasks((all) => all.filter((t) => t.id !== id))}
/>
```

Click a card or an event, or a task's name in the Gantt list, to open it. Double-clicking a Gantt bar works too. Dragging uses the mouse, so on a touch screen open the item and change its date or lane there.

`KanbanView`, `GanttView` and `CalendarView` all take the shared `ViewLocaleProps` (`locale` and `localeText`). The new text is under the `localeText` keys `ganttApplySchedule`, `ganttCycle`, `ganttConflicts`, `ganttLinkTo`, `ganttLinkTask`, `ganttLinkType`, `ganttLinkFS`, `ganttLinkSS`, `ganttLinkFF`, `ganttLinkSF`, `ganttLinkLabel`, `ganttLinkLoop`, `ganttLinkExists`, `ganttLinkHandle`, `ganttResizeStart`, `ganttResizeEnd`, `ganttProgressHandle`, `ganttProgressSet`, `ganttBaseline`, `ganttVariance`, `ganttResources`, `ganttOverloaded`, `ganttPeakHours`, `ganttLoadTitle`, `calViewMonth`, `calViewWeek`, `calViewDay`, `calToday`, `calAllDay`, `calRepeats` and `calUnassigned`. Text colours come from the theme variables `--cg-text`, `--cg-danger` and `--cg-warning`, and the bar label chips from `--cg-surface-elevated`. The old fixed colours are the fallbacks when a variable is not set.

### Scheduling functions

`@cobalt-grid/core` has the scheduling engine behind `GanttView`. It is pure functions. A day is a whole number of days since 1970-01-01 (`DayNumber`), on the calendar a person sees. Use `toDayNumber(value)` to read one from a date or text, and `dayNumberToISO(day)` to write one. A task covers its first and last day, both included.

| Function | Description |
| --- | --- |
| `scheduleTasks(tasks, links, options?)` | Plans a project. `tasks` are `ScheduleTask` (`id`, `duration` in working days, optional `start`, optional `constraint`). `links` are `ScheduleLink` (`from`, `to`, `type`, `lag`). `options` is `ScheduleOptions` (`calendar`, `projectStart`). Returns a `ScheduleResult`: `tasks`, `byId`, `projectStart`, `projectFinish`, `criticalPath`, `conflicts` and `unknownLinks`. Each `ScheduledTask` has `start`, `finish`, `lateStart`, `lateFinish`, `totalFloat` in working days and `critical`. Throws `ScheduleCycleError` when the links loop. |
| `findCycle(ids, links)` | One loop in the links, as the ids around it with the first repeated at the end, or `null`. |
| `isWorkingDay(day, calendar?)`, `nextWorkingDay`, `previousWorkingDay` | Whether a day is worked, and the nearest working day on or after, or before, a day. |
| `addWorkingDays(day, n, calendar?)` | The day `n` working days on, or back for a negative `n`. |
| `workingDaysBetween(from, to, calendar?)` | Working days from `from` up to, not including, `to`. |
| `finishFor(start, duration, calendar?)`, `startFor(finish, duration, calendar?)`, `durationBetween(start, finish, calendar?)` | The last day of a task, the first day of one, and the working days a task takes. |
| `parseLinks(value, known?)`, `formatLink(link)` | Reads and writes dependency text such as `7SS+2`. `known` is a set of ids, so an id that matches one is taken whole. A `LinkSpec` is `{ id, type, lag }`. |
| `workingDaysSinceEpoch(day, calendar?)` | Working days from 1970-01-01 up to, not including, `day`. Does not loop over the years. |
| `baselineVariance(baseline, actual, calendar?)` | A `BaselineVariance`: `start`, `finish` and `duration` in working days. Positive is late. |
| `parseResources(value)` | Reads `Ann, Bob:50%` into `ResourceUse` (`name`, `units`). |
| `resourceLoad(assignments, calendar?)` | The hours each resource has on each working day, as `ResourceLoad` (`resource`, `days` of `ResourceDayLoad`, `peak`, `overloaded`). A `ResourceAssignment` is `{ resource, start, finish, units? }`. A day is overloaded when its hours pass `hoursPerDay`. |

`WorkCalendar` is `{ workWeek?: number[]; holidays?: Array<string | Date | DayNumber>; hoursPerDay?: number; workHours?: WorkHours }`. The default week is Monday to Friday, with 8 hours a day. `LinkType` is `'FS' | 'SS' | 'FF' | 'SF'`. A lag is in working days and may be negative. `ConstraintType` is `'asap' | 'snet' | 'fnet' | 'snlt' | 'fnlt' | 'mso' | 'mfo'`: start or finish no earlier or no later than a date, and must start or finish on a date. A start or finish no earlier than a date moves the task. A no later than constraint, and a must on constraint the links make impossible, are listed in `conflicts` as `ScheduleConflict` (`id`, `type`, `date`, `actual`) and the task is not moved. Floats and the critical path come from a backward pass that ignores constraints.

```ts
import { scheduleTasks, toDayNumber, dayNumberToISO } from '@cobalt-grid/core';

const plan = scheduleTasks(
  [
    { id: 'design', duration: 5, start: toDayNumber('2026-12-07')! },
    { id: 'build', duration: 10 },
  ],
  [{ from: 'design', to: 'build', type: 'FS', lag: 1 }],
  { calendar: { holidays: ['2026-12-25'] } }
);
dayNumberToISO(plan.byId.get('build')!.start); // 2026-12-15
plan.criticalPath; // ['design', 'build']
```

#### Working hours in the Gantt

`WorkCalendar.workHours` is a `WorkHours`: `{ start?: TimeOfDay; end?: TimeOfDay; breaks?: Array<{ start: TimeOfDay; end: TimeOfDay }> }`. A `TimeOfDay` is `'HH:mm'` or minutes after midnight. The default is `'09:00'` to `'17:00'`. Without `workHours` everything above is as it was, in days.

With it, `GanttView` counts a task in working minutes. The `startField` and `endField` of a row hold a date and time, as `2026-12-07T09:00`. A start outside work moves to when work next starts. An end with no time of day is the end of that day's work. A task takes the working time between its start and end, so lunch, nights, weekends and holidays are not counted. With `autoSchedule` a link `lag` is in working days, each as long as the working day. `onSchedule` and `onShiftTask` then give `YYYY-MM-DDTHH:mm` text. A day column is as wide as the work in it, so a bar is as wide as the work it holds, and bars start and end at working times. Dragging a bar moves its start to the next working time and keeps the work it takes. The resource load counts a task on each day it touches. Constraints and `baselineStartField` take a date and time too. The element's `ganttView.calendar` takes `workHours` too, and behaves the same way.

| Function | Description |
| --- | --- |
| `hasWorkHours(calendar?)` | Whether the calendar sets working hours that leave time to work. |
| `workingMinutesPerDay(calendar?)` | Minutes worked in a working day: 1440 without `workHours`. |
| `workingPosition(ms, calendar?)` | Working minutes from 1970-01-01 to a moment, given as wall clock milliseconds. It only grows while work happens, so durations add up on it. |
| `workingInstant(position, edge, calendar?)` | The moment a count of working minutes falls on. `edge` is `'start'` for when work next begins, or `'end'` for when the work before it stopped. Throws a RangeError when the calendar has no working day for that count within about 550 years of 1970. |
| `snapToWorkingTime(ms, 'forward' \| 'back', calendar?)` | A moment moved to when work next starts, or when it last stopped. A moment in working time is kept. |
| `addWorkingMinutes(ms, minutes, calendar?)`, `workingMinutesBetween(from, to, calendar?)` | The moment some working minutes on, and the working minutes between two moments. |
| `scheduleTimedTasks(tasks, links, options?)` | `scheduleTasks` for working minutes. `tasks` are `TimedScheduleTask` (`id`, `minutes`, optional `start` as wall clock milliseconds, optional `constraint`), `links` and `options` as for `scheduleTasks`. Returns a `TimedScheduleResult` of `TimedScheduledTask` (`start`, `finish`, `lateStart`, `lateFinish`, `totalFloat` in minutes, `critical`), with `conflicts` as `TimedConflict` and the types `TimedConstraintType` and `TimedScheduleOptions`. |


#### The Gantt model

`GanttView` and the element's Gantt draw from the same functions in `@cobalt-grid/core`. They hold no DOM and no framework, so you can draw a chart of your own from them.

| Function or type | Description |
| --- | --- |
| `planGantt(rows, fields, calendar?)` | Plans the rows from their links. `fields` is `GanttPlanFields`: `startField`, `endField`, `dependencyField?`, `milestoneField?`, `constraintField?`, `constraintDateField?`. Returns a `GanttPlan`: `result` or, with working hours, `timed`, the `cycle` if there is a loop, the `links` used, the `changes` that differ from the rows and the `conflicts`. Rows with no readable start are left out unless links place them. |
| `endMoment(ms)` | The end of a task as a moment. An end with no time of day is the end of that day, so it is the next midnight. |
| `ganttModel(rows, fields, options)` | The tasks of a chart as `GanttTask`: the row, `title`, `groupName`, `owner`, `dated`, `startMs`, `endMs`, `lastMs`, `baseline`, `variance`, `resources`, `critical`, `conflict`, `progress`, `colorIndex`, `deps`, `links` and `isMilestone`. `fields` is `GanttFields`, which adds `titleField`, `progressField?`, `groupField?`, `ownerField?`, the two baseline fields and `resourceField?` to `GanttPlanFields`. `options` is `GanttModelOptions`: `calendar?`, `autoSchedule?` and `generalLabel`, the group of a task with none. Returns a `GanttModel`: `plan`, `tasks` and `hoursMode`. |
| `ganttItems(tasks, grouped, collapsed?)` | The rows of the chart as `GanttItem`: with `grouped`, a `GanttPhase` summary for each group followed by its tasks, unless the group is collapsed by name in `collapsed`. |
| `ganttScale(tasks, zoom, hoursMode, calendar?)` | A `GanttScale`: `minMs`, `maxMs`, `totalDays`, `pxPerDay`, `timelineW` and `xOf(ms)`, the pixels from the left of the timeline to a moment. `zoom` is a `GanttZoom`, `'day'`, `'week'` or `'month'`. With working hours a day column shows the working time of the day. |
| `ganttDays(minMs, totalDays, pxPerDay, calendar?)` | The day columns as `GanttDay`: `ms`, `x`, `isWeekend` (also true for a day the calendar does not work) and `label`. |
| `ganttCriticalIds(tasks, planned)` | The ids drawn as critical: those the plan marks, or without a plan the tasks that end last or have links, and what they wait on. |
| `ganttAssignments(tasks, hoursMode)` | The tasks' resources as `ResourceAssignment`, for `resourceLoad`. |
| `ganttLinkPath(from, to, type)` | SVG path text of a link between two bars. `from` and `to` are `GanttPoint`: `x1`, `x2` and `y`. |
| `ganttShiftDates(task, deltaDays, hoursMode, calendar?)` | The `{ start, end }` of a task moved by some days. With working hours it keeps the working time the task takes and starts at the next working time. |
| `ganttDuration(task, hoursMode, calendar?)` | The length of a bar in days. |
| `ganttResizeDates(task, edge, deltaDays, hoursMode, calendar?)` | The `{ start, end }` of a task with its `'start'` or `'end'` edge moved by days, or null when nothing changes. The edge falls on a working day in the direction it moves, an edge cannot pass the other, and a milestone or a task with no dates is left alone. |
| `ganttSnapDays(deltaPx, zoom, pxPerDay?)`, `GANTT_SNAP_DAYS` | The whole days a drag of some pixels means: a day, or a week at the month scale. |
| `ganttLinkType(from, to)` | The `LinkType` of a link from an end of one task to an end of another, each `'start'` or `'end'`. |
| `ganttLinkGraph(rows, dependencyField)` | The `{ id, links }` of every data row, for the loop checks of a chart that shows only some rows. Give it to `ganttAddLink` and `ganttLinksLoop`. `ganttModel` takes the same rows as `allRows`, for its links and its plan. |
| `ganttAddLink(tasks, predecessorId, successorId, type?)` | The links a task has with one added, as `{ ok: true, links, value }`, or `{ ok: false, reason: 'loop', path }` or `{ ok: false, reason: 'exists' }`. |
| `ganttRemoveLink(tasks, predecessorId, successorId)` | The `{ links, value }` a task has without that link. |
| `ganttLinksLoop(tasks, taskId, links)` | The first loop that the links written on a task would make, as ids with the first repeated at the end, or null. |
| `ganttProgressAt(start, deltaPx, widthPx)`, `ganttProgressBy(current, by)`, `GANTT_PROGRESS_STEP` | The progress a drag of the handle means, snapped to 5 and kept from 0 to 100, and the progress after a key moves it by some points, or null when it does not change. |
| `ganttKeyAction(event)` | What a key does on a bar: shift, resize, progress, link, open or walk. Shared by the React chart and the element. |
| `ganttItemSpecs(fields, groups)`, `ganttItemRecord(rec, fields)`, `ganttItemChanges(changes, rec, fields)` | The inputs of the task box, the row's values with links and resources as text, and the changes in the form the row keeps them: a list stays a list. |
| `GanttLinkChange` | The type `onChangeLinks` and `cobalt-gantt-link` carry. |
| `GanttAllow` | The type of the `allow` prop of `GanttView`. |
| `GANTT_PX_PER_DAY`, `GANTT_ROW_HEIGHT`, `GANTT_DAY_MS`, `GANTT_PALETTE` | The pixels a day takes at each zoom, the height of a row, the milliseconds in a day and the six colours of the bars. |
| `resolveViewWeekStart(locale, weekStart)`, `safeViewLocale(locale)`, `viewWeekdayNames(locale)`, `viewInitials(name)` | The first day of the week, a locale the browser accepts, the weekday names with Sunday first, and the initials of a name. The three views share them. |

### Repeating events in core

`expandRecurrence(options)` lists the start of each occurrence of a repeating event as wall clock milliseconds, in order. Times are the wall clock a person sees, with no time zone and no daylight saving shifts, so "every day at 09:00" is 09:00 on each day. A number given as a date is taken as wall clock milliseconds.

| Option | Description |
| --- | --- |
| `start` | The first occurrence, a date and time. Its time of day repeats. |
| `rule` | A `RecurrenceRule` or RRULE text. |
| `exceptions` | Occurrences to leave out. A date with no time leaves out every occurrence on that day. An excluded occurrence still counts towards `COUNT`, as in RFC 5545. |
| `from`, `to` | Only occurrences that overlap this stretch. `to` is not included. |
| `durationMinutes` | How long an occurrence lasts. Counts for the overlap with `from`. |
| `limit` | The most occurrences returned. Default 1000. |

`ExpandRecurrenceOptions` is the type of the options. The supported rule is a subset of RFC 5545 RRULE: `FREQ` of `DAILY`, `WEEKLY`, `MONTHLY` or `YEARLY`, with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY` (with a leading number in monthly and yearly rules, as `2TU` or `-1FR`), `BYMONTHDAY` (negative counts from the month's end), `BYMONTH` and `WKST`. `BYSETPOS`, `BYWEEKNO`, `BYYEARDAY`, time frequencies and `RDATE` are not supported. `parseRecurrenceRule(text)` reads an RRULE, with or without the `RRULE:` lead, into a `RecurrenceRule` (`freq`, `interval`, `count`, `until`, `byDay`, `byMonthDay`, `byMonth`, `weekStart`) and throws on a rule with no known `FREQ`. `formatRecurrenceRule(rule)` writes one back. `RecurrenceFrequency` and `RecurrenceDay` are the types of `freq` and of a `byDay` entry. `UNTIL` is included, and a plain date takes in the whole day.

```ts
import { expandRecurrence } from '@cobalt-grid/core';

expandRecurrence({
  start: '2026-12-07T09:00',
  rule: 'FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4',
  exceptions: ['2026-12-09T09:00'],
}); // Mon 7, Mon 14, Wed 16 December at 09:00, as wall clock milliseconds
```

## Workbook

A workbook is an ordered list of sheets. Each sheet has a stable id, a name, columns and its own `GridEngine`. The model lives in `@cobalt-grid/core` and has no DOM. `CobaltWorkbook` in `@cobalt-grid/react` draws it.

### Workbook (core)

`new Workbook(options?: WorkbookOptions)`. `WorkbookOptions`: `sheets?: WorkbookSheetInit[]` (default: one sheet named `Sheet1`), `activeSheetId?: string`. `WorkbookSheetInit`: `id?`, `name?`, `columns?`, `rows?`, `frozenRows?`, `frozenColumns?`. A sheet with no columns gets eight editable text columns, `A` to `H`, and 30 empty rows.

`WorkbookSheet` is read-only: `id`, `name`, `columns`, `engine`, `frozenRows`, `frozenColumns`. Rename and reorder create a new sheet object with the same `id` and the same `engine`, so compare sheets by `id`. Frozen counts are stored with the sheet. `CobaltWorkbook` applies `frozenRows` and `frozenColumns`: see [Frozen rows](#frozen-rows).

| Member | Signature | Notes |
| --- | --- | --- |
| `sheets` | `readonly WorkbookSheet[]` | In tab order. |
| `activeSheetId`, `activeSheet` | `string`, `WorkbookSheet` | |
| `getSheet`, `getSheetByName` | `(id)`, `(name)` | The name match ignores case. |
| `indexOf` | `(id) => number` | `-1` if unknown. |
| `getRevision` | `() => number` | Goes up on every structural change. |
| `validateSheetName` | `(name, ignoreId?) => SheetNameError \| null` | Pass `ignoreId` when renaming a sheet to its own name. |
| `uniqueSheetName` | `(base, ignoreId?) => string` | Cleans the name and adds ` (2)`, ` (3)` as needed. |
| `addSheet` | `(init?, index?) => WorkbookSheet` | Adds at the end by default and makes it active. Throws `WorkbookError` on a refused name. |
| `removeSheet` | `(id)` | Turns references to it into `#REF!`. The active sheet moves to a neighbour. Throws `WorkbookError` with code `last-sheet` for the only sheet. |
| `renameSheet` | `(id, name)` | Rewrites references to the old name in every sheet. Throws `WorkbookError` on a refused name. |
| `duplicateSheet` | `(id, name?) => WorkbookSheet` | Copies columns and rows next to the original and makes the copy active. The default name is `Name (2)`. |
| `moveSheet` | `(id, toIndex)` | Zero based. The index is clamped. |
| `setActiveSheet` | `(id)` | |
| `setFrozen` | `(id, { rows?, columns? })` | |
| `subscribe` | `(listener: (event: WorkbookEvent) => void) => () => void` | Structure changes only. `WorkbookEvent` is `{ type, sheetId? }` with `type` a `WorkbookEventType`: `add`, `remove`, `rename`, `move`, `activate`, `update` or `restore`. A `WorkbookListener` is `(event: WorkbookEvent) => void`. Cell edits go to each sheet's `engine.subscribe`. |
| `serialize` | `() => WorkbookSnapshot` | Plain data. Function properties of columns are dropped. |
| `Workbook.restore` | `(snapshot, options?: WorkbookRestoreOptions) => Workbook` | `WorkbookRestoreOptions` is `{ columns? }`. `columns` maps a sheet id to columns that carry functions. |
| `getCircularCells` | `() => ReadonlySet<string>` | Cells on a loop that spans two or more sheets, as `sheetId\|row\|col` with zero based positions. |
| `dispose` | `()` | Stops listening to the sheet engines. |

Sheet name rules follow Excel. `SheetNameError` is one of `empty`, `too-long` (more than 31 characters, see `MAX_SHEET_NAME_LENGTH`), `invalid-characters` (`\ / ? * [ ] :`), `apostrophe` (starts or ends with `'`) and `duplicate` (ignoring case).

When a sheet's data changes, every sheet whose formulas read it, directly or through another sheet, is refreshed. This runs `invalidateCaches()` on those engines, so it re-runs their filter and sort. `invalidateCaches()` also moves `GridEngine.cacheVersion`. A formula sheet drops its cached results when that number moves, so formulas that read a `valueGetter` refresh.

### Frozen rows

`WorkbookSheetInit.frozenRows` and `workbook.setFrozen(id, { rows })` set how many rows stay at the top of a sheet. `CobaltWorkbook` gives each sheet's grid `frozenRows`, so the first rows stay in view while the rest scroll, as in [Frozen rows and row captions](#frozen-rows-and-row-captions). The rows are ordinary rows of the body: they can be edited, selected and undone, formulas in and about them work, and they keep their place in `A1` references. A sort or filter on the sheet changes which rows are frozen, since they are the first rows shown. The count follows `setFrozen` at once.

`frozenColumns` and `setFrozen(id, { columns })` pin that many leading columns of the sheet to the left when the sheet is shown, as `pinned: 'left'` does. They follow `setFrozen` too. A user can still unpin one with the column menu until the sheet's columns change.

Both counts are written to XLSX as a frozen pane (`ySplit` under the header, `xSplit` for columns), and `workbookFromXlsx` reads them back. A grid you mount yourself on a sheet's engine does not apply them.

### Cross-sheet formulas

A reference names a sheet before a `!`: `Sales!A1`, `'Q1 Sales'!B2:C9`. Quote the name when it has spaces or other punctuation, or when it looks like a cell. Double a quote inside the name. When you type or load a reference to another sheet, row 1 is the first stored row and column `A` is the first column of that sheet, whatever the sort, filters or hidden columns there. This differs from the current sheet, where positions follow the visible grid.

The reference is then bound to the row key and column key of the cell it names, as references within a sheet are. It keeps pointing at that record when rows in the other sheet are inserted, removed, moved or sorted, and when columns move. If the record is deleted, the reference is `#REF!`. The cell shows the position the record has in the stored order now. `serialize`, `duplicateSheet` and the XLSX export write that position as `A1` text. A reference to a sheet that does not exist yet stays text and binds when a sheet takes the name. With `formulaReferences="positional"` on the grid, a reference to another sheet is not bound and counts positions in the other sheet's stored order each time.

A `FormulaSheet` binds references to other sheets once it has a resolver: `setForeignResolver(resolve: ForeignResolver | undefined)`. `ForeignResolver` is `(sheetName: string) => ForeignLayout | undefined`, and `ForeignLayout` is `{ rows, cols, rowIndex, colIndex }`: the rows and columns of the other sheet in data order and maps from keys to positions. `dataLayout()` gives a sheet's own layout, which is what a resolver returns for it. `refreshForeign()` reads the references again, and the workbook calls it when a sheet is added, removed or renamed. `Workbook` sets all of this up. `bindFormulaReferences(text, rows, columns, foreign?)` takes the resolver as an optional fourth argument.

`createWorkbookFormulaProvider(workbook, sheetId, base)` wraps a sheet's `FormulaCellProvider` and adds a `resolveSheet(name)` method that returns a provider for another sheet, or `undefined` for an unknown name. `CobaltWorkbook` does this for every grid through the `extendFormulaProvider` option of `useCobaltGrid`. A cell on a loop across sheets reads as `#CIRC!`.

The formula parser must understand the `Sheet!A1` syntax and call `resolveSheet` for sheet-qualified references to evaluate. Until the parser does, the references are stored, rewritten on rename and delete, exported and imported, but they do not evaluate. `resolveSheet` is the name this adapter codes against, and it lives in one file, `packages/core/src/workbook-provider.ts`.

Text helpers, for your own tooling: `scanReferences(formula)` (returns `SheetReference[]`, each with `start`, `end`, `sheet`, `prefixEnd`, `from` and `to`), `referencedSheetNames(formula)`, `rewriteSheetReferences(formula, fn)` and `quoteSheetName(name)`.

### Workbook XLSX

| Function | Signature | Notes |
| --- | --- | --- |
| `workbookToXlsxBytes` | `(workbook, options?: XlsxWorkbookOptions) => Uint8Array` | Sheets in tab order, with formulas and column formats. |
| `workbookFromXlsx` | `(input: Uint8Array \| ArrayBuffer, { headerRow? }) => Promise<Workbook>` | Keeps sheet order, names and formulas. It reads the file with `formulas: 'text'`, so a formula that has a cached result stays a formula. Column types are inferred from the values: `number`, `boolean`, `date` or `text`. Cell formats, merged cells, widths and the colour rules of a sheet are kept, as [Showing an Excel file with its formatting](#showing-an-excel-file-with-its-formatting) lists. A currency or percent column comes back as `number` with the number format on its cells. |

Formulas in the file count the header row, as in [XLSX](#xlsx). Sheet prefixes are left alone when references are shifted.

### CobaltWorkbook

`CobaltWorkbook` takes `CobaltWorkbookProps`. It shows the active sheet in a `CobaltGrid` and a tab strip below it. Sheets you have opened stay mounted, so each keeps its scroll position, selection, sort and filters. Sheets you have not opened are not mounted.

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `workbook` | `Workbook` | none | A workbook you own. Without it the component makes one from `defaultSheets`. |
| `defaultSheets` | `WorkbookSheetInit[]` | one sheet | Sheets for the component's own workbook. |
| `activeSheetId` | `string` | first sheet | The active sheet. Applied on mount and again when it changes. With `onActiveSheetChange` too, it is controlled. |
| `onActiveSheetChange` | `(sheetId: string) => void` | none | A click, a key, an add, a delete or an import changed the active sheet. |
| `onWorkbookChange` | `(event: WorkbookEvent, workbook: Workbook) => void` | none | Fired for every structure change, whoever caused it. |
| `onImport` | `(workbook: Workbook) => void` | none | A file was read. With your own `workbook`, you decide what to do with the result. |
| `onImportError` | `(error: unknown) => void` | none | The file could not be read. |
| `confirmDelete` | `(sheetName: string) => boolean` | `window.confirm` | Asked before a sheet is deleted. |
| `readOnly` | `boolean` | `false` | No add, rename, delete, duplicate, reorder, import or cell editing. Switching sheets and export still work. |
| `showFileButtons` | `boolean` | `true` | Import and export buttons at the right of the strip. |
| `fileName` | `string` | `workbook` | Name of the exported file without `.xlsx`. |
| `theme`, `height`, `className`, `style`, `localeText` | as `CobaltGrid` | | `height` covers the grids and the strip. |
| `gridProps` | `Partial<CobaltGridProps>` | none | Passed to every sheet's grid. |
| `apiRef` | `MutableRefObject<CobaltWorkbookApi \| null>` | none | `{ workbook, exportXlsx(), importXlsx(bytes) }`. |

Tab actions:

| Action | Mouse | Keyboard |
| --- | --- | --- |
| Switch | Click a tab | Left and Right arrows, Home and End on a tab. Ctrl+PageUp and Ctrl+PageDown anywhere in the workbook, including inside the grid. |
| Add | The plus button | Tab to the plus button and press Enter. |
| Rename | Double-click a tab | F2. Enter keeps the name, Escape cancels. A refused name stays in the editor with a message. |
| Menu | Right-click a tab | The Menu key, or Shift+F10, on a tab. Arrow keys move, Enter runs, Escape closes. |
| Reorder | Drag a tab | Use Move left and Move right in the menu. |

The menu holds Rename, Duplicate, Delete, Move left and Move right. The strip scrolls sideways when the tabs do not fit, and the active tab is scrolled into view. The roles are `tablist`, `tab` and `tabpanel`. Hidden sheets are marked `aria-hidden` and `inert`.

`CobaltGrid` and `useCobaltGrid` gained three options for this: `engine` (use an engine you own, and leave its lifetime to you), `formulaSheet` and `extendFormulaProvider`. Each workbook sheet has a `formulas` property, a `StableFormulaSheet` that holds its formulas bound to row and column keys. `CobaltWorkbook` hands it to the grid as `formulaSheet`, and the grid then uses it and its `FormulaEngine` instead of making its own. Sheets bind their formulas when they are made and when rows are added, whether or not a grid shows them. `serialize`, `duplicateSheet` and `workbookToXlsxBytes` write plain `A1` text in data order.

## The custom element

`<cobalt-grid>` is a Shadow DOM element for pages that are not React. It draws the same kind of grid as `CobaltGrid`, with the same renderer, `@cobalt-grid/dom`, on top of `GridEngine`. Importing `@cobalt-grid/web-components` registers it.

What it has:

- Row virtualisation. Row elements are recycled, so the DOM stays small for any row count. Past 10,000,000 px of total height the scroll bar is scaled onto the full height, as in the React grid.
- Column virtualisation, with columns pinned left and right.
- A column menu with sort, pin, hide, autosize and a filter panel, plus a columns panel to show or hide columns.
- Condition filters and set filters in the column menu, and an optional floating filter row.
- Pagination controls.
- Range selection with the mouse and the keyboard, and copy as text and HTML.
- Column resize by dragging the edge of a header, and double-click to autosize.
- In-cell editing, formulas (strings starting with `=`), basic row grouping and tree toggles, and CSV, XLSX and PDF export buttons. Select columns with `options` edit in a select, date columns in a date input, and boolean cells draw a checkbox. A number typed into a percent column is a percentage: 12.5 stores 0.125, and the editor opens on 12.5%.
- Column validators. They run when rows load and after an edit. An invalid cell has the `invalid` class and `aria-invalid`, and the message shows as its tooltip. A warning shows the tooltip only.
- Right to left. The element follows its `dir` attribute, or the direction it inherits, and mirrors the layout, pinned columns, scrolling, arrow keys, resize and menus.
- Seven themes, the same variables as the React grid, and `localeText`.
- ARIA grid semantics that match the React grid.
- Built-in cells for `badge`, `progress`, `rating`, `sparkline` and `select` columns, `cellStyle`, `tooltip` and `flashOnChange`, and custom cells through `renderCell` or `mountCell`. See [Cell renderers](#cell-renderers).
- Cell spans (`colSpan`, `rowSpan`) and `autoMergeColumns`, pinned top and bottom rows, and master-detail rows.
- Column group bands (`groupHeader`) that collapse, column reorder by dragging a header, and the group panel with a sticky group label.
- Keyboard movement in the header rows, skeleton rows for server-side blocks that have not arrived, and a `serverSide` property.

What it does not have is listed in [Not in the element](#not-in-the-element). See also [Getting started](GETTING_STARTED.md#the-custom-element) and [Theming](THEMING.md#the-custom-element).

### Attributes

| Attribute | Type | Description |
| --- | --- | --- |
| `theme` | `'obsidian' \| 'auto' \| 'alpine' \| 'midnight' \| 'paper' \| 'liquid-glass' \| 'compact-terminal' \| 'high-contrast'` | Colour theme. Obsidian when absent. The same seven as the React grid. `auto` is alpine in a light system and obsidian in a dark one. |
| `height` | CSS length | Applied directly as the CSS height, so include a unit: `"380px"`. Default `380px`. A bare number such as `"420"` is not a valid CSS height and is ignored. |
| `quick-search` | string | Search text. |
| `pagination` | boolean attribute | Enables paging and shows the page controls. |
| `page-size` | number | Page size, default 50. Used with `pagination`. |
| `editable` | boolean attribute | Makes every cell editable. Also sets `editable` on columns created from a table or from `src`. |
| `locale`, `currency` | string | As the grid options of the same name. `locale` also sets the number format of the counts in the status bar and the pager. |
| `dir` | `'ltr' \| 'rtl' \| 'auto'` | Direction. `auto`, or no attribute, follows the direction the element inherits, and changes when an ancestor's `dir` changes. |
| `floating-filters` | boolean attribute | Shows a row of filter inputs under the header. Text accepts `=exact`, `!not containing`, `^prefix` and `suffix$`. Numbers and dates accept `>5`, `>=5`, `<5`, `<=5`, `=5`, `!=5` and `5..10`. Columns with `options` get a select. In a percent column the numbers are percentages, as in the React grid: `>10` and `>10%` both filter on a stored 0.1, and the column menu's boxes take the same text. |
| `group-panel` | boolean attribute | Shows the strip above the grid where a header is dropped to group by that column. Each grouped column is a chip with a button to remove it. The column menu also gets a Group by item. |
| `zoom` | number | How large the sheet is drawn, from `0.5` to `2`. Default `1`. |
| `nonce` | string | The nonce for the `<style>` element the element adds in a browser without constructable style sheets. Browsers that have them need no nonce. See [Content security policy and CSS layers](#content-security-policy-and-css-layers). |
| `zoom-control` | boolean | Lets the user zoom, with Ctrl and the mouse wheel over the sheet, and with a slider in the status bar. |
| `undo-column-changes` | boolean attribute | Records resizing, moving, pinning, hiding and showing columns as undo steps. See [Header and column features](#header-and-column-features). |
| `highlight-hovered-column` | boolean attribute | Tints the header and the cells of the column under the pointer. The colour is `--cg-col-hover`. |
| `auto-height` | boolean attribute | Sizes rows to fit every column that sets `wrapText: true`, as the grid option `autoHeight` does. A column's own `autoHeight` overrides it. |
| `user-columns` | boolean attribute | Adds Add column, Duplicate column and Remove column to the column menu. |
| `column-resize-mode` | `'live' \| 'onRelease'` | `'onRelease'` draws a guide line that follows the pointer while a column is resized, kept inside `minWidth` and `maxWidth`, and sets the width on release. Default `'live'`. |
| `column-events` | boolean attribute | Loads the code behind `cobalt-column-renamed`, `cobalt-columns-edited` and `cobalt-column-drag-outside` for a grid that has no other reason to, so changes made from code send them too. |
| `row-height` | number | Row height in px. Defaults to 28 for `compact-terminal` and 36 otherwise. |
| `row-selection` | boolean attribute | Draws a checkbox column with a header checkbox. Space on the active row ticks it, and Shift with a checkbox or Space ticks the rows between. The ticked rows are `selectedRowIds`. |
| `context-menu` | boolean attribute | Replaces the browser's menu on a cell with the grid's context menu: copy, copy with headers, cut, paste, clear cells, insert row above and below, delete rows and the exports. The Menu key and Shift+F10 open it on the active cell. Setting `contextMenuItems` turns it on as well. |
| `formula-bar` | boolean attribute | Shows a formula bar under the toolbar. It has the address of the active cell and its raw value, with a percent column as a percentage. Enter stores it, Escape puts the cell value back. |
| `export-menu` | boolean attribute | Replaces the CSV, XLSX and PDF buttons with one Export menu: XLSX, CSV, JSON, PDF and Copy as Markdown table. |
| `undo-buttons` | boolean attribute | Adds Undo and Redo buttons to the toolbar. Undo and redo work from the keyboard and from `undo()` and `redo()` without it. |
| `live-updates-control` | boolean attribute | Adds a Pause live updates button to the toolbar. See [Pausing live updates](#pausing-live-updates). |
| `no-fill-handle` | boolean attribute | Turns off the fill handle, Ctrl+D and the Fill entries of the context menu. All are present only for a grid that can be edited. |
| `pull-to-refresh` | boolean attribute | Turns on pull to refresh by touch, with no function: `cobalt-refresh` fires. With `context-menu`, the cell menu has a Refresh entry that runs `onRefresh` and fires the same event, for a click in place of a pull. See [Touch and pen in the element](#touch-and-pen-in-the-element). |
| `src` | URL | Fetches JSON and loads it. Either an array of objects or `{ columns, rows }`. For an array, columns are created from the first object's keys with capitalised titles. A failure raises `cobalt-load-error` and shows a message. |
| `aria-label` | string | The accessible name of the grid. The element puts it on the grid inside its shadow root, since a name on the element itself does not reach it. The Angular and Solid wrappers take it as the `ariaLabel` prop, and the others pass the attribute on. |
| `aria-labelledby` | string | One or more ids of elements in the page whose text names the grid. An id in the page cannot be reached from inside the shadow root, so the element reads the text of those elements, joined by spaces, and sets it as the grid's `aria-label`. It wins over `aria-label` while the named elements have text. The name follows a change to their text, and to the attribute. An id that is not in the page yet is picked up when it arrives. The Angular and Solid wrappers take it as the `ariaLabelledby` prop. |
| `hide-header` | boolean attribute | Omits the header row (and floating filter row) while keeping layout height, ARIA row counts and keyboard navigation accurate. |
| `read-only` | boolean attribute | No cell can be changed. It sets the engine's read-only switch: no editor opens, and typing, paste, cut, clear, fill and the in-place edits do nothing. Removing the attribute allows editing again. |
| `track-data-mutations` | boolean attribute | Hands out each row's `data` as a Proxy, so a write to it, such as `row.data.price = 5`, refreshes the row. It applies to the rows the grid holds and to later ones, and removing the attribute stops it. See [Changing data in place](#changing-data-in-place). |
| `row-resize` | boolean attribute | Users drag the bottom edge of a row to set its height, between 16 and 800 px. Two clicks on the edge set the height back. The element raises `cobalt-row-resized`. |

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `columns` | `ColumnDef[]` | Get or set. |
| `rows` | set: `Array<T \| GridRow<T>>`, get: `GridRow<T>[]` | Setting wraps plain objects. Getting returns the stored rows. |
| `zoom` | `number` | Get or set the zoom, from `0.5` to `2`. |
| `serverSide` | `ServerDataSource<T> \| null` | Get or set. The element asks the source for blocks of rows as the user scrolls and draws skeleton bars for rows that have not arrived. Set it before or after the element is in the page, and set it again to replace it. `null` goes back to `rows`. Sort, filter and search go to the source, as in the React grid. |
| `renderDetailRow` | `(row: GridRow<T>, el: HTMLElement) => string \| Node \| null \| void \| (() => void)` | Get or set. Draws the panel of an expanded master-detail row into `el`. It may return text or a node to place there, or a function that cleans up when the panel is recycled. Setting it turns master-detail on, and a toggle appears in the first column. Without it, `masterDetail` alone shows the row as JSON. |
| `cellRenderer` | `(params: CellRendererParams<T>) => string \| Node \| null \| undefined` | Get or set. Draws every cell that has no `renderCell` or `mountCell` of its own, as the React grid's `renderCell` does. It returns text, a node to place, or `null` for an empty cell. `undefined` shows the cell's text. It runs again each time the cell is drawn, and also for totals rows, so keep it quick. Group rows are not drawn by it. Setting it or taking it away draws the cells again. |
| `masterDetail` | `Partial<MasterDetailConfig<T>>` | Get or set. `enabled`, `detailHeight` (default 220) and `isRowMaster`, as the React grid's `masterDetail`. |
| `autoMergeColumns` | `string[]` | Get or set. Column keys whose equal, vertically neighbouring cells draw as one tall cell. Empty cells and group rows never merge. |
| `gridEngine` | `GridEngine<T>` | Read-only access to the engine, for anything the element does not expose. |
| `engine` | `GridEngine<T> \| null` | Get or set. The engine the grid shows. Set an engine you made, such as the `engine` of `createTransposedView`, before or after the element is in the page. `null` or `undefined` goes back to the engine the element made. See [An engine you made, in the element](#an-engine-you-made-in-the-element). |
| `selectedRowIds` | `Set<RowId>` | Get or set the keys of the rows ticked with `row-selection`. Set it from any iterable of keys. |
| `contextMenuItems` | `(params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[]` | Replaces the cell context menu. It gets the cell (`row`, `column`, `rowIndex`, `colIndex` and the `element`) and the default entries, and returns the whole list. An entry is `{ label, onSelect, shortcut?, checked?, disabled?, danger?, items? }` or `{ kind: 'separator' }`. `danger` draws the entry in the danger colour. Entries with `items` show those as an indented group under the label. |
| `swipeActions` | `SwipeActions<T>` | Buttons a row shows when a finger or pen swipes it sideways. See [Touch and pen in the element](#touch-and-pen-in-the-element). |
| `onRefresh` | `() => void \| Promise<unknown>` | Called when a finger pulls the grid down at the top and lets go. See [Touch and pen in the element](#touch-and-pen-in-the-element). |
| `canUndo`, `canRedo` | `boolean` | Whether there is a step to undo or redo. |
| `onBeforeExport`, `onAfterExport` | `(event: ElementExportEvent) => boolean \| void`, `(event: ElementExportEvent) => void` | Get or set. They run around `exportAs`, `print`, and the CSV button, the export buttons and the export menu. `event` is `{ format, filename, options, rowCount, columnCount }`, with the count after `skipRow`. `onBeforeExport` returning `false` writes nothing. The methods that return text or bytes (`exportCSV` and the rest) do not run them. |
| `fileImport` | `boolean \| GridImportOptions` | Get or set. Turns on dropping a file on the element: it is imported with the options, and a notice says how many rows were added. The element has the class `cg-file-over` while a file is over it. |
| `hideHeader` | `boolean` | Get or set whether the header row is hidden (mirrors the `hide-header` attribute). |
| `columnDragImage` | `(params: { column: ColumnDef<T> }) => HTMLElement \| string \| null \| undefined` | The picture shown under the pointer while a header is dragged, in place of the browser's. Text is drawn in a small label, an element is used as it is and need not be in the page, and `null` keeps the browser's picture. Mouse and pen only. Set it just after the element is added, or before. |
| `localeText` | `Partial<LocaleText> \| undefined` | Overrides for the element's text. It takes the same keys as the React grid, so a pack such as the German one can be assigned as it is. A pack's lazy half is loaded when it is assigned and put under the pack's own strings, so the element shows all of the pack once it arrives. The element does not take a language code. Import the pack and assign it. Keys the element does not use are ignored. It uses the search, filter, column menu, pager, announcement (including the edit, undo, selection and refused change messages), `loading`, `retry`, `loadError` and export keys, and the keys of the editing tools: `undo`, `redo`, `export`, `exportJson`, `copyMarkdown`, `min`, `max`, `copy`, `copyWithHeaders`, `cut`, `paste`, `clearCells`, `insertRowAbove`, `insertRowBelow`, `deleteRows`, `selectAllRows`, `selectRow`, `formulaPlaceholder`, `formulaLabel`, `clipboardFailed`, `noticeDismiss`, `pasteNotice` and `undoDropped`. `exportJson` reads `JSON` in the element. The export buttons read `exportCsv`, `exportXlsx` and `exportPdf`, which default to `CSV`, `XLSX` and `PDF` in the element, not the longer text the React grid shows. A column made from an untitled table header reads `defaultColumnTitle`, which is `Col {n}` and is used by the element only. See [localeText keys](#localetext-keys). |
| `localeText` | `Partial<LocaleText> \| undefined` | Overrides for the element's text. It takes the same keys as the React grid, so a pack such as the German one can be assigned as it is. A pack's lazy half is loaded when it is assigned and put under the pack's own strings, so the element shows all of the pack once it arrives. The element does not take a language code. Import the pack and assign it. Keys the element does not use are ignored. It uses the search, filter, column menu, pager, announcement (including the edit, undo, selection and refused change messages), `loading`, `retry`, `loadError` and export keys, and the keys of the editing tools: `undo`, `redo`, `export`, `exportJson`, `copyMarkdown`, `min`, `max`, `copy`, `copyWithHeaders`, `cut`, `paste`, `clearCells`, `insertRowAbove`, `insertRowBelow`, `deleteRows`, `selectAllRows`, `selectRow`, `formulaPlaceholder`, `formulaLabel`, `clipboardFailed`, `noticeDismiss`, `pasteNotice`, `undoDropped`, `importDone`, `importSkipped`, `importFailed` and `importCancelled`. `exportJson` reads `JSON` in the element. The export buttons read `exportCsv`, `exportXlsx` and `exportPdf`, which default to `CSV`, `XLSX` and `PDF` in the element, not the longer text the React grid shows. A column made from an untitled table header reads `defaultColumnTitle`, which is `Col {n}` and is used by the element only. See [localeText keys](#localetext-keys). |
| `readOnly` | `boolean` | Get or set whether no cell can be changed (mirrors the `read-only` attribute). |
| `audit` | `AuditGovernanceManager \| null` | The log of what the user did: edits, formula edits, paste, fill, clear, undo, redo and row adds, removes and moves, as for the React grid's `api.audit`. Each entry has the cells with their old and new values. `getLog()` returns copies. It follows `replaceRowId`. It is `null` until the editing code has loaded, which happens just after the first draw of a grid that can be edited or that has `chat` set. A chat step waits for it, so every step is in the log. |

### Methods

| Method | Returns | Description |
| --- | --- | --- |
| `setQuickSearch(query)` | `void` | Sets the search and fires `cobalt-filter-change`. |
| `exportCSV(options?)` | `string` | Formatted CSV of the processed rows and visible columns. `options` is `CsvExportOptions` plus `skipRow` and `processCell`. |
| `exportJSON(options?)` | `string` | JSON of the same. `options` is `JsonExportOptions` plus `skipRow` and `processCell`. |
| `exportXLSX(options?)` | `Promise<Uint8Array>` | Workbook with a sheet named `CobaltGrid`. `options` is `XlsxExportOptions` plus `skipRow` and `processCell`, so `sheetName`, `freezeHeader`, `groupOutline`, `hyperlinks`, `images`, `merges` and the rest are open to the element. |
| `exportPDF(options?)` | `Promise<Uint8Array>` | PDF titled `Cobalt Grid Report`, on the page size of the locale. `options` is `PdfExportOptions` plus `skipRow` and `processCell`. |
| `exportJSONL(options?)` | `Promise<string>` | JSON Lines: one record on each line, as the core writer `exportToJSONL` writes them. `options` is the shaping options of [Choosing what an export writes](#choosing-what-an-export-writes). |
| `exportArrow(options?)` | `Promise<Uint8Array>` | An Arrow file. `options` is `ArrowExportOptions` plus the shaping options. |
| `exportParquet(options?)` | `Promise<Uint8Array>` | A Parquet file. `options` is `ParquetExportOptions` plus the shaping options. |
| `exportXML2003(options?)` | `Promise<string>` | Excel XML, the "XML Spreadsheet 2003" format, with a sheet named `CobaltGrid`. `options` is `ExcelXmlOptions` plus the shaping options. |
| `exportInBackground(options)` | `Promise<BackgroundExportResult>` | Writes `options.format` (`csv`, `json`, `jsonl`, `xlsx`, `pdf`, `arrow` or `parquet`) in chunks, or on a worker, so the page keeps moving. `options` is `BackgroundExportOptions` (`format`, `writer`, `worker`, `chunkSize`, `signal`, `onProgress`) plus the shaping options. Nothing is downloaded. |
| `exportAs(format, options?)` | `Promise<void>` | Writes the file and downloads it, as the export buttons do. `format` is `csv`, `json`, `jsonl`, `xlsx`, `xml2003`, `arrow`, `parquet` or `pdf`. `options` is the shaping options plus `filename` (without the extension, default `cobalt-grid`) and the writer options of the format, typed as `ElementExportOptions`. For `xlsx` these include `table`, `pageSetup`, `protect`, `detailRows`, `images`, `hyperlinks`, `groupHeaders`, `columnOutline`, `freezeColumns`, `prependRows` and `appendRows`, and `mergeCells` and `notes`, which write the element's `cellMerges` and `cellNotes`. For `pdf` the `pdf` object holds the layout options and wins over the same names beside it. On a server-side grid with `rows: 'all'`, `allFromServer: true` fetches every row for the sort, filters and search from the data source before writing, with `maxRows` to stop short (a notice says so), `signal` to stop the fetch (no file is written) and `onProgress({ loaded, total? })`. `onBeforeExport` is asked before the fetch, with the rows loaded so far. Runs `onBeforeExport` and `onAfterExport` and raises `cobalt-export`. |
| `print(options?)` | `Promise<void>` | Opens the browser's print dialog for the rows and columns the shaping options choose, as a plain table in a hidden frame. It writes no file and does not change the page. `options.title` is the heading, default `Grid export`. Runs the export hooks with the format `print`. |
| `importFile(file, options?)` | `Promise<GridImportResult>` | Reads a CSV, TSV, JSON, XLSX, XLS or XLSB file into the rows, in one undo step when the grid can be edited. See [Importing a file](#importing-a-file-into-the-element). |

| `hydrateFromHtmlTable(table)` | `void` | Builds columns and rows from a `<table>`. |
| `loadFromUrl(url)` | `Promise<boolean>` | The code behind `src`. Resolves `false` on failure, and raises `cobalt-load-error`. |
| `copySelection(includeHeaders = false)` | `string` | The last selected range as tab-separated text, with formulas evaluated. Empty when nothing is selected. Unlike Copy, it does not put a quote in front of text that looks like a formula. |
| `scrollToRow(rowIndex)` | `void` | Scrolls so the row at this index in the visible rows is at the top. Works in scaled mode. |
| `scrollToCell(rowIndex, colIndex)` | `void` | Scrolls the least distance that brings the cell into view. |
| `autosizeColumns(colKeys?)` | `void` | Sizes the given columns, or every visible column, to their content. |
| `undo()` | `void` | Reverses the last edit, paste, cut, clear, fill, or row add, remove or move. A cell someone else changed since is left alone and reported through `engine.rejectChange`. Up to 100 steps are kept. |
| `redo()` | `void` | Does the last undone step again. |
| `openColumnMenu(colKey)` | `void` | Opens the column menu for a visible column. |
| `closeMenu()` | `void` | Closes the column menu or the columns panel. |
| `getCellAtPoint(clientX, clientY)` | `CellLocation \| null` | The cell of the body under a point of the page: `{ rowId, colKey, rowIndex, colIndex }`. It is `null` over the header, the pinned rows and anything that is not a cell. The first call can answer `null` while the code that works it out loads. |
| `getCellRect(cell)` | `DOMRect \| null` | The box of a cell on the page. `cell` is `{ colKey, rowId }` or `{ colKey, rowIndex }`. It is `null` when the cell is not in the grid. The first call can answer `null` while the code that works it out loads. |

The options you pass override these defaults. `skipRow` runs before formulas are written as A1 text, so the references fit the rows in the file. `processCell` runs after, and sees a formula cell as its A1 text.

#### Choosing what an export writes

Every export method and `print` take two more options.

- `rows`: `'all'` (the default) is every row that passes the filters, in sort order. `'page'` is the rows now on show, which is the current page when `pagination` is on. `'selected'` is the rows ticked with `row-selection`.
- `columns`: keys of the columns to write, in that order. Hidden columns may be named. The default is the visible columns. A key that is not a column is ignored, and a column with `exportable: false` is never written.

`skipRow` runs on the rows chosen. `exportAs` and `print` also take `ElementExportEvent` hooks, set as the properties `onBeforeExport` and `onAfterExport`. The lines of code that write JSON Lines, Arrow, Parquet, Excel XML, a background file, a printed table and an import are one lazy part. It downloads the first time one of those methods, `onBeforeExport`, `fileImport` or an export button needs it.

```ts
const grid = document.querySelector('cobalt-grid');
grid.onBeforeExport = ({ format, rowCount }) => rowCount > 0 || format === 'print';
await grid.exportAs('parquet', { rows: 'selected', columns: ['name', 'qty'], filename: 'picked' });
```

#### Importing a file into the element

`importFile(file, options?)` takes the same options as `api.importFile` of the React grid (`GridImportOptions`): `name`, `format`, `mode` (`'append'` or `'replace'`), `sheet`, `headerRow`, `delimiter`, `readers`, `mapRecord`, `validate`, `invalid` and `onBeforeImport`. The format comes from the file name, then from the first bytes. Header names match a column's `key` or `title`, ignoring case. Records are read as the column's type and checked by the column validators. The rows are added with `engine.applyTransaction`, so they show in `cobalt-rows-changed` with the source `import`, and with `editable` or another editing attribute they are one undo step. A grid with server-side rows, or that is read only, rejects. The result is also the detail of `cobalt-import`. With `fileImport` set, a dropped file goes through the same code, and the locale keys `importDone`, `importSkipped`, `importFailed` and `importCancelled` make the notice.

```ts
grid.fileImport = { mode: 'replace', invalid: 'skip' };
grid.addEventListener('cobalt-import', (e) => console.log(e.detail.imported, e.detail.warnings));
const result = await grid.importFile(file, { sheet: 'Q3' });
```

### Events

All events bubble and are composed, so they cross the shadow boundary. Events that report state are raised by comparing the state before and after each render, so they fire whether the change came from the user, from the element's methods or from `gridEngine`. None fires for the first render.

| Event | `detail` | Fired when |
| --- | --- | --- |
| `cobalt-sort-change` | `{ sortModel }` | The sort model changes: a header click, the column menu or the engine. |
| `cobalt-filter-change` | `{ quickSearch, filters }` | `setQuickSearch` runs, including from the search box, or the column filters change. |
| `cobalt-page-change` | `{ pageIndex, pageSize, pageCount }` | The page or the page size changes. |
| `cobalt-selection-change` | `{ activeCell, ranges }` | The active cell or the selected ranges change. `ranges` is `CellRange[]`. |
| `cobalt-column-change` | `{ change, colKey? }` | `change` is `'width'`, `'pin'`, `'visibility'` or `'order'`. `colKey` names the first column that changed, when there is one. |
| `cobalt-row-click` | `{ rowId, row, rowIndex }` | A row is clicked. `row` is the record. A press that becomes a drag sends no click. |
| `cobalt-row-dblclick` | `{ rowId, row, rowIndex }` | A row is double-clicked. |
| `cobalt-cell-click` | `{ rowId, rowIndex, colKey, colIndex, value }` | A cell is clicked. The indexes are positions in the visible rows and columns. |
| `cobalt-cell-edit` | `{ rowId, colKey, value }` | An edit is committed. |
| `cobalt-copy` | `{ text, rows, columns }` | The user copies the selected range. |
| `cobalt-cut` | `{ text, rows, columns }` | The user cuts the selected range. The cells are cleared, as one step that can be undone. |
| `cobalt-paste` | `{ applied, skipped, unparsed }` | The user pastes. `skipped` counts cells past the last row or column, cells that cannot be edited and cells in group or detail rows. `unparsed` counts cells in a number or date column whose text could not be read, which are kept as text. When either is above 0, a short notice says so, and it clears itself after 8 seconds. |
| `cobalt-cells-changed` | `{ changes, source }` | Cells changed through the grid. `changes` is a `CellMutation[]` with `rowId`, `colKey`, `before` and `after`. `source` is a `CellChangeSource`: `'edit'`, `'toggle'` (a box in a boolean cell), `'formulaBar'`, `'paste'`, `'cut'`, `'clear'`, `'fill'`, `'undo'` or `'redo'`. An edit raises `cobalt-cell-edit` as well. |
| `cobalt-row-selection-change` | `{ selectedRowIds }` | The ticked rows change, from a checkbox, a key, the `selectedRowIds` property or the engine. |
| `cobalt-scroll` | `{ scrollTop, scrollLeft }` | The grid scrolls. Throttle it in your handler if you do heavy work. |
| `cobalt-column-filter-change` | `{ colKey, filter }` | The filter of one column is set, changed or cleared. `filter` is `null` once cleared. `cobalt-filter-change` still fires with the whole list. |
| `cobalt-group-open` | `{ groupKey, level }` | A group or tree node is opened, including by `expandToLevel`. `groupKey` is the group key or the row id of a tree node. `level` is its depth, `0` for the outermost. |
| `cobalt-group-close` | `{ groupKey, level }` | A group is closed. |
| `cobalt-menu-open` | `{ menu, colKey? }` | The column menu (`menu: 'column'`), the columns panel (`'columns'`), the cell context menu (`'context'`, with `rowIndex` and `colIndex`) or the export menu (`'export'`) opens. |
| `cobalt-menu-close` | `{}` | A menu closes. |
| `cobalt-filter-opened` | `{ colKey }` or `{ ui: 'sideBar' }` | The filter box of a column opens. It is part of the column menu, so this comes with `cobalt-menu-open`. The filters panel of the side bar sends `{ ui: 'sideBar' }`, with no `colKey`. It is the element's `onFilterOpened`. |
| `cobalt-filter-closed` | `{ colKey }` | The filter box closes, with its menu. It is the element's `onFilterClosed`. |
| `cobalt-rows-moved` | `{ rowIds, targetRowId, position }` | Rows are moved inside the grid by a drag or the keyboard (`rowOptions.enableRowDrag`, `enableRowActions`). `position` is `'before'`, `'after'` or `'inside'`. |
| `cobalt-rows-drag-end` | `{ rows, dropEffect }` | A drag of rows ends and no grid took them. `dropEffect` is `'none'`, `'copy'`, `'move'` or `'link'`. |
| `cobalt-saved-filters-change` | `{ list }` | A saved filter is saved or deleted in the bar of `rowOptions.savedFilters`. |
| `cobalt-column-renamed` | `{ colKey, title, previousTitle }` | A column's title changed through the header, the menu or `setColumnTitle`. `title` is the column's own title when a name was cleared. A new title in `columns` is not reported. |
| `cobalt-columns-edited` | `{ kind, colKey, copyOf? }` | A column was added, duplicated or removed. `kind` is `'added'`, `'duplicated'` or `'removed'`, and `copyOf` is the source of a duplicate. It follows the menu and `addColumn`, `duplicateColumn` and `removeColumn`. |
| `cobalt-column-drag-outside` | `{ colKey, clientX, clientY }` | A header is dropped outside the grid. Mouse and pen only. |
| `cobalt-pinned-area-change` | `{ side, width, collapsed }` | The user, `setPinnedArea` or a handle changes the width of a pinned area or collapses it. `width` is `null` while it is left to `pinnedMaxWidth`. It needs `pinnedMaxWidth`, `resizable-pinned-areas` or a call to `setPinnedArea`. |
| `cobalt-gantt-shift` | `{ rowId, start, end? }` | The user moves a task in the Gantt view, by its bar or its arrow keys. The dates are `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with working hours or a time of day. `end` is left out for a task that had no end, and a milestone ends where it starts. The chart does not change the rows: update them, and it draws again. |
| `cobalt-gantt-resize` | `{ rowId, edge, start, end }` | The user changes the start or the end of a task in the Gantt view, by an edge of its bar or with Alt, Shift and an arrow. `edge` is `'start'` or `'end'`. The dates are as in `cobalt-gantt-shift`. |
| `cobalt-gantt-progress` | `{ rowId, progress }` | The user sets the progress of a task in the Gantt view, in percent from 0 to 100, by the handle on its bar, in steps of 5, or with Alt and Up or Down Arrow, in steps of 10. The chart does not change the rows. |
| `cobalt-gantt-link` | `{ rowId, action, predecessorId, type, links, value }` | The user adds a link to a task in the Gantt view, or removes one. `rowId` is the task that waits. `links` are all its links now and `value` is the same as dependency text. |
| `cobalt-gantt-schedule` | `{ changes }` | The user presses Apply schedule. `changes` is a `ScheduleChange[]`: the tasks whose planned dates differ from the rows. |
| `cobalt-row-resized` | `{ rowId, height }` | The user sets the height of a row with `row-resize`, or sets it back with two clicks on its edge. `height` is `null` when it is set back. |
| `cobalt-refresh` | `{ waitUntil(promise) }` | A pull to refresh is released. See [Touch and pen in the element](#touch-and-pen-in-the-element). |
| `cobalt-swipe-action` | `{ key, rowId, row, rowIndex }` | A swipe action button is pressed. |
| `cobalt-rows-changed` | `{ source, added, removed, moved, replaced }` | Rows are added, removed, moved or re-keyed through the engine, for example `el.gridEngine.addRow(...)`. The detail has the shape of `RowsChangedEvent`. See [Row keys and row events](#row-keys-and-row-events). |
| `cobalt-export` | `{ format, content }` for the text formats (CSV, JSON, JSON Lines and Excel XML), `{ format, byteLength }` for the binary ones | An export button or an entry of the export menu is used, or `exportAs` finishes. |
| `cobalt-import` | `GridImportResult`: `{ fileName, sheet?, imported, skipped, warnings, rows, cancelled }` | An import from `importFile` or a dropped file ends, also when it adds nothing. |
| `cobalt-load` | `{ url, rowCount }` | Rows from `src` or `loadFromUrl` are in the grid. |
| `cobalt-zoom-change` | `{ zoom }` | The zoom changes, from the user or the `zoom` property. Setting the `zoom` attribute does not raise it. |
| `cobalt-load-error` | `{ url, error, message }` | A load failed, or inline JSON did not parse (`url` is `null`). Rows already shown stay. The error is also on `el.loadError`. |

### Header and column features

These features load as their own download the first time a grid uses one, so a plain grid does not carry them. The grid asks for the code when it has an attribute above, a `renameable`, `copyButton`, `longText`, `headerCheckAll`, `autoHeight` or `responsive` column, a `headerTooltipRenderer`, a `columnDragImage`, or text in the search box. `column-events` asks for it by itself.

- **Renaming.** A column with `renameable: true` turns its title into a box on a double click, and its menu gets Rename column. Enter or leaving the box saves, Escape cancels, and empty text goes back to the column's own title. The new title is sent as `cobalt-column-renamed`. `setColumnTitle` on the engine does the same from code.
- **Adding, duplicating and removing columns.** With `user-columns` the column menu gets the three entries. The engine functions `addColumn`, `duplicateColumn` and `removeColumn` work on `gridEngine`. Each is one undo step, and `el.undo()` takes it back. `cobalt-columns-edited` reports them.
- **Undoing column changes.** With `undo-column-changes`, a resize, a move, a pin and a hide are steps of the same history as cell edits, so `undo()` and Ctrl+Z put the layout back. Width changes of one column less than a second apart are one step.
- **Header options.** `headerStyle`, `headerClass`, `headerTooltip` and `headerSummary` on a column work as in the React grid, since the shared header draws them. `headerCheckAll` on an editable `boolean` column draws a box that sets every editable cell of the filtered rows as one undo step, with the source `'toggle'` in `cobalt-cells-changed`. `headerTooltipRenderer({ column, text, context })` returns text or a node for a tooltip drawn in place of the browser's.
- **Cell buttons.** `copyButton` draws a button in each cell that copies the cell as plain text. `longText` draws a button that opens a pop-up with the whole text, wrapped and selectable. Escape and a click outside close it.
- **Dragging headers.** `columnDragImage` sets the picture under the pointer. `cobalt-column-drag-outside` reports a drop outside the grid.
- **Resizing.** `column-resize-mode="onRelease"` draws a guide line and sets the width on release.
- **Hover.** `highlight-hovered-column` marks the column under the pointer with the class `cg-col-hover`.
- **Responsive columns.** A column with `responsive` gives way to the grid's own width: `minWidth` leaves it out while the grid is narrower, and `priority` leaves columns out, highest number first, until the rest fit. A pipeline hook leaves them out, so the hidden columns and the saved layout are not touched. Columns without `hide` are shown as a list under their row, in the detail row, and master-detail turns on for it unless the app has it on. A `renderDetailRow` of the app draws below that list. The grid is measured as it resizes.
- **Automatic row height.** A column with `autoHeight: true`, or `wrapText: true` with `auto-height`, sizes its rows to the wrapped text. The rows in view are measured after each draw, the heights go to the engine, and the scroll position is held so the rows you are looking at do not move. It works for client and server-side rows. `engine.setRowHeightResolver` is used, so a grid that sets its own resolver is left alone.
- **Clear buttons.** The search box, the condition box and the value search box of the filter menu get a small button that empties them. The floating filter box has had one already.
- **Finding a cell.** `getCellAtPoint` and `getCellRect` work from the layout, with no read of the page, so they are cheap to call on every pointer move.

### Row options

`rowOptions` takes one object that holds the row, group and filter options. Each has the name and meaning of the React prop of the same name, so [Frozen rows and row captions](#frozen-rows-and-row-captions), [Load more, draft rows and the ends of the grid](#load-more-draft-rows-and-the-ends-of-the-grid), [Dragging rows](#dragging-rows) and the other sections of this page describe them. Where a React prop takes a React node, the option takes a function that draws into an element. It gets the params and the element, and may return text or a node to place there, or a function that cleans up. The code of these features loads the first time `rowOptions` has a key, so a grid that sets none does not download it.

```js
grid.rowOptions = {
  frozenRows: 1,
  stickyGroupRows: true,
  rowCaption: (row) => row.data.note,
  onLoadMore: () => fetchMore(),
  draftRow: 'bottom',
  enableRowDrag: true,
  renderGroupRow: ({ title, value, count }, el) => (el.textContent = `${title}: ${value} (${count})`),
  filterPills: true,
  savedFilters: { storageKey: 'orders-filters' },
};
```

| Option | Type | Behaviour |
| --- | --- | --- |
| `frozenRows` | `number` | Keeps the first rows in view while the rest scroll under them. |
| `stickyGroupRows`, `stickyGroupTotals` | `boolean` | Hold the group rows you are inside at the top, and the totals rows at the foot. |
| `animateRows`, `animateColumns`, `animationDuration` | `boolean`, `boolean`, `number` | Slide rows and columns to their new place. |
| `rowCaption`, `rowCaptionPosition`, `rowCaptionHeight` | `(row) => string \| Node \| null`, `'above' \| 'below'`, `number` | A line above or below a row. The function may return a node. |
| `enableCellDragOut`, `enableCellDrop` | `boolean` | Drag the selected range out of the grid, and paste text, a table or a text file dropped on a cell. |
| `onLoadMore`, `loadMoreThreshold`, `hasMoreRows`, `loadMoreButton` | as React | Load more rows when the rows run low, or from a button. Return a promise to show the loading state. |
| `draftRow`, `draftRowDefaults`, `onDraftRowCommit` | as React | The inline row for a new record. `{ position, commit: 'onLeave' }` adds the row when focus leaves it. |
| `indexBar` | `boolean \| string` | The A to Z bar. |
| `onAddColumn` | `() => void` | A `+` button at the end of the header. |
| `endPanel`, `endPanelWidth` | `(el) => DrawResult`, `number` | A panel past the last column. The function draws into `el`. |
| `overscrollX`, `overscrollY` | `number` | Space in pixels to scroll past the last column and row. |
| `enableRowDrag`, `rowDragEntireRow`, `rowDragMultiple`, `rowDragGroup`, `rowDragMode`, `rowDragInto`, `canRowDrop`, `isRowLocked`, `onRowsMoved`, `onRowsReceived`, `onRowsDragEnd` | as React | Drag rows by a handle in the first column, inside the grid and between grids with the same `rowDragGroup`. See [Dragging rows](#dragging-rows). The moves also fire `cobalt-rows-moved`, and a drag no grid took fires `cobalt-rows-drag-end`. |
| `enableRowActions` | `boolean` | Cut rows, Paste rows above and below, and Move row up and down in the cell menu (with `context-menu`), and Alt + Shift + Up and Down. |
| `renderGroupRow` | `(params, el) => DrawResult` | Draws the whole group row across the grid. The params are `row`, `rowIndex`, `value`, `field`, `title`, `count`, `depth`, `expanded`, `toggle` and `aggregates`. |
| `renderExpandIcon` | `(params, el) => DrawResult` | Draws the mark that opens a group, tree node or detail row. The params are `row`, `rowIndex`, `kind`, `expanded`, `loading` and `failed`. |
| `renderLoadingCell` | `(params, el) => DrawResult` | Draws a cell of a row a server has not sent, in place of the grey bar. The params are `rowIndex`, `colIndex` and `column`. |
| `detailGrid` | `DetailGridConfig` | A grid in the detail panel of every master row: `{ columns, getRows, detailGrid?, attributes?, height? }`. The panel is a `<cobalt-grid>` element, and `detailGrid` nests it as deep as you write. `height` is in pixels, default 240. `renderDetailRow` wins when both are set. |
| `groupPanelShow` | `'always' \| 'onlyWhenGrouping' \| 'never'` | When the group panel shows. It takes the place of the `group-panel` attribute when set. |
| `groupPanelPosition` | `'top' \| 'bottom'` | Above or below the grid. Default `'top'`. There is no `'sideBar'` value: name the `'groups'` panel in `sideBar.panels` instead. See [Side bar in the element](#side-bar-in-the-element). |
| `filterPills` | `boolean \| Array<'filters' \| 'groups' \| 'columns'>` | A bar above the grid with a pill for each filter, group and shown column. The label of a filter or column pill opens its column menu, and the x removes the filter or the group, or hides the column. Group pills move by drag, or by Alt and the arrow keys. A select adds a group. Column pills do not move. |
| `filterExpression` | `boolean` | A box for the compound filter typed as one line, such as `[Price] > 100 AND [Region] = "EMEA"`. A line that reads is applied after a short pause. A line that does not is explained and leaves the filter as it was. The element does not suggest columns as you type. |
| `savedFilters` | `boolean \| { storageKey?, storage?, onChange? }` | Names the current filters, and lists, applies and deletes them. With `storageKey` the list is kept in `storage`, default `localStorage`. A change fires `cobalt-saved-filters-change` and `onChange`. A saved filter cannot be renamed. |

The types are `RowOptions`, `GroupRowParams`, `ExpandIconParams`, `LoadingCellParams` and `DetailGridConfig`, exported from `@cobalt-grid/web-components`.

The column option `filterParams.valuesFollowFilters` lists in the filter menu's value list only the values that a row passing the other filters still holds. `filterParams.valueTree` shows the list as a tree: `true` for a date column's year, month and day, or a function that gives the path of a value, such as `['Europe', 'Ireland']`. A floating filter box takes `>10 AND <20` and `red OR blue`. `treeData.guideLines` works through the engine: `el.gridEngine.setTreeData({ enabled: true, guideLines: true })`.

### Cell renderers

These columns draw something other than text. Pinned rows use the same cells.

| Column setting | Draws |
| --- | --- |
| `dataType: 'badge'` | A pill with the label of the matching `options` entry, tinted by its `color`. |
| `dataType: 'progress'` | A bar and a percentage, from 0 to 100. |
| `dataType: 'rating'` | Up to five stars. |
| `dataType: 'sparkline'` | A line, area, bar, win and loss, bullet, pie, timeline or arrows chart from an array of numbers, set by `sparkline`. It is an SVG with `role="img"`. Its label says what the data shows, such as "Sparkline, 12 points, from 4 to 18, last 15, rising". It comes from `sparklineSummary` and the `sparklineLabel`, `sparklineSummary`, `sparklineSingle`, `sparklineRange`, `sparklineRising`, `sparklineFalling` and `sparklineFlat` texts, with the numbers written in the grid's `locale`. |
| `dataType: 'link'` | A link to the value, or to `content.url(value, row)`, with `content.text(value, row)` as its words. An address that is not `http:`, `https:`, `mailto:`, `tel:` or relative is drawn as text. |
| `dataType: 'button'` | One button. The label is `content.text(value, row)`, else the column title. A press runs `content.onClick({ value, row, column })`, and `content.disabled` turns it off. |
| `dataType: 'actions'` | The buttons and links of `actions(row)`, and a menu button for the ones marked `inMenu`. Enter on the cell moves focus to the first button, the arrow keys, Home and End move between them, and Escape gives focus back to the grid. A press on a button does not select the cell. |
| `dataType: 'markdown'` | Inline Markdown as elements: strong, emphasis, strike, code, breaks and links. Text is never read as HTML. A link opens in a new tab, and one with an address that fails the link check shows only its words. |
| `dataType: 'select'` | The label of the matching `options` entry. |
| `cellStyle(value, row)` | Inline style properties on the cell. Layout properties such as `width` are left to the grid. |
| `tooltip(value, row)` | The cell's `title`. A validation message wins. |
| `flashOnChange` | A short colour wash when the value changes while the row stays. Green for up and red for down. It is off with `prefers-reduced-motion`. |
| `renderCell(params)` | Text, a `Node`, or `null` for an empty cell. Returning `undefined` draws the default. It runs again when the cell shows new data. |
| `mountCell(el, params)` and `unmountCell(el)` | A framework owns the cell. `el` is a box inside the cell that takes no layout of its own. `mountCell` runs when the cell first shows the column and again each time it shows new data. `unmountCell` runs when the cell stops showing the column, because the columns changed or the row went away. |

`params` is `{ value, formattedValue, row, column, rowIndex, colIndex }`, the same as the React grid's renderer params. Strings go in as text, never as HTML, so data cannot add markup. A cell with none of these settings is drawn as plain text, as before. Group rows ignore custom renderers.

The code for the built-in cells, `cellStyle`, `tooltip`, the flash, spans and wrapped text loads the first time a grid has a column that uses one, and the code for `renderCell` loads the first time a column has one. A grid of plain text columns downloads none of it. A grid that needs a feature is drawn when its code has arrived. Custom cells show their formatted text until theirs arrives. If a part cannot load, the grid shows a notice and draws without it.

The Vue wrapper turns a `cell-<key>` slot into `mountCell` for you, and a `detail` slot into `renderDetailRow`. The [Angular guide](guides/angular.md#angular-templates-in-cells) does the same with `cellTemplates`.

Types: `ElementColumn<T>` is `ColumnDef<T>` with `renderCell`, `mountCell` and `unmountCell`. `CellRendererParams<T>` is the `params` object, and the type of the one `cellRenderer` takes. `DetailRenderer<T>` is the type of `renderDetailRow`.

### Spans, pinned rows, detail rows and bands

- A column's `colSpan(row, rowIndex)` and `rowSpan(row, rowIndex)` merge cells, and `autoMergeColumns` merges equal neighbours. The covered cells are not drawn. A span that starts before the rows or columns in view is still drawn while any of its cells is in view. Spans are not worked out for server-side rows.
- `gridEngine.setPinnedTopRows(rows)` and `setPinnedBottomRows(rows)` draw rows that stay in view. Pinned top rows sit under the header. Pinned bottom rows sit at the foot of the scrolling area. Their cells are read-only and have no active cell, as in the React grid, and formulas in them are shown as typed. A row of the data that was pinned with `gridEngine.pinRows` has a box in its pinned row with `row-selection`, which ticks it.
- Group rows draw their label once, held at the start edge while the rows scroll sideways. The toggle and label are in `.cg-group-overlay`, not in a cell.
- A column with `groupHeader` gets a band above the header row. Neighbouring columns with the same name share one band, and a band does not cross a pinned edge. A band over more than one column collapses to its first column when clicked, and opens again. A group with [`columnGroupShow`](#column-definitions) columns swaps those instead, as in the React grid. An array `groupHeader` gives one row of bands for each level.
- Cells and rows with changes a server has not accepted are marked as in the React grid: see [Pending, confirmed and rejected changes](#pending-confirmed-and-rejected-changes). A refused change shows its reason, and a value that changed elsewhere while the cell's editor was open is marked and announced. The text is `localeText`'s.
- Drag a header onto another to move the column. A line shows where it will land. The drop goes before or after the target by which half the pointer is over, mirrored in right to left. A column with `reorderable: false` does not drag.

The group bands, the header keys and the group panel are in a module that loads when a column has a `groupHeader`, when `group-panel` is set, or when the grid first takes focus.

### Editing and pointer gestures

Editing uses the same editors as the shared renderer. A double click, Enter, F2 or a typed character opens one in the cell. The code of the editors is a part of its own, which loads at idle once the grid has drawn and has its editing code. Until it has arrived, an edit opens the element's own editor, so a value typed in the first moments is stored. Both read the typed text the same way, store it through the same commit path, and make one undo step.

- `editorPlacement` on a column is `'cell'` (the default), `'popup'` or `'dialog'`, as in the React grid. A pop-up floats under the cell, or over it when there is no room. A dialog is modal and named for the column. A click outside saves the entry. Escape drops it.
- `editInPlace` on a `rating` or `progress` column sets the value where it is drawn. A click on a star sets the rating. A click or drag on the bar sets the progress, and the value is written when the mouse is released, so a drag is one undo step. With the cell active, `0` to `5` set a rating, and `+` and `-` step a rating by 1 or a progress by the column's `step` (default 10). A click does not select the cell. F2, Enter and a double click still open the plain editor. It does nothing in a cell that cannot be edited or in a `read-only` grid.
- Text that a number or date column cannot read, from an edit, a paste, a fill or an undo, is kept as text, and the cell gets a warning mark with the message in the grid's language. The mark goes when the text is fixed or the step is undone. A validator's own message wins.
- A drag from a cell selects a range, and scrolls the grid when the pointer goes near an edge. A drag from the fill handle fills, and one from the edge of a row sets its height with `row-resize`. These are gestures of the shared view. They load the first time a pointer is over the grid.
- A pinned row of the data has a box with `row-selection`. Pinned rows are read-only. A detail row is reached with the arrow keys like any row, takes no editor, and has the active cell while it holds it.

### Keyboard

The grid takes focus as one tab stop. The active cell is exposed through `aria-activedescendant`.

| Keys | Action |
| --- | --- |
| Arrow keys | Move the active cell. |
| Shift with an arrow key | Extend the selected range from the active cell. |
| Ctrl or Cmd with an arrow key | Jump to the first or last row or column. |
| Home, End | First or last column of the row. With Ctrl or Cmd, the first or last cell. |
| Page Up, Page Down | Move by one screen. |
| Tab, Shift+Tab | Next or previous cell, wrapping at row ends. Focus leaves the grid at the first and last cell. |
| Ctrl or Cmd with A | Select every cell. |
| Ctrl or Cmd with C | Copy the last range as text and as an HTML table. |
| Enter, F2 | Edit the active cell. On a group row, or a tree row in the first column, Enter expands or collapses it. |
| Any character | Start editing with that character, on editable cells. |
| Escape | Cancel an edit, or collapse a range to the active cell. |
| Alt+ArrowDown | Open the column menu for the active column. |
| Space | Toggle a boolean cell. With `row-selection`, ticks the active row, and with Shift the rows between. |
| Delete, Backspace | Clear the selected cells that can be edited. |
| Ctrl or Cmd with X | Cut: copy the range, then clear it. |
| Ctrl or Cmd with V | Paste at the selected range. One value fills the whole range. |
| Ctrl or Cmd with Z | Undo. With Shift, redo. |
| Ctrl or Cmd with Y | Redo. |
| Ctrl or Cmd with D | Fill the range down from its first row. |
| Menu key, Shift+F10 | Open the cell context menu, with `context-menu`. |
| Space | Toggle a boolean cell. |
| Arrow Up on the first row | Move into the header, as described in [Keyboard and mouse](KEYBOARD.md#header-navigation). Arrow keys, Home and End then move along it, Enter sorts and Alt+ArrowDown opens the menu. |

In right to left, Arrow Left and Arrow Right swap, so each key moves the way it points. In an editor, Enter commits and moves down, Tab commits and moves right, and Escape cancels. Losing focus commits.

### Themes and variables

The element reads the same `--cg-*` variables as the React grid. Set them on the element from your page. See [Theming](THEMING.md#the-custom-element).

### Table hydration

If the element contains a `<table>` and has no columns yet, it reads it in `connectedCallback` and hides the table. Header cells (`thead th`, or first-row `th`) become columns. Supported header attributes: `data-key` (default: the title in snake case) and `data-type` (any `CellDataType`, default `text`). Row attributes: `data-id` on a `<tr>` (default `row-<n>`). Cells of `number` and `currency` columns are parsed after removing `$`, commas and spaces. All other values stay text. A child `<script type="application/json">` with `{ "columns": [...], "rows": [...] }` is read as well.

### Markup the element draws

The grid is built from `div` elements with ARIA roles, not a `<table>`. Code that looked for `th` and `td` in the shadow root must use `[role="columnheader"]` and `[role="gridcell"]` instead. The structure is:

| Part | Role and class |
| --- | --- |
| Grid | `role="grid"` on `.cg-viewport` (`treegrid` when rows are grouped), with `aria-rowcount`, `aria-colcount` and `aria-multiselectable` |
| Header | `.cg-header`, with `role="row"` rows and `role="columnheader"` cells that carry `aria-colindex` and `aria-sort` |
| Body | `.cg-body`, with `role="row"` rows (`aria-rowindex` starts at 2) and `role="gridcell"` cells |
| Active cell | `aria-selected="true"` and the `cg-cell-active` class |
| Editor | `input.cell-input` |

### Features that load on demand

These properties, attributes and methods of the element each belong to a part that downloads the first time one is set to something. A grid that sets none of them downloads none of the code. Setting a property to `undefined`, `null` or `false` before the part has loaded loads nothing. Their text is in English by default, under the same `localeText` keys the React grid uses (`noteAdd`, `noteEdit`, `noteDelete`, `noteSave`, `noteCancel`, `noteLabel`, `mergeCells`, `unmergeCells`, `clearFilters`, `clearSort`, `autosizeAll`, `askPlaceholder` and the others), so a React language pack passed as `localeText` fills them. If a part cannot load, the grid shows its usual notice and goes on without it.

| Property or attribute | Type | Description |
| --- | --- | --- |
| `conditionalFormats` | `ConditionalFormat[]` | Rules that style cells by their value. See [Conditional formatting](#conditional-formatting). |
| `colourScales` | `ColourScale[]` | Shades the numbers of columns between two or three colours. A rule that matches wins over a scale. See [Colour scales](#colour-scales). |
| `cellNotes` | `CellNote[]` | Notes on cells. A cell with a note has a coloured corner, a tooltip and an `aria-description`. A note a user makes is written back to this property and raised in `cobalt-cell-notes-change`. With `controlled-cell-notes` it is only raised: see [Controlled notes, merges and charts](#controlled-notes-merges-and-charts). |
| `enable-cell-notes` | flag | Adds Add note, Edit note and Delete note to the cell menu (with `context-menu`), and opens the note editor on Shift+F2. Ctrl or Cmd with Enter saves, and Escape closes it. A note is one undo step. |
| `cellMerges` | `CellMerge[]` | Merged cells, drawn as spans. A merge a user makes is written back to this property and raised in `cobalt-merge-change`. With `controlled-cell-merges` it is only raised. Do not mix it with `colSpan`, `rowSpan` or `autoMergeColumns` on the same cells. |
| `enable-merge-cells` | flag | Adds Merge cells and Unmerge cells to the cell menu for the selected range. One undo step each. Not for server-side rows. |
| `enable-cell-formatting` | flag | Adds a toolbar that formats the selected cells, with Ctrl or Cmd and B, I or U and entries in the cell menu. Formats are drawn without it too. See [Cell formats](#cell-formats). |
| `titleBar` | `ElementTitleBar` | A bar above the toolbar: `{ title, subtitle, content, actions }`. `content` is text, a node or a function of the element. Each action is `{ key, label, iconOnly?, onClick(api), disabled? }`, where `api` is the element. Text is drawn as text. |
| `popups` | `ElementPopups` | Pop-ups on body cells, rows and headers: `{ trigger: 'hover' \| 'click', delay, cell, row, header }`. Each function gets the row, column and the element and returns text, a node or nothing. A pop-up closes on Escape and a press outside it, and a hover pop-up when the pointer leaves or the grid scrolls. With the hover trigger a cell that takes focus opens its pop-up too. Shift+F10 opens the pop-up of the focused cell or header with either trigger. A pop-up has the dialog role. |
| `showPopup(target, content, options?)` | method | Shows content in a pop-up under an element, or at `{ x, y }` in the window. `options.label` names it for screen readers. One pop-up at a time. Returns a promise. |
| `hidePopup()` | method | Closes the pop-up. Returns a promise. |
| `emptyAreaMenu` | `ElementEmptyAreaMenu` | A menu for a right click on the empty space of the grid. `true` shows Clear filters and Clear sort (when they apply), Autosize all columns, and the Excel and CSV exports. A function gets `{ api, x, y }` and the entries, and returns the whole list. |
| `always-show-scrollbars` | flag | Keeps the scroll bars on screen, in the theme's colours. |
| `scroll-axis-lock` | flag | A wheel or trackpad gesture scrolls one direction at a time. A pinch zoom is left alone. |
| `hide-focus-outline` | flag | Hides the built-in outline of the active cell and the focused header cell. |
| `renderFocusOutline` | `(params) => Node \| string \| null` | Draws the outline of the active cell yourself, inside the cell, in a box that ignores the pointer. `params` is `{ rowIndex, colIndex, column, row, editing }`. It also turns the built-in outline off. |
| `state-marks` | flag | Shows selection, errors, flashes, sort and filter state with patterns and shapes as well as colour. |
| `tab-behavior` | `'cells' \| 'leave'` | `'leave'` keeps Tab from the grid, so focus moves on to the next control and the arrow keys move between cells. Tab in an editor is not changed. |
| `sortTypes`, `postSort`, `sortWorker` | as the grid options | Set on the engine through `engine.setSortOptions`, which now takes `sortWorker` as well. Clearing a property takes the setting off. |
| `naturalLanguageFilter` | `NaturalLanguageFilterHook \| true` | Adds a box to the end of the toolbar for filters written in plain words, checked by `validateFilterModel` and answered by the built-in reader when the model fails or takes more than 20 seconds. The applied filters show as chips, and an Undo button puts the grid back. The model gets the column schema and the phrase, and sample values only when `aiSampleRows` is above 0. The hook gets `(text, schema, { signal })`. |
| `aiTimeoutMs` | `number` | Milliseconds the plain-language filter waits for your model before the built-in reader answers. Default 20000. `0` waits for ever. |
| `renderFloatingFilter` | `SlotFn<ElementFloatingFilterRenderParams>` | Replaces the filter box of every column in the floating filter row. See [Your own content in the header](#your-own-content-in-the-header). |
| `pinnedMaxWidth` | `number \| { left?, right? }` | Holds each pinned area to this width in pixels. A pinned area with more columns than fit scrolls inside it. See [Pinned areas](#pinned-areas-that-scroll-resize-and-collapse). |
| `resizable-pinned-areas` | flag | Draws a handle on the inner edge of each pinned area. A drag sets the width, a double click collapses the area or opens it again, and Arrow Left and Arrow Right on the handle change the width by 16 pixels. Enter collapses or opens it. |
| `setPinnedArea(side, change)` | method | Sets the width of the `'left'` or `'right'` pinned area, or collapses it: `change` is `{ width?, collapsed? }`. It does what the handle does and raises `cobalt-pinned-area-change`. Returns a promise. |
| `enable-find` | flag | Ctrl or Cmd+F, with the focus in the grid, opens a find bar over the grid. It marks the matches in the cells and hides no rows. The search covers every filtered row on every page and every visible column. See [Find](#find-in-the-element). |
| `renderFindBar` | `SlotFn<ElementFindBarParams>` | Replaces the find bar. |
| `find(text)` | method | Opens the find bar, searches, makes the first match the active cell and resolves with the number of matching cells. It resolves with 0 without `enable-find`. |
| `findNext()` | method | Moves to the next match, wrapping round. Returns a promise. |
| `findPrevious()` | method | Moves to the previous match, wrapping round. Returns a promise. |
| `closeFind()` | method | Closes the find bar and clears the marks. Returns a promise. |
| `searchOptions` | `QuickSearchOptions` | How quick search reads its text: `match`, `phrases`, `exclude`, `columns`, `rank` and `mode: 'fuzzy'` with `typos`, as the grid option of the same name. The element's other filter settings are kept. Clearing the property goes back to the defaults. |
| `tooltips`, `enable-tooltips` | `boolean \| ElementTooltipOptions`, flag | Tooltips the grid draws, in place of the browser's `title`, for cells and headers. See [Tooltips in the element](#tooltips-in-the-element). |
| `enableVoiceInput`, `enable-voice-input` | `boolean \| { lang }`, flag | Adds a microphone to the search box, the filter box and the editor of a cell, using the browser's speech recognition. The button is disabled with a reason in a browser that has none. The browser may send audio to its speech service. |
| `enable-charts` | flag | Adds a Chart button to the toolbar and Chart selection to the cell menu (with `context-menu`). The chart is of the selected range, or of the first rows. The React grid has this on by default. The element has it off, so its first load stays small. |
| `chartModels` | `ChartModel[]` | Charts made from a model, drawn under the grid with a heading, buttons for the 12 types (`bar`, `line`, `area`, `pie`, `scatter`, `stacked`, `donut`, `histogram`, `bubble`, `radar`, `waterfall`, `treemap`), a settings button that opens the chart builder, a download button for a PNG, and a close button. Set it, and it follows the charts the methods and the builder make. With `controlled-chart-models` it is only proposed. The models are kept in the engine's saved state, so `serializeState` and `persistState` have them and `restoreState` sets them. A model with `crossFilter: true` filters the grid when a point is clicked, and clears it on a second click. See [Charts from code](#charts-from-code) for the model. |
| `createChart(model)`, `updateChart(id, changes)`, `removeChart(id)`, `openChartBuilder(id?)` | methods | The element's form of the grid API methods of the same names. Each returns a promise. `createChart` resolves to the model with its `id`. `updateChart` and `removeChart` resolve to `false` for an unknown id. `openChartBuilder` opens the builder for a new chart, or for the chart with that id. |
| `enable-pivot-switch` | flag | Adds a Pivot button to the toolbar that turns the pivot on and off. It shows once the pivot has a value. |
| `pivot-panel` | flag | Shows the pivot panel under the grid: the switch, the row layout, the grand totals, the heat map with its key, a list of every field with an area to put it in, the four areas (rows, columns, values, filters) with drag and drop and move buttons, the function of each value, the labels of each report filter, saved layouts, and an Export to Excel button. Date columns offer their year, quarter, month, week and day as fields. The panel is the one the React `PivotPanel` draws, on the same code. |
| `pivot-tree-map` | flag | Shows a tree map of the pivot under the grid: one rectangle for each row of the pivot, sized by its first value and nested by the row groups. A click or Enter on a leaf raises `cobalt-pivot-tree-map-click`. |
| `pivot-drill-down` | flag | Adds Show records to the cell menu (with `context-menu`) while the pivot is on. It raises `cobalt-pivot-drill-down` and opens a dialog with the records behind the cell, in a table where editable cells can be changed. An edit is written to the grid's data, and the pivot builds again. |
| `showPivotRecords(records, title?)` | method | Opens that dialog for any records, such as those of `getPivotRecords`. Returns a promise. |


#### Controlled notes, merges and charts

Set alone, `cellNotes`, `cellMerges` and `chartModels` are applied on mount and again when you set them. The element also writes a change a user or a method makes back to the property and raises the event.

Add the attribute `controlled-cell-notes`, `controlled-cell-merges` or `controlled-chart-models`, and that property is controlled. The element raises the event with the value it proposes (`notes`, `merges` or `models`) and does not apply it. Apply it by setting the property. Leave the property alone to refuse, and the grid stays as it was. `createChart`, `updateChart` and `removeChart` raise the proposal the same way and still resolve as they do. An undo or redo of a controlled change proposes the reverse change.

The Vue, Svelte, Solid, Preact and Angular wrappers set the attribute for you when you opt in with the name the framework uses for two-way values, as React's `onCellNotesChange` does: `v-model:cellNotes` in Vue, `onCellNotesChange` in Svelte, Solid and Preact (called with the proposed notes and the change), and the two-way output `cellNotesChange`, as in `[(cellNotes)]`, in Angular. The same holds for `cellMerges` (`onCellMergesChange`, called with the merges) and `chartModels` (`onChartModelsChange`, called with the models and the change). The plain event props and outputs (`onCobaltCellNotesChange`, `@cobalt-cell-notes-change`, `(cobaltCellNotesChange)`) only report and never change the mode, so an app that passes a value and a logger keeps applying changes. A value with no opt-in stays uncontrolled. The Vue wrapper reads the mode at each render and the Angular wrapper when its inputs change. In Lit, set the attribute yourself.

### Tooltips in the element

`tooltips` turns on tooltips the grid draws, in place of the browser's `title`. Set the property to `true` for the defaults or to an `ElementTooltipOptions` object, or add the `enable-tooltips` attribute for the defaults. The code loads as a part when either is set, and with neither the element is as it was: cells and headers keep their `title`, which the browser shows on hover only.

The tooltip holds what the `title` held: a column's `tooltip` for a cell, and `headerTooltip` or `description` for a header. It also shows for text that is cut off. It shows on hover, after `showDelay`, and for the active cell or header while the grid has keyboard focus, and it goes when the active cell moves or the focus leaves. Escape hides it with the focus where it was, and it does not show again for that cell until the pointer or the active cell has moved to another. It hides when the pointer leaves, on a click and on scroll. The pointer may move onto it, and it stays while the pointer is there. The cell or header names it with `aria-describedby` while it shows, and the browser's `title` is held back and put back after. This is the behaviour of the React grid's [`tooltips`](#tooltips). A column with `headerTooltipRenderer` has its tooltip drawn by this part while `tooltips` is on, and by the header alone when it is off.

| `ElementTooltipOptions` member | Type | Default | Description |
| --- | --- | --- | --- |
| `showDelay` | `number` | `400` | Milliseconds the pointer rests before the tooltip shows. |
| `hideDelay` | `number` | `0` | Milliseconds a tooltip stays up before it hides. `0` keeps it until the pointer leaves. |
| `onlyWhenTruncated` | `boolean` | `false` | Show a tooltip only where the text is cut off, whatever text it would hold. |
| `render` | `(params: { text, kind: 'cell' \| 'header', element }) => string \| Node \| null` | the text | Replaces the content. Return `null` for no tooltip. A `headerTooltipRenderer` of the column comes first. |

The Vue, Svelte, Solid, Preact and Angular wrappers take `tooltips` as a prop or input, and Lit sets the property of the element.

Events: `cobalt-cell-notes-change` (`{ notes, change }`, where `change.text` is `null` for a removed note), `cobalt-merge-change` (`{ merges }`), `cobalt-chart-change` (`{ models, change }`, where `change.type` is `'created'`, `'updated'`, `'removed'` or `'restored'`), `cobalt-pivot-drill-down` (`{ row, column, records }`) and `cobalt-pivot-tree-map-click` (`{ path }`, the labels of the cell, outermost group first). The types are `ElementTitleBar`, `ElementPopups`, `ElementEmptyAreaMenu`, `ElementFocusOutlineParams`, `PopupContent`, `CellNotesChangeDetail`, `MergeChangeDetail`, `ChartChangeDetail`, `PivotDrillDownDetail`, `PivotTreeMapClickDetail`, `ChartModel`, `ChartType`, `ChartTheme`, `ChartAggregation`, `PartProps` (the properties above), `PartAttrs` (the flags, as the wrappers take them) and `PartMethods` (`showPopup` and `hidePopup`). The Vue, Svelte, Solid, Preact and Angular wrappers take every property and flag, re-emit both events, and pass the two methods through their handle.
| `rangeHandle` | `boolean` | A handle at the corner of the selection that grows it when dragged, in place of the fill handle. Works in a read-only grid. See [Selection tools](#selection-tools). |
| `rangeHighlights` | `RangeHighlight[]` | Ranges drawn in a colour. See [Range highlights](#range-highlights). |
| `addRangeHighlight(h)`, `removeRangeHighlight(id)`, `clearRangeHighlights()` | methods | Add, remove and clear highlights. Each returns a promise. |
| `copyOutline` | `boolean` | A moving outline round the cells of the last copy or cut. See [Copy outline](#copy-outline). |
| `pasteMode` | `'overwrite' \| 'update' \| 'insert'` | How a paste places its rows. |
| `pasteKey` | `string` | The column `pasteMode: 'update'` matches rows on. Default: the column the paste starts in. |
| `pasteSkipBlanks` | `boolean` | A blank pasted cell leaves the cell under it as it is. It takes effect with `pasteMode`, `previewChanges` or `clipboardJson` set, which load the code. |
| `bulkActions` | `boolean \| (ElementBulkActionName \| ElementBulkAction)[]` | A bar for the selected rows with `row-selection`. `true` gives Export and Delete. A button of your own is `{ key, label, onSelect({ rows, rowIds, api }), danger? }`, where `api` is the element. |
| `previewChanges` | `boolean` | Holds a paste or a fill in a list of the cells it would change, until Enter or Apply. |
| `clipboardJson` | `boolean` | Copy and cut put a JSON array of records on the clipboard, and paste reads one. See the `clipboardJson` option of the grid. |
| `groupHeaders` | `ElementGroupHeaders` | `{ menu, onContextMenu }`. `menu` is `true` for the built-in menu of a right click on a group header (Collapse or Expand group, Autosize group columns, Hide group columns), or a function that gets `(params, defaults)` and returns the list. `onContextMenu(params, event)` runs first. The other keys of the React `groupHeaders` need React nodes and stay React only. |
| `namedRanges` | `Record<string, string>` | Names for ranges, so a formula can say `=SUM(Sales)`. See `namedRanges` in the grid options. |
| `validateFormula` | `(params) => string \| false \| null \| void` | Asked about each typed or pasted formula. A message, or `false`, refuses it: nothing is stored and the message shows in a notice. A check that throws refuses. `ElementValidateFormulaParams` is `{ formula, row, column }`. |
| `formulaHelp` | `boolean` | Help while a formula is typed in a cell editor: function and range names to pick from (Up and Down, Enter or Tab, Escape), the arguments of the function the caret is in, the result of the formula, boxes round the cells it names, and a click or drag on a cell to put it in. It also refuses a formula that cannot be read. Not in the formula bar. |
| `overlays` | `ElementOverlay[]` | Your own content fixed to a cell, a range or a column header, as the React `overlays`. `content` is a node, text or a function of `{ width, height }`. `style` is an object of CSS properties. |
| `page-scroll` | flag | The page scrolls the grid, under a header that stays at the top of the window. See [Page scroll, cards and aligned grids in the element](#page-scroll-cards-and-aligned-grids-in-the-element). |
| `cardView`, `card-view` | `boolean \| ElementCardView`, attribute | Shows each row as a card when the grid is narrow. The attribute may hold the breakpoint in pixels, as `card-view="480"`. |
| `alignedGrids` | `ElementAlignedGrid[]` | Other grids that scroll sideways and change columns with this one. |
| `chat` | `ChatOptions` | A chat that drives the grid through your own model, in a panel a toolbar button opens. See [Chat in the element](#chat-in-the-element). |
| `openChat()` | method | Opens the chat panel. Returns a promise. |
| `closeChat()` | method | Closes the chat panel. Returns a promise. |
| `propertyGrid` | `ElementPropertyGrid` | Shows one object as rows of names and values, with an editor for each value. See [Property grid in the element](#property-grid-in-the-element). |
| `sideBar`, `side-bar` | `boolean \| ElementSideBar`, attribute | A side bar of panels beside the rows: columns, filters, pivot and groups. The attribute takes the panels the grid provides. See [Side bar in the element](#side-bar-in-the-element). |
| `openSideBar(key?)` | method | Opens a side bar panel, or the first one without a key. Returns a promise. |
| `closeSideBar()` | method | Closes the open side bar panel. Returns a promise. |
| `getSideBarPanel()` | method | Resolves to the key of the open side bar panel, or `null`. |
| `devtools` | `boolean` | A Grid devtools button in the toolbar, which opens a panel with the engine's state, timings and a log of changes. See [Developer tools in the element](#developer-tools-in-the-element). |
| `openDevtools()` | method | Opens the developer tools panel, whatever `devtools` is. Returns a promise. |
| `closeDevtools()` | method | Closes the developer tools panel. Returns a promise. |
| `ganttView` | `ElementGanttView \| null` | Shows the rows as a Gantt chart in place of the table. See [Gantt view in the element](#gantt-view-in-the-element). |
| `kanbanView` | `ElementKanbanView` | Shows the rows as cards in lanes, in place of the table. See [Kanban and calendar views in the element](#kanban-and-calendar-views-in-the-element). |
| `calendarView` | `ElementCalendarView` | Shows the rows as events in a month, week or day, in place of the table. See [Kanban and calendar views in the element](#kanban-and-calendar-views-in-the-element). |

Events: `cobalt-cell-notes-change` (`{ notes, change }`, where `change.text` is `null` for a removed note), `cobalt-merge-change` (`{ merges }`) and `cobalt-pinned-area-change` (`{ side, width, collapsed }`, where `width` is `null` while the width is left to `pinnedMaxWidth`). The types are `ElementTitleBar`, `ElementPopups`, `ElementEmptyAreaMenu`, `ElementFocusOutlineParams`, `PopupContent`, `CellNotesChangeDetail`, `MergeChangeDetail`, `PartProps` (the properties above), `PartAttrs` (the flags, as the wrappers take them), `PartMethods` (`showPopup`, `hidePopup`, `setPinnedArea`, `find`, `findNext`, `findPrevious` and `closeFind`), `SlotFn`, `ElementFloatingFilterRenderParams`, `ElementFindBarParams`, `ElementFloatingFilterParams`, `ElementHeaderButton` and `PinnedAreaChangeDetail`. The Vue, Svelte, Solid, Preact, Lit and Angular wrappers take every property and flag, re-emit the events, and pass the methods through their handle.

#### Your own content in the header

The shared header draws every cell, and these options add DOM from your code to it. The React grid draws the same content with React nodes through portals. The element has a host for it that is loaded as a part, the first time a column sets one of the options or `renderFloatingFilter` is set. A grid that sets none does not load it.

A function that draws content is a `SlotFn`: `(params, el) => string | Node | null | void | (() => void)`. `el` is the same element on every call and keeps its content, so a call may update it in place. Return text or a node to place in `el`, and a node you returned before stays where it is while you return the same one. Return nothing when you filled `el` yourself. A function you return cleans up. It runs before the next call and when the content is let go. A function that throws is not caught.

| Column option | Type | Description |
| --- | --- | --- |
| `headerIcon` | `string \| Node \| (column) => string \| Node \| null` | An icon before the title. It is hidden from screen readers. |
| `headerButtons` | `ElementHeaderButton[]` | Tool buttons after the title: `{ key, label, icon?, onClick({ column, event }), hidden?(column) }`. `label` is the tooltip and, with the column title, the accessible name. A click on a button does not sort the column and does not start a drag. The buttons are not in the Tab order. F2 on the header cell moves focus into the first one, the arrow keys move between them and Escape returns to the cell, as in the React grid. |
| `headerRenderer` | `SlotFn<ColumnDef>` | Draws the title in place of the column's text. It runs again when the column or its sort or filter mark changes, and not when the header only scrolls. |
| `floatingFilterComponent` | `SlotFn<ElementFloatingFilterParams>` | Draws the whole filter box of the column in the floating filter row. `params` is `{ column, filter, filters, setFilter(filter \| null) }`. It runs again when the filters of the column change. Keys you type in it are yours, so the grid does not read its fields as a filter. |

`renderFloatingFilter` is a grid property that draws the box of every column. `params` is `{ column, colIndex, filter, filters, setFilter, api, defaultNode }`, where `api` is the element and `defaultNode` is the box the grid draws, or `null` when the column cannot be filtered. Return `defaultNode`, or put it in your own content, to keep the grid's box working: only input in that node is read as the filter. A column's own `floatingFilterComponent` wins over it.

#### Pinned areas that scroll, resize and collapse

With `pinnedMaxWidth` a pinned area takes at most that width. Columns of the area that do not fit scroll inside it: by a sideways wheel or a wheel with Shift over the area, and when the active cell moves to one of them. The area's header cells and group headers move and are cut with their cells. `resizable-pinned-areas` lets the user set the width, and the width or the collapse is kept by `engine.getPinnedAreas`, saved by `serializeState` as `pinnedAreas`, and raised in `cobalt-pinned-area-change`. A width the user set wins over `pinnedMaxWidth`. The cap is applied once the part has loaded, so a grid that sets none of these draws as before.

#### Find in the element

`enable-find` turns on the find bar. It has a box, a count such as `2 of 14`, Previous, Next and Close. Enter goes to the next match and Shift+Enter to the previous one. Escape closes the bar and clears the marks. A search that matches more than 10,000 cells stops there, and the count says so. A change to the rows, the columns or the page runs the search again and keeps the current match. The search is the React grid's own and runs in slices, so a large grid is not held up.

`renderFindBar(params, el)` replaces the bar. `params` is `{ query, onQuery, count, index, done, capped, cap, onNext, onPrev, onClose, focusTick, api, defaultNode }`. It runs each time the find changes while the bar is open, so update the nodes you have in place, or the box loses focus while the user types. `focusTick` goes up each time Ctrl+F is pressed, so you can put the cursor back in your box.
Events: `cobalt-cell-notes-change` (`{ notes, change }`, where `change.text` is `null` for a removed note), `cobalt-merge-change` (`{ merges }`), `cobalt-property-change` (`{ object, key, value, previous }`), `cobalt-side-bar-change` (`{ open }`), `cobalt-card-move` (`{ rowId, lane }`), `cobalt-item-edit` (`{ rowId, changes }`), `cobalt-item-create` (`{ values }`) and `cobalt-item-delete` (`{ rowId }`). The types are `ElementTitleBar`, `ElementPopups`, `ElementEmptyAreaMenu`, `ElementFocusOutlineParams`, `ElementCardView`, `ElementCardParams`, `ElementAlignedGrid`, `ElementPropertyGrid`, `ElementSideBar`, `ElementSideBarPanel`, `ElementSideBarPanelParams`, `ElementKanbanView`, `ElementKanbanCardParams`, `ElementCalendarView`, `ElementBoardAllow`, `PopupContent`, `CellNotesChangeDetail`, `MergeChangeDetail`, `PropertyChangeDetail`, `SideBarChangeDetail`, `CardMoveDetail`, `ItemEditDetail`, `ItemCreateDetail`, `ItemDeleteDetail`, `PartProps` (the properties above), `PartAttrs` (the flags, as the wrappers take them) and `PartMethods` (`showPopup`, `hidePopup`, `openChat`, `closeChat`, `openSideBar`, `closeSideBar` and `getSideBarPanel`). The Vue, Svelte, Solid, Preact and Angular wrappers take every property and flag, re-emit the events, and pass the methods through their handle. The Lit types cover the same names.

`STATE_MARKS_CSS` in `@cobalt-grid/dom/feature-css` holds the rules of `state-marks`, `STATE_CUES_CSS` the default cues for invalid, warning, pending and selected states, and `PIVOT_CSS` the rules of the pivot panel, the records table and the tree map.

### Page scroll, cards and aligned grids in the element

One part, `viewModes`, runs the three modes. It loads the first time `page-scroll`, `cardView`, `card-view` or `alignedGrids` is set. The logic is the React grid's, from `@cobalt-grid/dom/view-modes`, so [Page scroll](#page-scroll), [Card view](#card-view) and [Aligned grids](#aligned-grids) describe how each behaves.

```html
<cobalt-grid page-scroll></cobalt-grid>
<cobalt-grid card-view="480"></cobalt-grid>
```

- `page-scroll`: the grid is as tall as its rows and the page scrolls it. The header stays under the top of the window and only the rows in the window are drawn. `height` is ignored. Put the element in the page, not in a box that scrolls.
- `cardView`: `true`, or `ElementCardView`. The attribute `card-view` is the same with the default breakpoint, or the breakpoint in pixels. Under the breakpoint the table is hidden, not removed, and a sort box and a list of cards take its place. The cards are the grid's own rows, so search, filters, sort and selection are the grid's. Selection needs `row-selection`. The list is one tab stop. Up Arrow and Down Arrow, Home and End move between cards, and Enter and Space select. Only the cards in view are drawn.
- `ElementCardView` is `{ breakpoint?, titleColumn?, fields?, renderCard? }`. `renderCard(params, host)` fills `host` with the inside of a card, or returns text or a node. Return a function to clean up. `params` is an `ElementCardParams`: `{ row, rowIndex, title, fields, selected }`. The card keeps its own box, keys and selection.
- `alignedGrids`: an array of other `<cobalt-grid>` elements, or of objects with `engine`, `getScrollPosition()` and `scrollTo({ left })`. Give each grid the others. Widths, order, visibility and pinning are shared by column key, and the sideways scroll follows. `null` and `undefined` entries are skipped, so a grid that is not there yet can be listed. `ElementAlignedGrid` is the type of an entry.

The sort box and the card list use the `sortBy`, `ascending`, `descending`, `rows` and `noRows` keys of `localeText`.

### Chat in the element

`chat` takes the same `ChatOptions` as the React grid: `onAsk`, `systemPrompt`, `actorLabel`, `allow`, `maxToolRounds`, `maxSelect` and `proposeEdits`. See [the rules for proposed edits](#voice-plain-language-filters-and-chat). Setting it adds an Ask the grid button to the toolbar. The button opens a panel over the end side of the grid, with the log of the conversation, a box for the question and a Send button. Escape or the close button shuts it. `openChat()` and `closeChat()` do the same from code.

```js
grid.chat = {
  onAsk: async (messages, tools) => {
    const res = await fetch('/api/ask', { method: 'POST', body: JSON.stringify({ messages, tools }) });
    return res.json(); // { content?, toolCalls? }
  },
};
```

The rules are the React grid's, and the code is shared:

- Every tool call goes through `createGridTools`. It is checked against the columns before anything is applied, and a refusal changes nothing and says why.
- The history sent to the model holds the last 40 messages and starts at a user message, so it never opens on a tool result whose call was cut off. At most 8 calls from one reply run, and the loop stops after `maxToolRounds` rounds.
- Every call, applied or refused, is logged in `audit` once the editing code has loaded. A step that changes the grid has an Undo button, and the undo is logged.
- The conversation is kept with the engine, so closing and opening the panel, or moving the element in the page, keeps it.
- The model is offered `createChart` while the `enable-charts` attribute is set, and not otherwise. The chart is made by the element's own `createChart`, so it is in `chartModels`, raises `cobalt-chart-change` (as a proposal with `controlled-chart-models`) and loads the chart code if it has not loaded. Its Undo button removes the chart. The panel has no microphone.

The panel's text uses the `chatTitle`, `chatPlaceholder`, `chatSend`, `chatThinking`, `chatUndo`, `chatEmpty`, `chatError`, `chatYou` and `chatAssistant` keys of `localeText`. `ChatOptions`, `ChatMessage`, `ChatReply` and `ChatToolCall` are exported by the element package.

### Side bar in the element

`sideBar` adds the side bar of the React grid to the element: a strip of buttons at one edge of the rows, and a panel beside the rows that a button opens. The rows narrow to make room. Set the property to `true`, or to an `ElementSideBar` object. The `side-bar` attribute switches it on with the defaults. The code is a part, so a page that never sets `sideBar` does not load it, and each panel loads when it first opens.

```js
grid.sideBar = { panels: ['columns', 'filters'], open: 'columns', savedFilters: true, position: 'start', width: 320 };
grid.addEventListener('cobalt-side-bar-change', (e) => console.log(e.detail.open));
await grid.openSideBar('filters');
```

| `ElementSideBar` member | Type | Default | Description |
| --- | --- | --- | --- |
| `panels` | `Array<string \| ElementSideBarPanel>` | `['columns', 'filters', 'pivot']` | A name picks a panel the grid provides: `'columns'`, `'filters'`, `'pivot'` or `'groups'`. An object is a panel of your own. A name the grid does not provide is left out. |
| `open` | `string \| null` | `null` | The key of the open panel, or `null` for none. Applied when set and again when it changes. With `onOpenChange` too, the app holds the panel: a click only calls `onOpenChange`, and the panel opens when you set `open`. |
| `onOpenChange` | `(key: string \| null) => void` | none | Called when the user, `openSideBar` or `closeSideBar` opens or closes a panel. |
| `position` | `'start' \| 'end'` | `'end'` | The edge it sits on. It follows the layout direction, so `'start'` is on the right of a right-to-left grid. |
| `width` | `number` | `280` | Width of the open panel in pixels. |
| `savedFilters` | `boolean \| SavedFiltersConfig` | off | Shows the saved filters list at the top of the filters panel. It is the list of `rowOptions.savedFilters`, with the same `storageKey`, `storage` and `onChange`, and it raises `cobalt-saved-filters-change`. `true` keeps the list in memory. |
| `filterExpression` | `boolean` | `false` | Shows the filter expression box at the top of the filters panel, as `rowOptions.filterExpression` does. |

The panels are those of the React grid:

- `'columns'` lists every column with a checkbox to show or hide it, buttons to move it up or down, to pin it to the left and to group by it, and a handle to drag it to another place in the list. A search box finds columns by title, and Show all and Hide all act on the columns found. Columns can be dragged from a header into the Row groups area. The Pivot mode checkbox switches pivoting on, and then each column also has buttons to use it as a value and as a column label, and the Values area holds each value with its function and the Column labels area holds the pivot columns. Every chip has a remove button.
- `'filters'` has the quick search, a search box for columns, and every filterable column with its filter editor under its name. The editor is the one of the column menu: the value list and the condition. A filter that is set shows beside the name and has a remove button. Clear filters removes all of them.
- `'pivot'` is the pivot panel of `pivot-panel`, drawn in the side bar. While it is open the panel is not drawn under the grid.
- `'groups'` is the Row groups panel: the grouped columns in order, each with a remove button, and a list to add one. It is not in the default list. The element's `groupPanelPosition` has no `'sideBar'` value, so name this panel in `panels`.

A panel of your own is `ElementSideBarPanel`: `{ key, title, icon?, render }`. `icon` is text or an element. `render` gets `{ engine, state, t, close }` when the panel opens, and returns text or a node to place in the panel, or a function that runs when the panel closes. It does not run again as the grid changes, so subscribe to `engine` for what must follow it. React nodes are not used here, as with the other options of the element.

Each tab is a button with `aria-expanded` and, while its panel is open, `aria-controls`. The strip is a vertical toolbar named by the `sideBar` key of `localeText`, and the panel is a region named by its title. The strip has one tab stop: Tab reaches the tab the focus was last on, and Up, Down, Home and End move between tabs. Escape inside a panel closes it and gives focus back to its tab, unless the app holds the panel and refuses, or the Escape is in a search box that has text, which it clears. A panel of your own whose `render` throws is closed and a notice says it could not load. A key given twice keeps the first panel. A Move up or Move down in the columns panel moves one place in the whole order even while a search hides columns, and says where the column went. When the element leaves the page and comes back, the open panel is still open, and no event is raised for it. The close button uses the `sideBarClose` key. The words of the panels are the same keys as in the React grid: `panelPivotMode`, `panelRowGroups`, `panelValues`, `panelColumnLabels`, `panelDropHere`, `panelMoveUp`, `panelMoveDown`, `panelRemove`, `panelAsValue`, `panelAsLabel`, `panelAggregation`, `searchColumns`, `showAll`, `hideAll`, `filterRemove` and `groupsPanelTitle`.

`cobalt-side-bar-change` has `{ open }`, the key of the panel now open or `null`. It is the element's `onOpenChange`. The filters panel sends `cobalt-filter-opened` and `cobalt-filter-closed` with `{ ui: 'sideBar' }` as it opens and closes, as the React grid's `onFilterOpened` does. The six wrapper packages take `sideBar` as a property and pass `openSideBar`, `closeSideBar` and `getSideBarPanel` through their handle.

Not the same as in React: there is no chat panel in the side bar, because the element's `chat` has its own panel; the strip does not hold its place while the code loads; and the width is set, not dragged.

### Kanban and calendar views in the element

`kanbanView` and `calendarView` show the rows of the grid as a Kanban board or as a calendar, in place of the table. They are parts of `<cobalt-grid>`, not separate tags, and they load the first time one is set. The Kanban board and the calendar are chunks of their own, so a page that uses one does not download the other. They are the React `KanbanView` and `CalendarView` with the same fields and the same rules. The lanes, the colours, the months, the weeks, the plans for a repeating event and what the box writes come from `@cobalt-grid/core`, and the React views run that code too.

```js
grid.kanbanView = { laneField: 'stage', titleField: 'title', subtitleField: 'owner', progressField: 'done', lanes: ['Todo', 'In Progress', 'Done'] };
grid.addEventListener('cobalt-card-move', (e) => move(e.detail.rowId, e.detail.lane));

grid.calendarView = { titleField: 'title', dateField: 'start', endField: 'end', year: 2026, month: 11, views: ['month', 'week', 'day'] };
grid.addEventListener('cobalt-item-edit', (e) => update(e.detail.rowId, e.detail.changes));
```

The board shows the rows the grid shows, so the quick search, the filters and the sort of the grid decide which cards or events appear, and the toolbar stays. The view does not change your data. It raises an event for what the user asked for, and you write it and set `rows` again, as with the React callbacks. If both properties are set, `kanbanView` is shown. Set the property to `undefined` to go back to the table.

| Event | Detail | When |
| --- | --- | --- |
| `cobalt-card-move` | `CardMoveDetail`: `{ rowId, lane, index, beforeId, swimlane?, order?, renumber? }` | A card was dropped on a lane, or moved with Alt and an arrow key, to another lane, another swimlane or another place in its lane. `lane` is the lane as the board names it, so `'Unassigned'` for the lane of cards with no value. `index`, `beforeId`, `swimlane` and `order` are the `KanbanMove` of the React view. |
| `cobalt-item-edit` | `ItemEditDetail`: `{ rowId, changes }` | The box was saved, or an event was moved or resized. `changes` holds the fields that differ. A `Date` or an ISO date comes back in the form it had, so a time of day is kept. A field the user emptied is `null`. |
| `cobalt-item-create` | `ItemCreateDetail`: `{ values }` | An item was added. `values` holds the fields filled in. You give it an id. |
| `cobalt-item-delete` | `ItemDeleteDetail`: `{ rowId }` | An item was deleted, and the user confirmed it. |

`ElementBoardAllow` is `{ move?, edit?, create?, delete? }`. Each is on unless it is `false`, and the `read-only` attribute turns them all off. Without `edit` and `delete` a card or an event cannot be opened.

`ElementKanbanView` is `{ laneField, titleField, subtitleField?, badgeField?, progressField?, lanes?, wipLimits?, wipBlock?, swimlaneField?, swimlanes?, orderField?, collapsible?, collapsedLanes?, collapsedSwimlanes?, onCollapse?, fieldLabels?, allow?, renderCard? }`. The new fields are those of the React `KanbanView` with the same meaning. See [Limits, swimlanes, order and folding](#limits-swimlanes-order-and-folding-in-the-kanbanview).

- A card is in the lane its `laneField` names. `lanes` sets the order. Any other value in the data gets a lane after them, so no card is hidden, and a card with no value is in `Unassigned`.
- `subtitleField` shows its text with initials, `badgeField` a small badge, and `progressField` a bar from 0 to 100.
- A card moves by drag, or by Alt and Left or Right Arrow to the next lane that is open. Alt and Up or Down Arrow move it up or down in its lane, and Alt, Shift and Up or Down Arrow move it to the next swimlane that is open. The arrows are turned round in right-to-left text. A move past the first or last lane, or one that changes nothing, raises no event. The move is announced to screen readers with `kanbanMoved`, `kanbanMovedSwimlane` or `kanbanReordered`. The box that opens on a card has Move up and Move down buttons in a group named by `kanbanPosition`. They raise `cobalt-card-move` as Alt and Up or Down do, and show when the board can move cards and the lane holds another card.
- Without Alt the arrows move focus: Up and Down within a lane, Left and Right to the next lane that has a card. The board has one tab stop. Enter or Space opens the box, and the plus button of a lane adds a card to it.
- `renderCard(params, host)` fills `host` with the inside of a card, or returns text or a node. Return a function to clean up. `params` is an `ElementKanbanCardParams`: `{ row, lane, title }`. The card keeps its own box, keys and drag.
- `wipLimits` shows `count/limit` on a lane and marks a lane over its limit, in its border and in its label (`kanbanLaneOver`). With `wipBlock` a move into a full lane raises no event, and a message with `role="alert"` shows above the board and is announced (`kanbanLaneFull`).
- `swimlaneField` draws a row of lanes for each swimlane, under one row of lane headings. The count in a lane heading is over every swimlane. A swimlane can be folded when `collapsible` is set, and so can a lane. A folded lane shows its name and count and takes no drop.
- `orderField` sorts the cards of a lane by a number column, and `cobalt-card-move` holds `order` for the card's new place, and `renumber` when no number fits between its neighbours (see `KanbanMove`). Without it the order of the rows is kept, `beforeId` says where the card went, and the board does not announce the new place.
- The board shows every row the grid's filters leave, on every page. The pager is hidden in a board.
- `onCollapse({ lane, collapsed })` or `onCollapse({ swimlane, collapsed })` is called when the user folds or opens one. It is a function in the property, like `renderCard`, so the wrappers need no event for it.

`ElementCalendarView` is `{ titleField, dateField, endField?, year?, month?, weekStart?, view?, views?, date?, slotMinutes?, dayStartHour?, dayEndHour?, resourceField?, resources?, recurrenceField?, exceptionField?, occurrenceScope?, locale?, fieldLabels?, allow? }`, which are the props of `CalendarView`. `year` and `month` default to the current month, and `locale` to the `locale` attribute of the element and then its `lang`. The options that set where it opens (`year`, `month`, `view`, `date`) are read once, as with the React props. Setting the property again keeps the month and the view the user is on.

- A date with a time of day makes a timed event, shown by the hour in the week and day views. A date alone is an all day event, shown in a strip.
- `views` shows a switcher of the views and a Today button. With one view there is no switcher.
- An event drags to another day in the month. In the week and day it drags to another time or column, and the bottom edge resizes it, in steps of `slotMinutes`. A click on a day, or on the plus button of a day, adds an event. A click on a free slot of the week or day adds one at that time.
- Keys: Enter or Space opens an event. Alt with Left or Right moves it a day (in the day view with `resourceField`, to the next resource), Alt with Up or Down a week in the month and a slot in the week and day, and Alt, Shift and Up or Down changes its end. The arrows are turned round in right-to-left text. Each move is announced with `calMoved`.
- With `recurrenceField` an event repeats by its RRULE text, and `exceptionField` lists the occurrences to leave out. A move, a resize or a delete of one occurrence asks which events it reaches: this one, this and following, or all. `occurrenceScope` answers that without asking. A choice the page cannot write, because `edit` or `create` is off, or there is no `exceptionField`, becomes the whole series. The writes arrive as the events above: an exception through `cobalt-item-edit` and the detached event or the new series through `cobalt-item-create`.
- With `resourceField` the day has a column for each resource, and the week has them under each day. `resources` sets their order.

Each box is a dialog with `aria-modal`. Tab stays in it, Escape closes it, and focus goes back to where it was. The month, the week and the day are named by the `calendarLabel` key, and the lanes by `kanbanLaneLabel`. The words use the `localeText` keys `kanbanUnassigned`, `kanbanBoard`, `kanbanLaneLabel`, `kanbanMoved`, `kanbanLaneLimit`, `kanbanLaneOver`, `kanbanLaneFull`, `kanbanCollapse`, `kanbanExpand`, `kanbanSwimlaneLabel`, `kanbanReordered`, `kanbanMovedSwimlane`, `kanbanPosition`, `calendarLabel`, `calMoved`, `itemAdd`, `itemAddOn`, `itemEdit`, `itemSave`, `itemCancel`, `itemDelete`, `itemDeleteConfirm`, `itemRequired`, `itemEndBeforeStart`, `calViewMonth`, `calViewWeek`, `calViewDay`, `calToday`, `calPrev`, `calNext`, `calAllDay`, `calRepeats`, `calUndated`, `calUnassigned` and the five `calScope` keys, in all 33 language packs. The six wrapper packages take both properties and the four events.

Not the same as in React: the box is drawn by the element, and the rows come from the grid's engine and not from a prop.

### Developer tools in the element

`devtools` adds a Grid devtools button to the toolbar. It opens the panel of `CobaltGridDevtools` over the end corner of the grid: the State, Timings and Events tabs described under [Developer tools](#developer-tools). The recorder that counts and times `recompute` and writes the log, and the rows of the State and Timings tabs, are the React panel's own code, from `@cobalt-grid/core`. The part loads the first time `devtools` is set or `openDevtools()` is called, so a page that does neither does not download it.

```js
grid.devtools = true; // the button appears in the toolbar
await grid.openDevtools(); // opens the panel, with or without `devtools`
await grid.closeDevtools();
```

The element has no `NODE_ENV` to check, so `devtools` is the switch: set it only in a development build. The recorder watches the engine only while the panel is open or `devtools` is set, and takes its wrapper off `recompute` when both end and when the element leaves the page. The panel is a region named Cobalt Grid devtools with a button for each tab (`aria-pressed`) and a Close devtools button. Escape closes it and returns focus to the toolbar button. Its text is in English, as the React panel's is. `PartProps` and `PartMethods` carry the types, and the six wrappers pass `devtools` and the two methods on: `devtools` in Vue, Svelte, Solid, Preact, Angular and Lit, and `openDevtools` and `closeDevtools` on the handle or component.

### Theme designer in the element

`<cobalt-theme-designer>` is the element's version of `ThemeDesigner`. It is a separate custom element in its own subpath, so a page that does not import it does not download it.

```js
import '@cobalt-grid/web-components/designer';
```

```html
<cobalt-theme-designer height="420"></cobalt-theme-designer>
```

A page with no bundler can load `@cobalt-grid/web-components/designer-bundle`, one file that holds the designer and the `<cobalt-grid>` it draws. In a framework, import the subpath once and use the tag as any custom element. It has the same three tabs as the React designer. Theme has the base, colours, controls, icon set and density, and every token with a colour picker for hex colours and a number box for pixel sizes. Grid has toggles for the attributes the element offers (`floating-filters`, `group-panel`, `row-selection`, `formula-bar`, `undo-buttons`, `export-menu`, `zoom-control` and `pagination`) and the attributes to copy. Export gives CSS, `createTheme` code that imports from `@cobalt-grid/web-components/theme`, DTCG tokens and Tokens Studio tokens, each with a copy button, and a box to import a token file. A WCAG contrast check sits under the preview. The token groups, the contrast checks, the sample rows, the export text and the token import are the React designer's code, from `@cobalt-grid/dom/theme`.

| Member | Type | Default | Description |
| --- | --- | --- | --- |
| `initial` | `CreateThemeOptions` | obsidian | The theme to start from. Setting it again replaces the theme. |
| `for`, `grid` | `string` attribute, `HTMLElement \| string` property | none | A `<cobalt-grid>` to edit, or its id. The designer then draws no preview, starts from the theme of that grid when `initial` is not set, and sets the theme and the toggled attributes on it as you edit. It puts back what the grid had when the designer is removed or given another grid. |
| `rows` | `Record<string, unknown>[]` | a sample table | The rows of the preview grid. |
| `columns` | `ElementColumn[]` | sample columns | The columns of the preview grid. Use with `rows`. |
| `height` | `number`, attribute | `380` | The height of the preview grid in pixels. |
| `theme` | `CobaltTheme` | | The theme as it is now. Read only. |
| `gridAttributes` | `string[]` | | The grid attributes that are toggled on. Read only. |
| `cobalt-theme-change` | event | | Raised when first drawn and after each change, with `{ theme, gridAttributes }` (`ThemeChangeDetail`). It bubbles and crosses the shadow root. |

The tabs follow the tab pattern: a tablist, Left and Right, Home and End move between them, and only the selected tab is in the tab order. Focus stays on a list after it changes. Colours follow the system light or dark scheme and the text sits on its own background. `defineThemeDesignerElement(tagName = 'cobalt-theme-designer')` registers the tag, and runs on import. `CobaltThemeDesignerElement` is the class. The interface is in English only, as the React designer's is.

The shared code is exported from `@cobalt-grid/dom/theme` for anyone who draws a designer of their own: `tokenOverrides(options, tokens)` (the tokens that differ from a theme made without them), `createThemeCode(options, from?)` (a `createTheme` call as source text, importing from `from`), `DESIGNER_GROUPS` (the tokens in groups by part), `contrastChecks(theme)` with `ContrastCheck` and `contrastGrade(ratio)`, `DESIGNER_FORMATS` with `DesignerFormat` and `exportDesignerTheme(format, theme, options, code)`, and `SAMPLE_ROWS` with `SAMPLE_STATUSES`, the rows and statuses of the sample table.
### Gantt view in the element

`ganttView` shows the rows as a Gantt chart in place of the table, as the React `GanttView` does. It is a view mode of `<cobalt-grid>`, like `cardView`, and not a separate tag. The code loads as the part `'gantt'`, the first time `ganttView` is set. The plan, the dates, the scale and the shape of a link are the React view's, from `@cobalt-grid/core`: see [The Gantt model](#the-gantt-model).

```js
grid.ganttView = {
  titleField: 'name',
  startField: 'start',
  endField: 'end',
  dependencyField: 'after',
  groupField: 'phase',
  progressField: 'done',
  autoSchedule: true,
};
grid.addEventListener('cobalt-gantt-shift', (e) => {
  const { rowId, start, end } = e.detail;
  grid.gridEngine.updateRow(rowId, { start, end });
});
```

The table is hidden, not removed, so the grid keeps its place and its state. The tasks are every row the grid's sort, filters and search leave, on every page: the pager is hidden in a chart, so a page size does not cut the chart. Checks for a loop in the links, the Link to box, the Depends on field of the task box and the plan's loop notice read every row of the grid, shown or not, so a link cannot close a loop through a task a filter hides. Set `ganttView` to `null` for the table again. The chart never changes your rows: it raises an event for each change, and you update the rows.

| `ElementGanttView` member | Type | Default | Description |
| --- | --- | --- | --- |
| `startField` | `string` | required | The column that holds the start of a task. A row with no readable start is listed with a No dates mark and no bar. |
| `endField` | `string` | required | The column that holds the end of a task, its last day. A task with no end takes four days. |
| `titleField` | `string` | the first shown column | The column that holds the title of a task. |
| `progressField` | `string` | none | Holds the progress, 0 to 100. Without it a bar is drawn full. |
| `groupField` | `string` | none | Holds the phase of a task. Each phase gets a summary bar and a row that collapses its tasks. |
| `ownerField` | `string` | none | Holds the owner, shown as initials. |
| `dependencyField` | `string` | none | Holds the tasks a task waits on, as `a`, `bSS`, `cFF+2` or `dSF-1`, or an array. All four link types are drawn from the right sides of the bars. |
| `milestoneField` | `string` | none | Holds true for a milestone, drawn as a diamond. |
| `constraintField`, `constraintDateField` | `string` | none | The constraint of a task (`asap`, `snet`, `fnet`, `snlt`, `fnlt`, `mso` or `mfo`) and its date. Used with `autoSchedule`. |
| `baselineStartField`, `baselineEndField` | `string` | none | The dates the task had when the baseline was set. Drawn as a thin bar under the task, with the days late or early. |
| `resourceField` | `string` | none | Holds the people or things a task needs, as `Ann, Bob:50%`, or an array. |
| `showResourceLoad` | `boolean` | `false` | Draws the load of each resource, a day at a time, below the timeline. A day over the hours of a working day is red. |
| `calendar` | `WorkCalendar` | none | The working week, the holidays and the working hours. Days off are shaded. With `workHours` the bars are drawn in working time. |
| `autoSchedule` | `boolean` | `false` | Plans the dates from the links, on working days, and works out the critical path. The chart draws the plan. An Apply schedule button raises the changes. A loop in the links, and tasks that cannot meet a constraint, are reported above the chart. |
| `zoom` | `'day' \| 'week' \| 'month'` | `'day'` | The scale. The three buttons above the chart change it. Setting it again to a new value changes it. |
| `showCriticalPath` | `boolean` | `true` | Highlights the critical path and its links. The box above the chart changes it. |
| `todayDate` | `string` | today | The day of the marker, as `YYYY-MM-DD`. |
| `weekStart` | `number` | from the `locale` attribute, else 1 | First day of the week, 0 (Sunday) to 6, for the day header. |
| `movable` | `boolean` | `true` | Lets the user move a task. `false` leaves the bars still. `allow.move` wins over it when both are set. |
| `resizable` | `boolean` | `true` | Lets the user change the start or the end of a task. `false` draws no edges. `allow.resize` wins over it when both are set. |
| `linkable` | `boolean` | `true` | Lets the user add and remove links. `false` draws no handles and the links are not buttons. `allow.link` wins over it when both are set. |
| `allow` | `ElementGanttAllow` | all on | `{ move?, resize?, link?, progress?, edit?, create?, delete? }`, each on unless it is `false`, as `allow` is on a Kanban board. `move`, `resize` and `link` are the actions of `movable`, `resizable` and `linkable`, which keep working: when a flag and its `allow` entry are both set, `allow` wins, so `{ movable: false, allow: { move: true } }` lets tasks move. `progress` shows the handle on each bar. `edit`, `create` and `delete` are the actions of the task box. The `read-only` attribute turns off every action: the box, moving, resizing, linking and progress, whatever `allow` and the flags say. |
| `fieldLabels` | `Record<string, string>` | none | Labels for the task box, by field. Without one the name of the field is used, as `Start date` for `startDate`. |

`cobalt-gantt-shift` has `{ rowId, start, end? }`, and `cobalt-gantt-schedule` has `{ changes }`. `cobalt-gantt-resize` has `{ rowId, edge, start, end }` and `cobalt-gantt-link` has `{ rowId, action, predecessorId, type, links, value }`. `cobalt-gantt-progress` has `{ rowId, progress }`. The task box raises `cobalt-item-edit`, `cobalt-item-create` and `cobalt-item-delete`, as the Kanban and calendar boards do. Their types are `GanttShiftDetail`, `GanttResizeDetail`, `GanttLinkDetail`, `GanttProgressDetail` and `GanttScheduleDetail`. The phase rows collapse and open with a click, or Enter or Space.

Keyboard: the task bars are one tab stop. Up Arrow and Down Arrow move between bars, Home and End go to the first and last, Left Arrow and Right Arrow move the task a day earlier or later, and Shift with an arrow moves it a week. Alt or Ctrl with an arrow alone is left to the browser and the system. The arrows follow time, not the layout direction, because the timeline is always drawn left to right. A wide bar also has two buttons that move it a day. The mouse moves a bar by dragging it, to whole days. A moved task is raised as `cobalt-gantt-shift` and the chart keeps the focus on it when you update the rows.

Resizing: the edges of a bar are dragged, to whole days, or to a week at the month scale, and fall on the working days of `calendar`. From the keyboard, Alt, Shift and Left or Right Arrow change the end by a day, and Ctrl as well changes the start. The new dates are raised as `cobalt-gantt-resize`. Linking: a small handle shows at each end of a bar when the row is hovered or has the focus. Drag from a handle to another bar, and the half of that bar you drop on and the end you started from give the type: end to start is finish to start, the default. A click on a handle, or L on a bar, opens the Link to box, a list of the other tasks with a link type, which is the way from the keyboard. A link is a button: click it or reach it with Tab, Up Arrow and Down Arrow move between links, and Delete removes it. A link that makes a loop, or is there already, is refused with a `role="alert"` message and no event. The checks use the rows the chart shows. The task box opens from the name of a task, Enter or a double click on its bar, or the Add button. It has the title, the dates, and the phase, owner, progress, resources and links where those fields are set. Links and resources are text such as `a, bSS+2` and `Ann, Bob:50%`, and a field that holds a list gets a list back. Links typed that make a loop are refused in the box. The scale buttons and the critical path box are ordinary controls.

Each bar is a button named by `ganttBarTitle`, with the length in days, the progress and the baseline variance. The chart is a group named by `ganttTaskPhase`. A loop in the links is a `role="alert"`, and the constraint conflicts a `role="status"`. In a right-to-left grid the task list moves to the end side and the timeline stays left to right. The text uses the `gantt*` keys of `localeText`, which every language pack has.

Progress: a small diamond handle under each bar, shown when the row is hovered or has the focus, is dragged along the bar to set how much is done, in steps of 5. On a focused bar, Alt with Up Arrow or Down Arrow sets it 10 points up or down, and a screen reader is told the new value, as `ganttProgressSet` says. A milestone has no handle. The value is raised as `cobalt-gantt-progress`, and the bar goes back until you update the rows.

Not the same as in React: the element takes no callbacks, so each action is an event, such as `cobalt-gantt-progress` for `onProgressTask`, and the task box raises `cobalt-item-edit`, `cobalt-item-create` and `cobalt-item-delete` for `onEditItem`, `onCreateItem` and `onDeleteItem`.

### Property grid in the element

`propertyGrid` shows one object as rows of names and values, with an editor for each value by its type, under headings that open and close. It is a part of `<cobalt-grid>` and not a separate tag. The element already has the theme, direction, language, height, `hide-header` and `read-only`, and a second tag would copy all of that and need a component in every wrapper. While it is set, the part draws the object in place of the rows and columns, and the toolbar, pager and status bar are hidden. Set it to `undefined` to get the rows back.

```js
grid.propertyGrid = {
  object: { title: 'Report', pages: 12, public: false, size: { width: 4 } },
  schema: {
    title: { category: 'General', description: 'Shown in the header' },
    pages: { category: 'General', min: 1, max: 99 },
    public: { category: 'Access' },
    'size.width': { label: 'Width', category: 'Look' },
  },
};
grid.addEventListener('cobalt-property-change', (e) => console.log(e.detail.object, e.detail.key));
```

`ElementPropertyGrid` is `{ object, schema?, readOnly?, nameTitle?, valueTitle?, collapsedCategories?, nameWidth? }`. The schema is the React `PropertyGrid`'s: a `PropertySpec` has `label`, `type`, `category`, `description`, `options`, `min`, `max`, `step`, `readOnly`, `format` and `validate`. `PropertyType` is `'text' | 'number' | 'boolean' | 'select' | 'date' | 'color' | 'longText'`. See [Property grid](#property-grid) for what each type does. The rules of the editors are the same code.

- The object is not changed. An edit makes a copy, shows it, and raises `cobalt-property-change` with `{ object, key, value, previous }`, where `object` is the copy. Set `propertyGrid` again with a new `object` to replace what is shown.
- A click, Enter or F2 starts an edit. A flag toggles at once, and Space toggles it from the keyboard. Enter saves and moves down, a click away saves, and Escape leaves. A value the schema refuses keeps the editor open with `aria-invalid` and the message as its title. A `select` saves on Enter or when focus leaves.
- Up Arrow, Down Arrow, Home and End move between properties and headings. The grid has `role="grid"`, and a heading is a button with `aria-expanded`.
- A heading is a row of its own with a button, not a full-width row as in React.
- `readOnly`, or the `read-only` attribute, stops all edits. `hide-header` hides the row of heads. The heads use the `propertyName` and `propertyValue` keys of `localeText`.


New parts are added through one registry. See the [README of the element package](../packages/web-components/README.md#adding-a-part).

### Not in the element

The element does not have these React grid features:

- Icon sets made of your own components. The element has the theme designer as `<cobalt-theme-designer>`: see [Theme designer in the element](#theme-designer-in-the-element). `createTheme`, the built-in icon sets by name and the design token files are in the element: see [Themes in code for the element](#themes-in-code-for-the-element).
- The headless parts (`@cobalt-grid/react/parts`). They are React hooks and components that hold the state of a grid you draw yourself, and the element is the grid, so there is nothing for it to draw. Use `gridEngine` for your own layout.
- The standalone React components `PivotPanel`, `PivotRecordsDialog` and `PivotTreeMap`, which take an engine and sit anywhere on the page. The element has the same panel, records dialog and tree map inside the grid: see `pivot-panel`, `pivot-drill-down` and `pivot-tree-map`.
- The other keys of `groupHeaders` (`render`, `icon`, `rename`, `names`, `onRename`, `onClick`), which draw React nodes or keep names in the grid. The element has `menu` and `onContextMenu`.
- The grid options `features`, `rowSelectColumn` and `rowDragColumn`. Use the column options and the attributes of the element in place of `features`.
- `cellRenderer` and `renderCell` as React nodes. The element takes DOM nodes, `mountCell` or the framework slots instead. Its `cellRenderer` property draws every cell, as the React grid's `renderCell` does. Its `headerRenderer` takes a DOM function, as `floatingFilterComponent` does: see [Your own content in the header](#your-own-content-in-the-header).
- Chunked and worker writing through `exportAs` (`background`, `onWriteProgress`). Use `exportInBackground`. Formula cells in `detailRows` are given as A1 text.
- Row selection, the context menu, the formula bar, the export menu and the Undo and Redo buttons are off until their attribute is set, so an existing page looks as it did. The editing code loads just after the grid is drawn, so an edit made in the first moments has no step to undo and is not in the audit log.
- `cellNotes`, `cellMerges` and `chartModels` are written back to their property when a user changes them. Each is controlled when its `controlled-*` attribute is set, which the wrappers do when you give the value and its onXChange prop, v-model or two-way output. See [Controlled notes, merges and charts](#controlled-notes-merges-and-charts).

### Themes in code for the element

`@cobalt-grid/web-components/theme` is a subpath, so a page that does not import it does not download it. It exports `createTheme`, `builtInThemes`, `builtInTokens`, `THEME_TOKEN_NAMES`, `TOKEN_PART`, `BUILT_IN_THEME_NAMES`, `THEME_TITLES`, `ICON_SET_NAMES`, and the token file functions `themeToDtcg`, `themesToDtcg`, `builtInThemesToDtcg`, `themesToTokensStudio`, `builtInThemesToTokensStudio` and `themeFromTokens`. They are the code of the React grid, from `@cobalt-grid/dom/theme`, and behave as in [Themes in code](#themes-in-code). In the element a theme's `icons` is `undefined` and `iconSet` keeps the name of a built-in set, since icon components are code of a framework.

`applyTheme(element, theme)` puts a theme on a `<cobalt-grid>`: the `theme` attribute, the tokens that differ from it as inline variables, `row-height` when the theme sets one, and the icon set. It returns a function that takes the theme off and puts back what the element had. `iconSetVars(name)` gives the variables of an icon set: the `bold` and `duotone` sets change `--cg-icon-stroke`, `--cg-icon-cap`, `--cg-icon-join`, `--cg-icon-closed-fill` and `--cg-icon-closed-opacity`, which the icons of the header read. The icons that only the React grid draws keep their own look.

```ts
import { createTheme, applyTheme } from '@cobalt-grid/web-components/theme';

const theme = createTheme({ base: 'alpine', accent: '#e11d48', density: 'compact', icons: 'duotone' });
const remove = applyTheme(document.querySelector('cobalt-grid'), theme);
```

### Exports

`CobaltGridElement` (the class), `defineCobaltGridElement(tagName = 'cobalt-grid')` (registers once, skips if the name is taken), `WebComponentTheme`, `LocaleText`, `ContextMenuParams`, `MenuEntry` and `PasteResult`; and the types of the exports and the import: `ElementExportShape` (`skipRow`, `processCell` and `ExportSelect`), `ExportSelect` (`rows` and `columns`), `ElementExportFormat` (the formats of `exportAs`), `ElementExportEvent` (what `onBeforeExport` and `onAfterExport` get), `GridImportOptions`, `GridImportResult`, `ImportFormat` and `ImportedWorkbook`. `ElementExportOptions`, `ElementServerExport` and `ElementXlsxOptions` type what `exportAs` takes. `ElementGroupHeaderParams` is what the group header menu is given, and `ElementOverlayAnchor` is the anchor of an `ElementOverlay`. Importing the package calls `defineCobaltGridElement()`.

## Clipboard hooks

`onBeforeCopy`, `onBeforeCut`, `onBeforePaste` and `onBeforeDelete` run before the grid acts, whether the action came from the keyboard, the context menu or a clipboard event. Each can return `false` to stop it. A copy or cut that is stopped leaves the clipboard as it was, and a cut that is stopped does not clear the cells.

| Hook | Params | Return |
| --- | --- | --- |
| `onBeforeCopy` | `{ text: string; range: CellRange }`. `text` is what will go on the clipboard. | `false` stops it |
| `onBeforeCut` | As `onBeforeCopy` | `false` stops the copy and the clearing |
| `onBeforePaste` | `{ text: string; rows: string[][]; rowIndex: number; colIndex: number }`. `rows` is the clipboard text read into cells. `rowIndex` and `colIndex` are positions in the rows and columns on show. | `false` stops it. A `string[][]` is pasted in place of `rows`. A single value in the matrix still fills a larger selection. |
| `onBeforeDelete` | `{ ranges: CellRange[] }` | `false` stops it |

`onBeforeDelete` covers the Delete and Backspace keys and Clear cells in the context menu. A cut does not call it, since it calls `onBeforeCut`.

`processCopyValue` and `processPasteValue` change one cell at a time. They run for the keyboard, the context menu and clipboard events, and for the API calls `copyRangeToTSV`, `pasteTSVAt` and `pasteMatrixAt`.

- `processCopyValue({ value, row, column, rowIndex, colIndex })` returns the value to copy. It applies to the plain text and the HTML. The guard that puts a quote in front of text starting with `=`, and the locale form of numbers, apply to what it returns.
- `processPasteValue({ value, row, column, rowIndex, colIndex })` gets the pasted text after the guard quote is removed. Return a string and the column reads it as usual: percent signs, the column's locale, dates and booleans. Return any other value to store it as it is. Return `undefined` to keep the pasted text. In a row that a paste adds, `row` is a draft that holds the cells set so far.

## Paste that adds rows

`pasteAddsRows` lets a paste that runs past the last row add rows for the rest. Pass `true` to add empty records, or a function `({ index, rowIndex }) => T` to make each record. `index` counts from 0 over the new rows of this paste.

- The new rows hold the pasted values. Cells in read-only columns are skipped, and counted in `skipped`. A row that takes no cell is not added.
- The new rows and the changes to cells already there are one undo step. `onRowsChanged` fires once, with source `'paste'`. The new cells are not sent to `onCellValueChanged`, since the rows carry them.
- `PasteResult.rowsAdded` is the number of rows added. It is absent when none were.
- Keys come from `getRowId`, then an `id` field on the record, then the positional `row-N` form. When `strictRowKeys` is on and a new row has no real key, or its key is taken, nothing is pasted. `PasteResult.refused` holds the reason and the grid shows it in a notice.
- It does nothing in server-side, grouped, tree or pivot views, where rows past the end are skipped as before. With pagination, rows are added only when the paste starts on the last page.
- In a sorted or filtered view, the new rows go at the end of the data, not at the end of what is on show. A sort puts them where their values sort, and a filter may hide them.

## Selection tools

These are off until a prop turns them on. Their code loads the first time a grid uses one. They work in the custom element too, as properties and flags: see [Features that load on demand](#features-that-load-on-demand). The element holds a paste or fill with `previewChanges`, but has no Paste special menu.

### Range handle

`rangeHandle` puts a handle at the bottom-right corner of the selection. Dragging it over cells grows or shrinks the selection, from the active cell. It takes the place of the fill handle, so Fill stays on the keyboard keys, and it works when `readOnly` is set. With the keyboard, Shift with the arrow keys, Page Up and Page Down, Home and End, or Ctrl and an arrow key grows the selection the same way. A finger drags the handle as it drags the fill handle, and the handle takes its place at the end of the line in a right to left grid.

The fill handle, which `enableFillHandle` shows, continues a series by default. Holding Ctrl or Cmd as the drag ends repeats the source cells without a series, as in Excel. Ctrl + D fills down, and the keys for the other three ways are set in `keyboardShortcuts`, see [Changing keys](#changing-keys). `previewChanges` holds a fill like a paste.

### Range highlights

`rangeHighlights` and `api.addRangeHighlight` draw ranges in a colour, like the selection. A `RangeHighlight` is `{ id, range, color, label? }`. `range` is a `CellRange`. When an end has `rowId` or `colKey` it wins over the index, so the highlight follows the row or column through a sort or filter, and is left out while that row or column is not on show. `color` is any CSS colour. A value that could load a file, such as `url()`, is dropped. `label` is read to screen readers at the first cell, and does not draw. Draw your own caption from `cellStyle` or a cell renderer if you want it seen. `api.addRangeHighlight` with an `id` that is already there replaces it. `api.removeRangeHighlight(id)` and `api.clearRangeHighlights()` take off those that were added by the API, and leave the prop alone.

```tsx
<CobaltGrid rangeHighlights={[{ id: 'late', range, color: '#e11d48', label: 'Late orders' }]} />
api.addRangeHighlight({ id: 'review', range, color: 'rgb(34 197 94)' });
```

### Copy outline

`copyOutline` draws a moving outline round the cells of the last copy or cut. It goes on Escape, on a paste or edit, and when the rows change by a sort, a filter or new data. The movement stops when the user has asked for less motion (`prefers-reduced-motion`), and the outline stays as dashes.

### Paste modes

`pasteMode` sets what a paste does with its rows.

- `'overwrite'` writes over the cells from the selection. This is the default.
- `'update'` writes each pasted row into the row on show whose key column holds the same text. The key column is `pasteKey`, or the column the paste starts in. A pasted row with no match is skipped and counted in `skipped`. When the paste does not reach the key column, every row is skipped. The first row wins when two have the same key.
- `'insert'` adds every pasted row as a new row at the end of the data, whatever is selected. `pasteAddsRows` makes the records, and without it each record is `{}`. Where `pasteAddsRows` does not work, which is server-side, grouped, tree and pivot views, the rows are skipped and counted in `skipped`.

Two more choices change what is placed, whatever the mode:

- Transpose turns the pasted rows into columns, so a copied row pastes down a column. The cell menu has it, as Paste transposed, and `pasteText` takes it as `transpose` in a `PasteSpecial`.
- `pasteSkipBlanks` leaves the cell under a blank pasted cell as it is, so an empty cell does not clear data. The cell menu has it for a single paste as Paste, skipping blanks.

The grid pastes text, so there is no choice of values or formats as in Excel. A pasted value is always written as a value.

The cell menu has Paste special, with one entry for each mode and the two choices above, for a single paste. The same placing is open to code through `pasteMatrixAt` with `PasteOptions`.

### Preview before a paste or fill

`previewChanges` holds a paste or fill back. A panel lists the cells that would change, with what they hold now and what they would hold, and the cells are marked in the grid. Enter applies the change and Escape cancels it. Escape after a fill drag puts the selection back as it was. Tab stays inside the panel, and a cancel is read out. A paste or fill that changes nothing is not held. The list is made before `onBeforeCellChange` and the validators run, so a cell they refuse can be shown and then skipped when the change is applied. `PreviewChange` is `{ rowIndex, colIndex, colKey, before, after }`. `after` is the value before the column reads it. A row that a paste would add has a `rowIndex` past the last row on show.

### Bulk actions

`bulkActions` shows a bar at the bottom of the grid while rows are selected. It says how many, and has the buttons you list, and a Clear selection button. `true` is `['export', 'delete']`.

- `'export'` runs `api.exportAs('csv', { rows: 'selected' })`.
- `'delete'` runs `api.deleteRows` on the selected ids. It is left out of a read-only grid.
- A `BulkAction` is `{ key, label, onSelect, danger? }`. `onSelect` gets a `BulkActionParams`, `{ rows, rowIds, api }`. `rows` leaves out a row that is no longer in the grid.

The bar is a toolbar. F6 in the grid moves focus to it, and the `focusBulkBar` shortcut can change the key. Left and Right move between the buttons, in the reading direction, Home and End go to the first and last, and Escape or F6 gives focus back to the grid. The buttons are at least 44 pixels square on a touch screen.

```tsx
<CobaltGrid enableRowSelection bulkActions={['export', { key: 'archive', label: 'Archive', onSelect: ({ rowIds }) => archive(rowIds) }]} />
```

### Screen readers, undo and direction

A paste says "Pasted 3 cells" and a fill says "Filled 3 cells" through the grid's live region, and the notice for cells that were skipped is read as well. A cancelled preview is read out. Every paste and every fill is one undo step, with or without a preview, and so is a paste that adds rows. The marks, the preview and the bar follow `dir`. All the text is in `localeText` and the 33 languages of the catalogue.

The props take their value as given: `rangeHighlights`, `pasteMode`, `pasteKey`, `pasteSkipBlanks`, `bulkActions`, `previewChanges`, `copyOutline` and `rangeHandle` apply on mount and when they change. None holds state the user can change, so none has a callback. `onPasteResult` reports what a paste did, and `onCellValueChanged` reports the cells of a paste or fill with the source `'paste'` or `'fill'`.

### Part-ticked tree parents

With `groupSelectsChildren`, a tree parent has a checkbox like a group row does. It shows mixed when only some of its descendants are selected. Ticking it selects every descendant, collapsed or not, and ticking it again clears them. See [Row selection](#row-selection).


## Choosing what to export

`api.exportAs(format, options)` takes a file name or an options object. The string form still works.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `filename` | `string` | `'grid-export'` | File name without the extension. |
| `rows` | `'all' \| 'selected' \| 'page'` | `'all'` | `'all'` is every row that passes the filters, in sort order. `'selected'` is the rows ticked in the row selection. `'page'` is the rows now on show, which is the current page when pagination is on. With `'selected'` and no row selected, nothing is written and the grid shows a notice. |
| `columns` | `string[]` | the visible columns | Keys of the columns to write, in the order given. Hidden columns may be listed. Keys that match no column are ignored. |
| `styles` | `boolean` | `true` | For XLSX, write the styles from `cellStyle`. |
| `allFromServer` | `boolean` | the grid's `exportAllFromServer` | Server-side grids with `rows: 'all'`. Fetches every row from the data source first, see [Exporting every row from the server](#exporting-every-row-from-the-server). |
| `maxRows` | `number` | no limit | With `allFromServer`: stop after this many rows. The file is written and a notice says it stopped. |
| `signal` | `AbortSignal` | none | With `allFromServer`: stops the fetch. No file is written. |
| `onProgress` | `(progress: { loaded: number; total?: number }) => void` | none | With `allFromServer`: called after each block. |
| `processCell` | `(params: ExportCellParams) => unknown` | none | Returns what to write in a cell, for every format. Gets `{ value, row, column, rowIndex, format }`. In the grid, `value` is what a formula computes. Text it changes is written as text, even when it starts with `=`. A cell it returns as it was given stays a formula in XLSX. A number, boolean or `Date` stays typed in XLSX. The grid's data does not change. |
| `skipRow` | `(params: ExportRowParams) => boolean` | none | Return `true` to leave a row out. Gets `{ row, rowIndex, format }`. In the grid, skipped rows are removed before formula references are written, so a formula points at the rows that are in the file. |
| `pdf` | `PdfExportOptions` | none | PDF: layout and style options, see [PDF](#pdf). They win over what the grid sets: `title`, `pageSize`, `pageLabel`, `truncatedLabel` and `rtl`. The grid sets `rtl` when its `dir` is `rtl`. |
| `background` | `boolean \| { worker?: Worker \| (() => Worker); chunkSize?: number }` | `false` | Write the file with `exportInBackground`, so the page can draw while it is made. See [Exporting in the background](#exporting-in-the-background). An XLSX that asks for merges, notes, links, pictures, group headers, outline, frozen columns or extra rows is written in one piece, as before. `signal` stops it. |
| `onWriteProgress` | `(progress: ExportProgress) => void` | none | With `background`: called as the file is made. |
| `prependRows` | `ExportExtraCell[][]` | none | XLSX: lines of text above the header, one array per row. Text stays text. |
| `appendRows` | `ExportExtraCell[][]` | none | XLSX: lines below the data. |
| `groupHeaders` | `boolean` | `false` | CSV and XLSX: one header row for each level of `groupHeader`. In XLSX the cells of a group are merged. In CSV the name is in the first column of the group. |
| `mergeCells` | `boolean` | `false` | XLSX: merge the cells that `colSpan` and `rowSpan` cover. Covered cells are not written. In the grid, the `mergedCells` the user made by hand are written too, through `merges`. |
| `merges` | `readonly CellMerge[]` | none | XLSX: merges you made by hand. A merge is found by `rowId` and `colKey` among the rows written, so rows `skipRow` leaves out are not counted. It is cut at a group or detail row and at the edge of the sheet, and left out when it touches a cell that a `colSpan` or `rowSpan` covers. Written whatever `mergeCells` is. Not in the streaming writer. |
| `notes` | `boolean` (grid), `readonly CellNote[]` (core) | none | XLSX: cell notes. In the grid, `true` writes the grid's `cellNotes`. In `exportToXlsxBytes`, pass the notes. They are written as legacy Excel notes. A note is found by `rowId` and `colKey` among the rows written, so rows `skipRow` leaves out take their notes with them. A note on a group row, an unknown row or an unknown column is left out, a later note on the same cell wins, and empty text writes none. Text is cut to 32,767 characters. Not in the streaming writer. Import does not read notes back. |
| `freezeColumns` | `number` | `0` | XLSX: freeze this many columns at the left, beside the header. `workbookToXlsxBytes` sets it from the sheet's `frozenColumns`. |
| `freezeRows` | `number` | `0` | XLSX: freeze this many data rows under the header. The header is frozen too, whatever `freezeHeader` says. `workbookToXlsxBytes` sets it from the sheet's `frozenRows`. The streaming writer ignores it. |
| `columnOutline` | `boolean` | `false` | XLSX: give each column an outline level from the depth of its `groupHeader`, so Excel can fold the group. |
| `hyperlinks` | `boolean \| (params) => string \| null \| undefined` | `false` | XLSX: link text that starts with `http://`, `https://` or `mailto:`, or the address the function returns. Other schemes are never written. At most 65,530 links. A masked column never gives a link. |
| `images` | `boolean \| (params) => string \| null \| undefined` | `false` | XLSX: put a picture in a cell that holds a `data:image/png`, `jpeg` or `gif` base64 URL, or the URL the function returns. The picture fills the cell and the cell holds no text. Pictures over 2 MB are left out. A file holds at most 1,000 pictures and 32 MiB of picture data, and later pictures are left out. A masked column never gives a picture or a link. |
| `table` | `boolean \| XlsxTableOptions` | `false` | XLSX: write the header and rows as an Excel table, with filter buttons and banded rows. `true` uses the defaults. A table needs unique header names, so titles that repeat get ` (2)`, ` (3)` and so on, in the header cells too. The table is left out when there are no rows, merged cells below the header or `detailRows`. With a table there is no `autoFilter`, since the table has its own. Not in the streaming writer. |
| `pageSetup` | `XlsxPageSetup` | none | XLSX: how the sheet prints. See [Page setup](#page-setup-headers-and-footers). |
| `protect` | `boolean \| XlsxProtection` | `false` | XLSX: protect the sheet. See [Sheet protection](#sheet-protection). Not in the streaming writer. |
| `detailRows` | `(row: GridRow<T>) => ExportExtraCell[][] \| null \| undefined` | none | CSV and XLSX: lines to write under a row, one array per line, in the columns from the second. Called for data rows, and a call that throws leaves its row without lines. In XLSX the lines are grouped under their row at one outline level deeper, so Excel can fold them. With `detailRows`, formulas are written as the text they hold and merged cells and tables are left out. In the grid, rows are written from what formulas compute. Not in the streaming writer. |
`printGrid(api, options?: PrintOptions): Promise<void>` opens the browser's print dialog for the rows and columns of a grid, as a plain table from a hidden frame. It writes no file. Pass `apiRef.current`. `PrintOptions` takes `rows`, `columns`, `processCell`, `skipRow`, `onBeforeExport`, `onAfterExport`, a `title` (default the `exportTitle` text) and `localeText`. The table holds the values stored in the rows, and takes its direction from the page. It is not part of the grid's first load.

The XLSX options above work with `exportToXlsxBytes` and `exportWorkbookToXlsxBytes` under the same names, and `shapeExport(rows, columns, shape, format)` applies `processCell` and `skipRow` to the rows and columns of any writer. The streaming XLSX writer ignores the XLSX options other than the existing ones. The grid's XLSX export switches to it above 50,000 rows, unless the export sets `mergeCells`, `notes`, `hyperlinks`, `images`, `freezeColumns`, `groupHeaders`, `prependRows`, `appendRows` or `columnOutline`.

Two props tell the app about an export. Both get the same object, and `printGrid` calls them too:

| Type | Description |
| --- | --- |
| `ExportEventParams` | `{ format, filename, options, rowCount, columnCount }`. Rows are counted after `skipRow`, and group and total rows count. |
| `ExportEvent<O>` | The same object in core, with `options` of type `O`. `startExport(format, options, rows, columns, filename, events, shape?)` runs `skipRow` and `processCell`, calls `onBeforeExport`, and returns `null` when it returned `false`, or `{ rows, columns, finish }`, taking `processCell` and `skipRow` from `shape` when it is given and from `options` when not, where `finish()` calls `onAfterExport`. |

`ExportCellParams` is `{ value, row, column, rowIndex, format }`, `ExportRowParams` is `{ row, rowIndex, format }`, `ExportShape` is `{ processCell?, skipRow? }`, `ExportKind` is `'csv' | 'xlsx' | 'json' | 'jsonl' | 'arrow' | 'parquet' | 'pdf' | 'print' | 'markdown'`, where `'print'` only comes from `printGrid` and `'markdown'` from Copy as Markdown, and `ExportExtraCell` is `string | number | boolean | null | undefined`. `isLiteralColumn(column, row?)` is true for a column made by `shapeExport` with `processCell`. With a row, it is true only when `processCell` changed that row's cell. The XLSX writer never reads the text of such a cell as a formula.

A column with `exportable: false` is never written, even when its key is in `columns`. This holds for CSV, JSON, XLSX, PDF and Copy as Markdown.

When rows are selected, the export menu adds an item for each format, labelled Export selected rows, and Copy selected rows as Markdown table. They use the `'selected'` rows and the visible exportable columns.

### Exporting every row from the server

A server-side grid holds only the rows it has loaded, so an export holds those and says so. With `allFromServer: true` in the options, or `exportAllFromServer` on the grid, the export first reads every row for the sort, filters and search now in use. `engine.fetchServerRows` does it: block after block, in order, straight from `getRows`, with the cache left alone and the grid untouched.

- A block is `blockSize` rows, or 100. The request has `groupColumns: []` and no `aggregates`, so a grouped grid exports plain rows.
- It stops when the server has no more rows, or at `maxRows`. A failed block stops it, shows the error in a notice and writes no file. Aborting `signal` stops it without a notice.
- The sort, filters and search are read once, when the export starts. A change to them while it runs does not affect it.
- The grand total row, when the grid shows one, is written as usual. The notice "Fetching all rows from the server" shows while it runs.
- Edits still waiting for the server are not in the file. The rows are what the server says now.

`fetchAllServerRows(source, query, getRowId, options?)` is the function behind `engine.fetchServerRows`, for a data source and a query you hold yourself. `ServerFetchOptions`: `maxRows?`, `blockSize?`, `signal?` and `onProgress?`. `ServerFetchResult<T>`: `rows: GridRow<T>[]`, `complete: boolean` (false when `maxRows` stopped it) and `total?: number`.

## Excel tables, page setup and protection

These options of the XLSX writer work with `exportToXlsxBytes`, `exportWorkbookToXlsxBytes` and the grid's `exportAs('xlsx', options)`. Each sheet of a workbook has its own. None is in the streaming writer, and a grid asks for the one-piece writer when it sees one.

### Excel tables

`table: true` writes the header and rows as an Excel table. It has filter buttons, banded rows and a name that formulas in Excel can use. `XlsxTableOptions` is `{ name?: string; style?: string \| null; stripes?: boolean }`.

- `name` starts with a letter or underscore and holds letters, digits, underscores and dots. Other characters become `_`. A name that is a cell reference, such as `A1`, is not used. The default is Table1, Table2 and so on. A name another table has is made unique with `_2`, `_3`.
- `style` is the name of an Excel table style, TableStyleMedium2 by default. `null` draws none.
- `stripes` shades every second row. Default `true`.
- The header cells are text, and a name that repeats or is empty is changed in the header and the table together, to Name (2) or Column3.

### Page setup, headers and footers

`pageSetup` is an `XlsxPageSetup`. Each setting is optional.

| Setting | Type | Notes |
| --- | --- | --- |
| `orientation` | `'portrait' \| 'landscape'` | The printer's own when left out. |
| `paperSize` | `'letter' \| 'legal' \| 'tabloid' \| 'a3' \| 'a4' \| 'a5' \| number` | A number is an Excel paper size code. |
| `scale` | `number` | Percent, 10 to 400. Not used when a fit is set. |
| `fitToWidth` | `boolean \| number` | Fit to that many pages wide, or one with `true`. Rows run over as many pages as they need. |
| `fitToHeight` | `number` | With `fitToWidth`: fit to that many pages tall. Default 0, as many as needed. |
| `margins` | `XlsxMargins` | `{ left, right, top, bottom, header, footer }` in inches. The defaults are Excel's: 0.7, 0.7, 0.75, 0.75, 0.3 and 0.3. |
| `header`, `footer` | `XlsxHeaderFooter` | A string is the centre. An object is `{ left?, center?, right? }`. `{page}`, `{pages}`, `{date}`, `{time}`, `{sheet}` and `{file}` stand for what Excel fills in. Other text is kept as it is, `&` included. Each is cut to the 255 characters Excel allows. |
| `printTitles` | `boolean` | Repeat the header row at the top of each printed page. |
| `gridLines` | `boolean` | Print the grid lines. |
| `centerHorizontally`, `centerVertically` | `boolean` | Centre the sheet on the page. |

### Sheet protection

`protect: true` locks the sheet, with no password, so anyone can unprotect it in Excel. `protect` can also be an `XlsxProtection`: `{ password?: string; allow?: string[]; unlockEditable?: boolean }`.

- `password` is stored as the 16 bit hash older Excel files use. It stops accidental edits. It does not keep out someone who wants in, and it is not encryption.
- `allow` lists what people may still do on the protected sheet: `'formatCells'`, `'formatColumns'`, `'formatRows'`, `'insertColumns'`, `'insertRows'`, `'insertHyperlinks'`, `'deleteColumns'`, `'deleteRows'`, `'sort'`, `'autoFilter'` and `'pivotTables'`. Selecting cells is always allowed.
- `unlockEditable`, default `true`, leaves the cells of columns with `editable` unlocked, blank ones too. With `false` every cell is locked.

## Importing a file

`api.importFile(file, options?)` reads a file into the grid. With `fileImport` on, a file dropped on the grid is read the same way, using the prop's options. `GridImportOptions<T>` holds the settings, and `GridImportResult<T>` says what happened.

The file is read as CSV, TSV, JSON (an array of records) or XLSX. The format comes from `options.format`, then the file name, then the first bytes. For `.xls` and `.xlsb`, pass readers from `@cobalt-grid/core/legacy-excel`: `readers: { xls: importFromXls, xlsb: importFromXlsb }`. A file with no reader is refused with a message that says so.

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `name` | `string` | the file's name | For a `Blob` that has none. The extension picks the format. |
| `format` | `ImportFormat` | from name and bytes | `'csv' \| 'tsv' \| 'json' \| 'xlsx' \| 'xls' \| 'xlsb'`. |
| `mode` | `'append' \| 'replace'` | `'append'` | `'replace'` removes the grid's rows first, in the same undo step. A record whose row id is already in the grid updates that row. |
| `sheet` | `string \| number` | the first | The sheet of a spreadsheet file, by name or index. |
| `headerRow` | `boolean` | `true` | The first row names the columns. Names are matched to a column's `key` or `title`, ignoring case, and a name that matches none is left out with a warning. With `false`, the shown columns are filled in order. |
| `delimiter` | `string` | `'auto'` | CSV delimiter. |
| `readers` | `{ xls?, xlsb? }` | none | Functions `(bytes: Uint8Array) => Promise<ImportedWorkbook>`. |
| `mapRecord` | `(record, { index, fileName }) => record \| null \| undefined` | none | Change a record before it is checked. It gets the values by column key, read as the column's type. Return `null` to leave the record out. A function that throws leaves its record out with a warning. |
| `validate` | `(data: T, { index, fileName }) => string \| null \| undefined \| void` | none | Runs after the column `validators`. Return text to refuse the record. |
| `invalid` | `'skip' \| 'keep' \| 'cancel'` | `'skip'` | What to do with a record that a validator, a number or date column that cannot read its text, or `validate` refused. `'keep'` adds it and only warns. `'cancel'` adds nothing. A validator that returns a `severity: 'warning'` only warns. |
| `onBeforeImport` | `({ fileName, rows, skipped, warnings }) => boolean \| void` | none | Called with the rows about to be added. Return `false` to add nothing. |

Text in a cell is read as the column's type, as a paste does, including the column's `valueParser`. A blank cell leaves the field out.

`GridImportResult<T>` is `{ fileName, sheet?, imported, skipped, warnings, rows, cancelled }`. `rows` holds the data added. `warnings` is a list of `ImportWarning`, with `row` counting lines of data from 1, the header being row 1. `cancelled` is `true` when `invalid: 'cancel'` or `onBeforeImport` stopped the import, and then `rows` is empty.

The rows are added with one `applyTransaction` of source `'import'`, so one undo takes them back. The import is refused for a read-only grid and for a grid fed by a server. `ImportedWorkbook` is `{ sheets: Array<{ name, headers, rows }>, warnings }`, which `importFromXlsx`, `importFromXls` and `importFromXlsb` all give.

### Older Excel files

`@cobalt-grid/core/legacy-excel` reads the two older Excel formats. It is its own entry so the readers load only for a page that imports them.

| Function | Signature | Notes |
| --- | --- | --- |
| `importFromXls` | `(input: Uint8Array \| ArrayBuffer, options?: LegacyExcelOptions) => Promise<LegacyExcelResult>` | Reads a `.xls` file, the Excel 97 to 2003 binary format (BIFF8) inside an OLE compound file. Rejects a file that is not one, one from Excel 5 or 95, and one that is password protected. |
| `importFromXlsb` | `(input: Uint8Array \| ArrayBuffer, options?: LegacyExcelOptions) => Promise<LegacyExcelResult>` | Reads an `.xlsb` file, the Excel binary format (BIFF12) in a ZIP. Needs `DecompressionStream` for deflated entries. |
| `importFromExcelFile` | `(input, options?) => Promise<LegacyExcelResult>` | Looks at the bytes and reads an `.xls`, an `.xlsb` or an `.xlsx` file with the right reader. |

`LegacyExcelOptions` is `{ headerRow?: boolean; sheet?: string \| number; formulas?: 'values' \| 'text' }`, as for `importFromXlsx`. With `formulas: 'text'` a formula cell gives its formula as text, such as `=SUM(A1:A3)`, when every token and function in it is one the readers know: numbers, text, booleans, errors, cell and range references, the arithmetic, comparison, text and percent operators, brackets, the sum shortcut, and about a hundred common functions (SUM, IF, VLOOKUP, ROUND, TEXT and the like). The `.xls` reader also reads shared formulas. A formula with a name, a reference to another sheet, an array or any other function keeps its stored result, and a warning counts them. Without the option every formula cell gives its stored result. `LegacyExcelResult` is `{ sheets: XlsxImportSheet[]; warnings: ImportWarning[] }`.

What they read: sheet names and order, text, numbers, booleans, error values, and dates and times, told by their number format as in an `.xlsx` file. A formula cell gives the result stored in the file, unless `formulas: 'text'` is set. A date or time cell comes as an ISO date text. A percent comes as the number stored, so 25 percent is `0.25`, as `importFromXlsx` gives it. Chart sheets are left out of `.xls` files. What they do not read: named formulas, array formulas, styles, merged cells, notes, pictures, charts, hidden state, and a rich text run, which is read as plain text. The `.xls` reader follows the BIFF8 record layout and was checked against a file written by another program. The `.xlsb` reader was checked against files built from the format specification only.

### Excel 2003 XML

`exportToExcelXml(rows, columns, options?)` and `exportWorkbookToExcelXml(sheets)` write the older Excel XML, "XML Spreadsheet 2003", as a string. Excel 2003 and later open it. A formula is written as the text it holds, so pass rows whose formulas are worked out. The grid does this for `exportAs('xml2003')`. Dates, numbers and booleans are typed cells. `ExcelXmlOptions` is `ExcelXmlSheetOptions` plus `sheetName?: string` (default `CobaltGrid`). `ExcelXmlSheetOptions` is `{ headerStyle?: boolean; freezeHeader?: boolean; columnWidths?: boolean; prependRows?: ExportExtraCell[][]; appendRows?: ExportExtraCell[][] }`. `ExcelXmlSheet<T>` adds `name`, `rows` and `columns`. It writes no styles from `cellStyle` and no merges, links or pictures.

## XLSX cell styles

The XLSX writers turn the result of a column's `cellStyle(value, row)` into cell styles. This covers `exportToXlsxBytes`, `exportWorkbookToXlsxBytes` and the streaming writers, and so the grid's Excel export. Set `styles: false` to leave them out. A file with no `cellStyle` is the same as before. The [formats of cells](#cell-formats) are written over it, with their number format, wrap, vertical alignment and the height of the row. A column's `headerStyle` colours its header cell when it is an object.

- `color`: Font colour
- `backgroundColor`, or `background` when it is a plain colour: Solid fill
- `fontWeight` of `bold`, `bolder` or 600 and up: Bold
- `fontStyle` of `italic` or `oblique`: Italic
- `textDecoration` with `underline` or `line-through`: Underline, strike-through
- `textAlign` of `left`, `center`, `right`, `start` or `end`: Horizontal alignment. It replaces the column's `align`.
- `verticalAlign` of `top`, `middle` or `bottom`: Vertical alignment
- `whiteSpace` of `normal`, `pre-wrap` or `pre-line`: Wrapped text
- `border`, `borderTop`, `borderRight`, `borderBottom`, `borderLeft`: Borders, from the width, style and colour. Widths up to 1.5px are thin, up to 3px medium, above that thick. `dashed`, `dotted` and `double` are kept. A side with no style, or `none`, draws nothing.
- `fontSize`: Font size in points. A number or `px` is multiplied by 0.75. `pt`, `em` and `rem` are read too.
- `fontFamily`: The first named family. `serif`, `sans-serif`, `monospace` and the other generic names are skipped.

Names may be camelCase or kebab-case. Colours may be hex in 3, 4, 6 or 8 digits, `rgb()` and `rgba()` in the comma and space forms, and the basic named colours. A colour with opacity is mixed with white, since a cell has no transparency. `transparent`, `var(...)`, gradients and unknown names are ignored, and so is any other property. The number format of the column is kept. Group rows and header cells are not styled from `cellStyle`. Styles are shared: equal styles give one cell format, up to Excel's limit of 64,000.

## Paste, notices and lost data

A paste can leave cells out. `pasteTSVAt` returns `{ applied, skipped, unparsed }`, and with `pasteAddsRows` also `rowsAdded`, or `refused` when the new rows could not be made. `skipped` counts cells past the last row or column, cells that are not editable, and cells in group or detail rows. `unparsed` counts cells in a number or date column whose text could not be read. That text is still stored, since throwing away what someone typed is worse. `<CobaltGrid />` passes the counts to `onPasteResult`. When `skipped` or `unparsed` is above 0, it also shows a short notice in the corner of the grid and announces it in the live region.
A paste can leave cells out. `pasteTSVAt` returns `{ applied, skipped, unparsed }`. `skipped` counts cells past the last row or column, cells that are not editable, and cells in group or detail rows. `unparsed` counts cells in a number or date column whose text could not be read. That text is still stored, since throwing away what someone typed is worse, unless `invalidEdits` is `'block'` or `'revert'`. Then such a cell is skipped instead, as is a cell a validator rejects or `onBeforeCellChange` refuses. `<CobaltGrid />` passes the counts to `onPasteResult`. When `skipped` or `unparsed` is above 0, it also shows a short notice in the corner of the grid and announces it in the live region.

The notice clears itself after 8 seconds and has a close button. It is styled with the `--cg-*` variables (`.cg-notice`). The grid uses it for:

- a paste that skipped or kept cells as text;
- a clipboard that is not available (copy, cut or paste);
- an XLSX download that was cut (`onTruncate`);
- a download from a server-side grid, which holds only the rows loaded so far.

Text that a number or date column could not read, from a paste, an edit, a fill or an undo, gets a validation warning with severity `'warning'`, set by `isUnreadableEntry`. It sits in `validationErrors` under the cell key. It clears when the value becomes readable. A validator's own result for the cell wins. Only edited or pasted cells are checked, so a large grid does not pay for it. It never blocks an edit.

The context menu Copy and Cut use a hidden textarea and `document.execCommand('copy')` when the page has no async clipboard. Cut clears the cells only when the copy worked.

The grid's plain text copy puts a `'` in front of a text cell that is not a formula and starts with `=`, so Excel does not run it as a formula. Text that already starts with `'` and then one of those characters gets one more. The grid's own paste removes one, so a copy and paste inside the grid returns the original text. Text pasted from elsewhere that starts with `'` and then one of those characters also loses one `'`.

The CSV download writes the computed value of a formula cell. `exportToCSV` itself is unchanged and writes the stored text.

## localeText keys

Pass `localeText={{ key: 'text' }}` to override any of these. Missing keys keep the default. Placeholders written as `{name}` are replaced at runtime: `tooManyValues` and `defaultColumnTitle` take `{n}`, `announceSorted` takes `{col}` and `{dir}`, `announceFiltered` takes `{n}`, `confirmDeleteSheet` and `remoteCursorOn` take `{name}`, `changeRejected` and `announceChangeRejected` take `{message}`, and `remoteCursorsJoined` and `remoteCursorsLeft` take `{names}`. `chartLabel` takes `{title}` and `{type}`. `chartSummary` takes `{title}`, `{type}`, `{series}`, `{points}` and `{details}`. `chartBinRange` takes `{from}` and `{to}`, and names a histogram bin. `sparklineSummary` takes `{label}`, `{count}`, `{min}`, `{max}`, `{last}` and `{trend}`, which is the text of `sparklineRising`, `sparklineFalling` or `sparklineFlat`. `sparklineRange` takes `{label}`, `{count}`, `{min}` and `{max}`, and `sparklineSingle` takes `{label}` and `{value}`. `ratingLabel` takes `{n}`, `rowLabel` takes `{n}`, `ganttToday` and `itemAddOn` take `{date}`, `itemRequired` takes `{field}`, `ganttDays` takes `{n}`, and `ganttBarTitle` takes `{title}`, `{days}` and `{pct}`. `pasteNotice` takes `{applied}`, `{skipped}` and `{unparsed}`, `pasteRowsRefused` takes `{reason}`, `editReverted` takes `{message}`, `searchResults` takes `{count}`, `exportCutRows`, `exportCutCells` and `exportCutServer` take `{n}`, and `exportLoadedOnly` takes `{n}` and `{total}`. `pivotTotal` takes `{name}`, `pivotAreaFor`, `pivotMoveUp`, `pivotMoveDown` and `pivotFunctionFor` take `{field}`, `announcePivotMoved` takes `{field}` and `{area}`, `pdfPage` takes `{page}` and `{pages}`, and `pdfTruncated` takes `{shown}` and `{total}`.

`clearInput` names the clear button in the quick search, the floating filters (and their condition picker), the filter menu, the filters panel, the filter builder and the search boxes of the columns panels. It also shows in a replaced toolbar when the `search` item is used. It shows only while the box has text, and it empties the box through the same path as typing. A `localeText` object that leaves out `clearInput`, `checkAll` or `copyCell` falls back to the English text, as with any missing key.

The chart, Kanban, Gantt and calendar keys also apply when those components are used alone, through their own `localeText` prop. `copyMarkdown` is defined but is not shown anywhere at present.

| Key | Default text |
| --- | --- |
| `searchPlaceholder` | Search all columns |
| `clearFilters` | Clear filters |
| `clearInput` | Clear text |
| `checkAll` | Check all |
| `copyCell` | Copy cell |
| `showFullText` | Show all text |
| `renameGroup` | Group name |
| `undo` | Undo |
| `redo` | Redo |
| `chart` | Chart |
| `columns` | Columns |
| `export` | Export |
| `exportCsv` | CSV (.csv) |
| `exportXlsx` | Excel (.xlsx) |
| `exportJson` | JSON (.json) |
| `exportPdf` | PDF (.pdf) |
| `copyMarkdown` | Copy as Markdown table |
| `rows` | Rows |
| `of` | of |
| `selected` | Selected |
| `count` | Count |
| `sum` | Sum |
| `avg` | Avg |
| `min` | Min |
| `max` | Max |
| `page` | Page |
| `pageSize` | Rows per page |
| `firstPage` | First page |
| `prevPage` | Previous page |
| `nextPage` | Next page |
| `lastPage` | Last page |
| `loading` | Loading |
| `noRows` | No rows to show |
| `noMatches` | No rows match the current filters |
| `loadError` | Could not load rows |
| `retry` | Retry |
| `sortAsc` | Sort ascending |
| `sortDesc` | Sort descending |
| `clearSort` | Clear sort |
| `pinLeft` | Pin left |
| `pinRight` | Pin right |
| `unpin` | Unpin |
| `autosizeColumn` | Autosize this column |
| `autosizeAll` | Autosize all columns |
| `renameColumn` | Rename column |
| `addColumn` | Add column |
| `duplicateColumn` | Duplicate column |
| `removeColumn` | Remove column |
| `pinnedAreaSplitter` | Resize pinned columns |
| `pinnedAreaWider` | Widen pinned area |
| `pinnedAreaNarrower` | Narrow pinned area |
| `moveColumnLeft` | Move left |
| `moveColumnRight` | Move right |
| `setColumnWidth` | Set width… |
| `columnWidthLabel` | Width in pixels |
| `columnWidthApply` | Apply |
| `groupBy` | Group by |
| `ungroup` | Remove grouping |
| `hideColumn` | Hide column |
| `showAll` | Show all |
| `hideAll` | Hide all |
| `searchColumns` | Search columns |
| `filter` | Filter |
| `filterPlaceholder` | Filter |
| `filterProblemUnknownColumn` | This column does not exist. |
| `filterProblemUnknownOperator` | This condition is not known. |
| `filterProblemInvalidRegex` | This is not a valid pattern. |
| `filterProblemRegexTooLong` | This pattern is too long. |
| `filterProblemRegexUnsafe` | This pattern could be slow, so it is not used. |
| `filterProblemUnreadableBetween` | Enter two numbers or two dates. |
| `filterValues` | Values |
| `filterCondition` | Condition |
| `filterSearchValues` | Search values |
| `selectAll` | Select all |
| `blanks` | (Blanks) |
| `groupBlank` | (Blank) |
| `pdfPage` | Page {page} of {pages} |
| `pdfTruncated` | Showing first {shown} of {total} rows |
| `pivotAll` | All |
| `pivotTotal` | Total {name} |
| `pivotGrandTotal` | Grand Total |
| `pivotRowLabels` | Row Labels |
| `pivot` | Pivot |
| `pivotShowRecords` | Show records |
| `pivotPanelLabel` | Pivot fields |
| `pivotFields` | Fields |
| `pivotRowGroups` | Rows |
| `pivotColumnLabels` | Columns |
| `pivotValues` | Values |
| `pivotEmptyArea` | Drag a field here, or choose an area for it in the field list. |
| `pivotAreaFor` | Area for {field} |
| `pivotAreaNone` | Not used |
| `pivotMoveUp` | Move {field} up |
| `pivotMoveDown` | Move {field} down |
| `pivotFunctionFor` | Function for {field} |
| `pivotAggFirst` | First |
| `pivotAggLast` | Last |
| `pivotAggDistinct` | Distinct count |
| `pivotNeedsValue` | Add a field to Values to see the pivot. |
| `announcePivotMoved` | {field} moved to {area} |
| `pivotFilters` | Filters |
| `pivotFilterValuesFor` | Values for {field} |
| `pivotFilterAll` | (All) |
| `pivotLayoutLabel` | Row layout |
| `pivotLayoutCompact` | Compact |
| `pivotLayoutOutline` | Outline |
| `pivotLayoutTabular` | Tabular |
| `pivotGrandRowLabel` | Grand total row |
| `pivotGrandColumnLabel` | Grand total column |
| `pivotPosOff` | Off |
| `pivotPosTop` | Top |
| `pivotPosBottom` | Bottom |
| `pivotPosLeft` | Left |
| `pivotPosRight` | Right |
| `pivotHeatMap` | Heat map |
| `pivotHeatLegend` | Heat map key |
| `pivotSavedLayouts` | Saved layouts |
| `pivotLayoutName` | Layout name |
| `pivotLayoutSave` | Save |
| `pivotLayoutLoad` | Load |
| `pivotLayoutDelete` | Delete |
| `pivotLayoutChoose` | Choose a layout |
| `pivotExportXlsx` | Export to Excel |
| `pivotDrillTitle` | Records behind the cell |
| `pivotDrillCount` | {count} records |
| `pivotDrillClose` | Close |
| `pivotDrillEmpty` | No records. |
| `pivotDrillEditCell` | Edit {column} of record {id} |
| `pivotTreeMapLabel` | Tree map of {value} |
| `pivotTreeMapEmpty` | Nothing to draw. Add a row field and a value. |
| `pivotTreeMapCell` | {label}: {value} |
| `clear` | Clear |
| `and` | and |
| `tooManyValues` | Showing the first {n} values. Search to narrow. |
| `opContains` | Contains |
| `opNotContains` | Does not contain |
| `opEquals` | Equals |
| `opNotEquals` | Does not equal |
| `opStartsWith` | Starts with |
| `opEndsWith` | Ends with |
| `opGt` | Greater than |
| `opGte` | Greater than or equal |
| `opLt` | Less than |
| `opLte` | Less than or equal |
| `opBetween` | Between |
| `opBefore` | Before |
| `opAfter` | After |
| `opIsEmpty` | Is blank |
| `opIsNotEmpty` | Is not blank |
| `opRegex` | Matches regex |
| `copy` | Copy |
| `copyWithHeaders` | Copy with headers |
| `copyRows` | Copy selected rows |
| `columnTotal` | Total |
| `totalNone` | None |
| `totalMedian` | Median |
| `totalStdDev` | Standard deviation |
| `totalVariance` | Variance |
| `totalRange` | Range |
| `totalDistinct` | Distinct count |
| `totalUnique` | Unique values |
| `cut` | Cut |
| `paste` | Paste |
| `clearCells` | Clear cells |
| `insertRowAbove` | Insert row above |
| `insertRowBelow` | Insert row below |
| `deleteRows` | Delete rows |
| `chartRange` | Chart selection |
| `groupPanelHint` | Drag a column header here to group rows |
| `groupsPanelTitle` | Row groups |
| `groupsAddColumn` | Add a group |
| `treeLoadFailed` | Could not load. Select to try again. |
| `selectAllRows` | Select all rows |
| `selectRow` | Select row |
| `dragRow` | Drag to reorder |
| `announceRowMoved` | Row moved to position {pos} of {total} |
| `announceRowsMoved` | {count} rows moved. The first is now at position {pos}. |
| `announceRowsNotMoved` | The rows cannot be moved. |
| `swipeActionsLabel` | Row actions |
| `pullToRefresh` | Pull to refresh |
| `releaseToRefresh` | Release to refresh |
| `refreshing` | Refreshing |
| `refreshNow` | Refresh |
| `liveUpdatesPause` | Pause live updates |
| `liveUpdatesResume` | Resume live updates |
| `liveUpdatesWaiting` | Updates waiting: {count} |
| `announceLiveUpdatesPaused` | Live updates paused. |
| `announceLiveUpdatesResumed` | Live updates resumed. Updates applied: {count}. |
| `voiceStart` | Start voice input |
| `voiceStop` | Stop voice input |
| `voiceListening` | Listening |
| `voiceUnavailable` | Voice input is not available in this browser |
| `askLabel` | Ask in plain words |
| `askPlaceholder` | Describe a filter in plain words |
| `askRun` | Apply |
| `askWorking` | Working |
| `askApplied` | Applied: {summary} |
| `askFailed` | Could not apply that: {message} |
| `chatTitle` | Ask the grid |
| `chatPlaceholder` | Ask about your data |
| `chatSend` | Send |
| `chatThinking` | Thinking |
| `chatUndo` | Undo |
| `chatEmpty` | Ask for a filter, a sort, a group, a selection, a summary or a chart. |
| `chatError` | The assistant could not answer: {message} |
| `chatYou` | You |
| `chatAssistant` | Assistant |
| `resizeRow` | Drag to resize the row. Double click to reset it. |
| `announceRowHeight` | Row height {n} pixels |
| `announceRowHeightCleared` | Row height reset |
| `density` | Density |
| `densityCompact` | Compact |
| `densityStandard` | Standard |
| `densityComfortable` | Comfortable |
| `announceDensity` | Row density: {name} |
| `pinRowTop` | Pin to top |
| `pinRowBottom` | Pin to bottom |
| `unpinRow` | Unpin row |
| `unpinAllRows` | Unpin all rows |
| `loadMore` | Load more |
| `sortBy` | Sort by |
| `loadingMore` | Loading more |
| `draftRowPlaceholder` | New row |
| `draftRowAdd` | Add row |
| `draftRowUnreadable` | not a valid value |
| `indexBar` | Jump to letter |
| `indexBarOther` | Other characters |
| `addColumn` | Add column |
| `cutRows` | Cut rows |
| `pasteRowsAbove` | Paste rows above |
| `pasteRowsBelow` | Paste rows below |
| `moveRowUp` | Move row up |
| `moveRowDown` | Move row down |
| `fillDown` | Fill down |
| `fillUp` | Fill up |
| `fillRight` | Fill right |
| `fillLeft` | Fill left |
| `selectToHere` | Select to here |
| `rowTaller` | Make row taller |
| `rowShorter` | Make row shorter |
| `rowResetHeight` | Reset row height |
| `expandGroup` | Expand group |
| `collapseGroup` | Collapse group |
| `expandAllGroups` | Expand all groups |
| `collapseAllGroups` | Collapse all groups |
| `hideGroupColumns` | Hide group columns |
| `autosizeGroupColumns` | Autosize group columns |
| `toggleGroup` | Expand or collapse |
| `toggleDetail` | Show or hide details |
| `columnMenu` | Column menu |
| `formulaPlaceholder` | Select a cell, or type a formula such as =SUM(B1:B5) |
| `fillHandle` | Drag to fill |
| `rangeHandle` | Drag to change the selection |
| `pasteSpecial` | Paste special |
| `pasteOverwrite` | Overwrite cells |
| `pasteUpdate` | Update matching rows |
| `pasteInsert` | Insert as new rows |
| `pasteTranspose` | Paste transposed |
| `pasteSkipBlanks` | Paste, skipping blanks |
| `announcePreviewCancelled` | Change cancelled |
| `previewTitle` | {count} cells will change |
| `previewHint` | Enter to apply, Escape to cancel |
| `previewRow` | Row |
| `previewColumn` | Column |
| `previewFrom` | Now |
| `previewTo` | New |
| `previewMore` | and {count} more |
| `previewApply` | Apply |
| `previewCancel` | Cancel |
| `bulkSelected` | {count} selected |
| `bulkDelete` | Delete |
| `bulkExport` | Export |
| `bulkClear` | Clear selection |
| `bulkLabel` | Actions for the selected rows |
| `announceSorted` | Sorted by {col} {dir} |
| `announceSortCleared` | Sort cleared |
| `announceFiltered` | {n} rows shown |
| `clipboardFailed` | The clipboard is not available. Use the keyboard, or a secure (https) page. |
| `cannotReadNumber` | Could not read this as a number. The text was kept. |
| `cannotReadDate` | Could not read this as a date. The text was kept. |
| `cannotReadDateTime` | Could not read this as a date and time. The text was kept. |
| `cannotReadTime` | Could not read this as a time. The text was kept. |
| `cannotReadBigInt` | Could not read this as a whole number. The text was kept. |
| `cannotReadObject` | Could not read this as JSON. The text was kept. |
| `rowActionsMore` | More actions |
| `filterTime` | Time |
| `loadFailed` | Part of the grid could not be loaded. Check your connection and try again. |
| `zoom` | Zoom |
| `zoomReset` | Back to 100% |
| `noticeDismiss` | Dismiss |
| `pasteNotice` | Pasted {applied} cells. {skipped} skipped, {unparsed} kept as text because they could not be read. |
| `exportCutRows` | Export cut short: {n} rows did not fit in the file. |
| `exportCutCells` | Export cut short: {n} cells were cut to 32,767 characters. |
| `exportLoadedOnly` | Only the {n} of {total} rows loaded so far were exported. |
| `exportFetching` | Fetching all rows from the server |
| `exportCutServer` | The export stopped at {n} rows. |
| `announceColumnMoved` | Moved {col} to position {n} |
| `announceColumnResized` | {col} width {n} pixels |
| `announceGroupCollapsed` | {group} collapsed |
| `announceGroupExpanded` | {group} expanded |
| `changePending` | Saving |
| `rowsOutOfPlace` | {n} rows out of place |
| `changeRejected` | Rejected: {message} |
| `announceChangeRejected` | Change rejected: {message} |
| `changedElsewhere` | Changed by someone else |
| `undoDropped` | Not undone: this cell was changed by someone else |
| `announceChangedElsewhere` | {col} was changed by someone else while you were editing |
| `ascending` | ascending |
| `descending` | descending |
| `toolbarLabel` | Grid toolbar |
| `defaultColumnTitle` | Col {n} |
| `formulaLabel` | Formula |
| `formulaProblem` | The formula cannot be saved. {detail} |
| `sheetTabsLabel` | Sheets |
| `addSheet` | Add sheet |
| `sheetActions` | Sheet actions |
| `renameSheet` | Rename |
| `duplicateSheet` | Duplicate |
| `deleteSheet` | Delete |
| `moveSheetLeft` | Move left |
| `moveSheetRight` | Move right |
| `sheetNameLabel` | Sheet name |
| `sheetNameEmpty` | Enter a name |
| `sheetNameTooLong` | Use 31 characters or fewer |
| `sheetNameInvalid` | A name cannot contain \ / ? * [ ] : |
| `sheetNameApostrophe` | A name cannot start or end with an apostrophe |
| `sheetNameDuplicate` | That name is already in use |
| `confirmDeleteSheet` | Delete the sheet "{name}"? This cannot be undone. |
| `importWorkbook` | Import workbook |
| `exportWorkbook` | Export workbook |
| `importWorkbookFailed` | Could not read that workbook |
| `importDone` | Imported {n} rows. |
| `importSkipped` | {n} left out. |
| `importFailed` | Could not import the file |
| `importCancelled` | Nothing was imported |
| `remoteCursorOn` | {name} is on this cell |
| `remoteCursorsJoined` | {names} joined |
| `remoteCursorsLeft` | {names} left |
| `chartTitle` | Integrated Chart |
| `chartLegend` | Legend |
| `chartSeriesValue` | Value |
| `chartNoData` | No numeric data to plot |
| `chartTruncated` | Showing the first 5,000 points only |
| `chartTypeBar` | bar |
| `chartTypeLine` | line |
| `chartTypeArea` | area |
| `chartTypePie` | pie |
| `chartTypeScatter` | scatter |
| `chartClose` | Close chart |
| `chartLabel` | {title}, {type} chart |
| `chartSummary` | {title}. {type} chart with {series} series and {points} points. {details}. |
| `ratingLabel` | {n} / 5 |
| `sparklineLabel` | Sparkline |
| `sparklineSummary` | {label}, {count} points, from {min} to {max}, last {last}, {trend} |
| `sparklineSingle` | {label}, {value} |
| `sparklineRange` | {label}, {count} values, from {min} to {max} |
| `sparklineRising` | rising |
| `sparklineFalling` | falling |
| `sparklineFlat` | flat |
| `rowLabel` | Row {n} |
| `exportSheetName` | Data |
| `exportTitle` | Grid export |
| `kanbanUnassigned` | Unassigned |
| `ganttEmpty` | No scheduled items to display. |
| `ganttTaskPhase` | Task / Phase |
| `ganttOwner` | Owner |
| `ganttDone` | Done |
| `ganttScale` | Timeline Scale: |
| `ganttZoomDay` | Day |
| `ganttZoomWeek` | Week |
| `ganttZoomMonth` | Month |
| `ganttCritical` | Highlight Critical Path & Dependencies |
| `ganttToday` | Today ({date}) |
| `ganttMilestone` | Milestone |
| `ganttDays` | {n}d |
| `ganttBarTitle` | {title} ({days} · {pct}%) — drag horizontally to reschedule |
| `ganttShiftEarlier` | Shift 1 day earlier |
| `ganttShiftLater` | Shift 1 day later |
| `ganttGeneral` | General |
| `ganttNoDates` | No dates |
| `ganttApplySchedule` | Apply schedule ({n}) |
| `ganttCycle` | Circular dependency: {path} |
| `ganttConflicts` | {n} tasks cannot meet their date constraint: {tasks} |
| `ganttBaseline` | Baseline |
| `ganttVariance` | Against baseline: start {start}d, finish {finish}d |
| `ganttResources` | Resources |
| `ganttOverloaded` | Overloaded |
| `ganttPeakHours` | peak {n}h |
| `ganttLoadTitle` | {resource}: {hours}h |
| `ganttLinkTo` | Link {title} to... |
| `ganttLinkTask` | Task |
| `ganttLinkType` | Link type |
| `ganttLinkFS` | Finish to start |
| `ganttLinkSS` | Start to start |
| `ganttLinkFF` | Finish to finish |
| `ganttLinkSF` | Start to finish |
| `ganttLinkLabel` | {from} to {to}, {type}. Press Delete to remove it. |
| `ganttLinkLoop` | That link would make a loop: {path} |
| `ganttLinkExists` | Those two tasks are linked already |
| `ganttLinkHandle` | Drag to another task to link them |
| `ganttResizeStart` | Drag to change the start |
| `ganttResizeEnd` | Drag to change the end |
| `ganttProgressHandle` | Drag to set percent complete |
| `ganttProgressSet` | {title}: {pct}% complete |
| `ganttMoved` | {title} moved to {start} to {end} |
| `ganttMovedStart` | {title} moved to {start} |
| `ganttResized` | {title} now runs {start} to {end} |
| `rowNumbersCorner` | Select all cells |
| `pasteRowsRefused` | Nothing was pasted. The new rows could not be made: {reason} |
| `exportSelectedRows` | Export selected rows |
| `copySelectedMarkdown` | Copy selected rows as Markdown table |
| `exportNoneSelected` | Select at least one row to export. |
| `pageAll` | All |
| `pagerLabel` | Pages |
| `goToPage` | Go to page {n} |
| `editReverted` | Not saved. {message} |
| `searchLoading` | Loading options |
| `searchEmpty` | No matches |
| `searchError` | Could not load the options. Press Enter to try again. |
| `searchRetry` | Try again |
| `searchResults` | {count} options |
| `or` | or |
| `filterAddCondition` | Add condition |
| `filterRemoveCondition` | Remove condition |
| `filterJoin` | Join conditions with |
| `filterEditInMenu` | Several conditions. Edit them in the filter menu. |
| `findLabel` | Find in grid |
| `findPlaceholder` | Find |
| `findCount` | {current} of {total} |
| `findNone` | No matches |
| `findCapped` | {n} or more |
| `findSearching` | Searching |
| `findNext` | Next match |
| `findPrev` | Previous match |
| `findClose` | Close find |
| `findCappedNote` | Search stopped at {n} matches. Narrow the text. |
| `announceEdited` | {col} set to {value} |
| `announceEmptyValue` | empty |
| `announceCellsChanged` | {n} cells changed |
| `announcePasted` | Pasted {n} cells |
| `announceFilled` | Filled {n} cells |
| `announceUndone` | Undone |
| `announceRedone` | Redone |
| `announceSelection` | {n} cells selected, {rows} by {cols} |
| `announceEditedInvalid` | {text}. Invalid: {message} |
| `announceGroupExpandedCount` | {group} expanded, {n} rows |
| `announcePage` | Page {n} of {total} |
| `changeUnsaved` | Not saved yet |
| `heldCount` | Unsaved changes: {count} |
| `heldSave` | Save changes |
| `heldRevert` | Revert changes |
| `heldSaving` | Saving |
| `heldFailed` | The changes were not saved |
| `editChecking` | Checking |
| `editCheckFailed` | The check did not pass |
| `recordEdit` | Edit record |
| `recordAdd` | Add record |
| `recordYes` | Yes |
| `recordNo` | No |
| `recordRefused` | The change was refused |
| `editorStepUp` | Increase |
| `editorStepDown` | Decrease |
| `editorSelectedCount` | {count} selected |
| `editorNoOptions` | No options |
| `editorLargeTextHint` | Enter saves. Shift and Enter adds a line. |
| `readerEdit` | Edit |
| `readerClose` | Close |
| `editorMaskFormat` | Format: {mask} |
| `filterApply` | Apply |
| `filterReset` | Reset |
| `filterCancel` | Cancel |
| `opRelative` | Relative date |
| `relToday` | Today |
| `relYesterday` | Yesterday |
| `relTomorrow` | Tomorrow |
| `relThisWeek` | This week |
| `relLastWeek` | Last week |
| `relNextWeek` | Next week |
| `relThisMonth` | This month |
| `relLastMonth` | Last month |
| `relNextMonth` | Next month |
| `relThisQuarter` | This quarter |
| `relLastQuarter` | Last quarter |
| `relNextQuarter` | Next quarter |
| `relThisYear` | This year |
| `relLastYear` | Last year |
| `relNextYear` | Next year |
| `relLast7Days` | Last 7 days |
| `relLast30Days` | Last 30 days |
| `relNext7Days` | Next 7 days |
| `relNext30Days` | Next 30 days |
| `filterProblemUnknownRelative` | This is not a date range the filter knows. |
| `filterValuesLoading` | Loading values |
| `filterValuesError` | Could not load the values. |
| `filterValueCount` | {n} rows |
| `filterRangeLow` | Lowest |
| `filterRangeHigh` | Highest |
| `filterRangeNote` | From {min} to {max} |
| `filterFrom` | From |
| `filterTo` | To |
| `filterCheckbox` | Click to cycle: any, ticked, not ticked |
| `filtersPanelNone` | No filters are set. |
| `filterRemove` | Remove filter on {column} |
| `builderAddGroup` | Add group |
| `builderRemoveGroup` | Remove group |
| `builderGroup` | Group |
| `builderEmpty` | Add a condition to start. |
| `builderColumn` | Column |
| `savedFilters` | Saved filters |
| `savedFilterName` | Name for the current filters |
| `savedFilterSave` | Save |
| `savedFilterNone` | No saved filters yet. |
| `savedFilterApply` | Apply {name} |
| `savedFilterRename` | Rename {name} |
| `savedFilterDelete` | Delete {name} |
| `savedFilterRenameDone` | Save the new name |
| `expressionLabel` | Filter expression |
| `expressionPlaceholder` | [Price] > 100 AND [Region] = "EMEA" |
| `expressionSuggestions` | Suggestions |
| `expressionUnsupported` | The filters set cannot be shown as text. Typing here replaces them. |
| `pillBarLabel` | Filters, groups and columns |
| `pillsFilters` | Filters |
| `pillsGroups` | Groups |
| `pillsColumns` | Columns |
| `pillAddColumn` | Add column |
| `pillEdit` | Edit {name} |
| `pillRemove` | Remove {name} |
| `pillHide` | Hide {name} |
| `pillMoveHint` | Alt and the arrow keys move this group |
| `pillMoveColumnHint` | Alt and the arrow keys move this column |
| `pillMoved` | {name} moved to place {n} |
| `pillSearch` | Search: {text} |
| `pillExpression` | Expression |
| `pillClose` | Close |
| `pillColumn` | Column |
| `formulaSuggestions` | Function suggestions |
| `formulaPreviewLabel` | Result of the formula |
| `noteLabel` | Cell note |
| `noteAdd` | Add note |
| `noteEdit` | Edit note |
| `noteDelete` | Delete note |
| `noteSave` | Save |
| `noteCancel` | Cancel |
| `mergeCells` | Merge cells |
| `unmergeCells` | Unmerge cells |
| `cfOpen` | Conditional formatting |
| `cfNone` | No rules |
| `cfAllColumns` | All columns |
| `cfRemove` | Remove |
| `cfColumn` | Column |
| `cfValue` | Value |
| `cfValueTo` | To |
| `cfStyle` | Format |
| `cfAdd` | Add rule |
| `cfClose` | Close |
| `cfRed` | Light red fill, dark red text |
| `cfYellow` | Light yellow fill, dark yellow text |
| `cfGreen` | Light green fill, dark green text |
| `cfBold` | Bold text |
| `cfStrike` | Strikethrough |
| `fmtBar` | Cell formatting |
| `fmtBold` | Bold |
| `fmtItalic` | Italic |
| `fmtUnderline` | Underline |
| `fmtFill` | Fill colour |
| `fmtColor` | Text colour |
| `fmtNoColor` | Automatic |
| `fmtCustom` | Custom colour |
| `fmtRed` | Red |
| `fmtOrange` | Orange |
| `fmtYellow` | Yellow |
| `fmtGreen` | Green |
| `fmtBlue` | Blue |
| `fmtPurple` | Purple |
| `fmtGrey` | Grey |
| `fmtBlack` | Black |
| `fmtWhite` | White |
| `fmtBorders` | Borders |
| `fmtBorderNone` | No borders |
| `fmtBorderAll` | All borders |
| `fmtBorderOuter` | Outside borders |
| `fmtBorderTop` | Top border |
| `fmtBorderBottom` | Bottom border |
| `fmtAlignLeft` | Align left |
| `fmtAlignCenter` | Align centre |
| `fmtAlignRight` | Align right |
| `fmtWrap` | Wrap text |
| `fmtNumber` | Number format |
| `fmtGeneral` | General |
| `fmtNumberPlain` | Number |
| `fmtCurrency` | Currency |
| `fmtPercent` | Percent |
| `fmtDate` | Date |
| `fmtClear` | Clear formatting |
| `announceFormatted` | Cells formatted: {count} |
| `fullScreen` | Full screen |
| `exitFullScreen` | Exit full screen |
| `sideBar` | Side bar |
| `sideBarClose` | Close panel |
| `panelPivotMode` | Pivot mode |
| `panelRowGroups` | Row groups |
| `panelValues` | Values |
| `panelColumnLabels` | Column labels |
| `panelDropHere` | Drag columns here |
| `panelMoveUp` | Move up |
| `panelMoveDown` | Move down |
| `panelRemove` | Remove |
| `panelAsValue` | Use as a value |
| `panelAsLabel` | Use as a column label |
| `panelAggregation` | Aggregation |
| `panelAggFirst` | First |
| `panelAggLast` | Last |
| `panelAggDistinctCount` | Distinct count |
| `chartTypeStacked` | stacked |
| `chartTypeDonut` | donut |
| `chartDownload` | Download picture |
| `chartTypeHistogram` | histogram |
| `chartTypeBubble` | bubble |
| `chartTypeRadar` | radar |
| `chartTypeWaterfall` | waterfall |
| `chartTypeTreemap` | tree map |
| `chartHistogramCount` | Count |
| `chartBinRange` | {from} to {to} |
| `chartWaterfallTotal` | Total |
| `chartClearFilter` | Clear chart filter |
| `chartSettings` | Chart settings |
| `chartBuilder` | Chart builder |
| `chartBuilderType` | Chart type |
| `chartBuilderSource` | Data from |
| `chartBuilderTitle` | Title |
| `chartBuilderCategory` | Category column |
| `chartBuilderSeries` | Series columns |
| `chartBuilderAggregation` | Combine rows by |
| `chartSourceRows` | Grid rows |
| `chartSourcePivot` | Pivot result |
| `chartAggNone` | None, one point per row |
| `chartAggSum` | Sum |
| `chartAggAvg` | Average |
| `chartAggCount` | Count |
| `chartAggMin` | Minimum |
| `chartAggMax` | Maximum |
| `chartTimeAxis` | Time axis |
| `chartBins` | Bins |
| `chartAuto` | auto |
| `chartCrossFilter` | Click to filter the grid |
| `chartApply` | Apply |
| `chartAdd` | Add chart |
| `propertyName` | Property |
| `propertyValue` | Value |
| `chartCancel` | Cancel |
| `calPrev` | Prev |
| `calNext` | Next |
| `itemAdd` | Add item |
| `itemAddOn` | Add item on {date} |
| `itemEdit` | Edit item |
| `itemSave` | Save |
| `itemCancel` | Cancel |
| `itemDelete` | Delete |
| `itemDeleteConfirm` | Confirm delete |
| `itemRequired` | {field} is needed |
| `itemEndBeforeStart` | The end is before the start |
| `calUndated` | Undated events |
| `calViewMonth` | Month |
| `calViewWeek` | Week |
| `calViewDay` | Day |
| `calToday` | Today |
| `calAllDay` | All day |
| `calRepeats` | Repeats |
| `calUnassigned` | Unassigned |
| `calScopeEdit` | Change a repeating event |
| `calScopeDelete` | Delete a repeating event |
| `calScopeOne` | This event |
| `calScopeFollowing` | This and following events |
| `calScopeAll` | All events |
| `kanbanBoard` | Board |
| `kanbanLaneLabel` | {lane}, {n} cards |
| `kanbanMoved` | {title} moved to {lane} |
| `kanbanLaneLimit` | {lane}, {n} of {limit} cards |
| `kanbanLaneOver` | {lane}, {n} of {limit} cards, over the limit |
| `kanbanLaneFull` | {lane} is full. The limit is {limit}. |
| `kanbanCollapse` | Collapse {name} |
| `kanbanExpand` | Expand {name} |
| `kanbanSwimlaneLabel` | {swimlane}, {n} cards |
| `kanbanReordered` | {title} is now number {pos} of {n} in {lane} |
| `kanbanMovedSwimlane` | {title} moved to {swimlane} |
| `kanbanPosition` | Position in lane |
| `calendarLabel` | Calendar |
| `calMoved` | {title} moved to {date} |
| `columnFooter` | Column totals |
| `calcColumnAdd` | Add calculated column |
| `calcColumnName` | Name |
| `calcColumnExpression` | Expression |
| `calcColumnHelp` | Put a column name in braces, for example {example}. Functions include IF, ROUND, SUM, MIN, MAX and UPPER. |
| `calcColumnInsert` | Insert a column into the expression |
| `calcColumnText` | The result is text |
| `calcColumnSubmit` | Add column |
| `calcColumnList` | Calculated columns |
| `calcColumnRemove` | Remove {title} |
| `calcErrEmpty` | Type an expression. |
| `calcErrSyntax` | The expression could not be read. |
| `calcErrColumn` | There is no column called {name}. |
| `calcErrFunction` | There is no function called {name}. |
| `calcErrCycle` | A column cannot use itself, even through another column. |
| `calcErrKey` | Give the column a name that no other column has. |
| `calcErrLong` | The expression is too long or too deeply nested. |

### Locale packs

Thirty-three packs ship as separate subpath exports. They are not exported from the main entry, so a pack you do not import is not bundled.

A pack is in two halves. The core half holds the strings the grid shows before any part has loaded. The lazy half holds the strings only the lazy parts show, such as the column menu, the filter panel and the chart. The lazy half is a separate file that loads with the first lazy part, the same way the English text of the parts does. A German app's first load carries the German core strings only, about 2.8 KB gzip, and the English core text the grid has anyway. The old whole pack added about 6.7 KB gzip, and Russian about 8.4 KB.

Native speakers have reviewed all 33 language packs, so each is marked `reviewed`. The status is in each pack's source file, under `_meta.review` in `packages/react/locales-src/<code>.json`, and the constant `LOCALE_REVIEW` exports it as `{ de: 'reviewed', ... }`. A status is the type `LocaleReview`, which is `'unreviewed'` or `'reviewed'`. [TRANSLATING.md](TRANSLATING.md) says how a native speaker checks a pack and changes its status.

| Code | Language | Review status |
| --- | --- | --- |
| `ar` | Arabic, right to left | Reviewed |
| `bg` | Bulgarian | Reviewed |
| `ca` | Catalan | Reviewed |
| `cs` | Czech | Reviewed |
| `da` | Danish | Reviewed |
| `de` | German | Reviewed |
| `el` | Greek | Reviewed |
| `es` | Spanish | Reviewed |
| `et` | Estonian | Reviewed |
| `fi` | Finnish | Reviewed |
| `fr` | French | Reviewed |
| `ga` | Irish | Reviewed |
| `he` | Hebrew, right to left | Reviewed |
| `hr` | Croatian | Reviewed |
| `hu` | Hungarian | Reviewed |
| `it` | Italian | Reviewed |
| `ja` | Japanese | Reviewed |
| `ko` | Korean | Reviewed |
| `lt` | Lithuanian | Reviewed |
| `lv` | Latvian | Reviewed |
| `mt` | Maltese | Reviewed |
| `nb` | Norwegian Bokmål | Reviewed |
| `nl` | Dutch | Reviewed |
| `pl` | Polish | Reviewed |
| `pt` | Portuguese | Reviewed |
| `ro` | Romanian | Reviewed |
| `ru` | Russian | Reviewed |
| `sk` | Slovak | Reviewed |
| `sl` | Slovenian | Reviewed |
| `sv` | Swedish | Reviewed |
| `tr` | Turkish | Reviewed |
| `uk` | Ukrainian | Reviewed |
| `zh` | Simplified Chinese | Reviewed |

There are two ways to use a pack. Both load the lazy half with the parts.

```tsx
import { CobaltGrid } from '@cobalt-grid/react';
import { de } from '@cobalt-grid/react/locales/de';

// By import. The core half is in your first load.
<CobaltGrid columns={columns} rows={rows} localeText={de} />;

// By code. The core half downloads on demand and the grid shows English until it arrives.
<CobaltGrid columns={columns} rows={rows} localeText="de" />;
```

By import, `de` is the core strings plus a hidden loader for the lazy half, kept under a symbol so `Object.keys(de)` lists only the core keys. The type is `LocalePack`, which is `Partial<LocaleText>` with that loader. A bundler puts the lazy half in its own chunk. By code, the type is `LocaleCode`, which is the union of the codes in the table, and nothing of the pack is in your first load. A code that is not a pack warns in development and the grid shows English. A new code loads its pack and the grid changes language.

Each pack is imported by its code: `@cobalt-grid/react/locales/fr` exports `fr`, and so on. To change a few strings, spread the pack: `localeText={{ ...de, noRows: 'Nichts da' }}`. The spread keeps the lazy half. Your strings win over the pack. Every pack keeps the `{n}`, `{col}`, `{dir}`, `{name}` and `{names}` placeholders.

`preloadLocale(code: LocaleCode): Promise<void>` loads both halves of a pack before the grid renders. Use it for server rendering and where English must not flash. After it resolves, `localeText="de"` and `localeText={de}` show the whole pack on the first render, in `renderToString` too. It never rejects, and a code that is not a pack warns in development.

```tsx
await preloadLocale('de');
const html = renderToString(<CobaltGrid columns={columns} rows={rows} localeText="de" />);
```

What changed for code that passed a whole pack. `de.someLazyKey` is no longer a property of the import, because those strings are in the lazy half, so read a string by its key from `DEFAULT_LOCALE_TEXT` or from the grid's text, not from the pack. A lazy part, the chart, `KanbanView`, `GanttView`, `CalendarView`, `IntegratedChart` and `CobaltWorkbook` show English for the strings of the lazy half until it arrives, which is a moment after the first render, then change. `preloadLocale` removes that moment. The element takes a pack as it is, see `localeText` on the element.

A pack changes text only. For Arabic and Hebrew also set `dir="rtl"` on the grid, so the layout, the arrow keys and the menus run right to left.

**Native speakers have reviewed all 33 packs.** `LOCALE_REVIEW` gives the status of each pack. When strings are added, set a pack back to `unreviewed` until a speaker checks them. The `ganttBarTitle` and `chartSummary` strings are the likeliest to read oddly, because they join several values into one sentence. Fixes are welcome as pull requests.

A test reads every file in `packages/react/src/locales`, joining the two halves of each pack. It fails when a pack lacks a key that `DEFAULT_LOCALE_TEXT` has, has a key it does not have, changes a placeholder, leaves a value empty or is mostly English. It also fails when `package.json` has no export for the pack. Add a key to `DEFAULT_LOCALE_TEXT` and every pack must get it.

## Supporting core types

Types exported from `@cobalt-grid/core` that appear in the signatures above.

| Type | Definition | Used by |
| --- | --- | --- |
| `CellValue` | `unknown` | An alias for a cell's raw value. |
| `SortDirection` | `'asc' \| 'desc'` | `SortModelItem`. |
| `CellChangeSource` | `'edit' \| 'formulaBar' \| 'toggle' \| 'paste' \| 'cut' \| 'clear' \| 'fill' \| 'undo' \| 'redo' \| 'rowEdit' \| 'revert' \| 'drag' \| 'api' \| 'cascade' \| 'spread'` | What made a cell change. `'drag'` is a row dropped into a group. `'api'` is `applyEdits`. `'cascade'` is a cell changed by another cell's `onEditCascade`. `'spread'` is a row that took its share of an edited group total. |
| `EditCascadeParams` | `{ row, column, before, after, context? }` | What `onEditCascade` is given. |
| `EditCascadeChange` | `{ rowId?: RowId; colKey: ColumnKey; value: unknown }` | One cell a cascade changes. |
| `SerializedPivotConfig` | `Omit<PivotConfig, 'processColumn'>` | The `pivot` of a `SerializedGridState`. |
| `GridRowKind` | `'data' \| 'group' \| 'detail' \| 'pinned-top' \| 'pinned-bottom' \| 'loading'` | The `kind` of a `GridRow`. |
| `RowKeyErrorCode` | `'missing-key' \| 'duplicate-key'` | The `code` of `RowKeyError`. |
| `GridListener<T>` | `(state: GridState<T>) => void` | The argument of `engine.subscribe`. |
| `GridStateSelector<T, R>` | `(state: GridState<T>) => R` | Selector passed to `engine.subscribeSelector` and `useGridSelector`. |
| `GridSelectorListener<R>` | `(next: R, prev: R) => void` | Listener passed to `engine.subscribeSelector`. |
| `GridSelectorEqualityFn<R>` | `(a: R, b: R) => boolean` | Equality check for `engine.subscribeSelector` and `useGridSelector` (default `Object.is`). |
| `SortSensitivity` | `'base' \| 'accent' \| 'case' \| 'variant'` | `SortCollationOptions.sensitivity`. |
| `SortCollationOptions` | `{ sensitivity?: SortSensitivity; caseFirst?: 'upper' \| 'lower' \| 'false'; ignorePunctuation?: boolean; numeric?: boolean }` | `ColumnDef.sortCollation`. |
| `IsBlankFn` | `(value: unknown) => boolean` | Custom blank predicate for `GridOptions.isBlank`, `ColumnDef.isBlank` and `FilterParams.isBlank`. |
| `RangeValuesOptions<T>` | `{ formatted?: boolean; includeHeaders?: boolean; raw?: boolean; getValue?: (row: GridRow<T>, col: ColumnDef<T>, rowIndex: number, colIndex: number) => unknown }` | Options for `engine.getRangeValues` and `api.getRangeValues`. |
| `RowsChangedListener<T>` | `(event: RowsChangedEvent<T>) => void` | The argument of `engine.onRowsChanged`. |
| `CellCoord` | `{ col, row, absCol?, absRow? }`, zero-based | `parseCellRef` and `formatCellRef`. `absCol` and `absRow` mark `$` references. |
| `NormalizedRange` | `{ minRow, maxRow, minCol, maxCol }` | Returned by `normalizeRange`. |
| `SelectionStats` | `{ count, numericCount, sum, avg, min, max }` | Returned by `computeSelectionStats`. `avg`, `min` and `max` are `number \| null`. |
| `TransposedResult` | `{ columns, rows }` | Returned by `transposeGrid`. |
| `AutoMergeSpan` | `{ rowSpan, covered }` | The values of the map from `computeAutoMergeSpans`. |
| `CellVisualStyle` | `{ background?, color?, fontWeight?: 'normal' \| 'bold', fontStyle?: 'normal' \| 'italic' }` | `CellFormatStore.setCellStyle` and `getCellStyle`. |
| `AIGridSchemaColumn` | `{ key, title, dataType, editable, nullable, sampleValues, options?, description? }` | The `columns` of an `AIGridSchema`. |
| `GridStateJsonSchema` | `{ $schema, title, description, type, additionalProperties, properties }` | Returned by `generateStateSchema`. Plain JSON. |
| `AIPromptActionContext<T>` | `{ prompt, rows, columns, selectedRowIds, schema }` | The argument of `AIPromptAction.run`. |
| `AIPromptActionResult` | `{ summary, changes, outputText? }` | What `AIPromptAction.run` returns. Each change is `{ rowId, colKey, before, after }`. |
| `AIPromptAction<T>` | `{ id, label, description, run }` | What `AIPromptActionRegistry.register` takes. `run` may return a promise. |
| `AgGridNodeLike` | `{ data, id? }` | A row node for the AG Grid converters. |
| `AgGridColDefLike` | AG Grid column fields such as `field`, `headerName`, `width`, `pinned` | The column shape `fromAgGridColumns` reads. See the [migration guide](MIGRATION_GUIDE.md). |
| `MuiGridColDefLike` | MUI column fields such as `field`, `headerName`, `type`, `valueOptions` | The column shape `fromMuiDataGridColumns` reads. |
| `MuiConversionOptions` | `{ columnVisibilityModel?: Record<string, boolean>, pinnedColumns?: { left?: string[], right?: string[] } }` | The second argument of `fromMuiDataGridColumns`. A `false` visibility entry hides the column. |
| `VirtualRange` | `{ startIndex, endIndex, offsetStart, totalSize, items }` | Returned by `AxisVirtualizer.getRange`. Each item is `{ index, offset, size }`. |
| `ViewportMetrics` | Scroll position, viewport size, row and centre column ranges, pinned column lists and widths | Returned by `GridVirtualizer`. |
| `AxisVirtualizerOptions` | `{ count, defaultSize, getItemSize?, overscan? }` | The `AxisVirtualizer` constructor. |
| `GridVirtualizerInput<T>` | `{ rowCount, defaultRowHeight, getRowHeight?, rowOverscan?, columns, columnWidths, pinnedColumns, defaultColumnWidth, colOverscan? }` | The `GridVirtualizer` input. |

## The sync package

`@cobalt-grid/sync` keeps a `GridEngine` in step with a server that speaks the [live data protocol](PROTOCOL.md). Its behaviour, events and limits are described in the [package README](../packages/sync/README.md). This section lists the exports. It depends only on `@cobalt-grid/core`.

### Client

| Name | Description |
| --- | --- |
| `SyncClient` | `new SyncClient(options)`. See `SyncClientOptions`. |
| `SyncClientOptions<T>` | `transport` and `table` are required. Optional: `engine`, `mode`, `clientId`, `generateKey`, `rowIdField` (default `'id'`, `null` leaves it out), `onConflict`, `pollIntervalMs` (2000), `silenceTimeoutMs` (60000), `maxLoadAttempts` (5), `staleMergeMs` (100, in `blocks` mode the milliseconds to merge stale marks before one `invalidate`, 0 for none), `backoff`, `timers`, `random`. The window options `viewport` (false) and `viewportDelayMs` (50) belong to `createServerDataSource`, see `ServerDataSourceOptions`. |
| `SyncStorage` | `{ load, save, clear }`, the `storage` option. It keeps edits that were not confirmed across a reload, as one string. Each may return a promise. Read `clientId` after `start`, since a stored one is taken up then. |
| `SyncEngine<T>` | The part of `GridEngine` the client uses. A `GridEngine` satisfies it as it is. |
| `SyncStatus` | `'idle' \| 'loading' \| 'live' \| 'offline' \| 'error' \| 'stopped'`. |
| `SyncMode` | `'rows'` keeps every row in the engine. `'blocks'` uses a server-side row model. |
| `SyncEvent` | The events from `client.subscribe`: `status`, `remote`, `rejected`, `resync`, `invalidate`, `error`. |
| `ConflictInfo` | `{ key, column, value, before, current }`, passed to `onConflict`. It returns `'discard'` or `'overwrite'`. |
| `RejectedError` | `{ code, message, column? }`, carried by a `rejected` event. |
| `ServerDataSourceOptions` | `{ blockSize?, maxCachedBlocks?, viewport?, viewportDelayMs? }` for `client.createServerDataSource`. `blockSize` defaults to 100 and is capped by the server limit. `maxCachedBlocks` defaults to 20. `viewport: true` tells a server with `features.viewport` which rows are on show, so it sends only the changes they need. The window is sent `viewportDelayMs` (default 50) after the last block the grid asked for. Blocks that leave the window are marked stale, and read again when next in view. A `shifted` change marks every block stale. Without the server feature the option does nothing. The Node reference server keeps windows in one process, at most 2,000, so behind several processes a request on another process gets every change. The PHP server has no viewport. The data source also has `pivot`, true when the server has `features.pivot`. |

### Transports

| Name | Description |
| --- | --- |
| `Transport` | The interface a transport implements: `getTableInfo`, `getBlock`, `sendMutation`, `getChanges`, and optional `setViewport`, `subscribe` and `close`. |
| `HttpTransport` | Polling over `fetch`. |
| `SseTransport` | Server-Sent Events. |
| `WebSocketTransport` | WebSocket, with mutations over the socket when it is open. |
| `HttpTransportOptions` | `baseUrl` and `table` are required. Optional: `fetch`, `headers`, `credentials`, `timeoutMs` (30000), `timers`. |
| `SseTransportOptions` | `HttpTransportOptions` plus `eventSource` and `token`. |
| `WebSocketTransportOptions` | `HttpTransportOptions` plus `webSocket` and `token`. |
| `HeaderSource` | A headers object, or a function returning one or a promise of one. Called for every request. |
| `FetchLike` | `(input: string, init?: RequestInit) => Promise<Response>`. |
| `EventSourceLike`, `EventSourceConstructor` | The part of `EventSource` that is used, and its constructor type. |
| `WebSocketLike`, `WebSocketConstructor` | The part of `WebSocket` that is used, and its constructor type. |
| `ChangesOptions` | `{ wait?, limit?, clientId? }` for `getChanges`. `wait` is a long-poll time in seconds. `clientId` names the client for a viewport. |
| `PushHandlers` | `onChange`, `onReset`, `onHeartbeat`, `onClose` and optional `onOpen`. |
| `PushSubscription` | `{ close() }`. |
| `SubscribeContext` | `{ clientId, viewport? }`. `viewport: false` says the server holds no viewports, so an SSE transport leaves `clientId` out of the request. A WebSocket always sends it. |

### Errors, timing and constants

| Name | Description |
| --- | --- |
| `TransportError` | An `Error` with `code`, `status?`, `retryAfter?`, `fatal` and a `retryable` getter. |
| `TransportErrorCode` | The protocol error codes plus `'network'`, `'timeout'`, `'bad_response'` and `'closed'`. |
| `TransportErrorInit` | `{ status?, retryAfter?, fatal? }`, the third constructor argument. |
| `Backoff` | `failure(retryAfterSeconds?)` returns the next wait in milliseconds. `success()` resets. `failureCount` is a getter. |
| `BackoffOptions` | `{ initialMs?, maxMs?, jitter?, random? }`. Defaults 1000, 30000 and 0.2. |
| `Timers` | `{ setTimeout, clearTimeout }`, injectable so tests need no real time. |
| `defaultTimers` | `Timers` backed by the global functions. |
| `PROTOCOL_VERSION` | `1`. |
| `WEBSOCKET_SUBPROTOCOL` | `'cobalt-grid.v1'`. |

### Wire types

These describe the messages in the [protocol](PROTOCOL.md). Row keys are always strings on the wire.

| Name | Description |
| --- | --- |
| `WireScalar` | `string \| number \| boolean \| null`. |
| `WireValues` | `Record<string, WireScalar>`. |
| `ColumnType` | `'text' \| 'number' \| 'boolean' \| 'date'`. |
| `KeyMode` | `'client' \| 'server' \| 'both'`. Who may choose a row key. |
| `TableColumn` | `{ key, type, nullable, editable, sortable, filterable, searchable }`. |
| `TableLimits` | `{ maxBlockSize, maxOperations, maxChanges, maxWait }`. |
| `TableFeatures` | `{ longPoll, sse, websocket, presence, regex }`, and optional `grouping`, `viewport` and `pivot`. |
| `TableInfo` | The table description: `protocol`, `table`, `keyMode`, `seq`, `columns`, `limits`, `features`. |
| `WireSortItem` | `{ colKey, direction, nullsPosition? }`. |
| `WireFilter` | `{ colKey, operator, value?, valueTo?, caseSensitive? }`. |
| `BlockRequest` | Asks for rows `startRow` to `endRow` with a sort, filters, quick search and group columns. |
| `WireRow` | `{ key, version, values }`. |
| `BlockResponse` | The rows, `totalRows` and the `seq` they were read at. For a pivot, `pivotRows` and `pivotColumns`. |
| `WirePivot` | The `pivot` of a `BlockRequest`: `rowColumns`, `pivotColumns`, `valueColumns`, `rowTotals?` and `sortColumns?`. |
| `WirePivotColumn` | A column the server made for a pivot: `key`, `title`, `groupHeader?`, `valueColumn`, `fn`, `kind` and `pivotValues`. |
| `ViewportWindow` | The rows a client has on show: `startRow`, `endRow`, `sortModel`, `filters` and `quickSearch`. |
| `ViewportMessage` | `{ type: 'viewport', table, clientId, window }`. `window` is `null` to clear. Sent with `transport.setViewport`. |
| `ViewportAck` | The server's answer: `table`, `clientId`, `seq` and `window`. |
| `Operation` | One of `set`, `add`, `remove` or `move`. |
| `Mutation` | A batch of operations with `clientId` and `mutationId`. |
| `OperationErrorCode` | `'version_conflict'`, `'unknown_row'`, `'validation_failed'`, `'forbidden'`, `'bad_request'` or `'duplicate_key'`. The client adds `'unconfirmed'` for a stored edit too old to send again. |
| `OperationResult` | The outcome of one operation. `status` is `'applied'` or `'rejected'`. |
| `MutationResult` | The results of a mutation, with the `seq` it produced, or `null`. |
| `ChangeEntry` | One change inside an event: `update`, `add`, `remove` or `move`. |
| `ChangeEvent` | A pushed change with its `seq` and the entries. |
| `ChangesReply` | Events since a `seq`, with `hasMore`. |
| `ResetReply` | Tells the client to reload. `reason` is `'expired'` or `'ahead'`. |
| `Heartbeat` | `{ type: 'heartbeat', seq }`. |
| `SubscribeMessage` | The first message on a WebSocket: `table`, `clientId` and `since`. |
| `ErrorCode` | The request error codes, such as `'unauthorized'` and `'rate_limited'`. |
| `ErrorMessage` | `{ type: 'error', code, message, mutationId? }`. |

## Framework packages

Each of these wraps the `<cobalt-grid>` element, so it has the element's features and none of the React grid's extras. Each one has its own README with a full example. Their runtime dependencies are `@cobalt-grid/core` and `@cobalt-grid/web-components`, pinned to the same version, and the framework as a peer. None of them imports the element module at load. They import it after mount, so server rendering gives an empty `<cobalt-grid>` tag.

All of them take the same props, named as on the element in camel case: `rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `rowSelection`, `contextMenu`, `contextMenuItems`, `formulaBar`, `exportMenu`, `undoButtons`, `noFillHandle`, `groupPanel`, `floatingFilters`, `rowHeight`, `locale`, `currency`, `dir`, `localeText`, `autoMergeColumns`, `serverSide`, `masterDetail`, `fileImport`, `onBeforeExport` and `onAfterExport`. They all pass on every `cobalt-*` event with its `detail`, and they give the element's methods: `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `exportJSONL`, `exportArrow`, `exportParquet`, `exportXML2003`, `exportInBackground`, `exportAs`, `print`, `importFile`, `loadFromUrl`, `hydrateFromHtmlTable`, `undo`, `redo` and the `selectedRowIds` set.
All of them take the same props, named as on the element in camel case: `rows`, `columns`, `theme`, `height`, `quickSearch`, `pagination`, `pageSize`, `editable`, `src`, `zoom`, `zoomControl`, `rowSelection`, `contextMenu`, `contextMenuItems`, `formulaBar`, `exportMenu`, `undoButtons`, `noFillHandle`, `groupPanel`, `floatingFilters`, `rowHeight`, `locale`, `currency`, `dir`, `localeText`, `autoMergeColumns`, `serverSide`, `masterDetail`, `swipeActions`, `onRefresh` and `pullToRefresh`. They all pass on every `cobalt-*` event with its `detail`, and they give the element's methods: `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `loadFromUrl`, `hydrateFromHtmlTable`, `undo`, `redo` and the `selectedRowIds` set.

| Package | Component | Rows | Events | Cells and detail |
| --- | --- | --- | --- | --- |
| `@cobalt-grid/vue` | `CobaltGrid` | `v-model:rows` | `@cobalt-cell-edit` and the rest, as emits | `cell-<key>` and `detail` slots |
| `@cobalt-grid/svelte` | `CobaltGrid` for Svelte 5 | `bind:rows` | `onCobaltCellEdit` and the rest, as callback props | `cells` and `detail` snippets |
| `@cobalt-grid/solid` | `CobaltGrid` | `rows` and `onRowsChange` | `onCobaltCellEdit` and the rest, as callback props | `cells` and `detail` functions that return Solid nodes |
| `@cobalt-grid/preact` | `CobaltGrid` | `rows` and `onRowsChange` | `onCobaltCellEdit` and the rest, as callback props | `cells` and `detail` components |
| `@cobalt-grid/angular` | `CobaltGridComponent`, selector `cobalt-grid-ng` | `[(rows)]` | `(cobaltCellEdit)` and the rest, as outputs | `cellTemplates` and `detailTemplate` |
| `@cobalt-grid/lit` | None. Use `<cobalt-grid>` in a template. | `.rows=${...}` | `@cobalt-cell-edit=${...}`, typed | `litCell` and `litDetail` |

A callback prop name is `on` plus the event name in camel case without a dash, so `cobalt-row-dblclick` is `onCobaltRowDblclick`. The Angular output is the same without `on`: `cobaltRowDblclick`.

### Exports

Every package exports the detail types of the events: `CellEditDetail`, `SortChangeDetail`, `RowClickDetail`, `RowResizedDetail`, `FilterChangeDetail`, `ZoomChangeDetail`, `CellsChangedDetail`, `RowSelectionChangeDetail`, `ExportDetail`, `ImportDetail`, `CellClickDetail`, `RowDblClickDetail`, `SelectionChangeDetail`, `PageChangeDetail`, `ColumnChangeDetail`, `ColumnFilterChangeDetail`, `GroupToggleDetail`, `ClipboardDetail`, `ScrollDetail`, `LoadDetail`, `LoadErrorDetail`, `MenuOpenDetail`, `ColumnRenamedDetail`, `ColumnsEditedDetail`, `ColumnDragOutsideDetail`, `RefreshDetail`, `SwipeActionDetail`, `CellNotesChangeDetail`, `MergeChangeDetail`, `ChartChangeDetail`, `PivotDrillDownDetail`, `PivotTreeMapClickDetail`, `PropertyChangeDetail` and `PinnedAreaChangeDetail`. They also re-exports `CellRendererParams`, `ContextMenuParams`, `GridImportOptions`, `LocaleText`, `MenuEntry`, `PasteResult`, `SwipeActions`, `RowOptions` and `WebComponentTheme`. The Vue, Svelte, Solid and Preact packages export `CobaltGridHandle`, the element methods above plus `element`.

| Name | Package | Description |
| --- | --- | --- |
| `CobaltGrid` | svelte, solid, preact | The component. |
| `CobaltGridProps` | svelte, solid, preact | The type of its props, including a callback prop for each event. |
| `CobaltGridMethods` | svelte | What `bind:this` gives: `getElement`, `getSelectedRowIds`, `setSelectedRowIds` and the element methods. |
| `CellSnippet`, `DetailSnippet` | svelte | The snippet types of `cells` and `detail`. |
| `CellComponent`, `DetailComponent` | solid, preact | The types of `cells` and `detail`. In Solid they get functions that return the params and the row. In Preact they get the params and `{ row }`. |
| `CobaltGridComponent` | angular | The standalone component. `element` is the raw element, or null on the server and before the view is ready. |
| `CellContext` | angular | What a cell template gets: `$implicit` is the value, `row` the row's data and `params` the `CellRendererParams`. |
| `DetailContext` | angular | What the detail template gets: `$implicit` is the row's data and `gridRow` the `GridRow`. |
| `defineCobaltGrid()` | lit | Loads and registers the element. Call it from `connectedCallback` or `firstUpdated`. Resolves when the element is ready. |
| `litCell(draw)` | lit | Returns `mountCell` and `unmountCell` for a column. `draw` gets the `CellRendererParams` and returns a Lit template. |
| `litDetail(draw)` | lit | Returns a function for `renderDetailRow`. `draw` gets the `GridRow` and returns a Lit template. |
| `CobaltGridEvent<K>` | lit | `CustomEvent` with the detail of event `K`. |
| `CobaltGridEventDetails` | lit | Maps each event name to its detail type. |

Importing `@cobalt-grid/lit` also types the `cobalt-grid` tag and every `cobalt-*` event for `createElement`, `querySelector` and `addEventListener`.

### Limits

Cells and detail rows drawn by Svelte, Solid and Preact are mounted in their own roots, so they do not see the context of the component that holds the grid. Pass data in through the arguments. Solid draws nothing on the server. Solid and Preact target Solid 1 and Preact 10. A Python wrapper for Dash is a source example in `examples/dash`, and is not one of these packages.

## The MCP package

`@cobalt-grid/mcp` is a command-line server first. See the [package README](../packages/mcp/README.md) for the tools and for how to add it to an assistant. It also exports the pieces it is built from, so a test or another host can use them. It has no dependencies.

| Name | Description |
| --- | --- |
| `DocStore` | `new DocStore(docsDir)`. Reads every Markdown file under the folder, and the skill file from `skills/cobalt-grid/SKILL.md` inside it or beside it. Has `docs`, `get(name)`, `search(query, limit?)` and `findApi(name, limit?)`. |
| `splitSections(doc, text)` | Splits Markdown into `Section` values, one for each heading. A line inside a code fence is never a heading. |
| `Doc` | `{ name, title, text, sections }`. |
| `Section` | `{ doc, path, heading, level, text }`. |
| `ApiHit` | `{ name, doc, section, line }`, a table row of `API.md` that names what `findApi` was asked for. |
| `ExampleStore` | `new ExampleStore(root)`. Reads the starters under `examples/starters` and the demos under `apps/demos/src/demos` of `root`, which is a clone or a folder that mirrors it. Has `examples` and `search(query, limit?)`, which returns the best matches first. |
| `Example` | `{ path, kind, title, code, trimmed }`. `path` is from the repository root. `kind` is `'starter'` or `'demo'`. `code` is the marked parts of the file, or the whole file trimmed. `trimmed` is true when `code` is shorter than the file. |
| `extractSnippets(text)` | The parts of a source file between `snippet:start` and `snippet:end` lines, each part dedented. An empty array when there are none. |
| `selectExampleFiles(root)` | The source files the build bundles, as paths from the repository root: every starter file except `main`, and each demo that has markers or is at most 8000 characters. |
| `EXAMPLE_LIMIT` | 6000. The most characters of code returned for one file. |
| `resolvePaths(argv, env, moduleDir)` | Finds the docs folder and the examples root. Order: `--docs`, `COBALT_GRID_DOCS`, the `docs` folder beside `cli.js`, then the `docs` folder of a clone. Returns a `Paths` value. |
| `Paths` | `{ docsDir, examplesRoot, source }`. `source` is `'flag'`, `'env'`, `'bundled'` or `'clone'`. |
| `handleMessage(store, message, examples?)` | Answers one JSON-RPC message, or returns nothing for a notification. Without `examples`, `get_example` reports that none are available. |
| `JsonRpcRequest`, `JsonRpcResponse` | The message shapes `handleMessage` takes and returns. |
| `PROTOCOL_VERSIONS` | The protocol versions the server speaks, newest first. |
| `SERVER_INFO` | The `name` and `version` sent in the reply to `initialize`. |

## The light React component

`CobaltGridLite` is `<cobalt-grid>` in a React component. A page that uses it downloads about 90 kB gzipped to begin with, where `<CobaltGrid />` is about 140 kB. Import it from `@cobalt-grid/react/lite`. The main entry does not import the element, and this entry does not import the React grid.

```tsx
import { useRef } from 'react';
import { CobaltGridLite, type CobaltGridLiteColumn, type CobaltGridLiteHandle } from '@cobalt-grid/react/lite';

const columns: CobaltGridLiteColumn[] = [
  { key: 'name', title: 'Name', flex: 1 },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  // A cell drawn with React. Hooks and the context of your app work in it.
  { key: 'status', title: 'Status', cellRenderer: ({ value }) => <StatusPill status={String(value)} /> },
];

export function Stock({ rows }: { rows: Row[] }) {
  const grid = useRef<CobaltGridLiteHandle>(null);
  return (
    <CobaltGridLite
      ref={grid}
      theme="alpine"
      height={420}
      rows={rows}
      columns={columns}
      showFloatingFilters
      enableRowSelection
      onCellValueChanged={(changes) => save(changes)}
      renderDetailRow={(row) => <RowNotes id={row.id} />}
    />
  );
}
```

Choose it when the first download matters more than the extras of `<CobaltGrid />`. It has the element's features: see [The custom element](#the-custom-element). It has none of the React grid's extras. What it lacks is what the element lacks, listed in [Not in the element](#not-in-the-element):

- The headless parts (`@cobalt-grid/react/parts`) and the standalone `PivotPanel`, `PivotRecordsDialog` and `PivotTreeMap`. Use `gridEngine` for your own layout.
- Plugins.
- Server-rendered grid content. It renders the host element on the server and the grid draws in the browser, so a crawler or a page with scripts off sees no rows.
- Cells and headers as React nodes in every place. Only `cellRenderer` and `renderDetailRow` draw React. A header, a floating filter or a footer is drawn with the element's DOM functions.
- Hooks such as `useCobaltGrid`, and the `apiRef` and `onGridReady` of `<CobaltGrid />`. A ref gives the element's methods and `gridEngine`.

The props use the names of `<CobaltGrid />` wherever the element has the feature, so moving between them is a rename. Where `<CobaltGrid />` names a switch `enableX` or `showX`, so does this component, and it sets the element's attribute: `showFormulaBar` sets `formula-bar`, `showFloatingFilters` sets `floating-filters`, `showGroupPanel` sets `group-panel`, `enableContextMenu` sets `context-menu`, `enableRowSelection` sets `row-selection`, `enableZoom` sets `zoom-control`, `enableFillHandle={false}` sets `no-fill-handle`, and `enableCharts`, `enableFind` and `enablePivotSwitch` set the attribute of the same name. A prop the element has under its own name keeps it: `editable`, `exportMenu`, `undoButtons`, `pullToRefresh`, `columnEvents`, `pivotPanel`, `pivotTreeMap`, `pivotDrillDown`, `enableCellNotes`, `enableMergeCells` and the other attributes of the element in camel case. The parts of the element are props too, with the names of `<CobaltGrid />`: `conditionalFormats`, `titleBar`, `popups`, `tooltips`, `overlays`, `groupHeaders`, `sideBar`, `cardView`, `alignedGrids` and the rest of `PartProps`.

| Prop | Type | Description |
| --- | --- | --- |
| `rows`, `columns` | `Array<Data \| GridRow>`, `CobaltGridLiteColumn[]` | Set on the element when they change. A column with `cellRenderer` has its cells drawn by React. |
| `engine` | `GridEngine` | An engine you made. The grid shows it and never destroys it. `rows` and `columns` are ignored while it is given. |
| `theme`, `locale`, `currency`, `dir`, `rowHeight`, `zoom`, `quickSearch`, `src`, `nonce`, `tabBehavior`, `columnResizeMode` | as the element's attributes | Written to the attribute. Only a changed value is written, so a `zoom` the user set with the mouse wheel stays until the prop changes. |
| `height` | `number \| string` | A number is pixels. A string is a CSS length. |
| `pagination`, `pageSize` | `boolean \| { pageSize?: number }`, `number` | `pagination` pages the rows. `{ pageSize }` sets `pageSize` as well. |
| `className`, `style` | as on any element | Go to the element. `id`, `title`, `data-*` and `aria-*` go to it too. |
| `localeText` | `Partial<LocaleText>` | The element's text object. It does not take a pack or a language code. |
| `renderDetailRow` | `(row: GridRow) => ReactNode` | Draws the panel of an expanded master-detail row with React. It turns master-detail on. |
| `masterDetail`, `serverSide`, `rowOptions`, `autoMergeColumns`, `fileImport`, `swipeActions`, `contextMenuItems`, `columnDragImage`, `onRefresh`, `onBeforeExport`, `onAfterExport` | as the element's properties | Set on the element. |
| `onCellValueChanged` | `(changes, source) => void` | From `cobalt-cells-changed`. |
| `onRowClicked`, `onRowDoubleClicked` | `(row: GridRow, rowIndex: number) => void` | From `cobalt-row-click` and `cobalt-row-dblclick`. |
| `onRowsChanged`, `onZoomChange`, `onPasteResult`, `onPinnedAreaChange`, `onPivotDrillDown`, `onImport`, `onColumnDragOutside` | one argument | From the element's event of the same job. The argument is the detail of the event. |
| `onCellNotesChange`, `onCellMergesChange`, `onChartModelsChange` | as in the wrappers | With `cellNotes`, `cellMerges` or `chartModels`, the value is controlled. See [Controlled notes, merges and charts](#controlled-notes-merges-and-charts). |
| One prop per event, `on` plus the event name in camel case | `(detail) => void` | A callback for every event of the element, named as in [Framework packages](#framework-packages): the event `cobalt-sort-change` calls `onCobaltSortChange`. |

Types:

| Name | Description |
| --- | --- |
| `CobaltGridLite` | The component. It takes a `ref`. |
| `CobaltGridLiteProps` | The type of its props. |
| `CobaltGridLiteColumn` | An element column with `cellRenderer?: (params: CellRendererParams) => ReactNode`. |
| `CobaltGridLiteHandle` | What the ref gives: `element`, `gridEngine` (null before the element has loaded), `selectedRowIds`, `setQuickSearch`, `exportCSV`, `exportJSON`, `exportXLSX`, `exportPDF`, `undo`, `redo`, `loadFromUrl`, `hydrateFromHtmlTable` and the other methods of the element. A method called before the element has mounted throws. |

How it draws:

- Each cell with a `cellRenderer` is drawn into the element's cell with a portal, one per mounted cell. A cell keeps its component and its state while the element recycles it for other rows during a scroll. Hooks and context from your app work in it, since the portal sits where `CobaltGridLite` sits in your tree.
- The element is loaded with a dynamic import when the component mounts in a browser, so importing the component on a server never touches `window`. Props that are not attributes are set once the element is ready. The server renders `<cobalt-grid>` with the attributes the props give, and the client renders the same markup, so it hydrates with no warning.
- It works with React 18 and 19. Properties are set through the ref and attributes are set by the component, so no version needs custom element support in React.
