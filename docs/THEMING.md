# Theming

Every colour, size and radius in the React grid is a CSS custom property. A theme is a block of overrides and nothing else. This page lists the themes, every `--cg-*` variable, and the supported ways to build your own look.

Related pages: [API reference](API.md), [Architecture](ARCHITECTURE.md), [Getting started](GETTING_STARTED.md).

## Contents

1. [The seven themes](#the-seven-themes)
2. [Choosing a theme](#choosing-a-theme)
3. [CSS variables](#css-variables)
4. [Custom themes](#custom-themes)
5. [Density and row height](#density-and-row-height)
6. [Styling cells and headers](#styling-cells-and-headers)
7. [Built-in renderer classes](#built-in-renderer-classes)
8. [Reduced motion and forced colours](#reduced-motion-and-forced-colours)
9. [The custom element](#the-custom-element)

## The seven themes

| Theme | Character |
| --- | --- |
| `obsidian` | The default. Near-black surfaces, indigo accent. It is the base block, so every other theme starts from its values. |
| `alpine` | Clean light theme with white rows, grey chrome and a blue accent. |
| `midnight` | Deep navy dark theme with a sky-blue accent. |
| `paper` | Warm off-white with a serif font, small radii and a rust accent. Reads like a printed table. |
| `liquid-glass` | Translucent panels over whatever sits behind the grid, with a blur and a sky-blue accent. It needs a visible backdrop to look right. |
| `compact-terminal` | Dense monospace theme with a 28 px row, smaller type and padding, and an amber accent. |
| `high-contrast` | Black background, white borders, white text and a yellow accent. |

`obsidian` has no theme block of its own. It is the default value of each variable in `.cg-vars`. `midnight`, `liquid-glass`, `compact-terminal` and `high-contrast` override only some variables and inherit the rest from obsidian. For example, they use obsidian's success, danger and warning colours.

The grid does not load fonts. The theme font stacks name Inter, JetBrains Mono and Source Serif 4 first, then fall back to system fonts. Load those fonts in your page if you want them.

## Choosing a theme

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

export function Themed() {
  return <CobaltGrid<Row> rows={rows} columns={columns} theme="paper" height={200} />;
}
```

The `theme` prop accepts the seven names above and nothing else. It adds `cg-theme-<name>` to the root element, next to `cg-vars` and `cg-root`. The same classes are put on menus and popovers, which render in a portal outside the grid, so they match.

## CSS variables

All variables are declared on `.cg-vars`. The "Default" column shows the obsidian value. Theme blocks change a subset.

### Typography and shape

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-font-family` | `'Inter', ui-sans-serif, system-ui, ...` | Font for the whole grid. `paper` uses a serif stack and `compact-terminal` uses `--cg-font-mono`. |
| `--cg-font-mono` | `'JetBrains Mono', 'SF Mono', ui-monospace, ...` | The formula bar, the formula input, the JSON shown in unrendered detail rows, and the `compact-terminal` body font. |
| `--cg-font-size` | `13px` | Base text size on the root. `compact-terminal` sets `11.5px`. |
| `--cg-header-height` | `38px` | Height of each header row, including the column band row and the floating filter row. `compact-terminal` sets `30px`. |
| `--cg-radius` | `10px` | Outer corner radius of the grid. `paper` sets `4px`, `compact-terminal` `4px`. |
| `--cg-radius-sm` | `6px` | Radius of inputs, buttons, the search box and similar. `paper` and `compact-terminal` set `3px`. |
| `--cg-cell-padding` | `12px` | Left and right padding in body cells. `compact-terminal` sets `8px`. |

### Surfaces

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-bg` | `#0b0d12` | The body background, rows, inputs, the search box and the formula bar's inputs. |
| `--cg-root-bg` | `var(--cg-bg)` | Background of the grid root. `liquid-glass` sets a translucent gradient. |
| `--cg-surface` | `#10131a` | Toolbar, formula bar, group panel, pinned top and bottom rows, detail rows, status bar and the chart drawer. |
| `--cg-surface-elevated` | `#171b24` | Buttons, chips, the cell editor, popovers and the active segment of a segmented control. |
| `--cg-header-bg` | `#10131a` | Header rows, column bands and the floating filter row. |
| `--cg-pinned-bg` | `#0e1117` | Pinned (sticky) columns in body rows. Hover and selection tints are drawn over it. |
| `--cg-group-bg` | `#121620` | Group rows. |
| `--cg-row-stripe` | `#0d1016` | Background of odd rows. |
| `--cg-row-hover` | `#151923` | Row, button and header hover. |
| `--cg-row-selected` | `#171d33` | Rows selected with the checkbox. |
| `--cg-backdrop` | `none` | A `backdrop-filter` value for the root. `liquid-glass` sets `blur(22px) saturate(160%)`. |
| `--cg-shadow` | `0 14px 40px rgba(0,0,0,0.5), ...` | Shadow of popovers. |
| `--cg-pin-shadow` | `rgba(0, 0, 0, 0.35)` | The edge shadow beside the last pinned-left and first pinned-right column, and the cell editor's shadow. |
| `--cg-skeleton` | `rgba(148, 163, 184, 0.14)` | Placeholder bars in server-side rows that have not loaded. |

### Lines and text

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-border` | `#1e232e` | Cell, row, toolbar and input borders. |
| `--cg-border-strong` | `#2b3140` | The header's bottom edge, pinned column edges, popover borders, the scrollbar thumb, unlit rating stars and the chart drawer edge. |
| `--cg-text` | `#e6e9ef` | Primary text. |
| `--cg-text-muted` | `#8a93a6` | Header text, status bar, placeholders, icons, group counts and secondary labels. |

### Accent and state

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-accent` | `#6d7cff` | Active cell outline, selection edges, fill handle, focus borders, primary buttons, sort indicators, progress fill, spinner, active tabs and the default sparkline colour. |
| `--cg-accent-contrast` | `#ffffff` | Text on a primary button. |
| `--cg-accent-soft` | `rgba(109, 124, 255, 0.16)` | Soft tints: focus rings, hovered menu items, hovered icon buttons, count badges, and the drop target highlight. |
| `--cg-range-bg` | `rgba(109, 124, 255, 0.12)` | Fill of cells inside a selected range. |
| `--cg-success` | `#34d399` | Defined in the base, `alpine` and `paper` blocks, but no rule in the stylesheet uses it at present. |
| `--cg-danger` | `#f87171` | Invalid cell outline and corner mark, and destructive menu items. |
| `--cg-warning` | `#fbbf24` | Warning cell outline and corner mark, and lit rating stars. |
| `--cg-flash-up` | `rgba(52, 211, 153, 0.34)` | Flash when a `flashOnChange` value rises. |
| `--cg-flash-down` | `rgba(248, 113, 113, 0.34)` | Flash when it falls. |

### Variables you may meet but should not set

| Variable | Set by | Notes |
| --- | --- | --- |
| `--cg-badge-color` | A badge's `SelectOption.color`, as an inline style on the pill | Defaults to `var(--cg-accent)`. The pill text uses it and the background mixes 15 percent of it. |
| `--cg-row-tint` | Row classes | Lets sticky pinned cells show the hover, selected or group tint. |
| `--cg-rt`, `--cg-rb`, `--cg-rl`, `--cg-rr` | Range edge classes | Draw the edges of a selected range. |
| `--cg-viewport-width` | The grid | Inline on the scroll container. |

## Custom themes

A `.cg-theme-yourname` class cannot be selected through the `theme` prop, because its type is a fixed union. The supported route is to pick the closest base theme and override variables.

Two things decide whether an override works:

1. **Variables set on an ancestor do nothing.** `.cg-vars` declares every `--cg-*` variable on the grid root itself, so anything inherited from a parent is replaced.
2. **Popovers live in a portal.** The column menu, context menu, export menu and columns panel are rendered into `document.body`. They receive the grid's theme class and its `style` prop, but not its `className`.

So set overrides on the root, and use the `style` prop for anything that menus should share.

### Overrides with the style prop

```tsx
import type { CSSProperties } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Row { id: number; name: string; score: number }

const columns: CobaltGridColumn<Row>[] = [
  { key: 'name', title: 'Name' },
  { key: 'score', title: 'Score', dataType: 'progress' },
];
const rows: Row[] = [{ id: 1, name: 'Aoife', score: 72 }];

const brand = {
  '--cg-accent': '#0f766e',
  '--cg-accent-soft': 'rgba(15, 118, 110, 0.14)',
  '--cg-range-bg': 'rgba(15, 118, 110, 0.1)',
  '--cg-radius': '2px',
} as CSSProperties;

export function Branded() {
  return <CobaltGrid<Row> rows={rows} columns={columns} theme="alpine" style={brand} height={220} />;
}
```

Inline variables win over every theme block, and they reach menus because the portal copies `style`. Keep `style` to variables. The whole object is applied to the popover as well, so a `width` or `position` there would affect menus.

### Overrides with a class

A class works for the grid itself. Two classes in the selector outrank a theme block regardless of stylesheet order:

```css
.cg-root.brand {
  --cg-accent: #0f766e;
  --cg-accent-soft: rgba(15, 118, 110, 0.14);
  --cg-header-bg: #f0f5f4;
}
```

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

export function BrandedByClass() {
  return <CobaltGrid<Row> rows={rows} columns={columns} theme="alpine" className="brand" height={220} />;
}
```

Menus will not pick this up, because `className` does not reach the portal. If menus must match, put the variables in `style` as well, or target the portal root in your CSS with `.cg-portal.cg-theme-alpine`.

### Starting from a different base

Pick the base that is closest in lightness: `alpine` or `paper` for light themes, `obsidian`, `midnight` or `compact-terminal` for dark ones. A theme only sets the variables that differ from obsidian, so a dark override on top of `alpine` needs the surfaces, borders, text and `color-scheme` set together. The theme blocks in `cobalt-grid.css` are the working examples.

## Density and row height

Row height is a number, not a CSS variable, because the virtualiser needs it to compute positions. Set it with the `rowHeight` prop, in pixels.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

export function Dense() {
  return <CobaltGrid<Row> rows={rows} columns={columns} rowHeight={28} height={220} />;
}
```

The order of precedence is `rowHeight`, then `defaultRowHeight`, then the theme default, then 36. The only theme default is `compact-terminal`, which uses 28. The engine rounds the value and enforces a minimum of 12 px. A single row can be taller or shorter if you pass it as a `GridRow` with its own `height`.

The other density controls are variables: `--cg-font-size`, `--cg-cell-padding` and `--cg-header-height`. Changing the font size does not change the row height, so adjust both.

Cells are one line. Text is clipped with an ellipsis and does not wrap.

## Styling cells and headers

Three column options style individual cells without writing a renderer.

| Option | Type | Applies to |
| --- | --- | --- |
| `cellClass` | `string \| (value, row) => string` | The cell element. |
| `cellStyle` | `(value, row) => Record<string, string \| number> \| undefined` | The cell element's inline style. Width and position set by the grid win. |
| `headerClass` | `string` | The header cell. |

The value passed to `cellClass` and `cellStyle` is the computed value, so a formula cell receives its result.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Line { id: number; item: string; margin: number }

const columns: CobaltGridColumn<Line>[] = [
  { key: 'item', title: 'Item', headerClass: 'left-heading' },
  {
    key: 'margin',
    title: 'Margin',
    dataType: 'percent',
    cellClass: (value) => (Number(value) < 0 ? 'is-negative' : ''),
    cellStyle: (value) => (Number(value) > 0.5 ? { fontWeight: 700 } : undefined),
  },
];

const rows: Line[] = [
  { id: 1, item: 'Core', margin: 0.62 },
  { id: 2, item: 'Support', margin: -0.08 },
];

export function Margins() {
  return <CobaltGrid<Line> rows={rows} columns={columns} height={200} />;
}
```

```css
.cg-root .is-negative { color: var(--cg-danger); }
.cg-root .left-heading { text-transform: uppercase; letter-spacing: 0.04em; }
```

Use theme variables in your own rules, so your styles follow the active theme.

## Built-in renderer classes

These class names are stable hooks for CSS. They are not part of the typed API.

| Class | Element |
| --- | --- |
| `cg-cell` | Every cell. Modifiers: `cg-cell-right`, `cg-cell-center` (alignment), `cg-pinned-left`, `cg-pinned-right`, `cg-cell-spanned`. |
| `cg-cell-text` | The text of a plain, `select` or `custom` cell. Clipped with an ellipsis. |
| `cg-cell-active`, `cg-cell-in-range`, `cg-cell-editing` | The active cell, cells inside a selection, and the cell being edited. |
| `cg-cell-invalid`, `cg-cell-warning` | Cells that failed a validator, as an error or as a warning. |
| `cg-cell-editor` | The built-in editor input or select. |
| `cg-badge` | The `badge` pill. Colour comes from `--cg-badge-color`. |
| `cg-progress`, `cg-progress-track`, `cg-progress-fill`, `cg-progress-label` | The `progress` bar. |
| `cg-rating`, `cg-rating-on`, `cg-rating-off` | The `rating` stars. |
| `cg-checkbox` | Boolean cells, the row selection checkbox and set filter checkboxes. |
| `cg-flash`, `cg-flash-up`, `cg-flash-down` | The overlay drawn when a `flashOnChange` value changes. |
| `cg-skeleton` | Placeholder bar for a server-side row that has not loaded. |
| `cg-row`, `cg-row-odd`, `cg-row-selected`, `cg-row-group`, `cg-row-pinned`, `cg-row-drag-over` | Rows and their states. Even rows get `cg-row-even`, which has no rule of its own. |
| `cg-group-field`, `cg-group-value`, `cg-group-count` | Parts of a group row's label. |
| `cg-tree-cell`, `cg-expand-btn` | The indented first cell of tree, group and master-detail rows, and its chevron button. |
| `cg-header-cell`, `cg-header-sorted`, `cg-header-right` | Header cells and their states. |
| `cg-fill-handle` | The drag handle at the corner of a selection. |

The `sparkline` renderer draws an `<svg>` with `aria-label="Sparkline"` and no class. Set its colours through the column's `sparkline` option.

## Reduced motion and forced colours

**Reduced motion.** Under `prefers-reduced-motion: reduce`, every animation and transition inside the grid root and inside popovers is cut to 0.01 ms. That covers the cell flash, hover transitions and the loading spinner. The rule uses `!important`, so it overrides animations you add inside `.cg-root`.

**Forced colours.** Under `forced-colors: active`, the stylesheet adds two rules: the active cell outline uses the system `Highlight` colour, and cells in a selected range get a dashed `Highlight` outline. Everything else is left to the browser's forced-colours handling. The `high-contrast` theme is a separate, authored theme for people who want a high-contrast look without the operating system mode.

## The custom element

`<cobalt-grid>` does not use `styles.css`. Its styles live inside its shadow root, and its variable set is smaller. It has five themes through the `theme` attribute: `obsidian`, `alpine`, `liquid-glass`, `compact-terminal` and `high-contrast`. There is no `midnight` or `paper`.

| Variable | Controls |
| --- | --- |
| `--cg-bg` | Grid background and inputs. |
| `--cg-surface` | Toolbar and status bar. |
| `--cg-header` | Header cells and toolbar buttons. |
| `--cg-border` | Borders. |
| `--cg-text` | Text. |
| `--cg-muted` | Status bar text. |
| `--cg-accent` | Edit field border and button hover border. |
| `--cg-hover` | Row and header hover. |

The names differ from the React grid's (`--cg-header` against `--cg-header-bg`, `--cg-muted` against `--cg-text-muted`). Styles from the page win over the element's own `:host` rules, so you can override them from outside:

```css
cobalt-grid {
  --cg-accent: #0f766e;
  --cg-hover: rgba(15, 118, 110, 0.12);
}
```
