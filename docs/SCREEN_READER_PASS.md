# Screen reader pass

A script for one person to test Cobalt Grid with real screen readers in about two hours. It is roadmap item 2.2 in [ROADMAP.md](../ROADMAP.md), Sprint 1. The results feed item 8.16, the update of [CONFORMANCE.md](CONFORMANCE.md).

Every "Say" entry below was checked against the code. The attribute or message it comes from is named. Role words such as "grid", "button" or "checkbox" are the reader's own wording, so a different word for the same role is a pass.

## What you need

| Item | Detail |
| --- | --- |
| Mac | VoiceOver with Safari. |
| Windows | NVDA with Firefox. Chrome too, if time allows. |
| Time | VoiceOver 45 minutes, NVDA with Firefox 45 minutes, setup and write-up 30 minutes. Chrome only repeats the steps that failed or were unclear. |
| Output | This file, filled in, with the results template at the end. |

Record these before you start.

| Setup | Operating system and version | Reader and version | Browser and version | Speech settings |
| --- | --- | --- | --- | --- |
| VO | | | | |
| NVDA FF | | | | |
| NVDA Chrome | | | | |

Also record where the pages came from: the live demo address and the date, or the commit from `git rev-parse HEAD` on a local run. The live demos may lag the branch. If a step fails on the live site, repeat it locally before you report it.

## Keys you need

The grid has its own keys, listed in [KEYBOARD.md](KEYBOARD.md). On a Mac, Cmd works wherever Ctrl is named. In nearly every step you use the grid's own keys. The reader's table commands are tested once, in step B7.

### VoiceOver on macOS with Safari

| Task | Keys |
| --- | --- |
| Start or stop VoiceOver | Cmd + F5 |
| VO key | Ctrl + Option |
| Move to the next or previous item | VO + Right or Left |
| Go into a group or a table | VO + Shift + Down |
| Come out of it | VO + Shift + Up |
| Move by cell inside a table | VO + arrow keys, after going in |
| Open the rotor | VO + U |
| Open the caption panel to read what was spoken | VoiceOver Utility, Visuals, Show caption panel |

Browse versus forms: VoiceOver has no mode switch. Keys go to the page when focus is on a control and to VoiceOver when VO is held. The grid takes plain arrow keys while it has focus. If Tab skips the grid, turn on "Press Tab to highlight each item on a webpage" in Safari, Settings, Advanced, and note it as a finding.

### NVDA on Windows with Firefox or Chrome

| Task | Keys |
| --- | --- |
| NVDA key | Insert, or Caps Lock |
| Switch browse mode and focus mode | NVDA + Space |
| Say what is focused | NVDA + Tab |
| Read from the cursor | NVDA + Down |
| Move by table cell, in browse mode | Ctrl + Alt + arrow keys |
| List elements on the page | NVDA + F7 |
| Show what NVDA says as text | NVDA menu, Tools, Speech Viewer |

Browse versus focus mode: NVDA should switch to focus mode on its own when Tab lands on the grid or an editor, and say so with a sound. If it does not, press NVDA + Space and record that as a finding. Press NVDA + Space again to go back to browse mode before you read page text.

Turn on the Speech Viewer for NVDA and the caption panel for VoiceOver. They let you copy exact wording into the notes.

## Pages

The live demos are at <https://conorarmstrong.github.io/cobalt-grid/>. Each demo is a hash route, so the address is the base plus `#/` and the id. A query goes before the hash.

| Route | Demo | Used in |
| --- | --- | --- |
| `#/` | Overview, with floating filters, row selection, find and a sparkline | A2, A3, A4, B1 to B7, C1 to C3, F1 to F5, G5 |
| `#/trading` | Live trading desk, with column bands and a pinned column | B8, G4 |
| `#/million` | One million rows | none |
| `#/server` | Server-side rows | J5 |
| `#/server-edit` | Server-side editing | none |
| `#/totals` | Group and grand totals | G1, G2 |
| `#/wrap` | Wrapped text | none |
| `#/rtl` | Right to left | none |
| `#/columns` | Column groups and types | none |
| `#/spreadsheet` | Formulas, with the formula bar | J6 |
| `#/import-export` | Excel in, Excel out | none |
| `#/workbook` | Workbook tabs | none |
| `#/editing` | Editing | D1 to D7, E1, E2 |
| `#/pivot` | Pivot, group and chart | none |
| `#/pivot-panel` | Pivot panel | J1 |
| `#/tree` | Tree and master-detail | G3 |
| `#/mail` | Mail | none |
| `#/multiview` | Kanban, Gantt, calendar | I1 to I7 |
| `#/themes` | Themes and Web Component, the custom element | none |
| `#/theme-builder` | Theme builder | none |
| `#/ai` | AI audit and migration | none |
| `?v=numbers&page=1#/rows` | Row features, with paging. Hidden from the menu, so use the address. | J4 |
| `#/records`, `#/touch` | Hidden. Not used here. | none |

