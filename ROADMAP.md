# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set. What it lacks is a published package and a production track record. Those come first.

Finished items are removed from this page. Item numbers are kept, so gaps in the numbering are items that are done. What was built is in [CHANGELOG.md](CHANGELOG.md).

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 1.6.5. Not on npm. |
| Tests | About 4,870 unit and component tests in jsdom, run in three time zones in CI, about 820 Playwright tests across three browsers, 92 protocol conformance checks and the reference servers' own tests. |
| CI | Lint, build, size budget, typecheck, coverage, benchmarks, package checks, and consumer smoke tests for Vite and Next.js. A release workflow runs on each tag. It builds and tests, and publishes nothing until an npm token is set. |
| Packages | Six, ESM only: core, react, web-components, vue, sync and codemod. The custom element also ships as one bundled file. |
| Renderers | The React grid is complete. The custom element has its own virtualised renderer and lacks some React features, listed in [Not in the element](docs/API.md#not-in-the-element). |
| Live data | Protocol version 1, the `@cobalt-grid/sync` client, and Node and PHP reference servers. New and not used in production. |
| Demo site | Thirteen demos. Pages deploys on push to `main`. |

None of the finished work has had a human review yet.

## Phase 1: Ship it

Goal: a stranger can install the grid, trust the build and report a bug.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 1.1 | Publish the packages to npm | Nobody can adopt a grid they must clone. This blocks everything else. It is the owner's to do. The first publish will be 1.6.0 or later. The API was settled for it in 1.6.0. | `npm install @cobalt-grid/react` works. The "not on npm yet" notes are gone from the README, the package READMEs and Getting started. |

## Phase 3: Smaller source

High priority, after the npm release. Goal: each rule is written once, so the source a maintainer must keep correct shrinks with no change in behaviour or in bundle size.

Bundle size is already handled by the lazy parts and the size check. These items cut source lines, not download size. Splitting a large file only moves lines, so `grid-engine.ts`, `formula-engine.ts`, `io-engine.ts`, `enterprise-engine.ts`, `types.ts` and the `public-*.ts` chunk files stay as they are. Done in this order, the first six items should remove roughly 1,500 to 2,500 lines. Measured on 13 December 2026.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 3.1 | Remove small exact duplicates | `applyCellMerges` in `sheet-tools.ts` and `placeMerges` in `internal/span-index.ts` walk merges the same way, and `blockedRow` is copied in both. `columnStepForKey` is defined in both layout modules, and `escapeHtml` in `CobaltGrid.tsx` and the element's `selection.ts`. `ColumnFooterRow.tsx` and `GridRow.tsx` share the sticky pinned-cell branch and the utility cells. `HistoryManager` and `GridEngine` each fan out undo and redo listeners. | One merge walker in its own file, so the merge code does not leak into a first load. `columnStepForKey` in `internal/scroll.ts`. One `escapeHtml`. A `pinnedCellStyle` helper. One listener set. Size check and existing tests pass. |
| 3.2 | One theme token table | The seven themes are written in `cobalt-grid.css`, then copied by hand into the auto light and dark blocks (about 300 lines marked generated, with no generator), into the element's `theme-vars.ts` and `theme-vars-late.ts`, and into `ThemeBuilderDemo.tsx`. | A generator writes all four from one table. The published CSS is the same byte for byte, so first paint still works without script. About 700 lines of hand-kept tokens are gone. |
| 3.3 | One locale catalogue | 15 packs repeat the same 408 keys, and English is split into `localeCore.ts` and `localeLazy.ts`. The element keeps its own 103-key default. | A catalogue generates the `LocaleText` type, the core and lazy English objects, the 15 packs and the element default. The generated objects match today's, and the first load does not grow. |
| 3.4 | One operator table for the servers | The allowed operators, aggregates and limits are copied in `examples/server-node/src/query.js`, `examples/server-php/src/blocks.php` and `tools/protocol-conformance/reference-server.mjs`. | One JSON description that Node and the reference server import and PHP reads. The SQL and the in-memory engine stay separate, so the conformance kit is still an independent check. All 92 checks pass on both servers. |
| 3.5 | Share edit, clipboard and header keys between the renderers | The React grid and the element write the same behaviour twice: `clipboardKeys.ts` and the element's `clipboard.ts`, `headerFocus.ts` and `header-nav.ts`, and the edit commit in `useCobaltGrid.ts` and the element's `edit.ts`. | One controller with no React and no DOM elements owns these. `useCobaltGrid` and the element's `edit.ts` become thin adapters. Interaction tests pass on both. |
| 3.6 | Fold the one-off test files | 36 files named `review-*`, `*fixes*`, `grok-*`, `audit-*` and `stage*` hold short cases, each with its own setup. | Each case lives in the feature test file that owns its behaviour, and every assertion is kept. A shared row fixture sits next to `e2e/helpers.ts`. |
| 3.7 | Share the starter configs | The four React starters have the same `vite.config.ts` and `tsconfig.json`, byte for byte. | One shared config. The `App.tsx` files stay, as they are the examples. `check-starters` passes. |
| 3.8 | Refresh `docs/DECISIONS.md` | Its line counts are from 10 December 2026. It cites `CobaltGrid.tsx` at 1,824 lines and the element at 648, which are 3,424 and 1,941 now. It also says both renderers import the formula engine statically, which is no longer true. | The counts and findings match the source. Needed before item 3.9 or 6.1 is planned. |
| 3.9 | One body renderer | The React grid and the element each turn `GridState` into DOM. This is the only change that removes thousands of lines, about 4,000 to 7,000 net. The shared module must exist first, so the source grows before it shrinks. It depends on the decision in item 6.1, and on items 3.5 and 3.8. | One renderer draws both. The other body's draw code and its template-string CSS are deleted. Cell renderers and scrolling, the hard parts, pass the existing tests in both. |
| 3.10 | Generate the website's demo snippets | `website/src/islands/demos/registry.ts` holds 12 code snippets copied from `apps/demos`, which drift. The website is kept outside this repository. | The snippets are generated from the demo source, or replaced by links to it. |

## Phase 2: Prove it

Goal: the claims in the README are backed by tests that run in real browsers.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 2.2 | Manual screen reader pass | axe runs against every demo. Nobody has checked the grid with a real screen reader. | One manual pass with VoiceOver and NVDA is written up in `docs/KEYBOARD.md`. |

## Phase 4: Close the known gaps

Goal: remove the items under "Known limits" in the README and "Trade-offs" in the architecture page.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 4.22 | Workbook gaps | Frozen rows are stored per sheet and have no effect. References to another sheet count rows in stored order, so they do not follow a record. | Frozen rows work, and cross-sheet references bind to records. |

## Phase 5: Grow adoption

Goal: make the grid easy to find, evaluate and switch to.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 5.2 | Editable examples | Each demo has a StackBlitz link, but the links work only after the first npm release. | The links open working examples. Depends on 1.1. |
| 5.7 | Check the locale packs | Fifteen language packs ship. None has been checked by a native speaker. | Each pack is reviewed by a native speaker, or marked as unchecked in its file. |

## Phase 6: Decisions to make

These are open design questions. Each needs a short written decision before work starts. Recommendations are in [docs/DECISIONS.md](docs/DECISIONS.md).

| # | Question | Options |
| --- | --- | --- |
| 6.1 | How should the two renderers converge? | Extract a framework-free DOM renderer that both packages use. Or wrap the React grid inside the custom element. Or keep two renderers and accept the cost. The first is the most work and the only one that stops the drift. |
| 6.2 | Should `core` be split into entry points? | Formulas, export, row features and text helpers already load on demand when first used, and a size check fails when code only those parts use reaches a first load. The question left is whether they should also be separate public imports, which would let an app that never uses them drop them from its own bundle. |
| 6.4 | How far should the AI features go? | The schema generator and query parser are small today. Decide whether to deepen them or keep them as hooks for the user's own model. |
| 6.5 | Which key strategy is the default for new rows? | Keys generated in the browser, or temporary keys swapped for server keys. The live data protocol supports both. The protocol and the examples must pick one to lead with. |
| 6.6 | Is offline editing in scope? | The live data protocol assumes a server that is reachable and decides every conflict. Editing offline for long periods needs merging without a server, such as a CRDT. That is a much larger design and may belong in a separate package. |
| 6.7 | Who filters pushed changes in server-side mode? | The server can track each browser's sort and filter and push only what matters. Or it can broadcast every change and let browsers mark blocks stale. The first scales better. The second keeps servers simple and is the default today. |

## Phase 7: Match the other grids

Goal: every feature in the rival grids is here, or has been turned down for a reason.

This phase lists what 12 other grids had on 11 December 2026 that Cobalt Grid did not. It had 321 items. The first 163, "First" and "Next", were built on 11 December 2026 and are in the changelog under 1.3.0 and 1.4.0. Eleven small items from "Later" followed on 12 December 2026, also under 1.4.0. Five leftovers from "Next" were finished in 1.6.0. Sixteen items from "Later" and "If asked for" followed in 1.6.2. It is a list to choose from, not a promise. Item 1.1, the first npm release, comes before all of it.

| Priority | Items left | Small | Medium | Large |
| --- | ---: | ---: | ---: | ---: |
| Left over from Next | 10 | n/a | n/a | n/a |
| Later | 77 | 49 | 22 | 6 |
| If asked for | 54 | 10 | 35 | 9 |

### How to read it

- **Priority** weighs how many rivals have a feature, how much work it is, and how much it blocks. It is a judgement, so change it freely.
- **Who has it**: a star means a paid edition, or a paid add-on. Ext JS is paid as a whole. A grid may have a feature and not be named here, where its documentation did not show it.
- **Today**: `None`, or `Part` with what exists.
- **Size**: a first guess. A number after it is an older roadmap item that covers the same ground. Build them together.

Some items are marked "Not planned" in the [feature matrix](docs/FEATURE_MATRIX.md). They are listed so that the decision can be made again with the full list in view.

| Grid | Version read | Items it has |
| --- | --- | ---: |
| AG Grid | AG Grid Community and Enterprise 37.0.0 | 201 |
| MUI X | MUI X Data Grid, all editions, 9.19.0 | 116 |
| Ext JS | Ext JS 7.8 to 8.0 | 83 |
| RevoGrid | RevoGrid 4.34.0, and Pro | 69 |
| LyteNyte | LyteNyte Grid Core and Pro 2.2 | 68 |
| Tabulator | Tabulator 6.7.1 | 63 |
| Mantine | Mantine React Table 2.0.0-beta.9 | 45 |
| Glide | Glide Data Grid 6.0.4-alpha25 | 39 |
| Simple Table | Simple Table 4.3.4 | 39 |
| SVAR | SVAR React DataGrid 2.7.9 | 37 |
| TanStack | TanStack Table 9.3.1 | 36 |
| react-data-grid | react-data-grid 7.0.0-beta.64 | 20 |

The features came from each project's documentation and source. RevoGrid Pro is closed, so its entries rest on its feature pages. The Ext JS documents do not say which edition has what. Nothing was run, so an entry shows that a feature is offered, not how well it works.

### Left over from Next

These parts of the "Next" items were not built. The custom element also lacks most of what "First" and "Next" added to React. See [Not in the element](docs/API.md#not-in-the-element).

- 7.84, the Angular package: no Angular packages could be installed to check it, so the guide stays.
- 7.120: histogram, bubble, radar, waterfall and tree map charts. Stacked and donut were added.
- 7.148: a time axis for charts. Saving a chart as a picture was added.
- 7.50: a per-column switch for pivoting, once pivoting has a user interface to gate.
- 7.51 and 7.85: dragging several rows, and dragging a header to pin or hide it, by touch and keyboard. They are mouse and pen only.
- 7.117: moving the grand total of a pivot.
- 7.122: a draft row for new records. They use a form.
- 7.130: replacing group rows, checkboxes, the expand mark, the find bar and filter boxes.
- 7.138: pivot filter controls in the pivot panel.

### Later

Useful to some apps. Same order.

| # | Feature | Area | Who has it | Today | Size |
| --- | --- | --- | --- | --- | --- |
| 7.164 | Resize on release, with a guide line | Columns | Mantine, TanStack, Ext JS, Tabulator | None | Small |
| 7.166 | Group headers with their own component, icons, menu, events and user renaming | Columns | AG Grid, MUI X, Glide | None | Small |
| 7.168 | Width, position and drawing of the built-in checkbox and drag columns | Columns | MUI X, Mantine, Ext JS | None | Small |
| 7.169 | Animated row and column moves | Rows | AG Grid, LyteNyte, Simple Table, react-data-grid | None | Medium |
| 7.170 | Load more, by scrolling or a button | Rows | Tabulator, Simple Table, Mantine | None | Small |
| 7.171 | Named sort types, and a step after sorting | Sorting | AG Grid, Tabulator, TanStack | Part: `comparator` and pipeline hooks | Small |
| 7.172 | Examples with TanStack Query, routers and forms | Developer experience | TanStack, Mantine, MUI X | None | Small |
| 7.173 | Svelte package | Frameworks | RevoGrid, SVAR, Simple Table, TanStack | None | Medium |
| 7.174 | Scroll options: fixed scrollbars, one direction at a time, less flashing | Performance | AG Grid, Glide, LyteNyte | None | Small |
| 7.175 | Menus on group rows, column groups and empty space | Menus and panels | Tabulator, Ext JS, AG Grid\* | None | Small |
| 7.177 | Load ahead, and limit how fast requests are sent | Server data | LyteNyte\*, MUI X\*, AG Grid | Part: a short delay | Small |
| 7.178 | Icons and tool buttons in column headers | Columns | Glide, Ext JS | None | Small |
| 7.179 | Long text columns with a pop-up reader and editor | Columns | MUI X, AG Grid | None | Small |
| 7.180 | Grid-wide switches for each feature | Columns | MUI X, Mantine | Part: menus, charts and fill handle | Small |
| 7.181 | A blank last row, or an add-column button, for new data | Rows | Glide, Tabulator | Part: insert from the menu | Small |
| 7.183 | Rank search results by how well they match | Sorting | Mantine, TanStack | None | Small |
| 7.184 | Your own floating filter or floating row component | Filtering | AG Grid, LyteNyte | None | Small |
| 7.186 | Edit ratings and progress bars in place | Editing | Glide, Tabulator | None | Small |
| 7.187 | Editors in a pop-up or dialog | Editing | AG Grid, react-data-grid | None | Small |
| 7.189 | Server-side pivot tables | Server data | AG Grid\*, MUI X\*, RevoGrid\*, Ext JS, LyteNyte\* | None | Large |
| 7.190 | Touch gestures: long press, swipe actions and pull to refresh | Accessibility and touch | Ext JS, Tabulator, AG Grid | None | Medium |
| 7.191 | Choose how Tab works | Accessibility and touch | MUI X, Glide | None | Small |
| 7.192 | Draw the focus outline yourself | Accessibility and touch | RevoGrid, Glide | None | Small |
| 7.196 | Solid package | Frameworks | AG Grid, TanStack, Simple Table | None | Medium |
| 7.197 | Users rename a column by editing its header | Columns | AG Grid\*, Simple Table | None | Small |
| 7.198 | Parent group rows and group totals that stay in view | Rows | Simple Table, Ext JS, AG Grid\* | Part: a sticky group label | Medium |
| 7.200 | A handle that grows or shrinks the selection | Selection and clipboard | AG Grid\*, Ext JS | Part: fill handle | Small |
| 7.202 | Highlight chosen ranges in colour | Selection and clipboard | Glide, LyteNyte\* | None | Small |
| 7.203 | Order groups, and keep that order | Grouping and trees | AG Grid\*, Ext JS | Part: sorting | Small |
| 7.204 | Save and restore pivot layouts, with events | Pivot tables | RevoGrid\*, Ext JS | Part: `serializeState` | Small |
| 7.205 | Users add, duplicate and remove columns | Columns | AG Grid\*, RevoGrid\*, Glide | None | Medium |
| 7.206 | Value lists that shrink to match the other filters | Filtering | RevoGrid\*, AG Grid\* | None | Small |
| 7.207 | Flatten groups that hold one row, and allow uneven groups | Grouping and trees | AG Grid\*, LyteNyte\* | None | Small |
| 7.209 | Refresh one branch | Server data | AG Grid\*, LyteNyte\* | Part: mark groups stale | Small |
| 7.210 | Header text worked out by a function, header styles and custom header tooltips | Columns | AG Grid | Part: `headerClass` and `description` | Small |
| 7.211 | Columns that hide, collapse or change by screen width | Columns | Tabulator, SVAR | None | Medium |
| 7.215 | Codes mapped to labels on any column, for display, filters and export | Columns | AG Grid | Part: `options` on select and badge columns | Small |
| 7.216 | A custom picture while dragging a column, and an event when it is dropped outside | Columns | LyteNyte | None | Small |
| 7.217 | Undo for column resizing, moving, pinning and hiding | Columns | SVAR | Part: cells and rows only | Small |
| 7.218 | Drop outside data on cells, and drag cells out | Rows | Glide, AG Grid | None | Medium |
| 7.220 | Extra text above or below each row | Rows | Ext JS | Part: detail rows | Small |
| 7.221 | Copy, cut, paste and step rows up or down | Rows | SVAR | Part: `engine.moveRow` | Small |
| 7.222 | An A to Z index bar | Rows | Ext JS | None | Small |
| 7.223 | Space past the last row, and a panel at the end of the columns | Rows | Glide | None | Small |
| 7.226 | Fuzzy search | Filtering | Mantine, TanStack | None | Medium |
| 7.229 | Filter settings as data that a server can turn into a database query | Filtering | SVAR | Part: `filters` | Small |
| 7.230 | AND and OR typed into a filter box | Filtering | Tabulator | None | Small |
| 7.232 | One edit that changes other cells | Editing | LyteNyte | None | Small |
| 7.233 | Bulk edits from code that are checked and can be undone | Editing | LyteNyte | Part: unchecked | Small |
| 7.234 | Choose whether a paste replaces, updates or inserts | Selection and clipboard | Tabulator | None | Small |
| 7.237 | A select mode with bulk actions | Selection and clipboard | Ext JS | Part: checkboxes | Small |
| 7.238 | JSON Lines, Parquet and Arrow export | Export and import | Tabulator, LyteNyte | None | Medium |
| 7.240 | Change and check data as it is imported | Export and import | Tabulator | Part: warnings afterwards | Small |
| 7.241 | Drop a file on the grid to import it | Export and import | AG Grid | Part: the workbook has a file button | Small |
| 7.242 | Pop-ups on rows, cells and headers | Menus and panels | Tabulator | None | Small |
| 7.244 | A title bar with buttons | Menus and panels | Ext JS | None | Small |
| 7.245 | A theme that shows state without colour alone | Accessibility and touch | AG Grid | Part: high contrast | Small |
| 7.246 | Build a grid from separate parts | Developer experience | LyteNyte, TanStack, MUI X | Part: the engine and `useCobaltGrid` | Large |
| 7.247 | Add by `shadcn` | Developer experience | LyteNyte | Part: a theme recipe | Small |
| 7.248 | Link grids by messages | Developer experience | Tabulator | None | Small |
| 7.249 | Keep the results of computed columns until their data changes | Performance | AG Grid | Part: formulas | Small |
| 7.250 | Pay only for the features imported | Performance | TanStack, AG Grid | Part: loaded when first used | Medium |
| 7.252 | Pinned areas that resize, collapse or scroll on their own | Columns | AG Grid\*, Ext JS | None | Medium |
| 7.253 | Different columns at each level of nested grids | Rows | Simple Table, AG Grid\* | Part: draw a nested grid yourself | Medium |
| 7.254 | Value lists as a tree, such as year, month and day | Filtering | AG Grid\*, LyteNyte | None | Medium |
| 7.255 | Tick boxes in a tree, with part-ticked parents | Selection and clipboard | Ext JS, AG Grid\* | None | Medium |
| 7.256 | Short expressions in place of functions in column settings | Spreadsheet and formulas | AG Grid, LyteNyte\* | None | Medium |
| 7.257 | Import old `.xls` and `.xlsb` files, and export the older Excel XML | Export and import | RevoGrid\*, Ext JS | None | Medium |
| 7.258 | Reusable menu, dialog and tree parts | Menus and panels | LyteNyte\*, SVAR | None | Medium |
| 7.259 | Filters written in plain language through a model | AI | SVAR, MUI X\* | Part: a built-in English parser | Medium |
| 7.260 | A filter typed as an expression, with suggestions | Filtering | AG Grid\*, SVAR, LyteNyte\* | Part: plain English queries in core | Large |
| 7.261 | Filter groups by their totals | Filtering | AG Grid\*, LyteNyte\* | None | Medium |
| 7.262 | Load a tree's children when a parent opens | Grouping and trees | Ext JS, MUI X\*, AG Grid\* | None | Large |
| 7.263 | Pivot by parts of a date | Pivot tables | MUI X\*, AG Grid\* | None | Medium |
| 7.264 | Pinned rows and detail rows in a server-side grid | Server data | AG Grid\*, LyteNyte\* | None | Medium |
| 7.265 | A panel to set up charts | Charts and cell visuals | AG Grid\*, MUI X\* | None | Large |
| 7.266 | Charts from pivots, and charts that filter the grid | Charts and cell visuals | AG Grid\*, RevoGrid\* | None | Large |

### If asked for

One rival has it, and it is larger or sold as an extra. Build one when somebody needs it.

| # | Feature | Area | Who has it | Today | Size |
| --- | --- | --- | --- | --- | --- |
| 7.267 | Calculated values in the header | Columns | RevoGrid\* | None | Small |
| 7.268 | A moving outline around copied cells | Selection and clipboard | LyteNyte\* | None | Small |
| 7.269 | Choose when and where the group panel shows | Grouping and trees | AG Grid\* | Part: on or off | Small |
| 7.270 | See a formula's result while typing it | Spreadsheet and formulas | MUI X\* | None | Small |
| 7.272 | Check a formula before it is saved | Spreadsheet and formulas | AG Grid\* | None | Small |
| 7.273 | Colour scales with a legend | Spreadsheet and formulas | RevoGrid\* | None | Small |
| 7.274 | Excel sheet protection | Export and import | AG Grid\* | None | Small |
| 7.275 | Detail rows in exports | Export and import | AG Grid\* | None | Small |
| 7.276 | More small charts in cells, such as bullet bars, pie, timeline and arrows | Charts and cell visuals | RevoGrid\* | Part: sparkline, progress and rating | Small |
| 7.277 | Voice input | AI | MUI X\* | None | Small |
| 7.278 | Column virtualisation that stays on with cell spans | Columns | Ext JS | Part: it switches off | Medium |
| 7.279 | A grid that scrolls with the page under a sticky header | Rows | Simple Table | None | Medium |
| 7.280 | Aligned grids that scroll and resize together | Rows | AG Grid | None | Medium |
| 7.281 | A property grid of names and values | Rows | Ext JS | None | Medium |
| 7.282 | Tree options: one branch open at a time, guide lines, folders first and open events | Grouping and trees | Ext JS | None | Medium |
| 7.283 | Two views of one dataset, each with its own sort and filter | Grouping and trees | Ext JS | None | Medium |
| 7.284 | Compact, outline and tabular layouts | Pivot tables | Ext JS | None | Medium |
| 7.285 | Edit the records behind a pivot cell | Pivot tables | Ext JS | None | Medium |
| 7.286 | Themes built from typed settings in code | Theming | AG Grid | Part: CSS variables | Medium |
| 7.287 | Mix colours, icons and input styles from different themes | Theming | AG Grid | None | Medium |
| 7.288 | Figma kit, and themes imported from it | Theming | AG Grid | Part: theme builder exports CSS | Medium |
| 7.289 | Developer tools panel | Developer experience | TanStack | None | Medium |
| 7.290 | Change the data in place and see it update | Developer experience | Tabulator | None: by design | Medium |
| 7.291 | Preact, Lit and other packages | Frameworks | TanStack | None | Medium |
| 7.292 | Python, through Dash | Frameworks | RevoGrid | None | Medium |
| 7.293 | A live sideways grid, with records as columns | Rows | RevoGrid\* | Part: `transposeGrid` makes a copy | Medium |
| 7.294 | A list or card view for small screens | Rows | MUI X\* | None | Medium |
| 7.295 | Several filters on one column | Filtering | AG Grid\* | None | Medium |
| 7.296 | Saved filters that users name | Filtering | MUI X\* | None | Medium |
| 7.297 | Edit a group's total and spread it over its rows | Editing | AG Grid\* | None | Medium |
| 7.298 | See the result before a paste or fill is applied | Selection and clipboard | RevoGrid\* | None | Medium |
| 7.299 | Live updates only for the rows in view | Server data | AG Grid\* | Part: sync covers the table | Medium |
| 7.300 | A grid where the server sends only the rows in view | Server data | AG Grid\* | Part: blocks | Medium |
| 7.301 | Automatic row height in a server-side grid | Server data | AG Grid\* | None | Medium |
| 7.302 | Overlays fixed to cells, ranges and headers | Spreadsheet and formulas | LyteNyte\* | None | Medium |
| 7.303 | Your own operators and syntax in expressions | Spreadsheet and formulas | LyteNyte\* | Part: your own functions | Medium |
| 7.304 | Excel tables | Export and import | AG Grid\* | None | Medium |
| 7.305 | Excel page setup, headers, footers and margins | Export and import | AG Grid\* | None | Medium |
| 7.306 | Export in the background, with progress | Export and import | MUI X\* | None | Medium |
| 7.307 | PDF margins, orientation, column widths and wrapped text | Export and import | AG Grid\* | Part: paper size | Medium |
| 7.308 | PDF headings, headers, footers and cover page | Export and import | AG Grid\* | Part: a title and page numbers | Medium |
| 7.309 | PDF colours, images, links and watermarks | Export and import | AG Grid\* | None | Medium |
| 7.310 | Right-to-left text in PDF | Export and import | AG Grid\* | None | Medium |
| 7.311 | Chart themes | Charts and cell visuals | AG Grid\* | Part: CSS variables | Medium |
| 7.312 | Sparkline tooltips, axes and marked points | Charts and cell visuals | AG Grid\* | Part: type, colours and points | Medium |
| 7.313 | Heat map and tree map drawn from a pivot | Pivot tables | Ext JS | None | Large |
| 7.314 | Export as a real Excel pivot table | Pivot tables | Ext JS | None | Large |
| 7.315 | A visual designer for themes and grids | Theming | Ext JS | Part: theme builder | Large |
| 7.316 | Sort, filter and group in a background worker | Performance | TanStack | None | Large |
| 7.317 | Pills for filters, groups and columns | Filtering | LyteNyte\* | Part: the group panel | Large |
| 7.318 | Create, change, save and restore charts from code | Charts and cell visuals | AG Grid\* | None | Large |
| 7.319 | A chat panel that drives the grid through your own model | AI | MUI X\* | Part: core helpers only | Large |
| 7.320 | A full Gantt: link types, automatic scheduling, working days, baselines and resources | Scheduling views | RevoGrid\* | Part: arrows, dragging and a simple critical path | Large |
| 7.321 | Day and week calendars with time slots, resources and repeating events | Scheduling views | RevoGrid\* | Part: a month view | Large |

## Not planned

- A paid tier or a licence key. Every feature stays MIT.
- Runtime dependencies in `@cobalt-grid/core`.
- A hosted backend or sync service. The project ships a protocol and example servers that you run yourself.
- CommonJS builds, unless item 1.4 shows a real consumer that needs them.
