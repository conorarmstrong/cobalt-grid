# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set. What it lacks is a published package and a production track record. Those come first.

Finished items are removed from this page. Item numbers are kept, so gaps in the numbering are items that are done. What was built is in [CHANGELOG.md](CHANGELOG.md).

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 1.4.0. Not on npm. |
| Tests | Over 2,900 unit and component tests in jsdom, a Playwright suite in three browsers, 92 protocol conformance checks and the reference servers' own tests. |
| CI | Lint, build, size budget, typecheck, coverage, benchmarks, package checks, and consumer smoke tests for Vite and Next.js. A tag-only release workflow exists and has never run. |
| Packages | Six, ESM only: core, react, web-components, vue, sync and codemod. The custom element also ships as one bundled file. |
| Renderers | The React grid is complete. The custom element has its own virtualised renderer and lacks some React features, listed in [Not in the element](docs/API.md#not-in-the-element). |
| Live data | Protocol version 1, the `@cobalt-grid/sync` client, and Node and PHP reference servers. New and not used in production. |
| Demo site | Thirteen demos. Pages deploys on push to `main`. |

None of the finished work has had a human review yet.

## Phase 1: Ship it

Goal: a stranger can install the grid, trust the build and report a bug.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 1.1 | Publish the packages to npm | Nobody can adopt a grid they must clone. This blocks everything else. It is the owner's to do. The first publish will be 1.3.1 or later, which settles item 1.2. | `npm install @cobalt-grid/react` works. The "not on npm yet" notes are gone from the README, the package READMEs and Getting started. |

## Phase 2: Prove it

Goal: the claims in the README are backed by tests that run in real browsers.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 2.2 | Manual screen reader pass | axe runs against every demo. Nobody has checked the grid with a real screen reader. | One manual pass with VoiceOver and NVDA is written up in `docs/KEYBOARD.md`. |
| 2.5 | Commit a baseline made on a CI runner | The stored baseline is provisional. It was made on a loaded machine. | The `bench-baseline` workflow has run, and its artifact replaces `scripts/bench-baseline.json`. |

## Phase 4: Close the known gaps

Goal: remove the items under "Known limits" in the README and "Trade-offs" in the architecture page.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 4.22 | Workbook gaps | Frozen rows are stored per sheet and have no effect. References to another sheet count rows in stored order, so they do not follow a record. | Frozen rows work, and cross-sheet references bind to records. |
| 4.23 | Undo position after remote changes | Undoing a row delete puts the row back at its old index, which is wrong if other rows have since moved. | The row returns beside its old neighbours. |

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
| 6.2 | Should `core` be split into entry points? | Formulas, input and output, and the AI helpers could be separate imports. `sideEffects: false` already allows tree shaking. The size budget from item 1.8 shows whether a split is worth it. |
| 6.4 | How far should the AI features go? | The schema generator and query parser are small today. Decide whether to deepen them or keep them as hooks for the user's own model. |
| 6.5 | Which key strategy is the default for new rows? | Keys generated in the browser, or temporary keys swapped for server keys. Phase 3 supports both. The protocol and the examples must pick one to lead with. |
| 6.6 | Is offline editing in scope? | Phase 3 assumes a server that is reachable and decides every conflict. Editing offline for long periods needs merging without a server, such as a CRDT. That is a much larger design and may belong in a separate package. |
| 6.7 | Who filters pushed changes in server-side mode? | The server can track each browser's sort and filter and push only what matters. Or it can broadcast every change and let browsers mark blocks stale. The first scales better. The second keeps servers simple and is the Phase 3 default. |

## Phase 7: Match the other grids

Goal: every feature in the rival grids is here, or has been turned down for a reason.

This phase lists what 12 other grids had on 11 December 2026 that Cobalt Grid did not. It had 321 items. The first 163, "First" and "Next", were built on 11 December 2026 and are in the changelog under 1.3.0 and 1.4.0. It is a list to choose from, not a promise. Item 1.1, the first npm release, comes before all of it.

| Priority | Items left | Small | Medium | Large |
| --- | ---: | ---: | ---: | ---: |
| Left over from Next | 15 | n/a | n/a | n/a |
| Later | 103 | 75 | 22 | 6 |
| If asked for | 55 | 11 | 35 | 9 |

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
- 7.61: grouped headers in CSV. They go to Excel.
- 7.50: a per-column switch for pivoting, once pivoting has a user interface to gate.
- 7.51 and 7.85: dragging several rows, and dragging a header to pin or hide it, by touch and keyboard. They are mouse and pen only.
- 7.83: `context` for core's positional callbacks, such as `valueGetter`.
- 7.92: keeping a total chosen from the column menu in `serializeState`.
- 7.117: moving the grand total of a pivot.
- 7.122: a draft row for new records. They use a form.
- 7.130: replacing group rows, checkboxes, the expand mark, the find bar and filter boxes.
- 7.138: pivot filter controls in the pivot panel.
- 7.141 and 7.146: merging cells and notes as undo steps.

### Later

Useful to some apps. Same order.

| # | Feature | Area | Who has it | Today | Size |
| --- | --- | --- | --- | --- | --- |
| 7.164 | Resize on release, with a guide line | Columns | Mantine, TanStack, Ext JS, Tabulator | None | Small |
| 7.165 | Choose whether a tree match keeps its children or parents | Filtering | AG Grid\*, MUI X\*, Tabulator, TanStack | Part: one fixed rule | Small |
| 7.166 | Group headers with their own component, icons, menu, events and user renaming | Columns | AG Grid, MUI X, Glide | None | Small |
| 7.167 | Columns made from the data when none are given | Columns | AG Grid, SVAR, Tabulator | Part: the custom element's `src` only | Small |
| 7.168 | Width, position and drawing of the built-in checkbox and drag columns | Columns | MUI X, Mantine, Ext JS | None | Small |
| 7.169 | Animated row and column moves | Rows | AG Grid, LyteNyte, Simple Table, react-data-grid | None | Medium |
| 7.170 | Load more, by scrolling or a button | Rows | Tabulator, Simple Table, Mantine | None | Small |
| 7.171 | Named sort types, and a step after sorting | Sorting | AG Grid, Tabulator, TanStack | Part: `comparator` and pipeline hooks | Small |
| 7.172 | Examples with TanStack Query, routers and forms | Developer experience | TanStack, Mantine, MUI X | None | Small |
| 7.173 | Svelte package | Frameworks | RevoGrid, SVAR, Simple Table, TanStack | None | Medium |
| 7.174 | Scroll options: fixed scrollbars, one direction at a time, less flashing | Performance | AG Grid, Glide, LyteNyte | None | Small |
| 7.175 | Menus on group rows, column groups and empty space | Menus and panels | Tabulator, Ext JS, AG Grid\* | None | Small |
| 7.176 | Limit how much can be selected | Selection and clipboard | RevoGrid\*, Glide, AG Grid\* | None | Small |
| 7.177 | Load ahead, and limit how fast requests are sent | Server data | LyteNyte\*, MUI X\*, AG Grid | Part: a short delay | Small |
| 7.178 | Icons and tool buttons in column headers | Columns | Glide, Ext JS | None | Small |
| 7.179 | Long text columns with a pop-up reader and editor | Columns | MUI X, AG Grid | None | Small |
| 7.180 | Grid-wide switches for each feature | Columns | MUI X, Mantine | Part: menus, charts and fill handle | Small |
| 7.181 | A blank last row, or an add-column button, for new data | Rows | Glide, Tabulator | Part: insert from the menu | Small |
| 7.182 | Hide the header row | Rows | Simple Table, Tabulator | None | Small |
| 7.183 | Rank search results by how well they match | Sorting | Mantine, TanStack | None | Small |
| 7.184 | Your own floating filter or floating row component | Filtering | AG Grid, LyteNyte | None | Small |
| 7.185 | Events for opening and changing filters | Filtering | AG Grid, Ext JS | Part: `onFiltersChange` | Small |
| 7.186 | Edit ratings and progress bars in place | Editing | Glide, Tabulator | None | Small |
| 7.187 | Editors in a pop-up or dialog | Editing | AG Grid, react-data-grid | None | Small |
| 7.188 | Events for clicking groups, and for opening and closing them | Grouping and trees | Ext JS, Simple Table | Part: `onExpandedGroupsChange` | Small |
| 7.189 | Server-side pivot tables | Server data | AG Grid\*, MUI X\*, RevoGrid\*, Ext JS, LyteNyte\* | None | Large |
| 7.190 | Touch gestures: long press, swipe actions and pull to refresh | Accessibility and touch | Ext JS, Tabulator, AG Grid | None | Medium |
| 7.191 | Choose how Tab works | Accessibility and touch | MUI X, Glide | None | Small |
| 7.192 | Draw the focus outline yourself | Accessibility and touch | RevoGrid, Glide | None | Small |
| 7.193 | Find the cell at a point, or the position of a cell | Developer experience | Glide, LyteNyte | None | Small |
| 7.194 | Listen to part of the grid's state | Developer experience | MUI X, TanStack | Part: all of it | Small |
| 7.195 | Go through all rows, filtered rows or visible rows from code | Developer experience | AG Grid, Tabulator | Part: the state arrays | Small |
| 7.196 | Solid package | Frameworks | AG Grid, TanStack, Simple Table | None | Medium |
| 7.197 | Users rename a column by editing its header | Columns | AG Grid\*, Simple Table | None | Small |
| 7.198 | Parent group rows and group totals that stay in view | Rows | Simple Table, Ext JS, AG Grid\* | Part: a sticky group label | Medium |
| 7.199 | Undo and redo events, and undo for your own actions | Editing | MUI X\*, AG Grid | Part: `HistoryManager` | Small |
| 7.200 | A handle that grows or shrinks the selection | Selection and clipboard | AG Grid\*, Ext JS | Part: fill handle | Small |
| 7.201 | Copy and paste records as JSON | Selection and clipboard | RevoGrid\*, Ext JS | None | Small |
| 7.202 | Highlight chosen ranges in colour | Selection and clipboard | Glide, LyteNyte\* | None | Small |
| 7.203 | Order groups, and keep that order | Grouping and trees | AG Grid\*, Ext JS | Part: sorting | Small |
| 7.204 | Save and restore pivot layouts, with events | Pivot tables | RevoGrid\*, Ext JS | Part: `serializeState` | Small |
| 7.205 | Users add, duplicate and remove columns | Columns | AG Grid\*, RevoGrid\*, Glide | None | Medium |
| 7.206 | Value lists that shrink to match the other filters | Filtering | RevoGrid\*, AG Grid\* | None | Small |
| 7.207 | Flatten groups that hold one row, and allow uneven groups | Grouping and trees | AG Grid\*, LyteNyte\* | None | Small |
| 7.208 | Tree data from nested lists | Grouping and trees | AG Grid\*, LyteNyte\* | Part: paths or parent ids | Small |
| 7.209 | Refresh one branch | Server data | AG Grid\*, LyteNyte\* | Part: mark groups stale | Small |
| 7.210 | Header text worked out by a function, header styles and custom header tooltips | Columns | AG Grid | Part: `headerClass` and `description` | Small |
| 7.211 | Columns that hide, collapse or change by screen width | Columns | Tabulator, SVAR | None | Medium |
| 7.212 | Columns that read a place in a nested list, such as `albums[0].title` | Columns | Simple Table | Part: dotted names | Small |
| 7.213 | A check-all box in the header of a true or false column | Columns | Ext JS | None | Small |
| 7.214 | Highlight the column under the pointer | Columns | AG Grid | None | Small |
| 7.215 | Codes mapped to labels on any column, for display, filters and export | Columns | AG Grid | Part: `options` on select and badge columns | Small |
| 7.216 | A custom picture while dragging a column, and an event when it is dropped outside | Columns | LyteNyte | None | Small |
| 7.217 | Undo for column resizing, moving, pinning and hiding | Columns | SVAR | Part: cells and rows only | Small |
| 7.218 | Drop outside data on cells, and drag cells out | Rows | Glide, AG Grid | None | Medium |
| 7.219 | Hide chosen rows without a filter | Rows | RevoGrid | None | Small |
| 7.220 | Extra text above or below each row | Rows | Ext JS | Part: detail rows | Small |
| 7.221 | Copy, cut, paste and step rows up or down | Rows | SVAR | Part: `engine.moveRow` | Small |
| 7.222 | An A to Z index bar | Rows | Ext JS | None | Small |
| 7.223 | Space past the last row, and a panel at the end of the columns | Rows | Glide | None | Small |
| 7.224 | Accent and case options for each column | Sorting | AG Grid | Part: follows the locale | Small |
| 7.225 | Sort by absolute value | Sorting | AG Grid | None | Small |
| 7.226 | Fuzzy search | Filtering | Mantine, TanStack | None | Medium |
| 7.227 | Decide what counts as blank | Filtering | RevoGrid | None | Small |
| 7.228 | A filter for very large whole numbers | Filtering | AG Grid | None | Small |
| 7.229 | Filter settings as data that a server can turn into a database query | Filtering | SVAR | Part: `filters` | Small |
| 7.230 | AND and OR typed into a filter box | Filtering | Tabulator | None | Small |
| 7.231 | Make the whole grid read-only | Editing | RevoGrid | Part: per column, and workbooks | Small |
| 7.232 | One edit that changes other cells | Editing | LyteNyte | None | Small |
| 7.233 | Bulk edits from code that are checked and can be undone | Editing | LyteNyte | Part: unchecked | Small |
| 7.234 | Choose whether a paste replaces, updates or inserts | Selection and clipboard | Tabulator | None | Small |
| 7.235 | A button that copies one cell | Selection and clipboard | Mantine | None | Small |
| 7.236 | Select the text inside cells | Selection and clipboard | AG Grid | None | Small |
| 7.237 | A select mode with bulk actions | Selection and clipboard | Ext JS | Part: checkboxes | Small |
| 7.238 | JSON Lines, Parquet and Arrow export | Export and import | Tabulator, LyteNyte | None | Medium |
| 7.239 | Read any rectangle of values from code | Export and import | LyteNyte | Part: as text | Small |
| 7.240 | Change and check data as it is imported | Export and import | Tabulator | Part: warnings afterwards | Small |
| 7.241 | Drop a file on the grid to import it | Export and import | AG Grid | Part: the workbook has a file button | Small |
| 7.242 | Pop-ups on rows, cells and headers | Menus and panels | Tabulator | None | Small |
| 7.243 | Clear buttons in search and filter boxes | Menus and panels | AG Grid | None | Small |
| 7.244 | A title bar with buttons | Menus and panels | Ext JS | None | Small |
| 7.245 | A theme that shows state without colour alone | Accessibility and touch | AG Grid | Part: high contrast | Small |
| 7.246 | Build a grid from separate parts | Developer experience | LyteNyte, TanStack, MUI X | Part: the engine and `useCobaltGrid` | Large |
| 7.247 | Add by `shadcn` | Developer experience | LyteNyte | Part: a theme recipe | Small |
| 7.248 | Link grids by messages | Developer experience | Tabulator | None | Small |
| 7.249 | Keep the results of computed columns until their data changes | Performance | AG Grid | Part: formulas | Small |
| 7.250 | Pay only for the features imported | Performance | TanStack, AG Grid | Part: loaded when first used | Medium |
| 7.251 | Set the starting size for a server render | Performance | LyteNyte | Part: fixed at 960 by 420 | Small |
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
| 7.271 | Allow formulas on chosen columns only | Spreadsheet and formulas | AG Grid\* | Part: the whole grid | Small |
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
