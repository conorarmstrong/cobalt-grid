# @cobalt-grid/dom

The DOM layer that the React and Web Components packages of [Cobalt Grid](../../README.md) share. It has no framework and depends only on `@cobalt-grid/core`.

Today it holds the layout maths and the class names.

| Export | What it is |
| --- | --- |
| `computeColumnLayout` | Column widths, pinned zones and sticky offsets, with the room for the row drag, checkbox and row number columns. Returns a `ColumnLayout`. |
| `computeCenterColumnRange` | The centre columns a viewport shows, with overscan. |
| `spanAwareStart` | The first centre column to draw in a row that has cell spans. |
| `computeZoneLayout` | The columns of the left, centre and right zones with their offset inside each zone. Returns a `GridLayout` of `ColInfo` entries. |
| `columnPin`, `columnWidth` | The pin and the width a column draws at. Both layouts use them. |
| `ROW_DRAG_WIDTH`, `ROW_SELECT_WIDTH`, `ROW_NUMBER_WIDTH` | Default widths of the leading utility columns. |
| `computeRowScale` | The maths that maps a scroll position onto a virtual row space when a grid is taller than a browser allows. Returns a `RowScale`. |
| `CLASSES`, `ClassKey` | The public class names listed in the theming guide. |

The stylesheet source of the grid lives in `src/css`. `@cobalt-grid/react/styles.css` is built from it.

You do not need to install this package yourself. It comes with `@cobalt-grid/react` and `@cobalt-grid/web-components`, and its API is internal until the shared renderer ships.
