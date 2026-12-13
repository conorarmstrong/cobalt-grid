# Allowed differences of the shared renderer

The DOM contract snapshots are what the React body draws today. The shared renderer (`__renderer: { body: 'dom' }`) is held to the same files, apart from this reviewed list. Anything else is a bug.

1. Framework cells (a column with `cellRenderer`, or the grid's `renderCell`) sit inside `div.cg-row-slots`, a host with `display: contents`, after the plain cells in `.cg-center`. Select cells by `data-ci`, `aria-colindex` or `data-col-key`, never by position. The test reads the centre in column order.
2. A row with a pinned column that has framework content has `div.cg-row-slots-pinned`, and `style.order` on its flex children. Neither changes how the row looks.
3. The active row and the editing row stay drawn when they scroll out of range.
4. `data-cg-part` and `data-cg-slot` on nodes the grid or a framework draws. They are how events find the part of a cell they landed on.
5. `div[data-cg-header-slot]`, a host with `display: contents` inside `.cg-header` that the header is drawn into.
