# Keyboard and mouse

This page lists every key and pointer action in the React grid, taken from the key handler and the pointer handlers in the source, and then the accessibility attributes it sets. The custom element has the cell navigation and the header navigation, the resize and move keys, and header-click sorting and double-click editing. It also has copy, cut, paste, Delete, undo and redo, Ctrl+D, Space on a row, the Menu key, Shift+F10 and, with `enable-find`, Ctrl+F. See [Not in the element](API.md#not-in-the-element).

On macOS, Cmd works wherever Ctrl is listed. The grid treats the two the same.

Related pages: [API reference](API.md), [Getting started](GETTING_STARTED.md), [Theming](THEMING.md).

## Contents

1. [Focus](#focus)
2. [Navigation](#navigation)
3. [Header navigation](#header-navigation)
   - [Row actions cells](#row-actions-cells)
4. [Selecting cells](#selecting-cells)
5. [Editing](#editing)
6. [Clipboard](#clipboard)
7. [Fill](#fill)
8. [Rows, groups and trees](#rows-groups-and-trees)
9. [Find](#find)
10. [Undo and redo](#undo-and-redo)
11. [Mouse: body](#mouse-body)
12. [Mouse: headers](#mouse-headers)
13. [Menus and popovers](#menus-and-popovers)
14. [What the keyboard cannot do](#what-the-keyboard-cannot-do)
15. [Accessibility semantics](#accessibility-semantics)
16. [Side bar, tooltips and full screen](#side-bar-tooltips-and-full-screen)

## Focus

The scrolling body is one focusable element (`tabindex="0"`). Click a cell, or Tab into the grid, and keys act on the active cell. Keys pressed inside a text input, select or button within the grid, such as a floating filter, are left to that control. The grid does not act on them.

With no active cell, an arrow key activates the first rendered row, first column. Tab with no active cell moves focus on as normal.

## Navigation

| Key | Context | Action |
| --- | --- | --- |
| Arrow keys | Active cell | Move one cell. The grid stops at its edges. |
| Ctrl + Up or Down | Active cell | Jump to the first or last row, same column. |
| Ctrl + Left or Right | Active cell | Jump to the first or last column, same row. |
| Home | Active cell | First column of the row. |
| End | Active cell | Last column of the row. |
| Ctrl + Home | Active cell | First cell of the grid. |
| Ctrl + End | Active cell | Last row, last column. |
| Page Up, Page Down | Active cell | Move by one screen of rows, less one row. |
| Tab | Active cell | Next cell, wrapping to the first cell of the next row. |
| Shift + Tab | Active cell | Previous cell, wrapping to the last cell of the previous row. |

Tab at the very last cell, and Shift + Tab at the first, are not intercepted, so focus leaves the grid. Moving the active cell scrolls it into view.

With `tabBehavior="leave"` the grid never takes Tab or Shift + Tab. Focus moves to the next or previous control on the page from any cell, and the arrow keys are the way between cells. The default, `"cells"`, is the table above. A grid with `navigateToNextCell` can still send Tab where it likes in `"cells"` mode.

Arrow Up from the first row moves into the header. See [Header navigation](#header-navigation).

### Right-to-left grids

With `dir="rtl"` the arrow keys follow the screen. Arrow Left moves to the next column, which is the one on the left. Arrow Right moves to the previous column.

| Key | Left to right | Right to left |
| --- | --- | --- |
| Arrow Right | Next column | Previous column |
| Arrow Left | Previous column | Next column |
| Ctrl + Right | Last column | First column |
| Ctrl + Left | First column | Last column |
| Home | First column | First column, at the right edge |
| End | Last column | Last column, at the left edge |
| Shift + Right | Extend the range to the next column | Extend the range to the previous column |
| Shift + Left | Extend the range to the previous column | Extend the range to the next column |

Tab and Shift + Tab keep their meaning: next and previous cell in reading order. Header navigation, column resize (Alt + Shift + arrow) and column move (Ctrl + Shift + arrow) mirror in the same way. Arrow Left widens a column and Ctrl + Shift + Left moves it towards the end. Page Up, Page Down, Ctrl + Up and Ctrl + Down are unchanged. See [Right-to-left layout](API.md#right-to-left-layout).

The jumps go to the grid's edges. They do not stop at the edge of a block of data as a spreadsheet does.

## Header navigation

The custom element does this too, with the same keys. Its group bands appear when a column has a `groupHeader`.

Header cells share the grid's focus model. The scrolling body keeps DOM focus, and `aria-activedescendant` points at the focused header cell, the same way it points at the active cell in the body. Only one of the two is current at a time.

The rows above the body, from top to bottom:

1. Column group bands, when any column has a `groupHeader`. A path such as `['Sales', 'Q1']` gives one row of bands for each level, outermost first, and each is a stop for Up and Down.
2. The header row.
3. The floating filter row, when `showFloatingFilters` is on.

Arrow Up from the first body row, with no modifier, moves to the last of these rows in the same column. Arrow Up and Arrow Down then move between rows. Arrow Down from the last row returns to the first body row in the same column. Clicking a body cell, or moving the active cell by any means, hands focus back to the body.

| Key | Context | Action |
| --- | --- | --- |
| Left, Right | Any header row | Previous or next cell. A band cell is one stop, and a band does not cross into a different pinned zone. The grid stops at its edges. |
| Home, End | Any header row | First or last cell of the row. |
| Up, Down | Any header row | Move to the row above or below. |
| Enter, Space | Header cell | Sort: ascending, then descending, then off, or the order of the column's `sortCycle`. Does nothing when `sortable` is `false`. |
| Shift, Ctrl or Cmd + Enter or Space | Header cell | Add the column to a multi-column sort, or change its direction within it. Which keys count follows `multiSortKey`, and `maxSortColumns` limits the count. |
| Alt + Shift + Left, Right | Header cell | Narrow or widen the column by 10 px. The width stays within `minWidth` and `maxWidth`. Does nothing when `resizable` is `false`. |
| Ctrl or Cmd + Shift + Left, Right | Header cell | Move the column one place left or right. Does nothing when `reorderable` is `false`. A column moved across a pinned edge joins that zone. |
| Alt + Down, Shift + F10, Menu key | Header cell or floating filter cell | Open the column menu below the cell. The floating filter cell opens it on the filter tab. Needs `enableColumnMenu`, and the column must not set `suppressMenu`. |
| Enter, Space | Column band | Collapse or expand the band, when it has more than one column. This works on a band at any level. |
| Enter, F2 | Floating filter cell | Move focus into the filter input or select. |
| F2 | Header cell | Move focus into the first of its `headerButtons`, if it has any. The buttons are not in the Tab order. Does nothing without them. |
| Left, Right, Home, End | A header button | Move to the previous, next, first or last button of the cell. Right and Left follow the screen, so they turn round in a right-to-left grid. |
| Enter, Space | A header button | Press it. A press does not sort the column. |
| Escape | A header button | Return to the header cell. The header cell stays the focused one. |
| Escape | Inside a floating filter input | Return focus to the floating filter cell. The filter stays applied. |
| Escape | Any header row | Return to the active cell. |
| Tab, Shift + Tab | Any header row | Leave the grid. Focus returns to the body cells. |

The column menu is also the click route for the drags. Move left and Move right do what dragging a header does, and Set width, which opens a number box, does what dragging its edge does. Both follow the keys above: Ctrl or Cmd + Shift + Left or Right, and Alt + Shift + Left or Right. See [Pointer alternatives to dragging](ACCESSIBILITY.md#pointer-alternatives-to-dragging).

Pinning and hiding a column from the keyboard goes through the column menu. Focus the header cell, press Alt + Down (or Shift + F10 or the Menu key), and pick Pin left, Pin right, Unpin or Hide column with the arrow keys and Enter. This is the keyboard path for what `dragToPin` and `dragToHide` do with a pointer or a finger. Ctrl or Cmd + Shift + Left or Right moves the column.

### Cancelling a header drag

Press Escape during a mouse drag of a header to cancel it. No browser sends a key event during a native drag, so the grid does not wait for one. While a header is held outside the grid, the page takes the drag, with `dragToHide` or an `onColumnDragOutside` handler. The pointer then shows the move cursor over areas that take no drops, a drop onto a text field outside the grid does not insert the header text, and document-level `dragover` and `drop` listeners see the events already prevented. Files and text dragged in from elsewhere are left alone. A drop then gives a drop event and hides the column, and Escape ends the drag with no drop and keeps it. This is the same in Chromium, Firefox and WebKit. Playwright cannot press Escape in a native drag, so the tests send the drag events themselves. One limit: a drag that leaves the browser window ends the same way whether it is dropped on the desktop or cancelled, so it counts as a drop and `onColumnDragOutside` fires. If a page element takes the drag itself with `preventDefault` on dragover, the grid leaves it alone.

Focus follows a column that you move, so a repeated Ctrl + Shift + Right keeps moving the same column. Resizing and moving scroll the cell into view.

Other keys do nothing while a header cell is focused. In particular, typing, Enter, F2 and Delete do not reach the body cell that was active before. Ctrl + Z and Ctrl + Y still undo and redo.

The grid announces results through the live region. Sorting uses the existing sort messages. Moving, resizing and collapsing a band use `announceColumnMoved`, `announceColumnResized`, `announceGroupCollapsed` and `announceGroupExpanded`. See [Accessibility semantics](#accessibility-semantics).

Typing in a floating filter input is left to the input, so Arrow Up and Arrow Down there move the text cursor, not the grid focus. Press Escape first.

### Row actions cells

A column with `dataType: 'actions'` has buttons in each cell. They are not in the tab order. With the cell active:

| Key | Context | Action |
| --- | --- | --- |
| Enter | Active actions cell | Move focus to the first enabled button. Does nothing when the row has none. |
| Left, Right | A button in the cell | Previous or next enabled button. The keys swap in a right-to-left grid. The ends stop. |
| Home, End | A button in the cell | First or last enabled button. |
| Enter, Space | A button | Run the action, or follow its link. The "More actions" button opens the menu, which works as any [menu](#menus-and-popovers). |
| Escape | A button in the cell | Return focus to the grid, with the cell still active. |
| Tab, Shift + Tab | A button in the cell | Leave the cell for the next or previous control, as for any button. |

### Controls you draw in cells

With `focusCellControls`, the same works for any cell whose `renderCell` or `cellRenderer` draws a link, button or input.

| Key | Context | Action |
| --- | --- | --- |
| Enter | Active cell that is not editable and holds a control | Move focus to the first control. Without one, Enter moves down as usual. |
| Tab, Shift + Tab | A control in the cell | Next or previous control, as for any control. |
| Escape | A control in the cell | Return focus to the grid, with the cell still active. |

Cells of `link` and `button` columns work the same way: Enter on the cell moves focus to the link or button, Enter or Space presses it, and Escape returns to the grid. Links inside a `markdown` cell are not in the tab order. The footer band has no focusable cells.

The Pause live updates button, set by `liveUpdatesControl` or the `live-updates-control` attribute, is a normal toolbar button: Tab reaches it, and Enter or Space pauses and resumes. Pausing and resuming are announced, and the count of held updates sits beside it. Edits still work while paused.

The calculated column form, opened by the toolbar button when `enableCalculatedColumns` is set, is a normal form in a popover: Tab moves between the fields, the column buttons and Add column, Enter in a field adds the column, and Escape closes it and returns focus to the button.

## Selecting cells

| Key or action | Context | Action |
| --- | --- | --- |
| Shift + arrow keys | Active cell | Extend the current range from the active cell. The Ctrl, Home, End and Page variants extend too. |
| Ctrl + A | Active cell | Select every cell. |
| Escape | A multi-cell or multi-range selection | Collapse to the active cell. |

The status bar shows count, sum, average, minimum and maximum for a selection of more than one cell. Above 50,000 selected cells only the count is shown. For more than 2,000 cells the figures appear once the selection stops changing, so a drag stays smooth.

## Editing

| Key | Context | Action |
| --- | --- | --- |
| F2 | Active cell | Start editing, with the content selected. |
| Shift + F2 | Active cell, with `enableCellNotes` | Open the note editor for the cell. Ctrl or Cmd with Enter saves, Escape closes. |
| Up, Down | Cell editor, while function suggestions are listed | Move through the suggestions. |
| Enter, Tab | Cell editor, while function suggestions are listed | Complete the chosen name. It does not end the edit. |
| Escape | Cell editor, while function suggestions are listed | Close the list and keep editing. |
| Enter | Active cell | Start editing, with the content selected. |
| A key an input method has taken (Chinese, Japanese, Korean) | Active cell | Start editing with an empty editor, so the text goes on in it. |
| A printable character | Active cell | Start editing and replace the content with that character. Ignored with Ctrl, Cmd or Alt held. |
| Enter | Active cell that cannot be edited | Move down one row. Shift + Enter moves up. |
| Space | Editable boolean cell | Toggle the value. Booleans have no editor. |
| 0 to 5 | Editable rating cell with `editInPlace` | Set the rating. |
| + or - | Editable rating or progress cell with `editInPlace` | Raise or lower the value by one star, or by `step` (default 10) for progress. |
| Delete, Backspace | Active cell or selection | Clear all editable cells in the selection. Boolean cells become `false`, others `null`. One undo step. |

Editing applies only to cells whose column is `editable` and that are not on a group or detail row. The one exception is a group row's total in a column with `spreadGroupEdit`, which opens an editor and spreads the new total over the rows. Boolean and sparkline cells never open an editor.

Inside the built-in editor:

| Key | Action |
| --- | --- |
| Enter | Save and move down. |
| Shift + Enter | Save and move up. |
| Tab | Save and move right. |
| Shift + Tab | Save and move left. |
| Ctrl or Cmd + Enter | With `fillSelectionOnCtrlEnter`, save the value into every editable cell of the selection, as one undo step. Without it, the same as Enter. |
| Up, Down | In a number column with `step`, add or take away one step, within `min` and `max`. |
| Escape | Cancel. |
| Click or focus elsewhere | Save and stay. With `editBlur="cancel"`, cancel. |

`editEnterMoves` and `editTabMoves` change where Enter and Tab go, or make them stay. `editTrigger` sets whether a click, a second click, a double click or only the keyboard starts an edit.

With `invalidEdits="block"`, Enter or Tab on a value that fails its checks keeps the editor open with an error. Fix it, or press Escape to cancel.

The ready-made editors (`editor` on a column) follow the table above and add:

| Editor | Key | Action |
| --- | --- | --- |
| `largeText` | Enter | Save and move down. |
| `largeText` | Shift + Enter | Add a line. |
| `slider` | Left, Right, Home, End | Change the value. |
| `stepper` | Up, Down | Add or take away one `step`. |
| `multiSelect` | Arrow Down, Arrow Up | Move through the options. |
| `multiSelect` | Space | Tick or untick the highlighted option. |
| `multiSelect` | Enter, Tab | Save the ticked options. |

A searchable drop-down (`searchable` or `loadOptions`) is a combobox:

| Key | Action |
| --- | --- |
| Type | Narrow the list. |
| Arrow Down, Arrow Up | Move through the options. Opens a closed list. |
| Enter | Choose the highlighted option and save. With an empty box and nothing highlighted, clears the cell. After an error, loads the list again. |
| Tab, Shift + Tab | Choose the highlighted option, if you typed, then save and move. |
| Escape | Cancel and keep the old value. |
| Click on an option | Choose it. |
| Click or focus elsewhere | Keep the old value unless you chose an option. |

With `editMode="row"`, Enter, F2 or a double click opens an editor in every editable cell of the row:

| Key | Action |
| --- | --- |
| Tab, Shift + Tab | Move to the next or previous editor in the row. At the ends focus wraps round, and Escape leaves. |
| Enter, Shift + Enter | Save every change in the row as one undo step. |
| Escape | Cancel every change in the row. |
| Click on a cell in another row | Save the row, then select the cell. |

A `select` editor saves as soon as you choose an option. A `date` column uses the browser's date input. A custom `cellEditor` decides its own keys and calls `commit` or `cancel`.

With `checkEdits`, Enter, Tab or a click away starts the check, and the editor stays open until it answers. Further commits are ignored while it runs. Escape drops the answer. A refusal keeps the editor open with the message.

With `holdEdits`, a bar over the bottom of the grid has Save changes and Revert changes buttons. They are in the Tab order after the grid. Ctrl + Z still undoes each edit, and an undone edit stops being held.

The record form, from `api.editRecord` or `api.addRecord`, is a dialog:

| Key | Action |
| --- | --- |
| Tab, Shift + Tab | Move between the fields and buttons. Focus wraps round inside the form. |
| Enter | Save, as the Save button. It waits for `checkEdits`, then closes the form. |
| Escape | Close the form without writing. Focus returns to where it was. |

Double-clicking a cell also starts editing, except on a group row or on the first cell of a row with children, where it expands or collapses instead.

In the formula bar (`showFormulaBar`), Enter commits the typed value to the active cell and returns focus to the grid. Escape restores the cell's current content.

## Clipboard

The grid uses the browser's copy, cut and paste events on its body, so the usual shortcuts work, and so does the browser's own Edit menu.

| Key | Action |
| --- | --- |
| Ctrl + C | Copy the current range. |
| Ctrl + X | Copy the current range, then clear its editable cells. One undo step. |
| Ctrl + V | Paste at the top-left cell of the current range. |

What is copied:

- Only the current range, which is the last one if you have several.
- Computed values, not formulas. A formula cell copies its result.
- Two formats on the clipboard: tab-separated text, and an HTML table. No header row. A range of more than 100,000 cells copies as text only.
- Cells containing tabs, line breaks or quotes are quoted as Excel does, so the text pastes into Excel and Google Sheets with the layout intact.
- `Date` values copy as `YYYY-MM-DD`.

What is pasted:

- The text format only. HTML is ignored. Quoted fields, tabs and line breaks inside quotes, and `\r\n`, `\r` or `\n` endings are all read.
- Starting at the top-left of the current range. A matrix that runs past the last row or column is cut off. With `pasteAddsRows`, rows past the last one are added instead, as part of the same undo step.
- A single copied value fills the whole selected range, up to 50,000 rows.
- Each value is converted by the column type. Numeric columns accept currency symbols, thousands separators, a percent sign (which divides by 100 for `number`, `currency` and `percent`, and not for `progress` and `rating`) and accounting negatives such as `(1,234.50)`. Boolean columns accept `true`, `1`, `yes`, `y` and `on`, and their opposites. Date columns accept `YYYY-MM-DD`, `YYYY/MM/DD`, `M/D/YYYY` and textual dates. Values that do not convert are pasted as text.
- A string that starts with `=` is stored as a formula, exactly as written. References are not shifted.
- Cells that are not editable, and group or detail rows, are skipped. Cells whose value would not change are skipped.
- One undo step labelled Paste, and one `onCellValueChanged` call with source `'paste'`.

The right-click menu has Insert row above, Insert row below and Delete rows after the clipboard items. Each is one undo step. Delete rows removes the checked rows when the clicked row is one of them, and only the clicked row otherwise. The row items do not appear on group or detail rows.

`onBeforeCopy`, `onBeforeCut`, `onBeforePaste` and `onBeforeDelete` can stop any of these, from the keyboard, the context menu or the browser's own events. `processCopyValue` and `processPasteValue` change cells on the way. See the clipboard hooks in the API guide.

The right-click menu offers Copy, Copy with headers, Cut and Paste as well. They go through `navigator.clipboard`, so they need a secure context, and Paste asks the browser for permission to read the clipboard.

## Fill

Drag the fill handle at the bottom-right corner of the selection, or press Ctrl + D to fill down. Fill right, left and up have no key until you set one in `keyboardShortcuts`. The handle shows only when `enableFillHandle` is on and no cell is being edited.

| Action | Result |
| --- | --- |
| Drag the handle | Extends along the dominant axis only, down, up, left or right. On release the added cells are filled. |
| Double-click the handle | Fills down as far as the data beside the selection goes: the run of filled cells in the column to its left, else the one to its right, that starts on the row below. Does nothing when there is none. |
| Ctrl + D | Fills the rest of the selected rows from the first row of the selection. Needs a selection of more than one row. It uses the same smart fill, so a single date or `Item 1` counts up instead of being copied. |
| `fillUp` key | Fills up from the last row of the selection. No default key. |
| `fillRight` key | Fills right from the first column of the selection. Needs more than one column. No default key, so Ctrl + R still reloads the page. |
| `fillLeft` key | Fills left from the last column of the selection. No default key. |

Smart fill continues the pattern in the source cells:

- Numbers in a constant step (`1, 2, 3` gives `4, 5`), in any direction. A list that is not a progression repeats.
- Dates written as `YYYY-MM-DD`, and `Date` values, by day, or by month when the day of the month is constant.
- Weekday and month names, long and short, keeping their capitalisation.
- Text ending in a number (`Item 1` gives `Item 2`). Leading zeros keep their width.
- Formulas, with relative references shifted and `$` references held. This is the way to repeat a formula, since copy and paste carries values.

Anything else repeats the source cells in order. Source cells are never rewritten, and cells that are not editable are skipped. A fill is one undo step labelled Smart Fill.

## Rows, groups and trees

| Key | Context | Action |
| --- | --- | --- |
| Space | Row selection is on (`enableRowSelection` or `selectRowOnClick`), on a data row | Toggle the row's selection. Shift + Space selects the range back to the last toggled row. A row `isRowSelectable` refuses does nothing. In `selectionMode: 'single'` it selects that row alone. |
| Space | `groupSelectsChildren` is on, on a group row or a tree parent | Select every row under it, or clear them when all are selected. |
| Shift + Space | `rowNumbers` is on and row selection is off | Select all the cells of the active row. |
| Ctrl or Cmd + Space | `selectColumnOnHeaderClick` is on | Select all the cells of the active cell's column. |
| Click | `selectRowOnClick` is on, on a body cell | Select the row alone. Shift + click selects the range back to the last row clicked, and Ctrl or Cmd + click toggles the row. |
| Space | A group row, or a row with children, when it is not otherwise handled | Expand or collapse. |
| Enter | A group row | Expand or collapse. |
| Enter | First cell of a row with children, when that column is not editable | Expand or collapse. |
| Alt + Shift + Up, Down | A body cell, with `enableRowDrag` | Move the active row one place up or down in the shown order, or every selected row with `rowDragMultiple`. Rows `isRowLocked` marks are stepped over, and a locked active row does not move. The move is announced and is one undo step. Does nothing for rows from a server. With `enableRowDrag` on, Alt + Shift + Down moves a row and no longer opens the column menu. Alt + Down alone still does. |
| Alt + Shift + Page Up, Page Down | A body cell, with `enableRowResize` | Make the active row 10 px taller or shorter, between 16 and 800 px. The new height is announced. |
| Alt + Shift + Home | A body cell, with `enableRowResize` | Clear the height set for the active row. |

Space on a boolean cell toggles it when the column is editable. If that does not apply, row selection comes next, and expand and collapse after that. There are no arrow-key shortcuts to expand or collapse a node.

The subtotal rows of a pivot (`rowSubtotals`) are group rows, so Enter and Space open and close them. A pivot's column groups close from their band in the header, with Enter or Space on it, as other column groups do. The pivot panel is a form: Tab moves between its switch, selects and buttons, and the up and down buttons move a field within its area.

## Find

With `enableFind`. See [Find](API.md#find). The custom element has it with `enable-find`: see [Find in the element](API.md#find-in-the-element).

| Key | Where | Action |
| --- | --- | --- |
| Ctrl + F | Grid body | Open the find bar, or put the cursor back in its box. The browser's own find does not open. |
| Enter | Find box | Next match. |
| Shift + Enter | Find box | Previous match. |
| Escape | Find box | Close the bar and return focus to the grid. |

## Undo and redo

| Key | Action |
| --- | --- |
| Ctrl + Z | Undo. |
| Ctrl + Shift + Z | Redo. |
| Ctrl + Y | Redo. |
| Ctrl or Cmd + B, I, U | Make the selected cells bold, italic or underlined, or take it off. Needs `enableCellFormatting`. |

The formatting toolbar is one Tab stop. Left, Right, Home and End move between its controls, and Escape closes a colour palette.

History covers cell edits, formula bar edits, paste, cut, clear, fill, cell formats and boolean toggles, and the toolbar buttons do the same. It holds 100 steps by default (`maxUndoHistory`). It also covers row adds, removes and moves made through the engine API, a row drag or the context menu. Undo puts a removed row back at its old position with its data and formulas, and selects it. Changes from `@cobalt-grid/sync` and other remote sources, and `applyTransaction` with its default source, are never recorded.

## Mouse: body

| Action | Result |
| --- | --- |
| Click a cell | Select it and focus the grid. Fires `onRowClicked` when the button is let go, not when the press becomes a drag. |
| Shift + click | Extend the current range from the active cell. A finger has no Shift key, so the cell menu has Select to here, which does the same from the cell the menu opened on. |
| Ctrl + click | Add a new range, so a selection can have several separate ranges. |
| Drag across cells | Extend the range from the active cell. |
| Double-click a cell | Start editing. On a group row, or the first cell of a row with children, expand or collapse instead. Fires `onRowDoubleClicked`. |
| Right-click a cell | If the cell is outside the selection, select it. Then open the cell menu (`enableContextMenu`). |
| Drag the fill handle | Fill. See [Fill](#fill). |
| Click a row checkbox | Toggle the row. Shift + click selects the range back to the last toggled row. |
| Click the header checkbox | Select all rows on every page. Group and detail rows are not selected. Click again to clear. |
| Drag a row handle | With `enableRowDrag`. Drop it on another row to move it to that row's place in the stored order, then `onRowsMoved` fires. While a sort is active the visible order does not change. |
| Ctrl + mouse wheel | With `enableZoom`, zoom the sheet. |
| Click a chevron | Expand or collapse a group, tree node or master-detail row. |

Dragging a range, the fill handle, a row or a column past an edge of the grid scrolls it, faster the further the pointer goes. Fingers and pens work too. See [Touch and pen](API.md#touch-and-pen).

## Mouse: headers

| Action | Result |
| --- | --- |
| Click a header | Sort by that column: ascending, then descending, then off, or the order of the column's `sortCycle`. Does nothing when `sortable` is `false`. |
| Shift, Ctrl or Cmd + click | Add the column to a multi-column sort, or change its direction within it. A number shows the order. |
| Drag a header to another header | Reorder. The column takes the target's place: moving right puts it after the target, moving left puts it before. A column dropped on a pinned or unpinned column joins that zone. `reorderable: false` prevents the drag. |
| Drag a header onto the group panel | Group by that column (`showGroupPanel`). |
| Drag the right edge | Resize. The width is clamped to the column's `minWidth` and `maxWidth`. A resized column leaves flex sizing. |
| Double-click the right edge | Fit that column to its content. |
| Right-click a header | Open the column menu at the pointer (`enableColumnMenu`). |
| Click the menu button | Open the column menu. |
| Click the filter icon | Open the column menu on its filter tab. The icon shows only on filtered columns. |
| Click a column band | Collapse or expand the band to its first column, when the band has more than one column. |
| Type in a floating filter | Filter as you type. See [Floating filter quick syntax](GETTING_STARTED.md#floating-filter-quick-syntax). |

## Menus and popovers

The column menu, cell menu, export menu and columns panel open as popovers.

| Key | Action |
| --- | --- |
| Escape | Close the popover. |
| Arrow Down, Arrow Up | Next or previous item. Wraps around. |
| Home, End | First or last item. |
| Enter, Space | Run the focused item. |
| Letter keys | Type-ahead. Focus moves to the next item whose label starts with what you typed. |
| Tab | In a menu list, close the menu. In the filter panel and the columns panel, move through the controls, such as the tabs and the inputs. |
| Shift + Tab | In the column menu, move back to its tabs. In the cell menu and the export menu, close the menu. |

In a right-to-left grid, popovers open towards the start side of their anchor, which is leftwards from a header or a cell, and the keys in this table are the same.

Filter settings add a few keys. With an Apply button (`filterParams.buttons`), Enter in a condition box applies the conditions. The slider control is two range inputs, so Left and Right, Up and Down, Home, End, Page Up and Page Down move a thumb as they do in any browser. The tick box control cycles on Space. The autocomplete box offers its suggestions on Arrow Down, as a browser does for a list.

In the [FiltersPanel and FilterBuilder](API.md#filterspanel-and-filterbuilder), every control is a native button, input or select in the tab order. A column name in the panel is a button that opens or closes its editor on Enter or Space, and says so with `aria-expanded`. The builder's groups are named groups.

The first enabled item takes focus when a menu opens. In the columns panel and the filter panel, the first input takes focus. A click outside the popover, or a resize of the window, also closes it.

When a popover closes, focus returns to where it came from. The export menu and the columns panel return it to their toolbar button. The column menu and the cell menu return it to the grid, so a header cell that was focused stays focused.

### Swipe actions from the keyboard

Swipe actions open by touch, so the cell menu lists them too. Focus a cell in the row and press Shift + F10 or the Menu key, or right click the row. When `swipeActions` is set, the menu has a Row actions entry (the `swipeActionsLabel` text) holding the buttons of both sides, `left` first. Arrow Right, or Enter, opens the group, and Enter on a button runs it. The element lists them as a group of entries in the same menu. A button with the `danger` tone is drawn in the danger colour. Choosing one runs the action's `onAction` and, in the element, fires `cobalt-swipe-action`, exactly as a press on the swiped button does. A button whose `visible` returns `false` for the row is left out. Group, detail and total rows have none. The element needs the `context-menu` attribute for the menu to open.

There is no key that reveals the buttons under the row. Alt + Shift + Up and Down already move a row, and a second set of Alt + Shift keys would crowd it, so the menu is the route.

## What the keyboard cannot do

These actions are pointer only. Use the API from your own controls when keyboard users need them.

| Action | Alternative |
| --- | --- |
| Autosize a column to its content | Choose Autosize in the column menu, or call `api.autoSizeColumns`. |
| Group by dragging to the panel | Choose Group by in the column menu, or call `engine.setGrouping`. |
| Reorder rows by dragging | Alt + Shift + Up or Down, Move row up and Move row down in the cell menu with `enableRowDrag`, or `engine.moveRow`. |
| Fill by dragging the handle | Ctrl + D fills down. `fillUp`, `fillRight` and `fillLeft` have no key until you set one. The cell menu has Fill down, Fill up, Fill right and Fill left. |

Rows do not need the pointer to move. With `enableRowDrag` or `enableRowActions`, Alt + Shift + Up and Down move the active row, see [Navigation](#navigation). The element does the same with `enableRowActions` in its row options.

The toolbar controls, the floating filter inputs and the formula bar are native inputs and buttons, so they are reachable with Tab.

## Accessibility semantics

The attributes below are what the code sets.

**Structure**

| Element | Role and attributes |
| --- | --- |
| Scrolling body | `role="grid"`, with `aria-label`, `aria-labelledby` and `aria-describedby` from the props, or `role="treegrid"` when grouping, tree data or master-detail is on. It has `tabindex="0"`, `aria-multiselectable="true"`, `aria-rowcount` (data rows plus one for the header, plus one for each row of column bands), `aria-colcount` (visible columns, not counting the checkbox and drag columns), `aria-busy` while loading, `aria-activedescendant` pointing at the focused header cell, or else the active cell. |
| Header block and body | `role="rowgroup"`. |
| Header row | `role="row"`, `aria-rowindex="1"`, or one more than the number of rows of bands above it. |
| Column band row | `role="row"`, `aria-rowindex` from 1, one row for each level of `groupHeader`. Bands are `role="columnheader"`, with `aria-colindex` for their first column, `aria-colspan` when they cover more than one, and `aria-expanded` when they can collapse. |
| Header cell | `role="columnheader"`, `aria-colindex`, `aria-sort` (`ascending`, `descending`, or `none`; omitted when the column is not sortable). It has an id, so `aria-activedescendant` can point at it. |
| Floating filter row | `role="row"` with no `aria-rowindex`. Each cell is `role="gridcell"` with `aria-colindex` and an id for `aria-activedescendant`. Each input has `aria-label="Filter <title>"`. The checkbox and drag cells at the start of the header and filter rows are `role="columnheader"` and `role="gridcell"`, so no input sits directly in a row. |
| Body row | `role="row"`, `aria-rowindex` (index plus 2, plus one for each row of column bands), `aria-selected` when row selection is on, `aria-expanded` for group and expandable rows, `aria-level` (depth plus 1) when the row has a depth (both are valid because the root is then a treegrid), `aria-busy` on server-side placeholder rows. |
| Body cell | `role="gridcell"`, or `role="rowheader"` in a column with `rowHeader`, `aria-colindex`, `aria-selected` on the active cell, `aria-invalid` on cells with an error (not a warning). The active cell has the id that `aria-activedescendant` refers to. |
| Pinned top and bottom rows | `role="row"` and cells, with no `aria-rowindex`. |
| Group row | `role="row"`. The expand button sits in a `role="gridcell"` overlay, so it is never a direct child of the row. |
| Master-detail row | `role="row"` with one `role="gridcell"` holding the detail content. |

**Controls and feedback**

| Element | Attributes |
| --- | --- |
| Toolbar | `role="toolbar"`, `aria-label` from `toolbarLabel` ("Grid toolbar"). |
| Search box | `type="search"`, `aria-label` from `searchPlaceholder`. |
| Chart button | `aria-pressed`. |
| Columns and column-menu buttons | `aria-haspopup="dialog"`, and for the header button `aria-label="Column menu: <title>"`. |
| Expand buttons | `aria-expanded` and an `aria-label` from `toggleGroup` or `toggleDetail`. |
| Checkboxes | `aria-label` from `selectRow`, `selectAllRows`, or the column title for boolean cells. |
| Popovers | `role="dialog"` with an `aria-label`. Menus use `role="menu"`, `role="menuitem"` and `role="separator"`. Tab strips use `role="tablist"` and `role="tab"` with `aria-selected`. |
| Progress and rating cells | `role="img"` with `aria-label` such as `72%` or `4 / 5`. The rating text comes from `ratingLabel`. |
| Sparkline | An `<svg>` with `role="img"` and an `aria-label` that gives the data, such as "Sparkline, 12 points, from 4 to 18, last 15, rising". The count, the range, the last value and the trend come from the values, with the numbers written in the grid's `locale`. The words come from `sparklineLabel`, `sparklineSummary`, `sparklineSingle`, `sparklineRange`, `sparklineRising`, `sparklineFalling` and `sparklineFlat`. A `pie` or `bullet` chart gives the count and the range, with no trend. |
| Loading, empty and error overlays | `role="status"` for loading and empty, `role="alert"` for a server error. |
| Live region | A visually hidden `aria-live="polite"` element. It announces "Sorted by <column> <direction>" and "Sort cleared" when the sort changes, and "<n> rows shown" when the filters, the search or the filtered row count change, which includes row count changes from streaming data. It also announces "Moved <column> to position <n>", "<column> width <n> pixels", and "<group> collapsed" or "<group> expanded" for the header keys. It also announces a cell edit ("<column> set to <value>"), "<n> cells changed", "Pasted <n> cells", "Filled <n> cells", "Undone" and "Redone", the size of a selection of several cells, and a change a server refused. The text comes from `announceSorted`, `announceSortCleared`, `announceFiltered`, `announceColumnMoved`, `announceColumnResized`, `announceGroupCollapsed` `announceGroupExpanded`, `announceEdited`, `announceCellsChanged`, `announcePasted`, `announceFilled`, `announceUndone`, `announceRedone`, `announceSelection` and `announceChangeRejected`. The element has the same announcements. |
| Validation | A cell's message appears as its `title`, and `aria-invalid` marks errors. With `invalidEdits` set to `'block'` or `'revert'`, a value that is refused is shown as a notice and announced through the live region. With the default `'keep'` the value is stored and marked, and the mark is not announced. |

Limits:

- A value kept with `invalidEdits: 'keep'` is marked but not announced. Moving the active cell is announced by the cell's own text, through `aria-activedescendant`, and nothing more is said.
- The toolbar's `aria-label` comes from `toolbarLabel` and the formula input's from `formulaLabel`, so `localeText` replaces both. The theme designer and the devtools panel, which are tools for developers, have fixed English labels.
- The active cell's id exists only while its row is rendered. After the cell scrolls far enough off screen to be removed, `aria-activedescendant` points at nothing until it returns.
- Header cells are not in the Tab order. They are reached with the arrow keys from the body, as described in [Header navigation](#header-navigation).
- The column and cell menus open only from the keys listed above. The column menu offers pinning, hiding, autosize and the filter tab.
- `prefers-reduced-motion` and `forced-colors` are handled in the stylesheet. See [Theming](THEMING.md#reduced-motion-and-forced-colours).
- The `high-contrast` theme is a separate, authored theme.

## Menu entries with a submenu

Applies to the cell menu and the column menu when an entry has `items`.

| Key | Context | Action |
| --- | --- | --- |
| Right (Left in right-to-left) | Entry with a submenu | Open the submenu and focus its first entry. |
| Enter, Space | Entry with a submenu | The same. |
| Left (Right in right-to-left) | Inside a submenu | Close it and return to its parent entry. |
| Escape | Inside a submenu | The same. A second Escape closes the menu. |
| Up, Down, Home, End, a letter | Inside a menu or submenu | Move within that list. |

## Side bar, tooltips and full screen

The custom element has the side bar with the same keys: see [Side bar in the element](API.md#side-bar-in-the-element).

| Key | Context | Action |
| --- | --- | --- |
| Tab, Shift + Tab | Side bar | Move through the tab buttons, then into the open panel. |
| Enter, Space | A side bar tab button | Open its panel, or close it if it is open. |
| Escape | Inside an open side bar panel | Close the panel and return focus to its tab button. |
| Tab, Enter, Space | Columns panel | Each column has buttons to show or hide it, move it up or down, group by it and, in pivot mode, use it as a value or a column label. Each chip in an area has a remove button. Nothing in the panel needs the mouse. |
| Escape | A tooltip is showing | Hide it. Focus stays where it was. |
| Escape | Full screen where the browser has no full screen mode | Leave full screen. The browser's own full screen mode takes Escape itself. |

Tooltips from the `tooltips` prop, or the `tooltips` property or `enable-tooltips` attribute of the custom element, show on hover, and also for the active cell or header while the grid has keyboard focus. The tooltip names itself on that cell with `aria-describedby`. Escape hides it and leaves focus where it was. A click hides a tooltip, and the next key that moves the active cell shows the tooltip of the new one. Without the option the element leaves the browser's `title`, which shows on hover only.

## Hooks for the app

`onCellKeyDown` runs before the grid's own handling of a key on the body. If it calls `event.preventDefault()`, the grid does nothing with that key. See [Events](./API.md#events).

`keyboardShortcuts` moves or switches off undo, redo, select all, find, fill down, right, left and up, edit, clear, the cell menu and the column menu. `navigateToNextCell` decides where the arrow keys, Home, End, Page Up, Page Down and Tab go. See [Changing keys](./API.md#changing-keys).

The grid also says edits, the size of a selection and refused changes aloud. See [Announcements](./API.md#announcements).
