# Architecture

This page explains how Cobalt Grid is built and why. It is for people who want to change the code, judge whether the design fits their data, or understand a performance figure. It describes the source as it is, including the places where a design choice costs something.

Related pages: [API reference](API.md), [Getting started](GETTING_STARTED.md), [Theming](THEMING.md), [Keyboard and mouse](KEYBOARD.md).

## Contents

1. [Package layering](#package-layering)
2. [The engine pipeline](#the-engine-pipeline)
3. [Scoped recompute and batching](#scoped-recompute-and-batching)
4. [The single-cell edit fast path](#the-single-cell-edit-fast-path)
5. [Selection that follows the row](#selection-that-follows-the-row)
6. [Sorting](#sorting)
7. [Quick search cache](#quick-search-cache)
8. [Column layout](#column-layout)
9. [The shared renderer and React](#the-shared-renderer-and-react)
10. [The server-side row model](#the-server-side-row-model)
11. [The formula engine](#the-formula-engine)
12. [XLSX and PDF writers](#xlsx-and-pdf-writers)
13. [Trade-offs](#trade-offs)

## Package layering

```text
 apps/demos            demo site, uses the packages through npm workspaces
      |
      v
+----------------------------+   +-------------------------------+
| @cobalt-grid/react         |   | @cobalt-grid/web-components   |
| <CobaltGrid />, hooks,     |   | <cobalt-grid>, Shadow DOM,    |
| charts, sparklines, views  |   | menus, filters, pager, editors|
+----------------------------+   +-------------------------------+
              \                         /
               v                       v
        +---------------------------------------+
        | @cobalt-grid/dom                      |
        | the renderer: header, rows, cells,    |
        | pinned areas, layout, base stylesheet |
        +---------------------------------------+
                           |
                           v
        +---------------------------------------+
        | @cobalt-grid/core                     |
        | GridEngine, data pipeline, virtualiser|
        | formulas, grouping, pivot, tree, SSRM |
        | history, audit, CSV / XLSX / PDF I/O  |
        | no runtime dependencies, no DOM       |
        +---------------------------------------+
```

Core holds every decision about data: what rows are visible, in what order, with what widths. It has no DOM dependency and runs under Node. `@cobalt-grid/dom` sits between core and the two UI packages. It has no framework and is the one renderer both draw with: column and zone layout, the row scale maths, the header, the recycled rows, the cells, the pinned areas, the class names and the base stylesheet. The two UI packages are thin. They create a `GridEngine`, register `createEnterprisePipelineHook()`, subscribe to it, and hand the engine to the shared view.

The split has two consequences. Anything the engine can do is available to every front end, and the engine can be tested without a browser. The React component and the custom element draw the header and the rows with the same renderer, so the markup, the classes and the keyboard and pointer behaviour of the grid body are the same in both. The custom element has nearly every feature of the React grid. The few it lacks live in React code. They are listed in [Not in the element](API.md#not-in-the-element).

Dependencies point one way. React and web-components import dom and core, dom imports core, and core imports nothing.

Code that both hosts need lives in dom or in `core/src/internal`, so it is written once. Dom holds the shared gestures (range drag, the fill handle, row resize, row drag, column drag and touch), the inline editors and the editor host, the selection tools, the find controller, the pinned area rules, the view modes, the header decorator hook and the theme code. Core holds the logic with no DOM in it: the number entry parser, the chart maths and chart data, the tree map layout, the pivot panel logic, the side bar logic, the chat session, the property grid model, the file import, the sort types and the alphanumeric ranks. Some have their own entry in `packages/core/package.json`, so a first load carries only what it uses: `internal/charts`, `internal/pivot-panel`, `internal/side-bar`, `internal/import-file`, `internal/column-rules`, `internal/state-changes`, `internal/formula-edit`, `internal/filter-compound` and `internal/filter-expression`.

## The engine pipeline

`GridEngine` keeps a `GridState` and a set of listeners. Every change to rows, sort, filter or paging runs rows through four stages:

```text
 rawRows
    |
    |  1. filterRows        column filters, compound filter, quick search
    |                        memo key: rawRows, columns, filters, compoundFilter, quickSearch
    v
 filtered
    |
    |  2. sortRows          typed key arrays, index sort
    |                        memo key: filtered, sortModel, columns
    v
 sorted
    |
    |  3. pipeline hooks    pivot, or tree, or grouping, then master-detail
    |                        runs on every row recompute, not memoised
    v
 processed  ---------------------------->  state.processedRows
    |
    |  4. paginateRows      slice for the current page
    v
 visibleRows  -------------------------->  state.visibleRows, virtualiser row count
```

Stages 1 and 2 are memoised on input identity. When a recompute finds the same arrays and settings, it reuses the previous result. So toggling a group, which only changes `grouping.expandedGroups`, reruns stage 3 and 4 and skips the filter and the sort.

Stage 3 is where features plug in. A `RowPipelineHook` has `transformRows(rows, state)` and `transformColumns(columns, state)`. `createEnterprisePipelineHook` is the one hook the grid ships. When a pivot is active it replaces the rows and columns. Otherwise it builds a tree if tree data is enabled, or groups if grouping columns are set, and then interleaves master-detail rows. Plugins can register more hooks.

Columns are computed after rows, because a pivot's columns depend on the distinct values in the filtered rows. The pivot hook finds those rows with its own filter call, with its own memo. While a pivot is on, filtering therefore runs twice: once in stage 1 and once for the columns. It is memoised, so the cost is paid only when the inputs change.

Rows carry `kind`. Stage 3 emits `group` rows (with aggregates), `detail` rows (one per open master) and tree rows. Everything downstream, from selection to export, branches on `kind` instead of keeping separate lists.

In server-side mode stages 1 to 4 are replaced by the [server-side row model](#the-server-side-row-model).

### Notification

`emit()` replaces `state` with a shallow copy whose `version` is one higher, then calls every listener. Inside an operation the engine mutates the current state object and emits once at the end. Consumers compare `version` and `dataVersion`. `dataVersion` moves only when row data changes, which lets the React renderer skip re-evaluating formulas on a scroll.

## Scoped recompute and batching

`recompute(notify, scope)` takes a scope so that cheap changes stay cheap.

| Scope | Work done | Used by |
| --- | --- | --- |
| `'columns'` | Column order, hiding, pinning, flex widths, virtualiser column table. No row work. | Resize, pin, hide, move column, viewport width |
| `'rows'` | Filter, sort, hooks, pagination, then the column pass. | Sort, cell edits, transactions, row add or remove, server blocks arriving |
| `'all'` | The same work as `'rows'`. | Filters, search, paging, grouping, pivot, tree, `setColumns` |

Only `'columns'` skips anything. The column pass always runs after the row pass, because a pivot's columns come from the row pass, so `'rows'` and `'all'` do the same work in the engine today. The difference between them shows up only inside a batch, where the engine records which kind of work is pending.

Dragging a column border sets a width on every animation frame. With scope `'columns'` that never touches the 100,000 rows behind it. A row recompute does run the column pass, which is cheap unless a pivot is active, because the pivot's `transformColumns` then reads the filtered rows.

`batch(fn)` raises a depth counter. While it is above zero, `recompute` only records what is pending and `emit` records that a notification is owed. When the outermost batch returns, the engine runs one recompute. If any row work was pending it runs `'all'`. If only column work was pending it runs `'columns'`. If only a notification was owed it emits. The grid uses this for autosize, so measuring thirty columns produces one layout pass and one render.

`applyTransaction` and `updateCells` work differently. They gather their changes into a single copy of the row array and call `recompute` once. Calling `updateCell` in a loop pays for the pipeline every time. `updateCells` or `applyTransaction` pay once.

## The single-cell edit fast path

`updateCell` is the path every typed edit takes. A naive implementation would re-filter and re-sort all rows for each keystroke commit. The engine avoids that when it can prove the edit cannot change filter or sort results.

It patches the memoised stages in place, swapping the one changed row object for its replacement in the filtered and sorted arrays, when all of the following hold:

- no batch is open and the grid is not server-side,
- both memoised stages exist and were built from the current row array,
- the edited column has no `valueSetter`, which could rewrite other fields,
- no column used in the sort model or the filters has a `valueGetter` or a `comparator`, since those see whole rows, or reads a field that overlaps the edited one,
- quick search is empty and there is no compound filter,
- the edited column itself is not sorted or filtered.

If any condition fails, the stages are not patched, and the next `recompute` rebuilds them, because their input identity has changed. The correct result is always produced. The fast path only decides how much work it takes. The README's "edit one cell while sorted by another column" row measures this path. Pipeline hooks, pagination and the virtualiser still run after an edit, so grouping or pivoting a large dataset makes each edit cost more than the figure there.

## Deferred reordering

While a cell editor is open, or after `deferReordering` is set, a changed row must not move. The engine keeps a hold in `deferred-order.ts`. It records the sorted ids that passed the filter when the first order-sensitive change arrives, before the change is written.

While the hold exists, `recomputeRows` skips stages 1 and 2. It maps the held ids onto the current raw rows, drops rows that were removed and appends new rows that pass the filter. The memoised stages are neither read nor written, so they stay keyed to the rows they were built from. When the hold ends, the next recompute finds the identity keys stale and rebuilds them, which gives the same result as a fresh engine. The single-cell fast path only patches stages whose raw array matches, so it cannot patch through a hold.

The hold ends when the editor closes, when `refreshOrder()` runs, or when the sort model, filters, quick search or columns change. Stage 3 and 4 run on the held rows as usual.

## Selection that follows the row

The active cell, the editing cell and the selection ranges hold both indexes and ids. At the end of every `recompute`, the engine calls `reanchorSelection` from `selection-anchor.ts`. It looks each address up by `rowId` and `colKey` in the new `visibleRows` and `visibleColumns` and rewrites the indexes. Lost addresses are clamped or dropped. The rules are in the [API reference](API.md#selection-and-editing-state).

Two things keep it cheap:

- The pass is skipped when `visibleRows` and `visibleColumns` are the same arrays as at the last pass.
- An address whose index still holds its id is accepted without a lookup. The id maps are built only when something has moved. The single-cell edit fast path leaves the selection objects untouched.

Ranges store corners, so a range stays a rectangle by construction. After a reorder it is the rectangle between the two moved corners, not the set of rows that was inside it before. The setters fill a missing `rowId` or `colKey`, so every address in state carries both.

In the React grid, `useScrollAnchor` handles the viewport. It records the row at the top of the viewport by id and its offset into that row, on every scroll and render. When the row list changes it finds that row again and moves `scrollTop` by however far the row moved, in the layout phase so nothing paints in between. It stands down at the top, when the sort, filters, search or page changed, when the row is gone and when the canvas is scaled. Header keyboard focus is not reset when the engine re-anchors the same cell.

## Sorting

`sortRows` is written for large arrays. It never calls a comparator on row objects in its main path. For each sort key it first reads every value once, then reduces the column to a `Float64Array` of numbers, and finally sorts a `Uint32Array` of row indexes by those numbers.

How a column becomes numbers depends on what it holds:

1. **Numbers, booleans, dates.** If every non-blank value is a number, boolean or `Date`, the value itself is the key (a date uses its time, a boolean is 0 or 1). Direction is applied by multiplying by 1 or -1.
2. **Everything else: a rank table.** The distinct values are collected, ordered once, and given ranks. Each row's key is the rank of its value. The collator therefore runs once per distinct value, not once per comparison. With 100,000 rows and 100,000 distinct names it still sorts 100,000 values, which is why a text column sorts several times slower than a numeric one in the README table.
3. **The ASCII natural-key path.** If every distinct value in the column is an ASCII string, the engine does not use `Intl.Collator`. It builds a key per value: lower-cased, with each run of digits replaced by a length prefix and the digits, so `item2` sorts before `item10`. Keys are then compared with plain `<`. This gives case-insensitive natural order and is much cheaper than a collator.
4. **The alphanumeric rank part.** A column whose sort type is `alphanumeric` is ranked over its distinct values by a lazy part, which loads the first time that sort type is used. Each value is split once, and the ranks are compared as numbers. Until the part has loaded, the same sort compares pairs with a comparator, and the order is the same.
5. **The collator path.** If any distinct value is not an ASCII string, the whole column uses `Intl.Collator` with `numeric: true` and `sensitivity: 'base'` on a text form of each value. Dates become ISO strings and other values `String(v)`. Mixed-type columns compare as text, which keeps the order consistent.

Blank values (`null`, `undefined`, empty string, `NaN`, invalid dates) get a key of positive or negative infinity, so they sort last by default or first with `nullsPosition: 'first'`. The infinity is not multiplied by direction, so blanks stay last when you reverse the sort.

A column with a custom `comparator` cannot be reduced to numbers. That sort falls back to calling the comparator through the index array.

The final index sort has fast paths for one and two keyed columns. Otherwise it walks the list of comparators. Every path breaks ties on the original index, so the sort is stable.

Trade-offs: the ASCII path ignores locale rules. It orders by lower-cased code unit, so it is correct for plain English identifiers but a single accented value pushes the whole column onto the slower, locale-aware collator. Rank tables cost memory proportional to the number of distinct values.

## Quick search cache

Quick search lower-cases the stored value of every searchable column of a row, joins them with a separator, and checks that each search word occurs in the result. Building that string is the expensive part. The engine caches it per row in a `WeakMap` keyed by the row's `data` object.

The first keystroke fills the cache. Later keystrokes only test substrings against cached strings, which is why the README shows 46 ms for the first and 7 ms for the next on 100,000 rows. The key is the data object, so a cell edit, which creates a new data object, invalidates only that row. The whole cache is discarded when the `columns` array changes, because the set of searched columns may have changed.

Sparkline columns are not searched. Hidden columns are. The search reads stored values, not formatted text.

## Column layout

The engine decides which columns exist and how wide they are. The renderer decides where they sit.

Order is fixed: pinned left, then centre, then pinned right. `recomputeColumns` takes `columnOrder`, drops hidden columns, lets pipeline hooks replace the list (a pivot does this), and then splits by pin zone. A pin in `state.pinnedColumns` overrides the one on the definition. When a column is dragged onto a column in another zone, it adopts that zone.

Widths resolve in two passes:

```text
 viewport width (minus checkbox and drag columns)
 |<--------------------------------------------------------->|
 | fixed columns: explicit width, user-sized, or default 150  |
 |------------------------------------| spare |
                                      |<----->|  split among flex columns
                                                 floor(spare * flex / flexTotal)
                                                 clamped to minWidth (60) and maxWidth
                                                 the last flex column takes the remainder
```

A column flexes only when it has `flex > 0`, the viewport width is known, and the user has not set its width. Calling `setColumnWidth` marks a column as user-sized, so it leaves the flex pool and keeps the width it was given. When clamping pushes the total past the viewport, the grid scrolls horizontally.

The shared renderer turns widths into positions in `computeColumnLayout`. Pinned-left cells get a sticky `left` that includes the leading utility columns. Pinned-right cells get a sticky `right`. Centre cells get an offset inside a centre container. Column virtualisation is a binary search over the centre offsets for the first column that ends after `scrollLeft`, then a walk to the last that starts before the right edge, plus two columns of overscan on each side. Pinned columns are always rendered.

## The shared renderer and React

`@cobalt-grid/dom` draws the grid. `CobaltGrid` is one component and a few helpers in `components/grid` that give the renderer its options and draw what your React code brings. The rules below keep it responsive with large data.

### State flow

`useCobaltGrid` creates the engine once and mirrors `engine.getState()` into React state through a subscription. Every notification renders `CobaltGrid`. That sounds heavy. It is cheap because almost nothing below it re-renders, as the next sections show.

### Row virtualisation and recycled slots

The engine's `GridVirtualizer` holds row offsets. For uniform row heights it is arithmetic. When any row has a `height`, it builds prefix sums and finds the visible range by binary search. `CobaltGrid` asks it for the range that intersects the scroll position, with six rows of overscan, and renders only those.

Automatic row height feeds this same virtualiser. When a column opts in, `useAutoRowHeight` installs a resolver on the engine with `setRowHeightResolver`. The resolver reads a `RowHeightCache` keyed by row id, and unmeasured rows get the default height as their estimate. After each commit that changes the rendered rows, a layout effect measures them, records the heights, calls `refreshRowHeights` and re-renders before paint. A `ResizeObserver` on the wrapped content triggers the same pass when text reflows. The measuring function is injectable through the `measureRow` prop, because jsdom has no layout. Without an opt-in column no resolver is installed, so the uniform arithmetic path is untouched.

Before heights change, the hook records the first visible row and how far into it the scroll position sits. After the update it restores that position, converting through the scroll scale when the grid is taller than the canvas cap, and sets `scrollTop` and the scroll state in the same layout effect. So rows measured above the viewport for the first time do not move what the user sees. Row slots are recycled, so measuring reads `data-ri` from the element each time and never remembers a slot. The cache marks entries stale when the column widths, font or row values change, and a stale height serves as the estimate until the row is rendered again.

Row elements are recycled by the view in `@cobalt-grid/dom`, not by React. The view keeps a pool of row elements for each kind of row. Each has `slotCount` elements, which is the number of rows in the window plus two, rounded up to a multiple of eight and at least eight. A row at index `ri` takes the element `ri % slotCount`, so row 100 and row 100 plus `slotCount` share one. Scrolling writes attributes and text into elements that exist, and creates none.

### Who draws the rows

The view draws the header, the rows and the pinned rows into the viewport. It paints when the engine emits and when `CobaltGrid` hands it new options, and it never waits for a React render. Scrolling does not render `CobaltGrid` at all.

React draws only what your code brings: the output of `cellRenderer`, `renderCell`, `renderDetailRow`, `renderGroupRow`, `renderFullWidthRow` and `renderExpandIcon`, the cell editors, the cells of `rowSelectColumn.render` and `rowDragColumn.render`, and the content of cells with rich types such as links and sparklines. The view makes one portal target for each recycled row, and `DomLive` draws the cells of that row into it. A row's cells draw again when the view says its params changed, and when the identity of a renderer changes. Your renderers run inside React components, so hooks and context work in them. Because renderer identity counts, changing `renderCell` alone redraws the rows on screen.

The first render, and a server render, is static markup of the same rows and header, written from the same models (`DomBody`). The live view is a lazy part. It takes over when it has loaded, and `preload()` loads it ahead of time.

### The element's part host

The custom element draws with the same view. Features that few grids use are parts, loaded on demand by a small part host in `packages/web-components/src/ext`. The first load holds only a list of the property, attribute and method names that switch each part on. The first time one is set, or a method is called, the host imports the part, installs it and replays what was waiting. A part gets a `PartCx` that can add view options, features, menu entries, boxes in the grid, key handling, styles and undo steps, and the host takes them back when the element leaves the page. A part that fails to load settles the calls that wait for it. Each part style sheet is added once, and the parts stay installed when the element is moved. The parts so far cover import and export, the sheet tools, the title bar and pop-ups, sorting and voice, the header slots, pinned areas, find, search options, charts, the pivot tools, the view modes, chat, the property grid, the selection tools, formulas, overlays, column rules and the group header menu. [CONTRIBUTING.md](../CONTRIBUTING.md) says how to add one.

The React grid does the same for its own input. The keys and the pointer of the body are handled by a lazy part that loads just after mount. A key or a press that lands before it has loaded is queued and replayed.

### Event delegation

Cells do not carry their own pointer handlers. Mouse down, over, double-click, context menu, drag over and drop are attached once to the body. A few cells hold controls of their own, such as checkboxes and expand buttons. Cells carry `data-ri` (row index) and `data-ci` (column index), and the fill handle carries `data-fill`. A handler finds its cell with `closest('[data-ci]')`. This keeps the number of listeners constant however many rows exist. Row controls such as checkboxes stop propagation of mouse down so that they do not start a cell selection.

### Sticky pinned cells

Pinned columns use `position: sticky` with an offset, not a separate scroll container. Header, body and pinned rows therefore scroll as one surface and stay aligned. A sticky cell needs an opaque background, but hover and selection tints live on the row. Pinned cells draw the tint as a background gradient from a `--cg-row-tint` variable that the row sets, so hover and selection show through.

### Popovers in portals

The column menu, context menu, export menu and columns panel render into `document.body` through a portal, so the grid's `overflow: hidden` and any transformed ancestor cannot clip them. A portal sits outside the grid's element, so it would lose the theme. Each popover is therefore wrapped in an element with the `cg-vars` class, the theme class and the grid's `style` prop. Theme variables set through `style` reach menus. Variables set through `className` do not, because `className` is applied only to the grid root. See [Theming](THEMING.md#custom-themes).

### Scroll scaling and re-basing

Browsers cap the height of an element, near 17.8 million px in Firefox and 33.5 million px in Chrome and Safari. A grid of 300,000 rows at 36 px is already 10.8 million px tall.

When the total row height exceeds 10,000,000 px, or 8,000,000 px divided by the zoom when zoomed in, the grid stops giving the scroll area its true height. The scroll container's content is fixed at 10,000,000 px, and the scroll position is mapped to a virtual position:

```text
 scaled      = totalRowsHeight > 10,000,000
 maxScrollTop= 10,000,000 - bodyViewHeight
 scaleRatio  = (totalRowsHeight - bodyViewHeight) / maxScrollTop
 virtualTop  = scrollTop * scaleRatio             the row position used for virtualisation
 rebase      = floor(virtualTop / 200,000) * 200,000
 row top     = row offset - rebase                keeps pixel positions small
 body shift  = translateY(rebase - virtualTop + scrollTop)
```

Rows are positioned relative to a base that moves in steps of 200,000 px, so the pixel values the browser lays out stay small, and one transform on the row container puts the visible rows at the right place on screen. At 10 million rows of 36 px the ratio is about 36, so one pixel of scrollbar travel moves about one row. Fine positioning near the end of a list is done with the keyboard or with `scrollToRow`, which converts back through the ratio.

### Measuring

A `ResizeObserver` measures the viewport, the header and the pinned-bottom area. The measured size is capped at 8192 px in each direction, so a grid with no height limit, for example because the stylesheet is missing, can never try to render every row.

## The server-side row model

With `serverSide` set, the engine keeps no rows. Two layers share the work: the engine tracks what has been requested, and `ServerSideRowModel` holds what has arrived.

```text
 GridEngine (what has been asked for)         ServerSideRowModel (what has arrived)
 ----------------------------------           -------------------------------------
 ssrmBlocks   requested or loaded blocks      cache  Map<blockIndex, rows>  LRU, maxCachedBlocks
 ssrmPending  blocks still in flight          inflight  Map<blockIndex, Promise>
 ssrmQuerySig JSON of the current query       epoch  counter, bumped on invalidate or query change
```

**Sparse rows.** `state.visibleRows` is `new Array(totalRows)`, filled only where a block is cached. Holes render as skeleton rows. A large total is therefore cheap to hold, though the array is rebuilt at its full length on each update.

**Block tracking.** `ensureRowsLoaded(start, end)` turns an inclusive row range into block numbers and requests each one not already requested. The React grid calls it 50 ms after the viewport settles, so a fling does not request every block it crosses. When a block is evicted from the LRU cache, the engine notices on the next pass that the block's first row is gone and forgets that it was requested, so scrolling back refetches it.

**Query signature.** Sort model, filters, quick search and group columns are serialised. A change drops the engine's tracking and the model's cache and restarts from row zero. `refreshServerSide` uses a sentinel signature instead, which also drops the cache but keeps the user's scroll position.

**Stale responses.** Each model request records the epoch at which it was sent. When the response arrives, a different epoch means the cache was invalidated or the query changed, so the response is dropped. The engine does the same with its query signature, and when the last in-flight request for an old query returns, it makes sure the loading flag does not stay on. Duplicate requests for one block share a promise.

**Stale blocks.** `markServerBlocksStale` flags cached blocks instead of dropping them, so their old rows stay on screen. `ensureRowsLoaded` treats a stale block as missing and refetches it, once, through the same shared promise. The block is replaced when the response arrives, and that response also corrects `totalRows`, dropping blocks past the new total. A block marked while its request is in flight arrives still stale and is fetched again. A failed refetch keeps the old rows and the flag. The epoch is not bumped, so scroll position and tracking are untouched, but a query change or `refreshServerSide` still clears the flags and drops late responses. `updateServerRow` swaps one row object in its cached block by key and notifies, so a pushed update needs no request.

**Failure.** A rejected `getRows` clears the failed blocks from the engine's tracking, sets `serverSide.error`, and leaves the cache as it was. The grid shows the message with a Retry button.

The block request uses a half-open interval (`startRow` inclusive, `endRow` exclusive), while `ensureRowsLoaded` takes an inclusive range. Rows are identified by `getRowId` when it is set, otherwise by `data.id`.

## The formula engine

`FormulaEngine` has a tokeniser, a recursive-descent parser that produces an AST, and an evaluator. Parsed formulas are cached by text in a map of up to 20,000 entries.

Evaluation is lazy and pull-based. The evaluator walks the AST. When it meets a cell reference it asks a `FormulaCellProvider` for that cell. If the cell holds a formula, it is evaluated recursively. A range reference becomes a matrix of resolved cells. Results are memoised for the duration of a call, or across calls inside `beginPass` and `endPass`. A set of cells currently being evaluated catches cycles and returns `#CIRC!`. A chain deep enough to overflow the stack is caught and reported as `#ERROR!`. Conditional functions such as `IF` are evaluated lazily, so the branch not taken is never computed. Functions throw `FormulaError`, which the evaluator turns into error values that propagate through arguments.

The engine also has a positional dependency graph (`updateDependencies`, `getAffectedCells`) that a caller can use on its own. The React grid does not use it, because positions shift when rows are added. It uses the graph described under incremental recalculation below. The grid evaluates the cells it draws, plus any range you select for the status bar or copy, and the cost follows those cells and what they depend on.

By default the grid binds references to records. `StableFormulaSheet` in `stable-refs.ts` wraps the engine. When a formula is entered, each `A1` reference is read against the current view and replaced with a pair of a row key and a column key, such as `[r2|qty]`, with a leading `$` on either half for absolute references. The bound text is what is stored. To evaluate, the sheet turns each pair into a position in data order (`rawRows`) and column definition order, and gives the engine a provider over those arrays. The view cannot change a result, because sorting, filtering, paging, column order and hidden columns do not touch either array. Display runs the other way: bound text is turned back into `A1` text for `visibleRows` and `visibleColumns`, and a reference that is off screen stays in the bound form.

A pair whose row or column is gone becomes `#REF!`, in the editor text as well as in the result. `A1` counts records only, so group headers, detail panels and loading rows take no number. A view row that copies a data row, as tree data does, is read from the data row with the same key. A range binds its two corners and covers the records between them in data order, so a row inserted between them joins it. Formulas that arrive as `A1` text, from `rows` or a transaction, are bound once in data order and the binding is cached by cell, so a later insert cannot shift them. A swapped row key is aliased so bound references follow it, however many times it is swapped. The XLSX export asks the sheet to rewrite each formula for the layout it is writing.

With `formulaReferences: 'positional'` the provider reads `state.visibleRows[r]` and `state.visibleColumns[c]`, so row `1` is the first row of the current page and column `A` is the first displayed column. The coordinates then describe positions, not records, and sorting should be off on formula sheets.

Dates are Excel serial numbers in the 1900 system.

### Incremental recalculation

`StableFormulaSheet` caches every formula result by cell, and a `RecalcCache` in `recalc-cache.ts` holds the cache and a dependency graph. Cells are keyed by position in data order, which is stable because stable references never read the view. The rest is bookkeeping around three events.

- **A cell is evaluated.** The engine is asked for every formula cell it passes through, not only the one requested, and all of those results are cached. A cell that returned an array is the exception, since a dependent only sees its first element. It is not cached, but what it reads is still recorded. Each cached formula records what it reads: single cells, and ranges as one bounds entry each, so a sum over a whole column costs one entry. Later reads of a cached cell are served as plain values, so a dependent does not evaluate its precedents again.
- **Data changes.** `setData` compares the old and new rows. When the rows are the same ids in the same places, it lists the cells whose value or formula text changed. It drops those cells and everything that reads them, directly or through a range, following the graph. The cost is one pass over the row array, with a comparison of cells only in rows whose object changed. A row replaced with the same data object cannot be compared, so all its cells count as changed.
- **Structure changes.** If rows are added, removed or moved, the columns change, a row key is aliased or a function is registered, the cache and graph are discarded and every row reads as changed.

`rowVersion(id)` returns a number that changes when any formula result in that row may have changed. `CobaltGrid` passes it to each row as `dataTick`, so the row memo skips every other row. Before this, any data change after the first formula re-rendered every visible row. Positional mode has no stable positions to cache against, so it still passes the grid's data version to every row.

**Volatile functions.** `NOW`, `TODAY`, `RAND`, `RANDBETWEEN`, `OFFSET` and `INDIRECT` are volatile, and so is any evaluation that reads a cell on another sheet, and so is a custom function registered with `{ volatile: true }`. An evaluation that calls one is never cached, which includes any formula that reaches it, and those cells are redrawn after every data change. A formula that holds `NOW()` in an `IF` branch that is not taken is not volatile for that evaluation. Its inputs are in the graph, so it is dropped when they change.

**Circular references.** A cell in a cycle can get a different result depending on where evaluation started, so the cache never keeps a result that touched a cycle. Those cells are evaluated each time and redrawn after every data change. A chain deep enough to overflow the stack is treated the same way.

Two measures, each for one edit to a quantity cell. A sheet of 20,000 formulas with one total over all of them, reading the first 40 rows and the total, goes from 20,041 formula evaluations and 20,001 rows to redraw to 2 evaluations and 2 rows. In the React grid, with 18 rows on screen in the test, rows drawn goes from 18 to 1. Both are asserted in `incremental-recalc-work.test.ts` and `incremental-recalc.test.tsx`. A property test, `incremental-recalc.test.ts`, applies random edits, row inserts, row removals and swaps to random sheets of formulas with ranges, `IF`, `IFERROR` and cycles, and checks every value against a full recalculation and that every row whose values changed has a new version.

Limits. A range is checked against each edit by scanning the ranges that cover the edited column, so many distinct ranges over one column cost a scan per edit. The graph is built as cells are evaluated, so a formula that has never been drawn or read has nothing to drop. Adding or removing a row discards the cache, so the first read after an insert pays for a full recalculation of what is on screen and what it reads.

## XLSX and PDF writers

Both writers have no dependencies and produce a `Uint8Array`.

**XLSX writer.** An `.xlsx` is a ZIP of XML parts. The writer builds each part as a string: content types, relationships, workbook, one worksheet per sheet, styles, shared strings and document properties. A `StyleRegistry` assigns each distinct combination of number format, weight, header flag and alignment a single style index. Strings go in a shared string table. A ZIP writer computes CRC-32 with a table and lays out local headers, data and a central directory. Entries are stored uncompressed by default. With `compress: true` they are compressed with an LZ77 matcher using hash chains and DEFLATE's fixed Huffman code. Fixed Huffman gives smaller files than storing but larger ones than a tuned encoder, and the code stays short. The workbook sets `fullCalcOnLoad`, so Excel recalculates formulas when it opens the file.

**XLSX reader.** It finds the end-of-central-directory record, reads the entry table, and reads each entry that it needs. Stored entries are copied. Deflated entries go through `DecompressionStream('deflate-raw')`, which is why that API is needed. It resolves sheets through the workbook relationships, reads shared strings, and recognises date styles from the number format table so that date cells come back as ISO strings. It reads ZIP64. When the end record holds `0xffff` or `0xffffffff`, it follows the ZIP64 locator to the ZIP64 end record. A central entry whose size or offset is `0xffffffff` takes the real value from its ZIP64 extra field. Every 64-bit value must fit in 53 bits, and the part and matrix limits apply as before.

**Streaming XLSX writer.** `exportWorkbookToXlsxStream` is an async generator. It builds the same cells as the synchronous writer through shared row code, but writes each row into a buffer of about 64 KiB and yields that, so the sheet never exists as one string. Strings are written inline because a shared string table would grow with the data. The styles and workbook parts are written last, since the style table and the autofilter range are only known after the rows. A separate `ZipStreamWriter` in `zip-writer.ts` lays out the archive with data descriptors, so sizes and CRCs follow the data. With `compress`, each chunk is a non-final fixed Huffman block followed by an empty stored block, which ends it on a byte boundary so the chunks join into one DEFLATE stream. The writer uses ZIP64 end records, central extra fields and 64-bit descriptors when a size, offset or count passes 32 bits, or always when asked. The sheet part always opens with ZIP64, because its size is unknown when its local header is written. `xlsxStreamToReadableStream` adapts the generator to a web stream.

**PDF writer.** It writes PDF 1.4 by hand: a catalogue, a page tree, two base-14 Helvetica fonts, and one content stream per page. Because Helvetica is not embedded, it uses built-in width tables to fit text and clips with an ellipsis. Text is encoded as WinAnsi, so characters beyond Latin-1 and common punctuation print as `?`. Rows paginate with a repeated header, tables with more than six columns switch to landscape, and the byte offsets in the cross-reference table are computed from the string lengths. That works because the content stream is pure ASCII.

With `PdfExportOptions.font` the writer embeds a TrueType font instead. `pdf-font.ts` parses the table directory, `cmap` (formats 0, 4, 6 and 12), `head`, `hhea`, `maxp`, `hmtx`, `loca` and `glyf`. Text is encoded as glyph indexes in 2-byte hex strings, and widths come from `hmtx`. The font is subset by keeping the used glyphs and their composite components and emptying the rest, so glyph indexes do not change and `CIDToGIDMap` is Identity. The font file is binary, so the file is built as a string with one character per byte and converted at the end. The font stream is stored uncompressed. `pdf-bidi.ts` reorders right-to-left text (UAX #9 for one paragraph) and joins Arabic letters, taking the joining forms from the compatibility decompositions of the presentation-form blocks. Other complex scripts are out of scope. `pdf-image.ts` reads a JPEG header or a PNG's chunks and writes the compressed data as it is, so nothing is decoded. `arrow-export.ts` and `parquet-export.ts` write the columnar formats with small FlatBuffers and Thrift writers, over the typed columns of `columnar-table.ts`. `export-background.ts` runs them in a worker, with `export-worker.ts` as the worker module. All of these are in the export part.

## Trade-offs

These are the places where a choice has a cost you should know about.

- **One renderer, two hosts.** The header and the rows are drawn by `@cobalt-grid/dom` for both the React component and the custom element, so a fix to the body is made once. The two hosts still differ in what they add around it. React brings cell renderers as React nodes, charts, the toolbar and the side panels. The element brings DOM-node cells, its own menus, filters and pager, and it lacks a few of the React grid's features (see the API reference). Theme values are generated: `scripts/themes.mjs` writes them from `scripts/theme-tokens.json` into the stylesheet, `theme-vars.ts`, `theme-vars-late.ts` and the React token list, and `npm run check:themes` fails in CI when a file is stale. Change a theme in the JSON table and run `node scripts/themes.mjs`.
- **Bound formulas.** Stable references need unique row keys and cost a row and column index map each time data changes, built only when a formula is read. Display text for a range shows its two corners, so in a reordered view `A4:A2` can appear, and it still covers the records between the corners in data order. A group row has a key that is not in the data, so a reference to one gives `#REF!`. A whole column binds to the column key only and a whole row to the row key only, so rows added later join a whole column. A reference to another sheet binds the same way, to that sheet's row and column keys, through a resolver the workbook gives each sheet, and is turned back into a position in the other sheet's data order when it is evaluated or exported. A name that is no sheet yet stays text until a sheet takes it. Positional mode is kept for anyone who depends on it.
- **Controlled state is reconciled after the fact.** The React component builds its engine once. Sort, filters, quick search, grouping, pivot, pagination, column state, selected rows and expanded groups can be controlled when you pass the value and its `onChange` callback. `useControlledGridState` subscribes to the engine. When a controlled slice changes it calls the callback and writes the prop back, so the engine briefly holds the requested value before it is reverted in the same task. React batches both notifications, so the screen never shows the request. Prop changes are compared by value to avoid resetting engine state. The cost is one extra pipeline pass per refused change. A value without a callback is applied on mount and again when it changes by value. Every other option such as `treeData`, `masterDetail`, `maxUndoHistory` and `serverSide` is still initial only, apart from the live ones listed in the API reference.
- **Whole cache reset on structure changes.** Inserting or removing a row discards cached formula results, because positions in data order move. Value edits stay incremental. Tracking inserts through the graph would avoid the reset but means shifting every key.
- **Rows drawn outside React.** The view paints rows and React draws only what your code brings, so scrolling and selection do not render rows through React. A renderer that is not stable in identity draws its cells again on every change of options.
- **Sort speed against locale correctness.** The ASCII natural-key path and rank tables are fast. They treat ASCII text case-insensitively by code unit. Any non-ASCII value moves the column to the collator, which follows the runtime's default locale.
- **Whole-state notifications.** Every engine change re-renders `CobaltGrid` itself. Only the rows that need it re-render beneath it, but the top-level work is not zero. Use `engine.batch` when you make several changes together.
- **Edits write to the engine.** Grid edits do not flow back to the `rows` array you passed in. That avoids a copy of your data in React state, but you must mirror edits yourself if another part of your app needs them.
- **Fixed-height rows.** Rows are a fixed height unless a row sets `height` or a column opts in to automatic height. Cells wrap only in columns that set `wrapText`. When any row sets `height`, or any column takes part in automatic height, the virtualiser builds offset tables over every row on each row recompute.
- **Automatic height limits.** Only rendered cells are measured, so a column scrolled out horizontally contributes once it has been on screen. Rows that were never rendered use the estimate, so the scrollbar length changes as rows are measured. Server-side grids, spanned cells and pinned rows are not measured.
- **Validation cost.** Validators run over every row on mount and when `rows` or `columns` change. After an edit, paste, fill, clear, undo or redo, only the changed rows run again, through `revalidateGridRows`. Every column of a changed row is re-run, so a validator that reads other fields of its row stays correct. A validator receives only its own row. One that reads other rows through a closure is outside that contract, and its results can go stale until the next full run. A very large error map is copied on each edit, so a dataset with many invalid cells still pays for that copy.
