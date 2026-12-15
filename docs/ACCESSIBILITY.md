# Accessibility report

This is what the checks in this repository show against WCAG 2.2 level AA, and what they do not. The rating of every criterion is in the [conformance report](CONFORMANCE.md). Nobody has audited Cobalt Grid independently.

The figures come from the code on the `integration/roadmap` branch. Re-run the commands in [How to repeat the checks](#how-to-repeat-the-checks) before you rely on a number.

## Short version

- axe-core finds no violation of the WCAG 2.0, 2.1 and 2.2 A and AA rules it knows, in 68 scans of the React grid and the custom element, at rest and with menus, editors, panels and views open, in Chromium, Firefox and WebKit.
- The built-in themes pass the text, status and focus ring contrast pairs listed below. The liquid glass theme is only partly measurable.
- Every drag has a route of clicks except two, listed in [Pointer alternatives to dragging](#pointer-alternatives-to-dragging).
- Unit tests check the ARIA roles and attributes the grid sets, and the live region messages.
- No person has tested the grid with a screen reader. No disabled user has tested it. Whether it works well in practice is not known.

## What was checked automatically

### axe-core

`e2e/accessibility.spec.ts` runs axe-core 4.14.1 through Playwright with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`. The WCAG 2.2 tag adds one rule, target size (2.5.8). It scans the 14 demo pages and 31 other states of the React grid, and 23 states of the custom element, one of them a check that axe reaches inside its shadow root. The full list is in [Scan coverage and results](CONFORMANCE.md#scan-coverage-and-results). Any violation fails the test, and no rule is excluded.

Result: 68 of 68 pass in each of Chromium, Firefox and WebKit.

What this does not show:

- axe finds only the faults a program can see. It cannot tell whether a label makes sense, whether the reading order is sensible, or whether a keyboard route is usable.
- For target size it measures what it can, and it cannot judge every exception.
- The React devtools panel, a compound filter expression and some demo routes are not scanned.

### Layout checks

- `e2e/reflow-text.spec.ts`: a 320 pixel wide view, the WCAG 1.4.12 text spacing overrides, and larger text with `--cg-font-size`.
- `e2e/focus-not-obscured.spec.ts`: the active cell stays clear of the left and right pinned columns while arrowing across.

### Colour contrast of the themes

`packages/react/src/__tests__/theme-contrast.test.ts` reads the stylesheet and computes WCAG 2 contrast ratios for each of the seven themes. Translucent colours are composited over the surface under them.

- 14 text pairs must reach 4.5 to 1. They include body text on plain, striped, hovered, selected, group, pinned, surface and elevated rows, muted text on four of those, the header text, accent text on rows and on selected rows, and the primary button text.
- 2 focus ring pairs must reach 3 to 1: the ring on rows and on surfaces.
- All pass. The list of known failures in the test is empty.

Limits:

- Liquid glass has translucent surfaces over whatever is behind the grid. Only the primary button pair is checked for it. Its other pairs depend on the page and cannot be measured from the stylesheet.
- Custom themes are not checked. A theme you write can fail.
- Only the pairs in the list are measured. Text over a user supplied cell colour, chart colours and status badges that apps style themselves are not.
- The test does not look at non-text contrast other than the focus ring.

### ARIA attributes in unit tests

Vitest tests in jsdom assert that the roles and attributes in [Accessibility semantics](KEYBOARD.md#accessibility-semantics) are present: `grid` or `treegrid`, row and column counts and indexes, `aria-sort`, `aria-selected`, `aria-expanded`, `aria-activedescendant`, labels on checkboxes, popover roles and the live region messages. These tests check that the code sets the attributes. They do not check what a screen reader says.

### Reduced motion and forced colours

The stylesheet has a `prefers-reduced-motion: reduce` rule that cuts animations to 0.01 ms, and `forced-colors: active` rules for the active cell and the selection. These are read from the stylesheet. No test turns the media features on and checks the page.

## What has not been tested by people

- No screen reader pass. NVDA, JAWS, VoiceOver, TalkBack and Narrator have not been used on the grid by the maintainers or by anyone who reported back. The ARIA design follows the grid pattern, but how each reader announces it is unknown.
- No keyboard-only walkthrough by someone who depends on it.
- No test with switch devices, voice control, magnification or high contrast mode on a real system.
- No test with disabled users.
- Touch input has been tested only with Playwright's touch emulation, and not on real phones and tablets.
- The Arabic and Simplified Chinese translations have not been read by native speakers. See [Languages](#languages).

## Known gaps

The full list, with the criteria each affects, is under [Known issues](CONFORMANCE.md#known-issues) in the conformance report. In short:

- No screen reader testing yet.
- Two drags have no route of clicks, listed below.
- At 320 pixels, the open side bar leaves the rows about 1 pixel wide.
- Extra text spacing can cut header titles. The full text stays in the DOM and in `title`.
- Element cell tooltips use the browser's `title`, which shows on hover only.
- The active cell's id exists only while its row is drawn.
- The formula input's `aria-label` is fixed English text.

## WCAG 2.2 level A and AA, criterion by criterion

Every criterion is rated, with its evidence, in the [conformance report](CONFORMANCE.md).

## Pointer alternatives to dragging

WCAG 2.2 criterion 2.5.7 asks for a way to do every drag with a single pointer and no dragging, such as clicks or taps, unless the drag is essential. A key route does not meet it. This table lists each drag, the clicks that do the same, and the test. "Both" is the React grid and the custom element. Rows marked "existing" had their route before this was checked, and the test shows it works.

| Drag | Grid | Route of clicks | Test |
| --- | --- | --- | --- |
| Move a column by its header | Both | Column menu: Move left, Move right | `pointer-alternatives` |
| Resize a column by its edge | Both | Column menu: Set width, which opens a number box. Double click on the edge autosizes (existing). | `pointer-alternatives` |
| Drag a header to the edge to pin it (`dragToPin`) | React | Column menu: Pin left, Pin right, Unpin (existing) | `grid-parity`, `cobalt-grid.interaction` |
| Drag a header out to hide it (`dragToHide`) | React | Column menu: Hide column (existing) | `grid-parity` |
| Drag a header to the group panel | Both | Column menu: Group by (existing). The element needs `group-panel`. | `p2-columns`, `group-menu-part` |
| Drag a row by its handle, by any part of it, or by press and hold (`enableRowDrag`) | Both | Cell menu: Move row up, Move row down. Locked rows are stepped over and a sort or group turns the entries off. | `pointer-alternatives`, `row-extras` |
| Drag rows to another grid (`rowDragGroup`) | Both | Cell menu with `enableRowActions`: Cut rows in one grid, Paste rows above or below in the other (existing) | `row-extras` |
| Drag rows onto a group or a parent (`rowDragInto`) | Both | Change the cell the drop would set: the group column, or the parent id | `cell-editing` |
| Resize a row by its bottom edge (`enableRowResize`) | Both | Cell menu: Make row taller, Make row shorter, Reset row height | `pointer-alternatives` |
| Drag the fill handle | Both | Cell menu: Fill down, Fill up, Fill right, Fill left. They show when the selection has more than one row or column along that way. | `pointer-alternatives` |
| Select a range by dragging over cells | Both | Click a cell, then Shift and click another (existing, mouse and pen). Column and row checkboxes select whole columns and rows. See the gap below for a finger. | `cobalt-grid.interaction` |
| Drag the corner handles of a selection (touch) | Both | None for a finger. See the gap below. | none |
| Drag a cell range out, or drop text or a file on a cell (`enableCellDragOut`, `enableCellDrop`) | React | Cell menu: Copy, Paste (existing) | `cell-dnd` |
| Drop a file to import it (`fileImport`) | Both | The app's own file input, with `api.importFile` or `element.importFile`. A file comes from outside the page, so the grid has no control for it. | `file-import` |
| Drag a column in the side bar columns panel | Both | The Move up and Move down buttons, and the buttons that group or add a value (existing) | `panels`, `sidebar-part` |
| Drag a field in the pivot panel | Both | The area list beside each field, and the up and down buttons (existing) | `pivot-panel`, `pivot-part` |
| Reorder group and column pills (filter pills) | Both | Column pills: the column menu Move left and Move right. Group pills: remove one and add it again from the list, which sets the order. | `pointer-alternatives`, `filter-tools-grid` |
| Drag a pinned area edge (`resizablePinnedAreas`) | Both | Column menu of a pinned column: Widen pinned area, Narrow pinned area. Double click on the edge collapses it (existing). | `pointer-alternatives` |
| Pull to refresh | Both | Cell menu: Refresh, when `onRefresh` is set or the element has `pull-to-refresh` | `pointer-alternatives` |
| Swipe a row for its buttons | Both | Cell menu: Row actions (existing) | `touch-gestures`, `editing-tools` |
| Drag a progress bar in a cell | Both | A click on the bar sets the value where it lands (existing) | `edit-extras` |
| Scrub the index bar | Both | A click on a letter (existing) | `row-extras` |
| Drag a Kanban card to another lane or swimlane | Both | The card box has the lane and swimlane lists (existing). It needs `onEditItem`. | `kanban-board`, `kanban-part` |
| Drag a Kanban card to another place in its lane | Both | None. See the gap below. | none |
| Drag a Gantt bar | Both | The task box has the dates (existing, needs `onEditItem`). The small arrows on a wide bar move it by a day (existing). | `gantt-editing`, `gantt-edit-part` |
| Drag a Gantt bar edge, its progress handle | Both | The task box has the dates and the percent complete (existing, needs `onEditItem`) | `gantt-editing`, `gantt-progress` |
| Drag from a Gantt link handle to another bar | Both | A click on the handle opens the Link to box (existing) | `gantt-editing`, `gantt-edit-part` |
| Drag or resize a calendar event | Both | A click opens the event box with its dates and times (existing, needs `onEditItem`) | `view-editing`, `calendar-part` |
| Drag a sheet tab (workbook) | React | Right click or press and hold on the tab: Move left, Move right (existing) | `cobalt-workbook` |

The routes for a column, a row and a cell are entries in menus the grid already had, so they use the menu's keys too. A key is not enough for 2.5.7 alone, but it is the route for 2.1.1, and each row of the table has one in [KEYBOARD.md](KEYBOARD.md).

Two gaps remain.

- **A finger cannot extend a selection without the corner handles.** Shift and click is a key with a click, and a finger has no Shift key. The corner handles are drags. A tap on a column header or a row checkbox selects that column or row, but a block of cells in between has no tap route.
- **A Kanban card cannot be put in another place in its lane by clicks.** Alt and Up or Down move it from the keyboard. With the lane lists in the card box a card can go to another lane, where it lands last.

## Languages

The grid ships 33 language packs and supports right-to-left layouts, which use logical CSS properties. Native speakers have reviewed 31 packs. Arabic and Simplified Chinese are not reviewed yet. Each pack records its status in `LOCALE_REVIEW`. See [localeText keys](API.md#localetext-keys) and [TRANSLATING.md](TRANSLATING.md). Check an unreviewed pack before you ship it to people who read that language.

## How to repeat the checks

```sh
# axe and the layout checks, one browser at a time, on a port of your choice
E2E_PORT=5415 npx playwright test e2e/accessibility.spec.ts e2e/reflow-text.spec.ts e2e/focus-not-obscured.spec.ts e2e/pointer-alternatives.spec.ts --project=chromium

# theme contrast and ARIA unit tests
npx vitest run theme-contrast
npx vitest run packages/react
```

Repeat with `--project=firefox` and `--project=webkit`.

## If you find a fault

Open an issue with the page, the browser, the assistive technology and what you expected. A report from a person who uses a screen reader is worth more than any scan here.
