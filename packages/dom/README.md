# @cobalt-grid/dom

The DOM layer that the React and Web Components packages of [Cobalt Grid](../../README.md) share. It has no framework and depends only on `@cobalt-grid/core`.

It holds the layout maths, the class names, the stylesheet, and the renderer that draws the header, the rows and the cells.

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
| `headerModelFeatures`, `styleOf`, `filterRow` | The part of `HeaderFeatures` the model reads: the style an app gave a header, and the row of floating filter cells, in `@cobalt-grid/dom/header-features-model`. A static header draws from these and leaves out the code that writes into the DOM. |
| `utilities`, `Style` | The model of the leading and trailing utility cells of a header row, and the style map the models use. `@cobalt-grid/dom/header-model` holds the header models without the view, so an adapter that draws a static header does not carry the DOM writer. |
| `HeaderDecorator`, `createIcon`, `HeaderIconName` | A host that draws DOM into the cells the header draws, in place of owning cells as the React portals do: set it as `decorate` on the `slots` option. `name` returns an icon, the title's content and buttons for a column name cell, and `filter` returns what a floating filter cell holds, given the box the renderer drew. `release` runs when a cell goes. `createIcon` draws one of the grid's icons. The element uses this for `headerIcon`, `headerButtons`, `headerRenderer` and `renderFloatingFilter`. |
| `pinnedOverflow`, `pinnedAreaCss`, `nextPinnedArea`, `pinnedCap`, `revealPinned`, `pinnedAreaOf`, `PINNED_CLICK_STEP`, `PinnedAreaState`, `PinnedSide` | What a pinned area that scrolls, resizes and collapses needs besides its handles, in `@cobalt-grid/dom/pinned-areas`: how far its columns reach past the cap, the CSS rules that let them scroll inside it, the engine change a handle makes, the width an area is held to, where to scroll to bring a column into its window, the pinned area a column is in, and the 48 px a click on Widen pinned area or Narrow pinned area moves the edge. The layout takes the cap as its `pinCaps` argument. React and the element share it. |
| `createFindController`, `FindController`, `FindSnapshot`, `FindLive`, `FindBarState`, `FindKeyEvent`, `FindHighlight` | The find over the grid, in `@cobalt-grid/dom/find-controller`: the text, the search that runs in slices, the matches and the current one. A bar reads `snapshot()` and listens through `subscribe`. React and the element share it. |
| `createFormatBar`, `FormatBar`, `FormatBarOptions` | The formatting toolbar for cells, in `@cobalt-grid/dom/format-bar`. The React grid and the element mount the same one. `FORMAT_CSS` holds its rules, in `@cobalt-grid/dom/feature-css`. |
| `FIND_CSS`, `PINNED_CSS` | The rules of the find bar and its marks, and of the handles on pinned areas, in `@cobalt-grid/dom/feature-css`. |
| `drawStaticHeader`, `StaticHeaderOptions` | The header as plain markup, in `@cobalt-grid/dom/header-static`: group headers, names, sort marks, widths and ARIA, with no listeners. It is small, so the element draws it with the first body, and the interactive header takes over the same markup when it has loaded. A test holds the two writers together. |
| `watchSpacing` | In `@cobalt-grid/dom/header`: marks a box with `data-cg-spaced` while the person's own text spacing is on (line height 1.5, WCAG 1.4.12), so the stylesheet lets a header title take two lines in place of an ellipsis. It returns a function that stops it. |
| `HEADER_CSS`, `HEADER_FEATURE_CSS` | The rules that place and size the header, in `@cobalt-grid/dom/header-css`, and the rules of the header features and of hover, focus and touch, which `@cobalt-grid/dom/header-features` carries. The element adopts both. |
| `startColumnResize`, `ResizeOptions` | A drag on a resize handle. |
| `selectionSummary` | How many rows the select-all box covers and whether they are all selected, in `@cobalt-grid/dom/select-summary`. |
| `attachTooltips`, `isCutOff`, `TooltipBehaviour`, `TooltipTarget`, `TooltipHooks`, `TooltipController` | The behaviour of the grid's own tooltips, in `@cobalt-grid/dom/tooltips`: when a cell or header shows one, on hover and for the active cell, Escape, and the pointer moving onto it. The React grid and the element draw them. |

