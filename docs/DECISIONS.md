# Decisions: proposals for Phase 6

> **Status: proposals only.** Each section below recommends an answer to one open question in ROADMAP.md, Phase 6. None of them is decided. The project owner decides each one. When a decision is made, mark it here as accepted or rejected, with the date, and update the roadmap.

Every number on this page was measured on 10 December 2026, before the second round of roadmap work merged. The code has grown since, so run `npm run size` for current figures. Sizes come from `npm run size`, which bundles with esbuild, minifies and treats React as external. The extra breakdowns used the same esbuild settings on a single import. 1 kB is 1,000 bytes, as in the README.

## The facts the proposals rest on

| Measure | Minified | Gzipped |
| --- | ---: | ---: |
| `@cobalt-grid/core`, whole | 168.1 kB | 56.7 kB |
| `@cobalt-grid/react` with core | 240.4 kB | 79.6 kB |
| `@cobalt-grid/web-components` with core, same as `dist/cobalt-grid.bundle.js` | 136.7 kB | 45.0 kB |
| Budgets in `scripts/size-budget.json`: core / react / web-components | 173.5 / 245.0 / 140.4 kB | 58.3 / 80.5 / 46.0 kB |
| React package's own code, core external | 103.8 kB | 34.7 kB |
| `CobaltGrid` alone, core external, with its chart and sparkline | 86.9 kB | 29.5 kB |
| `MultiViews`: Kanban, Gantt, calendar | 16.7 kB | 5.5 kB |
| Custom element's own code, core external | 12.8 kB | 4.3 kB |
| `@cobalt-grid/sync`, which bundles no core code at runtime | 31.5 kB | 10.0 kB |
| React stylesheet `cobalt-grid.css`, minified | 25.2 kB | 5.6 kB |

| Core subset, bundled from the root entry | Minified | Gzipped |
| --- | ---: | ---: |
| `GridEngine`, enterprise hook, cell helpers | 49.5 kB | 16.0 kB |
| The same plus `FormulaEngine` | 103.1 kB | 33.0 kB |
| Everything the custom element imports | 124.3 kB | 41.2 kB |
| `FormulaEngine` alone | 53.4 kB | 17.2 kB |
| `exportToXlsxBytes` alone | 56.7 kB | 19.4 kB |
| AI helpers: `generateAISchema`, `AIPromptActionRegistry`, `applyNaturalLanguageQuery` | 14.1 kB | 5.3 kB |

| Renderer source | Lines |
| --- | ---: |
| `packages/react/src/components/CobaltGrid.tsx` | 1,824. One component function runs from line 159 to line 1,719. |
| `components/grid/`: GridRow, Menus, Header, headerFocus, layout, locale, icons | 2,435 |
| `hooks/useCobaltGrid.ts` | 436 |
| `packages/web-components/src/index.ts` | 648. One class that rebuilds a `<table>` of up to 500 rows on every change. |
| React tests | About 225 `it` blocks. 140 are in `cobalt-grid.interaction.test.tsx`, which drives the real DOM. |
| Custom element tests | 16 `it` blocks. None of the 54 Playwright tests touch the element. |

Two findings shape several answers:

1. **Tree shaking already works well.** `sideEffects: false` lets a bundler drop whatever a consumer does not import. The renderers are the heavy part, not core: both import `FormulaEngine` and the XLSX writer statically, so every grid pays for them.
2. **Most of the interaction logic lives in React.** Keyboard handling (lines 989 to 1,174), clipboard, editing, the fill handle, formula evaluation, history, audit and validation sit in `CobaltGrid.tsx` and `useCobaltGrid.ts`. None of it needs React. Selection, the active cell and the editing cell already live in `GridState` in core.

---

## 6.1 How should the two renderers converge?

**Decision:** pick the way the React grid and `<cobalt-grid>` come to share one implementation, or decide that they will not.

### Options and their real costs

