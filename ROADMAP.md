# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set. What it lacks is a published package, a production track record and proof that it works in real browsers. Those come first. The largest new feature area is live data: a grid that stays in step with a server and with other browsers. That is Phase 3.

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 1.2.5. Not on npm. |
| Tests | Over 2,900 unit and component tests in jsdom, a Playwright suite in three browsers, 92 protocol conformance checks and the reference servers' own tests. |
| CI | Lint, build, size budget, typecheck, coverage, benchmarks, package checks, and consumer smoke tests for Vite and Next.js. A tag-only release workflow exists and has never run. |
| Packages | Six, ESM only: core, react, web-components, vue, sync and codemod. The custom element also ships as one bundled file. |
| Renderers | The React grid is complete. The custom element has its own virtualised renderer and lacks some React features, listed in the API reference. |
| Live data | Protocol version 1, the `@cobalt-grid/sync` client, and Node and PHP reference servers. New and not used in production. |
| Demo site | Thirteen demos. Pages deploys on push to `main`. |

## Progress

The work below was done on the `integration/roadmap` branch on 10 and 11 December 2026. "Done" means built, tested and merged there. It does not mean released, and none of it has had a human review yet.

| State | Items |
| --- | --- |
| Done | 1.3 to 1.8, 2.1, 2.3, 2.4, 2.5, 2.6 to 2.13, 3.1 to 3.18, 4.1 to 4.15, 5.1 to 5.11 |
| Partly done | 2.2: axe runs on every demo, but nobody has done the manual pass with VoiceOver and NVDA. 2.5: the stored baseline was made on a busy machine and must be made again. 5.2: the StackBlitz links work only after the first npm release. 5.7: the translations need native speakers. |
| Not started | 1.1, which is the owner's to do. 1.2 is settled: the first publish will be 1.2.5 or later. All of Phase 6: recommendations are in [docs/DECISIONS.md](docs/DECISIONS.md). 4.16 onwards. All of Phase 7. |

## Phase 1: Ship it

Goal: a stranger can install the grid, trust the build and report a bug.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 1.1 | Publish the three packages to npm | Nobody can adopt a grid they must clone. This blocks everything else. | `npm install @cobalt-grid/react` works. The "not on npm yet" notes are gone from the README, the package READMEs and Getting started. |
| 1.2 | Settle the Unreleased changelog notes before the first publish | The notes describe behaviour changes to `avg`, `min`, `max`, row data sharing and date parsing. After publishing 1.0.0 they would need a major version. | The notes are folded into 1.0.0, or the first publish is the version that carries them. |
| 1.3 | Automated releases | Three packages that depend on each other are easy to publish out of step. | A tag or a release workflow versions and publishes all three with npm provenance. |
| 1.4 | Package validation in CI | The packages are ESM only, and the React stylesheet is exported from `src`. Mistakes in `exports` only show up for consumers. | CI runs `npm pack` checks with `publint` and `@arethetypeswrong/cli`, then installs the tarballs into a fresh Vite app and a fresh Next.js app and builds them. |
| 1.5 | A bundled build of the custom element | The README shows `<cobalt-grid>` in plain HTML. The package imports `@cobalt-grid/core` by bare specifier, so that only works through a bundler or an import map. | A single self-contained file ships in the package and loads from a CDN with one `<script type="module">` tag. |
| 1.6 | Deploy the demo site on every push to `main` | A live demo is the fastest way to judge a grid. The workflow is manual today. | The Pages workflow has a `push` trigger and the README links to the live site. |
| 1.7 | Lint and format checks | There is an `.editorconfig` but nothing enforces style or catches unused code. | ESLint and a formatter run in CI. |
| 1.8 | Bundle size budget | "Zero dependencies" invites the question of size. `formula-engine.ts` alone is 3,147 lines. | The README states the minified and gzipped size of each package. CI fails when a size grows past its budget. |

## Phase 2: Prove it

Goal: the claims in the README are backed by tests that run in real browsers.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 2.1 | Browser tests with Playwright | jsdom has no layout. Scrolling, virtualisation, scroll scaling, sticky pinned columns, drag, resize and the clipboard are untested where they actually run. | A Playwright suite covers those paths in Chromium, Firefox and WebKit, and runs in CI. |
| 2.2 | Automated accessibility checks | The README claims ARIA grid semantics and a full keyboard model. Nothing verifies them. | `axe-core` runs against every demo in the Playwright suite. One manual pass with VoiceOver and NVDA is written up in `docs/KEYBOARD.md`. |
| 2.3 | Focusable header cells | Sorting and resizing a column need a pointer today. That is a gap in the keyboard model. | Headers can be reached, sorted, resized and opened by keyboard, with tests. |
| 2.4 | Rendering benchmarks | `npm run bench` measures the engine only. Users feel scroll and edit latency. | A browser benchmark reports frame times for scrolling 1,000,000 rows and for streaming updates. Results sit beside the engine table in the README. |
| 2.5 | Benchmark regression guard | CI runs the benchmark but never compares the result. | CI fails when a case slows past a set threshold against a stored baseline. |
| 2.6 | Coverage reporting | Coverage is configured in `vitest.config.ts` but not run. | CI publishes coverage and enforces a floor for `packages/core`. |
| 2.7 | Formula conformance suite | 206 functions are claimed as Excel compatible. | A table of inputs and expected results, taken from Excel, runs as a test for every function. Known differences are listed in the formula reference. |
| 2.8 | Fuzz the importers | CSV and XLSX import parse untrusted files. | Property tests feed malformed archives and CSV into the importers. None hangs or throws anything but a clear error. |
| 2.9 | Fix the accessibility faults axe found | The browser suite found real violations in the grid: form controls in the floating filter row sit directly inside the grid header, rows use `aria-expanded` and `aria-level` under `role="grid"` where `treegrid` is needed, group rows hold their expand button outside a gridcell, and one badge colour is under 4.5 to 1. | Every demo page passes a clean axe scan and the `test.fixme` entries in `e2e/accessibility.spec.ts` are gone. |
| 2.10 | Move focus into menus when they open | `docs/KEYBOARD.md` says the column menu and cell menu focus their first item. The browser tests show they do not. | Focus lands on the first item on open and returns to the trigger on close, in all three browsers. |
| 2.11 | Copy and cut in Firefox | Firefox fires copy and cut only when text is selected, so Ctrl+C and Ctrl+X never reach the grid there. | Copy, cut and paste round-trip in Firefox in the browser suite. |
| 2.12 | Compare numbers the way Excel does | Excel treats `0.1+0.2=0.3` as true by comparing at 15 significant digits. The engine compares exactly and returns false. This is the one disagreement the conformance suite found. | The case moves out of the known disagreements list in the formula conformance suite. |
| 2.13 | Fix the six theme contrast failures | Primary button text in `obsidian`, muted text in `paper` and muted text on selected rows in `alpine` are under WCAG AA. | The allow-list in the theme contrast test is empty. |

## Phase 3: Live data and server integration

Goal: a grid that stays in step with a server. An edit in one browser reaches the server and then every other browser showing the same data. This phase ships a written protocol, the engine changes it needs, an optional sync package and reference servers.

### Design

The items in this phase follow from the rules below. They are the proposed design and are open to challenge until item 3.1 is agreed.

**The server is the authority.** The browser applies its own edits at once so the grid feels instant, but an edit is only final when the server accepts it. The server orders all changes and every browser converges on that order.

**Row keys**

- Every row in a live grid needs a stable key that means the same thing in every browser. Today a row without `getRowId` or an `id` field gets `row-N`, a key built from its position. Two browsers would give the same record different keys. Live mode must refuse that fallback.
- A row created in the browser needs a key before the server has seen it. The recommended route is a key generated in the browser, such as a UUID, which the server keeps. No swap is ever needed.
- Many databases assign their own keys. For those, the browser gives the new row a temporary key and the server replies with the real one. The engine then swaps the key in place and carries selection, expansion, pending edits and undo history across. No such operation exists today.
- Applying the same change twice must be harmless, because a reconnect replays messages. Today adding a row whose key already exists creates a duplicate, and an update for an unknown key is silently dropped. Live mode needs an upsert, and needs to report rows it could not match.
- A new row is not yet in sorted order. It stays where the user put it, marked as pending, until the server accepts it. Then it moves to its sorted place. If the server refuses it, the row is removed and the user is told why.

**Changes pushed from the server**