The body renderer is in `@cobalt-grid/dom/view`. It draws the header container, the body rows and the pinned rows into the viewport element.

| Export | What it is |
| --- | --- |
| `createGridView` | Draws a grid into a host element and returns a `GridView`. It paints once before it returns, paints again at once when the engine or the options change, and on the next frame when the host scrolls or resizes. With `listen` it reads the events of the host. Without it the adapter forwards them to `dispatch`. |
| `slotCountFor` | How many row elements a window of rows recycles. A row at index `ri` takes the element `ri % slotCount`, so a stateful cell keeps its state as rows scroll. Elements beyond `slotCount`, and rows kept alive that are no longer held, are destroyed. |
| `late`, `lateLoad`, `latePreload`, `LateName`, `Late` | The parts of the view that only some grids use: the model path of a row (boxes, utility cells, framework content), the events, the pinned rows, hit testing and scrolling by cell, keep-alive, zoom, and the features and gestures. The view asks for a part when a grid needs it and draws the rows again when it is in, and `latePreload` asks for the likely ones after the first frame. `@cobalt-grid/dom/late-all` registers every part at once, which the React body does because it draws in the same turn. The element leaves it out, so its first load holds the quick path of plain text rows only. |
| `Geometry` | What the geometry part reads of the view: the layout, the scale and the sizes of the last frame. |
| `BODY_CSS` | The rules the shared body draws plain rows with, in `@cobalt-grid/dom/body-css`. The element adopts them next to `HEADER_CSS`. `keepRows: false` in the view options turns off holding the active and the edited row outside the window, which the element does.
| `ROW_FEATURES_CSS` | The rules of group, totals, tree, detail and loading rows, in `@cobalt-grid/dom/feature-css`. The element adopts them when a grid has one of those rows. |
| `CELL_FEATURES_CSS` | The rules of the rich cell types, flash, spans and wrapped text, in `@cobalt-grid/dom/feature-css`. The element adopts them when a grid uses one. |
| `TOUCH_CSS` | The rules of the touch handles, the long press marks, swipe actions and the pull bar, in `@cobalt-grid/dom/feature-css`. The element adopts them when its touch code loads. |
| `attachViewModes`, `ViewModesOptions`, `ViewModesInput`, `ViewModesHandle`, `AlignedGridLike` | The page scroll, the card breakpoint and the sharing of scroll and columns between grids, in `@cobalt-grid/dom/view-modes`. There is no framework in it. The React grid and the element both run it. `attachViewModes(input, options)` takes the root, the viewport, the header and the engine, and `setCards` is called when the grid crosses `cardBreakpoint`. `update(options)` and `dispose()` come back. |
| `cardModel`, `CardChoices`, `CardModel`, `cardRange`, `cardScrollTop` | What a list of cards shows and draws, from the grid's state: the data rows, the title and field columns, the sortable columns, the cards in view and the scroll that brings one into view. Each adapter draws its own cards. |
| `CARD_BREAKPOINT`, `CARD_GAP`, `CARD_OVERSCAN`, `CARD_HEIGHT` | The default breakpoint of 600 pixels, the space between cards, the cards drawn beyond the view on each side, and the height of a card before one is measured. |

The view keeps the active row and the editing row drawn when they leave the window. Plain text cells are written without a model, which is what makes scrolling cheap. A framework cell, a validation mark or a pending change sends the row through its model. So does a hook of a feature, except one that says with `columns` which columns it touches and has no hook on the row: the cells of the other columns stay on the quick path.