| Option | What it costs here |
| --- | --- |
| **A. Extract a framework-free DOM renderer** | You port or move about 4,700 lines: `CobaltGrid.tsx`, `components/grid/*` and `useCobaltGrid.ts`. That means about 5,000 to 6,500 new lines plus tests, roughly 10 to 14 weeks for one experienced maintainer. The custom element grows from 137 kB to about 250 to 270 kB minified. React stays about the same size or grows 5 to 15 percent. Custom React cell renderers need a bridge, and that bridge is the main risk. |
| **B. Wrap the React grid inside the custom element** | Measured: React grid plus React 19.3.1 and react-dom comes to **450 kB minified, 143 kB gzipped**. That is 3.3 times today's element. A React app that uses the element loads React twice. Menus portal to `document.body`, so they escape the Shadow DOM and lose its styles. `renderCell` returns a `ReactNode`, so Vue and Angular users cannot use their own components. Each element release is tied to the React version bundled inside it. |
| **C. Keep two renderers** | No work up front, but you pay for every feature twice, forever. The element lacks virtualisation, the column menu, set filters, a pager, keyboard navigation, range selection, undo and two themes. Phase 3 items 3.6 to 3.9 would each need two implementations. Item 5.1, the Vue and Angular wrappers, depends on 4.4 and would wrap the weaker grid. The feature matrix already lists this as gap 9. |

### Recommendation: A, starting with a shared controller

Choose A. It is the only option that stops the drift. B is too heavy for the users it is meant to serve, and C doubles the cost of all of Phase 3 and Phase 4.

Do it in an order where the first step pays back at once. Move the interaction logic into a framework-free controller in core **before** items 3.6 to 3.9 start. Selection that follows the row, pending states, conflict handling and deferred reordering all live in that logic. Built in the controller, they land once for both renderers. Built in `CobaltGrid.tsx`, they would have to be written again later.

### Module boundaries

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
  layout.ts              moved as is from react/components/grid/layout.ts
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
  locale.ts, locales/    moved from react
  styles/cobalt-grid.css moved from react