- Every change the server accepts gets a sequence number. Each browser remembers the last number it applied. A gap means a missed message, and the browser asks for the changes since its last number or reloads.
- Every row carries a version. An edit states the version it was made against. If the row has moved on, the server rejects the edit, and the browser rolls back and shows the current value. Conflict detection is per field, so two people editing different columns of one row both succeed.
- Each edit carries an id chosen by the browser. When the server broadcasts the accepted change, the browser that made it sees its own id and treats the message as a confirmation, not as a second edit.
- A pushed change never overwrites a cell editor the user has open. The cell is marked as changed elsewhere. When the user commits, a policy decides: last write wins, or ask the user. The policy is a setting.
- Pushed changes do not enter the local undo stack. Undo sends a new edit with a version check. If someone else has since changed the cell, the undo step is dropped and the user is told.
- Pushed changes must not move the user's place. Selection and the active cell are held by row index today, so a row inserted above them would shift them onto different records. They need to follow row key and column key. Rows inserted above the viewport must not scroll what the user is reading.
- A pushed change can alter where a row sorts, or whether it passes the filter. While the user is editing, the row stays put and reorders when the edit ends. Changed cells flash, which the grid already supports.
- In the server-side row model the browser holds only some blocks. A pushed update to a loaded row is applied in place. A pushed insert or delete shifts every later row, so the affected blocks are marked stale and refetched when next in view, and the total row count is corrected. Changes to rows that are not loaded only adjust the count.

### Items

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 3.1 | A wire protocol document | Any backend should be able to serve the grid. That needs a written contract, not a library. | `docs/PROTOCOL.md` specifies the block request, the edit message, the row add, remove and move messages, acknowledgements, rejections, pushed changes, sequence numbers, row versions and resync. It is transport neutral, with WebSocket, SSE and plain HTTP polling bindings. |
| 3.2 | `getRowId` in the server-side row model | Server-side rows are identified by `data.id` and ignore `getRowId`. Keys are the base of everything in this phase. | `getRowId` is honoured in both row models. |
| 3.3 | Strict keys for live grids | Positional `row-N` keys and duplicate keys corrupt a synced grid without any error. | A strict mode rejects rows without a real key and rejects duplicates. `applyTransaction` supports upsert and reports unmatched updates and removes. |
| 3.4 | Replace a row key in place | Server-assigned keys need a swap from the temporary key. | `engine.replaceRowId` swaps a key and keeps selection, expansion, history and pending edits attached to the row. |
| 3.5 | Row lifecycle events | Only cell changes are reported today, through `onCellValueChanged`, plus `onRowMoved` for drags. A server cannot be told about added or removed rows. | One event reports row adds, removes and moves with their source, in React and in the custom element. Row adds and removes can be undone. |
| 3.6 | Selection and focus that follow the row | Ranges and the active cell are held by index and drift when rows arrive or leave. | Selection, the active cell and an open editor stay on the same records through inserts, removes and reorders. The viewport holds its position when rows are inserted above it. |
| 3.7 | Pending, confirmed and rejected states | Optimistic edits need to show that they are not final, and to roll back cleanly. | Cells and rows expose a pending state with a theme variable. A rejected change restores the server value and surfaces the reason. |
| 3.8 | Conflict handling | Two people will edit the same cell. | Per-field version checks work end to end. An open editor is never overwritten. The commit policy is configurable, with last write wins as the default. Undo respects versions. |
| 3.9 | Deferred reordering | A row that jumps away while it is being edited is a serious usability fault. | Rows hold their position during an edit and settle afterwards. An option holds all reordering until the user asks for a refresh. |
| 3.10 | Pushed changes in the server-side row model | Blocks in the cache go stale when other users change data. | Loaded rows update in place. Inserts and deletes mark blocks stale, refetch on view and correct the total. Scroll position is kept. |
| 3.11 | `@cobalt-grid/sync`, an optional client package | Without it every team writes the same glue between `onCellValueChanged`, `applyTransaction` and a socket. | The package implements the protocol over WebSocket, SSE and HTTP polling: optimistic edits, acknowledgement, rollback, echo suppression, reconnect with backoff, gap detection and resync. It works with the engine alone, so React and the custom element both get it. Core stays free of dependencies. |
| 3.12 | Reference server: Node with SQL | Evaluators need a working backend to copy. None exists in the repository. | `examples/server-node` implements `getRows` with sort, filter and search pushdown against SQLite or Postgres, plus the edit and push halves of the protocol. A demo runs two grids side by side against it and shows an edit crossing between them. |
| 3.13 | Reference server: PHP with SQLite | PHP runs on almost any host, and SQLite needs no setup, so this is the example most people can run in a minute. PHP also has no long-lived process by default, so it proves the protocol works without WebSockets. | `examples/server-php` is a few plain PHP files with no framework and one SQLite file. It serves `getRows` with sort, filter and search pushdown through PDO with bound parameters, accepts edits and row adds over HTTP, and delivers pushed changes by polling "changes since sequence N", with SSE as an option. It passes the conformance tests in 3.14. A Python example can follow if asked for. |
| 3.14 | Protocol conformance tests | A written protocol drifts from its implementations unless it is tested. | A test kit runs against any server URL and checks ordering, idempotent replay, version rejection and resync. Both reference servers pass it in CI. |
| 3.15 | Multi-client tests | Convergence faults only show with real concurrency. | A property test drives several simulated clients with random edits, adds, removes, dropped messages and reconnects. Every client ends in the same state as the server. |
| 3.16 | Server-side grouping | Group columns are already sent in the server query, but the row model is flat. | Groups load lazily from the server, with child counts and expand on demand. Pushed changes update group counts. |
| 3.17 | Security notes for servers | The protocol accepts filters, sorts and edits from the browser. | The protocol document and both examples cover authorisation per row and column, validation of column keys and operators, parameterised queries and rate limits. |
| 3.18 | Presence | Seeing who else is in a cell prevents most conflicts before they happen. | The protocol has an optional presence message and the grid can draw other users' active cells. This is the last item in the phase and can slip. |

## Phase 4: Close the known gaps

