# @cobalt-grid/web-components

The `<cobalt-grid>` custom element for [Cobalt Grid](../../README.md). Use it from Vue, Angular, Svelte, HTMX or plain HTML.

```html
<script type="module">
  import '@cobalt-grid/web-components';

  const grid = document.querySelector('cobalt-grid');
  grid.columns = [
    { key: 'name', title: 'Name' },
    { key: 'amount', title: 'Amount', dataType: 'currency' },
  ];
  grid.rows = [{ id: 1, name: 'Ada', amount: 1200 }];
  grid.addEventListener('cobalt-cell-edit', (e) => console.log(e.detail));
</script>

<cobalt-grid theme="obsidian" height="420px"></cobalt-grid>
```

On a page with no bundler, host the `dist/standalone` folder and include its `cobalt-grid.js`. Formulas, export and the features above load when first used, and `preload()` fetches them early. See [Loading on demand](../../docs/GETTING_STARTED.md#loading-on-demand).

This element draws with the same renderer as the React grid. It virtualises rows and columns, and has pinned columns, a column menu, condition and set filters, floating filters, page controls, range selection, keyboard navigation, copy and all seven themes. Columns of type `sparkline`, `link`, `button`, `actions` and `markdown` draw with no extra code from you, and `grid.cellRenderer = (params) => node` draws every cell. It edits through the same editors as the React grid, with `editorPlacement`, `editInPlace`, a `read-only` attribute, a `row-resize` attribute and an `audit` log. Row, group and filter options, such as frozen and sticky rows, row captions, row drag, load more, the draft row, filter pills and detail grids, take one `rowOptions` object, and their code loads when it is first set. See [Row options](../../docs/API.md#row-options). It has nearly every feature of the React component: charts, the pivot panel, touch, find, the chat panel, the property grid and the side bar load as parts when first set. It lacks the theme designer, the headless parts and the Gantt view. See the [API reference](../../docs/API.md#the-custom-element) and [Getting started](../../docs/GETTING_STARTED.md). MIT licensed.

## Touch and pen

Fingers and pens work as well as the mouse, with the same code as the React grid: a press and hold opens the cell menu (with `context-menu`), two round handles extend the selection, and headers resize and move by touch. The code loads only on a device with a touch screen, with the first finger or pen, or when you set one of these:

- `el.swipeActions = { left: [{ key: 'delete', label: 'Delete', tone: 'danger' }] }` shows buttons when a row is swiped. Listen for `cobalt-swipe-action` (`{ key, rowId, row, rowIndex }`), or give an action an `onAction`. With `context-menu`, the cell menu also lists the actions of the row, so a keyboard user can run them.
- `el.onRefresh = () => reload()` runs when the grid is pulled down at the top and released. The busy mark stays until the returned promise settles. The `pull-to-refresh` attribute turns it on with no function, and `cobalt-refresh` fires either way. Call `event.detail.waitUntil(promise)` to hold the busy mark.

See [Touch and pen in the element](../../docs/API.md#touch-and-pen-in-the-element).

## Selection tools, formulas, overlays and themes

These load as parts the first time one is set: `rangeHandle`, `rangeHighlights` with `addRangeHighlight`, `copyOutline`, `pasteMode` with `pasteKey` and `pasteSkipBlanks`, `bulkActions`, `previewChanges`, `clipboardJson`, `namedRanges`, `validateFormula`, `formulaHelp`, `overlays` and `groupHeaders` (the menu of a right click on a group header). The column settings `cellClassRules` and `editableWhen` are worked out by a part too. The logic of the selection tools is shared with the React grid in `@cobalt-grid/dom/selection-tools`. `exportAs` takes the XLSX writer options, the `pdf` object and the server-side options `allFromServer`, `maxRows`, `signal` and `onProgress`. `@cobalt-grid/web-components/theme` has `createTheme`, the design token files and `applyTheme(element, theme)`. See [Features that load on demand](../../docs/API.md#features-that-load-on-demand) and [Themes in code for the element](../../docs/API.md#themes-in-code-for-the-element).
## View modes, chat, the property grid and the side bar

- `page-scroll` lets the page scroll the grid under a header that stays at the top of the window. `cardView` (or `card-view="480"`) shows each row as a card when the grid is narrower than the breakpoint. `grid.alignedGrids = [other]` keeps the column widths and the sideways scroll of grids in step. See [Page scroll, cards and aligned grids in the element](../../docs/API.md#page-scroll-cards-and-aligned-grids-in-the-element).
- `grid.chat = { onAsk }` adds an Ask the grid button that opens a panel. Your model asks, the grid's tools answer, and every step can be undone. The conversation is kept when the panel is closed. See [Chat in the element](../../docs/API.md#chat-in-the-element).
- `grid.kanbanView = { laneField, titleField }` and `grid.calendarView = { titleField, dateField }` show the rows as a Kanban board or a calendar, and raise `cobalt-card-move`, `cobalt-item-edit`, `cobalt-item-create` and `cobalt-item-delete`. See [Kanban and calendar views in the element](../../docs/API.md#kanban-and-calendar-views-in-the-element).
- `grid.propertyGrid = { object, schema }` shows one object as rows of names and values with an editor for each, and raises `cobalt-property-change`. See [Property grid in the element](../../docs/API.md#property-grid-in-the-element).
- `grid.sideBar = true` (or the `side-bar` attribute) adds a strip of buttons at one edge that open the columns, filters, pivot and groups panels beside the rows. `{ panels, open, position, width, savedFilters, filterExpression }` sets it up, and `openSideBar(key)` and `closeSideBar()` drive it. It raises `cobalt-side-bar-change`. See [Side bar in the element](../../docs/API.md#side-bar-in-the-element).
- `track-data-mutations` refreshes a row when its data is written to in place. `linkGrids(a.gridEngine, b.gridEngine)` links two elements. See [Linking grids in the element](../../docs/API.md#linking-grids-in-the-element).

The headless parts stay in the React package: they are built on React hooks, and the element is itself the grid.

- `grid.devtools = true` adds a Grid devtools button to the toolbar that opens a panel with the engine's state, timings and a log of changes. `openDevtools()` and `closeDevtools()` do the same from code.
- `import '@cobalt-grid/web-components/designer'` defines `<cobalt-theme-designer>`, a visual designer for themes and grid attributes with a preview grid, contrast checks and export as CSS, `createTheme` code or design tokens. Give it a grid with `for="id"` to edit that grid in place. `@cobalt-grid/web-components/designer-bundle` is one file for a page with no bundler.

## Adding a part

Features that few grids use load as parts, on demand, through a small part host. The first load holds only the names that switch a part on. To add a feature:

1. Write `src/ext/<name>.ts` that default-exports an `ElementPart`: `{ install(cx) }`. `install` gets a `PartCx` and may return `{ update(name), render(state), methods, dispose() }`.
2. Add one line to `PARTS` in `src/ext/registry.ts`: the `props`, `attrs` and `methods` that switch it on, the `events` it raises, and `load: () => import('./<name>.js')`.
3. Run `npx vitest run packages/web-components/src/__tests__/part-host.test.ts`. It fails with the text to paste into `src/ext/triggers.ts`, which is the only thing the first load holds per feature.
4. Declare the types in `src/ext/types.ts` and the `declare public` lines in `src/index.ts`, document the feature in `docs/API.md`, and expose it in the wrappers (`PART_PROPS` in each wrapper's `events.ts`, and `EVENTS` and `ELEMENT_METHODS`).

What `cx` gives a part, and takes back when the element leaves the page: `options(fn)` merges view options at every draw, `features(...)` adds features to the shared view, `cells()` loads the cell features, `menu(fn)` adds cell menu entries, `slot('title' | 'toolbar' | 'footer' | 'popups')` makes a box in the grid, `key(fn)` takes keys before the grid, `header(options)` (options for the header view, such as `slots`), `caps(caps)` (holds the pinned areas to a width), `layout()` (the column layout of the last draw), `css(text)`, `undoable(label, { undo, redo })`, `redraw()`, `notify(text)`, `emit(name, detail)` (only for events the registry line names), `prop(name)`, `el`, `engine`, `ctx` and `root`. A property is on while it is truthy and an attribute while it is present. A part is installed again when the element is put back in the page. Keep what `options` returns steady between draws, or the view redraws every cell.

The parts so far: `fileImport`, the sheet tools (`conditionalFormats`, `colourScales`, `cellNotes`, `cellMerges`), the title bar, pop-ups and the empty area menu, sort options, voice input and the plain-language filter box, the display options, the header slot host (`headerIcon`, `headerButtons`, `headerRenderer`, `floatingFilterComponent` and `renderFloatingFilter`), pinned areas that scroll, resize and collapse (`pinnedMaxWidth`, `resizable-pinned-areas`, `setPinnedArea`), the find bar (`enable-find`, `renderFindBar`, `find`), `searchOptions`, `tooltips`, the view modes (`page-scroll`, `cardView`, `alignedGrids`), the chat, the property grid, the Kanban and calendar views (`kanbanView`, `calendarView`), the selection tools, column rules (`cellClassRules`, `editableWhen`), formulas (`namedRanges`, `validateFormula`, `formulaHelp`), `overlays`, the group header menu, the side bar (`sideBar`, `side-bar`, `openSideBar`, `closeSideBar` and `getSideBarPanel`), the Gantt view (`ganttView`, `cobalt-gantt-shift`, `cobalt-gantt-schedule`), the pivot tools (`pivot-panel`, `enable-pivot-switch`, `pivot-tree-map`, `pivot-drill-down` and `showPivotRecords`) and charts (`enable-charts`, `chartModels`, `createChart` and its kin). See [Features that load on demand](../../docs/API.md#features-that-load-on-demand). `cellNotes`, `cellMerges` and `chartModels` are controlled with the attributes `controlled-cell-notes`, `controlled-cell-merges` and `controlled-chart-models`: the element then only proposes a change in its event, and you apply it by setting the property. See [Controlled notes, merges and charts](../../docs/API.md#controlled-notes-merges-and-charts).
A part that a column option switches on, such as `headerIcon`, has no property to name. The grid asks for it by id: add the option to `slotsNeeded` in `src/extras-needs.ts`, which the header part answers once the grid has drawn, and the element calls `ask('@<id>')`. A method called before its part can install waits for it and runs then.

