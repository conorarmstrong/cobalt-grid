# Allowed differences of the shared renderer

The DOM contract snapshots are what the React body draws today. The shared renderer (`__renderer: { body: 'dom' }`) is held to the same files, apart from this reviewed list. Anything else is a bug.

1. Framework cells (a column with `cellRenderer`, or the grid's `renderCell`) sit inside `div.cg-row-slots`, a host with `display: contents`, after the plain cells in `.cg-center`. Select cells by `data-ci`, `aria-colindex` or `data-col-key`, never by position. The test reads the centre in column order.
2. A row with a pinned column that has framework content has `div.cg-row-slots-pinned`, and `style.order` on its flex children. Neither changes how the row looks.
3. The active row and the editing row stay drawn when they scroll out of range.
4. `data-cg-part` and `data-cg-slot` on nodes the grid or a framework draws. They are how events find the part of a cell they landed on.
5. `div[data-cg-header-slot]`, a host with `display: contents` inside `.cg-header` that the header is drawn into.
6. Whole-row content a framework draws (a group label, a detail panel, a full-width row, a row caption) sits in `div.cg-row-slots`, a host with `display: contents`, where the default content would be. For a caption it is a child of the row.
7. `div[data-cg-bottom-slot]`, a host with `display: contents` for what an adapter draws after the pinned bottom rows, after the pinned top rows in the header, and after the body: column footers, the draft row, the add column button, load more.
8. `data-cg-action` on the nodes that open and close a group, a tree node or a detail row, and `data-cg-part="expand"` on their buttons.