Goal: remove the items under "Known limits" in the README and "Trade-offs" in the architecture page. They are listed by how often they are likely to bite.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 4.1 | Controlled props in React | `grouping`, `pivot` and `pagination` only set the starting state. React users expect props to drive the grid. This will be the most common support question. | Those props can be controlled, with `onChange` callbacks. The uncontrolled form still works. |
| 4.2 | Stable formula references | `A1` means the first visible cell, so sorting, filtering or paging silently changes results. Advising users to turn sorting off is a workaround, not a fix. Live data makes this worse, because pushed rows move cells too. | References bind to row identity and column key. A sorted formula sheet gives the same results as an unsorted one. |
| 4.3 | Incremental recalculation | The dependency graph exists in the formula engine, but the React grid does not use it. Any data change re-renders every visible row once a formula is seen. | Only cells affected by an edit are re-evaluated and re-rendered. |
| 4.4 | Custom element parity | The two renderers have drifted. The custom element lacks virtualisation, the column menu, set filters, a pager, and the `midnight` and `paper` themes. Every non-React framework gets the weaker grid. | A DOM renderer is extracted and shared, or the custom element reaches feature parity by another route. See 6.1 for the design decision. |
| 4.5 | Automatic row height and wrapped text | Rows have a fixed height and cells do not wrap. | A column can opt in to wrapping. Row heights are measured and the virtualiser stays correct. |
| 4.6 | Tree aggregation | Tree data has no aggregation up the tree. | Parent rows show aggregates of their descendants. |
| 4.7 | Right-to-left layout | There is no RTL support. | `dir="rtl"` mirrors pinning, scrolling, keyboard movement and menus. |
| 4.8 | Formula coverage | Whole-column references, sheet-qualified references, `OFFSET` and `INDIRECT` are missing. | Each is supported or documented as out of scope with a reason. |
| 4.9 | Chart depth | `IntegratedChart` handles one series and no negative values. | Multi-series charts and negative values render correctly. |
| 4.10 | PDF text beyond Latin-1 | The PDF writer prints `?` for characters outside WinAnsi. Any non-Western user hits this at once. | A font can be embedded, or the limit is stated in the export API docs with a hook for a custom writer. |
| 4.11 | Large file input and output | ZIP64 archives are rejected. The XLSX writer builds each part as one string. | Files past the ZIP32 limits import. Export of 1,000,000 rows completes without exhausting memory. |
| 4.12 | Validation cost | Validators run over every row after each edit. | An edit validates only the rows it changed. |
| 4.13 | Triage the feature matrix | `docs/FEATURE_MATRIX.md` marks 43 AG Grid features as missing and 37 as partial. Most have no roadmap item. The largest groups are a side bar with tool panels, an advanced filter builder, full-row and batch editing, group footers and grand totals, Excel export styling, and row class and style callbacks. | Each missing feature is either given a roadmap item or listed under "Not planned" with a reason. The AG Grid facts in the matrix marked as not confirmed are checked by hand. |
| 4.14 | Read-only aggregate cells in trees | With tree aggregation on, a parent cell that shows an aggregate can still be edited, and the edit writes to the parent's own value. | Aggregate cells on parent rows are read-only. |
| 4.15 | Workbook with sheet tabs | Multi-sheet `.xlsx` files can be read and written, but the grid shows one sheet and formulas cannot reach another. | A `CobaltWorkbook` component shows Excel-style tabs to add, rename, duplicate, delete and reorder sheets. Formulas work across sheets. Each sheet keeps its own scroll position, selection, sort and filters. |
| 4.16 | Side bar with tool panels | Grouping, pivoting, values and filters are set in code or through the header. This is the largest gap in the feature matrix. | A side bar shows columns, filters and grouping, and takes custom panels. |
| 4.17 | Row and batch editing | Cells are edited one at a time, and an invalid value is saved and then flagged. | A row can be edited as a whole, edits can be held until committed as one undo step, and invalid values can be refused. |
| 4.18 | Small customisation hooks | Row class and style, a value parser, single-row selection, header components and editing events are all missing. Each is small and commonly needed. | The small items marked "Proposed" in `docs/FEATURE_MATRIX.md` are built or moved to "Not planned". |
| 4.19 | Filter interface | The filter menu sets one condition per column, though the engine handles more. | The menu sets two conditions joined by AND or OR. A builder covers filters across columns. |
| 4.20 | Group footers and grand totals | Grouped data shows totals on the group row only. | Groups can show a footer row, and the grid a grand total. |
| 4.21 | Styled Excel export | Exported cells carry number formats and no colours, fonts or borders. Imported currency and percent columns come back as plain numbers. | Cell styles export, and number formats survive a round trip. |
| 4.22 | Workbook gaps | Frozen rows are stored per sheet and have no effect. References to another sheet count rows in stored order, so they do not follow a record. | Frozen rows work, and cross-sheet references bind to records. |
| 4.23 | Undo position after remote changes | Undoing a row delete puts the row back at its old index, which is wrong if other rows have since moved. | The row returns beside its old neighbours. |
| 4.24 | Custom element gaps | The element lacks undo, paste, row selection, cell renderers, validation and reordering columns by drag. | Settled by decision 6.1. |
| 4.25 | Server-side data in the custom element | The element has loading and error states for server-side rows, and no way to give it a data source. | A `serverSide` property works as in React. |

## Phase 5: Grow adoption

Goal: make the grid easy to find, evaluate and switch to.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 5.1 | Thin framework wrappers | The custom element works in Vue, Angular and Svelte, but typed props and events need hand-written glue. | Typed wrapper packages or documented recipes exist for Vue and Angular. This depends on 4.4. |
| 5.2 | Editable examples | Readers want to change code and see the result. | Each demo has a StackBlitz link. |
| 5.3 | A migration codemod | `migrations.ts` converts column definitions at runtime. Most of the work in a migration is in the source. | A command-line tool rewrites AG Grid and MUI column definitions and reports what it could not convert. |
| 5.4 | A feature matrix against AG Grid | The README compares licences. Evaluators also need to know what is missing. | `docs/FEATURE_MATRIX.md`, linked from the migration guide, lists AG Grid features with supported, partial or missing against each. |
| 5.5 | Generated API reference | `docs/API.md` is 70 KB and written by hand. It will drift from the types. | The reference is generated from the source with TypeDoc, or a CI check fails when an export is undocumented. |
| 5.6 | Server-side rendering guide | Next.js is the default React stack. | The React grid is tested under SSR and the guide covers the App Router. |
| 5.7 | Locale packs | `localeText` accepts overrides, but only English ships. | A few community-maintained locale files ship as separate entry points. |
| 5.8 | Theme builder | Seven themes and a full set of CSS variables exist, but making a theme means reading `docs/THEMING.md` and writing CSS by hand. | A page on the demo site edits the variables against a live grid and exports the CSS. |
| 5.9 | Design system recipes | Most teams need the grid to match a system they already use. | The theming guide has worked examples that map the grid's variables to Material, Tailwind and shadcn tokens. |
| 5.10 | Automatic light and dark | A theme is chosen by name today. | A documented pattern, or a built-in option, follows `prefers-color-scheme` and switches between a light and a dark theme. |
| 5.11 | Theme contrast checks | A custom theme can quietly fail contrast rules. | The built-in themes are tested against WCAG AA in CI. The theme builder warns on a failing pair. |

## Phase 6: Decisions to make

These are open design questions. Each needs a short written decision before work starts.

| # | Question | Options |
| --- | --- | --- |
| 6.1 | How should the two renderers converge? | Extract a framework-free DOM renderer that both packages use. Or wrap the React grid inside the custom element. Or keep two renderers and accept the cost. The first is the most work and the only one that stops the drift. |
| 6.2 | Should `core` be split into entry points? | Formulas, input and output, and the AI helpers could be separate imports. `sideEffects: false` already allows tree shaking. Item 1.8 will show whether a split is worth it. |
| 6.3 | What is the support policy? | State which React, Node and browser versions are supported, and for how long a major version gets fixes. |
| 6.4 | How far should the AI features go? | The schema generator and query parser are small today. Decide whether to deepen them or keep them as hooks for the user's own model. |
| 6.5 | Which key strategy is the default for new rows? | Keys generated in the browser, or temporary keys swapped for server keys. Phase 3 supports both. The protocol and the examples must pick one to lead with. |
| 6.6 | Is offline editing in scope? | Phase 3 assumes a server that is reachable and decides every conflict. Editing offline for long periods needs merging without a server, such as a CRDT. That is a much larger design and may belong in a separate package. |
| 6.7 | Who filters pushed changes in server-side mode? | The server can track each browser's sort and filter and push only what matters. Or it can broadcast every change and let browsers mark blocks stale. The first scales better. The second keeps servers simple and is the Phase 3 default. |

## Phase 7: Match the other grids

Goal: every feature in the rival grids is here, or has been turned down for a reason.

This phase lists what 12 other grids had on 11 December 2026 that Cobalt Grid did not. It has 321 items: 190 that are missing and 131 that are partly there. It is a list to choose from, not a promise.

### How to read it

- **Who has it**: a star means a paid edition, or a paid add-on. Ext JS is paid as a whole. A grid may have a feature and not be named here, where its documentation did not show it.
- **Today**: `None`, or `Part` with what exists.
- **Also**: an older roadmap item that covers the same ground. Build them together.
- **Size**: a first guess.

Some items here are marked "Not planned" in the [feature matrix](docs/FEATURE_MATRIX.md). They are listed so that the decision can be made again with the full list in view.

| Grid | Version read | Items it has |
| --- | --- | ---: |
| AG Grid | AG Grid Community and Enterprise 37.0.0 | 201 |
| MUI X | MUI X Data Grid, all editions, 9.19.0 | 116 |
| Ext JS | Ext JS 7.8 to 8.0 | 83 |
| RevoGrid | RevoGrid 4.34.0, and Pro | 69 |
| LyteNyte | LyteNyte Grid Core and Pro 2.2 | 68 |
| Tabulator | Tabulator 6.7.1 | 63 |
| Mantine | Mantine React Table 2.0.0-beta.9 | 45 |
| Simple Table | Simple Table 4.3.4 | 39 |
| Glide | Glide Data Grid 6.0.4-alpha25 | 39 |
| SVAR | SVAR React DataGrid 2.7.9 | 37 |
| TanStack | TanStack Table 9.3.1 | 36 |
| react-data-grid | react-data-grid 7.0.0-beta.64 | 20 |

The features came from each project's documentation and source. RevoGrid Pro is closed, so its entries rest on its feature pages. The Ext JS documents do not say which edition has what. Nothing was run, so an entry shows that a feature is offered, not how well it works.

### Where to start

