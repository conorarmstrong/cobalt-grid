# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set. What it lacks is a published package and a production track record. Those come first.

Finished items are removed from this page. Item numbers are kept, so gaps in the numbering are items that are done. What was built is in [CHANGELOG.md](CHANGELOG.md).

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 2.0.0. Not on npm. |
| Tests | About 7,000 unit and component tests in jsdom, run in three time zones in CI, 876 Playwright tests across three browsers (843 passed and 33 skipped in the last run), 119 protocol conformance checks and the reference servers' own tests. |
| CI | Lint, build, size budget, typecheck, coverage, benchmarks, package checks, and consumer smoke tests for Vite and Next.js. A release workflow runs on each tag. It builds and tests, and publishes nothing until an npm token is set. |
| Packages | Thirteen, ESM only: core, dom, react, web-components, vue, svelte, solid, preact, lit, angular, sync, codemod and mcp. The custom element also ships as one bundled file. |
| Renderers | One shared renderer, `@cobalt-grid/dom`, draws the body and header of the React grid, the custom element and the wrappers. The element lacks some React features, listed in [Not in the element](docs/API.md#not-in-the-element). |
| Live data | Protocol version 1, the `@cobalt-grid/sync` client, and Node and PHP reference servers. New and not used in production. |
| Demo site | 22 demos. Pages deploys on push to `main`. |

None of the finished work has had a human review yet.

## Phase 1: Ship it

Goal: a stranger can install the grid, trust the build and report a bug.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 1.1 | Publish the packages to npm | Nobody can adopt a grid they must clone. This blocks everything else. It is the owner's to do. The first publish will be 1.6.0 or later. The API was settled for it in 1.6.0. | `npm install @cobalt-grid/react` works. The "not on npm yet" notes are gone from the README, the package READMEs and Getting started. |

## Phase 2: Prove it

Goal: the claims in the README are backed by tests that run in real browsers.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 2.2 | Manual screen reader pass | axe runs against every demo. Nobody has checked the grid with a real screen reader. The markup changed in 2.0.0, so the pass matters more. | One manual pass with VoiceOver and NVDA is written up in `docs/KEYBOARD.md`. |

## Phase 5: Grow adoption

Goal: make the grid easy to find, evaluate and switch to.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 5.2 | Editable examples | Each demo has a StackBlitz link, but the links work only after the first npm release. | The links open working examples. Depends on 1.1. |
| 5.7 | Check the locale packs | Fifteen language packs ship. None has been checked by a native speaker. 1.7.0 added machine translations for every string that was still English, so more text is unchecked. | Each pack is reviewed by a native speaker, or marked as unchecked in its file. |

## Phase 6: Decisions to make

These are open design questions. Each needs a short written decision before work starts. Recommendations are in [docs/DECISIONS.md](docs/DECISIONS.md). Decisions 6.1 and 6.3 are made.

| # | Question | Options |
| --- | --- | --- |
| 6.2 | Should `core` be split into entry points? | Open, and needs no work yet, as [docs/DECISIONS.md](docs/DECISIONS.md) says. Formulas, export, row features and text helpers load on demand when first used, and a size check fails when code only those parts use reaches a first load. Some features have their own entries already: `filter-sql`, `legacy-excel`, `link` and `data-worker`. The question left is whether the rest should also be separate public imports. |
| 6.4 | How far should the AI features go? | The schema generator and query parser are small today. Decide whether to deepen them or keep them as hooks for the user's own model. |
| 6.5 | Which key strategy is the default for new rows? | Keys generated in the browser, or temporary keys swapped for server keys. The live data protocol supports both. The protocol and the examples must pick one to lead with. |
| 6.6 | Is offline editing in scope? | The live data protocol assumes a server that is reachable and decides every conflict. Editing offline for long periods needs merging without a server, such as a CRDT. That is a much larger design and may belong in a separate package. |
| 6.7 | Who filters pushed changes in server-side mode? | The server can track each browser's sort and filter and push only what matters. Or it can broadcast every change and let browsers mark blocks stale. The first scales better. The second keeps servers simple and is the default today. |

## Phase 7: Match the other grids

Done. The list held 321 items, drawn from what 12 other grids had on 11 December 2026. The first 163 were built in 1.3.0 and 1.4.0, more in 1.4.0, 1.6.0 and 1.6.2, and the last 141 in 1.7.0. They are in [CHANGELOG.md](CHANGELOG.md). Items turned down for a reason are in the [feature matrix](docs/FEATURE_MATRIX.md).

Some items were built as a first version. Follow-up work on them is listed here, and each is small:

- Selection tools: the range handle, highlights, copy outline, paste modes, preview and bulk bar were built as a first cut.
- The custom element lacks most of what Phase 7 added to React. See [Not in the element](docs/API.md#not-in-the-element). The Svelte, Solid, Preact, Lit and Angular packages wrap the element, so they have the same gaps.

## Phase 8: Follow-ups from 2.0.0

Goal: finish what the shared renderer made possible, and win back the size it cost.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 8.1 | Touch input on the shared gestures | Touch handles are written for React only. The element has none. | The shared gestures take touch input, and the element gets touch handles. |
| 8.2 | Element editing and gestures on the shared code | The element still has its own editing and gesture glue. Element interaction parity is 72 of 158 React tests. | The element edits through the shared editor host and runs gestures through the dispatcher. The parity count rises toward 158. |
| 8.3 | Shared cells without React | The shared renderer still draws the sparkline, link, button, actions and markdown cells in the element through React only. | The element draws all five without React. |
| 8.4 | Trim the React first load | The React first load is 152 kB gzip, against 139 kB in 1.7.0. Moving the keyboard, mouse and clipboard handlers out of `CobaltGrid.tsx` saves about 2 to 3 kB. Making floating filters live-only saves about 1.4 kB. | The React first load is near 148 kB, and the budget in `scripts/size-budget.json` is lowered. |
| 8.5 | Faster alphanumeric sort as an on-demand part | In a test, sorting 1M rows took 11.5 s and a faster sort took 2.5 s. | The faster sort loads on demand, stays out of the first load, and matches the current order on the sort tests. |

## Not planned

- A paid tier or a licence key. Every feature stays MIT.
- Runtime dependencies in `@cobalt-grid/core`.
- A hosted backend or sync service. The project ships a protocol and example servers that you run yourself.
- CommonJS builds, unless item 1.4 shows a real consumer that needs them.
