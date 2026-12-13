# Migrating from 1.x to 2.0

2.0.0 draws the React grid, the custom element and the framework wrappers with one renderer, `@cobalt-grid/dom`. The public API is unchanged. The one removed option is the internal `__renderer`. What changes is some of the markup the grid writes.

<!-- step 8: check this guide against the default switch before release -->

## Who is affected

- You style internal classes. This means CSS written against the element's `body`, `row`, `cell`, `pl`, `pc` or `pr` classes, or against the structure inside a cell.
- Your tests query internal markup. Examples are a count of `.cg-row` nodes, the position of a cell among its siblings, or the grid role on the element's inner box.
- Your app relies on the element's old markup.
- Your code passes `__renderer`.

If you use only the documented props, events and `api` methods, and the public classes in `docs/THEMING.md`, nothing needs to change.

## Class and attribute changes

| 1.x | 2.0 | Applies to |
| --- | --- | --- |
| `.body` | `.cg-body` | Element |
| `.rows` | none, rows sit in `.cg-body` | Element |
| `.row` | `.cg-row` | Element |
| `.pl`, `.pc`, `.pr` | `.cg-pinned-left`, `.cg-center`, `.cg-pinned-right` | Element |
| `.cell` | `.cg-cell` | Element |
| `.viewport` | `.cg-viewport` | Element |
| `role="grid"`, `tabindex` and `aria-activedescendant` on the grid box | The same, on `.cg-viewport`. The grid box has `role="presentation"`. | Element |
| Cell ids, one per cell | The id of the active cell is `${gridId}-active`, as in React | Element |
| Custom cell content is a direct child of the cell | It sits in a host with `display: contents`, after the plain cells in `.cg-center` | React and element |
| Rows in index order | May be out of index order during a fast scroll. `aria-rowindex` is right. | React and element |
| The active row leaves the DOM when it scrolls out | It stays drawn, off screen | React and element |
| none | `data-cg-part`, `data-cg-slot`, `data-cg-action` on nodes the grid draws | React and element |
| none | `div.cg-row-slots`, `div.cg-row-slots-pinned`, `div[data-cg-header-slot]`, `div[data-cg-bottom-slot]`, all with `display: contents` | React and element |

The React class names are unchanged. The element now uses them.

<!-- step 8: confirm the full list of element selectors against packages/web-components/src/__tests__ -->

## What to do

1. Replace element selectors with the `cg-` classes in the table.
2. Select cells by `data-ci`, `aria-colindex` or `data-col-key`, never by position among siblings.
3. Read the row index from `aria-rowindex` or `data-ri`, not from the order of the nodes.
4. Do not count rows in the DOM to learn how many are visible. The active row and the editing row can be drawn outside the window.
5. A selector like `.cg-cell > .badge` no longer matches custom content. Use `.cg-cell .badge`.
6. Move tests that read the grid role, the focus or `aria-activedescendant` on the element to `.cg-viewport`.
7. Remove `__renderer` from your options.

## What does not change

- Props, events, `api` methods and exports of every package.
- The public class names in `docs/THEMING.md`, the theme tokens and the published stylesheet.
- Keyboard use, ARIA roles of rows and cells, and the data your callbacks receive.

The full list of allowed markup differences is in `packages/react/src/__tests__/__snapshots__/dom-contract/ALLOWED.md`.