These are the gaps that the most rivals have filled, so the ones people switching are most likely to miss.

| # | Feature | Rivals with it | Size |
| --- | --- | ---: | --- |
| 7.1 | Nested column groups with several header rows | 10 of 12 | Medium |
| 7.41 | Row class and style callbacks | 9 of 12 | Small |
| 7.136 | Single-row selection, and selecting by clicking a row | 9 of 12 | Small |
| 7.40 | Row numbers and row headers | 7 of 12 | Small |
| 7.72 | Your own loading, empty, no-match and error messages, and loading cells | 7 of 12 | Small |
| 7.74 | Choose the sort cycle and starting direction | 7 of 12 | Small |
| 7.83 | Your own filter components and conditions | 7 of 12 | Medium |
| 7.115 | Events before, during and after editing, which can stop it | 7 of 12 | Small |
| 7.137 | Stop chosen rows being selected | 7 of 12 | Small |
| 7.279 | Events for cells, headers, groups, keys, hover and the menu | 7 of 12 | Medium |
| 7.281 | Separate events for column moves, resizes, pins and hides | 7 of 12 | Small |

174 of the items are small and 24 are large.

### Columns

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.1 | Nested column groups with several header rows | AG Grid, Ext JS, MUI X, Mantine, TanStack, RevoGrid, Tabulator, Simple Table, react-data-grid, LyteNyte | Part: one row of group headers | Medium |  |
| 7.2 | Columns that show only while their group is open, or only while it is closed | AG Grid, Simple Table, LyteNyte | Part: a closed group keeps its first column | Small |  |
| 7.3 | Group headers with their own component, icons, menu, events and user renaming | AG Grid, MUI X, Glide | None | Small |  |
| 7.4 | Settings for header, group header and filter row height | AG Grid, MUI X, LyteNyte, Glide, react-data-grid | None | Small |  |
| 7.5 | Headers that wrap, grow, run vertically or span several cells | AG Grid, SVAR | None | Small |  |
| 7.6 | Header text worked out by a function, header styles and custom header tooltips | AG Grid | Part: `headerClass` and `description` | Small |  |
| 7.7 | A header component that can place the sort, filter and menu controls itself | AG Grid, Simple Table | Part: `headerRenderer` replaces the label only | Small | 4.18 |
| 7.8 | Icons and tool buttons in column headers | Glide, Ext JS | None | Small |  |
| 7.9 | Users rename a column by editing its header | AG Grid\*, Simple Table | None | Small |  |
| 7.10 | Default settings for every column, and named column types to reuse | AG Grid, Mantine, TanStack, RevoGrid, Tabulator, LyteNyte | None | Small |  |
| 7.11 | Columns made from the data when none are given | AG Grid, SVAR, Tabulator | Part: the custom element's `src` only | Small |  |
| 7.12 | Lock a column's place, pinning or visibility | AG Grid, MUI X, Mantine, Simple Table | Part: `reorderable: false` | Small |  |
| 7.13 | Pin by dragging to an edge, unpin by dragging away, and hide by dragging out | AG Grid\*, Ext JS, LyteNyte | None | Small |  |
| 7.14 | Pinned areas that resize, collapse or scroll on their own | AG Grid\*, Ext JS | None | Medium |  |
| 7.15 | Reset columns to their definitions, and apply part of a saved layout | AG Grid, Simple Table | Part: `restoreState` | Small |  |
| 7.16 | Fit columns to the grid width, other layout modes, and autosize on load | AG Grid, MUI X, Tabulator, Simple Table, LyteNyte, RevoGrid | Part: `autoSizeColumns` and `flex` | Small |  |
| 7.17 | Autosize options: skip headers, ignore outliers, measure by a callback | AG Grid, MUI X, LyteNyte | None | Small |  |
| 7.18 | Resize on release, with a guide line | Mantine, TanStack, Ext JS, Tabulator | None | Small |  |
| 7.19 | Columns that hide, collapse or change by screen width | Tabulator, SVAR | None | Medium |  |
| 7.20 | Users add, duplicate and remove columns | AG Grid\*, RevoGrid\*, Glide | None | Medium |  |
| 7.21 | Users add calculated columns from an expression | AG Grid\*, MUI X\*, LyteNyte\* | None | Large |  |
| 7.22 | Column footer cells | SVAR, Mantine, TanStack, Tabulator, react-data-grid | None | Medium |  |
| 7.23 | Calculated values in the header | RevoGrid\* | None | Small |  |
| 7.24 | Date and time, time, big integer and object column types | AG Grid, MUI X, Tabulator | Part: days only | Medium |  |
| 7.25 | Column types inferred from the data, and your own types | AG Grid, RevoGrid | None | Medium |  |
| 7.26 | Columns that read a place in a nested list, such as `albums[0].title` | Simple Table | Part: dotted names | Small |  |
| 7.27 | Long text columns with a pop-up reader and editor | MUI X, AG Grid | None | Small |  |
| 7.28 | Multi-value columns drawn as tags | MUI X\*, Glide | None | Medium |  |
| 7.29 | Link, image, button, avatar, masked text, Markdown and array cells | Glide, RevoGrid\* | None | Medium |  |
| 7.30 | A row actions column, with buttons and a menu for each row | MUI X, Mantine, Ext JS, Simple Table | None | Medium |  |
| 7.31 | A check-all box in the header of a true or false column | Ext JS | None | Small |  |
| 7.32 | Width, position and drawing of the built-in checkbox and drag columns | MUI X, Mantine, Ext JS | None | Small |  |
| 7.33 | Highlight the column under the pointer | AG Grid | None | Small |  |
| 7.34 | Codes mapped to labels on any column, for display, filters and export | AG Grid | Part: `options` on select and badge columns | Small |  |
| 7.35 | Per-column switches for hiding, pinning, grouping, pivoting, pasting, filling and exporting | AG Grid, MUI X, Mantine, TanStack | Part: sort, filter, resize, reorder, edit and menu | Small |  |
| 7.36 | Grid-wide switches for each feature | MUI X, Mantine | Part: menus, charts and fill handle | Small |  |
| 7.37 | A custom picture while dragging a column, and an event when it is dropped outside | LyteNyte | None | Small |  |
| 7.38 | Undo for column resizing, moving, pinning and hiding | SVAR | Part: cells and rows only | Small |  |
| 7.39 | Column virtualisation that stays on with cell spans | Ext JS | Part: it switches off | Medium |  |