Four things have no live page. Run them locally.

| Needed for | Page | How |
| --- | --- | --- |
| A named grid, side bar, tooltips and pinned right column in React | `/e2e-a11y.html` and `/e2e-panels.html?open` | Run `npm install` once, then `npm run dev`. Open <http://localhost:5173/e2e-a11y.html> and <http://localhost:5173/e2e-panels.html?open>. These test pages are served by the dev server only. |
| The custom element, the chat panel and plain-language chips | `element-a11y.html`, `element-view-modes.html?mode=chat`, `element-plain-language.html` | Run `npm run build:packages`. Make a folder, copy `e2e/fixtures/element-a11y.html`, `e2e/fixtures/element-view-modes.html`, `e2e/fixtures/element-plain-language.html` and `packages/web-components/dist/cobalt-grid.bundle.js` into it. In the folder run `python3 -m http.server 8090`. Open <http://localhost:8090/element-a11y.html>, <http://localhost:8090/element-view-modes.html?mode=chat> and <http://localhost:8090/element-plain-language.html>. |

The React grid has no live demo of the side bar, tooltips, chat or plain-language filter, so those steps need the local pages. If you cannot run them, record NA and say why.

## How to mark a step

Write one of these in the VO and NVDA columns.

| Mark | Meaning |
| --- | --- |
| P | Pass. The reader said what the Say column lists, or an equal. |
| F | Fail. Silence, the wrong thing, a stale cell, or a state you could not find. |
| NA | The page or reader could not do the step. Say why in Notes. |

In Notes put the exact words the reader spoke, the key you pressed, and for NVDA in Chrome write `Cr:` and the mark. Steps in **bold** are core. If you run short of time, do the core steps first.

A silent result on a step marked "known gap" is expected from the code. Still mark F. The point of the pass is to know.

## A. Entering the grid, its name and leaving it

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **A1** | On the local `e2e-a11y.html`, press Tab until focus enters the grid. | The name "Records", then the grid role. If the reader gives sizes, 61 rows and 15 columns. Comes from the `aria-label` prop, `role="grid"`, `aria-rowcount` and `aria-colcount`. | 4.1.2, 2.4.6, 1.3.1 | | | |
| **A2** | On the live `#/` demo, press Tab until the reader says grid. | The grid role. The demo sets no `aria-label`, so no name is expected. Write down exactly what is said. A silent name here is the demo's gap, and the note tells us to fix the demo. | 2.4.6, 4.1.2 | | | |
| A3 | With no cell active, press Down arrow. | The first cell of the first drawn row becomes active and its text is said. A selection checkbox column makes that cell "Select row". | 4.1.2, 2.4.3 | | | |
| A4 | Press Tab, then Shift + Tab. | Focus leaves the grid to the next control, then comes back. No trap. | 2.1.2, 2.4.3 | | | |

## B. Moving by cell, headers and bands

