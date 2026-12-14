# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set, is on npm and is in active use in a production system. What it lacks is a longer track record across more users. That comes first.

Finished items are removed from this page. Item numbers are kept, so gaps in the numbering are items that are done. What was built is in [CHANGELOG.md](CHANGELOG.md).

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 2.1.0, on npm. 2.0.0 was the first release on npm, on 13 December 2026. |
| Tests | About 7,670 unit and component tests in jsdom, run in three time zones in CI, 1,014 Playwright tests across three browsers, 121 protocol conformance checks and the reference servers' own tests. |
| CI | Lint, build, size budget, typecheck, coverage, benchmarks, package checks, and consumer smoke tests for Vite and Next.js. A release workflow runs on each tag. It builds and tests, and publishes to npm with provenance. |
| Packages | Thirteen, ESM only: core, dom, react, web-components, vue, svelte, solid, preact, lit, angular, sync, codemod and mcp. The custom element also ships as one bundled file. |
| Renderers | One shared renderer, `@cobalt-grid/dom`, draws the body and header of the React grid, the custom element and the wrappers. The element has nearly every React feature. It still lacks a few, listed in [Not in the element](docs/API.md#not-in-the-element). |
| Live data | Protocol version 1, the `@cobalt-grid/sync` client, and Node and PHP reference servers. New and not yet confirmed in production use. |
| Demo site | 22 demos. Pages deploys on push to `main`. |

None of the finished work has had a human review yet.

## Phase 2: Prove it

Goal: the claims in the README are backed by tests that run in real browsers.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 2.2 | Manual screen reader pass | axe runs against every demo. Nobody has checked the grid with a real screen reader. The markup changed in 2.0.0, so the pass matters more. | One manual pass with VoiceOver and NVDA is written up in `docs/KEYBOARD.md`. |

## Phase 5: Grow adoption

Goal: make the grid easy to find, evaluate and switch to.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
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

## Phase 8: Follow-ups from 2.0.0

Goal: tidy what the shared renderer and the element work left open.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 8.8 | Undo of a transposed view in the element | The element makes its own engine, so it cannot show a transposed view built on an engine you made. Undo and redo there act on the source engine. | The element accepts an engine you made, and undo of a transposed view acts on the source's history. |
| 8.9 | Kanban, Gantt and calendar views in the element | They are React components that take `rows` and keep their own dialogs and drag state. They stay React only unless someone asks. | Someone asks, and the three views are parts of the element, or the decision to keep them React only is written in [docs/DECISIONS.md](docs/DECISIONS.md). |
| 8.10 | Controlled `cellNotes`, `cellMerges` and `chartModels` in the element | A value with its callback should be fully controlled, as in React. The element writes a change back to the property and does not refuse one you did not make. | The element refuses a change when the callback does not accept it, and tests cover the three. |
| 8.11 | A keyboard route to swipe actions | Swipe actions open by touch only, so a keyboard user has no route to the buttons. | The buttons of a row open from the keyboard, and the route is in `docs/KEYBOARD.md`. |
| 8.12 | Faster `engine.moveRows` for very large moves | The cost is O(n·m). A move of 200,000 rows takes about 15 seconds. | A move of 200,000 rows is much faster in the benchmark, and the order matches the current one. |
| 8.13 | Audit the chat steps made before the editing part loads | The chat tool steps taken before the editing code has loaded are not in the audit log. | Each chat step is in the log, whenever it is made. |
| 8.14 | Check a column drag cancelled with Escape | A browser may not report the key during a native drag, so a cancel may not be seen. | A test in each of the three browsers shows the drag cancelled, or the limit is written in `docs/KEYBOARD.md`. |
| 8.15 | A side bar for the element | The Vue, Angular, Svelte, Solid, Preact and Lit packages wrap the element, which has no side bar for columns, filters and saved filters. It is the main reason the comparison matrix marks them Partial. | The element has a side bar with the columns, filters and saved filters panels of the React grid, the six packages expose it, and the matrix rows read Yes. |
| 8.16 | A published accessibility conformance report | axe runs on every demo, but no conformance report is published. AG Grid publishes one each release, and buyers ask for it. | After the screen reader pass in 2.2, a WCAG 2.2 AA report for the React grid and the element is in `docs/` and linked from the README. |
| 8.17 | A better plain-language filter | The filter box reads a small set of phrases. Commercial grids sell this feature. Decision 6.4 asks how far the AI features go. | 6.4 is decided. Either the parser reads dates, ranges, negation and several columns in one phrase, with tests, or the docs say it stays basic and the matrix says why. |

## Not planned

- A paid tier or a licence key. Every feature stays MIT.
- Runtime dependencies in `@cobalt-grid/core`.
- A hosted backend or sync service. The project ships a protocol and example servers that you run yourself.
- CommonJS builds, unless a real consumer needs them.
