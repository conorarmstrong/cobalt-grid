# Markup changes in 2.0.0

The grid's header and rows are drawn by the shared renderer (`@cobalt-grid/dom`) in 2.0.0. The files in this folder are what the grid draws. Every difference from the 1.x markup is in this list, and the changelog takes its markup entries from it. Anything else is a bug.

Classes, `role` and `aria-*` attributes of the header, rows and cells are the same as in 1.x. The changes are extra attributes, extra hosts that take no box, and how the DOM is kept as rows scroll.

## Extra attributes

1. `data-cg-part` marks the nodes the grid draws inside a cell: the row checkbox (`rowSelect`), a boolean cell's box (`cellCheckbox`), the fill handle (`fillHandle`), the open and close button of a group, tree node or detail row (`expand`), the copy and read more buttons, the row resize edge. Events find the part of a cell they landed on by it. Select by class, as before.
2. `data-cg-action` names the action of the nodes that open and close a group, a tree node or a detail row.
3. `data-cg-slot` is on a cell whose content your code draws (`cellRenderer`, `renderCell`, a column that draws content for its data type).
4. `data-cg-live` is on `.cg-viewport` once the live view draws the rows. Before that the rows are static markup that takes no input. A test or a script waits for `.cg-viewport[data-cg-live]` before it clicks.
5. `data-cg-no-gesture` is on the stars and the bar of a rating or progress cell with `editInPlace`, so a press on them does not start a cell drag.

## Hosts that take no box

These hosts have `display: contents`, so layout and CSS selectors that use child combinators between a row and its cells are the only thing to check.

6. Each cell your code draws (a column with `cellRenderer`, or the grid's `renderCell`) sits in its own `div.cg-row-slots`, a host with `display: contents`, among the plain cells of its row in column order, so the reading order of a row is its column order. Select cells by `data-ci`, `aria-colindex` or `data-col-key`, as before.
7. Whole-row content your code draws (a group label, a detail panel, a full-width row, a row caption) sits in `div.cg-row-slots`, where the default content would be. For a caption it is a child of the row.
8. `div[data-cg-header-host]` (called `data-cg-header-slot` in the snapshots) holds the header inside `.cg-header`. `div[data-cg-bottom-slot]` holds what is drawn after the pinned bottom rows, after the pinned top rows in the header, and after the body: column footers, the draft row, the add column button, load more.
9. The checkbox cell and the handle cell that `rowSelectColumn.render` and `rowDragColumn.render` draw hold `span.cg-util-slot[data-cg-util]` around your content. It has `display: contents` and names its row in `data-cg-row`.

## Rows

10. Row elements are recycled as you scroll. A `.cg-row` that showed row 5 can show row 85 a moment later. Keep state in your cell components, not in the DOM nodes, and do not hold a reference to a row element.
11. The active row and the editing row stay drawn when they scroll out of range, so the `id` the viewport names in `aria-activedescendant` is always in the document.

## First render

12. The first render of a grid, and a server render, is static markup of the header and rows. The live view takes over when its code has loaded, and replaces those nodes. `preload()` loads it ahead of time, so a client render draws the live view at once. Do not keep a reference to a node from the first render.
13. The live view draws its first rows in the next frame, before the browser paints, in jsdom too. A test that calls `preload()` and renders waits a frame before it reads the rows. A test that does not preload reads the static rows at once.
14. The static header, which a server render and the first client render draw, shows a read-only box for each floating filter, for every filterable column: an `input.cg-floating-filter-input` in a `span.cg-clearable` with the filter text, a read-only `input` without the wrapper for a column with several filters or conditions, or a `select` for a column with options, holding only the option that is picked. It has no clear button and no placeholder, and the text of a percent column and of a column's own operators waits for the live header. The live header draws those. The static header also leaves out the style from `headerStyle`, which the live header adds. The snapshots here are the live view.

## Removed

15. The internal option `__renderer` and the environment variables `CG_RENDERER_BODY` and `CG_RENDERER_HEADER` are gone. The shared renderer is the only one.