Use the live `#/` demo unless a step says otherwise.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **B1** | Click a body cell, or arrow onto one. Press Right arrow three times. | Each cell's text. You can also tell which column you are in, because the reader says the column header or you can ask for it. The cell has `role="gridcell"` and `aria-colindex`. | 1.3.1, 4.1.2 | | | |
| **B2** | Press Down arrow three times. | Each cell's text, with the row position if the reader gives it. The row has `role="row"` and `aria-rowindex`. | 1.3.1, 4.1.2 | | | |
| B3 | Press Page Down twice, then Ctrl + Up, then Ctrl + Down. | Every landing cell is said, though rows are drawn and removed as you scroll. Ctrl + Down lands on the last row. A silent landing is a fail. | 1.3.2, 4.1.2 | | | |
| **B4** | From the first body row press Up arrow until you hear a column title. In the Overview the floating filter row comes first, then the header row. | The title as a column header. When the column is sorted the reader says so, from `role="columnheader"` and `aria-sort`. | 1.3.1, 2.4.6, 4.1.2 | | | |
| B5 | On the header row press Right, Left, End and Home. Press Down until you are back in the body. | Each title is said. Down passes the floating filter row and lands on the first body row in the same column, and the cell is said. | 2.4.3, 2.4.6 | | | |
| B6 | In the body, press End, then Left until you reach the "12-month usage" column. | The sparkline cell. The code gives it `role="img"` and the label "Sparkline". It names the object and not the data, so write down what you can tell about the trend. Known gap. | 1.1.1 | | | |
| B7 | Use the reader's own table commands. VoiceOver: VO + Shift + Down to go in, then VO + arrow keys. NVDA: browse mode, then Ctrl + Alt + arrow keys. | Cells read with their column names. Only the rows drawn are reachable, so note how far you got. Write down whether headers are read. | 1.3.1, 1.3.2 | | | |
| B8 | On `#/trading`, press Pause stream if it is running. Click a body cell, press Up until you are above the header row, then press Right until you reach a band over several columns. Ticker's own band has one column and does not collapse. Press Enter, then Enter again. | The band "Instrument" as a column header that spans several columns, with an expanded state, from `aria-colspan` and `aria-expanded`. Enter says "Instrument collapsed". Enter again says "Instrument expanded". The words come from `announceGroupCollapsed` and `announceGroupExpanded`. | 1.3.1, 4.1.2, 4.1.3 | | | |

## C. Sort state

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **C1** | On the Overview, move to the Company header cell as in B4. Press Enter. | The live region says "Sorted by Company ascending", from `announceSorted`. | 4.1.3 | | | |
| **C2** | Press Enter twice more. | "Sorted by Company descending". Then "Sort cleared", from `announceSortCleared`. | 4.1.3 | | | |
| C3 | Press Enter once so the column is sorted. Press Right, then Left to return to the header. | The header is said as sorted ascending, from `aria-sort="ascending"`. | 4.1.2, 1.3.1 | | | |

## D. Editing and validation

Use the live `#/editing` demo. The Name column is editable. Press Right once from the ID cell.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **D1** | Press F2 on a Name cell. | An edit field named "Name", holding the cell text. NVDA should go to focus mode. The input has `aria-label` set to the column title. | 4.1.2, 3.3.2 | | | |
| **D2** | Type "Nora", press Enter. | "Name set to Nora" in the live region, from `announceEdited`. Focus moves down and that cell is said. | 4.1.3, 4.1.2 | | | |
| D3 | Press F2, type "zz", press Escape. | Nothing is said about an edit. The old text comes back and focus is back on the cell, which is said. | 2.4.3, 4.1.2 | | | |
| D4 | Move to Budget. Press F2, type "5k", press Enter. | "Budget set to 5000". The column's parser turns "5k" into 5000. | 4.1.3, 3.3.2 | | | |
| D5 | Move to Team. Press F2, type "Fin". Press Down arrow until Finance is highlighted, then Enter. | A combobox. A status such as "1 options", from `searchResults`. After Enter, "Team set to Finance". | 4.1.2, 4.1.3, 3.3.2 | | | |
| **D6** | Move to Budget. Press F2, type "-5", press Enter. This is the default `invalidEdits` of `keep`. | "Budget set to -5. Invalid: " followed by the message of the cell, such as "must be 0 or more". The words come from `announceEditedInvalid`. The cell has `aria-invalid` and the message in `title`. Move away and back. Write down whether the reader says invalid. | 3.3.1, 1.3.1 | | | |
| **D7** | Open `?invalid=block#/editing`. Move to Budget. Press F2, type "-5", press Enter. Then press Escape. | The editor stays open. The live region says the validator's message, "The budget cannot be negative", through the grid notice. Escape restores the old value. | 3.3.1, 3.3.3, 4.1.3 | | | |

## E. Selection and undo

Stay on `#/editing`.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **E1** | Click a Name cell. Press Shift + Down twice. Wait half a second. Press Shift + Right. | "3 cells selected, 3 by 1", then "6 cells selected, 3 by 2". It comes a quarter of a second after the selection stops, from `announceSelection`. | 4.1.3 | | | |
| **E2** | Press Escape. Edit a Name cell as in D2. Press Ctrl + Z. Then press Ctrl + Y. | "Undone", then "Redone", from `announceUndone` and `announceRedone`. | 4.1.3, 3.3.4 | | | |

## F. Menus, filters, find and context menu

