# Getting started

This guide takes you from an empty page to a grid with editing, filtering, grouping, formulas, streaming data and a server-side row model. Every example uses names from the source. For the full list of props and methods, see the [API reference](API.md).

## Contents

1. [Install](#install)
2. [A first grid](#a-first-grid)
3. [Column definitions](#column-definitions)
4. [Column data types](#column-data-types)
5. [Editing](#editing)
6. [Controlled state](#controlled-state)
7. [Sorting](#sorting)
8. [Filtering](#filtering)
9. [Row selection](#row-selection)
10. [Grouping, pivot, tree data and master-detail](#grouping-pivot-tree-data-and-master-detail)
11. [Formulas](#formulas)
12. [Streaming updates](#streaming-updates)
13. [The server-side row model](#the-server-side-row-model)
14. [Import and export](#import-and-export)
15. [Workbooks](#workbooks)
16. [The custom element](#the-custom-element)
17. [Loading on demand](#loading-on-demand)
18. [Server-side rendering](#server-side-rendering)
19. [Known limits](#known-limits)

## Install

Every package is on npm at 2.6.0. Install the one you need:

```bash
npm install @cobalt-grid/react        # React 18 or 19
npm install @cobalt-grid/web-components   # custom element
npm install @cobalt-grid/core         # engine only
```

To run the demos from a clone:

```bash
git clone https://github.com/conorarmstrong/cobalt-grid.git
cd cobalt-grid
npm install
npm run dev
```

You need Node 22 or later. `npm run dev` starts the demo site from `apps/demos`. The npm workspaces link the packages into it, so a new file under `apps/demos/src/demos` can import `@cobalt-grid/react` and try any example below.

The imports in this guide work as written once the package is installed.

The React package needs one stylesheet import. Without it the grid is unstyled.

```ts
import '@cobalt-grid/react/styles.css';
```

## A first grid

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Account {
  id: number;
  company: string;
  arr: number;
  growth: number;
  trend: number[];
}

const columns: CobaltGridColumn<Account>[] = [
  { key: 'company', title: 'Company', pinned: 'left', flex: 1 },
  { key: 'arr', title: 'ARR', dataType: 'currency', editable: true },
  { key: 'growth', title: 'Growth', dataType: 'percent' },
  { key: 'trend', title: 'Trend', dataType: 'sparkline' },
];

const rows: Account[] = [
  { id: 1, company: 'Northstar', arr: 184000, growth: 0.21, trend: [4, 6, 5, 9, 12] },
  { id: 2, company: 'Harbour', arr: 64000, growth: -0.04, trend: [9, 8, 8, 7, 6] },
  { id: 3, company: 'Linden', arr: 97500, growth: 0.11, trend: [3, 4, 6, 6, 7] },
];

export function Accounts() {
  return (
    <CobaltGrid<Account>
      rows={rows}
      columns={columns}
      theme="alpine"
      height={360}
      showFloatingFilters
      enableRowSelection
    />
  );
}
```

Three habits matter from the start.

- **Keep `rows` and `columns` stable.** A new array identity makes the grid call `setRows` or `setColumns`. Define columns at module level or in `useMemo`. Pass rows from state, not from an inline literal.
- **Give rows ids.** The id is `data.id`, or the result of `getRowId(data, index)`. Without either, ids are `row-<index>`, taken from each row's position in the array you pass, so they change when that order changes.
- **Most options are read once.** `rows`, `columns`, `pinnedTopRows`, `pinnedBottomRows`, `rowHeight` and `enableFormulas` are live. Options such as `grouping`, `pivot`, `sortModel` and `pagination` set the initial state, unless you also pass the matching `onChange` callback. Then they are controlled, as described in [Controlled state](#controlled-state). Otherwise change them later through the engine, as shown in the sections below.

The grid needs a height. It defaults to 540 px. Set `height` as a number (pixels) or a CSS string such as `"100%"`, and give its parent a height in the second case.

## Column definitions

A column needs a `key` and a `title`. Everything else is optional.

```tsx
import type { CobaltGridColumn } from '@cobalt-grid/react';

interface Order {
  id: number;
  customer: string;
  address: { city: string };
  qty: number;
  price: number;
  status: string;
}

export const orderColumns: CobaltGridColumn<Order>[] = [
  { key: 'customer', title: 'Customer', width: 200, pinned: 'left' },
  { key: 'city', title: 'City', valueGetter: (row) => row.data.address.city },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'price', title: 'Price', dataType: 'currency', currency: 'GBP', editable: true },
  {
    key: 'value',
    title: 'Value',
    dataType: 'currency',
    currency: 'GBP',
    valueGetter: (row) => row.data.qty * row.data.price,
    aggFunc: 'sum',
  },
  {
    key: 'status',
    title: 'Status',
    dataType: 'badge',
    options: [
      { label: 'Open', value: 'open', color: '#38bdf8' },
      { label: 'Shipped', value: 'shipped', color: '#22c55e' },
    ],
    editable: true,
  },
];
```

- `field` reads from a different property. At runtime dot paths such as `address.city` are read, but the type only allows top-level keys, so a path needs a cast. Edits write a flat property, so a nested field needs `valueSetter` as well. A `valueGetter`, as in the `city` column above, is the simpler route.
- `valueGetter` computes a value from the row. It feeds display, sorting, filtering, search and export.
- `flex` shares spare width in proportion. A column the user has resized no longer flexes.
- `pinned` takes `'left'` or `'right'`. Display order is always pinned left, centre, pinned right.
- `groupHeader` puts columns under a shared band. A band with several columns collapses to its first column on click.

Every field is in the [column reference](API.md#column-definitions).

## Column data types

`dataType` picks how a cell renders, edits, filters and exports. Numbers use `en-US` and dates `yyyy-mm-dd` unless you set `locale` on the grid or a column. Currency is `USD` unless you set `currency`.

A `Date` at exactly midnight UTC shows that UTC day. Any other `Date` shows its day in the user's time zone. Date text with no time zone shows the day it spells out.

| `dataType` | Renders as | Edits as | Default filter |
| --- | --- | --- | --- |
| `text` (or unset) | Text, clipped with an ellipsis | Text input | Text |
| `number` | Right-aligned, formatted by `locale`, or en-US. `decimals` fixes the fraction digits | Text input. Numeric text is stored as a number, after removing spaces, commas and the symbols `$`, `€`, `£` and `¥`. Anything else stays text | Number |
| `currency` | `Intl` currency format. `currency` defaults to `USD`, `decimals` to `2` | As number | Number |
| `percent` | The value is a ratio, so `0.256` shows `25.6%`. `decimals` defaults to `1` | Type `25`, `25%` or `0.25` to store `0.25`. A number below 1 is the ratio and any other a percentage, as in Excel, so type `0.5%` for half a percent. The editor opens on `25%`. Paste is different: a bare number pasted is always the ratio, as copying inside the grid writes it | Number |
| `date` | `YYYY-MM-DD`, taken from the UTC date of a `Date` or a parseable string. Unparseable values show as typed | Native date input. Stores a `YYYY-MM-DD` string | Date |
| `boolean` | Centred checkbox, disabled unless the column is editable | No editor. Click the checkbox or press Space | Set |
| `select` | The `label` of the option whose `value` matches | A `<select>` of `options`. Commits on change | Set |
| `badge` | A pill with the option's `label` and `color`. An unknown value shows as is | A `<select>` when `options` exist, otherwise a text input | Set |
| `sparkline` | SVG chart from a `number[]`. Configure with `sparkline` | Not editable | None |
| `progress` | Bar and label. The value is 0 to 100 and is clamped | As number | Number |
| `rating` | Five stars. The value is rounded and clamped to 0 to 5 | As number | Number |
| `custom` | No built-in renderer. Shows `String(value)`. Supply `cellRenderer` | Text input | Text |
| `datetime` | A date and time by `locale`, or `yyyy-mm-dd hh:mm`. Reads a `Date` or ISO text | Native date and time input. Stores `yyyy-mm-ddThh:mm` text | Date, with a time box |
| `time` | A time of day by `locale`, or `HH:mm`. Reads `HH:mm`, `h:mm pm`, a `Date` or ISO text | Native time input. Stores `HH:mm` | Date |
| `bigint` | A whole number of any size, grouped by `locale`, right aligned. Never rounded | Text. Stores a `bigint` | Number, compared exactly |
| `object` | JSON text, or what `valueFormatter` returns | Not editable unless `editable` is set. Then JSON text | Text |
| `actions` | Buttons and a "More actions" menu from `actions(row)`. Holds no data | None. Not sortable, filterable, copied or exported | None |

See [Date and time, big integer and object columns](API.md#date-and-time-big-integer-and-object-columns) and [Row actions](API.md#row-actions).

Sparkline columns are left out of quick search. Formatted text can always be replaced with `valueFormatter`, and whole cells with `cellRenderer`:

```tsx
import type { CobaltGridColumn } from '@cobalt-grid/react';

interface Task { id: number; owner: string; done: boolean }

export const taskColumns: CobaltGridColumn<Task>[] = [
  {
    key: 'owner',
    title: 'Owner',
    cellRenderer: ({ value, formattedValue }) => (
      <strong title={String(value)}>{formattedValue}</strong>
    ),
  },
  { key: 'done', title: 'Done', dataType: 'boolean', editable: true },
];
```

## Editing

Set `editable: true` on a column, or give it a function of the row. A cell enters edit mode on double-click, F2, Enter, or by typing a character, which replaces the content. Enter saves and moves down, Tab saves and moves right, Escape cancels, and leaving the cell saves. The full key list is in [Keyboard and mouse](KEYBOARD.md).

Edits, pastes, fills, clears, undo and redo all end in `onCellValueChanged`. The first argument is the list of changes. The second says where they came from: `'edit'`, `'paste'`, `'fill'`, `'clear'`, `'undo'` or `'redo'`.

```tsx
import { useState } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Item { id: number; sku: string; qty: number }

const columns: CobaltGridColumn<Item>[] = [
  { key: 'sku', title: 'SKU' },
  {
    key: 'qty',
    title: 'Quantity',
    dataType: 'number',
    editable: true,
    validators: [
      (value) => (Number(value) >= 0 ? true : 'Quantity cannot be negative'),
      (value) => (Number(value) > 1000 ? { valid: false, severity: 'warning', message: 'Unusually large' } : true),
    ],
  },
];

export function Stock() {
  const [rows] = useState<Item[]>([
    { id: 1, sku: 'A-100', qty: 12 },
    { id: 2, sku: 'B-200', qty: 3 },
  ]);

  return (
    <CobaltGrid<Item>
      rows={rows}
      columns={columns}
      height={240}
      onCellValueChanged={(changes, source) => {
        void fetch('/api/stock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ source, changes }),
        });
      }}
    />
  );
}
```

The grid keeps its own copy of the rows. Edits do not flow back into your `rows` array, so mirror them yourself only if something else needs the data. If you do replace `rows` with a new array, the grid reloads from it.

Typed text is converted by column type. Numeric columns (`number`, `currency`, `percent`, `progress`, `rating`) turn numeric text into numbers and blank into `null`. A trailing `%` is removed. On a `percent` column `0.125`, `12.5` and `12.5%` all store `0.125`: a number below 1 is the ratio, and any other, or any with a `%`, is a percentage. Boolean columns accept `true`, `1`, `yes` or `y`. Text that starts with `=` is stored as a formula. Undo and redo cover cell edits, pastes, fills and clears. They do not cover row adds, removes or transactions.

Validators run across all rows on mount, when the `rows` or `columns` props change, and after each committed change. A failing cell gets a red outline and its message as a tooltip. A result with `severity: 'warning'` gets an amber one. Validation does not block the edit.

## Controlled state

Sort, filters, quick search, grouping, expanded groups, pivot, pagination, column state and selected rows can be controlled. Pass the value and its callback together.

```tsx
const [sortModel, setSortModel] = useState<SortModelItem[]>([]);
const [page, setPage] = useState({ enabled: true, pageIndex: 0, pageSize: 25 });

<CobaltGrid
  rows={rows}
  columns={columns}
  sortModel={sortModel}
  onSortModelChange={setSortModel}
  pagination={page}
  onPaginationChange={setPage}
/>
```

When the user clicks a header, the grid calls `onSortModelChange` and keeps the old sort until you update `sortModel`. Without the value prop, the grid keeps its own state and still calls the callback. A value without a callback is applied on mount and again whenever it changes, so `quickSearch={text}` from a search box outside the grid works. The full list of props is in the [API reference](API.md#controlled-props).

## Sorting

Click a header to sort ascending, again for descending, a third time to clear. Shift, Ctrl or Cmd plus click adds a column to a multi-column sort, and a number shows the order. Text sorts in natural order, so `item2` comes before `item10`. Blank values go last in both directions unless a sort item sets `nullsPosition: 'first'`.

Set a starting sort with `sortModel`. Change it later through the engine:

```tsx
import { useRef } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Deal { id: number; name: string; amount: number }

const columns: CobaltGridColumn<Deal>[] = [
  { key: 'name', title: 'Deal' },
  { key: 'amount', title: 'Amount', dataType: 'currency' },
];

const rows: Deal[] = [
  { id: 1, name: 'Alpha', amount: 1200 },
  { id: 2, name: 'Beta', amount: 4800 },
];

export function Deals() {
  const apiRef = useRef<CobaltGridApi<Deal> | null>(null);
  return (
    <>
      <button onClick={() => apiRef.current?.engine.setSortModel([{ colKey: 'amount', direction: 'desc' }])}>
        Biggest first
      </button>
      <CobaltGrid<Deal>
        rows={rows}
        columns={columns}
        sortModel={[{ colKey: 'name', direction: 'asc' }]}
        apiRef={apiRef}
        height={260}
      />
    </>
  );
}
```

Set `sortable: false` on a column to remove header and menu sorting for it. The engine's `setSortModel` still accepts that column, because the flag only governs the interface.

Sorting, filtering and grouping use the stored value. A formula cell is sorted by its formula text, not by its result.

## Filtering

### Operators

The engine has seventeen filter operators. A `ColumnFilter` is `{ colKey, operator, value?, valueTo?, caseSensitive? }`.

| Operator | Meaning | Offered in the column menu |
| --- | --- | --- |
| `contains`, `notContains` | Substring | Text |
| `equals`, `notEquals` | Whole value | Text, number, date |
| `startsWith`, `endsWith` | Prefix or suffix | Text |
| `gt`, `gte`, `lt`, `lte` | Comparison. For dates the menu labels `lt` Before and `gt` After | Number, date |
| `between` | Inclusive range from `value` to `valueTo`. Numbers and dates only. The order of the bounds does not matter | Number, date |
| `in`, `notIn` | Membership of the array in `value` | The set filter emits `in` |
| `isEmpty`, `isNotEmpty` | Blank or not | All |
| `regex` | JavaScript regular expression. An invalid pattern, a pattern longer than 200 characters or one that can run away (see `regexRefusal`) matches nothing. Only the first 500 characters of a cell are tested | Text |

Rules that apply to all of them:

- Text comparisons ignore case unless `caseSensitive` is `true`.
- `equals`, `notEquals`, `gt`, `gte`, `lt` and `lte` compare as numbers when both sides read as numbers or date-like strings, and as text otherwise.
- A blank cell (`null`, `undefined` or an empty string) matches only `isEmpty`, and `in` or `notIn` when the list contains a blank. It does not match `notEquals` or `notContains`.
- Filters read the stored value. They do not see formatted text or the result of a formula.

The filter tab of the column menu takes several conditions on one column, joined by AND or OR. Add one with Add condition. They are stored as one `ColumnFilter` with `extraConditions`, see [the API](API.md#several-conditions-on-a-column). A column can offer its own conditions and its own filter tab, see [own conditions](API.md#own-conditions-and-filter-components).

Compound filters combine conditions with `AND` or `OR`, nested to any depth. The built-in interface does not build them. Set one with `engine.setCompoundFilter({ logic: 'OR', conditions: [...] })`, or pass `compoundFilter`.

### Set filter

Open a column's menu (the button in the header, or right-click the header) and choose the filter tab. For columns of type `badge`, `select` and `boolean` it opens on a list of values. Other columns can switch to it. The list shows distinct stored values, with blanks as "(Blanks)", a search box and Select all. It reads up to 5,000 distinct values and displays the first 400 that match the search. Unchecking values sets an `in` filter on the remaining ones.

### Floating filter quick syntax

`showFloatingFilters` adds an input under each header. What you type becomes a filter as you type:

| Column type | You type | Filter |
| --- | --- | --- |
| Number and date | `>100`, `>=100`, `<100`, `<=100` | `gt`, `gte`, `lt`, `lte` |
| Number and date | `=100`, `!=100` or `<>100` | `equals`, `notEquals` |
| Number and date | `10..20` | `between` from 10 to 20 |
| Number | `42` | `equals` |
| Number and date | Anything else | `contains` |
| Text | `=exact` | `equals` |
| Text | `!word` | `notContains` |
| Text | `^start` | `startsWith` |
| Text | `end$` | `endsWith` |
| Text | Anything else | `contains` |

In the React grid, conditions on one column can be joined with `AND` or `OR`, in capitals: `>10 AND <20`, `red OR blue`, `1..5 OR >=100`. Each part is read by the table above, and the filter is one column filter with several conditions. Mixing `AND` and `OR` in one box is not read as a join. A trailing `AND` is ignored while you type the next part. The box shows such a filter back as the text, and edits it. The joining words load with the filter menus, just after the grid is drawn. Capitals only, so `Tom and Jerry` is still one text.

On a `percent` column `>10`, `>10%` and `>0.1` all mean above 10%. The stored filter value stays a ratio, `0.1`. The condition boxes in the column menu and the natural-language query work the same way. A filter that does nothing useful, such as a refused regex, turns its input red with a message.

Columns of type `select` or `badge` with `options` show a dropdown instead of a text input. Sparkline columns and columns with `filterable: false` show nothing.

### Quick search

The toolbar search box filters across columns. The text is split on whitespace and every word must appear in some column of the row, in any order. Matching is case-insensitive and by substring against stored values, including hidden columns. Formatted text is not searched, so `1200` matches a currency cell but `$1,200.00` does not. Control it from code with `engine.setQuickSearch(text)`.

## Row selection

`enableRowSelection` adds a checkbox column. Clicking a row selects cells, not the row. Use the checkbox, or Space on the active cell. Shift plus click on a checkbox, or Shift plus Space, selects the range back to the last toggled row. The header checkbox selects every row across all pages, except group and detail rows.

```tsx
import { useState } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Person { id: number; name: string }

const columns: CobaltGridColumn<Person>[] = [{ key: 'name', title: 'Name' }];
const rows: Person[] = [
  { id: 1, name: 'Aoife' },
  { id: 2, name: 'Mateo' },
];

export function People() {
  const [selected, setSelected] = useState<Array<string | number>>([]);
  return (
    <>
      <p>Selected ids: {selected.join(', ') || 'none'}</p>
      <CobaltGrid<Person>
        rows={rows}
        columns={columns}
        enableRowSelection
        onSelectedRowIdsChange={setSelected}
        height={220}
      />
    </>
  );
}
```

Set the selection from code with `engine.setSelectedRowIds([1, 2])`. Read it from `api.state.selectedRowIds`, a `Set`.

Cell ranges are separate from row selection. Drag, Shift plus click and Ctrl or Cmd plus click build ranges, and the status bar shows count, sum, average, minimum and maximum for them.

## Grouping, pivot, tree data and master-detail

All four are client-side. They are set up through props for the first render and changed through `api.engine` afterwards.

### Grouping

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Sale { id: number; region: string; product: string; revenue: number }

const columns: CobaltGridColumn<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'product', title: 'Product' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency', aggFunc: 'sum' },
];

const rows: Sale[] = [
  { id: 1, region: 'EMEA', product: 'Core', revenue: 1200 },
  { id: 2, region: 'EMEA', product: 'Pro', revenue: 3400 },
  { id: 3, region: 'APAC', product: 'Core', revenue: 900 },
];

export function SalesByRegion() {
  return (
    <CobaltGrid<Sale>
      rows={rows}
      columns={columns}
      grouping={{ columns: ['region', 'product'], defaultExpanded: true }}
      showGroupPanel
      height={320}
    />
  );
}
```

A group row shows its label, the number of children, and the `aggFunc` result for every column that has one. `showGroupPanel` adds a bar where you can drop column headers to group, and remove them with the chip's close button. The column menu also has "Group by". Change grouping from code with `api.engine.setGrouping({ columns: [...] })`.

### Pivot

```tsx
import { useRef } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Sale { id: number; region: string; quarter: string; revenue: number }

const columns: CobaltGridColumn<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'quarter', title: 'Quarter' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency' },
];

const rows: Sale[] = [
  { id: 1, region: 'EMEA', quarter: 'Q1', revenue: 1200 },
  { id: 2, region: 'EMEA', quarter: 'Q2', revenue: 1500 },
  { id: 3, region: 'APAC', quarter: 'Q1', revenue: 900 },
];

export function RevenuePivot() {
  const apiRef = useRef<CobaltGridApi<Sale> | null>(null);
  return (
    <>
      <button
        onClick={() =>
          apiRef.current?.engine.setPivot({
            enabled: true,
            rowGroupColumns: ['region'],
            pivotColumns: ['quarter'],
            valueColumns: [{ colKey: 'revenue', aggFunc: 'sum', label: 'Revenue' }],
          })
        }
      >
        Pivot
      </button>
      <button onClick={() => apiRef.current?.engine.setPivot({ enabled: false })}>Flat</button>
      <CobaltGrid<Sale> rows={rows} columns={columns} apiRef={apiRef} height={300} />
    </>
  );
}
```

A pivot is active only when `enabled` is true and `valueColumns` is not empty. It replaces the visible columns: the row-group columns pinned left, one column per distinct pivot value under a band, and row totals pinned right (`showRowTotals`, default on). A grand total row is added (`showGrandTotal`, default on). Pivot output is read-only, and it overrides grouping, tree data and master-detail.

### Tree data

Build a tree from paths or from parent ids.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Node { id: string; name: string; path: string[]; headcount: number }

const columns: CobaltGridColumn<Node>[] = [
  { key: 'name', title: 'Team', width: 240 },
  { key: 'headcount', title: 'Headcount', dataType: 'number' },
];

const rows: Node[] = [
  { id: 'eng', name: 'Engineering', path: ['Engineering'], headcount: 40 },
  { id: 'fe', name: 'Frontend', path: ['Engineering', 'Frontend'], headcount: 12 },
  { id: 'be', name: 'Backend', path: ['Engineering', 'Backend'], headcount: 18 },
];

export function OrgTree() {
  return (
    <CobaltGrid<Node>
      rows={rows}
      columns={columns}
      treeData={{ enabled: true, getDataPath: (d) => d.path, defaultExpanded: true }}
      height={240}
    />
  );
}
```

For an adjacency list use `treeData={{ enabled: true, idField: 'id', parentIdField: 'parentId' }}`. Rows whose parent is unknown, or that point at themselves, become roots. Parent cycles are broken so no row disappears.

Give every ancestor in a path its own row, as above. A path prefix with no row of its own becomes a generated group row, and the React grid cannot collapse it. There is no aggregation up the tree.

### Master-detail

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Line { sku: string; qty: number }
interface Order { id: string; customer: string; lines: Line[] }

const orderColumns: CobaltGridColumn<Order>[] = [
  { key: 'id', title: 'Order' },
  { key: 'customer', title: 'Customer' },
];

const lineColumns: CobaltGridColumn<Line>[] = [
  { key: 'sku', title: 'SKU' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
];

const orders: Order[] = [
  { id: 'ORD-1', customer: 'Northstar', lines: [{ sku: 'CORE', qty: 3 }, { sku: 'PRO', qty: 1 }] },
  { id: 'ORD-2', customer: 'Harbour', lines: [{ sku: 'CORE', qty: 8 }] },
];

export function Orders() {
  return (
    <CobaltGrid<Order>
      rows={orders}
      columns={orderColumns}
      masterDetail={{ enabled: true, detailHeight: 160 }}
      renderDetailRow={(row) => (
        <CobaltGrid<Line>
          rows={row.data.lines}
          columns={lineColumns}
          showToolbar={false}
          showStatusBar={false}
          height={150}
        />
      )}
      height={360}
    />
  );
}
```

A chevron appears in the first column of each data row. `isRowMaster` limits which rows get a detail panel. Without `renderDetailRow` the row's data is shown as JSON. `masterDetail` cannot be changed after mount.

## Formulas

Any cell value that is a string starting with `=` is a formula. You can also put formulas in `GridRow.formulas`, keyed by column. The grid evaluates them as you scroll. The function list is in the [formula reference](FORMULA_REFERENCE.md).

You type references as `A1` text, and the grid binds each one to a row key and a column key when you enter the formula. The default is stable references. A formula keeps pointing at the same records when you sort, filter, page, insert or delete rows, or move or hide columns. The header is not row 1.

- **How `A1` is read.** When you type a formula, `A` is the first visible column and row `1` is the first row you can see, so the text means what it shows. Rows from your `rows` prop are read in data order, with columns in the order you defined them, because the grid has no view of its own at that point.
- **What is stored.** The grid keeps the binding, for example `=[r2|qty]*2`, in the cell value. Whatever you see and edit is `A1` text for the current view, regenerated each time. A reference to a record that is not on screen, such as one on another page, is shown in the stored form and keeps working.
- **Removed records.** A reference to a row that no longer exists, or a column you have removed, gives `#REF!`.
- **Ranges.** A range binds its two corners. It includes every record between them in the underlying data order, not view order. A record pushed in between the corners joins the range. A range end past the last row binds to the last row, so `B1:B1000` covers the rows you have.
- **Fill and copy.** Relative references shift by what you see, and `$` references stay fixed, as before.

To keep the old behaviour, where `A1` means the first visible cell each time the grid draws, set `formulaReferences="positional"`. The default is `"stable"`.

```tsx
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Line { id: number; item: string; qty: number; price: number; total: number | string }

const base = { sortable: false, filterable: false, reorderable: false, suppressMenu: true, editable: true } as const;

const columns: CobaltGridColumn<Line>[] = [
  { ...base, key: 'item', title: 'A · Item' },
  { ...base, key: 'qty', title: 'B · Qty', dataType: 'number' },
  { ...base, key: 'price', title: 'C · Price', dataType: 'number', decimals: 2 },
  { ...base, key: 'total', title: 'D · Total', dataType: 'number', decimals: 2 },
];

const rows: Line[] = [
  { id: 1, item: 'Widgets', qty: 4, price: 2.5, total: '=B1*C1' },
  { id: 2, item: 'Gadgets', qty: 2, price: 10, total: '=B2*C2' },
  { id: 3, item: 'Total', qty: 0, price: 0, total: '=SUM(D1:D2)' },
];

export function Sheet() {
  return <CobaltGrid<Line> rows={rows} columns={columns} showFormulaBar enableCharts={false} height={260} />;
}
```

With stable references, sorting and filtering are safe on formula sheets. The example turns them off only to keep the layout simple. With `formulaReferences="positional"`, turn sorting, filtering, column reordering, hiding, grouping and pagination off, and leave every column visible.

A few behaviours to know:

- A cell shows `#DIV/0!`, `#REF!`, `#CIRC!` and the other error codes as text.
- The fill handle and Ctrl+D shift relative references. `$A$1` style references stay fixed.
- Copy puts computed values on the clipboard, not formulas. Use fill to repeat a formula.
- Sorting, grouping and filtering read the formula text, not its result.
- Whole-column references need a provider that implements `getUsedRange`. Sheet-qualified references need `resolveSheet`. Without them both give `#REF!`. `INDIRECT` does not support R1C1 style or named ranges. See [Formula Reference](FORMULA_REFERENCE.md#references).
- Exporting to XLSX writes each formula as `A1` text for the layout of the file, in the row and column order you export, and moves it down one row because row 1 of the file is the header. A reference to a record that is not in the export becomes `#REF!`. `importFromXlsx` reverses the shift, so a round trip keeps formulas intact.
- A group row counts as a row in the `A1` text you type. A reference to a group row gives `#REF!`.

Set `enableFormulas={false}` to treat `=` strings as plain text.

## Streaming updates

`engine.applyTransaction` applies adds, updates and removes with a single pass through the pipeline. Rows are matched by id. Use `merge: true` to send partial records. Set `flashOnChange` on a column to flash the cell when its value changes.

```tsx
import { useEffect, useRef } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Quote { id: number; symbol: string; price: number }

const columns: CobaltGridColumn<Quote>[] = [
  { key: 'symbol', title: 'Symbol', pinned: 'left' },
  { key: 'price', title: 'Price', dataType: 'number', decimals: 2, flashOnChange: true },
];

const rows: Quote[] = Array.from({ length: 2000 }, (_, i) => ({
  id: i + 1,
  symbol: `SYM${String(i + 1).padStart(4, '0')}`,
  price: 100 + (i % 50),
}));

export function Ticker() {
  const apiRef = useRef<CobaltGridApi<Quote> | null>(null);

  useEffect(() => {
    const timer = setInterval(() => {
      const updates: Array<Pick<Quote, 'id' | 'price'>> = [];
      for (let n = 0; n < 500; n++) {
        const id = 1 + Math.floor(Math.random() * rows.length);
        updates.push({ id, price: Math.round((90 + Math.random() * 30) * 100) / 100 });
      }
      apiRef.current?.engine.applyTransaction({ update: updates as Quote[], merge: true });
    }, 250);
    return () => clearInterval(timer);
  }, []);

  return <CobaltGrid<Quote> rows={rows} columns={columns} apiRef={apiRef} showToolbar={false} height={420} />;
}
```

Changes made with `applyTransaction` or `engine.updateCell` do not enter undo history and are not audited. Only edits made through the grid, or through `api.commitCellEdit`, are. If the grid is sorted or filtered, each transaction re-runs the sort and filter. To run several engine calls with one recompute, wrap them in `engine.batch(() => { ... })`.

Pinned rows are set separately: `engine.setPinnedBottomRows([totals])`.

## The server-side row model

Pass `serverSide` instead of `rows`. The grid then shows `totalRows` rows, requests fixed-size blocks as the user scrolls, and shows skeleton rows for blocks that have not arrived. It sends sorting, filters and quick search with every request. Create the data source once.

A request looks like this:

```json
{
  "startRow": 0,
  "endRow": 100,
  "sortModel": [{ "colKey": "price", "direction": "desc" }],
  "filters": [{ "colKey": "price", "operator": "gt", "value": "100" }],
  "quickSearch": "item 1",
  "groupColumns": []
}
```

`startRow` is inclusive and `endRow` is exclusive. Filter values from the interface arrive as strings, such as `"100"`. A `between` filter also carries `valueTo`. A set filter arrives as `operator: "in"` with an array in `value`. Respond with `{ rows, totalRows }`, where `totalRows` is the count after filtering. The request carries `compoundFilter` when there is a compound filter or a column filter with several conditions. See [the server-side row model](API.md#server-side-row-model).

This example is complete. It uses the core `filterRows` and `sortRows` functions in place of a real backend, which is also a quick way to prototype one. `filterRows(rows, columns, req)` applies the column filters, the compound filter and the quick search of the request:

```tsx
import { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import {
  createGridRowsFromRecords,
  filterRows,
  sortRows,
  type ServerBlockRequest,
  type ServerBlockResponse,
  type ServerDataSource,
} from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

type Product = { id: number; name: string; price: number };

const columns: CobaltGridColumn<Product>[] = [
  { key: 'id', title: 'Id', dataType: 'number', width: 90 },
  { key: 'name', title: 'Name', flex: 1 },
  { key: 'price', title: 'Price', dataType: 'number', decimals: 2 },
];

const stored = createGridRowsFromRecords<Product>(
  Array.from({ length: 200_000 }, (_, i) => ({
    id: i + 1,
    name: `Product ${i + 1}`,
    price: ((i * 37) % 50_000) / 100,
  }))
);

async function fakeServer(req: ServerBlockRequest): Promise<ServerBlockResponse<Product>> {
  const filtered = filterRows(stored, columns, req);
  const sorted = sortRows(filtered, columns, req.sortModel);
  await new Promise((resolve) => setTimeout(resolve, 150)); // network latency
  return {
    rows: sorted.slice(req.startRow, req.endRow).map((r) => r.data),
    totalRows: sorted.length,
  };
}

export function Catalogue() {
  const dataSource = useMemo<ServerDataSource<Product>>(
    () => ({ getRows: fakeServer, blockSize: 100, maxCachedBlocks: 20 }),
    []
  );
  return <CobaltGrid<Product> columns={columns} serverSide={dataSource} showFloatingFilters height={440} />;
}
```

To use a real API, replace the body of `getRows` with a `fetch` call that sends the request as query parameters or a JSON body, and return the parsed `{ rows, totalRows }`. Throw on a failed response. The grid shows an error message with a Retry button and keeps what it has cached.

Behaviour and limits:

- Changing sort, filters or search throws away the cache and starts again at the top. A response for an older query is discarded.
- Up to `maxCachedBlocks` blocks stay in memory (default 20). The least recently used block is evicted first.
- Server-side grids are read-only unless the data source has `updateRows`. Without it, update your data on the server and call `api.engine.refreshServerSide()`. See [Editing server-side rows](API.md#editing-server-side-rows).
- Grouping, tree data and pivot load from the server when it supports them, and pages when the data source sets `paging`. See [Server-side](API.md#server-side). The set filter lists the column's `options` only.
- Row ids come from `getRowId` when it is set, otherwise from each record's `id` property.
- Export covers only the rows that are loaded, unless `allFromServer` is set.

## Import and export

### Export from the grid

The toolbar has an Export menu for CSV, Excel, JSON and PDF. From code, call `api.exportAs(format, filename?)`. It downloads every processed row, not just the current page, for the visible columns.

```tsx
import { useRef } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Account { id: number; company: string; arr: number }

const columns: CobaltGridColumn<Account>[] = [
  { key: 'company', title: 'Company' },
  { key: 'arr', title: 'ARR', dataType: 'currency' },
];

const rows: Account[] = [{ id: 1, company: 'Northstar', arr: 184000 }];

export function ExportButton() {
  const apiRef = useRef<CobaltGridApi<Account> | null>(null);
  return (
    <>
      <button onClick={() => apiRef.current?.exportAs('xlsx', 'accounts')}>Download Excel file</button>
      <CobaltGrid<Account> rows={rows} columns={columns} apiRef={apiRef} height={200} />
    </>
  );
}
```

### Export from core

The core functions return strings or bytes and have no browser dependency, so they also run on a server.

```ts
import {
  exportToCSV,
  exportToXlsxBytes,
  exportToPdfBytes,
  type ColumnDef,
  type GridRow,
} from '@cobalt-grid/core';

export function download(bytes: Uint8Array, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportAll<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): void {
  const csv = exportToCSV(rows, columns, { formatted: true, sanitizeFormulas: true, bom: true });
  download(new TextEncoder().encode(csv), 'text/csv;charset=utf-8', 'data.csv');

  const xlsx = exportToXlsxBytes(rows, columns, { sheetName: 'Data', autoFilter: true });
  download(xlsx, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'data.xlsx');

  const pdf = exportToPdfBytes(rows, columns, { title: 'Data export', maxRows: 5000 });
  download(pdf, 'application/pdf', 'data.pdf');
}
```

The XLSX writer writes typed cells, number formats, a frozen and styled header, optional autofilter and multiple sheets (`exportWorkbookToXlsxBytes`). Markdown, HTML and TSV writers also exist. Details and limits are in [Input and output](API.md#input-and-output).

### Import a file

Parse in the browser, then give the grid the result. XLSX import uses `DecompressionStream`, which current browsers and Node 18 or later provide.

```tsx
import { useState } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import { importFromCSV, importFromXlsx } from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

type Row = Record<string, unknown>;

export function FileViewer() {
  const [columns, setColumns] = useState<CobaltGridColumn<Row>[]>([]);
  const [rows, setRows] = useState<Row[]>([]);

  async function onFile(file: File) {
    let headers: string[];
    let records: Row[];
    if (file.name.toLowerCase().endsWith('.xlsx')) {
      const { sheets } = await importFromXlsx(await file.arrayBuffer());
      headers = sheets[0]?.headers ?? [];
      records = sheets[0]?.rows ?? [];
    } else {
      const parsed = importFromCSV(await file.text(), { delimiter: 'auto', inferTypes: true });
      headers = parsed.headers;
      records = parsed.records;
    }
    setColumns(headers.map((h) => ({ key: h, title: h, editable: true })));
    setRows(records.map((r, i) => ({ id: i + 1, ...r })));
  }

  return (
    <>
      <input type="file" accept=".xlsx,.csv" onChange={(e) => e.target.files?.[0] && void onFile(e.target.files[0])} />
      <CobaltGrid<Row> rows={rows} columns={columns} height={420} />
    </>
  );
}
```

Imported records are keyed by header text, and an export writes column titles in the header row, so a file exported from the grid imports with its titles as keys. Date-formatted XLSX cells come back as ISO strings. `importFromCSV` with `inferTypes: true` converts numbers, booleans and ISO dates (to `Date`).

## Workbooks

`CobaltWorkbook` gives you Excel-style sheet tabs. Each sheet is a grid with its own rows and columns.

```tsx
import { CobaltWorkbook } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

const sheets = [
  {
    name: 'Orders',
    columns: [
      { key: 'item', title: 'Item', editable: true },
      { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
    ],
    rows: [{ item: 'Bolt', qty: 10 }],
  },
  { name: 'Notes' },
];

export function Book() {
  return <CobaltWorkbook defaultSheets={sheets} height={480} />;
}
```

A sheet with no columns starts as a blank sheet with columns `A` to `H`. Click a tab to switch. Double-click it, or press F2, to rename. Right-click for duplicate, delete and move. Drag a tab to reorder. Ctrl+PageUp and Ctrl+PageDown switch sheets. A sheet you leave keeps its scroll position, selection, sort and filters.

To read the sheets from your own code, make the `Workbook` yourself and pass it in.

```tsx
import { Workbook, workbookFromXlsx, workbookToXlsxBytes } from '@cobalt-grid/core';

const workbook = await workbookFromXlsx(await file.arrayBuffer());
workbook.renameSheet(workbook.sheets[0].id, 'Summary');

<CobaltWorkbook workbook={workbook} />;

const bytes = workbookToXlsxBytes(workbook);
```

Formulas can name another sheet, as in `=SUM(Orders!B1:B9)` or `='Q1 Sales'!A1`. Rename a sheet and those references follow. Delete a sheet and they become `#REF!`. The formula parser does not evaluate sheet-qualified references yet, so for now they are kept and exported but show an error in the cell. A reference you type counts from the first stored row and the first column of the other sheet, and is then bound to that record, so it follows it when that sheet is sorted, filtered or has rows inserted or removed. See the [workbook reference](API.md#workbook) for every prop and method.

## The custom element

`<cobalt-grid>` is a Shadow DOM element for pages that are not React. It draws with the same renderer as the React grid, on top of the same engine. It virtualises rows and columns, so it stays fast with a million rows. It has pinned columns, a column menu with sort, pin, hide and autosize, condition and set filters, an optional floating filter row, page controls, range selection with keyboard navigation and copy, header-click sorting (Shift for several columns), double-click editing, formulas, CSV, XLSX and PDF export buttons, and the same seven themes as the React grid. Row checkboxes, the context menu, undo and redo, paste, the fill handle, cell renderers, the group panel, charts, the pivot panel, touch gestures, find, the chat panel, the property grid and the side bar are in the element too, each switched on by an attribute or a property. The features it loads on demand download the first time one is set. It has the Kanban, Gantt and calendar views, and the theme designer as `<cobalt-theme-designer>`. It lacks the headless parts. The full list is in [Not in the element](API.md#not-in-the-element).

Importing the package registers the element. Attributes, properties, methods and events are listed in the [API reference](API.md#the-custom-element).

Three details save time:

- `height` is used as a CSS length, so write `height="420px"`. The default is `380px`.
- Set `columns` and `rows` as properties, not attributes. Columns are plain objects such as `{ key: 'name', title: 'Name' }`.
- The grid is drawn with `div` elements and ARIA roles, not a table. Look for `[role="columnheader"]` and `[role="gridcell"]` in the shadow root if you test against it.

### Turning features on

Most features are on by default. These are switched on with attributes:

```html
<cobalt-grid
  theme="midnight"
  height="480px"
  floating-filters
  pagination
  page-size="100"
  editable
></cobalt-grid>
```

Pin a column with `pinned: 'left'` or `'right'` in its definition, or from the column menu. A column gets a set filter in the menu when its `dataType` is `select`, `badge` or `boolean`, or when you set `filterType: 'set'`. Set `localeText` to translate the UI. It takes the same keys as the React grid.

### Events

Listen on the element. Events cross the shadow boundary.

```js
const grid = document.getElementById('grid');
grid.addEventListener('cobalt-selection-change', (e) => console.log(e.detail.activeCell, e.detail.ranges));
grid.addEventListener('cobalt-page-change', (e) => console.log(e.detail.pageIndex));
grid.addEventListener('cobalt-filter-change', (e) => console.log(e.detail.filters));
grid.addEventListener('cobalt-copy', (e) => console.log(e.detail.text));
```

The full list is in the [API reference](API.md#events).

### Plain HTML

Copy the `dist/standalone` folder of the package to your site as `cobalt-grid`. See [Loading on demand](#on-a-plain-web-page).

```html
<!doctype html>
<html>
  <body>
    <cobalt-grid id="grid" theme="alpine" height="420px" editable></cobalt-grid>

    <script type="module">
      import './cobalt-grid/cobalt-grid.js';

      const grid = document.getElementById('grid');
      grid.columns = [
        { key: 'name', title: 'Name', sortable: true },
        { key: 'qty', title: 'Qty', dataType: 'number', sortable: true },
      ];
      grid.rows = [
        { id: 1, name: 'Widgets', qty: 4 },
        { id: 2, name: 'Gadgets', qty: 9 },
      ];

      grid.addEventListener('cobalt-cell-edit', (event) => {
        console.log(event.detail); // { rowId, colKey, value }
      });
    </script>
  </body>
</html>
```

### Vue

The [`@cobalt-grid/vue`](../packages/vue/README.md) package wraps the element with typed props, typed events and `v-model:rows`. To use the element directly, tell Vue that `cobalt-grid` is a custom element, import the package once, and bind properties with `.prop`.

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'cobalt-grid' } } }),
  ],
});
```

```vue
<script setup lang="ts">
import '@cobalt-grid/web-components';
import { ref } from 'vue';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
];
const rows = ref([
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
]);

function onEdit(event: Event) {
  console.log((event as CustomEvent).detail);
}
</script>

<template>
  <cobalt-grid
    theme="alpine"
    height="420px"
    editable
    :columns.prop="columns"
    :rows.prop="rows"
    @cobalt-cell-edit="onEdit"
  />
</template>
```

Grid objects such as `GridEngine` use native private fields, which a Proxy breaks. `GridEngine`, `FormulaSheet`, `FormulaEngine` and `SyncClient` tell Vue not to wrap them, so `ref()` and `reactive()` are safe. Do not wrap them in any other Proxy.

### Angular

The [`@cobalt-grid/angular`](../packages/angular/README.md) package is a typed standalone component over the element, with `[(rows)]`, an output for every event and templates for cells. The [Angular guide](guides/angular.md) has a smaller component to copy if you cannot take a package. To use the element directly, allow custom elements in the component and bind properties directly.

```ts
import { CUSTOM_ELEMENTS_SCHEMA, Component } from '@angular/core';
import '@cobalt-grid/web-components';

@Component({
  selector: 'app-orders',
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <cobalt-grid
      theme="alpine"
      height="420px"
      editable
      [columns]="columns"
      [rows]="rows"
      (cobalt-cell-edit)="onEdit($event)"
    ></cobalt-grid>
  `,
})
export class OrdersComponent {
  columns = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' },
  ];
  rows = [
    { id: 1, name: 'Widgets', qty: 4 },
    { id: 2, name: 'Gadgets', qty: 9 },
  ];

  onEdit(event: Event): void {
    console.log((event as CustomEvent).detail);
  }
}
```

### Svelte

The [`@cobalt-grid/svelte`](../packages/svelte/README.md) package is a Svelte 5 component over the element, with `bind:rows`, a callback prop for every event and snippets for cells.

```svelte
<script lang="ts">
  import { CobaltGrid } from '@cobalt-grid/svelte';

  const columns = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' as const },
  ];
  let rows = $state.raw([
    { id: 1, name: 'Widgets', qty: 4 },
    { id: 2, name: 'Gadgets', qty: 9 },
  ]);
</script>

<CobaltGrid bind:rows {columns} theme="alpine" height="420px" editable onCobaltCellEdit={(d) => console.log(d)} />
```

To use the element directly, set the properties from `onMount`, which works the same in Svelte 4 and 5.

```svelte
<script lang="ts">
  import '@cobalt-grid/web-components';
  import { onMount } from 'svelte';

  let grid: HTMLElement & { columns: unknown[]; rows: unknown[] };

  onMount(() => {
    grid.columns = [
      { key: 'name', title: 'Name' },
      { key: 'qty', title: 'Qty', dataType: 'number' },
    ];
    grid.rows = [
      { id: 1, name: 'Widgets', qty: 4 },
      { id: 2, name: 'Gadgets', qty: 9 },
    ];
    const onEdit = (event: Event) => console.log((event as CustomEvent).detail);
    grid.addEventListener('cobalt-cell-edit', onEdit);
    return () => grid.removeEventListener('cobalt-cell-edit', onEdit);
  });
</script>

<cobalt-grid bind:this={grid} theme="alpine" height="420px" editable></cobalt-grid>
```

### Solid

The [`@cobalt-grid/solid`](../packages/solid/README.md) package is a Solid component over the element, with `onRowsChange`, a callback prop for every event and functions for cells.

```tsx
import { createSignal } from 'solid-js';
import { CobaltGrid } from '@cobalt-grid/solid';

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];

export function Orders() {
  const [rows, setRows] = createSignal<unknown[]>([{ id: 1, name: 'Widgets', qty: 4 }]);
  return <CobaltGrid rows={rows() as never} onRowsChange={setRows} columns={columns} editable height="420px" />;
}
```

### Preact

The [`@cobalt-grid/preact`](../packages/preact/README.md) package is a Preact component over the element, with `onRowsChange`, a callback prop for every event and components for cells. It is about 2 KB gzipped.

```tsx
import { useState } from 'preact/hooks';
import { CobaltGrid } from '@cobalt-grid/preact';

export function Orders() {
  const [rows, setRows] = useState<unknown[]>([{ id: 1, name: 'Widgets', qty: 4 }]);
  return <CobaltGrid rows={rows as never} onRowsChange={setRows} columns={[{ key: 'name', title: 'Name' }]} editable height="420px" />;
}
```

### Lit

A Lit template can use the element as it is. The [`@cobalt-grid/lit`](../packages/lit/README.md) package adds typed events, a safe loader for server rendering and Lit templates for cells.

```ts
import { html } from 'lit';
import { defineCobaltGrid, litCell } from '@cobalt-grid/lit';

await defineCobaltGrid();
const columns = [{ key: 'name', title: 'Name', ...litCell(({ value }) => html`<b>${value}</b>`) }];
const template = html`<cobalt-grid .columns=${columns} .rows=${[{ id: 1, name: 'Widgets' }]} height="420px"></cobalt-grid>`;
```

### Dash

[`examples/dash`](../examples/dash/README.md) is a Dash component for Python apps. It wraps the element in a small React component and builds with `dash-generate-components`. It is a source example, not a published package.

### HTMX

The element can hydrate itself from a server-rendered `<table>`. Header cells become columns. `data-key` and `data-type` on a `<th>` set the key and the data type, and `data-id` on a `<tr>` sets the row id. The table is hidden once the grid has read it.

Server response:

```html
<cobalt-grid theme="alpine" height="360px" editable>
  <table>
    <thead>
      <tr>
        <th data-key="name">Name</th>
        <th data-key="qty" data-type="number">Qty</th>
        <th data-key="price" data-type="currency">Price</th>
      </tr>
    </thead>
    <tbody>
      <tr data-id="101"><td>Widgets</td><td>4</td><td>$2.50</td></tr>
      <tr data-id="102"><td>Gadgets</td><td>9</td><td>$10.00</td></tr>
    </tbody>
  </table>
</cobalt-grid>
```

Page:

```html
<script type="module" src="/assets/cobalt-grid-web-components.js"></script>
<script src="https://unpkg.com/htmx.org"></script>

<div hx-get="/orders/grid" hx-trigger="load" hx-swap="innerHTML"></div>

<script>
  document.addEventListener('cobalt-cell-edit', (event) => {
    fetch('/orders/cell', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(event.detail),
    });
  });
</script>
```

Two cautions. The element reads its table once, when it is added to the page and has no columns. Swapping new rows into an element that is already on the page does nothing, so replace the whole element, for example with `hx-swap="outerHTML"` targeting it, or call `grid.hydrateFromHtmlTable(table)` yourself. And `currency` cells are parsed after stripping `$`, `€`, `£`, `¥`, commas and spaces, so `$2.50` and `£2.50` both become the number 2.5.

For data that is not in a table, set `src="/orders.json"`. The response can be an array of objects, or `{ "columns": [...], "rows": [...] }`.

## Loading on demand

The grid downloads its larger parts the first time they are needed. You import it as usual and do nothing else.

| Part | Loads when |
| --- | --- |
| `formulas` | The grid meets a cell that starts with `=`. The cell shows `…` until it has its result. |
| `export` | The user first exports to Excel or PDF. |
| `menus` | The page goes quiet after the grid appears. React only. |
| `chart` | A chart first opens. React only. |
| `search` | A searchable drop-down first opens. React only. |
| `find` | The find bar first opens. React only. |
| `touch` | The page goes quiet after the grid appears, or a finger first lands on it. React only. |

### Loading parts early

Call `preload` once your app is running, and the user never waits:

```ts
import { preload } from '@cobalt-grid/react';

preload();                    // every part
preload('formulas', 'chart'); // or the ones you name
```

It returns a promise, which rejects if a part cannot be loaded. `await preload('formulas')` before you render if code reads formula results as soon as the grid appears. `@cobalt-grid/web-components` and `@cobalt-grid/core` export `preload` too. The element's also takes `'themes'`. The element's other features load as parts when a property or attribute that needs one is first set, so a grid that sets none downloads none.

If a download fails, the grid says so. It offers Retry for formulas, and the other parts try again when next used. `CobaltWorkbook` has formulas from the start.

### On a plain web page

Copy the whole `dist/standalone` folder of `@cobalt-grid/web-components` to your site, and include one script. It needs no stylesheet.

```html
<script type="module" src="/cobalt-grid/cobalt-grid.js"></script>
<cobalt-grid id="grid" height="420px"></cobalt-grid>
```

The script fetches what it needs from the `chunks` folder beside it, so the two must stay together. `dist/cobalt-grid.bundle.js` is everything in one file, if you would rather host only that.

## Server-side rendering

The React grid renders on the server and hydrates without warnings. See [Server-side rendering](SSR.md) for what the server sends, the Next.js App Router setup and the custom element on the server.

## Known limits

- The custom element draws with the same renderer as the React grid. It has nearly every React feature, each switched on by an attribute or a property where there is one. It has no headless parts. The theme designer is its own tag, `<cobalt-theme-designer>`, and the developer tools panel is the `devtools` property. See [Not in the element](API.md#not-in-the-element).
- Formula references bind to row and column keys by default. With `formulaReferences="positional"` they address the visible grid, and sorting changes what a reference points at.
- Formulas have no R1C1 style references. Named ranges come from the `namedRanges` option, and `INDIRECT` does not read them. `OFFSET` and `INDIRECT` return values, not references. Whole-column and sheet-qualified references need the provider to implement `getUsedRange` and `resolveSheet`. With `formulaReferences="positional"` a reference to another sheet counts rows and columns in the order that sheet stores them and is not bound to records.
- XLSX import needs `DecompressionStream`, which is in current browsers and Node 18 or later.
- Server-side grids are read-only unless the data source has `updateRows`, `addRows` or `removeRows`. They can group, pivot and paginate when the server supports it.
- Cells are one line tall unless a column sets `wrapText`.