### Rows

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.40 | Row numbers and row headers | AG Grid\*, Ext JS, Mantine, MUI X\*, RevoGrid, Tabulator, Glide | None | Small |  |
| 7.41 | Row class and style callbacks | AG Grid, MUI X, react-data-grid, RevoGrid, SVAR, Simple Table, Tabulator, Glide, LyteNyte | None | Small | 4.18 |
| 7.42 | Row height from a function, rows that fill the space, and row spacing | AG Grid, MUI X, react-data-grid, LyteNyte | Part: a height on each row | Small |  |
| 7.43 | Users resize rows by dragging | AG Grid\*, RevoGrid, SVAR, Tabulator | None | Small |  |
| 7.44 | Users pin rows, and selected rows stay pinned | AG Grid\*, Mantine, TanStack | Part: pinned rows are set in code | Small |  |
| 7.45 | Full-width rows with their own renderer | AG Grid, LyteNyte | None | Small |  |
| 7.46 | Drag several rows at once, by any part of the row, with rules on where they drop | AG Grid, Ext JS, SVAR, LyteNyte, Mantine | Part: one row, by its handle | Medium |  |
| 7.47 | Reorder rows from the keyboard, and lock chosen rows | MUI X\* | Part: `engine.moveRow` | Small |  |
| 7.48 | Drag rows to another grid or outside it, as a move or a copy | AG Grid, Ext JS, Tabulator, SVAR, LyteNyte, Mantine | None | Medium |  |
| 7.49 | Drag rows into another group or tree parent | AG Grid\*, MUI X\*, Ext JS | None | Medium |  |
| 7.50 | Drop outside data on cells, and drag cells out | Glide, AG Grid | None | Medium |  |
| 7.51 | Animated row and column moves | AG Grid, LyteNyte, Simple Table, react-data-grid | None | Medium |  |
| 7.52 | Density setting for users | MUI X, Mantine | None | Small |  |
| 7.53 | Hide chosen rows without a filter | RevoGrid | None | Small |  |
| 7.54 | Detail rows that size to their content, open one at a time and can be controlled | AG Grid\*, MUI X\*, LyteNyte, Ext JS | Part: one fixed height, set once | Medium |  |
| 7.55 | Different columns at each level of nested grids | Simple Table, AG Grid\* | Part: draw a nested grid yourself | Medium |  |
| 7.56 | Extra text above or below each row | Ext JS | Part: detail rows | Small |  |
| 7.57 | A blank last row, or an add-column button, for new data | Glide, Tabulator | Part: insert from the menu | Small |  |
| 7.58 | A draft row or dialog for new records, checked before it is added | Mantine, MUI X | None | Medium |  |
| 7.59 | Copy, cut, paste and step rows up or down | SVAR | Part: `engine.moveRow` | Small |  |
| 7.60 | A grid as tall as its rows, with a minimum and maximum | AG Grid, MUI X, Simple Table, Tabulator | None | Medium |  |
| 7.61 | A grid that scrolls with the page under a sticky header | Simple Table | None | Medium |  |
| 7.62 | Hide the header row | Simple Table, Tabulator | None | Small |  |
| 7.63 | Page size list, automatic page size, numbered buttons and a custom pager | AG Grid, MUI X, Mantine, Tabulator, Simple Table | Part: fixed sizes and buttons | Small |  |
| 7.64 | Load more, by scrolling or a button | Tabulator, Simple Table, Mantine | None | Small |  |
| 7.65 | Aligned grids that scroll and resize together | AG Grid | None | Medium |  |
| 7.66 | A live sideways grid, with records as columns | RevoGrid\* | Part: `transposeGrid` makes a copy | Medium |  |
| 7.67 | A property grid of names and values | Ext JS | None | Medium |  |
| 7.68 | A list or card view for small screens | MUI X\* | None | Medium |  |
| 7.69 | Parent group rows and group totals that stay in view | Simple Table, Ext JS, AG Grid\* | Part: a sticky group label | Medium |  |
| 7.70 | An A to Z index bar | Ext JS | None | Small |  |
| 7.71 | Space past the last row, and a panel at the end of the columns | Glide | None | Small |  |
| 7.72 | Your own loading, empty, no-match and error messages, and loading cells | AG Grid, MUI X, LyteNyte, Tabulator, Simple Table, SVAR, react-data-grid | Part: built-in ones only | Small |  |
| 7.73 | Striped rows and grid line switches | MUI X, Simple Table, Ext JS | None | Small |  |

### Sorting

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.74 | Choose the sort cycle and starting direction | AG Grid, MUI X, Mantine, TanStack, react-data-grid, Simple Table, Tabulator | None | Small |  |
| 7.75 | Rules for multi-column sorting: which key, how many columns, or never | AG Grid, MUI X, Mantine, TanStack, Ext JS, Tabulator | None | Small |  |
| 7.76 | Accent and case options for each column | AG Grid | Part: follows the locale | Small |  |
| 7.77 | Sort by absolute value | AG Grid | None | Small |  |
| 7.78 | Named sort types, and a step after sorting | AG Grid, Tabulator, TanStack | Part: `comparator` and pipeline hooks | Small |  |
| 7.79 | Rank search results by how well they match | Mantine, TanStack | None | Small |  |

### Filtering

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.80 | Two or more conditions per column in the menu, joined by AND or OR | AG Grid, RevoGrid, MUI X\*, Ext JS | Part: in the engine only | Medium | 4.19 |
| 7.81 | A filter builder with nested groups | AG Grid\*, SVAR | Part: in the engine only | Large | 4.19 |
| 7.82 | A filter typed as an expression, with suggestions | AG Grid\*, SVAR, LyteNyte\* | Part: plain English queries in core | Large |  |
| 7.83 | Your own filter components and conditions | AG Grid, MUI X, Mantine, TanStack, RevoGrid, SVAR, Tabulator | None | Medium |  |
| 7.84 | Several filters on one column | AG Grid\* | None | Medium |  |
| 7.85 | Choose which conditions a column offers | AG Grid, Simple Table, MUI X, RevoGrid | None | Small |  |
| 7.86 | Filter settings: match rules, allowed characters, date limits, Apply and Reset buttons | AG Grid, MUI X | Part: case matching | Small |  |
| 7.87 | Relative dates, such as today, last week or this quarter | AG Grid, RevoGrid | None | Small |  |
| 7.88 | Range slider, date range, autocomplete and checkbox filters | Mantine, RevoGrid\*, Tabulator | None | Small |  |
| 7.89 | Value lists as a tree, such as year, month and day | AG Grid\*, LyteNyte | None | Medium |  |
| 7.90 | Value lists fetched from a server, with your own order and labels | AG Grid\*, Mantine | Part: `options` | Medium |  |
| 7.91 | Counts, minimums and maximums beside filter values | Mantine, TanStack | None | Medium |  |
| 7.92 | Value lists that shrink to match the other filters | RevoGrid\*, AG Grid\* | None | Small |  |
| 7.93 | An operator picker on floating filters | Ext JS, MUI X\*, Mantine | Part: typed, as `>100` | Small |  |
| 7.94 | Your own floating filter or floating row component | AG Grid, LyteNyte | None | Small |  |
| 7.95 | Find, with matches highlighted and next and previous buttons | AG Grid\*, Glide, Mantine, SVAR | None | Medium |  |
| 7.96 | Fuzzy search | Mantine, TanStack | None | Medium |  |
| 7.97 | Search options: any word, quoted phrases, exclusions and chosen columns | MUI X, Simple Table, AG Grid | Part: every word must match | Small |  |
| 7.98 | Ignore accents when filtering | MUI X | None | Small |  |
| 7.99 | Decide what counts as blank | RevoGrid | None | Small |  |
| 7.100 | Filter groups by their totals | AG Grid\*, LyteNyte\* | None | Medium |  |
| 7.101 | Choose whether a tree match keeps its children or parents | AG Grid\*, MUI X\*, Tabulator, TanStack | Part: one fixed rule | Small |  |
| 7.102 | A callback that adds your own filter | AG Grid, SVAR | Part: a pipeline hook | Small |  |
| 7.103 | Events for opening and changing filters | AG Grid, Ext JS | Part: `onFiltersChange` | Small |  |
| 7.104 | A filters panel | AG Grid\*, MUI X\* | None | Medium | 4.16 |
| 7.105 | Pills for filters, groups and columns | LyteNyte\* | Part: the group panel | Large |  |
| 7.106 | Saved filters that users name | MUI X\* | None | Medium |  |
| 7.107 | A filter for very large whole numbers | AG Grid | None | Small |  |
| 7.108 | Filter settings as data that a server can turn into a database query | SVAR | Part: `filters` | Small |  |
| 7.109 | AND and OR typed into a filter box | Tabulator | None | Small |  |

