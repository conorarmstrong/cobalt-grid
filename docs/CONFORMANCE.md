# Accessibility conformance report

WCAG 2.2 edition, in the structure of the ITI VPAT 2.5.

This is a self-assessment by the maintainer. It is not an audit and not a certification. No independent body has checked it. No screen reader has been used on the grid yet, and no disabled user has tested it. A screen reader pass with VoiceOver and NVDA is planned, and this report will be updated with its results. Where a rating rests on reading the code, the remark says so. Where the evidence is thin, the rating is the lower one.

| | |
| --- | --- |
| Product | Cobalt Grid, the code on `main` after 2.4.0. These changes ship in the next release. |
| Parts covered | The React grid, `@cobalt-grid/react`. The custom element, `@cobalt-grid/web-components`, which the Vue, Angular, Svelte, Solid, Preact and Lit wrappers use. Both draw with one renderer, `@cobalt-grid/dom`. |
| Report date | 15 December 2026 |
| Standard | WCAG 2.2, levels A and AA |
| Contact | Open an issue at <https://github.com/conorarmstrong/cobalt-grid/issues> |
| Assessed by | The maintainer, as a self-assessment |

For the facts behind this report, and the commands to repeat the checks, read [ACCESSIBILITY.md](ACCESSIBILITY.md). The keys are in [KEYBOARD.md](KEYBOARD.md).

## Summary

| Rating | Level A | Level AA | Total |
| --- | --- | --- | --- |
| Supports | 10 | 7 | 17 |
| Partially Supports | 10 | 10 | 20 |
| Does Not Support | 0 | 0 | 0 |
| Not Applicable | 11 | 7 | 18 |

The React grid and the custom element get the same count. They share the renderer and the theme tokens, so most remarks apply to both. Where they differ, the table says so.