Use the live `#/` demo.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **F1** | Focus the Company header cell. Press Alt + Down. Press Down arrow twice. Press Escape. | A dialog named "Company" opens. Focus is on a menu item, first "Sort ascending". Each item is said as a menu item. The section tabs say which is selected. Escape closes it and the header cell is said again. | 4.1.2, 2.4.3, 2.1.2 | | | |
| **F2** | Open the column menu again. Press Shift + Tab to the tabs. Press Enter on "Filter". | "Filter" as a tab, selected. Inside, "Values" and "Condition" are tabs. Every control has a spoken name, such as "Search values" and "Condition". Escape closes it and focus returns to the header. | 4.1.2, 3.3.2 | | | |
| **F3** | From the first body row press Up once to reach the floating filter row. Press Enter, type "a". Press Escape. | The cell is said, then an input named "Filter Company". Typing says "n rows shown" in the live region, from `announceFiltered`. Escape returns to the filter cell. | 3.3.2, 4.1.3, 3.2.2 | | | |
| F4 | Click a body cell. Press Ctrl + F. Type "e". Press Enter, then Escape. | A search region named "Find in grid", focus in an edit field with the same name. A status says "1 of n", then "2 of n" after Enter. Escape closes the bar and the active cell is said. | 3.3.2, 4.1.3, 2.4.3 | | | |
| F5 | On a body cell press Shift + F10. On a Mac laptop use Fn + Shift + F10. Press Down arrow, then Escape. | A dialog named for the column opens with menu items such as "Copy". Escape closes it and focus returns to the cell, which is said. | 4.1.2, 2.4.3 | | | |

## G. Groups, trees, pinned columns and row selection

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **G1** | On `#/totals`, move to a group row. Press Enter, then Enter again. | The group row, with its level 1 and its expanded state. After Enter the reader says the group and that it collapsed, such as "Region Europe collapsed". Enter again says "Region Europe expanded, 12 rows", from `announceGroupExpandedCount`. A tree row or a detail row says its first column and "expanded" or "collapsed". The code also sets `aria-level` and `aria-expanded` on the row. If you hear nothing about the state, that is a fail and a likely 4.1.2 finding. | 1.3.1, 4.1.2 | | | |
| G2 | Press Down through the group to its total row, then press Ctrl + Down to the end. | The text of the total row and the grand total row. The grand total is a pinned row with no `aria-rowindex`. Write down whether the reader tells you it is a total. | 1.3.1, 1.3.2 | | | |
| **G3** | On `#/tree`, in the Organisation grid, move to the first cell of a row that has children. Press Enter. Press Down arrow. | The row's level and expanded state, from `aria-level` and `aria-expanded`. After Enter the children appear. Down lands on a child at a deeper level. | 1.3.1, 4.1.2 | | | |
| G4 | On the local `e2e-a11y.html`, click the first cell. Press Home, then Right twice, then End. | The columns come in screen order. The first two are pinned left. End lands on "Total", pinned right, as column 15. Each landing is said with its header. On `#/trading` the Ticker column is pinned left. | 1.3.2, 2.4.3 | | | |
| **G5** | On the Overview, move to the first column. Press Space. Press Up to the header row and listen. | "Select row" as a checkbox. After Space it is checked and the row is selected, from `aria-selected`. In the header, the box is named "Select all rows". Write down whether the reader says how many rows are selected. | 4.1.2, 1.3.1 | | | |

## H. Side bar and tooltips

Use the local `e2e-panels.html?open`.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **H1** | Press Tab from the grid until you reach the side bar. Move through it. Press Escape inside the panel. | A toolbar named "Side bar", then a button "Columns" that says it is expanded. The panel is a region named "Columns". Controls have names such as "Move up: Name" and "Group by: Name", with pressed state. Escape closes the panel, focus returns to the "Columns" button, and it says collapsed. | 4.1.2, 2.4.3, 1.3.1 | | | |
| H2 | Use the arrow keys to reach the first row, Name column, the one with long text. Wait one second. Press Escape. | The cell has a description with the full text, from `aria-describedby` and `role="tooltip"`. Escape hides it and focus stays on the cell. | 1.4.13, 4.1.2 | | | |

## I. Kanban, Gantt and calendar