### Editing

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.110 | Edit a whole row, then save or cancel | AG Grid, Ext JS, MUI X, Mantine, RevoGrid\*, LyteNyte | None | Medium | 4.17 |
| 7.111 | Edit a record in a form or dialog | Ext JS, Mantine, RevoGrid\*, SVAR | Part: only in Kanban, Gantt and calendar | Medium |  |
| 7.112 | Hold edits until they are saved together | AG Grid\* | Part: waiting states for server edits | Medium | 4.17 |
| 7.113 | Refuse invalid values, or put the old one back | AG Grid, RevoGrid\*, Glide, LyteNyte, MUI X | Part: marked, but saved | Small | 4.17 |
| 7.114 | Wait for a server check before saving | MUI X | Part: sync rolls back afterwards | Medium |  |
| 7.115 | Events before, during and after editing, which can stop it | AG Grid, Ext JS, MUI X, Glide, LyteNyte, RevoGrid, SVAR | Part: after only | Small | 4.18 |
| 7.116 | Edits that only ask your app to change the data | AG Grid | None | Small |  |
| 7.117 | Convert typed text with your own function | AG Grid, MUI X, RevoGrid | None | Small | 4.18 |
| 7.118 | Choose what starts an edit: one click, two clicks, or typing | AG Grid, Glide, Tabulator, Ext JS | None | Small |  |
| 7.119 | Choose where Enter and Tab go, and what clicking away does | AG Grid, Tabulator, react-data-grid | None | Small |  |
| 7.120 | Start and stop edits, and see what is being edited, from code | AG Grid, MUI X | Part: `startEditing` | Small |  |
| 7.121 | Searchable drop-down lists, with server lookup | AG Grid\*, MUI X, LyteNyte\*, Glide, SVAR, Tabulator | None | Medium |  |
| 7.122 | Drop-down options that depend on the row | MUI X | None | Small |  |
| 7.123 | Pick several values in one cell | AG Grid\*, MUI X\*, Glide, SVAR, Tabulator, LyteNyte\* | None | Medium |  |
| 7.124 | Large text, slider, stepper, colour, time and masked editors | AG Grid, Tabulator, RevoGrid\*, SVAR, Glide | None | Medium |  |
| 7.125 | Edit ratings and progress bars in place | Glide, Tabulator | None | Small |  |
| 7.126 | Editors in a pop-up or dialog | AG Grid, react-data-grid | None | Small |  |
| 7.127 | Limits, steps and decimal places for number editing | AG Grid, Tabulator | None | Small |  |
| 7.128 | Mark unsaved cells, and save or revert them all | Ext JS, AG Grid\* | Part: waiting states for server edits | Small |  |
| 7.129 | Edit a group's total and spread it over its rows | AG Grid\* | None | Medium |  |
| 7.130 | Make the whole grid read-only | RevoGrid | Part: per column, and workbooks | Small |  |
| 7.131 | One edit that changes other cells | LyteNyte | None | Small |  |
| 7.132 | Start editing with Chinese, Japanese or Korean input | MUI X | None | Small |  |
| 7.133 | Undo and redo events, and undo for your own actions | MUI X\*, AG Grid | Part: `HistoryManager` | Small |  |
| 7.134 | Type once into a whole range with Ctrl + Enter | AG Grid\* | None | Small |  |
| 7.135 | Bulk edits from code that are checked and can be undone | LyteNyte | Part: unchecked | Small |  |

### Selection and clipboard

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.136 | Single-row selection, and selecting by clicking a row | AG Grid, MUI X, Mantine, TanStack, Ext JS, Simple Table, SVAR, LyteNyte, Tabulator | None | Small | 4.18 |
| 7.137 | Stop chosen rows being selected | AG Grid, MUI X, Mantine, TanStack, react-data-grid, Tabulator, LyteNyte | None | Small |  |
| 7.138 | Choose what select-all covers | AG Grid, MUI X\*, Mantine, TanStack | Part: every page | Small |  |
| 7.139 | Select a group or tree parent with its children | AG Grid\*, MUI X\*, TanStack, LyteNyte, Simple Table | None | Medium |  |
| 7.140 | Tick boxes in a tree, with part-ticked parents | Ext JS, AG Grid\* | None | Medium |  |
| 7.141 | Select-all that covers rows not loaded yet | AG Grid\*, MUI X, Ext JS | None | Medium |  |
| 7.142 | Select whole columns from their headers | AG Grid\*, RevoGrid\*, Glide, Ext JS, Simple Table, Tabulator | None | Small |  |
| 7.143 | Select rows or columns from row numbers and the corner | Ext JS, AG Grid\*, Glide, Tabulator | None | Small |  |
| 7.144 | Scroll while dragging a selection or row past an edge | Glide, LyteNyte, AG Grid | None | Small |  |
| 7.145 | Control the selected cells through React props | Glide, LyteNyte, MUI X\*, TanStack | Part: rows only | Small |  |
| 7.146 | A handle that grows or shrinks the selection | AG Grid\*, Ext JS | Part: fill handle | Small |  |
| 7.147 | Limit how much can be selected | RevoGrid\*, Glide, AG Grid\* | None | Small |  |
| 7.148 | Fill left, right and up, double-click to fill, and your own fill rules | AG Grid\*, Glide, Ext JS, MUI X\* | Part: drag, and Ctrl + D | Small |  |
| 7.149 | See the result before a paste or fill is applied | RevoGrid\* | None | Medium |  |
| 7.150 | Change, check or stop what is copied, cut, pasted or deleted | AG Grid\*, Glide, Ext JS, MUI X\*, Tabulator, react-data-grid | Part: `onPasteResult` afterwards | Small |  |
| 7.151 | Paste that adds rows | RevoGrid, AG Grid\*, MUI X\* | None | Small |  |
| 7.152 | Choose whether a paste replaces, updates or inserts | Tabulator | None | Small |  |
| 7.153 | Copy selected rows | AG Grid\*, MUI X | None | Small |  |
| 7.154 | Copy and paste records as JSON | RevoGrid\*, Ext JS | None | Small |  |
| 7.155 | A button that copies one cell | Mantine | None | Small |  |
| 7.156 | A moving outline around copied cells | LyteNyte\* | None | Small |  |
| 7.157 | Select the text inside cells | AG Grid | None | Small |  |
| 7.158 | Highlight chosen ranges in colour | Glide, LyteNyte\* | None | Small |  |
| 7.159 | A select mode with bulk actions | Ext JS | Part: checkboxes | Small |  |

### Grouping and trees

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.160 | Group totals and a grand total row | AG Grid\*, Ext JS, MUI X\*, react-data-grid, Tabulator, RevoGrid\* | Part: totals on the group row, and in pivots | Medium | 4.20 |
| 7.161 | Users choose the total for each column | MUI X\*, Ext JS, AG Grid\* | None | Small |  |
| 7.162 | Median, standard deviation, variance, range and unique values as totals | Mantine, TanStack, Ext JS | Part: write your own | Small |  |
| 7.163 | Show totals as a percentage of the whole, or of the parent | AG Grid\*, Ext JS | None | Medium |  |
| 7.164 | Draw group rows yourself, in one column or several | AG Grid\*, MUI X\*, Ext JS, LyteNyte\*, Tabulator | None | Medium |  |
| 7.165 | Expand and collapse everything, or to a level | AG Grid\*, MUI X\*, Ext JS, LyteNyte, Simple Table, Tabulator | Part: all open or all closed at first | Small |  |
| 7.166 | Group by a calculated value, or by year, quarter and month | AG Grid\*, MUI X\*, TanStack, Tabulator, Ext JS | Part: a `valueGetter` column | Medium |  |
| 7.167 | Order groups, and keep that order | AG Grid\*, Ext JS | Part: sorting | Small |  |
| 7.168 | Choose when and where the group panel shows | AG Grid\* | Part: on or off | Small |  |
| 7.169 | Flatten groups that hold one row, and allow uneven groups | AG Grid\*, LyteNyte\* | None | Small |  |
| 7.170 | Events for clicking groups, and for opening and closing them | Ext JS, Simple Table | Part: `onExpandedGroupsChange` | Small |  |
| 7.171 | Tree data from nested lists | AG Grid\*, LyteNyte\* | Part: paths or parent ids | Small |  |
| 7.172 | Load a tree's children when a parent opens | Ext JS, MUI X\*, AG Grid\* | None | Large |  |
| 7.173 | Tree options: one branch open at a time, guide lines, folders first and open events | Ext JS | None | Medium |  |
| 7.174 | Two views of one dataset, each with its own sort and filter | Ext JS | None | Medium |  |

### Pivot tables

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.175 | A panel to drag fields into rows, columns and values | AG Grid\*, Ext JS, MUI X\*, RevoGrid\*, Simple Table | None | Large | 4.16 |
| 7.176 | A switch between pivot and normal view | AG Grid\*, MUI X\* | Part: `setPivot` | Small |  |
| 7.177 | Compact, outline and tabular layouts | Ext JS | None | Medium |  |
| 7.178 | Subtotals for rows and columns, placed where you like | Ext JS, AG Grid\*, RevoGrid\* | Part: row and grand totals | Medium |  |
| 7.179 | Open and close row and column groups | Ext JS, AG Grid\* | None | Medium |  |
| 7.180 | Open the records behind a pivot cell | Ext JS, RevoGrid\* | None | Small |  |
| 7.181 | Edit the records behind a pivot cell | Ext JS | None | Medium |  |
| 7.182 | Filter by label, by value, or to the top N | Ext JS, LyteNyte\* | Part: the normal filters | Medium |  |
| 7.183 | Sort the result, and change the columns it makes | AG Grid\*, Ext JS, LyteNyte\* | None | Small |  |
| 7.184 | Pivot by parts of a date | MUI X\*, AG Grid\* | None | Medium |  |
| 7.185 | Save and restore pivot layouts, with events | RevoGrid\*, Ext JS | Part: `serializeState` | Small |  |
| 7.186 | Heat map and tree map drawn from a pivot | Ext JS | None | Large |  |
| 7.187 | Export as a real Excel pivot table | Ext JS | None | Large |  |

