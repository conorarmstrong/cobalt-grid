# react-spreadsheet

A small sheet with formulas and a formula bar.

```bash
npm install
npm run dev
```

The packages are not on npm yet, so `npm install` works only after the first release. The code is in `src/App.tsx`.

Cell references follow the visible grid. Column letters follow the column order and row numbers start at 1 for the first row. Sorting, filtering and reordering are turned off in this starter so the references stay put. See the formulas section of [Getting started](../../../docs/GETTING_STARTED.md#formulas) and the [formula reference](../../../docs/FORMULA_REFERENCE.md).

What to try:

- Change a quantity or a price. The totals update.
- Edit `=SUM(D1:D3)` in the last row.
- Select a cell and read its formula in the formula bar.