Use the live `#/multiview`.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| I1 | Tab to the view buttons. Press Space on Kanban. | Each button is a toggle with its name and a pressed state, from `aria-pressed`. | 4.1.2 | | | |
| **I2** | In Kanban, press Tab until you reach the first card. | On entering, the reader says the groups, "Board" and a lane with its name and card count, such as "Todo, 4 cards", from `kanbanLaneLabel`. A card is a button named by its text. | 1.3.1, 4.1.2 | | | |
| **I3** | On a card press Enter. Move through the box. Press Escape. | A dialog with the heading as its name, "Edit item". Fields have labels. Save and Cancel are buttons. When the lane holds two cards or more there is a group "Position in lane" with "Move up" and "Move down". Escape closes it. | 4.1.2, 3.3.2, 2.5.7 | | | |
| I4 | On a card press Alt + Right. | The live region says "title moved to lane", from `kanbanMoved`. | 4.1.3, 2.5.7 | | | |
| I5 | Press Gantt. Tab to the first task bar. Press Down arrow. | Each bar is a button named like "Title (5d · 40%)" followed by "drag horizontally to reschedule", from `ganttBarTitle`. Down moves to the next bar. | 4.1.2, 2.5.7 | | | |
| I6 | On a bar press Enter. Press Escape. Press L, then Escape. Press Right arrow once. | Enter opens the task box, a dialog named "Edit item". L opens a dialog named "Link title to..." with "Task" and "Link type" fields. Right arrow moves the bar one day and, about a quarter of a second after the key, the chart says "title moved to 8 December to 12 December", with the dates in the language of the grid. Alt + Shift + Right says "title now runs" and the new dates. Alt + Up says "title: 50% complete". | 4.1.2, 3.3.2, 4.1.3 | | | |
| I7 | Press Calendar. Tab to an event. Press Enter, then Escape. Press Alt + Right. | An event is a button named "title, date", from the event `aria-label`. Enter opens the event box. Alt + Right moves the event a day and says "title moved to date", in the React calendar and in the element. | 4.1.2, 4.1.3, 2.5.7 | | | |

## J. Pivot, chat, chips, paging, server-side and the formula bar

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **J1** | On `#/pivot-panel`, Tab into the panel. Change the area of a field with its select. Press the "Move up" button of a field. | A region "Pivot fields". A switch "Pivot". Each select is named "Area for Region". The areas are groups named Rows, Columns and Values. A change says "Region moved to Columns", from `announcePivotMoved`. | 4.1.2, 3.3.2, 4.1.3 | | | |
| **J2** | On the local `element-view-modes.html?mode=chat`, Tab to the "Ask the grid" button. Press Enter. Type "north". Press Enter. | A dialog named "Ask the grid". Focus goes to the box named "Ask about your data". A "Thinking" status. The log is a polite live region and says "You" with your text, then "Assistant" with "Showing the North team." An Undo button follows the filter step. Escape closes and focus returns to the button. | 4.1.2, 4.1.3, 3.3.2 | | | |
| **J3** | On the local `element-plain-language.html`, find the box named "Ask in plain words". Type "region is EMEA and revenue over 100k". Press Enter. | A status says "Applied:" followed by the summary. The chips are hidden from the reader, so the summary is heard once. An Undo button is present. | 4.1.3, 1.3.1, 3.3.2 | | | |
| J4 | On `?v=numbers&page=1#/rows`, Tab to the pager. Press Enter on "Next page". Read the page buttons. | A navigation named "Pages". Buttons "First page", "Previous page", "Go to page 2" and so on. The current page is marked, from `aria-current="page"`. The page change is said once, about a quarter of a second after the key, as "Page 2 of 14". The element says the same through the live label of its pager. | 4.1.2, 4.1.3, 1.3.1 | | | |
| J5 | On `#/server`, reload the page with F5 and listen while it loads. Then Tab to the slider named "Simulated latency in milliseconds" and press End. Tab to the "Row 5,000,000" button and press Enter. Press Down arrow. | On the first load the grid has `aria-busy="true"` and a status overlay says "Loading". Pass if you hear "Loading" or the reader reports busy. After the far jump, placeholder rows show while blocks arrive. The code sets no message for them, so write down what you hear. | 4.1.3, 4.1.2 | | | |
| **J6** | On `#/spreadsheet`, click an editable cell in column B. Press Tab or Shift + Tab until the reader says Formula. Type "=SUM(B1:B3)". Press Enter. Click another cell in column B, go back to the box, type "x" and press Escape. | An edit field named "Formula". The preview has the name "Result of the formula". Enter commits to the active cell and returns to the grid with a live "set to" message. Escape restores the cell. The cell address beside the box is plain text and is not announced. | 3.3.2, 4.1.2, 4.1.3 | | | |

## K. The custom element, a spot check