`@cobalt-grid/dom/models` holds the pure builders of the row and cell models, which a server render draws from.

| Export | What it is |
| --- | --- |
| `createModelEnv`, `ModelEnv`, `ModelEnvInput` | What the builders read, made once for a frame: the engine, the layout, the column range, the selection and the feature hooks. |
| `buildRowModel`, `buildRowModels`, `RowZone` | The model of one row, or of a run of rows, of the body or of a pinned zone. |
| `buildCellModel`, `buildUtilityCells` | The model of one data cell, and the models of the drag, checkbox and row number cells of a row. |

`@cobalt-grid/dom/body-models` holds the same builders as `models`, and only the feature modules that change the first markup of a row: `richContent`, `cellButtons`, `spans`, `cellDecor`, `wrapText`, `rowStyling` and `rowSpacing`. An adapter whose first load draws a static body imports from it, so a bundler leaves `flash`, `findHighlight` and `remoteCursors` out of that load.

`@cobalt-grid/dom/row-features` holds the row features of the shared body. An adapter hands the view the ones its own body draws first, and loads the others by part.

| Export | What it is |
| --- | --- |
| `rowFeatures` | The structural row features in hook order: group and totals rows, full-width rows, tree cells, detail rows, loading rows and row captions. |
| `groupFeature`, `treeFeature`, `detailFeature`, `fullWidthFeature`, `loadingFeature`, `captionFeature` | One feature each. A feature does nothing for a grid that does not use it. |
| `expandMark` | The default mark of the button that opens a group, a tree node or a detail row, as nodes: a spinner while children load, the redo mark when they failed, a chevron otherwise. An adapter that lets the app draw the mark gives it as the default. |
| `staticHooks` | The hooks of the features a grid needs, with no view, so a server render draws the same rows the view does. |
`@cobalt-grid/dom/gestures` holds the pointer gestures of the body. An adapter passes them to `createGridView` in `gestures`. On a press the view asks them in priority order, the first to take it owns the pointer, and the view captures the pointer, scrolls the body while the pointer is near or past an edge, and removes its listeners when the gesture ends, is cancelled with `pointercancel` or Escape, or the view is destroyed.

| Export | What it is |
| --- | --- |
| `rangeDragGesture`, `RangeDragOptions` | A drag over cells grows the last range from the active cell, with auto-scroll. With `press: true` it also selects the pressed cell, with shift to extend and ctrl or meta to add. With `press: false` the adapter selects on the press and the gesture only follows the pointer. |
| `fillHandleGesture` | A drag on the handle at the corner of the selection. The selection grows along the axis the pointer is further from, and on release `callbacks.onFill` gets the source and target ranges. The `range` handle grows the selection and fills nothing. |
| `rowResizeGesture` | A drag on the edge of a row sets its height with `engine.setRowHeight`, and reports it through `callbacks.onRowResized`. |
| `rowDragGesture` | The browser's drag and drop of rows, so rows can go to another grid. The adapter's rules arrive as `callbacks.rowDrag`. |
| `createGestureHost`, `GestureHost`, `GestureHostDeps` | What the view uses to run the gestures. |
| `edgeDepth`, `edgeSpeed`, `signedSpeed`, `scrollStep`, `EDGE_ZONE`, `MAX_SPEED`, `ScrollArea` | The auto-scroll maths: how far into an edge zone the pointer is, how fast to scroll for it, and how far one frame goes. |
| `createAutoScroller`, `scrollArea`, `Insets`, `AutoScroller`, `AutoScrollOptions` | Scrolls an element while a pointer is at or past one of its edges, faster the further it is, and calls back each frame with the pointer held inside. The touch gestures and the React grid's drags use it. `scrollArea` is the area the pointer stays in, without the bars and the pinned parts. |

`@cobalt-grid/dom/touch` holds the touch and pen gestures that the React grid and the element share. They do not belong to the view: an adapter loads them as a part and gives them its viewport, its root and what they need to ask of the grid.