No criterion is rated Supports on the strength of a screen reader pass, because there has been none. A rating of Does Not Support would need a known failure of the whole criterion. The known failures are narrower than that, and are listed under [Known issues](#known-issues).

## Evaluation methods

What was done:

- **Automated scans.** axe-core 4.14.1, run through Playwright, in Chromium, Firefox and WebKit. `e2e/accessibility.spec.ts`. The tags are `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`. The WCAG 2.2 tag adds the target size rule (2.5.8). See [Scan coverage and results](#scan-coverage-and-results).
- **Unit tests of ARIA.** Vitest tests in jsdom check the roles and attributes the code sets. They check that attributes exist. They do not check what any reader says.
- **Layout end-to-end tests.** `e2e/reflow-text.spec.ts` checks a 320 pixel wide view, the WCAG 1.4.12 text spacing overrides and larger text. `e2e/focus-not-obscured.spec.ts` checks the active cell against pinned columns. `e2e/pointer-alternatives.spec.ts` checks the click routes that replace dragging. All run in the three browsers.
- **Keyboard end-to-end tests.** Playwright specs press the keys for row moves, Kanban and Gantt moves, sorting, editing and menus. For example `e2e/row-drag.spec.ts`, `e2e/element-boards.spec.ts`, `e2e/element-gantt.spec.ts`.
- **Theme contrast checks.** `packages/react/src/__tests__/theme-contrast.test.ts` measures 14 text pairs and 2 focus ring pairs in each of the seven built-in themes. `scripts/themes.test.ts` checks that the element gets the same tokens.
- **Code review.** The maintainer read the renderer, the stylesheet and the docs against each criterion.

What was not done:

- No screen reader testing. NVDA, JAWS, VoiceOver, TalkBack and Narrator have not been used on the grid.
- No testing by disabled people.
- No testing with switch devices, voice control, magnification or a real high contrast mode.
- No independent audit.
- Touch has only been tried with Playwright's touch emulation, not on real phones or tablets.

### Scan coverage and results

The same 68 scans run in each of Chromium, Firefox and WebKit. All 68 pass in all three, with no rule excluded.

| Product | What is scanned |
| --- | --- |
| React grid | The 14 demo pages at rest. The column menu, the cell menu and the context menu open. Text, select, currency and date editors open. The condition and values tabs of the column filter, and a floating filter with a value. The find bar with hits. The overview grid in six themes. The side bar columns panel. A chart from the toolbar, and the pivot demo's chart view. The pivot view and the pivot panel. The Kanban, Gantt, calendar, transposed and grid views, and the item box over the calendar and the Gantt. The theme designer, every tab. |
| Custom element | The grid at rest. The column menu and the context menu. Text, select, number and date editors. The filter menu and a floating filter with a value. The find bar with hits. The side bar columns and filters panels. A chart and the pivot panel. The Kanban board and its item box. The calendar in month, week, day and resource views. The Gantt. The devtools panel. The theme designer, every tab. A canary test confirms axe reaches inside the element's shadow root. |

Not scanned, because no demo reaches them: the React devtools panel and a filter builder with a compound expression.

Widening the scans found 16 faults. Each was fixed before this report: contrast of the clear filters chip, Kanban avatars, badges on light themes, the alpine success colour, a menu shortcut hint and an accent button in two element themes; targets under 24 pixels in the floating filter, the theme designer and the element's filter select; the find bar covering toolbar buttons; pivot group rows in a `grid` in place of a `treegrid`; buttons nested in an element Gantt bar; and lists in the element Gantt and devtools that the keyboard could not scroll.

## Terms

These are the VPAT terms.

| Term | Meaning |
| --- | --- |
| Supports | The functionality of the product has at least one method that meets the criterion without known defects, or meets it with equivalent facilitation. |
| Partially Supports | Some functionality of the product does not meet the criterion. |
| Does Not Support | The majority of the product functionality does not meet the criterion. |
| Not Applicable | The criterion is not relevant to the product. |

Cobalt Grid is a component, not a page. A criterion about the whole page or site is rated Not Applicable, and the remark says what the app that embeds the grid must do. This is how component vendors usually report. The grid cannot set a page title, the page language, a second way to find a page, or a help link. The app can break these whatever the grid does.

Two rules in this report:

- A criterion that depends on how assistive technology announces the grid is rated Partially Supports at most, because there has been no screen reader test.
- An app can switch off or restyle what the grid does, for example with `hideFocusOutline`, custom themes, `renderCell` or `keyboardShortcuts`. The ratings are for the defaults and the documented options.

## Table 1: WCAG 2.2 Level A

Where one rating is given, it covers both products. "Review" means the rating rests on the maintainer reading the code or the docs, with no test.

| Criterion | Conformance level | Remarks |
| --- | --- | --- |
| 1.1.1 Non-text Content | Partially Supports | axe finds no fault on the demo pages. Progress and rating cells are `role="img"` with a label such as `72%`. Icon buttons have an `aria-label`. The sparkline's label is only "Sparkline", so it names the object and does not give the data (`docs/KEYBOARD.md#accessibility-semantics`). A chart or an image an app draws needs its own text. |
| 1.2.1 Audio-only and Video-only (Prerecorded) | Not Applicable | The grid has no audio or video. Media an app puts in a cell is the app's. |
| 1.2.2 Captions (Prerecorded) | Not Applicable | As 1.2.1. |
| 1.2.3 Audio Description or Media Alternative (Prerecorded) | Not Applicable | As 1.2.1. |
| 1.3.1 Info and Relationships | Partially Supports | The grid uses `grid` or `treegrid`, `row`, `columnheader`, `gridcell`, `rowheader`, `aria-rowindex`, `aria-colindex`, `aria-colspan`, `aria-sort`, `aria-expanded` and `aria-level`. Unit tests check these (`packages/react/src/__tests__/dom-body.test.tsx`, `packages/dom/src/__tests__/view.test.ts`, `packages/web-components/src/__tests__/header.test.ts`). axe passes on every scan in three browsers. No screen reader has been used, so how the structure is announced is not known. The invalid state of a cell is marked, but its message is in `title` only. |
| 1.3.2 Meaningful Sequence | Partially Supports | Rows and cells are in DOM order, and `aria-rowindex` and `aria-colindex` give the position. Rows are drawn only when near the view, and pinned areas are positioned with CSS. Nobody has checked the reading order of a pinned grid with a reader or by turning the styles off. |
| 1.3.3 Sensory Characteristics | Supports | Review. The built-in labels name a control and do not point to its shape, colour or place. This was read, not tested. Text that an app writes is the app's. |
| 1.4.1 Use of Color | Partially Supports | By default some states rely on colour: selected rows, invalid and warning cells, pending changes and flashes. The `stateMarks` option adds hatching, dashed edges, wavy underlines, arrows and bold sorted titles, so no state depends on colour alone. A unit test checks that each cue is in the stylesheet (`packages/react/src/__tests__/accessibility-options.test.tsx`). The option is off by default, and its look has not been checked by a person. Colours an app sets on cells are the app's. Docs: `docs/API.md#state-without-colour-alone`. |
| 1.4.2 Audio Control | Not Applicable | The grid plays no audio. |
| 2.1.1 Keyboard | Supports | Every action has a key route with the documented options. Sorting, editing, selecting, filtering, menus, column move, resize, pin and hide, row move, Kanban and Gantt moves, and the record form have keys (`docs/KEYBOARD.md`, `e2e/row-drag.spec.ts`, `e2e/element-boards.spec.ts`, `e2e/element-gantt.spec.ts`). F2 on a header cell moves into its `headerButtons` (`e2e/pointer-alternatives.spec.ts`). Actions with no key of their own, such as fill up, right and left, group by, refresh and row height, are in the column menu or the cell menu, which open with Shift + F10 or the Menu key. The cell menu needs `enableContextMenu`, or the `context-menu` attribute on the element. No single test presses every action. |
| 2.1.2 No Keyboard Trap | Supports | Review. Tab leaves the grid. Escape closes menus, popovers and the side bar panels. The record form holds Tab inside it on purpose and closes on Escape. See `docs/KEYBOARD.md#menus-and-popovers`. No tool checks it. |
| 2.1.4 Character Key Shortcuts | Supports | Review. The grid's keys need a modifier, or act only while the grid has focus. Typing in a cell starts an edit only when a cell is focused. `keyboardShortcuts` moves or switches off the grid's own shortcuts. A key an app adds with `onCellKeyDown` is the app's. |
| 2.2.1 Timing Adjustable | Not Applicable | The grid sets no time limit on a user. |
| 2.2.2 Pause, Stop, Hide | Partially Supports | A cell flash lasts 0.9 seconds and is off under `prefers-reduced-motion`. The grid has no control to pause streamed or live data that updates rows for longer than five seconds. The app that feeds the data must offer one. The loading spinner is also cut under reduced motion. |
| 2.3.1 Three Flashes or Below Threshold | Partially Supports | `flashOnChange` is a colour wash over one cell for 0.9 seconds. Nothing limits how often a cell can flash when its data changes fast, and no test measures flash rate or area. Under `prefers-reduced-motion` the animation is cut to 0.01 ms (`packages/dom/src/css/motion.css`). |
| 2.4.1 Bypass Blocks | Not Applicable | A page-level criterion. The grid body is one tab stop, and Tab leaves it, so a keyboard user can pass a large grid. A skip link is the app's. |
| 2.4.2 Page Titled | Not Applicable | The embedding page sets the title. |
| 2.4.3 Focus Order | Partially Supports | Focus stays on the scrolling body, and `aria-activedescendant` points at the active cell or header cell. Popovers return focus to where it came from (`docs/KEYBOARD.md#menus-and-popovers`). Header cells and their buttons are reached with the arrow keys and F2, as the ARIA grid pattern expects. No person has walked the order. The active cell's id exists only while its row is drawn. |
| 2.4.4 Link Purpose (In Context) | Supports | Review. The only links the grid draws are row actions with an `href`, and each has a label from the column's action definition. Links in an app's cells are the app's. |
| 2.5.1 Pointer Gestures | Supports | The only path gestures are swipe, pull to refresh and press and hold to drag. Swipe actions are listed in the cell menu. Refresh is a cell menu entry when `onRefresh` is set, or `pull-to-refresh` on the element. Sheet zoom has a slider. There is no pinch or multi-finger gesture. Tests: `e2e/pointer-alternatives.spec.ts`, `packages/react/src/__tests__/pointer-alternatives.test.tsx`. |
| 2.5.2 Pointer Cancellation | Supports | Review. A click fires when the button is let go. A header drag can be cancelled with Escape (`docs/KEYBOARD.md#cancelling-a-header-drag`). A drag outside the grid ends with no drop. The touch tests are in `e2e/touch.spec.ts` and `e2e/element-touch.spec.ts`. No test checks every control. |
| 2.5.3 Label in Name | Supports | Review. Buttons with text have that text as their name. Icon buttons have a label and no visible text, for example "Column menu: Name". Floating filter inputs are named "Filter" and the column title. No tool checks the visible text against the name beyond axe. |
| 2.5.4 Motion Actuation | Not Applicable | Nothing in the grid uses device motion. |
| 3.1.1 Language of Page | Not Applicable | The embedding page sets `lang`. The grid's own text follows the `locale` prop and has 33 language packs. Native speakers have reviewed all but Arabic and Simplified Chinese (`docs/ACCESSIBILITY.md#languages`). |
| 3.2.1 On Focus | Supports | Review. Moving focus runs no action and opens nothing. |
| 3.2.2 On Input | Supports | Review. A floating filter filters the rows as you type, and the grid says "n rows shown" in its live region. Choosing a value does not move focus or open a new view. Editors commit on Enter, Tab or blur, as set by `editBlur`. |
| 3.2.6 Consistent Help | Not Applicable | The grid has no help mechanism. If the app adds one, placing it consistently is the app's. |
| 3.3.1 Error Identification | Partially Supports | An invalid cell has `aria-invalid` and a visible mark, and the message is in `title`. In both products the live region says a refused edit (`docs/API.md#announcements`, `packages/web-components/src/__tests__/announce.test.ts`). Nothing has been checked with a reader. |
| 3.3.2 Labels or Instructions | Partially Supports | Editors, checkboxes, floating filters, the search box and the zoom slider have labels. The element's grid takes its name from `aria-label` or `aria-labelledby` (`packages/web-components/src/__tests__/grid-name.test.ts`). Some labels are fixed English, the toolbar label and the formula input (`docs/KEYBOARD.md#accessibility-semantics`). No reader has been used to see whether the labels read well. |
| 3.3.7 Redundant Entry | Not Applicable | The grid has no multi-step process that asks for the same information twice. |
| 4.1.1 Parsing | Not Applicable | Obsolete and removed in WCAG 2.2, so it is not counted. For information: axe finds no duplicate id on the demo pages. |
| 4.1.2 Name, Role, Value | Partially Supports | Roles, states and names are set in code and unit tested, and axe passes on every scan in three browsers. The React grid takes `aria-label` and `aria-labelledby`. The element passes `aria-label` and the text of `aria-labelledby` from the host to the grid inside its shadow root, and keeps it in step (`packages/web-components/src/__tests__/grid-name.test.ts`). The Solid and Angular wrappers take `ariaLabel` and `ariaLabelledby`. No screen reader test. |

## Table 2: WCAG 2.2 Level AA

| Criterion | Conformance level | Remarks |
| --- | --- | --- |
| 1.2.4 Captions (Live) | Not Applicable | No media. |
| 1.2.5 Audio Description (Prerecorded) | Not Applicable | No media. |
| 1.3.4 Orientation | Supports | Review. The grid does not lock orientation and has no orientation media query. Not tried on a device. |
| 1.3.5 Identify Input Purpose | Not Applicable | The grid asks for no personal data of its own. Cell editors edit the app's data. An app that edits personal details can set the inputs' purpose through a custom editor. |
| 1.4.3 Contrast (Minimum) | Partially Supports | All seven built-in themes pass the measured text, success, danger and focus ring pairs (`packages/react/src/__tests__/theme-contrast.test.ts`). The element gets the same tokens (`scripts/themes.test.ts`). axe's colour rule passes on every scan, including the overview grid in six themes. Liquid glass is translucent, and only its primary button pair is measured. Custom themes, user cell colours and chart colours are not measured. |
| 1.4.4 Resize Text | Supports | Sizes are in pixels, so browser zoom scales the whole grid. A 640 pixel view stands in for 200 percent zoom, and `--cg-font-size` with a taller `rowHeight` doubles the text. Both are tested with no loss of content (`e2e/reflow-text.spec.ts`). A text-only size setting in the browser does not change the grid. |
| 1.4.5 Images of Text | Supports | Text is drawn as DOM text and SVG text. The grid draws no images of text. |
| 1.4.10 Reflow | Partially Supports | At 320 CSS pixels the page does not scroll sideways, and the toolbar, the column menu and the side bar fit (`e2e/reflow-text.spec.ts`). The grid itself scrolls in two directions, which the data table exception allows. With the side bar open at 320 pixels the rows are left about 1 pixel wide until the bar is closed. Several pinned columns can fill a narrow view. |
| 1.4.11 Non-text Contrast | Partially Supports | The focus ring is measured on rows and surfaces. Borders of inputs, icons, the state marks and chart colours are not measured. axe does not test this. |
| 1.4.12 Text Spacing | Partially Supports | Tested with the WCAG overrides (`e2e/reflow-text.spec.ts`). Rows of 24 pixels or more do not clip text vertically. Text wider than its column ends in an ellipsis, and the extra spacing cuts some header titles that fitted before. The full text stays in the DOM and in the header `title`. Rows under 24 pixels clip. |
| 1.4.13 Content on Hover or Focus | Partially Supports | React grid with `tooltips`: the tooltip shows on hover and on the active cell or header, closes with Escape without moving focus, and stays while the pointer is on it (`packages/react/src/__tests__/panels.test.tsx`, `packages/react/src/__tests__/small-ui.test.tsx`). The element's `headerTooltipRenderer` tooltip does the same (`packages/web-components/src/__tests__/column-extras.test.ts`). Other element tooltips, and React without `tooltips`, use the browser's own `title`, which shows on hover only. Hover tooltips on sparklines and charts and the cell note text have not been checked. |
| 2.4.5 Multiple Ways | Not Applicable | A page-level criterion. The grid offers search, find and filters inside itself. |
| 2.4.6 Headings and Labels | Partially Supports | Column titles are the header labels, and popovers and dialogs have an `aria-label`. Both grids can be named. Whether the labels are descriptive to a reader is not known, because no reader has been used. |
| 2.4.7 Focus Visible | Supports | The active cell has an outline, set by `--cg-focus-width`, `--cg-focus-style`, `--cg-focus-color` and `--cg-focus-offset`. The ring contrast is measured, and header cells and buttons have focus styles (`packages/react/src/__tests__/accessibility-options.test.tsx`). An app can hide the outline with `hideFocusOutline` and must then draw its own. Not checked on every control in a browser. |
| 2.4.11 Focus Not Obscured (Minimum) | Partially Supports | `scrollToCell` keeps the active cell clear of frozen rows, sticky group rows, sticky totals and pinned columns (`packages/dom/src/late/geometry.ts`). Tests cover rows under sticky group rows and totals (`e2e/sticky-scroll.spec.ts`) and arrowing across left and right pinned columns in both products (`e2e/focus-not-obscured.spec.ts`). No test covers a pinned area with its own scroll, or a floating panel. |
| 2.5.7 Dragging Movements | Partially Supports | Almost every drag has a route of single clicks. New entries: Move left, Move right, Set width and Widen or Narrow pinned area in the column menu; Fill down, up, right and left, Move row up and down, row height and Refresh in the cell menu. Kanban cards change lane and Gantt and calendar items change dates in their item boxes. Every drag and its route is listed in `docs/ACCESSIBILITY.md#pointer-alternatives-to-dragging`, tested in `e2e/pointer-alternatives.spec.ts`. Two gaps: the order of a card within a Kanban lane, which has only a key and a drag, and extending a range by touch, where the only click route is Shift and click. The board item boxes open only when the app sets `onEditItem` or `onDeleteItem`. |
| 2.5.8 Target Size (Minimum) | Supports | axe's target size rule passes on all 68 scans in three browsers. Controls that were under 24 pixels were enlarged: the floating filter input and clear button, the theme designer checkboxes and the element's filter select. Smaller built-in targets pass through spacing, or have an equivalent control: the column resize edge has Set width and the fill handle has the Fill entries in the menus. Coarse pointers get a 44 pixel hit area (`--cg-hit-min`). |
| 3.1.2 Language of Parts | Not Applicable | A page-level criterion. The grid does not mark the language of an app's data. The app marks it. |
| 3.2.3 Consistent Navigation | Not Applicable | A page-level criterion. |
| 3.2.4 Consistent Identification | Supports | Review. One renderer and one set of `localeText` keys name the same function the same way in every view, in the React grid and in the element. |
| 3.3.3 Error Suggestion | Partially Supports | A formula error says why it failed, for example "Expected closing parenthesis" (`docs/API.md`, validating formulas). Other messages come from the app's validators and are only as helpful as the app makes them. A message is in `title` and, in the React grid, in the live region. See 3.3.1. |
| 3.3.4 Error Prevention (Legal, Financial, Data) | Supports | The grid is not a legal or financial form, but it edits user data. Edits, pastes, fills, clears and row changes are undoable with Ctrl + Z, up to `maxUndoHistory`, 100 by default. `checkEdits` and `invalidEdits` can refuse a bad edit. Docs: `docs/KEYBOARD.md#undo-and-redo`. |
| 3.3.8 Accessible Authentication (Minimum) | Not Applicable | The grid has no sign-in. |
| 4.1.3 Status Messages | Partially Supports | A polite live region says sort, filter counts, column moves, resizes and group changes, and edits, pastes, fills, undo, redo, selection size and refused changes, in both products. The wording is shared in `@cobalt-grid/dom/announce` (`packages/dom/src/__tests__/announce.test.ts`, `packages/web-components/src/__tests__/announce.test.ts`, `docs/API.md#announcements`). No reader has been used, so whether the messages are spoken well is not known. |

## Known issues

These are the gaps that apply to the ratings above. Report new ones through the issue tracker at <https://github.com/conorarmstrong/cobalt-grid/issues>.

| Issue | Criteria | Details |
| --- | --- | --- |
| No screen reader testing | 1.3.1, 2.4.6, 3.3.1, 3.3.2, 4.1.2, 4.1.3 | Planned with VoiceOver and NVDA. Until then these stay at Partially Supports. |
| Two drags have no route of clicks | 2.5.7 | The order of a card within a Kanban lane, and extending a range by touch. See [ACCESSIBILITY.md](ACCESSIBILITY.md#pointer-alternatives-to-dragging). |
| The side bar crowds a 320 pixel view | 1.4.10 | With the bar open, the rows are about 1 pixel wide until it is closed. |
| Text spacing can cut header titles | 1.4.12 | The full text stays in the DOM and in `title`. |
| Browser `title` tooltips | 1.4.13 | Element cell tooltips, and React without `tooltips`, show on hover only. |
| The active cell's id can go missing | 2.4.3, 4.1.2 | After it scrolls far from view, `aria-activedescendant` points at nothing until the row returns. See [KEYBOARD.md](KEYBOARD.md#accessibility-semantics). |
| Fixed English text | 3.3.2 | The toolbar label and the formula input label. The Arabic and Simplified Chinese packs have not been read by native speakers. |
| Colour-only states by default | 1.4.1 | `stateMarks` adds non-colour cues, and is off by default. |
| Liquid glass and custom themes are not measured | 1.4.3, 1.4.11 | See [ACCESSIBILITY.md](ACCESSIBILITY.md#colour-contrast-of-the-themes). |
| Live data cannot be paused by the grid | 2.2.2 | The app that streams the data must offer a pause. |

## Legal disclaimer

This report is a self-assessment by the maintainer of Cobalt Grid. It is not a certification, an audit or legal advice. No independent party has verified it. It describes the code on `main` after version 2.4.0 on the report date, and the software is provided as is, with no warranty. It does not say that an app built with Cobalt Grid is accessible. How an app uses the grid, the data it shows and the theme it sets all affect that. Check your own app before you rely on this report for a legal or procurement purpose.

## How to report a problem

Open an issue at <https://github.com/conorarmstrong/cobalt-grid/issues>. Give the page or the code, the browser, the assistive technology and its version, what you did and what you expected. A report from someone who uses a screen reader or another assistive technology is worth more than any scan here.