### Server data

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.188 | Edit, add and delete rows in a server-side grid | AG Grid\*, MUI X\*, LyteNyte\* | Part: from code, or through sync | Medium |  |
| 7.189 | Load without knowing the total number of rows | AG Grid, MUI X\*, RevoGrid\*, Mantine | None | Medium |  |
| 7.190 | Pages from a server, by number or cursor | MUI X, Mantine, TanStack, LyteNyte\*, RevoGrid\*, AG Grid\* | None | Medium |  |
| 7.191 | Server-side tree data | AG Grid\*, MUI X\*, LyteNyte\* | None | Large |  |
| 7.192 | Server-side pivot tables | AG Grid\*, MUI X\*, RevoGrid\*, Ext JS, LyteNyte\* | None | Large |  |
| 7.193 | Send combined AND and OR filters to the server | AG Grid\*, SVAR | None | Small |  |
| 7.194 | Custom totals from the server, and a grand total | AG Grid\*, Ext JS, LyteNyte\* | Part: five functions | Small |  |
| 7.195 | Pinned rows and detail rows in a server-side grid | AG Grid\*, LyteNyte\* | None | Medium |  |
| 7.196 | Keep showing the old rows while new ones load | MUI X\* | None | Small |  |
| 7.197 | Cache lifetime, a custom cache, and settings for each level | MUI X\*, AG Grid\* | Part: block size and count | Small |  |
| 7.198 | Load ahead, and limit how fast requests are sent | LyteNyte\*, MUI X\*, AG Grid | Part: a short delay | Small |  |
| 7.199 | Refresh one branch | AG Grid\*, LyteNyte\* | Part: mark groups stale | Small |  |
| 7.200 | A callback for load errors | MUI X\* | Part: a message with Retry | Small |  |
| 7.201 | Live updates only for the rows in view | AG Grid\* | Part: sync covers the table | Medium |  |
| 7.202 | A grid where the server sends only the rows in view | AG Grid\* | Part: blocks | Medium |  |
| 7.203 | Export every row from the server | MUI X\* | Part: loaded rows only | Medium |  |
| 7.204 | Automatic row height in a server-side grid | AG Grid\* | None | Medium |  |

### Spreadsheet and formulas

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.205 | Suggest functions and arguments while a formula is typed | AG Grid\*, MUI X\* | None | Medium |  |
| 7.206 | Colour references in a formula, and outline their cells | AG Grid\*, MUI X\*, RevoGrid\* | None | Medium |  |
| 7.207 | Click or drag over cells to put them in a formula | AG Grid\*, MUI X\* | None | Medium |  |
| 7.208 | See a formula's result while typing it | MUI X\* | None | Small |  |
| 7.209 | Named ranges | RevoGrid\* | None | Medium |  |
| 7.210 | Allow formulas on chosen columns only | AG Grid\* | Part: the whole grid | Small |  |
| 7.211 | Check a formula before it is saved | AG Grid\* | None | Small |  |
| 7.212 | Merge and unmerge cells by hand | RevoGrid\*, TanStack | Part: core only, with no interface | Medium |  |
| 7.213 | Notes on cells | AG Grid\*, LyteNyte\* | None | Medium |  |
| 7.214 | Overlays fixed to cells, ranges and headers | LyteNyte\* | None | Medium |  |
| 7.215 | Conditional formatting rules that users set | RevoGrid\* | Part: `cellStyle` in code | Medium |  |
| 7.216 | Colour scales with a legend | RevoGrid\* | None | Small |  |
| 7.217 | Short expressions in place of functions in column settings | AG Grid, LyteNyte\* | None | Medium |  |
| 7.218 | Your own operators and syntax in expressions | LyteNyte\* | Part: your own functions | Medium |  |

### Export and import

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.219 | Cell colours, fonts and borders in Excel | AG Grid\*, Ext JS, MUI X\*, RevoGrid\* | None | Medium | 4.21 |
| 7.220 | Merged cells, hyperlinks and images in Excel | AG Grid\*, RevoGrid\* | None | Medium |  |
| 7.221 | Excel tables | AG Grid\* | None | Medium |  |
| 7.222 | Excel page setup, headers, footers and margins | AG Grid\* | None | Medium |  |
| 7.223 | Excel sheet protection | AG Grid\* | None | Small |  |
| 7.224 | Frozen columns and column outlines in Excel | AG Grid\* | Part: frozen header and row outline | Small |  |
| 7.225 | Grouped column headers in exports | AG Grid, RevoGrid\*, MUI X, Tabulator | None | Small |  |
| 7.226 | Detail rows in exports | AG Grid\* | None | Small |  |
| 7.227 | Choose rows and columns to export, or leave some out | AG Grid, MUI X, Tabulator, Simple Table, Ext JS | Part: in code | Small |  |
| 7.228 | Change values, skip rows and add text in exports | AG Grid, Ext JS, MUI X\*, Tabulator, Simple Table | None | Medium |  |
| 7.229 | Events before and after an export | AG Grid, Ext JS, RevoGrid | Part: the custom element, afterwards | Small |  |
| 7.230 | Export in the background, with progress | MUI X\* | None | Medium |  |
| 7.231 | Print from the browser | MUI X, SVAR, Tabulator, AG Grid | None | Medium |  |
| 7.232 | PDF margins, orientation, column widths and wrapped text | AG Grid\* | Part: paper size | Medium |  |
| 7.233 | PDF headings, headers, footers and cover page | AG Grid\* | Part: a title and page numbers | Medium |  |
| 7.234 | PDF colours, images, links and watermarks | AG Grid\* | None | Medium |  |
| 7.235 | Right-to-left text in PDF | AG Grid\* | None | Medium |  |
| 7.236 | JSON Lines, Parquet and Arrow export | Tabulator, LyteNyte | None | Medium |  |
| 7.237 | Read any rectangle of values from code | LyteNyte | Part: as text | Small |  |
| 7.238 | Change and check data as it is imported | Tabulator | Part: warnings afterwards | Small |  |
| 7.239 | Import old `.xls` and `.xlsb` files, and export the older Excel XML | RevoGrid\*, Ext JS | None | Medium |  |
| 7.240 | Drop a file on the grid to import it | AG Grid | Part: the workbook has a file button | Small |  |

### Charts and cell visuals

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.241 | More chart types, such as stacked, donut, bubble, histogram, radar, waterfall and tree map | AG Grid\*, RevoGrid\*, MUI X\*, Ext JS | Part: five types | Large |  |
| 7.242 | A panel to set up charts | AG Grid\*, MUI X\* | None | Large |  |
| 7.243 | Create, change, save and restore charts from code | AG Grid\* | None | Large |  |
| 7.244 | Charts from pivots, and charts that filter the grid | AG Grid\*, RevoGrid\* | None | Large |  |
| 7.245 | Charts over time, and download as a picture | AG Grid\*, RevoGrid\* | None | Medium |  |
| 7.246 | Chart themes | AG Grid\* | Part: CSS variables | Medium |  |
| 7.247 | Sparkline tooltips, axes and marked points | AG Grid\* | Part: type, colours and points | Medium |  |
| 7.248 | More small charts in cells, such as bullet bars, pie, timeline and arrows | RevoGrid\* | Part: sparkline, progress and rating | Small |  |
| 7.249 | Flash chosen cells from code, with a duration | AG Grid, Glide, RevoGrid\* | Part: when a number changes | Small |  |

### Menus and panels

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.250 | A side bar with panels, including your own | AG Grid\*, MUI X\* | None | Large | 4.16 |
| 7.251 | A columns panel with group, value and pivot areas, and drag to reorder | AG Grid\*, Simple Table | Part: a show and hide list | Large | 4.16 |
| 7.252 | Change, remove and reorder menu items, with submenus | AG Grid\*, MUI X, Mantine, Ext JS, SVAR, Tabulator | Part: add to the cell menu | Small | 4.18 |
| 7.253 | Menus on group rows, column groups and empty space | Tabulator, Ext JS, AG Grid\* | None | Small |  |
| 7.254 | Choose what the toolbar and status bar hold | AG Grid\*, MUI X, Mantine, Simple Table | Part: `toolbarExtras` | Small |  |
| 7.255 | Pop-ups on rows, cells and headers | Tabulator | None | Small |  |
| 7.256 | Custom tooltips, with delays, and only when text is cut off | AG Grid, SVAR, Tabulator, RevoGrid\*, Ext JS | Part: the browser's own | Medium |  |
| 7.257 | Full screen | Mantine | None | Small |  |
| 7.258 | Clear buttons in search and filter boxes | AG Grid | None | Small |  |
| 7.259 | A title bar with buttons | Ext JS | None | Small |  |
| 7.260 | Reusable menu, dialog and tree parts | LyteNyte\*, SVAR | None | Medium |  |

