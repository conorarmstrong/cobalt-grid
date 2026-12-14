# Migrating from 1.x to 2.0

2.0.0 draws the React grid, the custom element and the framework wrappers with one renderer, `@cobalt-grid/dom`. The public API is unchanged. The one removed option is the internal `__renderer`, with the `CG_RENDERER_*` variables. What changes is some of the markup the grid writes.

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
| `.di`, `.pbody` | none, the shared view draws these as `.cg-*` nodes | Element |
| `role="grid"`, `tabindex` and `aria-activedescendant` on the grid box | The same, on `.cg-viewport`. The grid box has `role="presentation"`. | Element |
| Cell ids, one per cell | The id of the active cell is `${gridId}-active`, as in React | Element |
| Custom cell content is a direct child of the cell | It sits in a host with `display: contents`, after the plain cells in `.cg-center` | React and element |
| Rows in index order | May be out of index order during a fast scroll. `aria-rowindex` is right. | React and element |
| The active row leaves the DOM when it scrolls out | It stays drawn, off screen | React and element |
| none | `data-cg-part`, `data-cg-slot`, `data-cg-action` on nodes the grid draws | React and element |
| none | `div.cg-row-slots`, `div.cg-row-slots-pinned`, `div[data-cg-header-slot]`, `div[data-cg-bottom-slot]`, all with `display: contents` | React and element |

The React class names are unchanged. The element now uses them.

The old element selectors are `body`, `rows`, `row`, `cell`, `pl`, `pc`, `pr`, `pbody` and `di`. None of them exists in 2.0. The element has no `::part` hooks, so only a rule written through a shadow root you opened yourself could reach them.

## What to do

1. Replace element selectors with the `cg-` classes in the table.
2. Select cells by `data-ci`, `aria-colindex` or `data-col-key`, never by position among siblings.
3. Read the row index from `aria-rowindex` or `data-ri`, not from the order of the nodes.
4. Do not count rows in the DOM to learn how many are visible. The active row and the editing row can be drawn outside the window.
5. A selector like `.cg-cell > .badge` no longer matches custom content. Use `.cg-cell .badge`.
6. Move tests that read the grid role, the focus or `aria-activedescendant` on the element to `.cg-viewport`.
7. Remove `__renderer` from your options, and `CG_RENDERER_BODY` and `CG_RENDERER_HEADER` from your environment.
8. If a test queries markup right after mount, read the next section.

## First render and the live view

The first render of the React grid, and a server render, write static markup from the shared models. The live view takes over when its part loads, and replaces those nodes. Scroll position and focus carry across. Once the view is live, `.cg-viewport` has `data-cg-live`.

- A test that queries rows right after mount sees the static rows. They take no input. Wait for `.cg-viewport[data-cg-live]` before you click or read live state.
- A jsdom test that calls `preload()` sees the live rows one frame later. Wait a frame before you read them.
- `preload()` with no names loads the live view ahead of time, so a client render draws it at once.
- The static header draws a read-only box for each floating filter of every filterable column, with the filter text: an `input.cg-floating-filter-input` in a `span.cg-clearable`, a read-only `input` without the wrapper for a column with several filters or conditions, or a `select` for a column with options. It has no clear button and no placeholder, and the text of a percent column or of a column's own operators waits for the live header. It leaves out the style from `headerStyle`, which the live header adds.
- The keys and the pointer of the body are handled by code that loads just after mount. A key or a press that lands before it has loaded is queued and replayed, so none is lost.
- Do not keep a reference to a node from the first render.

## What does not change

- Props, events, `api` methods and exports of every package.
- The public class names in `docs/THEMING.md`, the theme tokens and the published stylesheet.
- Keyboard use, ARIA roles of rows and cells, and the data your callbacks receive.

The full list of allowed markup differences is in `packages/react/src/__tests__/__snapshots__/dom-contract/ALLOWED.md`.
