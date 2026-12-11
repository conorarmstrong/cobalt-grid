# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set. What it lacks is a published package, a production track record and proof that it works in real browsers. Those come first. The largest new feature area is live data: a grid that stays in step with a server and with other browsers. That is Phase 3.

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 1.1.1 tagged. Not on npm. |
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
| Not started | 1.1, which is the owner's to do. 1.2 is settled: the first publish will be 1.1.1 or later. All of Phase 6: recommendations are in [docs/DECISIONS.md](docs/DECISIONS.md). 4.16 onwards. |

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
| 4.25 | Say when data is left out | Cells skipped by a paste, text typed into a number column, short CSV or XLSX rows, and exports cut at Excel's limits all pass without a word. | Paste and import report what they left out, and the grid shows it. |
| 4.26 | Language everywhere | `locale` covers cells. The status bar, charts, calendar, group and pivot labels, and natural-language queries still mix browser locale and English. Sorting has no locale option. | One `locale` drives all of them, and every fixed string goes through `localeText`. |
| 4.27 | Percent entry | Typing `12.5` in a percent column stores 1250%. Only `12.5%` stores what most people mean. | A bare number is read as a percentage, as Excel does, in cells and filters. |
| 4.28 | Slow patterns | A regular expression filter can freeze the page on a hostile pattern, and a saved view can carry one. | Patterns are limited, and restored state is checked. |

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

## Not planned

- A paid tier or a licence key. Every feature stays MIT.
- Runtime dependencies in `@cobalt-grid/core`.
- A hosted backend or sync service. The project ships a protocol and example servers that you run yourself.
- CommonJS builds, unless item 1.4 shows a real consumer that needs them.