| Export | What it is |
| --- | --- |
| `attachTouchInput`, `TouchInputOptions`, `TouchTextKey` | Starts the gestures on a viewport and returns a function that detaches them. They are pointer events with `pointerType` of `touch` or `pen`: press and hold on a cell for its menu, the swipe of a row for `swipeActions`, resizing and moving a column by its header, the fill handle, the corner handles, edge scrolling for every drag, and the pull down for `onRefresh`. Where the grid already has a mouse path, the gestures send the same mouse event, so the two cannot differ. `locks` is how an adapter lets a header drag pin, hide or group a column. `TouchTextKey` names the four strings they show. |
| `LONG_PRESS_MS` | How long a finger rests before it is a long press, 450 milliseconds. |
| `mountTouchHandles`, `placeTouchHandles` | The two round handles at the corners of the selection. `mountTouchHandles` draws and updates them in a body, for an adapter with no framework. `placeTouchHandles` puts them by their cells, for one that draws them itself. |

`@cobalt-grid/dom/column-drag-actions` holds the header drags that go beyond moving a column. It works on the browser's own drag of a header, so it needs nothing of the header view, and both the React grid and the element use it.

| Export | What it is |
| --- | --- |
| `attachColumnDragActions` | Listens for header drags and returns the function that stops it. It shows the picture `hooks.columnDragImage` gives, tells `hooks.onColumnDragOutside` when a header is dropped outside the root, and with `dragToPin` or `dragToHide` pins or hides the column. A header held outside the root is taken by the page, so a drop hides it and Escape, which ends the drag with no drop, keeps it. `listen` says where the events are heard, which is the document by default and the shadow root for a grid in one. |
| `DragHooks` | The two hooks: `columnDragImage` and `onColumnDragOutside`. |
| `PIN_EDGE_ZONE` | How close to the start or end edge, in pixels, a header must be dropped to pin. |

`@cobalt-grid/dom/selection-marks` holds `selectionMarks`, the feature that draws the boxes of the `marks` option over cells (range highlights, the copy outline and paste previews), and `marksOfCell`, the pure part that works out the boxes of one cell. The feature loads only for a grid that has marks.

`@cobalt-grid/dom/models` also exports the feature modules of the shared body. An adapter passes the ones it wants in `features`, and each installs only when a grid needs it.

| Export | What it is |
| --- | --- |
| `richContent`, `RICH_TYPES`, `safeSrc` | Badge, select, progress, rating, tags, image and avatar cells as nodes. `RICH_TYPES` names the data types it draws, and `safeSrc` is the check on an image address. |
| `cellWidgets`, `WIDGET_TYPES`, `rowActions`, `sparklineNode` | Sparkline, link, button, actions and Markdown cells as nodes, with no framework. `WIDGET_TYPES` names the data types it draws. `rowActions(col, row)` is the list of a row's actions with bad entries left out, and `sparklineNode(values, config, label)` is the chart as a node. Every address goes through `safeHref`, and one that fails is drawn as text. The feature reads clicks and keys in its controls from the view's host. It uses the view option `actionMenu` to open the menu of the `inMenu` actions. It is not in `body-models`, so a static body leaves it out. |
| `cellButtons` | The copy button and the read-more button of a cell. |
| `cellDecor` | The `cellClass`, `cellStyle` and `tooltip` of a column, and the notes and conditional formats of the sheet tools. |
| `spans` | Cells that span columns or rows. |
| `wrapText` | Cells of columns that wrap. |
| `rowStyling`, `rowSpacing` | The class and style of `getRowClass` and `getRowStyle`, and the gap between rows. |
| `flash` | Flashes asked for by code, and flashes of columns with `flashOnChange`. |
| `findHighlight` | The tint and marks of a find. |
| `remoteCursors` | The outline and name labels of other users. |

`@cobalt-grid/dom/editors` holds the editors of the body and the code that opens them.

