# Decisions: Phase 6

> **Status.** Decision 6.1 was accepted by the project owner on 13 December 2026 and is implemented in 2.0.0. Decision 6.3 was accepted earlier, and decision 6.4 was accepted on 15 December 2026. The other sections, 6.2 and 6.5 to 6.7, are still proposals. The project owner decides each one. When a decision is made, mark it here as accepted or rejected, with the date, and update the roadmap.

The size tables at the top of this page were measured at two releases, and each table says which. The rows of the first table come from `node scripts/size.mjs` at release 2.4.0, run on 15 December 2026. The other size tables, the line counts and the test counts were measured on 13 December 2026, at release 1.6.5, and the sections below keep their own labels. Sizes come from `npm run build` and `node scripts/size.mjs`, which bundle with esbuild, minify and treat React as external. The extra breakdowns used the same esbuild settings on a single import. Line counts are `wc -l`. Test counts are lines that open an `it` or `test` call. 1 kB is 1,000 bytes, as in the README.

Formulas, export, row features and text helpers now load on demand, so most rows below come in two kinds. A first load is what a page downloads before anything asks for a lazy part. A whole package includes every lazy part.

## The facts the proposals rest on

Rows measured at release 2.4.0, from `node scripts/size.mjs`:

| Measure | Minified | Gzipped |
| --- | ---: | ---: |
| `@cobalt-grid/core`, whole, every lazy part included | 545.2 kB | 188.9 kB |
| `@cobalt-grid/react` with core, whole | 1,368.3 kB | 470.4 kB |
| React grid first load, `CobaltGrid` with core | 386.7 kB | 139.9 kB |
| React grid first load with the German pack | 393.5 kB | 142.7 kB |
| `@cobalt-grid/web-components` with core, whole | 1,244.5 kB | 423.3 kB |
| Element first load, with core | 238.8 kB | 85.2 kB |
| Core alone, first load: `GridEngine` and `createEnterprisePipelineHook` from the root entry | 186.0 kB | 64.8 kB |
| `@cobalt-grid/vue` | 9.9 kB | 3.5 kB |
| Budgets in `scripts/size-budget.json`: core / react / web-components | 554.0 / 1,377.6 / 1,249.0 kB | 191.9 / 473.9 / 427.0 kB |
| First-load budgets: React grid / element / core alone | 393.9 / 241.6 / 189.7 kB | 142.8 / 86.1 / 66.1 kB |

Rows measured at release 1.6.5, not re-measured at 2.4.0. `size.mjs` has no line for them, so they stand as they were:

| Measure | Minified | Gzipped |
| --- | ---: | ---: |
| React package's own code, core external, whole | 427.2 kB | 145.1 kB |
| `CobaltGrid` alone, core external, first load | 204.9 kB | 74.2 kB |
| `CobaltGrid` alone, core external, with every lazy part | 386.4 kB | 131.4 kB |
| `KanbanView`, `GanttView` and `CalendarView` together, core external | 43.3 kB | 15.1 kB |
| Custom element's own code, core external, first load | 88.7 kB | 32.0 kB |
| Custom element's own code, core external, whole | 129.6 kB | 42.9 kB |
| `@cobalt-grid/sync`, core code it uses included | 42.3 kB | 14.1 kB |
| `@cobalt-grid/sync`, core external | 39.9 kB | 13.1 kB |
| React stylesheet `cobalt-grid.css`, minified | 62.1 kB | 10.5 kB |

The size check also fails when code that only lazy parts use reaches a first load beyond `maxLeak`. At 2.4.0 that is 1,736 bytes in the React grid, against 2,000 allowed, 1,476 bytes in the element, against 1,600 allowed, and 16,078 bytes in core alone, against 16,400 allowed.

| Core subset, bundled from the root entry, at 1.6.5 | Minified | Gzipped |
| --- | ---: | ---: |
| `GridEngine`, the lazy enterprise hook, cell helpers: first load | 117.6 kB | 38.3 kB |
| The same with `FormulaEngine` imported statically | 184.1 kB | 60.4 kB |
| Core code in the element's first load | 140.8 kB | not measured |
| `FormulaEngine` alone | 67.9 kB | 22.6 kB |
| `exportToXlsxBytes` alone | 110.5 kB | 37.9 kB |
| AI helpers: `generateAISchema`, `AIPromptActionRegistry`, `applyNaturalLanguageQuery` | 16.4 kB | 6.1 kB |

| Lazy part, as the element's build splits it | Minified | Gzipped |
| --- | ---: | ---: |
| Formulas: `FormulaEngine` | 65.3 kB | 21.6 kB |
| Export: XLSX, CSV, JSON and PDF writers | 53.5 kB | 20.4 kB |
| Row features: grouping, tree, pivot, detail and server-side rows | 49.9 kB | 17.7 kB |
| Element editing: undo, paste, fill, row selection | 23.8 kB | 8.6 kB |
| Element menus and formula bar | 7.3 kB | 2.9 kB |
| Element group bands and header keys | 7.9 kB | 3.4 kB |
| Element cell renderers | 4.7 kB | 2.2 kB |
| Element themes other than obsidian, alpine and auto | 3.7 kB | 1.2 kB |
| React column and row menus | 32.5 kB | 11.0 kB |

The React build splits the same core parts into chunks within 2 kB of these sizes. It has about 30 more lazy chunks of its own, from 0.2 kB to 13.4 kB each. The largest after the menus are touch input, the cell editors, the formula help and calculated columns.

| Renderer source | Lines |
| --- | ---: |
| `packages/react/src/components/CobaltGrid.tsx` | 3,424. One component function runs from line 693 to line 3,269. |
| `components/grid/`: GridRow, Menus, Header, headerFocus, layout, locale, icons | 3,085 |
| `components/grid/`, all 120 files | 15,551 |
| `hooks/useCobaltGrid.ts` | 1,460. The 23 files in `hooks/` hold 3,922. |
| `packages/web-components/src/index.ts` | 1,941. One class, `CobaltGridElement`. |
| `packages/web-components/src`, all 30 files, tests not counted | 6,489 |
| React tests | 1,171 `it` blocks in 105 files. 154 are in `cobalt-grid.interaction.test.tsx`, which drives the real DOM. |
| Custom element tests | 223 `it` blocks in 25 files. 40 are in `grid-parity.test.ts`. |
| Playwright tests | 236 in `e2e/`. 34 of them, in five specs, mount the element. |

Two findings shape several answers:

