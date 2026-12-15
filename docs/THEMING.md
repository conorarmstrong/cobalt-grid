# Theming

Every colour, size and radius in the React grid is a CSS custom property. A theme is a block of overrides and nothing else. This page lists the themes, every `--cg-*` variable, and the supported ways to build your own look.

Related pages: [API reference](API.md), [Architecture](ARCHITECTURE.md), [Getting started](GETTING_STARTED.md).

## Contents

1. [The seven themes](#the-seven-themes)
2. [Choosing a theme](#choosing-a-theme)
3. [CSS variables](#css-variables)
4. [Custom themes](#custom-themes)
5. [Mapping design-system tokens](#mapping-design-system-tokens)
6. [Following the system light or dark setting](#following-the-system-light-or-dark-setting)
7. [Density and row height](#density-and-row-height)
8. [Styling cells and headers](#styling-cells-and-headers)
9. [Built-in renderer classes](#built-in-renderer-classes)
10. [Remote cursors](#remote-cursors)
11. [CSS layers](#css-layers)
12. [Reduced motion and forced colours](#reduced-motion-and-forced-colours)
13. [Right-to-left styling](#right-to-left-styling)
14. [The custom element](#the-custom-element)
15. [Themes in code](#themes-in-code)
16. [Design tokens and Figma](#design-tokens-and-figma)
17. [The theme designer](#the-theme-designer)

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
| `--cg-col-hover` | `var(--cg-row-hover)` | The header and cells of the column under the pointer, with the grid option `highlightHoveredColumn`. Set it to give the column its own tint. |
| `--cg-row-selected` | `#171d33` | Rows selected with the checkbox. |
| `--cg-backdrop` | `none` | A `backdrop-filter` value for the root. `liquid-glass` sets `blur(22px) saturate(160%)`. |
| `--cg-shadow` | `0 14px 40px rgba(0,0,0,0.5), ...` | Shadow of popovers. |
| `--cg-pin-shadow` | `rgba(0, 0, 0, 0.35)` | The edge shadow beside the last pinned-left and first pinned-right column, and the cell editor's shadow. |
| `--cg-skeleton` | `rgba(148, 163, 184, 0.14)` | Placeholder bars in server-side rows that have not loaded. |

### Lines and text

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-border` | `#1e232e` | Cell, row, toolbar and panel dividers. |
| `--cg-border-strong` | `#2b3140` | The header's bottom edge, pinned column edges, popover borders, the scrollbar thumb, unlit rating stars and the chart drawer edge. |
| `--cg-border-control` | `#606879` | The 1px border of inputs, selects, the search box, buttons, segmented controls and swatches. It reaches 3 to 1 on the grid background, surface, elevated surface and header in every built-in theme, for WCAG 1.4.11. Set it to at least 3 to 1 against those if you write a theme. |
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
| `--cg-pending` | `#94a3b8` | Outline of a cell and edge of a row whose change a server has not yet accepted. |
| `--cg-flash-up` | `rgba(52, 211, 153, 0.34)` | Flash when a `flashOnChange` value rises. |
| `--cg-flash-down` | `rgba(248, 113, 113, 0.34)` | Flash when it falls. |

### Charts

The chart drawer, the charts made from models and the sparklines read these. Each is defined in terms of the variables above, so a theme changes the charts with no extra work. Set them on the grid, or pass a `ChartTheme` object to one chart. See [Chart themes](API.md#chart-themes). The custom element defines them on its chart stack with the `obsidian` palette, and takes a `ChartTheme` in a chart model.

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-chart-1` to `--cg-chart-8` | accent, `#22c55e`, `#38bdf8`, `#f59e0b`, `#ec4899`, `#a855f7`, `#14b8a6`, `#f97316` | Series and slice colours, in order. Every built-in theme holds 3 to 1 against `--cg-chart-bg`. `alpine` and `paper` darken series 2, 3, 4, 7 and 8 to do so. |
| `--cg-chart-font-family` | `var(--cg-font-family)` | Font of the chart's text. |
| `--cg-chart-text` | `var(--cg-text)` | Legend and slice labels. |
| `--cg-chart-muted` | `var(--cg-text-muted)` | Axis labels. |
| `--cg-chart-grid` | `var(--cg-border)` | Gridlines. |
| `--cg-chart-axis` | `var(--cg-border-strong)` | The zero line and the top edge of the drawer. |
| `--cg-chart-bg` | `var(--cg-surface)` | Chart background, and the hole of a donut. |
| `--cg-chart-positive` | `var(--cg-success)` | Rises in a waterfall. |
| `--cg-chart-negative` | `var(--cg-danger)` | Falls in a waterfall. |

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

### Editing the built-in themes

This is for contributors. The values of the seven built-in themes live in one table, `scripts/theme-tokens.json`. Edit the table, then run `npm run themes`. The script rewrites the theme blocks and the automatic light and dark blocks in `cobalt-grid.css`, the element's `theme-vars.ts` and `theme-vars-late.ts`, and `packages/react/src/theming/tokens.generated.ts`, which holds the token names, types and values that `createTheme` and the designer use. Do not edit those by hand. `npm run check:themes` and the test suite fail when they are stale.

A theme's optional `element` entry lists where the custom element differs from the stylesheet: `set` replaces a value and `omit` drops a variable.

## Mapping design-system tokens

These recipes point the grid's variables at the tokens of a design system. Each is one block to paste into your own stylesheet. Only `--cg-*` variables that exist in `cobalt-grid.css` are set.

### How the selector applies

Every recipe uses this selector:

```css
.cg-root.cg-vars,
.cg-portal.cg-vars {
  /* variables */
}
```

It follows from how the grid attaches its classes:

- The grid root has `cg-vars cg-root cg-theme-<name>`. The popover wrapper in the portal has `cg-vars cg-portal cg-theme-<name>`. Both match, so menus are themed too. A selector on `.cg-root` alone would leave menus in the base theme.
- `.cg-vars` and each `.cg-theme-<name>` block have one class, so they tie on specificity and the later rule in the file wins. Two classes outrank both whatever the load order. The recipes therefore work with any `theme` prop value.
- A recipe only sets the variables it lists. Inline values from the `style` prop still win over it, and that prop is copied to menus too.
- `var()` is resolved on the grid element, so the design-system tokens must be defined on `:root`, `html` or `body`. Menus render into `document.body`. A token defined on a wrapper `div` around your grid is not visible to them.
- The recipes use `color-mix()`, which the stylesheet already uses for badges. Row and surface variables are mixed to opaque colours on purpose. Pinned columns paint the hover and selection tint as an opaque layer, so a translucent value would let scrolled content show through.
- `--cg-root-bg` and `--cg-backdrop` are reset so the recipe also holds if you pick `liquid-glass`.

Light and dark come from the source tokens. Switch the design system's own tokens and the grid follows, with no theme prop change. `color-scheme: inherit` lets native scrollbars and inputs follow the page.

### Material Design 3

The names are the M3 system colour tokens, as in the `--md-sys-color-*` custom properties that Material Web and the Material Theme Builder CSS export produce. The grid does not ship them, so define them on `:root` first.

```css
.cg-root.cg-vars,
.cg-portal.cg-vars {
  --cg-font-family: var(--md-ref-typeface-plain, Roboto, ui-sans-serif, system-ui, sans-serif);
  --cg-radius: 12px;
  --cg-radius-sm: 8px;

  --cg-bg: var(--md-sys-color-surface);
  --cg-root-bg: var(--cg-bg);
  --cg-backdrop: none;
  --cg-surface: var(--md-sys-color-surface-container);
  --cg-surface-elevated: var(--md-sys-color-surface-container-high);
  --cg-header-bg: var(--md-sys-color-surface-container);
  --cg-pinned-bg: var(--md-sys-color-surface-container-low);
  --cg-group-bg: var(--md-sys-color-surface-container-low);
  --cg-row-stripe: color-mix(in srgb, var(--md-sys-color-on-surface) 3%, var(--md-sys-color-surface));
  --cg-row-hover: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, var(--md-sys-color-surface));
  --cg-row-selected: color-mix(in srgb, var(--md-sys-color-primary) 12%, var(--md-sys-color-surface));

  --cg-border: var(--md-sys-color-outline-variant);
  --cg-border-strong: var(--md-sys-color-outline);
  --cg-border-control: var(--md-sys-color-outline);
  --cg-text: var(--md-sys-color-on-surface);
  --cg-text-muted: var(--md-sys-color-on-surface-variant);

  --cg-accent: var(--md-sys-color-primary);
  --cg-accent-contrast: var(--md-sys-color-on-primary);
  --cg-accent-soft: color-mix(in srgb, var(--md-sys-color-primary) 16%, transparent);
  --cg-range-bg: color-mix(in srgb, var(--md-sys-color-primary) 12%, transparent);

  /* M3 has no success or warning role. Tertiary is a stand-in. Use your own colours if you have them. */
  --cg-success: var(--md-sys-color-tertiary);
  --cg-danger: var(--md-sys-color-error);
  --cg-warning: var(--md-sys-color-tertiary);
  --cg-flash-up: color-mix(in srgb, var(--md-sys-color-tertiary) 30%, transparent);
  --cg-flash-down: color-mix(in srgb, var(--md-sys-color-error) 30%, transparent);

  --cg-shadow: 0 8px 24px color-mix(in srgb, var(--md-sys-color-shadow, #000) 24%, transparent);
  --cg-pin-shadow: color-mix(in srgb, var(--md-sys-color-shadow, #000) 20%, transparent);
  --cg-skeleton: color-mix(in srgb, var(--md-sys-color-on-surface-variant) 16%, transparent);

  color-scheme: inherit;
}
```

### Tailwind theme colours

This recipe is for Tailwind CSS 4, where theme values are CSS variables named `--color-<palette>-<shade>`. Tailwind only writes the variables a class uses, and `@theme static` forces the ones defined in that block to be written. The block below defines named grid tokens there, as a light set and a dark set, then points the grid at them. Swap the palette references for your own colours.

```css
@import 'tailwindcss';

@theme static {
  --color-grid-bg: var(--color-white);
  --color-grid-surface: var(--color-slate-50);
  --color-grid-raised: var(--color-white);
  --color-grid-border: var(--color-slate-200);
  --color-grid-border-strong: var(--color-slate-300);
  --color-grid-text: var(--color-slate-900);
  --color-grid-muted: var(--color-slate-500);
  --color-grid-accent: var(--color-indigo-600);
  --color-grid-on-accent: var(--color-white);
  --color-grid-danger: var(--color-red-600);
  --color-grid-success: var(--color-emerald-600);
  --color-grid-warning: var(--color-amber-600);

  --color-grid-bg-dark: var(--color-slate-950);
  --color-grid-surface-dark: var(--color-slate-900);
  --color-grid-raised-dark: var(--color-slate-800);
  --color-grid-border-dark: var(--color-slate-800);
  --color-grid-border-strong-dark: var(--color-slate-700);
  --color-grid-text-dark: var(--color-slate-100);
  --color-grid-muted-dark: var(--color-slate-400);
  --color-grid-accent-dark: var(--color-indigo-400);
  --color-grid-on-accent-dark: var(--color-slate-950);
  --color-grid-danger-dark: var(--color-red-400);
  --color-grid-success-dark: var(--color-emerald-400);
  --color-grid-warning-dark: var(--color-amber-400);
}

.cg-root.cg-vars,
.cg-portal.cg-vars {
  --cg-radius: 0.5rem;
  --cg-radius-sm: 0.375rem;

  --cg-bg: var(--color-grid-bg);
  --cg-root-bg: var(--cg-bg);
  --cg-backdrop: none;
  --cg-surface: var(--color-grid-surface);
  --cg-surface-elevated: var(--color-grid-raised);
  --cg-header-bg: var(--color-grid-surface);
  --cg-pinned-bg: var(--color-grid-bg);
  --cg-group-bg: color-mix(in srgb, var(--color-grid-text) 5%, var(--color-grid-bg));
  --cg-row-stripe: color-mix(in srgb, var(--color-grid-text) 2.5%, var(--color-grid-bg));
  --cg-row-hover: color-mix(in srgb, var(--color-grid-text) 6%, var(--color-grid-bg));
  --cg-row-selected: color-mix(in srgb, var(--color-grid-accent) 14%, var(--color-grid-bg));

  --cg-border: var(--color-grid-border);
  --cg-border-strong: var(--color-grid-border-strong);
  --cg-border-control: var(--color-grid-muted);
  --cg-text: var(--color-grid-text);
  --cg-text-muted: var(--color-grid-muted);

  --cg-accent: var(--color-grid-accent);
  --cg-accent-contrast: var(--color-grid-on-accent);
  --cg-accent-soft: color-mix(in srgb, var(--color-grid-accent) 16%, transparent);
  --cg-range-bg: color-mix(in srgb, var(--color-grid-accent) 12%, transparent);

  --cg-success: var(--color-grid-success);
  --cg-danger: var(--color-grid-danger);
  --cg-warning: var(--color-grid-warning);
  --cg-flash-up: color-mix(in srgb, var(--color-grid-success) 28%, transparent);
  --cg-flash-down: color-mix(in srgb, var(--color-grid-danger) 28%, transparent);

  --cg-shadow: 0 12px 32px rgb(0 0 0 / 0.18), 0 2px 6px rgb(0 0 0 / 0.1);
  --cg-pin-shadow: rgb(0 0 0 / 0.12);
  --cg-skeleton: color-mix(in srgb, var(--color-grid-muted) 18%, transparent);

  color-scheme: light;
}

/* Dark. Put the dark class on html or body so menus in the portal see it. */
.dark .cg-root.cg-vars,
.dark .cg-portal.cg-vars {
  --cg-bg: var(--color-grid-bg-dark);
  --cg-surface: var(--color-grid-surface-dark);
  --cg-surface-elevated: var(--color-grid-raised-dark);
  --cg-header-bg: var(--color-grid-surface-dark);
  --cg-pinned-bg: var(--color-grid-bg-dark);
  --cg-group-bg: color-mix(in srgb, var(--color-grid-text-dark) 6%, var(--color-grid-bg-dark));
  --cg-row-stripe: color-mix(in srgb, var(--color-grid-text-dark) 3%, var(--color-grid-bg-dark));
  --cg-row-hover: color-mix(in srgb, var(--color-grid-text-dark) 7%, var(--color-grid-bg-dark));
  --cg-row-selected: color-mix(in srgb, var(--color-grid-accent-dark) 18%, var(--color-grid-bg-dark));

  --cg-border: var(--color-grid-border-dark);
  --cg-border-strong: var(--color-grid-border-strong-dark);
  --cg-border-control: var(--color-grid-muted-dark);
  --cg-text: var(--color-grid-text-dark);
  --cg-text-muted: var(--color-grid-muted-dark);

  --cg-accent: var(--color-grid-accent-dark);
  --cg-accent-contrast: var(--color-grid-on-accent-dark);
  --cg-accent-soft: color-mix(in srgb, var(--color-grid-accent-dark) 18%, transparent);
  --cg-range-bg: color-mix(in srgb, var(--color-grid-accent-dark) 14%, transparent);

  --cg-success: var(--color-grid-success-dark);
  --cg-danger: var(--color-grid-danger-dark);
  --cg-warning: var(--color-grid-warning-dark);
  --cg-flash-up: color-mix(in srgb, var(--color-grid-success-dark) 34%, transparent);
  --cg-flash-down: color-mix(in srgb, var(--color-grid-danger-dark) 34%, transparent);

  --cg-shadow: 0 14px 40px rgb(0 0 0 / 0.5), 0 2px 8px rgb(0 0 0 / 0.35);
  --cg-pin-shadow: rgb(0 0 0 / 0.35);
  --cg-skeleton: color-mix(in srgb, var(--color-grid-muted-dark) 18%, transparent);

  color-scheme: dark;
}
```

The dark block has three classes, so it beats the light block. It follows Tailwind's class-based dark mode, where `dark` sits on `html`. To follow the operating system instead, see [Following the system light or dark setting](#following-the-system-light-or-dark-setting). Tailwind 3 does not write palette variables. In that version, replace each `var(--color-<palette>-<shade>)` with `theme('colors.<palette>.<shade>')` and drop the `@theme` block.

### shadcn/ui

shadcn/ui defines its tokens on `:root` and redefines them under `.dark`. Because the grid reads the tokens through `var()`, one block covers both modes. The names below are the current ones, where each value is a full colour such as `oklch(0.205 0 0)`. If your project still stores bare HSL channels, wrap each reference, for example `hsl(var(--background))`.

```css
.cg-root.cg-vars,
.cg-portal.cg-vars {
  --cg-radius: var(--radius);
  --cg-radius-sm: calc(var(--radius) - 4px);

  --cg-bg: var(--background);
  --cg-root-bg: var(--cg-bg);
  --cg-backdrop: none;
  --cg-surface: var(--card);
  --cg-surface-elevated: var(--popover);
  --cg-header-bg: var(--muted);
  --cg-pinned-bg: var(--background);
  --cg-group-bg: var(--muted);
  --cg-row-stripe: color-mix(in srgb, var(--muted) 40%, var(--background));
  --cg-row-hover: var(--accent);
  --cg-row-selected: color-mix(in srgb, var(--primary) 12%, var(--background));

  --cg-border: var(--border);
  --cg-border-strong: var(--input);
  --cg-border-control: var(--muted-foreground);
  --cg-text: var(--foreground);
  --cg-text-muted: var(--muted-foreground);

  --cg-accent: var(--primary);
  --cg-accent-contrast: var(--primary-foreground);
  --cg-accent-soft: color-mix(in srgb, var(--primary) 16%, transparent);
  --cg-range-bg: color-mix(in srgb, var(--primary) 12%, transparent);

  /* shadcn/ui has no success or warning token. These are fixed colours. Replace them as you like. */
  --cg-success: #16a34a;
  --cg-danger: var(--destructive);
  --cg-warning: #d97706;
  --cg-flash-up: rgb(22 163 74 / 0.28);
  --cg-flash-down: color-mix(in srgb, var(--destructive) 28%, transparent);

  --cg-shadow: 0 12px 32px rgb(0 0 0 / 0.18), 0 2px 6px rgb(0 0 0 / 0.1);
  --cg-pin-shadow: rgb(0 0 0 / 0.14);
  --cg-skeleton: color-mix(in srgb, var(--muted-foreground) 18%, transparent);

  color-scheme: inherit;
}
```

#### Install it with the shadcn CLI

The block above is also a registry item, so the CLI can add it with a ready wrapper component. The item is `examples/shadcn/cobalt-grid.json`. Host that file on any static server, such as the raw file URL of the repository, then run:

```bash
npx shadcn@latest add https://<your-host>/cobalt-grid.json
```

The CLI installs `@cobalt-grid/react`, writes `components/ui/cobalt-grid.tsx` and adds the variables above to your global stylesheet. Use it like this:

```tsx
import { DataGrid } from '@/components/ui/cobalt-grid';

export function Orders() {
  return <DataGrid rows={rows} columns={columns} height={420} />;
}
```

`DataGrid` takes every `CobaltGrid` prop. It sets `theme="alpine"`, `height={400}` and a `text-sm` class unless you pass your own. The theme only matters for the variables the recipe does not set. The component source is `examples/shadcn/cobalt-grid.tsx`. After you change it, run `node scripts/build-shadcn-registry.mjs` to rebuild the JSON. The script's `--check` option fails when the JSON is stale.

shadcn/ui puts the `dark` class on `html`. Menus in the portal sit under `body`, so they see the same tokens. If you put `dark` on a wrapper element instead, menus will stay light.

## Following the system light or dark setting

The built-in option is the simplest. The two routes after it are patterns for cases it does not cover. All of them read `prefers-color-scheme`.

### Built-in automatic theme

Pass `'auto'`, or an object with a light and a dark theme name.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

export function Automatic() {
  return (
    <>
      <CobaltGrid<Row> rows={rows} columns={columns} theme="auto" height={200} />
      <CobaltGrid<Row> rows={rows} columns={columns} theme={{ light: 'paper', dark: 'midnight' }} height={200} />
    </>
  );
}
```

`'auto'` means `{ light: 'alpine', dark: 'obsidian' }`. Any two of the seven themes work.

How it works:

- The root gets the classes `cg-auto`, `cg-auto-light-<name>` and `cg-auto-dark-<name>`. The stylesheet applies each theme's variables inside a `prefers-color-scheme` media query, so the browser chooses before first paint. There is no script, no flash, and server rendering is correct for every user.
- The same classes go on the wrapper of every portalled menu, so popovers match the grid. See [Popovers in portals](ARCHITECTURE.md#popovers-in-portals).
- The browser re-evaluates the query when the system setting changes, so the colours switch live.
- A small hook also follows the setting, for the one thing CSS cannot change: the row height. A pair that includes `compact-terminal` switches between 28 px and 36 px with the colours. On the server it assumes light, then corrects on the client.
- `data-theme` on the root is `auto`. The `cg-theme-<name>` class is not present.
- Inline variables from the `style` prop apply in both modes.

The blocks in the stylesheet between `auto-themes:start` and `auto-themes:end` are copies of the theme blocks. A test fails if they drift apart.

### With the theme prop

Read the media query in React and pass the result to `theme`. `useSyncExternalStore` is in React 18, which is the minimum peer version.

```tsx
import { useSyncExternalStore } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CobaltGridTheme } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

const QUERY = '(prefers-color-scheme: dark)';

function subscribe(onChange: () => void) {
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

function useSystemTheme(light: CobaltGridTheme, dark: CobaltGridTheme): CobaltGridTheme {
  const isDark = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => true,
  );
  return isDark ? dark : light;
}

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

export function SystemThemed() {
  const theme = useSystemTheme('alpine', 'obsidian');
  return <CobaltGrid<Row> rows={rows} columns={columns} theme={theme} height={200} />;
}
```

The third argument is the server snapshot. Server rendering and the first client render use the dark theme, and React then corrects to the real setting. If you render on the server and many users are in light mode, expect one flash. Any pair of the seven themes works, such as `paper` and `midnight`. This route also carries each theme's other settings, such as the `compact-terminal` row height.

### With pure CSS

This works with the current stylesheet. The `theme` prop defaults to `obsidian`, and the stylesheet gives `obsidian` no block of its own, but the class `cg-theme-obsidian` is still put on every grid and popover that does not set another theme. A media query can swap that theme's variables to the `alpine` values:

```css
@media (prefers-color-scheme: light) {
  .cg-vars.cg-theme-obsidian {
    --cg-bg: #ffffff;
    --cg-surface: #f7f8fa;
    --cg-surface-elevated: #ffffff;
    --cg-header-bg: #f7f8fa;
    --cg-row-hover: #f3f6fb;
    --cg-row-stripe: #fbfcfd;
    --cg-row-selected: #e8f0fe;
    --cg-group-bg: #f3f5f9;
    --cg-pinned-bg: #fcfcfd;
    --cg-border: #e6e9ee;
    --cg-border-strong: #d3d8e0;
    --cg-border-control: #858fa0;
    --cg-text: #12161f;
    --cg-text-muted: #5f6b80;
    --cg-accent: #2563eb;
    --cg-accent-contrast: #ffffff;
    --cg-accent-soft: rgba(37, 99, 235, 0.12);
    --cg-range-bg: rgba(37, 99, 235, 0.09);
    --cg-success: #059669;
    --cg-danger: #dc2626;
    --cg-warning: #d97706;
    --cg-flash-up: rgba(5, 150, 105, 0.22);
    --cg-flash-down: rgba(220, 38, 38, 0.2);
    --cg-shadow: 0 12px 32px rgba(16, 24, 40, 0.14), 0 2px 6px rgba(16, 24, 40, 0.08);
    --cg-pin-shadow: rgba(16, 24, 40, 0.1);
    --cg-skeleton: rgba(16, 24, 40, 0.08);
    color-scheme: light;
  }
}
```

Load this file after `styles.css`. The grid needs no prop.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';
import './system-theme.css';

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

export function SystemThemedByCss() {
  return <CobaltGrid<Row> rows={rows} columns={columns} height={200} />;
}
```

Why the selector applies:

- `.cg-vars.cg-theme-obsidian` has two classes, so it beats `.cg-vars` whatever the load order.
- The popover wrapper has `cg-vars` and the same theme class, so menus switch with the grid. A `.cg-root` selector would miss them.
- Dark systems keep the obsidian values, because the media query does not match.
- Variables that `alpine` does not set keep their obsidian values, which is also what `alpine` does.

Limits of this route:

- It only works while the grid uses the `obsidian` theme, so leave `theme` unset. A grid with `theme="midnight"` needs the same block on `.cg-vars.cg-theme-midnight`.
- It copies the `alpine` values, so it will not pick up later changes to `alpine`. Copy again after an upgrade.
- The `data-theme` attribute on the root still says `obsidian`.
- Inline variables from the `style` prop win over it.

To use a design-system look for each mode, put the light recipe values in the `prefers-color-scheme: light` block and leave the dark values as the base. With the token recipes above this is rarely needed, because the tokens already switch.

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
| `cg-cell-pending`, `cg-row-pending` | A cell or row with a change not yet accepted by a server. They also carry `aria-busy`. |
| `cg-cell-rejected`, `cg-row-rejected`, `cg-reject-marker` | A cell or row whose change a server refused, and the corner mark on the cell. The reason is the `title`. |
| `cg-cell-elsewhere`, `cg-elsewhere-marker` | A cell whose editor is open while its value changed elsewhere, and the corner mark on it. Drawn in `--cg-warning`. |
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

## Remote cursors

The `remoteCursors` prop draws other users' active cells. Each cursor brings its own colour. The rest is themed with variables, which you can set on the grid root or on a parent.

| Variable | Default | Controls |
| --- | --- | --- |
| `--cg-remote-cursor-width` | `2px` | Thickness of the outline. |
| `--cg-remote-cursor-label-fg` | `#ffffff` | Text colour of the name label. |
| `--cg-remote-cursor-label-size` | `11px` | Font size of the name label. |
| `--cg-remote-cursor-label-radius` | `3px` | Corner radius of the name label. |
| `--cg-remote-color` | the cursor's `color` | Set by the grid on each mark, from the cursor. Do not set it. Falls back to `--cg-accent`. |

The label text is white by default. Pick cursor colours with enough contrast against it, or change `--cg-remote-cursor-label-fg`.

| Class | Element |
| --- | --- |
| `cg-cell-remote` | A cell that has at least one remote cursor on it. |
| `cg-remote-cursor` | The outline layer inside the cell. It ignores the pointer. |
| `cg-remote-cursor-labels`, `cg-remote-cursor-label` | The name labels, in the top right corner of the cell. They are hidden from assistive technology, which reads a separate text description instead. |

```css
.cg-root {
  --cg-remote-cursor-width: 3px;
  --cg-remote-cursor-label-size: 12px;
}
```

In forced colours mode the outline and labels use `CanvasText` and `Canvas`, so users are told apart by their names and not by colour.

## CSS layers

`@cobalt-grid/react/styles.layered.css` is the stylesheet inside the layer `cobalt-grid`. CSS you write outside any layer beats layered CSS whatever its specificity, so overrides need no `!important`. Use the file in place of `styles.css`, and keep it beside `cobalt-grid.css`, which it imports. To order the grid among your own layers, declare them first: `@layer reset, cobalt-grid, app;`. The rules for a strict content security policy are in [API.md](./API.md#content-security-policy-and-css-layers).

## Reduced motion and forced colours

**Reduced motion.** Under `prefers-reduced-motion: reduce`, every animation and transition inside the grid root and inside popovers is cut to 0.01 ms. That covers the cell flash, hover transitions and the loading spinner. The rule uses `!important`, so it overrides animations you add inside `.cg-root`.

**Forced colours.** Under `forced-colors: active`, the stylesheet adds two rules: the active cell outline uses the system `Highlight` colour, and cells in a selected range get a dashed `Highlight` outline. Everything else is left to the browser's forced-colours handling. The `high-contrast` theme is a separate, authored theme for people who want a high-contrast look without the operating system mode.

## Right-to-left styling

The stylesheet uses CSS logical properties, so one rule set serves both directions. Write your own overrides the same way: `padding-inline-start` instead of `padding-left`, `inset-inline-end` instead of `right`, `text-align: start` and `end` instead of `left` and `right`. A physical `left` or `right` in an override stays fixed in a right-to-left grid and will look wrong there.

When `dir="rtl"` is set, the root and each popover carry `dir="rtl"`. Target it with `.cg-root[dir='rtl']` and `.cg-portal[dir='rtl']`.

| Name | Where | Meaning |
| --- | --- | --- |
| `--cg-dir-sign` | Root and popovers | `1` in left to right, `-1` in right to left. Multiply an x offset by it to mirror a shadow or an inset. Set by the stylesheet, so do not set it yourself. |
| `.cg-icon-dir` | Directional icons | Chevrons, undo and redo. Flipped with `scaleX(-1)` in right-to-left. Add the class to your own icons that point along the row. |
| `.cg-pinned-left`, `.cg-pinned-right` | Pinned cells | Names are kept for compatibility. They mean the start and end sides. |
| `.cg-range-left`, `.cg-range-right` | Range edge cells | The start and end edge of a selected range. |

Number columns keep `direction: ltr`. Your own number renderers should do the same, or wrap the value in an element with `dir="ltr"`.

## The custom element

`<cobalt-grid>` does not use `styles.css`. Its styles live inside its shadow root. It has the same seven themes as the React grid, chosen with the `theme` attribute, and it reads the same `--cg-*` variables. The theme values are copied from `cobalt-grid.css`, so a theme looks the same in both. `theme="auto"` follows the system setting, with alpine when it is light and obsidian when it is dark.

```html
<cobalt-grid theme="midnight" height="420px"></cobalt-grid>
```

`obsidian` is the default. A theme sets only the variables that differ from obsidian, as in the React stylesheet. `compact-terminal` also changes the row height to 28 px. Set `row-height` on the element to override the row height for any theme.

The variables in [CSS variables](#css-variables) all apply, with these differences:

- `--cg-success`, `--cg-warning`, `--cg-accent-contrast`, `--cg-row-selected`, `--cg-flash-up`, `--cg-flash-down` and `--cg-font-mono` are defined and not used.
- Menus and popovers are drawn inside the shadow root, next to the grid. Variables set on the element reach them with no extra work.
- Styles from the page win over the element's own `:host` rules, so set variables on the element or on a rule that matches it. A variable set on an ancestor is replaced by the element's own `:host` block, as in the React grid.

```css
cobalt-grid {
  --cg-accent: #0f766e;
  --cg-accent-soft: rgba(15, 118, 110, 0.14);
  --cg-range-bg: rgba(15, 118, 110, 0.1);
}
```

Fonts are not loaded. The font stacks name Inter, JetBrains Mono and Source Serif 4 first, then fall back to system fonts.

### Old variable names

Earlier versions of the element used three names that differ from the React grid. They still work when set from outside, and the new name wins if you set both.

| Old name | Now |
| --- | --- |
| `--cg-header` | `--cg-header-bg` |
| `--cg-muted` | `--cg-text-muted` |
| `--cg-hover` | `--cg-row-hover` |

Prefer the new names. The old ones may be removed in a later major version.

### Parts of the element you can target

Inside the shadow root the classes of the grid are the React grid's: `.cg-viewport`, `.cg-header`, `.cg-header-cell`, `.cg-row`, `.cg-cell`, `.cg-cell-in-range`, `.cg-cell-active`. The chrome has `.wrap`, `.toolbar`, `.grid`, `.pager`, `.status` and `.popover`. They are not part of a stable API, and page CSS cannot reach them because they sit inside the shadow root. Use the variables.

## Themes in code

`createTheme` from `@cobalt-grid/react/theme` builds a theme from typed settings and gives back the props to spread on the grid. It is a subpath, so a page that does not import it does not download it. The full option list is in [Themes in code](API.md#themes-in-code) in the API reference.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import { createTheme } from '@cobalt-grid/react/theme';
import '@cobalt-grid/react/styles.css';

interface Row { id: number; name: string }

const columns: CobaltGridColumn<Row>[] = [{ key: 'name', title: 'Name' }];
const rows: Row[] = [{ id: 1, name: 'Aoife' }];

const theme = createTheme({
  base: 'alpine',
  accent: '#e11d48',
  fontFamily: "'Source Serif 4', serif",
  density: 'compact',
});

export function Branded() {
  return <CobaltGrid<Row> rows={rows} columns={columns} height={220} {...theme.props} />;
}
```

`theme.props` is `{ theme, style, icons?, rowHeight? }`. `theme` is the base name, so theme-only rules such as the glass blur still apply. `style` holds only the tokens that differ from the base, so it stays short. Every token is typed: `tokens: { '--cg-bg': '#101418' }` is checked against `ThemeTokenName`, a union that is generated from `scripts/theme-tokens.json`. A token added to the table appears in the type after `npm run themes`.

To use the theme from a stylesheet instead, call `theme.css('.my-grid')` at build time or in a `<style>` element, and put the class on the grid. The default selector `.cg-vars.cg-custom-<name>` beats a single theme class. Menus open in a portal outside the grid, so give the class to `GridTheme` from `@cobalt-grid/react/ui` too, or use `style`, which reaches them.

### Mixing parts of themes

A theme has four parts, and each can come from a different built-in theme.

| Part | Option | Tokens |
| --- | --- | --- |
| Colours | `colours` | Every colour token, the chart colours, shadows, `--cg-backdrop` and `color-scheme`. |
| Controls | `inputs` | `--cg-radius` and `--cg-radius-sm`. These are the only shape variables the stylesheet has. |
| Icons | `icons` | The grid's `icons` prop. |
| Density | `density` | `--cg-font-size`, `--cg-header-height`, `--cg-cell-padding` and the row height. |

```ts
const theme = createTheme({ base: 'alpine', colours: 'midnight', inputs: 'paper', icons: 'bold', density: 'comfortable' });
```

The base supplies everything you do not take from another theme. Only `paper` and `compact-terminal` set a radius of their own, so `inputs` makes a difference with those two. A colour theme with its own `color-scheme` brings it along, so form controls and scrollbars match.

Two icon sets ship besides the built-in one. `'bold'` draws the same shapes with heavy strokes and square ends. `'duotone'` uses light strokes and tints the inside of the closed shapes. They are not other icon families: they re-style the grid's own paths. For a different family, pass your own map as `icons`, for example `icons: { search: <MySearchIcon />, filter: ({ size }) => <MyFilter size={size} /> }`. `iconSet('bold')` returns the map, so you can start from it and replace single icons.

## Design tokens and Figma

Every theme exports as design tokens, and a token file turns back into a theme.

```ts
import { createTheme, themeToDtcg, themesToTokensStudio, builtInThemesToDtcg, themeFromTokens } from '@cobalt-grid/react/theme';

const theme = createTheme({ name: 'brand', base: 'alpine', accent: '#e11d48' });

JSON.stringify(themeToDtcg(theme), null, 2);        // one theme, W3C Design Tokens (DTCG)
JSON.stringify(builtInThemesToDtcg(), null, 2);     // all seven built-in themes in one file
JSON.stringify(themesToTokensStudio([theme]), null, 2); // Tokens Studio for Figma

const back = themeFromTokens(jsonText);             // a CobaltTheme again
```

The DTCG file has the groups `colours`, `typography`, `shape` and `density`, with `$type` and `$value` on each token. Colours are `color`, font stacks are `fontFamily` and sizes are `dimension`. Shadows, the backdrop and `color-scheme` have no DTCG type, so they are `string`. Each token carries its CSS name in `$extensions["cobalt-grid"].token`, and the file records the base theme, density, row height and icon set name there too. The Tokens Studio file has one token set per theme, with `$themes` and `$metadata`, and uses its types `color`, `fontFamilies`, `fontSizes`, `borderRadius`, `spacing`, `sizing` and `other`.

By default colours and sizes are written as CSS text, which Tokens Studio and most tools read. Pass `{ valueFormat: 'object' }` for the objects of the 2025.10 DTCG draft.

### The round trip

1. Export a theme as DTCG or Tokens Studio JSON, from code or from the Export tab of the designer.
2. Load the file into Figma with a plugin that reads those formats, such as Tokens Studio, and design with the variables.
3. Export the tokens again from that plugin as JSON.
4. Call `themeFromTokens(json)`, or paste the file into the designer's import box. The result is a theme you spread on the grid or export as CSS.

`themeFromTokens` matches tokens in this order: the CSS name in `$extensions` (files this package wrote), your `map` option, then the last one or two path segments, read without case, spaces or dashes. So `colours.row-hover`, `Colour/Row hover` and `rowHover` all mean `--cg-row-hover`. `{group.token}` references are resolved. It reads colours as hex or `rgb()` text, as `{ hex }` objects and as sRGB component objects, sizes as `"13px"`, `13`, or `{ value, unit }`, and font stacks as text or arrays. A token it does not know, or cannot read, goes to `onSkip` and leaves the base theme's value in place. It does not run anything in the file and does not read icons.

What this does not include:

- No `.fig` file ships. A Figma file cannot be produced here, so there is no Cobalt Grid component kit in Figma. What you get is the token side: every theme as variables you can load, and the way back into code.
- The importer is written against the DTCG and Tokens Studio formats, and tested with files made by this package and with hand-written files in those shapes. It has not been run against an export from a live Figma file, so check the result of your first real export. Use `map` for token names it does not guess.

## The theme designer

`ThemeDesigner` from `@cobalt-grid/react/designer` is a visual designer, and it is the former theme builder demo made reusable. It is also the way to explore the options above without writing code.

```tsx
import { ThemeDesigner } from '@cobalt-grid/react/designer';

export function Designer() {
  return <ThemeDesigner initial={{ base: 'obsidian' }} height={420} />;
}
```

It has a live preview grid, with a WCAG contrast check for the main text pairs under it, and three tabs.

- **Theme.** Choose the base, the colours, the controls, the icon set and the density, then edit any token. Hex colours get a picker, pixel sizes get a number input, and every token has a text box. A `*` marks an edited token. Changing the base or the colours clears single-token edits.
- **Grid.** Toggles for common options, and the props to copy, listing only what differs from the defaults.
- **Export.** CSS, `createTheme` code, DTCG tokens and Tokens Studio tokens, each with a copy button, and a box to import a token file.

The designer's code loads when the first one is drawn, and the main entry does not import it. Its interface is in English only.

The custom element has the same designer as its own tag. `import '@cobalt-grid/web-components/designer'` defines `<cobalt-theme-designer>`, with the same three tabs, the contrast check and the same exports. Its Grid tab toggles the element's attributes, and its `createTheme` code imports from `@cobalt-grid/web-components/theme`. Give it `for="my-grid"`, the id of a `<cobalt-grid>`, and it edits that grid in place instead of drawing a preview. See [Theme designer in the element](API.md#theme-designer-in-the-element).