| Export | What it is |
| --- | --- |
| `createEditorHost`, `EditorHost`, `EditorHostOptions`, `EditorHostSession` | The editor feature. It opens an editor in the cell the engine is editing, in the cell, in a pop-up under it or in a dialog, as the column's `editorPlacement` says. Every exit goes through `commitCellEdit`. `begin` opens an editor, and `keys` is the key handler that starts an edit on typing, F2 and Enter. |
| `inlineEditors` | The editors in match order: select, boolean, date, number and text. A text box that was not touched gives back what the cell held. Enter and Tab commit with a move, Escape cancels, and an input method keeps its Enter. |
| `editText`, `coerceEditValue`, `toBoolean` | What an editor opens with for a stored value, how typed text is read back for a column, and what counts as true. The element and the shared body use the same ones. |

`@cobalt-grid/dom/row-extras` holds the row and filter helpers that the React grid and the element share. Each loads in a lazy part of both.

| Export | What it is |
| --- | --- |
| `flipMoves`, `FlipOptions` | Slides the rows and columns that moved after a change of order, with the Web Animations API. |
| `attachCellDnd`, `CellDndHost`, `ROW_DRAG_MIME`, `tsvToHtml`, `htmlToTsv`, `dropText` | The drag of a selected range out of the grid, and the drop of text, a table or a text file on a cell. |
| `indexLetter`, `indexTarget` | The letter a value is filed under in the index bar, and the row a letter scrolls to. |
| `stickyGroups`, `StickyEntry` | The group rows to hold under the header and the totals rows to hold above the foot. |
| `createRowDrag`, `RowDrag`, `RowDragInput`, `RowDragOptions` | Dragging rows inside a grid and between grids, and the keyboard move. The `rowDragGesture` of `@cobalt-grid/dom/gestures` finds the row and hands the events to it. |
| `buildValueTree`, `datePath`, `searchValueTree`, `treeCheck`, `ValueTreeNode`, `TreeCheck` | The value list of a set filter as a tree. |
| `ROW_EXTRAS_CSS` | The rules of frozen and sticky rows, the draft row, the index bar, load more, the end panel and cell drops, in `@cobalt-grid/dom/feature-css`. The element adopts them with the row options. |

`@cobalt-grid/dom/internal` holds the contracts of the shared body renderer: the view, the row and cell models, the slots, the feature, editor and gesture interfaces, and the `VNode` type. Nothing in it is public API yet.

The stylesheet source of the grid lives in `src/css`. `@cobalt-grid/react/styles.css` is built from it.

You do not need to install this package yourself. It comes with `@cobalt-grid/react` and `@cobalt-grid/web-components`, and its API is internal.

## Selection tools and themes

`@cobalt-grid/dom/selection-tools` holds the logic of the selection tools that the React grid and the element share: `createStore` and `SelectionStore` (highlights, the copy outline and the held paste), `buildMarks` (the boxes to draw, as `Mark`), `matchRows` (the rows a `pasteMode: 'update'` paste lands on), `PasteHost`, `PendingPreview`, `RangeHighlight`, `PasteMode`, `PasteSpecial`, `PreviewChange`, `PasteOptions` and `PasteResult`. `SELECTION_MARKS_CSS` in `@cobalt-grid/dom/feature-css` holds the rules of the boxes.

`@cobalt-grid/dom/theme` holds the framework-free code of themes in code: `createTheme`, `builtInThemes`, `builtInTokens`, the token file functions, `ThemeData` (what a token file keeps of a theme), `IconSets` (a function that makes the icons of a set for a framework), `BASE_THEME_NAME`, `BASE_TOKENS`, `THEME_TOKEN_OVERRIDES`, and the colour helpers `parseColour`, `toHex`, `withAlpha`, `contrastRatio`, `CONTRAST_PAIRS`, `AA_RATIO` and `Rgba`. The React and element packages re-export it.
