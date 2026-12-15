# Roadmap

This page lists what Cobalt Grid plans to do next, in priority order. It is a statement of intent, not a promise of dates. Each item says why it matters and how to tell when it is done.

The order follows one rule: trust before features. The grid already has a wide feature set, is on npm and is used in production. What it lacks is a longer track record across more users. That comes first.

Finished items are removed from this page. Item numbers are kept, so gaps in the numbering are items that are done. What was built is in [CHANGELOG.md](CHANGELOG.md).

To propose a change to this page, open an issue. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where the project is today

| Area | State |
| --- | --- |
| Release | 2.4.0, on npm. 2.0.0 was the first release on npm, on 13 December 2026. |
| Tests | About 8,919 unit and component tests in jsdom, run in three time zones in CI, 1,530 Playwright tests across three browsers, 121 protocol conformance checks and the reference servers' own tests. |
| CI | Lint, build, size budget, typecheck, coverage, benchmarks, package checks, and consumer smoke tests for Vite and Next.js. A release workflow runs on each tag. It builds and tests, and publishes to npm with provenance. |
| Packages | Thirteen, ESM only: core, dom, react, web-components, vue, svelte, solid, preact, lit, angular, sync, codemod and mcp. The custom element also ships as one bundled file. |
| Renderers | One shared renderer, `@cobalt-grid/dom`, draws the body and header of the React grid, the custom element and the wrappers. The element has nearly every React feature, including the Kanban, calendar and Gantt views, the developer tools and the theme designer. It still lacks a few, listed in [Not in the element](docs/API.md#not-in-the-element). |
| Live data | Protocol version 1, the `@cobalt-grid/sync` client, and Node and PHP reference servers. New and not yet confirmed in production use. |
| Benchmarks | An engine benchmark with a CI guard, and a comparison with AG Grid Community, MUI X and TanStack Table, run by hand with `npm run bench:vs`. |
| Demo site | 23 demos. Pages deploys on push to `main`. |

No person has reviewed the code yet. Native speakers have reviewed 31 of the 33 language packs.

## Sprints

The remaining items are grouped into sprints, in order. A sprint has no fixed length or date. The next starts when the last one's goal is met. Item numbers are the ones used before, so links and the changelog still match.

### Sprint 1: Close the accessibility gaps in code

Goal: fix the gaps the conformance work found that need no outside help, then release 2.5.0 with them and the accessibility and language work already on `main`.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 8.18 | Click routes for the last two drags | WCAG 2.5.7 asks for a route without dragging. Two remain: the order of a card within a Kanban lane, and extending a range by touch. See `docs/ACCESSIBILITY.md#pointer-alternatives-to-dragging`. | A Kanban card box can set the card's place in its lane, and a touch user can extend a range without the corner handles, in the React grid and the element. |
| 8.19 | The side bar on a narrow screen | At 320 pixels wide, an open side bar leaves the rows about 1 pixel wide (WCAG 1.4.10). | On a narrow screen the side bar overlays the grid or shrinks, and `e2e/reflow-text.spec.ts` checks the rows stay usable. |
| 8.20 | Element cell tooltips on focus | The element's cell tooltips use the browser's `title`, which shows on hover only (WCAG 1.4.13). React's `tooltips` already show on focus. | The element has a tooltip that shows for the active cell, closes on Escape and stays while the pointer is on it. |
| 8.21 | Header titles under extra text spacing | With the WCAG 1.4.12 spacing overrides, some header titles that fitted are cut with an ellipsis. | Header titles wrap or the header grows, so no title is cut that fitted before. |
| 8.22 | Charts from the element's chat | The element now draws charts, but its chat still assumes it has none, so the model is not offered `createChart`. In the React grid it is. | The element's chat can create a chart, as the React grid's does. |

Done when every item above is merged with tests, `docs/CONFORMANCE.md` is updated for them, and 2.5.0 is on npm.

### Sprint 2: Screen reader pass

Goal: test the grid with real screen readers, fix what the pass finds, and raise the report's ratings where the results support it. This sprint needs a person to run VoiceOver and NVDA. The script for the pass is written first, so the session is short.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 2.2 | Manual screen reader pass | axe scans 68 states of the React grid and the element in three browsers, but nobody has checked the grid with a real screen reader. The criteria in `docs/CONFORMANCE.md` that depend on what a reader says stay at Partially Supports until this is done. | One manual pass with VoiceOver and NVDA is written up in `docs/KEYBOARD.md`. |
| 8.16 | Update the conformance report after the screen reader pass | A self-rated WCAG 2.2 AA report for the React grid and the element is published in `docs/CONFORMANCE.md`. Criteria that depend on what a reader says are rated Partially Supports, because there has been no screen reader pass. | After 2.2, the report's remarks give the real results and its ratings are raised where the pass supports it. |

Done when the pass is written up, its faults are fixed or listed as known issues, and the report gives the real results.

### Sprint 3: Design decisions

Goal: settle the open design questions, each with a short written decision before work starts. Recommendations are in [docs/DECISIONS.md](docs/DECISIONS.md). Decisions 6.1, 6.3 and 6.4 are made.

| # | Question | Options |
| --- | --- | --- |
| 6.5 | Which key strategy is the default for new rows? | Keys generated in the browser, or temporary keys swapped for server keys. The live data protocol supports both. The protocol and the examples must pick one to lead with. |
| 6.7 | Who filters pushed changes in server-side mode? | The server can track each browser's sort and filter and push only what matters. Or it can broadcast every change and let browsers mark blocks stale. The first scales better. The second keeps servers simple and is the default today. |
| 6.6 | Is offline editing in scope? | The live data protocol assumes a server that is reachable and decides every conflict. Editing offline for long periods needs merging without a server, such as a CRDT. That is a much larger design and may belong in a separate package. |
| 6.2 | Should `core` be split into entry points? | Open, and needs no work yet, as [docs/DECISIONS.md](docs/DECISIONS.md) says. Formulas, export, row features and text helpers load on demand when first used, and a size check fails when code only those parts use reaches a first load. Some features have their own entries already: `filter-sql`, `legacy-excel`, `link` and `data-worker`. The question left is whether the rest should also be separate public imports. |

Done when each question has a decision in [docs/DECISIONS.md](docs/DECISIONS.md), and any work a decision calls for is added as a new item.

### When a reviewer is found

This waits on outside help, so it has no sprint.

| # | Item | Why | Done when |
| --- | --- | --- | --- |
| 5.7 | Review the last two locale packs | 33 language packs ship. Native speakers have reviewed 31. Arabic and Simplified Chinese are not reviewed, because no speaker has been found yet. Each pack records its status in `LOCALE_REVIEW`. | The Arabic and Simplified Chinese packs are reviewed by native speakers. |

## Not planned

- A paid tier or a licence key. Every feature stays MIT.
- Runtime dependencies in `@cobalt-grid/core`.
- A hosted backend or sync service. The project ships a protocol and example servers that you run yourself.
- CommonJS builds, unless a real consumer needs them.