```

Extension contract in `@cobalt-grid/dom`:

- `renderCell(params)` returns a string, a `Node` or `null`.
- An optional pair, `mountCell(el, params)` and `unmountCell(el)`, lets a framework own a cell's content. Each wrapper uses it for its own components.
- An `overlayRoot` option says where popovers go. It defaults to `document.body`, and the element passes its shadow root. That fixes the theme problem the architecture page describes for portals.
- `GridView.update(options)` takes the full option object and changes only what differs. Both wrappers call it.

### What each package keeps

| Package | Keeps |
| --- | --- |
| `@cobalt-grid/react` | `<CobaltGrid>` as a wrapper that mounts a `GridView` in `useLayoutEffect` and maps props to `update`. `useCobaltGrid`, now a thin hook over the controller. A cell bridge that renders `renderCell` and `renderDetailRow` results through portals into cells mounted with `mountCell`. `toolbarExtras`. `IntegratedChart`, the `Sparkline` component, `MultiViews`. The `./styles.css` and `./locales/*` exports, re-exported from `@cobalt-grid/dom` so import paths do not change. |
| `@cobalt-grid/web-components` | Attributes, properties and events. HTML table and inline JSON hydration. `src` loading. The shadow root, styled with `adoptedStyleSheets`. All seven themes, because the stylesheet is shared. |

### Migration order, shipping at every step

Each step is a minor release of every package. Public props, attributes and events do not change.

| Step | Work | What ships | Safety net |
| --- | --- | --- | --- |
| 0 | Make the interaction tests and the Playwright suite renderer-neutral. The harness in `cobalt-grid.interaction.test.tsx` already drives the DOM. Give it a second mount function for the element and mark the gaps as expected failures. | Nothing visible. A parity score. | The suite itself |
| 1 | Create `@cobalt-grid/dom` with the moved pure modules: layout, locale, locale packs, CSS. React imports from it. Add the package to `release.yml`, `size.mjs`, `size-budget.json` and `check-packages.mjs`. | Five packages. React unchanged in behaviour. | Existing React tests |
| 2 | Extract `GridController` into core. React uses it. The element uses it with its current table. | The element gains undo and redo, clipboard, validation and audit. | React tests stay green. The element's expected failures go down. |
| 3 | Build `viewport.ts`, `row-pool.ts`, `cells.ts`, `events.ts` and `a11y.ts`. Only the element switches to them. | The element gains virtualisation, scroll scaling, keyboard navigation and range selection. | Element parity tests. Playwright virtualisation spec run against the element. |
| 4 | Build `header.ts`, `editors.ts`, `menus.ts` and `chrome.ts`. The element adopts them. | Item 4.4 is done. The element reaches parity. | Full parity suite on the element |
| 5 | React gets an internal opt-in, for example `unstable_domRenderer`. Run both suites both ways. Compare with the browser benchmark from item 2.4. | React users can try the new path. | Frame times within 10 percent of the old path |
| 6 | Make it the React default. Keep the old path for one minor as a fallback. | One renderer by default | Same |
| 7 | Delete `GridRow.tsx`, `Header.tsx`, `Menus.tsx` and most of `CobaltGrid.tsx`. | One renderer | Same |

The element goes first because it has few users and few tests that can break. React switches only once the new path has proved itself there. Any change to visible behaviour at step 6 is a breaking change and moves the switch to 2.0. The likeliest one is the stale `renderCell` limit in ARCHITECTURE.md, which the bridge would change.

### Size and effort estimate

| Package | Today, min / gzip | After step 7, estimate |
| --- | --- | --- |
| web-components | 136.7 / 45.0 kB | 250 to 270 / 80 to 90 kB |
| react | 240.4 / 79.6 kB | 250 to 275 / 83 to 90 kB |
| dom, with core | does not exist | 215 to 240 / 72 to 80 kB |

How the estimate is built: the React renderer is about 79 kB minified. That is `CobaltGrid` at 86.9 kB, less the chart and the sparkline. A DOM renderer with the same features is assumed to be 80 to 100 kB. The element would also take the part of core that React uses, about 137 kB, plus the 25 kB stylesheet as a string. Lazy loading of formulas and export, covered under 6.2, would take about 70 kB minified off grids that use neither.

| Steps | Effort for one maintainer |
| --- | --- |
| 0 to 2 | 2 to 3 weeks |
| 3 | 3 to 4 weeks |
| 4 | 3 to 4 weeks |
| 5 to 7 | 2 to 3 weeks |
| **Total** | **10 to 14 weeks** |

The biggest unknowns are the React cell bridge and scroll performance with many portal cells. Step 5 measures both before anything is committed.

### What would change my mind

- **Few non-React users.** If issues and npm downloads after 1.1 show almost no demand for the element, choose C. Freeze the element as a documented "lite" grid and still do step 2, because the controller pays for itself in Phase 3.
- **A slow bridge.** If step 5 shows the React bridge costs more than 10 percent in frame time, keep React on its own body renderer. Share only the controller, header, menus and chrome.

### First step

Do step 0: add a mount function for the element to the interaction test harness and record how many of the 140 tests it passes today. Do not start before item 1.1 has published the packages and item 2.4 has given a browser baseline.

---

## 6.2 Should `core` be split into entry points?

**Decision:** keep one entry point for `@cobalt-grid/core`, or add subpath imports such as `/formulas`, `/io` and `/ai`.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **Split for size** | Adds entries to `exports` in `packages/core/package.json` and checks to `check-packages.mjs` and attw, plus more surface to document. It saves bundler users almost nothing: a consumer who imports only `GridEngine` already gets 49.5 kB, not 168 kB. |
| **Keep one entry** | No work. The real waste stays: both renderers import `FormulaEngine`, 53.4 kB, and the XLSX writer, about 20 kB more, statically. The CDN bundle of the element cannot be tree-shaken by anyone. |
| **Subpaths as an internal means to lazy loading** | A renderer can only load formulas or export on demand if there is an entry that holds just that code. `import('@cobalt-grid/core')` pulls in the whole graph, and esbuild does not tree-shake dynamic imports. This needs `/formulas` and `/io` subpaths, with the root still re-exporting everything. |

### Recommendation: no split for size; add two subpaths only for lazy loading

Do not split core for end users. The measurements show tree shaking already does the job. Item 1.8 asked whether a split was worth it, and the answer is no.

Do add `@cobalt-grid/core/formulas` and `@cobalt-grid/core/io` when, and only when, the renderers start loading formulas and export lazily. Keep the root export complete so nothing breaks. Tie this to step 3 or 4 of 6.1, where the element's size would otherwise double. Leave the AI helpers at the root. They are 14.1 kB and tree-shaken already.

While you are there, move `exportToPdfBytes` and the natural-language parser out of `views-and-plugins.ts`. Today that file holds the PDF writer, plugins, transpose and the parser, which makes any entry boundary drawn around it hard to read.

### What would change my mind

- A real consumer whose bundler fails to tree-shake core.
- A Node user who needs the importers without the rest of core loaded at start-up.

### First step

Run an experiment in the element only. Load `FormulaEngine` the first time a value starting with `=` appears, and load the exporters on the first export click. Use esbuild `splitting: true` in `scripts/build-bundle.mjs`. Report the size change from `npm run size` and decide from that.

---

## 6.3 What is the support policy?

**Status: decided.** The proposed policy below was adopted. The written policy is in [SUPPORT.md](SUPPORT.md). The floors in `engines` and the React peer range were raised to match, and CI now tests Node 22, 24 and 26 and a React 18 job.

**Decision:** state which React, Node, browser and TypeScript versions are supported, and for how long a major version gets fixes.

### Where things stand

- The React peer range is `>=18.0.0`, which claims every future React. Only React 19 is installed and tested.
- `engines` says Node `>=20.0.0` in every package and in `examples/server-node`. CI tests Node 20 and 22. Node 20 reached end of life on 30 April 2026.
- Playwright tests the latest Chromium, Firefox and WebKit. The build targets ES2022. XLSX import needs `DecompressionStream`.
- SECURITY.md says security fixes go into the latest release only.

Nothing has been published yet, so the floors can still be raised without a major version. **Settle this before item 1.1.**

### Proposed policy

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

One pull request before 1.1 that does five things:

1. Set `engines` to `>=22` in all packages and in `examples/server-node`.
2. Change the CI matrix in `.github/workflows/ci.yml` to 22, 24 and 26.
3. Set the React peer range to `^18.0.0 || ^19.0.0`.
4. Add a CI job that installs React 18 and runs the React tests.
5. Put the table in SECURITY.md under "Supported versions" and link it from the README.

---

## 6.4 How far should the AI features go?

**Decision:** deepen the built-in AI helpers, or keep them as small hooks the user drives with their own model.

### What exists

- `generateAISchema` and `AIPromptActionRegistry` are in `ai-and-formatting.ts`.
- `applyNaturalLanguageQuery` is about 680 lines of English-only rules in `views-and-plugins.ts`. Its public result, `NLQueryAction`, carries only a type and a summary. The structured operations live in a private `NLOp` type.
- `AuditGovernanceManager`, 2.1 kB, is always in the React bundle through `useCobaltGrid`. The rest is 14.1 kB and tree-shaken when unused.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **Deepen**: richer parser, built-in model calls | Model calls mean a provider SDK or a hand-written HTTP client in core. That breaks "no runtime dependencies in core". It also drifts towards a hosted service, which is under "Not planned". Growing the rule parser means more languages and more phrasings, a maintenance sink with no end. |
| **Keep as hooks** | Close to no work. But today a user's model cannot drive the grid in a typed way, because the command shape is private. |
| **Remove** | Saves 14 kB that unused code already does not cost. Loses a feature the README and a demo advertise. |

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

**Decision:** decide what the protocol, the docs and the examples lead with: keys generated in the browser, or temporary keys swapped for server keys.

### Where things stand

The protocol already says client keys are the default (PROTOCOL.md, "Row key"). The sync client already generates `crypto.randomUUID()` keys. It uses `tmp:` keys only when `tableInfo.keyMode` is `"server"`. But the examples do not lead with client keys: the `orders` table in `examples/server-node/src/tables.js` uses `keyMode: "both"`, and so does the conformance fixture in both servers.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **Client keys, UUIDs** | The database needs a UUID or text key column, which takes more index space than an integer. Nothing else: no swap, and the simplest code path in the client. |
| **Temporary keys** | Fits auto-increment schemas unchanged. But it needs `engine.replaceRowId` (item 3.4, done), edits queued behind a pending add have to follow the new key, temporary keys cannot cross mutations, and there are more ways to fail and more to test. |

### Recommendation: client keys

Lead with client UUID keys. They are already the protocol default and the client's natural path. Present temporary keys as the route for databases that must assign their own integer keys.

### What would change my mind

- Evidence that most target users have integer keys they cannot change and cannot add a UUID column beside. Even then the default should stay. Only the order in the docs would change.

### First step

Set `orders` in `examples/server-node/src/tables.js` to `keyMode: "client"`. Add a second small table on `"server"` to show the swap. Leave the conformance fixture on `"both"`, because the kit tests both paths. Say "client keys first" in Getting started and in the sync README.

---

## 6.6 Is offline editing in scope?

**Decision:** say whether long offline editing, with merging and no server to decide, is part of this project.

### Where things stand

- The sync client handles short outages. It goes `offline`, keeps its queue in memory, retries with backoff, resends with the same mutation id, and resyncs.
- The server must keep at least 1,000 change events. A client further behind gets a `reset`.
- A page reload loses the queue.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **Out of scope** | None now. Users who need it build their own layer or use another tool. |
| **Short offline: persist the queue** | A pluggable storage adapter for the pending queue, the client id and the next mutation id, so edits survive a reload. It fits protocol version 1, because idempotency is keyed on client id plus mutation id. Edits replayed after a long gap meet version conflicts, so it needs the conflict UI from items 3.7 and 3.8 first. |
| **Long offline with a CRDT** | A new data model, tombstones, merge rules per column type, and a different protocol. It contradicts "the server is the authority" and per-field version checks. It would take months and needs its own package. |

### Recommendation: long offline is out of scope

Put long offline editing under "Not planned", with the reason: it needs a different authority model. Keep short offline as a possible later item, after 3.7 and 3.8.

### What would change my mind

- A concrete adopter with a field or mobile use case, willing to help test it. That would justify a separate package, not changes to core or to protocol version 1.

### First step

Add the line to "Not planned" in ROADMAP.md. Add a roadmap item for persisting the queue, marked as depending on 3.7 and 3.8.

---

## 6.7 Who filters pushed changes in server-side mode?

**Decision:** in the server-side row model, either the server tracks each browser's query and pushes only what matters, or it broadcasts every change and browsers mark blocks stale.

### Where things stand

Broadcast is already written down and built. PROTOCOL.md, under "Applying a change on the client", sets the rules for marking blocks stale. The sync client follows them in `blocks` mode. Item 3.10, the engine side, is not started: the engine cannot patch one cached row, so updates show only when blocks next refresh.

### Options and their real costs

| Option | Cost |
| --- | --- |
| **Broadcast, browsers mark stale** | Simple servers: the PHP server works with plain polling and no long-lived process. The costs: every client receives every change, and every add or remove marks the loaded blocks stale. So each insert can trigger a refetch of the visible blocks in every open browser. Under a high insert rate this multiplies read load. |
| **Server tracks interest** | The server stores each client's sort, filter and search, tests every change against every query, and works out how positions shift. That needs per-client state, which the HTTP polling binding and the PHP server do not hold. It also adds a lot to the conformance kit. |

### Recommendation: broadcast stays the only mode in version 1

Keep broadcast. It is built, tested and matches the goal that any host can serve the protocol. Deal with the refetch storm inside the client, not the protocol:

- finish item 3.10;
- merge stale marks over a short window, for example 250 ms, before refetching.

Reserve server-side interest as a later optional feature, for example a `features.filteredChanges` flag, added without breaking version 1.

### What would change my mind

- A load test showing that refetches from many clients, with frequent inserts, swamp a reasonable server even after merging.

### First step

Finish item 3.10 in `GridEngine`: patch loaded rows in place, refetch stale blocks when they are in view, and keep the scroll position. Then add a load script to `examples/server-node` that runs many simulated clients against a steady insert rate and reports block reads per second.

---

## Suggested order

| When | Decisions |
| --- | --- |
| Before item 1.1, the first publish | 6.3, which raises the floors while that is still free. 6.5, which only changes examples and docs. |
| Now, by writing them down | 6.6 and 6.7 confirm what the code already does. 6.2 needs no work yet. |
| Small next item | 6.4: export `GridCommand` and `applyGridCommands`. |
| After 1.1 and 2.4, before 3.6 | 6.1, steps 0 to 2. The controller must exist before 3.6 to 3.9 are built. |