### Accessibility and touch

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.261 | Touch and pen support for resizing, moving, selecting and filling | MUI X, AG Grid, Ext JS, Glide | None: mouse events only | Medium |  |
| 7.262 | Touch gestures: long press, swipe actions and pull to refresh | Ext JS, Tabulator, AG Grid | None | Medium |  |
| 7.263 | An accessible name for the grid, and row header cells | MUI X, react-data-grid, AG Grid | None | Small |  |
| 7.264 | Announce edits, selection and errors | Ext JS | Part: sorting and filters | Small |  |
| 7.265 | Change or switch off keyboard shortcuts | Glide, Tabulator, SVAR, LyteNyte | None | Medium |  |
| 7.266 | Decide where the keyboard moves, with a key callback | AG Grid, react-data-grid, MUI X, Glide | None | Medium |  |
| 7.267 | Choose how Tab works | MUI X, Glide | None | Small |  |
| 7.268 | Reach buttons inside cells by keyboard | Ext JS | None | Medium |  |
| 7.269 | Draw the focus outline yourself | RevoGrid, Glide | None | Small |  |
| 7.270 | A published accessibility report | AG Grid | None | Medium | 2.2 |
| 7.271 | A theme that shows state without colour alone | AG Grid | Part: high contrast | Small |  |
| 7.272 | More languages: rivals ship 20 to 50 | AG Grid, MUI X, Mantine, Ext JS, Tabulator | Part: English, German, French and Spanish | Medium | 5.7 |

### Theming

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.273 | Replace the icons | AG Grid, MUI X, Mantine, Simple Table | None | Small |  |
| 7.274 | Themes built from typed settings in code | AG Grid | Part: CSS variables | Medium |  |
| 7.275 | Mix colours, icons and input styles from different themes | AG Grid | None | Medium |  |
| 7.276 | Work under a strict content security policy, and in CSS layers | AG Grid, MUI X | None | Small |  |
| 7.277 | Figma kit, and themes imported from it | AG Grid | Part: theme builder exports CSS | Medium |  |
| 7.278 | A visual designer for themes and grids | Ext JS | Part: theme builder | Large |  |

### Developer experience

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.279 | Events for cells, headers, groups, keys, hover and the menu | AG Grid, Ext JS, MUI X, Glide, Tabulator, LyteNyte, react-data-grid | Part: row clicks | Medium |  |
| 7.280 | Events that can stop an action before it happens | RevoGrid, SVAR, Ext JS, MUI X | None | Medium |  |
| 7.281 | Separate events for column moves, resizes, pins and hides | AG Grid, Ext JS, MUI X, react-data-grid, Simple Table, Tabulator, Glide | Part: one for all | Small |  |
| 7.282 | Events for scrolling, visible rows and first draw | AG Grid, Glide, RevoGrid, SVAR, MUI X | Part: the custom element's scroll | Small |  |
| 7.283 | Scroll to a pixel, read the position and restore it | SVAR, RevoGrid, MUI X\*, Glide | Part: by row and cell | Small |  |
| 7.284 | Find the cell at a point, or the position of a cell | Glide, LyteNyte | None | Small |  |
| 7.285 | Replace any part of the grid with your own component | MUI X, Mantine, react-data-grid | Part: cells, editors and headers | Large |  |
| 7.286 | Build a grid from separate parts | LyteNyte, TanStack, MUI X | Part: the engine and `useCobaltGrid` | Large |  |
| 7.287 | Extend the grid with plugins | RevoGrid, TanStack, Tabulator, LyteNyte | Part: `PluginManager`, not wired to the React grid | Medium |  |
| 7.288 | Change tree, detail, server and combined filter settings after mount | LyteNyte | Part: first value only | Medium |  |
| 7.289 | Listen to part of the grid's state | MUI X, TanStack | Part: all of it | Small |  |
| 7.290 | Save the layout to browser storage | Ext JS, Tabulator | Part: `serializeState` | Small |  |
| 7.291 | Pass `aria-*`, `data-*` and other attributes to the grid | MUI X, Mantine, react-data-grid | Part: `className` and `style` | Small |  |
| 7.292 | Your own data passed to every callback, and notes on columns | AG Grid, TanStack, Mantine | None | Small |  |
| 7.293 | Go through all rows, filtered rows or visible rows from code | AG Grid, Tabulator | Part: the state arrays | Small |  |
| 7.294 | Warnings for wrong settings while developing | AG Grid | Part: row keys and filters | Medium |  |
| 7.295 | Developer tools panel | TanStack | None | Medium |  |
| 7.296 | Test ids and test helpers | AG Grid, react-data-grid | None | Small |  |
| 7.297 | Examples with TanStack Query, routers and forms | TanStack, Mantine, MUI X | None | Small |  |
| 7.298 | Add by `shadcn` | LyteNyte | Part: a theme recipe | Small |  |
| 7.299 | Link grids by messages | Tabulator | None | Small |  |
| 7.300 | Change the data in place and see it update | Tabulator | None: by design | Medium |  |

### Frameworks

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.301 | Angular package | AG Grid, RevoGrid, Simple Table, TanStack | Part: a guide | Medium | 5.1 |
| 7.302 | Svelte package | RevoGrid, SVAR, Simple Table, TanStack | None | Medium |  |
| 7.303 | Solid package | AG Grid, TanStack, Simple Table | None | Medium |  |
| 7.304 | Preact, Lit and other packages | TanStack | None | Medium |  |
| 7.305 | The full feature set outside React | AG Grid, RevoGrid, SVAR, Tabulator, Simple Table, TanStack | Part: the custom element has less | Large | 4.24 |
| 7.306 | Python, through Dash | RevoGrid | None | Medium |  |

### AI

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.307 | A chat panel that drives the grid through your own model | MUI X\* | Part: core helpers only | Large |  |
| 7.308 | A description of the grid's state for a model to fill in | AG Grid\* | Part: columns and rows | Medium |  |
| 7.309 | Filters written in plain language through a model | SVAR, MUI X\* | Part: a built-in English parser | Medium |  |
| 7.310 | Voice input | MUI X\* | None | Small |  |
| 7.311 | An MCP server for coding assistants | AG Grid, RevoGrid\*, SVAR | None | Medium |  |
| 7.312 | Skills for coding assistants | AG Grid, LyteNyte, RevoGrid\*, SVAR | None | Small |  |

### Performance

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.313 | Sort, filter and group in a background worker | TanStack | None | Large |  |
| 7.314 | Collect fast updates and apply them together | AG Grid, MUI X | Part: `batch` and `applyTransaction` | Small |  |
| 7.315 | Keep the results of computed columns until their data changes | AG Grid | Part: formulas | Small |  |
| 7.316 | Set how many extra rows and columns are drawn, or draw all | AG Grid, MUI X, LyteNyte, RevoGrid | None | Small |  |
| 7.317 | Scroll options: fixed scrollbars, one direction at a time, less flashing | AG Grid, Glide, LyteNyte | None | Small |  |
| 7.318 | Pay only for the features imported | TanStack, AG Grid | Part: loaded when first used | Medium |  |
| 7.319 | Set the starting size for a server render | LyteNyte | Part: fixed at 960 by 420 | Small |  |

### Scheduling views

| # | Feature | Who has it | Today | Size | Also |
| --- | --- | --- | --- | --- | --- |
| 7.320 | A full Gantt: link types, automatic scheduling, working days, baselines and resources | RevoGrid\* | Part: arrows, dragging and a simple critical path | Large |  |
| 7.321 | Day and week calendars with time slots, resources and repeating events | RevoGrid\* | Part: a month view | Large |  |

## Not planned

- A paid tier or a licence key. Every feature stays MIT.
- Runtime dependencies in `@cobalt-grid/core`.
- A hosted backend or sync service. The project ships a protocol and example servers that you run yourself.
- CommonJS builds, unless item 1.4 shows a real consumer that needs them.
