# @cobalt-grid/dom

The DOM layer that the React and Web Components packages of [Cobalt Grid](../../README.md) share. It has no framework and depends only on `@cobalt-grid/core`.

It holds the layout maths, the class names and the header renderer.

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

The header renderer is in `@cobalt-grid/dom/header`. It draws the rows above the body with the public `cg-header` classes, and both adapters use it.

| Export | What it is |
| --- | --- |
| `createHeaderView` | Draws a header into a host element. `update` takes a `HeaderViewOptions`, `dispatch` reads an event the host got, and `destroy` takes the nodes away. With `listen` the view reads events on the host. |
| `HeaderView`, `HeaderViewOptions`, `HeaderHooks`, `HeaderEventType` | The view, what it is given, what it asks of the app, and the events it reads. |
| `buildHeaderModel`, `HeaderModelInput`, `HeaderModel`, `HeaderRowModel`, `HeaderCell`, `HeaderCellModel`, `BandCellModel`, `FilterCellModel`, `UtilModel`, `HeaderColumn`, `HeaderTranslate` | The header as plain data, with no DOM. One model is read by the DOM writer and by React's static header. |
| `HeaderPatch`, `PatchEnv`, `CellRec` | The DOM writer. It keeps the nodes it made and changes only what differs. |
| `headerCellId` | The id of a header cell, which `aria-activedescendant` points at. |
| `HeaderSlotHost`, `HeaderRowSlot`, `HeaderSlotKind` | How a framework draws content in the header. A row gets one portal target, and the framework draws the whole element of each cell that needs it. |
| `HeaderFeatures`, `FilterText` | Floating filters, check-all boxes, summaries and column drag and drop, which load after the first draw, and the filter text codec they are given. |
| `headerFeatures` | The implementation of `HeaderFeatures`, in `@cobalt-grid/dom/header-features`. |
| `drawStaticHeader`, `StaticHeaderOptions` | The header as plain markup, in `@cobalt-grid/dom/header-static`: group headers, names, sort marks, widths and ARIA, with no listeners. It is small, so the element draws it with the first body, and the interactive header takes over the same markup when it has loaded. A test holds the two writers together. |
| `HEADER_CSS`, `HEADER_FEATURE_CSS` | The rules that place and size the header, in `@cobalt-grid/dom/header-css`, and the rules of the header features and of hover, focus and touch, which `@cobalt-grid/dom/header-features` carries. The element adopts both. |
| `startColumnResize`, `ResizeOptions` | A drag on a resize handle. |
| `selectionSummary` | How many rows the select-all box covers and whether they are all selected, in `@cobalt-grid/dom/select-summary`. |

The body renderer is in `@cobalt-grid/dom/view`. It draws the header container, the body rows and the pinned rows into the viewport element.

| Export | What it is |
| --- | --- |
| `createGridView` | Draws a grid into a host element and returns a `GridView`. It paints once before it returns, paints again at once when the engine or the options change, and on the next frame when the host scrolls or resizes. With `listen` it reads the events of the host. Without it the adapter forwards them to `dispatch`. |
| `slotCountFor` | How many row elements a window of rows recycles. A row at index `ri` takes the element `ri % slotCount`, so a stateful cell keeps its state as rows scroll. Elements beyond `slotCount`, and rows kept alive that are no longer held, are destroyed. |

The view keeps the active row and the editing row drawn when they leave the window. Plain text cells are written without a model, which is what makes scrolling cheap. A hook of a feature, a framework cell, a validation mark or a pending change sends the row through its model.

`@cobalt-grid/dom/models` holds the pure builders of the row and cell models, which a server render draws from.

| Export | What it is |
| --- | --- |
| `createModelEnv`, `ModelEnv`, `ModelEnvInput` | What the builders read, made once for a frame: the engine, the layout, the column range, the selection and the feature hooks. |
| `buildRowModel`, `buildRowModels`, `RowZone` | The model of one row, or of a run of rows, of the body or of a pinned zone. |
| `buildCellModel`, `buildUtilityCells` | The model of one data cell, and the models of the drag, checkbox and row number cells of a row. |

`@cobalt-grid/dom/models` also exports the feature modules of the shared body. An adapter passes the ones it wants in `features`, and each installs only when a grid needs it.

| Export | What it is |
| --- | --- |
| `richContent`, `RICH_TYPES`, `safeSrc` | Badge, select, progress, rating, tags, image and avatar cells as nodes. `RICH_TYPES` names the data types it draws, and `safeSrc` is the check on an image address. |
| `cellButtons` | The copy button and the read-more button of a cell. |
| `cellDecor` | The `cellClass`, `cellStyle` and `tooltip` of a column, and the notes and conditional formats of the sheet tools. |
| `spans` | Cells that span columns or rows. |
| `wrapText` | Cells of columns that wrap. |
| `rowStyling`, `rowSpacing` | The class and style of `getRowClass` and `getRowStyle`, and the gap between rows. |
| `flash` | Flashes asked for by code, and flashes of columns with `flashOnChange`. |
| `findHighlight` | The tint and marks of a find. |
| `remoteCursors` | The outline and name labels of other users. |

`@cobalt-grid/dom/internal` holds the contracts of the shared body renderer: the view, the row and cell models, the slots, the feature, editor and gesture interfaces, and the `VNode` type. Nothing in it is public API yet.

The stylesheet source of the grid lives in `src/css`. `@cobalt-grid/react/styles.css` is built from it.

You do not need to install this package yourself. It comes with `@cobalt-grid/react` and `@cobalt-grid/web-components`, and its API is internal until the shared renderer ships.