1. **Tree shaking already works well, and the heavy parts now load on demand.** `sideEffects: false` lets a bundler drop whatever a consumer does not import. Neither renderer imports `FormulaEngine`, the export writers or the row features statically any more. Each loads the first time a grid needs it, through the lazy parts in `packages/core/src/internal/lazy-parts.ts`, `packages/react/src/components/lazyParts.ts` and `packages/web-components/src/parts.ts`. A first load is 351.0 kB for the React grid and 230.3 kB for the element, against 792.1 kB and 453.7 kB for the whole packages. For a plain page the element ships two builds. `dist/cobalt-grid.bundle.js` is one file with every part. `dist/standalone/cobalt-grid.js` is 162.9 kB minified and 52.7 kB gzipped, and it loads parts from the 28 files in the `chunks` folder beside it.
2. **Most of the interaction logic still lives in the renderers, and it is written twice.** In React, keyboard handling is the `onKeyDown` function in `CobaltGrid.tsx` from line 2,398 to line 2,654, with `clipboardKeys.ts`, `headerFocus.ts` and the edit commit in `useCobaltGrid.ts` beside it. The element has its own versions in `selection.ts`, `clipboard.ts`, `header-nav.ts` and `edit.ts`. None of it needs React or a particular DOM. Selection, the active cell and the editing cell already live in `GridState` in core. Roadmap item 3.5 moves the shared keys and edit rules into a controller.

---

## 6.1 How should the two renderers converge?

**Status: accepted on 13 December 2026, and implemented in 2.0.0.** The owner chose to build a new framework-free DOM renderer that both the React grid and the custom element mount. It is option A below. The renderer is new code. It is not a port of either old renderer. It is `@cobalt-grid/dom`, and it is the only body and header of the React grid and the custom element. The old React body and the element's old body are deleted. The rest of this section keeps the reasoning from before the build. The numbers, the file layout and the sizes in it are those of 1.6.5, not of 2.0.0.

**Decision:** pick the way the React grid and `<cobalt-grid>` come to share one implementation, or decide that they will not.

### Options and their real costs

