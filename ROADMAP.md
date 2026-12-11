# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set. What it lacks is a published package, a production track record and proof that it works in real browsers. Those come first. The largest new feature area is live data: a grid that stays in step with a server and with other browsers. That is Phase 3.

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 1.3.1. Not on npm. |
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
| Not started | 1.1, which is the owner's to do. 1.2 is settled: the first publish will be 1.3.1 or later. All of Phase 6: recommendations are in [docs/DECISIONS.md](docs/DECISIONS.md). 4.16 onwards, except as Phase 7 says. Phase 7 after its first 39 items. |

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

This phase lists what 12 other grids had on 11 December 2026 that Cobalt Grid did not. It has 321 items, in priority order: 190 that are missing and 131 that are partly there. It is a list to choose from, not a promise. Item 1.1, the first npm release, comes before all of it.

| Priority | Items | Small | Medium | Large |
| --- | ---: | ---: | ---: | ---: |
| First, done | 39 | 23 | 15 | 1 |
| Next | 124 | 65 | 51 | 8 |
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

### First: done

All 39 were built on 11 December 2026. The "Today" column is what was there before. Item 7.39 is done as far as [Not in the element](docs/API.md#not-in-the-element) says: charts, row drag and the new React props of this section are still React only.

| # | Feature | Area | Who has it | Today | Size |
| --- | --- | --- | --- | --- | --- |
| 7.1 | Touch and pen support for resizing, moving, selecting and filling | Accessibility and touch | MUI X, AG Grid, Ext JS, Glide | None: mouse events only | Medium |
| 7.2 | An accessible name for the grid, and row header cells | Accessibility and touch | MUI X, react-data-grid, AG Grid | None | Small |
| 7.3 | Row class and style callbacks | Rows | AG Grid, MUI X, react-data-grid, RevoGrid, SVAR, Simple Table, Tabulator, Glide, LyteNyte | None | Small, 4.18 |
| 7.4 | Single-row selection, and selecting by clicking a row | Selection and clipboard | AG Grid, MUI X, Mantine, TanStack, Ext JS, Simple Table, SVAR, LyteNyte, Tabulator | None | Small, 4.18 |
| 7.5 | Stop chosen rows being selected | Selection and clipboard | AG Grid, MUI X, Mantine, TanStack, react-data-grid, Tabulator, LyteNyte | None | Small |
| 7.6 | Events before, during and after editing, which can stop it | Editing | AG Grid, Ext JS, MUI X, Glide, LyteNyte, RevoGrid, SVAR | Part: after only | Small, 4.18 |
| 7.7 | Refuse invalid values, or put the old one back | Editing | AG Grid, RevoGrid\*, Glide, LyteNyte, MUI X | Part: marked, but saved | Small, 4.17 |
| 7.8 | Convert typed text with your own function | Editing | AG Grid, MUI X, RevoGrid | None | Small, 4.18 |
| 7.9 | Default settings for every column, and named column types to reuse | Columns | AG Grid, Mantine, TanStack, RevoGrid, Tabulator, LyteNyte | None | Small |
| 7.10 | Choose the sort cycle and starting direction | Sorting | AG Grid, MUI X, Mantine, TanStack, react-data-grid, Simple Table, Tabulator | None | Small |
| 7.11 | Row numbers and row headers | Rows | AG Grid\*, Ext JS, Mantine, MUI X\*, RevoGrid, Tabulator, Glide | None | Small |
| 7.12 | Your own loading, empty, no-match and error messages, and loading cells | Rows | AG Grid, MUI X, LyteNyte, Tabulator, Simple Table, SVAR, react-data-grid | Part: built-in ones only | Small |
| 7.13 | Change, remove and reorder menu items, with submenus | Menus and panels | AG Grid\*, MUI X, Mantine, Ext JS, SVAR, Tabulator | Part: add to the cell menu | Small, 4.18 |
| 7.14 | Events for cells, headers, groups, keys, hover and the menu | Developer experience | AG Grid, Ext JS, MUI X, Glide, Tabulator, LyteNyte, react-data-grid | Part: row clicks | Medium |
| 7.15 | Separate events for column moves, resizes, pins and hides | Developer experience | AG Grid, Ext JS, MUI X, react-data-grid, Simple Table, Tabulator, Glide | Part: one for all | Small |
| 7.16 | Control the selected cells through React props | Selection and clipboard | Glide, LyteNyte, MUI X\*, TanStack | Part: rows only | Small |
| 7.17 | Pass `aria-*`, `data-*` and other attributes to the grid | Developer experience | MUI X, Mantine, react-data-grid | Part: `className` and `style` | Small |
| 7.18 | Change, check or stop what is copied, cut, pasted or deleted | Selection and clipboard | AG Grid\*, Glide, Ext JS, MUI X\*, Tabulator, react-data-grid | Part: `onPasteResult` afterwards | Small |
| 7.19 | Paste that adds rows | Selection and clipboard | RevoGrid, AG Grid\*, MUI X\* | None | Small |
| 7.20 | Scroll while dragging a selection or row past an edge | Selection and clipboard | Glide, LyteNyte, AG Grid | None | Small |
| 7.21 | Choose rows and columns to export, or leave some out | Export and import | AG Grid, MUI X, Tabulator, Simple Table, Ext JS | Part: in code | Small |
| 7.22 | Fit columns to the grid width, other layout modes, and autosize on load | Columns | AG Grid, MUI X, Tabulator, Simple Table, LyteNyte, RevoGrid | Part: `autoSizeColumns` and `flex` | Small |
| 7.23 | Page size list, automatic page size, numbered buttons and a custom pager | Rows | AG Grid, MUI X, Mantine, Tabulator, Simple Table | Part: fixed sizes and buttons | Small |
| 7.24 | Row height from a function, rows that fill the space, and row spacing | Rows | AG Grid, MUI X, react-data-grid, LyteNyte | Part: a height on each row | Small |
| 7.25 | Nested column groups with several header rows | Columns | AG Grid, Ext JS, MUI X, Mantine, TanStack, RevoGrid, Tabulator, Simple Table, react-data-grid, LyteNyte | Part: one row of group headers | Medium |
| 7.26 | Two or more conditions per column in the menu, joined by AND or OR | Filtering | AG Grid, RevoGrid, MUI X\*, Ext JS | Part: in the engine only | Medium, 4.19 |
| 7.27 | Your own filter components and conditions | Filtering | AG Grid, MUI X, Mantine, TanStack, RevoGrid, SVAR, Tabulator | None | Medium |
| 7.28 | Group totals and a grand total row | Grouping and trees | AG Grid\*, Ext JS, MUI X\*, react-data-grid, Tabulator, RevoGrid\* | Part: totals on the group row, and in pivots | Medium, 4.20 |
| 7.29 | Searchable drop-down lists, with server lookup | Editing | AG Grid\*, MUI X, LyteNyte\*, Glide, SVAR, Tabulator | None | Medium |
| 7.30 | Edit a whole row, then save or cancel | Editing | AG Grid, Ext JS, MUI X, Mantine, RevoGrid\*, LyteNyte | None | Medium, 4.17 |
| 7.31 | Find, with matches highlighted and next and previous buttons | Filtering | AG Grid\*, Glide, Mantine, SVAR | None | Medium |
| 7.32 | A row actions column, with buttons and a menu for each row | Columns | MUI X, Mantine, Ext JS, Simple Table | None | Medium |
| 7.33 | Date and time, time, big integer and object column types | Columns | AG Grid, MUI X, Tabulator | Part: days only | Medium |
| 7.34 | Cell colours, fonts and borders in Excel | Export and import | AG Grid\*, Ext JS, MUI X\*, RevoGrid\* | None | Medium, 4.21 |
| 7.35 | A grid as tall as its rows, with a minimum and maximum | Rows | AG Grid, MUI X, Simple Table, Tabulator | None | Medium |
| 7.36 | Edit, add and delete rows in a server-side grid | Server data | AG Grid\*, MUI X\*, LyteNyte\* | Part: from code, or through sync | Medium |
| 7.37 | Load without knowing the total number of rows | Server data | AG Grid, MUI X\*, RevoGrid\*, Mantine | None | Medium |
| 7.38 | Send combined AND and OR filters to the server | Server data | AG Grid\*, SVAR | None | Small |
| 7.39 | The full feature set outside React | Frameworks | AG Grid, RevoGrid, SVAR, Tabulator, Simple Table, TanStack | Part: the custom element has less | Large, 4.24 |

### Next

What makes the grid stand up to a paid one. Those that most rivals have and that take least work come first.

| # | Feature | Area | Who has it | Today | Size |
| --- | --- | --- | --- | --- | --- |
| 7.40 | Rules for multi-column sorting: which key, how many columns, or never | Sorting | AG Grid, MUI X, Mantine, TanStack, Ext JS, Tabulator | None | Small |
| 7.41 | Select whole columns from their headers | Selection and clipboard | AG Grid\*, RevoGrid\*, Glide, Ext JS, Simple Table, Tabulator | None | Small |
| 7.42 | Expand and collapse everything, or to a level | Grouping and trees | AG Grid\*, MUI X\*, Ext JS, LyteNyte, Simple Table, Tabulator | Part: all open or all closed at first | Small |
| 7.43 | Settings for header, group header and filter row height | Columns | AG Grid, MUI X, LyteNyte, Glide, react-data-grid | None | Small |
| 7.44 | Drag rows to another grid or outside it, as a move or a copy | Rows | AG Grid, Ext JS, Tabulator, SVAR, LyteNyte, Mantine | None | Medium |
| 7.45 | Events for scrolling, visible rows and first draw | Developer experience | AG Grid, Glide, RevoGrid, SVAR, MUI X | Part: the custom element's scroll | Small |
| 7.46 | Pick several values in one cell | Editing | AG Grid\*, MUI X\*, Glide, SVAR, Tabulator, LyteNyte\* | None | Medium |
| 7.47 | Pages from a server, by number or cursor | Server data | MUI X, Mantine, TanStack, LyteNyte\*, RevoGrid\*, AG Grid\* | None | Medium |
| 7.48 | Lock a column's place, pinning or visibility | Columns | AG Grid, MUI X, Mantine, Simple Table | Part: `reorderable: false` | Small |
| 7.49 | Column footer cells | Columns | SVAR, Mantine, TanStack, Tabulator, react-data-grid | None | Medium |
| 7.50 | Per-column switches for hiding, pinning, grouping, pivoting, pasting, filling and exporting | Columns | AG Grid, MUI X, Mantine, TanStack | Part: sort, filter, resize, reorder, edit and menu | Small |
| 7.51 | Drag several rows at once, by any part of the row, with rules on where they drop | Rows | AG Grid, Ext JS, SVAR, LyteNyte, Mantine | Part: one row, by its handle | Medium |
| 7.52 | Choose which conditions a column offers | Filtering | AG Grid, Simple Table, MUI X, RevoGrid | None | Small |
| 7.53 | Choose what starts an edit: one click, two clicks, or typing | Editing | AG Grid, Glide, Tabulator, Ext JS | None | Small |
| 7.54 | More languages: rivals ship 20 to 50 | Accessibility and touch | AG Grid, MUI X, Mantine, Ext JS, Tabulator | Part: English, German, French and Spanish | Medium, 5.7 |
| 7.55 | Replace the icons | Theming | AG Grid, MUI X, Mantine, Simple Table | None | Small |
| 7.56 | Set how many extra rows and columns are drawn, or draw all | Performance | AG Grid, MUI X, LyteNyte, RevoGrid | None | Small |
| 7.57 | Users resize rows by dragging | Rows | AG Grid\*, RevoGrid, SVAR, Tabulator | None | Small |
| 7.58 | Large text, slider, stepper, colour, time and masked editors | Editing | AG Grid, Tabulator, RevoGrid\*, SVAR, Glide | None | Medium |
| 7.59 | Choose what select-all covers | Selection and clipboard | AG Grid, MUI X\*, Mantine, TanStack | Part: every page | Small |
| 7.60 | Select rows or columns from row numbers and the corner | Selection and clipboard | Ext JS, AG Grid\*, Glide, Tabulator | None | Small |
| 7.61 | Grouped column headers in exports | Export and import | AG Grid, RevoGrid\*, MUI X, Tabulator | None | Small |
| 7.62 | Change values, skip rows and add text in exports | Export and import | AG Grid, Ext JS, MUI X\*, Tabulator, Simple Table | None | Medium |
| 7.63 | Choose what the toolbar and status bar hold | Menus and panels | AG Grid\*, MUI X, Mantine, Simple Table | Part: `toolbarExtras` | Small |
| 7.64 | Custom tooltips, with delays, and only when text is cut off | Menus and panels | AG Grid, SVAR, Tabulator, RevoGrid\*, Ext JS | Part: the browser's own | Medium |
| 7.65 | Scroll to a pixel, read the position and restore it | Developer experience | SVAR, RevoGrid, MUI X\*, Glide | Part: by row and cell | Small |
| 7.66 | Skills for coding assistants | AI | AG Grid, LyteNyte, RevoGrid\*, SVAR | None | Small |
| 7.67 | Select a group or tree parent with its children | Selection and clipboard | AG Grid\*, MUI X\*, TanStack, LyteNyte, Simple Table | None | Medium |
| 7.68 | Fill left, right and up, double-click to fill, and your own fill rules | Selection and clipboard | AG Grid\*, Glide, Ext JS, MUI X\* | Part: drag, and Ctrl + D | Small |
| 7.69 | Group by a calculated value, or by year, quarter and month | Grouping and trees | AG Grid\*, MUI X\*, TanStack, Tabulator, Ext JS | Part: a `valueGetter` column | Medium |
| 7.70 | Draw group rows yourself, in one column or several | Grouping and trees | AG Grid\*, MUI X\*, Ext JS, LyteNyte\*, Tabulator | None | Medium |
| 7.71 | Columns that show only while their group is open, or only while it is closed | Columns | AG Grid, Simple Table, LyteNyte | Part: a closed group keeps its first column | Small |
| 7.72 | Autosize options: skip headers, ignore outliers, measure by a callback | Columns | AG Grid, MUI X, LyteNyte | None | Small |
| 7.73 | Striped rows and grid line switches | Rows | MUI X, Simple Table, Ext JS | None | Small |
| 7.74 | Search options: any word, quoted phrases, exclusions and chosen columns | Filtering | MUI X, Simple Table, AG Grid | Part: every word must match | Small |
| 7.75 | Choose where Enter and Tab go, and what clicking away does | Editing | AG Grid, Tabulator, react-data-grid | None | Small |
| 7.76 | Median, standard deviation, variance, range and unique values as totals | Grouping and trees | Mantine, TanStack, Ext JS | Part: write your own | Small |
| 7.77 | Events before and after an export | Export and import | AG Grid, Ext JS, RevoGrid | Part: the custom element, afterwards | Small |
| 7.78 | Print from the browser | Export and import | MUI X, SVAR, Tabulator, AG Grid | None | Medium |
| 7.79 | Change or switch off keyboard shortcuts | Accessibility and touch | Glide, Tabulator, SVAR, LyteNyte | None | Medium |
| 7.80 | Decide where the keyboard moves, with a key callback | Accessibility and touch | AG Grid, react-data-grid, MUI X, Glide | None | Medium |
| 7.81 | Events that can stop an action before it happens | Developer experience | RevoGrid, SVAR, Ext JS, MUI X | None | Medium |
| 7.82 | Extend the grid with plugins | Developer experience | RevoGrid, TanStack, Tabulator, LyteNyte | Part: `PluginManager`, not wired to the React grid | Medium |
| 7.83 | Your own data passed to every callback, and notes on columns | Developer experience | AG Grid, TanStack, Mantine | None | Small |
| 7.84 | Angular package | Frameworks | AG Grid, RevoGrid, Simple Table, TanStack | Part: a guide | Medium, 5.1 |
| 7.85 | Pin by dragging to an edge, unpin by dragging away, and hide by dragging out | Columns | AG Grid\*, Ext JS, LyteNyte | None | Small |
| 7.86 | Users pin rows, and selected rows stay pinned | Rows | AG Grid\*, Mantine, TanStack | Part: pinned rows are set in code | Small |
| 7.87 | Range slider, date range, autocomplete and checkbox filters | Filtering | Mantine, RevoGrid\*, Tabulator | None | Small |
| 7.88 | An operator picker on floating filters | Filtering | Ext JS, MUI X\*, Mantine | Part: typed, as `>100` | Small |
| 7.89 | Edit a record in a form or dialog | Editing | Ext JS, Mantine, RevoGrid\*, SVAR | Part: only in Kanban, Gantt and calendar | Medium |
| 7.90 | Flash chosen cells from code, with a duration | Charts and cell visuals | AG Grid, Glide, RevoGrid\* | Part: when a number changes | Small |
| 7.91 | Detail rows that size to their content, open one at a time and can be controlled | Rows | AG Grid\*, MUI X\*, LyteNyte, Ext JS | Part: one fixed height, set once | Medium |
| 7.92 | Users choose the total for each column | Grouping and trees | MUI X\*, Ext JS, AG Grid\* | None | Small |
| 7.93 | Sort the result, and change the columns it makes | Pivot tables | AG Grid\*, Ext JS, LyteNyte\* | None | Small |
| 7.94 | Custom totals from the server, and a grand total | Server data | AG Grid\*, Ext JS, LyteNyte\* | Part: five functions | Small |
| 7.95 | A panel to drag fields into rows, columns and values | Pivot tables | AG Grid\*, Ext JS, MUI X\*, RevoGrid\*, Simple Table | None | Large, 4.16 |
| 7.96 | Headers that wrap, grow, run vertically or span several cells | Columns | AG Grid, SVAR | None | Small |
| 7.97 | A header component that can place the sort, filter and menu controls itself | Columns | AG Grid, Simple Table | Part: `headerRenderer` replaces the label only | Small, 4.18 |
| 7.98 | Reset columns to their definitions, and apply part of a saved layout | Columns | AG Grid, Simple Table | Part: `restoreState` | Small |
| 7.99 | Full-width rows with their own renderer | Rows | AG Grid, LyteNyte | None | Small |
| 7.100 | Density setting for users | Rows | MUI X, Mantine | None | Small |
| 7.101 | Filter settings: match rules, allowed characters, date limits, Apply and Reset buttons | Filtering | AG Grid, MUI X | Part: case matching | Small |
| 7.102 | Relative dates, such as today, last week or this quarter | Filtering | AG Grid, RevoGrid | None | Small |
| 7.103 | A callback that adds your own filter | Filtering | AG Grid, SVAR | Part: a pipeline hook | Small |
| 7.104 | Start and stop edits, and see what is being edited, from code | Editing | AG Grid, MUI X | Part: `startEditing` | Small |
| 7.105 | Limits, steps and decimal places for number editing | Editing | AG Grid, Tabulator | None | Small |
| 7.106 | Work under a strict content security policy, and in CSS layers | Theming | AG Grid, MUI X | None | Small |
| 7.107 | Save the layout to browser storage | Developer experience | Ext JS, Tabulator | Part: `serializeState` | Small |
| 7.108 | Test ids and test helpers | Developer experience | AG Grid, react-data-grid | None | Small |
| 7.109 | Collect fast updates and apply them together | Performance | AG Grid, MUI X | Part: `batch` and `applyTransaction` | Small |
| 7.110 | Mark unsaved cells, and save or revert them all | Editing | Ext JS, AG Grid\* | Part: waiting states for server edits | Small |
| 7.111 | Select-all that covers rows not loaded yet | Selection and clipboard | AG Grid\*, MUI X, Ext JS | None | Medium |
| 7.112 | Copy selected rows | Selection and clipboard | AG Grid\*, MUI X | None | Small |
| 7.113 | Open the records behind a pivot cell | Pivot tables | Ext JS, RevoGrid\* | None | Small |
| 7.114 | An MCP server for coding assistants | AI | AG Grid, RevoGrid\*, SVAR | None | Medium |
| 7.115 | Drag rows into another group or tree parent | Rows | AG Grid\*, MUI X\*, Ext JS | None | Medium |
| 7.116 | A switch between pivot and normal view | Pivot tables | AG Grid\*, MUI X\* | Part: `setPivot` | Small |
| 7.117 | Subtotals for rows and columns, placed where you like | Pivot tables | Ext JS, AG Grid\*, RevoGrid\* | Part: row and grand totals | Medium |
| 7.118 | Cache lifetime, a custom cache, and settings for each level | Server data | MUI X\*, AG Grid\* | Part: block size and count | Small |
| 7.119 | Colour references in a formula, and outline their cells | Spreadsheet and formulas | AG Grid\*, MUI X\*, RevoGrid\* | None | Medium |
| 7.120 | More chart types, such as stacked, donut, bubble, histogram, radar, waterfall and tree map | Charts and cell visuals | AG Grid\*, RevoGrid\*, MUI X\*, Ext JS | Part: five types | Large |
| 7.121 | Column types inferred from the data, and your own types | Columns | AG Grid, RevoGrid | None | Medium |
| 7.122 | A draft row or dialog for new records, checked before it is added | Rows | Mantine, MUI X | None | Medium |
| 7.123 | Counts, minimums and maximums beside filter values | Filtering | Mantine, TanStack | None | Medium |
| 7.124 | Ignore accents when filtering | Filtering | MUI X | None | Small |
| 7.125 | Edits that only ask your app to change the data | Editing | AG Grid | None | Small |
| 7.126 | Drop-down options that depend on the row | Editing | MUI X | None | Small |
| 7.127 | Start editing with Chinese, Japanese or Korean input | Editing | MUI X | None | Small |
| 7.128 | Full screen | Menus and panels | Mantine | None | Small |
| 7.129 | Announce edits, selection and errors | Accessibility and touch | Ext JS | Part: sorting and filters | Small |
| 7.130 | Replace any part of the grid with your own component | Developer experience | MUI X, Mantine, react-data-grid | Part: cells, editors and headers | Large |
| 7.131 | Multi-value columns drawn as tags | Columns | MUI X\*, Glide | None | Medium |
| 7.132 | Link, image, button, avatar, masked text, Markdown and array cells | Columns | Glide, RevoGrid\* | None | Medium |
| 7.133 | Reorder rows from the keyboard, and lock chosen rows | Rows | MUI X\* | Part: `engine.moveRow` | Small |
| 7.134 | Value lists fetched from a server, with your own order and labels | Filtering | AG Grid\*, Mantine | Part: `options` | Medium |
| 7.135 | Type once into a whole range with Ctrl + Enter | Editing | AG Grid\* | None | Small |
| 7.136 | Show totals as a percentage of the whole, or of the parent | Grouping and trees | AG Grid\*, Ext JS | None | Medium |
| 7.137 | Open and close row and column groups | Pivot tables | Ext JS, AG Grid\* | None | Medium |
| 7.138 | Filter by label, by value, or to the top N | Pivot tables | Ext JS, LyteNyte\* | Part: the normal filters | Medium |
| 7.139 | Keep showing the old rows while new ones load | Server data | MUI X\* | None | Small |
| 7.140 | A callback for load errors | Server data | MUI X\* | Part: a message with Retry | Small |
| 7.141 | Merge and unmerge cells by hand | Spreadsheet and formulas | RevoGrid\*, TanStack | Part: core only, with no interface | Medium |
| 7.142 | Frozen columns and column outlines in Excel | Export and import | AG Grid\* | Part: frozen header and row outline | Small |
| 7.143 | A filters panel | Filtering | AG Grid\*, MUI X\* | None | Medium, 4.16 |
| 7.144 | Suggest functions and arguments while a formula is typed | Spreadsheet and formulas | AG Grid\*, MUI X\* | None | Medium |
| 7.145 | Click or drag over cells to put them in a formula | Spreadsheet and formulas | AG Grid\*, MUI X\* | None | Medium |
| 7.146 | Notes on cells | Spreadsheet and formulas | AG Grid\*, LyteNyte\* | None | Medium |
| 7.147 | Merged cells, hyperlinks and images in Excel | Export and import | AG Grid\*, RevoGrid\* | None | Medium |
| 7.148 | Charts over time, and download as a picture | Charts and cell visuals | AG Grid\*, RevoGrid\* | None | Medium |
| 7.149 | Users add calculated columns from an expression | Columns | AG Grid\*, MUI X\*, LyteNyte\* | None | Large |
| 7.150 | Server-side tree data | Server data | AG Grid\*, MUI X\*, LyteNyte\* | None | Large |
| 7.151 | Wait for a server check before saving | Editing | MUI X | Part: sync rolls back afterwards | Medium |
| 7.152 | Reach buttons inside cells by keyboard | Accessibility and touch | Ext JS | None | Medium |
| 7.153 | A published accessibility report | Accessibility and touch | AG Grid | None | Medium, 2.2 |
| 7.154 | Change tree, detail, server and combined filter settings after mount | Developer experience | LyteNyte | Part: first value only | Medium |
| 7.155 | Warnings for wrong settings while developing | Developer experience | AG Grid | Part: row keys and filters | Medium |
| 7.156 | A filter builder with nested groups | Filtering | AG Grid\*, SVAR | Part: in the engine only | Large, 4.19 |
| 7.157 | Hold edits until they are saved together | Editing | AG Grid\* | Part: waiting states for server edits | Medium, 4.17 |
| 7.158 | Export every row from the server | Server data | MUI X\* | Part: loaded rows only | Medium |
| 7.159 | Named ranges | Spreadsheet and formulas | RevoGrid\* | None | Medium |
| 7.160 | Conditional formatting rules that users set | Spreadsheet and formulas | RevoGrid\* | Part: `cellStyle` in code | Medium |
| 7.161 | A columns panel with group, value and pivot areas, and drag to reorder | Menus and panels | AG Grid\*, Simple Table | Part: a show and hide list | Large, 4.16 |
| 7.162 | A description of the grid's state for a model to fill in | AI | AG Grid\* | Part: columns and rows | Medium |
| 7.163 | A side bar with panels, including your own | Menus and panels | AG Grid\*, MUI X\* | None | Large, 4.16 |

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