Use the local `element-a11y.html`. The grid is inside a shadow root, so `aria-activedescendant` must work across it.

| ID | Do | Say | WCAG | VO | NVDA | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **K1** | Press Tab until focus enters the grid. | The name "Records" and the grid role, taken from the host `aria-label`. | 4.1.2, 2.4.6 | | | |
| **K2** | Press Right and Down a few times. Press Up to the header row. | Each cell is said as in B1 and B2. The header titles are said as in B4. If cells go silent, shadow DOM is the likely cause. | 1.3.1, 4.1.2 | | | |
| K3 | On a header cell press Enter. | "Sorted by", then the title, then "ascending", through the element's live region. | 4.1.3 | | | |

## After the pass

1. Fill the results template below.
2. Count: 52 steps, 28 of them core. Say how many you ran.
3. Report as set out in "How to report".
4. The maintainer then writes the results up in [KEYBOARD.md](KEYBOARD.md), as roadmap item 2.2 asks, and updates [CONFORMANCE.md](CONFORMANCE.md) as below.

### Feeding CONFORMANCE.md

A criterion is raised to Supports only when every step mapped to it passes in VoiceOver with Safari and in NVDA with Firefox, and the report's remark names the versions. One fail leaves it at Partially Supports. A fail goes into [Known issues](CONFORMANCE.md#known-issues) with its step ID and the words the reader spoke. The row "No screen reader testing" under Known issues is removed or rewritten, and the opening paragraph of the report changes to say a pass was done, with the date and the versions.

| Criterion | Name | Steps |
| --- | --- | --- |
| 1.1.1 | Non-text Content | B6 |
| 1.3.1 | Info and Relationships | A1, B1, B2, B4, B7, B8, C3, D6, G1, G2, G3, G5, H1, I2, J3, J4, K2 |
| 1.3.2 | Meaningful Sequence | B3, B7, G2, G4 |
| 1.4.13 | Content on Hover or Focus | H2 |
| 2.1.2 | No Keyboard Trap | A4, F1 |
| 2.4.3 | Focus Order | A3, A4, B5, D3, F1, F4, F5, G4, H1 |
| 2.4.6 | Headings and Labels | A1, A2, B4, B5, K1 |
| 2.5.7 | Dragging Movements | I3, I4, I5, I7 |
| 3.2.2 | On Input | F3 |
| 3.3.1 | Error Identification | D6, D7 |
| 3.3.2 | Labels or Instructions | D1, D4, D5, F2, F3, F4, I3, I6, J1, J2, J3, J6 |
| 3.3.3 | Error Suggestion | D7 |
| 3.3.4 | Error Prevention | E2 |
| 4.1.2 | Name, Role, Value | A1, A2, A3, B1, B2, B3, B4, B8, C3, D1, D2, D3, D5, F1, F2, F5, G1, G3, G5, H1, H2, I1, I2, I3, I5, I6, I7, J1, J2, J4, J5, J6, K1, K2 |
| 4.1.3 | Status Messages | B8, C1, C2, D2, D4, D5, D7, E1, E2, F3, F4, I4, I6, I7, J1, J2, J3, J4, J5, J6, K3 |

## Results template

Copy this section into an issue or keep it in the file.

```
Tester:
Date:
Source of pages: live demo on DATE, or local commit SHA
Steps run: N of 52. Core steps run: N of 28.

Setups
- VoiceOver VERSION, macOS VERSION, Safari VERSION
- NVDA VERSION, Windows VERSION, Firefox VERSION
- NVDA VERSION, Chrome VERSION (optional)

Totals
- VoiceOver: P n, F n, NA n
- NVDA Firefox: P n, F n, NA n
- NVDA Chrome: P n, F n, NA n

Results
ID | VO | NVDA | Notes (exact words spoken, key pressed)
A1 |    |      |
...

Failures, worst first
1. ID, setup, what you expected, what was said, how often it happened.

Other things you noticed
- Not in a step. For example a control that was unreachable, a wrong order, a noisy region.
```

## How to report

Either way works.

- Open an issue at <https://github.com/conorarmstrong/cobalt-grid/issues>. Title it "Screen reader pass results". Paste the filled template. Attach the whole file if the table is long.
- Send the filled file to the maintainer, who will add the results to the repository.

For a single problem found outside this script, give the page, the browser, the reader and its version, what you did and what you expected. That is the same advice as the [conformance report](CONFORMANCE.md#how-to-report-a-problem).
