# Accessibility report

This is what the checks in this repository show against WCAG 2.2 level AA, and what they do not. It is not a conformance claim. Nobody has audited Cobalt Grid against the full standard.

The figures come from the code on the `integration/roadmap` branch. Re-run the commands in [How to repeat the checks](#how-to-repeat-the-checks) before you rely on a number.

## Short version

- An automated scan finds no violations of the WCAG 2.0 and 2.1 A and AA rules it knows, on 14 demo pages and 2 open menus, in Chromium.
- A one-off scan with the WCAG 2.2 rule set finds one failure: the 24 pixel target size on the multi-view demo. The permanent suite does not include that rule set yet.
- The built-in themes pass the text and focus ring contrast pairs listed below. The liquid glass theme is only partly measurable.
- Unit tests check the ARIA roles and attributes the grid sets.
- No person has tested the grid with a screen reader. No disabled user has tested it. Whether it works well in practice is not known.

## What was checked automatically

### axe-core on the demo pages

`e2e/accessibility.spec.ts` runs axe-core through Playwright. It opens each of the 14 demo pages, waits for the grid to paint, and scans with the tags `wcag2a`, `wcag2aa`, `wcag21a` and `wcag21aa`. It also scans the open column menu and the open cell menu. Any violation fails the test.

Result on Chromium: 16 of 16 pass.

What this does not show:

- axe finds only the faults a program can see. It cannot tell whether a label makes sense, whether the reading order is sensible, or whether a keyboard route is usable.
- It scans each page once, in one state. Editors, the chart, the filter builder and most other menus are not scanned open.
- Only Chromium was run for this report.

### WCAG 2.2 rules

The WCAG 2.2 tag for axe adds one rule, target size (2.5.8). It is not in the permanent suite. A one-off run with the tag added gave:

| Page | Result |
| --- | --- |
| 12 of the 13 demo pages there were at the time, and the 2 menus | No violations |
| multiview | `target-size` on 8 buttons, for example the "Shift 1 day earlier" button |

This is a known failure. The criterion asks for 24 by 24 CSS pixels, or enough spacing around smaller targets. Axe flags what it can measure. It cannot judge the exceptions.

The other new 2.2 criteria are not checked by any tool in the repository. See the table below.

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
- The translations in `packages/react/locales-src` have not been read by native speakers. See [Languages](#languages).

## Known gaps

From the notes in [Keyboard and mouse](KEYBOARD.md#accessibility-semantics) and the feature matrix:

- Header cells are not in the Tab order. They are reached with the arrow keys from the body.
- The active cell's id exists only while its row is drawn. After it scrolls far from view, `aria-activedescendant` points at nothing until the row returns.
- The formula input's `aria-label` is fixed English text. The toolbar's label comes from `localeText` (`toolbarLabel`).
- Cell validation messages are in the `title` attribute and are not announced.
- Targets on the multi-view demo are under 24 pixels, as above.
- The chart and the view components have their own fixed English text.

Some of these may be closed on the current branch. The documents above say which.

## WCAG 2.2 level AA, criterion by criterion

This table covers the criteria that most affect a data grid. It is not all 55 level A and AA criteria. "Tool" means an automated check in this repository. "Code" means the behaviour is in the source and documented, but only unit tests cover it. "Not tested" means nobody has checked.

| Criterion | Evidence | Status |
| --- | --- | --- |
| 1.1.1 Non-text content | axe on 15 pages. Progress, rating and sparkline cells have text labels. | Tool |
| 1.3.1 Info and relationships | axe. Grid, row, cell and header roles set in code. Whether the structure reads well in a screen reader is not known. | Tool, partly |
| 1.3.2 Meaningful sequence | Not tested. | Not tested |
| 1.3.4 Orientation | The grid does not lock orientation. Not tested on a device. | Not tested |
| 1.4.1 Use of colour | Not tested. Colour rules that an app sets on cells are the app's to check. | Not tested |
| 1.4.3 Contrast, minimum | Theme contrast test, axe colour rule on the pages. | Tool, with the limits above |
| 1.4.4 Resize text | Not tested with browser zoom or text size changes. The sheet zoom is a separate feature. | Not tested |
| 1.4.10 Reflow | Not tested. A grid scrolls in two directions by design. | Not tested |
| 1.4.11 Non-text contrast | Focus ring pairs only. | Tool, partly |
| 1.4.12 Text spacing | Not tested. Fixed row heights may clip text. | Not tested |
| 1.4.13 Content on hover or focus | Not tested. | Not tested |
| 2.1.1 Keyboard | Every action has a key route, listed in [KEYBOARD.md](KEYBOARD.md). No automated check of that claim covers every action. | Code |
| 2.1.2 No keyboard trap | The keys that leave menus and the grid are in [KEYBOARD.md](KEYBOARD.md). Not tested with a tool. | Code |
| 2.4.7 Focus visible | Active cell outline and focus ring in the stylesheet. Ring contrast is measured. | Tool, partly |
| 2.4.11 Focus not obscured | Pinned columns and sticky headers may cover a focused cell. The grid scrolls it into view. Not tested. | Not tested |
| 2.4.3 Focus order | Not tested by a person. `headerButtons` are not in the Tab order. F2 on a header cell moves into them, as in [KEYBOARD.md](KEYBOARD.md#header-navigation). | Code, partly |
| 2.5.1 Pointer gestures | The only gestures that follow a path are the swipe of a row, pull to refresh and press and hold then drag. Each has a click route in the cell menu. The grid has no pinch or other multi-point gesture. | Code |
| 2.5.7 Dragging movements | Every drag has a route of clicks, listed in [Pointer alternatives to dragging](#pointer-alternatives-to-dragging). Two gaps are named there. | Code, partly |
| 2.5.8 Target size, minimum | One failure found, above. | Tool, fails on one page |
| 3.2.6 Consistent help | No help feature. | Not applicable |
| 3.3.1 Error identification | Invalid cells have `aria-invalid` and a `title`. Not announced. | Code, partly |
| 3.3.7 Redundant entry | Not tested. | Not tested |
| 3.3.8 Accessible authentication | The grid has no sign-in. | Not applicable |
| 4.1.2 Name, role, value | axe. | Tool |
| 4.1.3 Status messages | A polite live region announces sorting, filtering, column moves, edits, undo and redo, and the size of a selection. Validation messages are not announced. | Code, partly |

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

The grid ships text in several languages and supports right-to-left layouts. Right-to-left layouts use logical CSS properties. The wording in every non-English pack was written without review by native speakers. Check any pack before you ship it to people who read that language. See [localeText keys](API.md#localetext-keys).

## How to repeat the checks

```sh
# axe, on a port of your choice
E2E_PORT=5415 npx playwright test e2e/accessibility.spec.ts --project=chromium

# theme contrast and ARIA unit tests
npx vitest run theme-contrast
npx vitest run packages/react
```

To see the WCAG 2.2 rule, add `'wcag22aa'` to the tag list in `e2e/accessibility.spec.ts`.

## If you find a fault

Open an issue with the page, the browser, the assistive technology and what you expected. A report from a person who uses a screen reader is worth more than any scan here.
