# Accessibility report

This is what the checks in this repository show against WCAG 2.2 level AA, and what they do not. It is not a conformance claim. Nobody has audited Cobalt Grid against the full standard.

The date of the figures is the 1.3.0 code plus the work on the `integration/roadmap` branch. Re-run the commands in [How to repeat the checks](#how-to-repeat-the-checks) before you rely on a number.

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
- The translations in `packages/react/src/locales` have not been read by native speakers. See [Languages](#languages).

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
| 2.4.3 Focus order | Not tested by a person. | Not tested |
| 2.4.7 Focus visible | Active cell outline and focus ring in the stylesheet. Ring contrast is measured. | Tool, partly |
| 2.4.11 Focus not obscured | Pinned columns and sticky headers may cover a focused cell. The grid scrolls it into view. Not tested. | Not tested |
| 2.5.7 Dragging movements | Column moving and resizing have key routes. Other drag features, such as row drag and the fill handle, have not been checked one by one for a single-pointer or key route. | Code, partly |
| 2.5.8 Target size, minimum | One failure found, above. | Tool, fails on one page |
| 3.2.6 Consistent help | No help feature. | Not applicable |
| 3.3.1 Error identification | Invalid cells have `aria-invalid` and a `title`. Not announced. | Code, partly |
| 3.3.7 Redundant entry | Not tested. | Not tested |
| 3.3.8 Accessible authentication | The grid has no sign-in. | Not applicable |
| 4.1.2 Name, role, value | axe. | Tool |
| 4.1.3 Status messages | A polite live region announces sorting, filtering, column moves, edits, undo and redo, and the size of a selection. Validation messages are not announced. | Code, partly |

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
