# Feature matrix: Cobalt Grid against the mainstream grids

This page compares Cobalt Grid 2.6.0 with the grids people most often choose between: AG Grid, MUI X Data Grid, Handsontable, Syncfusion, DevExtreme, Kendo, TanStack Table and Tabulator. It says what each grid offers, which licence the feature needs, and where Cobalt Grid is weaker. Where a rival's page did not say, the cell reads Not checked. That is not the same as No.

Related pages: [Migration guide](MIGRATION_GUIDE.md), [API reference](API.md), [Keyboard and mouse](KEYBOARD.md), [Getting started](GETTING_STARTED.md), [Accessibility](ACCESSIBILITY.md).

## Contents

1. [How to read this page](#how-to-read-this-page)
2. [What was checked, and what was not](#what-was-checked-and-what-was-not)
3. [The grids at a glance](#the-grids-at-a-glance)
4. [Feature by feature](#feature-by-feature)
5. [Other grids in the survey](#other-grids-in-the-survey)
6. [Sources for other grids' cells](#sources-for-other-grids-cells)
7. [Where Cobalt Grid is weaker](#where-cobalt-grid-is-weaker)
8. [When to pick something else](#when-to-pick-something-else)

## How to read this page

| Mark | Meaning |
| --- | --- |
| Yes | The grid has it in its free or open licence. For Cobalt Grid that is every feature, as all of it is MIT. |
| Paid | It needs a commercial licence or a paid edition. The cell names the edition when a page does. Handsontable, DevExtreme and Syncfusion sell the whole grid, so a feature they have reads Paid. Syncfusion also has a free community licence for small firms, listed below. |
| Partial | Something close exists. The note says what is missing. |
| No | The grid's own pages say it is not offered. |
| Not checked | No official page stated it, or none was read. This is not evidence that the feature is missing. |

Details too long for a cell are listed under each table. Cobalt Grid marks come from this repository: [API](API.md), the [changelog](../CHANGELOG.md) and the source. Unless a note says otherwise, a Cobalt Grid feature is in the React component. The custom element has nearly all of them. See [Not in the element](API.md#not-in-the-element).

The Kendo column is KendoReact Data Grid. Its Paid cells are its Premium tier. Kendo UI for jQuery is a separate product and is listed in the summary only.

## What was checked, and what was not

| Source | Read on | What it gave |
| --- | --- | --- |
| This repository at 2.6.0 | 16 December 2026 | Every Cobalt Grid mark, size and count. |
| AG Grid pages: pricing, Community versus Enterprise, per-feature pages | 10 and 14 December 2026 | AG Grid 37.0.0 editions. |
| A survey of 12 grids and 321 items, behind roadmap Phase 7 | 11 December 2026 | Which grids have each feature, and which sell it. Versions: AG Grid 37.0.0, MUI X Data Grid 9.19.0, Ext JS 7.8 to 8.0, RevoGrid 4.34.0 and Pro, LyteNyte 2.2, Tabulator 6.7.1, Mantine React Table 2.0.0-beta.9, Simple Table 4.3.4, Glide Data Grid 6.0.4-alpha25, SVAR React DataGrid 2.7.9, TanStack Table 9.3.1, react-data-grid 7.0.0-beta.64. |
| Official pages of Handsontable, Syncfusion, DevExtreme, Kendo, MUI X, TanStack Table and Tabulator | 14 December 2026 | Licences, prices where shown, frameworks and feature lists. URLs below. |
| Vendor documentation pages for the cells listed under Sources for other grids' cells | 16 December 2026 | Filled or corrected cells for AG Grid, MUI X, Handsontable, Syncfusion, DevExtreme, Kendo, TanStack Table and Tabulator. |

The survey lists only what rivals had and Cobalt Grid did not on 11 December 2026. Cobalt Grid built all 141 items left on that list by 1.7.0. The survey names a grid only where its documentation showed the feature, so a grid it does not name may still have it. A cell filled from the survey says Yes, or Paid where the survey marks a paid edition. It does not say which edition.

Official pages read on 14 December 2026:

- Handsontable: [software licence](https://handsontable.com/docs/javascript-data-grid/software-license/), [pricing](https://handsontable.com/pricing), [docs home](https://handsontable.com/docs/javascript-data-grid/), [plugins](https://handsontable.com/docs/javascript-data-grid/api/plugins/), [export](https://handsontable.com/docs/javascript-data-grid/export-to-excel/), [formulas](https://handsontable.com/docs/javascript-data-grid/formula-calculation/), [themes](https://handsontable.com/docs/javascript-data-grid/themes/), [accessibility](https://handsontable.com/docs/javascript-data-grid/accessibility/).
- Syncfusion: [data grid](https://www.syncfusion.com/javascript-ui-controls/js-data-grid), [React data grid](https://www.syncfusion.com/react-components/react-data-grid), [what is new](https://www.syncfusion.com/products/whatsnew/grid-sdk), [community licence](https://www.syncfusion.com/products/communitylicense), [prices](https://www.syncfusion.com/sales/products/essentialjs2), [frozen columns](https://help.syncfusion.com/grid-sdk/react/data-grid/columns/frozen-column).
- DevExtreme: [overview](https://js.devexpress.com/Overview/DataGrid/), [licensing](https://js.devexpress.com/Licensing/), [buy](https://js.devexpress.com/Buy/), [editing](https://js.devexpress.com/jQuery/Documentation/Guide/UI_Components/DataGrid/Editing/), [accessibility](https://js.devexpress.com/jQuery/Documentation/Guide/Common/Accessibility/), [themes](https://js.devexpress.com/jQuery/Documentation/Guide/Themes_and_Styles/Predefined_Themes/).
- Kendo: [KendoReact grid](https://www.telerik.com/kendo-react-ui/components/grid), [free versus premium](https://www.telerik.com/kendo-react-ui/components/getting-started/free-vs-premium), [KendoReact pricing](https://www.telerik.com/kendo-react-ui/pricing), [Kendo UI for jQuery grid](https://www.telerik.com/kendo-jquery-ui/grid), [Kendo UI](https://www.telerik.com/kendo-jquery-ui).
- MUI X: [licensing](https://mui.com/x/introduction/licensing/), [pricing](https://mui.com/pricing/), [data grid](https://mui.com/x/react-data-grid/), [master-detail](https://mui.com/x/react-data-grid/master-detail/), [cell selection](https://mui.com/x/react-data-grid/cell-selection/), [pivoting](https://mui.com/x/react-data-grid/pivoting/), [accessibility](https://mui.com/x/react-data-grid/accessibility/).
- AG Grid: [pricing](https://www.ag-grid.com/license-pricing/), [licensing](https://www.ag-grid.com/javascript-data-grid/licensing/), [Community versus Enterprise](https://www.ag-grid.com/javascript-data-grid/community-vs-enterprise/), [accessibility](https://www.ag-grid.com/javascript-data-grid/accessibility/).
- TanStack Table: [site](https://tanstack.com/table/latest) and [repository](https://github.com/TanStack/table). Tabulator: [site](https://tabulator.info/) and [repository](https://github.com/olifolkerd/tabulator).

Known limits of this check:

- Pages were fetched through a summarising tool, not read in full. Marketing pages gave several Syncfusion and DevExtreme rows. Check the vendor's documentation before you rely on a row.
- The MUI X feature list lost its tick marks when fetched, so MUI X editions come from the licensing page, the per-feature pages and the survey. Where none states an edition, the cell says Paid with no edition or Not checked.
- AG Grid's pages disagree on multi-column sorting. The licensing summary lists it under Enterprise. The sorting page documents it with no edition, and its examples import from `ag-grid-community`. The matrix marks it Yes.
- DevExtreme sells subscription bundles, not feature tiers. A feature it has reads Paid with no edition. Syncfusion shows no tiers inside the grid licence, and has two React grids, the older `ej2-react-grids` and a newer pure React one. Some rows apply to the newer one only.
- The Handsontable, Syncfusion and DevExtreme pages did not show some features, such as Syncfusion undo and DevExtreme undo. The cell reads Not checked.
- The survey read Tabulator 6.7.1. The Tabulator site on 14 December 2026 showed 6.6.1. The TanStack site showed v9, and the survey read 9.3.1.
- Nothing was run. A cell shows that a feature is offered, not how well it works.
- Prices and licence terms change. The prices below are what the vendor's page showed on the date given. Check the vendor's page for current prices.

## The grids at a glance

| Grid | Version read | Licence | Frameworks | Free | Paid | Note |
| --- | --- | --- | --- | --- | --- | --- |
| Cobalt Grid | 2.6.0 | MIT | React, plus Vue, Angular, Svelte, Solid, Preact and Lit over a custom element, and the element on its own | Everything | Nothing | New. In production use since 2.0, but a short track record, one maintainer, no support contract. |
| AG Grid | 37.0.0 | Community is MIT. Enterprise is commercial. | React, Angular and Vue. Solid and Svelte through community integrations. | Sorting, filtering, editing, pagination, column pinning, row selection, CSV export | Row grouping, aggregation, pivot, tree data, master-detail, server-side row model, range selection, fill handle, clipboard, Excel and PDF export, formulas, side bar, menus, charts, AI Toolkit | The licensing page does not show a price until you configure a licence. Check the vendor's page. |
| MUI X Data Grid | 9.19.0 | Community is MIT. Pro and Premium are commercial. | React only | The core grid. The pages read did not give a full list. | Pro: tree data, master-detail, advanced filtering. Premium: row grouping, aggregation, pivot, cell selection, Excel export, AI assistant. | The pricing page showed Pro at $299 and Premium at $599 per developer per year on 14 December 2026. Check the vendor's page. |
| Handsontable | 19.0 | Commercial. It was MIT until 6.2.2 in December 2018. | JavaScript, React, Angular and Vue 3 | Nothing, except a free non-commercial licence for teaching and academic work. | Everything. There is one tier, which includes every feature and the XLSX add-on. Formulas use HyperFormula, which is licensed separately. | Priced by number of end users and not shown on the page. Trial of 45 days. |
| Syncfusion Data Grid | Essential Studio 2026 Volume 3. A grid version was not shown. | Commercial, with a free community licence for firms under $1 million in annual revenue, with 5 or fewer developers, 10 or fewer employees and no more than $3 million in outside capital. | JavaScript, Angular, React, Vue and Blazor | Everything, under the community licence if you qualify | Everything, otherwise | The prices page showed the Grid SDK at $959 and the UI Component Suite at $1,199 per developer per year on 14 December 2026, with a one-year minimum. Check the vendor's page. |
| DevExtreme DataGrid | 26.1 | Commercial only, with no free tier. | Angular, React, Vue and jQuery | Nothing. A 30-day trial. | Everything | The Buy page showed Complete at $899.99 new and $449.99 to renew on 14 December 2026. Check the vendor's page. |
| KendoReact Data Grid | Not shown | Free tier plus a premium licence | React | Column virtualisation, in-cell editing, CSV export, accessibility, localisation, basic theming | Row virtualisation, grouping, aggregation, master-detail, column pinning, Excel and PDF export, server data, menus, charts, multi-column sort and filter, clipboard | The pricing page showed Lite at $649, Priority at $749 and Ultimate at $1,199 per developer on 14 December 2026. It also says licences are perpetual with one year of support, so check the vendor's page. |
| Kendo UI for jQuery Grid | Not shown | Commercial | jQuery. The Kendo UI tier covers Angular, React, jQuery and Vue. | Not checked | Everything the page lists | Lite $799, Priority $899 and Ultimate $1,299 per developer per year on 14 December 2026. A free tier was not mentioned. |
| TanStack Table | v9 on the site, 9.3.1 in the survey | MIT, from its README | React, Preact, Vue, Solid, Svelte, Angular, Lit, Ember and Alpine, with a framework-agnostic core | Everything | Nothing | Headless. It supplies state and logic, not markup or styles. You build the UI. |
| Tabulator | 6.7.1 in the survey, 6.6.1 on the site | MIT, from its README | React, Angular and Vue, and plain JavaScript | Everything | Nothing. Commercial support plans exist. | Ships five themes and ARIA attributes. |

Kendo and Kendo UI for jQuery are separate products with separate prices. Their numbers are not added together.

## Feature by feature

Each table has Cobalt Grid first. A Paid cell names the edition where a page does. Cobalt Grid never reads Paid.

### Rendering and scale

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Row virtualisation | Yes | Yes | Paid, Pro | Paid | Paid | Paid | Paid, Premium | Yes, logic only | Yes |
| Column virtualisation | Yes | Yes | Yes | Paid | Paid | Paid | Yes | Yes, logic only | Partial, experimental |
| Batched live row updates | Yes | Yes | Paid, Pro | Not checked | Not checked | Paid | Not checked | Not checked | Not checked |
| Server-side row model | Yes | Paid, Enterprise | Paid, Pro | Partial | Paid | Paid | Paid, Premium | Partial, logic only | Yes |
| Server-side tree data | Yes | Paid, Enterprise | Paid, Pro | Not checked | Not checked | Not checked | Not checked | Partial, logic only | Not checked |
| Server-side pivot | Yes | Paid, Enterprise | Paid, Premium | Not checked | Not checked | Paid | Not checked | No | Not checked |
| Pages by number or cursor from a server | Yes | Paid, Enterprise | Yes | Not checked | Not checked | Paid | Paid, Premium | Yes, logic only | Partial, page numbers only |

- Row virtualisation: Cobalt scrolls past one million rows client side. Tall grids use scroll scaling.
- Batched live row updates: Cobalt batches thousands of updates in one pass and can flash changed cells.
- Server-side row model, Handsontable: Partial. Async cells only.
- Server-side row model: Cobalt edits need a data source that takes them. Rows and groups load in cached blocks.
- Server-side pivot: Cobalt sends sum, avg, min, max and count over the sync wire.

### Editing

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Inline cell editing with typed editors | Yes | Yes | Yes | Paid | Paid | Paid | Partial | Not checked | Yes |
| Whole-row editing | Yes | Yes | Yes | Not checked | Not checked | Paid | Paid, Premium | Not checked | Not checked |
| Undo and redo | Yes | Yes | Paid, Premium | Paid | Not checked | Not checked | Not checked | Not checked | Yes |
| Validation that refuses bad values | Yes | Yes | Yes | Paid | Not checked | Paid | Not checked | Not checked | Yes |
| Fill handle | Yes | Paid, Enterprise | Paid, Premium | Paid | Paid | Not checked | Not checked | Not checked | Yes |
| Range selection | Yes | Paid, Enterprise | Paid, Premium | Paid | Paid | Not checked | Not checked | Not checked | Yes |
| Copy and paste of ranges | Yes | Paid, Enterprise | Paid, Premium | Paid | Paid | Not checked | Paid, Premium | Not checked | Yes |

- Inline cell editing with typed editors, Kendo: Partial. In-cell is free, inline and custom editors are Premium.
- Undo and redo: Cobalt undoes edits and rows added, removed or moved.
- Validation that refuses bad values: Cobalt marks invalid cells. Refusing them is an option, not the default.
- Fill handle, Syncfusion: Paid. Newer React grid only.
- Fill handle: The element draws it only on cells that can be edited.
- Range selection: Cobalt has multiple ranges.
- Copy and paste of ranges: Cobalt round-trips with Excel and Google Sheets.

### Filtering

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Column filters for text, numbers and dates | Yes | Yes | Yes | Paid | Paid | Paid | Paid | Yes, logic only | Yes |
| Several conditions per column, AND or OR | Yes | Yes | Paid, Pro | Not checked | Paid | Not checked | Not checked | Not checked | Partial, no per-column UI |
| Set filter, a checkbox list of values | Yes | Paid, Enterprise | Not checked | Not checked | Paid | Paid | Not checked | Yes, logic only | Not checked |
| Filter builder with nested groups | Yes | Paid, Enterprise | Not checked | Not checked | Paid | Not checked | Not checked | Not checked | Not checked |
| Your own filter components | Yes | Yes | Yes | Not checked | Paid | Not checked | Not checked | Yes, logic only | Yes |
| Find with next and previous | Yes | Paid, Enterprise | Not checked | No | Not checked | No | Not checked | Not checked | Not checked |

- Column filters for text, numbers and dates: Cobalt has seventeen operators and floating filters.
- Set filter, a checkbox list of values: Cobalt reads at most 5,000 distinct values and shows 400.

### Sorting

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Multi-column sort | Yes | Yes | Paid, Pro | Paid | Paid | Paid | Paid, Premium | Yes, logic only | Yes |
| Your own sort cycle and start direction | Yes | Yes | Yes | Not checked | Not checked | Not checked | Not checked | Yes, logic only | Yes |

- Multi-column sort, AG Grid: Community, one AG page lists it as Enterprise.

### Grouping and pivot

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Row grouping | Yes | Paid, Enterprise | Paid, Premium | Partial, nested rows only | Paid | Paid | Paid, Premium | Yes, logic only | Yes |
| Aggregation and totals | Yes | Paid, Enterprise | Paid, Premium | Paid | Paid | Paid | Paid, Premium | Yes, logic only | Yes |
| Pivot | Yes | Paid, Enterprise | Paid, Premium | Not checked | Partial | Partial | Paid, Premium | No | Not checked |
| Tree data | Yes | Paid, Enterprise | Paid, Pro | Paid | Partial | Partial | Paid, Premium | Yes, logic only | Yes |
| Master-detail rows | Yes | Paid, Enterprise | Paid, Pro | Not checked | Paid | Paid | Paid, Premium | Yes, logic only | Not checked |
| Side bar with tool panels | Yes | Paid, Enterprise | Paid | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked |

- Pivot, Syncfusion: Partial. Separate product.
- Pivot, DevExtreme: Partial. Separate PivotGrid component.
- Pivot: Cobalt pivots in the grid, with totals, subtotals and a heat map.
- Tree data, Syncfusion: Partial. Newer React grid, and a separate Tree Grid.
- Tree data, DevExtreme: Partial. Separate TreeList component.
- Master-detail rows: The element draws the panel through renderDetailRow. The element also has detail grids, as `detailGrid` in `rowOptions`.
- Side bar with tool panels: Cobalt has columns, filters and pivot panels, with saved filters and a filter expression box. The element has the same side bar, and can draw the pivot panel, saved filters and filter pills in the grid as well.

### Export and import

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| CSV export | Yes | Yes | Yes | Paid | Paid | Paid | Yes | Not checked | Yes |
| Excel export | Yes | Paid, Enterprise | Paid, Premium | Paid | Paid | Paid | Paid, Premium | Not checked | Yes, needs SheetJS |
| Excel styles, merged cells, links and pictures | Yes | Paid, Enterprise | Paid | Partial, some styles only | Not checked | Not checked | Not checked | Not checked | Not checked |
| PDF export | Yes | Paid, Enterprise | No | Not checked | Paid | Paid | Paid, Premium | Not checked | Yes, needs jsPDF |
| Import of CSV and XLSX files | Yes | No | Not checked | Paid | Not checked | Not checked | Not checked | Not checked | Not checked |
| Print from the browser | Yes | Yes | Yes | Not checked | Paid | Not checked | Not checked | Not checked | Yes |

- Excel export, Handsontable: Paid. Needs the XLSX add-on.
- PDF export, Cobalt Grid: Needs your TrueType font beyond Western European.
- PDF export: Cobalt shapes Arabic and Hebrew. It does not shape Devanagari or Thai.
- Import of CSV and XLSX files: Cobalt also reads .xls and .xlsb with a reader you supply.

### Formulas, charts and sheets

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Formula engine | Yes, 206 functions | Paid, Enterprise | Paid, Premium | Paid | Paid | Not checked | Paid, Premium | Not checked | No |
| Formula suggestions and coloured references | Yes | Paid, Enterprise | Paid | Paid | Not checked | Not checked | Not checked | Not checked | No |
| Cell notes | Yes | Paid, Enterprise | Not checked | Paid | Not checked | Not checked | Not checked | Not checked | Not checked |
| Charts from a selection | Yes | Paid | Paid, Premium | Not checked | Partial | Not checked | Paid, Premium | Not checked | Not checked |
| Sparklines in cells | Yes | Paid, Enterprise | Not checked | Not checked | Partial | Not checked | Not checked | Not checked | No |

- Formula engine, Handsontable: Paid. HyperFormula, about 400 functions, licensed separately.
- Formula engine, Syncfusion: Paid. Function count not stated.
- Formula engine: Cobalt formulas follow their records through sorting, filtering and paging.
- Formula suggestions and coloured references: The element has them through `formulaHelp`.
- Cell notes: The element has them too.
- Charts from a selection, AG Grid: Paid. Enterprise Bundle.
- Charts from a selection, Syncfusion: Partial. Charts from grid data.
- Charts from a selection: The element draws charts as a part, with `enable-charts` and `chartModels`.
- Sparklines in cells, Syncfusion: Partial. Pivot Table only.

### Live data and sync

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Live updates pushed to every browser | Yes | No | Not checked | Not checked | Partial | Not checked | Partial | Not checked | Not checked |

- Live updates pushed to every browser, Cobalt Grid: New, not yet confirmed in production use.
- Live updates pushed to every browser, Syncfusion: Partial. WebSocket or SignalR.
- Live updates pushed to every browser, Kendo: Partial. Streaming and remote sources.
- Live updates pushed to every browser: Cobalt has a written wire protocol, a client, and Node and PHP reference servers.

### Theming and menus

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Themes and CSS variables | Yes, seven themes | Yes | Not checked | Paid | Partial | Partial | Partial | No | Not checked |
| Light and dark pair | Yes | Yes | Not checked | Paid | Paid | Paid | Not checked | Not checked | Yes |
| Strict content security policy | Yes | Yes | Yes | Partial, needs unsafe-inline | Partial, needs unsafe-inline | Partial, no full guarantee | Not checked | Not checked | Not checked |
| Context and column menus | Yes | Paid, Enterprise | Not checked | Paid | Paid | Paid | Paid, Premium | Not checked | Yes |
| Column pinning | Yes | Yes | Paid, Pro | Paid | Paid | Paid | Paid, Premium | Yes, logic only | Yes |

- Themes and CSS variables, Handsontable: Paid. CSS variables and a Theme Builder.
- Themes and CSS variables, Syncfusion: Partial. Themes and Theme Studio, CSS variables not stated.
- Themes and CSS variables, DevExtreme: Partial. Predefined themes, a ThemeBuilder, no CSS variables stated.
- Themes and CSS variables, Kendo: Partial. Basic theming is free.
- Themes and CSS variables, TanStack Table: Partial. You supply the CSS.

### Accessibility and locale

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Published accessibility statement | Yes, self-rated WCAG 2.2 AA report | Yes | Partial | Paid | Paid | Paid | Yes | Not checked | No |
| Changeable keyboard shortcuts | Yes | Yes | Yes | Partial, developer only | Partial, code only | Not checked | Not checked | Not checked | Yes |
| Right-to-left layout | Yes | Yes | Yes | Paid | Paid | Paid | Yes | Not checked | Yes |
| Touch and pen support | Yes | Yes | Yes | Not checked | Not checked | Not checked | Not checked | Not checked | Not checked |
| Languages shipped | Yes, 33 packs, all reviewed by native speakers up to 2.6.0. 35 newer strings are not checked yet | Yes | Yes | Yes | Yes | Not checked | Yes | Not checked | No, English only built in |

- Published accessibility statement, Cobalt Grid: Yes. A self-rated WCAG 2.2 AA report in [CONFORMANCE.md](CONFORMANCE.md). No screen reader pass yet and no independent audit.
- Published accessibility statement, AG Grid: VPAT and WCAG 2.2 AA report.
- Published accessibility statement, MUI X: Partial. Aims at WCAG 2.2 AA, no report.
- Published accessibility statement, Handsontable: Paid. Targets WCAG 2.2 A and AA.
- Published accessibility statement, Syncfusion: Paid. WCAG 2.2 claimed.
- Published accessibility statement, DevExtreme: Paid. Aims at WCAG, ARIA and Section 508.
- Published accessibility statement, Kendo: Accessibility listed as free.
- Published accessibility statement: Read the Accessibility page for what is and is not checked.
- Languages shipped, Cobalt Grid: Yes. 33 packs, all reviewed by native speakers up to 2.6.0. 35 newer strings are not checked yet.
- Languages shipped, AG Grid: 20 to 50 in the survey.
- Languages shipped, MUI X: 20 to 50 in the survey.
- Languages shipped, Handsontable: 22 dictionaries.
- Languages shipped, Tabulator: 20 to 50 in the survey.

### Frameworks

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| React | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Yes | Partial, community wrapper |
| Angular | Yes | Yes | No, React only | Yes | Yes | Yes | Yes, separate library | Yes | Partial, no official wrapper |
| Vue | Yes | Yes | No, React only | Yes | Yes | Yes | Yes, separate library | Yes | Partial, no official wrapper |
| Svelte | Yes | Partial | No, React only | No | No | No | Not checked | Yes | Partial, no official wrapper |
| Solid | Yes | Partial | No, React only | No | No | No | Not checked | Yes | Not checked |
| Plain JavaScript or a custom element | Yes | Yes | No, React only | Yes | Yes | Yes, jQuery | Partial | Yes | Yes |

- React: Yes here means supported, whatever the licence.
- Angular, Cobalt Grid: Yes. A typed wrapper over the element, with every view and `engine`.
- Vue, Cobalt Grid: Yes. A typed wrapper over the element, with every view and `engine`.
- Svelte, Cobalt Grid: Yes. A wrapper over the element, with every view and `engine`.
- Svelte, AG Grid: Partial. Community integration.
- Svelte, Handsontable: No. Not in the official list.
- Svelte, Syncfusion: No. Not in the official list.
- Svelte, DevExtreme: No. Not in the official list.
- Solid, Cobalt Grid: Yes. A wrapper over the element, with every view and `engine`.
- Solid, AG Grid: Partial. Community integration.
- Solid, Handsontable: No. Not in the official list.
- Solid, Syncfusion: No. Not in the official list.
- Solid, DevExtreme: No. Not in the official list.
- Plain JavaScript or a custom element, Cobalt Grid: Yes. The element has the Kanban, calendar and Gantt views, the developer tools and the theme designer. It has no headless parts. See Not in the element.
- Plain JavaScript or a custom element, Kendo: Partial. A separate jQuery product.
- Plain JavaScript or a custom element, TanStack Table: Framework-agnostic core.
- Plain JavaScript or a custom element: Cobalt Preact and Lit wrappers also sit on the element.

### AI

| Feature | Cobalt Grid | AG Grid | MUI X | Handsontable | Syncfusion | DevExtreme | Kendo | TanStack Table | Tabulator |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| MCP server for coding assistants | Yes | Yes | Not checked | Not checked | Partial | Not checked | Paid, Premium | Not checked | Not checked |
| Chat or prompt panel with your model | Yes | Paid, Enterprise | Paid, Premium | Not checked | Paid | Paid | Paid, Premium | Not checked | Not checked |
| Filters written in plain language | Yes | Paid, Enterprise | Paid, Premium | Not checked | Paid | Not checked | Not checked | Not checked | Not checked |

- MCP server for coding assistants, Syncfusion: Partial. WebMCP support in Volume 3.
- Chat or prompt panel with your model: Cobalt edits from an assistant go through a proposal and approval step.
- Filters written in plain language, Cobalt Grid: your own model through a function you pass, with a built-in English reader as the fallback. The grid ships no model and no key. The reader handles dates, ranges, negation, and and or across columns, and values the columns hold. It is English only.

## Other grids in the survey

The survey of 11 December 2026 also read these grids. The count is how many of the 321 items each one had. It measures how much of the list a grid covers, not quality. Licence and frameworks were not checked for most of them.

| Grid | Version read | Items it had of 321 | Licence |
| --- | --- | ---: | --- |
| Ext JS | 7.8 to 8.0 | 83 | Paid as a whole, per the survey |
| RevoGrid | 4.34.0, and Pro | 69 | Core is MIT and Pro is paid, per its pricing page read on 10 December 2026. Check the page for prices. |
| LyteNyte | Core and Pro 2.2 | 68 | Core and Pro editions. Not checked beyond that. |
| Mantine React Table | 2.0.0-beta.9 | 45 | Not checked |
| Simple Table | 4.3.4 | 39 | Not checked |
| Glide Data Grid | 6.0.4-alpha25 | 39 | Not checked |
| SVAR React DataGrid | 2.7.9 | 37 | Not checked |
| react-data-grid | 7.0.0-beta.64 | 20 | Not checked |

## Sources for other grids' cells

Cells below were checked against each vendor's official documentation on 16 December 2026. Each line gives the grid, the feature, the value and the page that supports it. Cells not listed come from the earlier checks above.

**AG Grid**

- AG Grid, Import of CSV and XLSX files: No. [link](https://www.ag-grid.com/javascript-data-grid/excel-import/)
- AG Grid, Live updates pushed to every browser: No. [link](https://www.ag-grid.com/javascript-data-grid/client-side-model/)
- AG Grid, Light and dark pair: Yes. [link](https://www.ag-grid.com/javascript-data-grid/theming-colors/)
- AG Grid, Filters written in plain language: Paid. [link](https://www.ag-grid.com/javascript-data-grid/ai-toolkit/)

**MUI X**

- MUI X, Row virtualisation: Paid. [link](https://mui.com/x/react-data-grid/virtualization/)
- MUI X, Column virtualisation: Yes. [link](https://mui.com/x/react-data-grid/virtualization/)
- MUI X, Batched live row updates: Paid. [link](https://mui.com/x/react-data-grid/row-updates/)
- MUI X, Server-side row model: Paid. [link](https://mui.com/x/react-data-grid/server-side-data/lazy-loading/)
- MUI X, Server-side tree data: Paid. [link](https://mui.com/x/react-data-grid/server-side-data/tree-data/)
- MUI X, Server-side pivot: Paid. [link](https://mui.com/x/react-data-grid/server-side-data/pivoting/)
- MUI X, Undo and redo: Paid. [link](https://mui.com/x/react-data-grid/undo-redo/)
- MUI X, Fill handle: Paid. [link](https://mui.com/x/react-data-grid/clipboard/#drag-to-fill)
- MUI X, Copy and paste of ranges: Paid. [link](https://mui.com/x/react-data-grid/clipboard/)
- MUI X, Multi-column sort: Paid. [link](https://mui.com/x/react-data-grid/sorting/#multi-sorting)
- MUI X, PDF export: No. [link](https://mui.com/x/react-data-grid/export/)
- MUI X, Formula engine: Paid. [link](https://mui.com/x/react-data-grid/formulas/)
- MUI X, Charts from a selection: Paid. [link](https://mui.com/x/react-data-grid/charts-integration/)
- MUI X, Column pinning: Paid. [link](https://mui.com/x/react-data-grid/column-pinning/)
- MUI X, Right-to-left layout: Yes. [link](https://mui.com/x/react-data-grid/localization/#rtl-support)
- MUI X, Filters written in plain language: Paid. [link](https://mui.com/x/react-data-grid/ai-assistant/)

**Handsontable**

- Handsontable, Column virtualisation: Paid. [link](https://handsontable.com/docs/javascript-data-grid/column-virtualization/)
- Handsontable, Validation that refuses bad values: Paid. [link](https://handsontable.com/docs/javascript-data-grid/cell-validator/)
- Handsontable, Find with next and previous: No. [link](https://handsontable.com/docs/javascript-data-grid/searching-values/)
- Handsontable, Row grouping: Partial. [link](https://handsontable.com/docs/javascript-data-grid/row-parent-child/)
- Handsontable, Excel styles, merged cells, links and pictures: Partial. [link](https://handsontable.com/docs/javascript-data-grid/export-to-excel/)
- Handsontable, Formula suggestions and coloured references: Paid. [link](https://handsontable.com/docs/javascript-data-grid/formula-builder/)
- Handsontable, Cell notes: Paid. [link](https://handsontable.com/docs/javascript-data-grid/comments/)
- Handsontable, Strict content security policy: Partial. [link](https://handsontable.com/docs/javascript-data-grid/security/)
- Handsontable, Changeable keyboard shortcuts: Partial. [link](https://handsontable.com/docs/javascript-data-grid/keyboard-shortcuts/)

**Syncfusion**

- Syncfusion, Several conditions per column, AND or OR: Paid. [link](https://help.syncfusion.com/grid-sdk/react/data-grid/filtering/filtering)
- Syncfusion, Your own filter components: Paid. [link](https://help.syncfusion.com/grid-sdk/react/data-grid/filtering/filtering)
- Syncfusion, Print from the browser: Paid. [link](https://help.syncfusion.com/grid-sdk/react/data-grid/print)
- Syncfusion, Strict content security policy: Partial. [link](https://ej2.syncfusion.com/react/documentation/troubleshoot/content-security-policy)
- Syncfusion, Changeable keyboard shortcuts: Partial. [link](https://help.syncfusion.com/grid-sdk/react/data-grid/accessibility)

**DevExtreme**

- DevExtreme, Column virtualisation: Paid. [link](https://js.devexpress.com/jQuery/Documentation/ApiReference/UI_Components/dxDataGrid/Configuration/scrolling/)
- DevExtreme, Batched live row updates: Paid. [link](https://js.devexpress.com/jQuery/Documentation/Guide/Data_Binding/Data_Layer/)
- DevExtreme, Server-side pivot: Paid. [link](https://js.devexpress.com/jQuery/Documentation/Guide/UI_Components/PivotGrid/Data_Binding/)
- DevExtreme, Pages by number or cursor from a server: Paid. [link](https://js.devexpress.com/jQuery/Documentation/Guide/UI_Components/DataGrid/Data_Binding/Custom_Sources/)
- DevExtreme, Validation that refuses bad values: Paid. [link](https://js.devexpress.com/jQuery/Documentation/Guide/UI_Components/DataGrid/Editing/)
- DevExtreme, Find with next and previous: No. [link](https://js.devexpress.com/jQuery/Documentation/ApiReference/UI_Components/dxDataGrid/Configuration/searchPanel/)
- DevExtreme, Strict content security policy: Partial. [link](https://js.devexpress.com/jQuery/Documentation/Guide/Common/Security_Considerations/)

**Kendo**

- Kendo, Pages by number or cursor from a server: Paid. [link](https://www.telerik.com/kendo-react-ui/components/getting-started/free-vs-premium)
- Kendo, Pivot: Paid. [link](https://www.telerik.com/kendo-react-ui/components/getting-started/free-vs-premium)
- Kendo, Tree data: Paid. [link](https://www.telerik.com/kendo-react-ui/components/getting-started/free-vs-premium)
- Kendo, Formula engine: Paid. [link](https://www.telerik.com/kendo-react-ui/components/spreadsheet/)
- Kendo, Angular: Yes. [link](https://www.telerik.com/kendo-angular-ui/components/grid/)
- Kendo, Vue: Yes. [link](https://www.telerik.com/kendo-vue-ui/components/grid/)
- Kendo, MCP server for coding assistants: Paid. [link](https://www.telerik.com/kendo-react-ui/components/ai-tools)

**TanStack Table**

- TanStack Table, Row virtualisation: Yes. [link](https://tanstack.com/table/v8/docs/guide/virtualization)
- TanStack Table, Column virtualisation: Yes. [link](https://tanstack.com/table/v8/docs/guide/virtualization)
- TanStack Table, Server-side row model: Partial. [link](https://tanstack.com/table/v8/docs/guide/virtualization)
- TanStack Table, Server-side tree data: Partial. [link](https://tanstack.com/table/v8/docs/guide/expanding)
- TanStack Table, Server-side pivot: No. [link](https://tanstack.com/table/v8/docs/guide/grouping)
- TanStack Table, Pages by number or cursor from a server: Yes. [link](https://tanstack.com/table/v8/docs/guide/pagination)
- TanStack Table, Column filters for text, numbers and dates: Yes. [link](https://tanstack.com/table/v8/docs/guide/column-filtering)
- TanStack Table, Set filter, a checkbox list of values: Yes. [link](https://tanstack.com/table/v8/docs/guide/column-faceting)
- TanStack Table, Your own filter components: Yes. [link](https://tanstack.com/table/v8/docs/guide/column-filtering)
- TanStack Table, Multi-column sort: Yes. [link](https://tanstack.com/table/v8/docs/guide/sorting)
- TanStack Table, Your own sort cycle and start direction: Yes. [link](https://tanstack.com/table/v8/docs/guide/sorting)
- TanStack Table, Row grouping: Yes. [link](https://tanstack.com/table/v8/docs/guide/grouping)
- TanStack Table, Aggregation and totals: Yes. [link](https://tanstack.com/table/v8/docs/guide/grouping)
- TanStack Table, Pivot: No. [link](https://tanstack.com/table/v8/docs/guide/grouping)
- TanStack Table, Tree data: Yes. [link](https://tanstack.com/table/v8/docs/guide/expanding)
- TanStack Table, Master-detail rows: Yes. [link](https://tanstack.com/table/v8/docs/guide/expanding)
- TanStack Table, Themes and CSS variables: No. [link](https://tanstack.com/table/v8/docs/introduction)
- TanStack Table, Column pinning: Yes. [link](https://tanstack.com/table/v8/docs/guide/column-pinning)

**Tabulator**

- Tabulator, Row virtualisation: Yes. [link](https://tabulator.info/docs/6.x/virtual-dom)
- Tabulator, Column virtualisation: Partial. [link](https://tabulator.info/docs/6.x/layout)
- Tabulator, Server-side row model: Yes. [link](https://tabulator.info/docs/6.x/data)
- Tabulator, Pages by number or cursor from a server: Partial. [link](https://tabulator.info/docs/6.x/page)
- Tabulator, Undo and redo: Yes. [link](https://tabulator.info/docs/6.x/history)
- Tabulator, Validation that refuses bad values: Yes. [link](https://tabulator.info/docs/6.x/validate)
- Tabulator, Fill handle: Yes. [link](https://tabulator.info/docs/6.x/range)
- Tabulator, Range selection: Yes. [link](https://tabulator.info/docs/6.x/range)
- Tabulator, Column filters for text, numbers and dates: Yes. [link](https://tabulator.info/docs/6.x/filter)
- Tabulator, Several conditions per column, AND or OR: Partial. [link](https://tabulator.info/docs/6.x/filter)
- Tabulator, CSV export: Yes. [link](https://tabulator.info/docs/6.x/download)
- Tabulator, Excel export: Yes. [link](https://tabulator.info/docs/6.x/download)
- Tabulator, PDF export: Yes. [link](https://tabulator.info/docs/6.x/download)
- Tabulator, Formula engine: No. [link](https://tabulator.info/docs/6.x/spreadsheet)
- Tabulator, Formula suggestions and coloured references: No. [link](https://tabulator.info/docs/6.x/spreadsheet)
- Tabulator, Sparklines in cells: No. [link](https://tabulator.info/docs/6.x/format)
- Tabulator, Light and dark pair: Yes. [link](https://tabulator.info/docs/6.x/theme)
- Tabulator, Context and column menus: Yes. [link](https://tabulator.info/docs/6.x/menu)
- Tabulator, Column pinning: Yes. [link](https://tabulator.info/docs/6.x/columns)
- Tabulator, Published accessibility statement: No. [link](https://tabulator.info/docs/6.x/accessibility)
- Tabulator, Right-to-left layout: Yes. [link](https://tabulator.info/docs/6.x/layout)
- Tabulator, Languages shipped: No. [link](https://tabulator.info/docs/6.x/localize)
- Tabulator, React: Partial. [link](https://tabulator.info/docs/6.x/frameworks)
- Tabulator, Angular: Partial. [link](https://tabulator.info/docs/6.x/frameworks)
- Tabulator, Vue: Partial. [link](https://tabulator.info/docs/6.x/frameworks)
- Tabulator, Svelte: Partial. [link](https://tabulator.info/docs/6.x/frameworks)

## Where Cobalt Grid is weaker

1. It is new. Version 2.0.0 reached npm in December 2026, and 2.6.0 is current. It is used in production, but nobody has run it for years at scale, so expect edge cases. Live data and workbooks are not yet confirmed in production use.
2. It has one maintainer and no support contract. Issues go to GitHub.
3. The first load is large next to the small cores of TanStack Table and Tabulator. A page that uses `<CobaltGrid />` downloads 383 kB, or 140 kB gzipped. The custom element is 243 kB, or 87 kB gzipped. `CobaltGridLite`, the element in a React component, is 252 kB, or 90 kB gzipped. Formulas, export, menus and charts load when first used.
4. The custom element has fewer features than the React component. It has no headless parts. The full list is [Not in the element](API.md#not-in-the-element). The Vue, Angular, Svelte, Solid, Preact and Lit packages sit on the element.
5. The accessibility report is self-rated. axe-core scans 80 states of the React grid and the element in three browsers and finds no violations of the rules it knows, but nobody has used the grid with a screen reader yet and no independent body has checked it. See the [conformance report](CONFORMANCE.md).
6. The server-side row model is read-only until your data source takes edits. It pages by number or cursor only when the source asks for it.
7. A formula that names another sheet counts rows in that sheet's stored order. `INDIRECT` reads A1 text only. There are no R1C1 references.
8. PDF export needs a TrueType font from you for text beyond Western European. It does not shape Devanagari or Thai.
9. Every drag has a route of clicks in a menu or an item box. Some routes need a prop, such as `onEditItem` or `onMoveCard`. See [Pointer alternatives to dragging](ACCESSIBILITY.md#pointer-alternatives-to-dragging).
10. About 8,955 unit tests and 1,599 Playwright tests pass. That shows the code does what the tests say. It does not replace years of use.

## When to pick something else

- You need a vendor to call, a service agreement or a record of years in production. Choose AG Grid, DevExtreme, Syncfusion, Kendo or Handsontable, which have companies behind them.
- You want a small core and your own markup and styles. TanStack Table is built for that.
- You are on Angular or Vue and need every feature. AG Grid, Syncfusion and DevExtreme ship full components for them. Cobalt Grid's packages there sit on the element.
- You need an independently audited accessibility report. AG Grid publishes one for each release. Cobalt Grid's report is self-rated, and no screen reader pass has been done yet.
- You want the full HyperFormula function set. Handsontable has it under a paid licence. Cobalt Grid has 206 functions, MIT.
- You are on Blazor. Syncfusion lists it. Cobalt Grid does not support it.

Cobalt Grid suits you when you want grouping, pivot, range selection, Excel export or formulas without a per-developer licence, and you can accept a new grid. The live demos and the benchmark on the website let you test it on your own data. `npm run bench:vs` times it next to AG Grid Community, MUI X Data Grid and TanStack Table in one browser. See [Benchmarks](BENCHMARKS.md#comparison-with-other-grids).