| Option | What it costs here |
| --- | --- |
| **A. Extract a framework-free DOM renderer** | The code it replaces is large: `CobaltGrid.tsx` at 3,424 lines, `components/grid/` at 15,551 lines and `useCobaltGrid.ts` at 1,460, against 6,489 lines in the element. Custom React cell renderers need a bridge, and that bridge is the main risk. The roadmap puts the net saving at 4,000 to 7,000 lines, with the source growing before it shrinks. |
| **B. Wrap the React grid inside the custom element** | Measured: the React grid plus React 19.3.1 and react-dom comes to **580.4 kB minified, 195.3 kB gzipped** for a first load. That is 2.5 times today's element first load of 230.3 kB. With every lazy part it is 962.2 kB and 316.0 kB. A React app that uses the element loads React twice. Menus portal to `document.body`, so they escape the Shadow DOM and lose its styles. `renderCell` returns a `ReactNode`, so Vue and Angular users cannot use their own components. Each element release is tied to the React version bundled inside it. |
| **C. Keep two renderers** | No work up front, but you pay for every feature twice, forever. The element is virtualised and has the column menu, set filters, a pager, keyboard navigation, range selection, undo, paste, fill, row selection and seven themes. It still lacks the features under [Not in the element](API.md#not-in-the-element), and the React grid keeps gaining features. Roadmap items 3.1, 3.2, 3.3 and 3.5 exist because of the copies. The feature matrix lists the gap as number 8 under "Largest gaps". |

### Why A

A is the only option that stops the drift. B is too heavy for the users the element is meant to serve, and C doubles the cost of every later feature.

The order that pays back first is to move the interaction logic into a framework-free controller before the renderer is built. That is roadmap item 3.5. Selection that follows the row, pending states, conflict handling and deferred reordering are built in core already. Rules that are still written twice, such as the edit commit, the clipboard keys and the header keys, should land once in the controller, so the new renderer is written against it and not against either old renderer.

### Module boundaries

This is the sketch from 10 December. The owner decided the direction, not the file layout, so item 3.9 may change it.

```text
@cobalt-grid/core        no DOM, no dependencies (rule unchanged)
  controller/            new; moved out of useCobaltGrid.ts and CobaltGrid.tsx
    grid-controller.ts   owns GridEngine, FormulaEngine, HistoryManager,
                         AuditGovernanceManager, validation, smart fill
    commands.ts          pure: key descriptor + state -> command
                         (move, extend, edit, commit, copy, cut, paste, fill, undo)
    evaluation.ts        visible-grid formula provider and pass cache
    clipboard.ts         re-uses parseClipboardMatrix, serializeRangeToTSV

@cobalt-grid/dom         new package, framework free, depends on core
  index.ts               createGrid(host, options) -> GridView { update, destroy, api }
  layout.ts              the shared layout maths, from react/components/grid/layout.ts and the element's layout.ts
  viewport.ts            ResizeObserver, scroll, scaling and re-basing, row range
  row-pool.ts            recycled slots keyed by index % slotCount,
                         a per-row dirty key with the same rules as today's row memo
  cells.ts               default content per dataType; sparkline as plain SVG
  header.ts              bands, headers, floating filters, resize, drag, header focus
  editors.ts             text, number, date, select and boolean editors
  menus.ts               column menu, context menu, set filter, columns panel, export
  chrome.ts              toolbar, formula bar, group panel, status bar, pager
  events.ts              delegated pointer, keyboard and clipboard -> controller
  a11y.ts                ARIA attributes and the live region
  locale.ts, locales/    shared with react and the element
  styles/cobalt-grid.css moved from react
```

Extension contract in `@cobalt-grid/dom`:

- `renderCell(params)` returns a string, a `Node` or `null`.
- An optional pair, `mountCell(el, params)` and `unmountCell(el)`, lets a framework own a cell's content. The element has `mountCell` today. Each wrapper would use it for its own components.
- An `overlayRoot` option says where popovers go. It defaults to `document.body`, and the element passes its shadow root. That fixes the theme problem the architecture page describes for portals.
- `GridView.update(options)` takes the full option object and changes only what differs. Both wrappers call it.

### What each package keeps

| Package | Keeps |
| --- | --- |
| `@cobalt-grid/react` | `<CobaltGrid>` as a wrapper that mounts a `GridView` in `useLayoutEffect` and maps props to `update`. `useCobaltGrid`, now a thin hook over the controller. A cell bridge that renders `renderCell` and `renderDetailRow` results through portals into cells mounted with `mountCell`. `toolbarExtras`. `IntegratedChart`, the `Sparkline` component, the Kanban, Gantt and calendar views, `CobaltWorkbook`. The `./styles.css` and `./locales/*` exports, re-exported from `@cobalt-grid/dom` so import paths do not change. |
| `@cobalt-grid/web-components` | Attributes, properties and events. HTML table and inline JSON hydration. `src` loading. The shadow root, styled with `adoptedStyleSheets`. All seven themes, because the stylesheet is shared. |
| `@cobalt-grid/vue` | Its typed wrapper over the element. |

### What the renderer must cover

This is the inventory for the people who build it. It lists what the React grid and the element draw and handle today. "Element today" says whether `<cobalt-grid>` has the feature now. A "No" means the element lacks it, so the new renderer is the first time it reaches the element. Everything in the React column is needed, because React is to mount the same renderer.

The lists come from the props and column options in [API.md](API.md), from `packages/react/src/components` and from `packages/web-components/src`. Check a row against the source before you rely on it.

**Body and layout**

| Feature | Element today | Notes |
| --- | --- | --- |
| Row virtualisation with recycled slots | Yes | React keys slots by `index % slotCount`. The element uses the core `GridVirtualizer`. |
| Column virtualisation of the centre zone | Yes | Core `AxisVirtualizer`. React has `columnOverscan`. |
| Scroll scaling and re-basing past the browser height cap | Yes | Both have a copy of the maths. The shared renderer needs one. |
| Row overscan, `rowOverscan` | Part | The element has a fixed overscan. |
| Fixed row height, `rowHeight`, `defaultRowHeight`, `rowSpacing` | Yes | The attribute is `row-height`. |
| Auto row height, `autoHeight`, `getRowHeight`, `measureRow`, scroll anchoring | No | Scroll anchoring restores the first visible row after heights change. |
| Auto grid height, `minHeight`, `maxHeight`, `initialViewportSize` | No | The element takes a `height` attribute. |
| Pinned columns, left and right, sticky | Yes | `lockPinned`, `pinnable`, drag to pin. |
| Pinned rows, top and bottom | Yes | They cannot be selected or edited in the element. |
| Group rows, tree rows, pivot and subtotal rows, `groupRowRenderer` | Part | The element opens and closes them. It has no `groupRowRenderer`. |
| Master-detail rows, `renderDetailRow`, `expandedDetailRows` | Yes | The element cannot reach detail rows by keyboard. |
| Full-width rows, `isFullWidthRow`, `renderFullWidthRow` | No | |
| Cell spans: `colSpan`, `rowSpan`, `autoMergeColumns`, merged cells | Part | The element lacks manual merging. |
| Skeleton and loading rows for server-side blocks, `renderLoadingCell`, `loading` | Part | The element has no `renderLoadingCell`. |
| Striped rows, row lines, column lines, `getRowClass`, `getRowStyle` | No | |
| Row density and the density toggle | No | |
| Row numbers, `rowNumbers` | No | |
| Footer rows, `ColumnFooterRow`, column totals | No | |
| Cell flash on change, `flashOnChange` | Yes | |
| Cell tooltips, `tooltip`, `tooltips` | Yes | |
| Wrapped text, `wrapText` | No | |
| Hover highlight of a column, `highlightHoveredColumn` | No | |
| Empty, overlay and loading states, `renderOverlay` | Part | |

**Header**

| Feature | Element today | Notes |
| --- | --- | --- |
| Sticky header, header height, `hideHeader` | Yes | |
| Column group bands, nested, `groupHeaderHeight`, `columnGroupShow` | Yes | |
| Sort indicators and click and multi-sort keys | Yes | `sortCycle`, `multiSortKey`, `maxSortColumns`. |
| Floating filter row | Yes | |
| Column resize by drag and keyboard, double-click auto-size | Yes | `autoSizeOptions`, `fitColumns`, `flex`. |
| Column reorder by drag, `lockPosition` | Yes | |
| Drag to group | Yes | The group panel shows chips. |
| Drag to pin and drag to hide, `dragToPin`, `dragToHide` | No | |
| Header keyboard focus and navigation | Yes | Keys are written twice today. See item 3.5. |
| Header components, `HeaderComponent`, `headerRenderer` | No | |
| Header check-all box, copy button, `headerCheckAll`, `copyButton` | No | |
| Select a column by clicking its header, `selectColumnOnHeaderClick` | No | |

**Cell content and renderers**

| Feature | Element today | Notes |
| --- | --- | --- |
| Default text, number, date, boolean, percent and currency formats | Yes | Through `formatCellValue` and the locale. |
| Built-in renderers: badge, progress, rating, sparkline, select | Yes | |
| Tags, links, pictures, markdown and other rich types | No | React draws them from `CellContent`. The element's renderers cover badge, progress, rating, sparkline and select. |
| Custom `renderCell` and column `cellRenderer` | Part | React nodes there. The element takes DOM nodes, `mountCell` and framework slots. |
| `valueFormatter`, `valueGetter`, `cellClass`, `cellStyle` | Yes | |
| Formula cells | Yes | Formulas load on demand. |
| Calculated columns, `enableCalculatedColumns` | No | |
| Row actions column, `ActionsCell` | No | |
| Conditional formatting, cell notes | No | |
| Remote cursors | No | |

**Editors**

| Feature | Element today | Notes |
| --- | --- | --- |
| Text, number, date and boolean editors | Yes | |
| Select editor and options | Yes | |
| Searchable drop-down, date and time box, rich editors | No | `SearchSelectEditor`, `DateTimeBox`, `ExtraEditors`. |
| Edit triggers, Enter and Tab moves, blur rules | No | `editTrigger`, `editEnterMoves`, `editTabMoves`, `editBlur` are React options. The element has fixed behaviour. |
| Validators and the invalid mark | Yes | |
| `invalidEdits`, `onBeforeCellChange`, `onBeforeAction` | No | |
| Held edits, `holdEdits`, `onSaveEdits` | No | |
| Row edit mode, record form | No | |
| Formula bar and formula help | Part | The element has the bar, not the help. |

**Selection, clipboard and fill**

| Feature | Element today | Notes |
| --- | --- | --- |
| Active cell and keyboard navigation | Yes | `navigateToNextCell` and `keyboardShortcuts` are React options. |
| Range selection by mouse and keyboard | Yes | Shift, Ctrl, whole row and whole column. |
| Row selection with checkboxes | Yes | Off until `row-selection` is set. |
| Select all and its scope, `selectAllScope`, `isRowSelectable` | No | The element selects all rows. |
| Copy, cut, paste, copy with headers, TSV and JSON | Part | The element has no `clipboardJson`. |
| Clipboard hooks, `onBeforeCopy` and the others, `processCopyValue` | Part | |
| Fill handle, drag fill, Ctrl+D, smart fill | Yes | `no-fill-handle` turns it off. |
| Undo and redo | Yes | `HistoryManager`, with buttons behind an attribute. |
| Audit log | No | |
| Row drag and drop, `enableRowDrag`, `canRowDrop` | No | |
| Row resize by drag | No | |
| Find bar and highlight | No | |

**Menus, panels and chrome**

| Feature | Element today | Notes |
| --- | --- | --- |
| Column menu with sort, pin, hide, group, filter | Yes | Loads on demand. |
| Context menu and `contextMenuItems` | Yes | Behind an attribute. |
| `columnMenuItems` | No | |
| Set filter, text, number and date filters, `filterComponent` | Part | No `filterComponent` or filter builder. |
| Toolbar with the search box, export buttons and undo buttons | Yes | `toolbarItems`, `toolbarExtras` and `renderToolbar` are React options. |
| Status bar and aggregates | Part | Count, sum, average, minimum and maximum only. |
| Pager, page sizes, `renderPager` | Part | No `renderPager`. |
| Side bar, columns tool panel, pivot panel | No | |
| Group panel | Yes | |
| Full screen | No | |
| Charts, `IntegratedChart`, `enableCharts` | No | |
| Save and restore layout, `persistState` | No | |
| Export menu: XLSX, CSV, JSON, PDF, Markdown | Yes | Export options that choose what is written are missing. |
| Printing | No | `printGrid.ts` in React. The element has no print stylesheet. |

**Input, direction and display**

| Feature | Element today | Notes |
| --- | --- | --- |
| Touch input: tap, long press, handles, drag by touch | No | `touchInput.ts` and `touchHandles.tsx` are 704 and 64 lines. |
| Right-to-left layout, `dir`, `auto` | Yes | Header, body, pinned sides, scroll and keys all flip. |
| Zoom, `zoom`, wheel zoom, slider | Yes | `enableZoom` in React. |
| Seven themes and `auto` | Yes | Values are copied by hand into the element. See roadmap item 3.2. |
| Locale text, 15 packs, number and date formats | Yes | The element keeps a 103-key default. See roadmap item 3.3. |
| Accessibility: ARIA grid roles, row and column counts, live announcements | Yes | `announceChanges.ts` in React. |
| CSP and CSS layers, `nonce` | Yes | |
| Server-side data blocks, `serverSide` | Yes | |
| Live data from `@cobalt-grid/sync` | Yes | Through the engine. |

The cell bridge for React `renderCell` results, the cells that scroll with many portals, and touch input are the three risks to prove first. Cell renderers and scrolling are also the parts the roadmap names as the hard ones.

### Migration order

This is the proposed order from 10 December. The owner has decided the direction, not the order. Each step is a minor release of every package, and public props, attributes and events do not change.

| Step | Work | What ships | Safety net |
| --- | --- | --- | --- |
| 0 | Make the interaction tests and the Playwright suite renderer-neutral. The harness in `cobalt-grid.interaction.test.tsx` already drives the DOM. Give it a second mount function for the element and mark the gaps as expected failures. | Nothing visible. A parity score. | The suite itself |
| 1 | Create `@cobalt-grid/dom` with the moved pure modules: layout, locale, locale packs, CSS. React imports from it. Add the package to `release.yml`, `size.mjs`, `size-budget.json` and `check-packages.mjs`. | Seven packages. React unchanged in behaviour. | Existing React tests |
| 2 | Extract `GridController` into core, as roadmap item 3.5 plans. React uses it. The element uses it with its current renderer. | The element gains the edit and clipboard rules React already has. | React tests stay green. The element's expected failures go down. |
| 3 | Build `viewport.ts`, `row-pool.ts`, `cells.ts`, `events.ts` and `a11y.ts`. Mount them in the element first. | One body renderer exists, in one host. | Element parity tests. Playwright virtualisation spec run against the element. |
| 4 | Build `header.ts`, `editors.ts`, `menus.ts` and `chrome.ts`. The element adopts them. | The element reaches parity. | Full parity suite on the element |
| 5 | React gets an internal opt-in, for example `unstable_domRenderer`. Run both suites both ways. Compare with the browser benchmark in `docs/BENCHMARKS.md`. | React users can try the new path. | Frame times within 10 percent of the old path |
| 6 | Make it the React default. Keep the old path for one minor as a fallback. | One renderer by default | Same |
| 7 | Delete `GridRow.tsx`, `Header.tsx`, `Menus.tsx` and most of `CobaltGrid.tsx`. | One renderer | Same |

The element goes first because it has fewer users and fewer tests that can break. React switches only once the new path has proved itself there. Any change to visible behaviour at step 6 is a breaking change and moves the switch to 2.0. The likeliest one is the `renderCell` limit in ARCHITECTURE.md, which says changing `renderCell` alone does not redraw rows already on screen. The bridge would change that.

### Size and effort

The estimates from 10 December are withdrawn. They rested on 4,700 lines of React renderer and a 137 kB element, and both are far from today's code. Redo them when item 3.9 is planned. Until then, these are the fixed points:

| Package | First load now, min / gzip | Budget, min / gzip |
| --- | --- | --- |
| React grid | 351.0 / 124.7 kB | 360.0 / 126.0 kB |
| Element | 230.3 / 80.4 kB | 236.0 / 81.0 kB |

The new renderer has to fit the first-load budgets above, and it counts as lazy code only where a part loads it on demand. The old 10 to 14 week estimate is not a figure to plan with. The biggest unknowns are still the React cell bridge and scroll performance with many portal cells. Step 5 measures both before anything is committed.

### What would change the plan

- **A slow bridge.** If step 5 shows the React bridge costs more than 10 percent in frame time, keep React on its own body renderer. Share only the controller, header, menus and chrome. That would reopen the decision.
- **Few non-React users.** The owner has weighed this and chose A. If issues and downloads after the first publish show almost no demand for the element, the case for the renderer weakens. Step 2 still pays for itself.

### First step

Roadmap item 3.5, the shared controller. Then step 0: add a mount function for the element to the interaction test harness and record how many of the 154 tests it passes today. The packages are on npm, so this can start.

---

## 6.2 Should `core` be split into entry points?

**Status: decided on 15 December 2026. The owner accepted the recommendation below.** Formulas, export, row features and text helpers already load on demand through lazy parts inside core. What is left is whether the rest of core should also get public subpath imports.

**Decision:** keep one main entry for `@cobalt-grid/core`, with the few subpaths it has now, or add subpaths such as `/formulas` and `/io` for the parts that load on demand.

### Where things stand

The sizes here are from release 2.4.0, not the 1.6.5 table at the top of this page. No build was run for this section. They come from the README and from `scripts/size-budget.json`.

| Measure | Minified | Gzipped |
| --- | ---: | ---: |
| `@cobalt-grid/core`, whole, from the README | 545 kB | 189 kB |
| Budget for `core` | 554.0 kB | 191.9 kB |
| React grid first load, from the README | 386 kB | 140 kB |
| Budget for the React grid first load | 393.9 kB | 142.8 kB |
| Element first load, from the README | 237 kB | 85 kB |
| Budget for the element first load | 241.6 kB | 86.1 kB |

- `packages/core/package.json` has 16 entries in `exports`. Six are public: `.`, `./link`, `./data-worker`, `./export-worker`, `./filter-sql` and `./legacy-excel`. Ten sit under `./internal` for the other packages, and API.md says they are not public. `sideEffects` is `false`.
- `filter-sql` and `legacy-excel` are not re-exported from the root. A page that never imports them never bundles them. They show what a subpath has to offer to earn its place.
- `packages/core/src/index.ts` is 77 `export *` lines. `packages/core/src/internal/lazy-parts.ts` defines nine lazy parts: formulas, export, enterprise, pipeline, infer, queue, plugins, text and column edits. `preload` in `packages/core/src/lazy.ts` names six of them.
- `scripts/size.mjs` fails when code that only lazy parts use reaches a first load beyond `maxLeak`: 2,000 bytes for the React grid and 1,600 for the element. It also has a line for a page that uses core alone, `GridEngine` and `createEnterprisePipelineHook` from the root entry. At 2.4.0 it is 186.0 kB, or 64.8 kB gzipped, with 16,078 bytes of leak. The 117.6 kB figure at 1.6.5 in the table at the top of this page was a different import set, with the cell helpers.
- Core builds with plain `tsc -p tsconfig.json`, so every source file is already in `dist`. A new subpath needs one `exports` entry and one entry file. `scripts/check-packages.mjs` runs publint and attw and checks every `exports` target is in the tarball, so it covers a new entry with no change. `scripts/check-api-docs.mjs` makes every exported name appear in API.md.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **A. Keep the root complete and add no subpaths** | No work. The lazy parts already keep heavy code out of a first load for every bundler user. An app that never uses formulas or export still has their chunks on its server, and the single-file element bundle holds them. |
| **B. Subpaths for the lazy parts, root unchanged** | A small build cost. But while the root still re-exports everything, an import from `@cobalt-grid/core/formulas` gives a bundler user nothing the root import does not. Each subpath is public surface under semantic versioning and needs its own row in API.md. Moving a file later breaks it. |
| **C. Subpaths for the lazy parts, removed from the root** | The only split that changes what a bundle holds. It breaks every root import of `FormulaEngine`, the export writers or the row features, so it waits for 3.0. Imports in `packages/react` and `packages/web-components` would move too. The gain over the lazy parts is close to nothing for a first load. |

### Recommendation: option A

Do not split core further. Tree shaking and the lazy parts already keep first loads within budget. Option B adds surface and saves nothing. Option C breaks imports for a gain the size check cannot see. Add a new subpath only on the pattern of `filter-sql` and `legacy-excel`: a self-contained feature, left out of the root, that most pages never need.

### Consequences

- The import paths users have today stay as they are.
- The claim that a page using core alone stays small rests on a figure from 1.6.5. A size line for it keeps the claim checked.
- The size table at the top of this page is out of date for 2.x and should not be quoted.

### What would change my mind

- A real consumer whose bundler fails to tree-shake core.
- A Node user who needs the importers without the rest of core loaded at start-up.
- A request to load or drop a lazy part by hand that `preload` does not cover.

### Work items

| Item | Done when |
| --- | --- |
| Add a size line for core used alone: `GridEngine` and `createEnterprisePipelineHook` from the root entry, with a first-load budget and a `maxLeak`. | `scripts/size.mjs` reports it, `scripts/size-budget.json` has its budget, and CI fails when it grows past the budget. |
| Refresh the size table at the top of this page from a 2.4.0 build, or label it as 1.6.5 only. | Every size on this page matches `node scripts/size.mjs` at the release it names. |

---

## 6.3 What is the support policy?

**Status: decided.** The proposed policy below was adopted. The written policy is in [SUPPORT.md](SUPPORT.md). The floors in `engines` and the React peer range were raised to match, and CI now tests Node 22, 24 and 26 and a React 18 job.

**Decision:** state which React, Node, browser and TypeScript versions are supported, and for how long a major version gets fixes.

### Where things stood

This is the state before the decision, from 10 December.

- The React peer range was `>=18.0.0`, which claims every future React. Only React 19 was installed and tested.
- `engines` said Node `>=20.0.0` in every package and in `examples/server-node`. CI tested Node 20 and 22. Node 20 reached end of life on 30 April 2026.
- Playwright tests the latest Chromium, Firefox and WebKit. The build targets ES2022. XLSX import needs `DecompressionStream`.
- SECURITY.md said security fixes go into the latest release only.

Nothing is published yet, so the floors could be raised without a major version. Today `engines` is `>=22.0.0`, the peer range is `^18.0.0 || ^19.0.0`, CI runs Node 22, 24 and 26 and a React 18 job, and SECURITY.md links to SUPPORT.md.

### The adopted policy

The table is the proposal as written. [SUPPORT.md](SUPPORT.md) is the authority and differs in three rows. TypeScript is tested at the `^5.7.2` release installed for development. Vue 3.4 and later is added. The Node and React rows match.

| Area | Supported | Tested in CI | How support ends |
| --- | --- | --- | --- |
| React | 18 and 19. Peer range `^18.0.0 \|\| ^19.0.0`. | One job on 18, one on 19 | A React major is dropped only in a Cobalt major, and no sooner than 12 months after the next React major ships. A new React major is added in a minor once CI passes on it. |
| Node, for SSR, core in Node, importers and tooling | The upstream Active and Maintenance LTS lines: today 22, 24 and 26. `engines` becomes `>=22`. | 22, 24, 26 | Testing on a line stops when it reaches upstream end of life. The `engines` floor is raised in the next major. |
| Browsers | The last two major versions of Chrome, Edge, Firefox, and Safari on macOS and iOS, plus the current Firefox ESR. The floor is ES2022 support and, for XLSX import, `DecompressionStream`: Safari 16.4, Firefox 113, Chrome 80. | Playwright: latest Chromium, Firefox and WebKit | Rolling. A change that breaks a supported browser is a bug. |
| TypeScript, for the published types | 5.7 and later | 5.7 and latest | The floor is raised only in a major. |
| Live data protocol | Version 1 for the whole 1.x line of `@cobalt-grid/sync`. | Conformance kit against both reference servers | Within a major, the protocol only gains optional, additive features. |
| Reference servers | PHP 8.1 or later. Node as above. | Their own tests | Examples are not under semantic versioning. They follow the current protocol. |

| Release line | Gets |
| --- | --- |
| Latest minor of the current major | All fixes and features |
| Earlier minors of the current major | Nothing. Upgrade within the major. |
| Previous major | Security fixes and fixes for data loss, for 6 months after the next major ships |
| Older majors | Nothing |

Check the Node dates against the official release schedule on nodejs.org before publishing.

### Recommendation and reason

Adopt the table. It matches what one maintainer can actually test: two Reacts, three Nodes, three browser engines. It drops Node 20 while that is still free to do. It replaces an open-ended peer range with a promise that CI checks.

### What would change my mind

- A sponsor or a large adopter who needs a longer window for the previous major. Then extend it to 12 months.

### First step

Done. It was one pull request before 1.1 that did five things:

1. Set `engines` to `>=22` in all packages and in `examples/server-node`.
2. Change the CI matrix in `.github/workflows/ci.yml` to 22, 24 and 26.
3. Set the React peer range to `^18.0.0 || ^19.0.0`.
4. Add a CI job that installs React 18 and runs the React tests.
5. Put the table in SECURITY.md under "Supported versions" and link it from the README.

---

## 6.4 How far should the AI features go?

**Status: decided on 15 December 2026, for the plain-language filter, and built under roadmap item 8.17.** The owner chose that the plain-language filter uses the app's own model, with the built-in phrase reader as the offline fallback. The grid ships no model and no API keys, and makes no network call. The app passes a function, `naturalLanguageFilter`, as it passes `chat.onAsk` to the chat panel. That function is sent the column schema and the phrase, and sample rows only when the app sets `aiSampleRows` above 0. The grid checks the reply with `validateFilterModel` and never runs anything it holds. It uses the reader when the function throws, takes more than 20 seconds or gives a reply the check refuses. The applied filters show as chips and can be undone.

Because the reader is the fallback, and a fallback that reads little is not worth having, the rule below to freeze it is replaced for this feature. The reader now reads dates, number ranges, negation, `and` and `or` across columns, values the columns hold and synonyms of column titles, and it has a table of tests. It stays English and rule based, with no model inside it. The earlier recommendation to export a public `GridCommand` and `applyGridCommands` was not part of this decision and is not built. The rest of the section is kept as it was written before the decision. Its sizes and line counts are those of 1.6.5.

**Decision:** deepen the built-in AI helpers, or keep them as small hooks the user drives with their own model.

### What exists

- `generateAISchema` and `AIPromptActionRegistry` are in `ai-and-formatting.ts`.
- `applyNaturalLanguageQuery` is about 640 lines of English-only rules in `views-and-plugins.ts`, from line 196 to the end of the file. Its public result, `NLQueryAction`, carries only a type and a summary. The structured operations live in a private `NLOp` type.
- `AuditGovernanceManager`, 2.0 kB minified, is always in the React first load through `useCobaltGrid`. The rest of the AI helpers come to 14.4 kB, and a bundler drops them when unused. All of it is 16.4 kB.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **Deepen**: richer parser, built-in model calls | Model calls mean a provider SDK or a hand-written HTTP client in core. That breaks "no runtime dependencies in core". It also drifts towards a hosted service, which is under "Not planned". Growing the rule parser means more languages and more phrasings, a maintenance sink with no end. |
| **Keep as hooks** | Close to no work. But today a user's model cannot drive the grid in a typed way, because the command shape is private. |
| **Remove** | Saves 16.4 kB that unused code already does not cost. Loses a feature the README and a demo advertise. |

### Recommendation: keep as hooks, and make the commands public

Freeze the rule parser as an English convenience. Do not grow it. Instead, export the command shape so a user's own model can drive the grid safely:

- a public `GridCommand` union based on today's private `NLOp`: sort, filter, group, show or hide columns, search, clear;
- `gridCommandSchema`, a JSON Schema for tool calling;
- `applyGridCommands(engine, commands)`, which checks every column key and filter operator and rejects what it cannot apply.

The parser then becomes one producer of `GridCommand` values, and the user's model becomes another. Edits proposed by a model keep going through `AuditGovernanceManager`, which already exists. This makes the feature more useful without adding a dependency.

### What would change my mind

- Repeated requests for built-in model integration. That would ship as a separate `@cobalt-grid/ai` package with provider adapters, never in core.

### First step

Export `GridCommand` and add `applyGridCommands` with tests for unknown keys and operators. Then rewrite `applyNaturalLanguageQuery` to build commands and call it.

---

## 6.5 Which key strategy is the default for new rows?

**Status: decided on 15 December 2026. The owner accepted the recommendation below.**

**Decision:** pick the way of keying new rows that the protocol, the docs and the examples lead with: keys generated in the browser, or temporary keys the server swaps for its own.

### Where things stand

- The protocol already leads with client keys. PROTOCOL.md, under "Row key", calls them the default, and its `tableInfo` example has `keyMode: "client"`. It describes temporary keys as being for databases that assign their own keys. Version 1 supports both, and each table states which it takes in `keyMode`.
- The sync client leads with client keys too. `addRow` in `packages/sync/src/client.ts` makes a `tmp:` key only when `tableInfo.keyMode` is `"server"`. Otherwise it calls `generateKey`, which defaults to `crypto.randomUUID()`, with a fallback where that is missing. A row added straight to the engine is re-keyed to a `tmp:` key only on a `"server"` table.
- The examples do not say which they lead with. The `orders` table in `examples/server-node/src/tables.js` and the conformance fixture in both servers use `keyMode: "both"`. On a `"both"` table the client never asks for a temporary key, so the demo in `examples/server-node/demo` already adds rows with UUIDs. The mock server in `examples/starters/react-live` uses `"client"`.
- The Node server answers a temporary add with `randomUUID()`, in the `add` case of `examples/server-node/src/store.js`. So its own example never shows the case temporary keys exist for: an integer key from the database. The PHP server issues integers from a counter in `cg_meta`, in `examples/server-php/src/mutations.php`, but it serves only the conformance table.
- Conformance test 2 in `tools/protocol-conformance/kit.mjs` checks that the fixture has `keyMode: "both"`. So do `examples/server-node/test/reads.test.js` and `examples/server-php/tests/run.php`. The fixture has to stay on `"both"` so the kit can test both paths.
- No guide explains the choice. Getting started has no live data section. The sync README mentions temporary keys in one table row.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **A. Client keys lead** | The database key column must hold a UUID or other text. Both reference servers already store the key as `TEXT`. A table with an integer key needs a second, unique text column for the protocol key. In the client it is the short path, with no swap and nothing to follow. |
| **B. Temporary keys lead** | Fits an auto-increment schema as it is. In the client it is the long path. `#replaceKey` in `client.ts` rewrites every queued operation and `afterKey` that names the temporary key. The engine's `replaceRowId` renames the row's pending changes, undo history and audit entries, and `useCobaltGrid` follows it. A temporary key means something inside one mutation only, so edits behind an add in flight wait for the real key. Three tests in `packages/sync/src/__tests__/client.test.ts` and a third of the convergence seeds cover it. An app that leads with it takes on all of these moving parts. |
| **C. Leave it unsaid** | No work. Readers copy `keyMode: "both"` from the example. That tells them nothing and gives their server more paths to test. |

### Recommendation: option A, client keys lead

Lead with client UUID keys everywhere. It is what the protocol and the client already do, and it has the fewest moving parts. Present temporary keys as the route for a database that must assign integer keys and cannot hold a text key beside them. Keep the conformance fixture on `"both"`.

### Consequences

- No protocol or client code changes. The change is to one example table, its tests and the docs.
- An adopter with an integer schema reads one extra section. Nothing they rely on goes away.
- The Node example gains a table that shows the swap as a real database would do it.

### What would change my mind

- Evidence that most adopters have integer keys they cannot change and cannot add a text column beside. Even then the client default should stay, and only the order in the docs would change.

### Work items

| Item | Done when |
| --- | --- |
| Set `orders` in `examples/server-node/src/tables.js` to `keyMode: "client"`. | The demo still adds rows, `examples/server-node/test/reads.test.js` expects `"client"` for `orders`, and the server's tests pass. |
| Add a small table on `keyMode: "server"` to the Node example whose temporary adds get integer keys, not UUIDs. | A test adds a row with a `tmp:` key, the result maps it to an integer key sent as a string, and an edit queued behind the add reaches the real row. |
| Write a "Row keys" section in the sync README, client keys first, and link it from the Node server README. | The section says when to use each mode, shows `generateKey`, and names the example table for each mode. |

---

## 6.6 Is offline editing in scope?

**Status: decided on 15 December 2026. The owner accepted the recommendation below.**

**Built:** option B. The sync client takes a `storage` hook that keeps its queue across a reload. The notes below describe the client before it.

**Decision:** say whether editing offline for long periods, with merging and no server to decide, is part of this project, and if it is, where it lives.

### Where things stand

- Protocol version 1 rests on server authority. PROTOCOL.md, under "Server authority", says the server decides every operation and its order, and every client converges on that order. Each `set` is checked against `baseVersion` and `before`, under "The version check".
- The sync client copes with short outages. Its status goes to `offline`, one of the `SyncStatus` values in `packages/sync/src/client.ts`. Requests retry with backoff from 1 to 30 seconds. A lost reply is resent with the same mutation id. On `reset` the client reloads and keeps its queue.
- The queue lives in memory only. `#queue`, `#inflight` and `#nextMutationId` are private fields of `SyncClient`, and nothing writes them to storage. A reload or a closed tab loses unsent edits. The client id can be passed in as `clientId`, but the next mutation id cannot. The sync README does not say that a reload loses edits.
- The server keeps at least 1,000 change events, and stored mutation results for at least 24 hours. See "History and reset" and "Idempotent replay" in PROTOCOL.md. A client further behind gets a `reset`. A mutation resent after 24 hours may be applied as new.
- The default `conflictPolicy` is `last-write-wins`. On `version_conflict` the client sends the edit again from the latest version. After a long time offline, that would overwrite what others changed meanwhile, and nobody would be told.
- `@cobalt-grid/core` already marks cells and rows pending or rejected, so a conflict found on reconnecting has somewhere to show.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **A. Out of scope, said plainly** | No code. Users who need it build their own layer or use another tool. |
| **B. Short offline: keep the queue across a reload** | Lives in `@cobalt-grid/sync`, not a new package. The app passes a storage hook, so no storage library becomes a dependency. The client saves the queue, the mutation in flight, the client id and the next mutation id, and loads them on start. It fits version 1, because idempotency is keyed on client id and mutation id. Two costs are real. Edits replayed after a long gap must not use `last-write-wins`, or they overwrite others' work. A mutation in flight for more than 24 hours loses its replay guarantee. The convergence test in `packages/sync/src/__tests__/convergence.test.ts` would need reload steps. |
| **C. Long offline with merging, such as a CRDT** | A new data model, with tombstones and merge rules per column type. It contradicts server authority, the per-field version check, retired keys and the rule of one mutation in flight, so it cannot be version 1. Both reference servers and the conformance kit would need a second protocol. Months of work, in a package of its own, with its own servers. |

### Recommendation: long offline is out of scope, short offline is a later item

Rule out option C for this project. It needs a different authority model, and the project promises a protocol any host can serve. Put it under "Not planned" with that reason. Keep option B as a roadmap item inside `@cobalt-grid/sync`, behind an option, to start when an adopter asks for it. Until then, say in the sync README that a reload loses unsent edits.

### Consequences

- Version 1 and both reference servers stay as they are.
- Field and mobile use cases that need days offline are told plainly to look elsewhere.
- If option B is built, the client gains one option and some storage code, and the convergence suite grows.

### What would change my mind

- A concrete adopter with a field or mobile use case, willing to help test. That would justify a separate package and a second protocol version, never changes to core or to version 1.

### Work items

| Item | Done when |
| --- | --- |
| Add long offline editing with merging, such as a CRDT, to "Not planned" in ROADMAP.md, with the reason. | The line is there and links to this section. |
| Say in the sync README what happens offline today. | The README says, next to `status`, that the queue is kept and resent while the page stays open and is lost on reload. |
| Add a roadmap item for keeping the queue across a reload, option B. | The item names the storage hook and how replayed edits handle conflicts. It is done when a test reloads a client with unsent and in-flight edits and every client converges with the server. |

---

## 6.7 Who filters pushed changes in server-side mode?

**Status: decided on 15 December 2026. The owner accepted the recommendation below.**

**Decision:** in the server-side row model, choose the default. Either the server tracks each browser's window and pushes only what it needs, or it broadcasts every change and browsers mark blocks stale.

### Where things stand

Both are built. Broadcast is the default. Server filtering exists as the optional viewport feature.

- **Broadcast.** PROTOCOL.md, under "Applying a change on the client", sets the rules, and `#applyEntryToBlocks` in `packages/sync/src/client.ts` follows them in `blocks` mode. An update to a loaded row is patched in place unless it touches a sorted, filtered or searched column. Every `add` and `remove` marks the loaded blocks stale, and so does a `move` when there is no sort. `#flushInvalidate` raises one `invalidate` after each batch of events. There is no time window, so a steady stream of inserts makes every open browser refetch its visible blocks about once per batch.
- **Server filtering.** PROTOCOL.md, under "Viewport (optional)", lets a client send its window: start and end row, sort, filters and search. The server keeps the keys in it and drops entries for rows outside it. Each event still arrives, so `seq` has no gap. The server sets `shifted` when the window shows other rows or the row count moved. The Node server has it in `setViewport` and `scopeToViewport` in `examples/server-node/src/store.js`, tested in `examples/server-node/test/viewport.test.js`. Conformance tests 93 to 102 check it. The sync client sends windows only when `viewport: true` is passed. It is off by default.
- The PHP server has no viewport. Its README says so, and it answers `400 bad_request`, as the protocol asks. It has no long-lived process to hold windows in.
- The client's `viewport` and `viewportDelayMs` options are not in the sync README or in the `SyncClientOptions` row of API.md.
- There is no load script in `examples/server-node`. Nobody has measured either mode under load.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **A. Broadcast by default, viewport optional, as now** | Servers stay simple, and a plain PHP host serves the protocol with polling. Read load grows with the number of clients times the insert rate, because each add marks every browser's blocks stale. |
| **B. Viewport on by default when the server offers it** | Fewer bytes pushed, and no refetch for an update or a filtered-out add outside the window. The cost moves to the server. `scopeToViewport` reads a client's window again for every `changes` reply that holds new events, so N clients cost about N window reads for each new change. An add that passes the filter still changes the row count, sets `shifted` and causes a refetch, so inserts into the visible result gain little. Windows live in one process's memory, at most 2,000, dropped after 10 quiet minutes. Behind several Node processes on Postgres, a request that lands on another process gets every change. That is correct but saves nothing. |
| **C. Server filtering required** | Every server must hold state per client. The PHP server and any stateless host could no longer serve version 1. It is a breaking change to the protocol. |

### Recommendation: keep option A, and measure before changing the default

Broadcast stays the baseline every server must support. The viewport feature that exists already is the server-filtering route. No new protocol feature is needed, so the `features.filteredChanges` flag the earlier version of this section suggested is dropped. Make the client cheaper under inserts by merging stale marks over a short window before it refetches. Then measure both modes with a load script, and turn viewport on by default only if the numbers show a clear gain.

### Consequences

- No protocol change. Both reference servers stay valid.
- After inserts, the client waits a moment longer before it refetches.
- The default rests on a measurement, not a guess.

### What would change my mind

- A load test where refetches swamp a reasonable server even after merging. Then turn viewport on by default in the client.
- A load test where window reads cost the server more than the refetches they save. Then keep viewport off and say so in its docs.

### Measured results

Run with `npm run load` in `examples/server-node`. Defaults: 100 clients, 20 mutations a second, 20 seconds each mode (these runs used `--duration 15`), 5,000 rows, a 50-row window for each client at a random place, polls every 200 ms, stale marks merged for 100 ms. In-process, in-memory SQLite, one run each. **The machine was busy: the 1-minute load average was 210 to 340 on 16 cores, so the numbers are indicative only.** Compare the two rows of a run, not runs with each other.

| Mutations | Mode | Block reads/s, all | Block reads/s, clients | KB pushed/s | Server ms per `changes` reply |
| --- | --- | --- | --- | --- | --- |
| Half updates, half adds | viewport off | 336 | 336 | 540 | 0.09 |
| Half updates, half adds | viewport on | 901 | 275 | 426 | 0.31 |
| Adds only | viewport off | 484 | 484 | 652 | 0.04 |
| Adds only | viewport on | 1,262 | 421 | 507 | 0.23 |
| Updates only | viewport off | 0 | 0 | 455 | 0.04 |
| Updates only | viewport on | 416 | 0 | 333 | 0.32 |

What the numbers say:

- Viewport cut bytes pushed by about 20 to 27 percent. The cut is small because an entry is small and every event still arrives with its envelope.
- Viewport raised the server's block reads in the mixed and adds-only runs, by 2.6 to 2.7 times. The extra reads are the window reads in `scopeToViewport`, about 4 for each client each second, plus a window reset after every refetch. They cost more than the client refetches they saved, which fell by about 18 percent.
- With updates only, off does no block reads at all, because an update to a loaded row is patched in place. On does 416 a second for nothing the client reads.
- Server time per `changes` reply was 3 to 8 times higher with viewport on.
- With a 200 ms poll and a 100 ms merge window, the merge cannot join marks across polls. It helps when a push stream delivers events one by one.

This is the second case under "What would change my mind". **Default: `viewport` stays off.** The numbers favour broadcast, which is what the accepted decision keeps unless a measurement says otherwise, so the client is unchanged. Run it again on a quiet machine before relying on the ratios.

To repeat: `cd examples/server-node && npm install && npm run load -- --clients 100 --rate 20 --duration 15 --update-ratio 0.5`. Other flags are `--rows`, `--poll-ms`, `--merge-ms` and `--block`. It prints the load average at start and end, and says when it is above 4.

### Work items

| Item | Done when |
| --- | --- |
| Merge stale marks in `blocks` mode over a short window before raising `invalidate`. | A test that pushes many adds within the window sees one `invalidate`, and the convergence tests pass. |
| Add a load script to `examples/server-node` that runs many simulated clients against a steady insert rate, with viewport off and on. | It reports block reads per second, bytes pushed and server time per `changes` reply, and the results are written into this section. |
| Document `viewport` and `viewportDelayMs`, with the Node server's limit of one process. | Both options are in the sync README and in the `SyncClientOptions` row of API.md. |
| Decide the client default for `viewport` from the load results. | This section records the numbers and the default, and the client matches it. |

---

## Suggested order

| When | Decisions |
| --- | --- |
| Done | 6.1, accepted on 13 December 2026. 6.3, adopted, with its floors raised before the first publish. |
| Done | 6.4, accepted on 15 December 2026 for the plain-language filter. Exporting `GridCommand` is still open. |
| Done | 6.5, 6.7, 6.6 and 6.2, accepted on 15 December 2026 as recommended. Their work items are in the roadmap. |
| Before roadmap item 3.9 | 6.1 step 0 and roadmap item 3.5, the shared controller. |
