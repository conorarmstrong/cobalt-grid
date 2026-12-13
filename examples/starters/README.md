# Starter projects

Nine small Vite projects, one per way of using Cobalt Grid. Each depends on the published package names at `^2.0.0`. They are not npm workspace members, so each one installs on its own.

| Starter | Shows |
| --- | --- |
| [react-basic](react-basic) | A React grid with editing, filters, selection and a sparkline. |
| [react-spreadsheet](react-spreadsheet) | Formulas, a formula bar and a totals row. |
| [react-server-side](react-server-side) | The server-side row model against a mock server in the page. |
| [react-live](react-live) | Two grids kept in step with `@cobalt-grid/sync` against a mock server in the page. |
| [react-tanstack-query](react-tanstack-query) | Rows from TanStack Query, with an optimistic save that rolls back on an error. |
| [react-router-state](react-router-state) | Sort, search, a filter and the page kept in the address with React Router. |
| [react-form-edit](react-form-edit) | Editing a clicked row in a React Hook Form form instead of in the cells. |
| [react-parts](react-parts) | A grid built from the headless parts in `@cobalt-grid/react/parts`. |
| [vanilla-web-component](vanilla-web-component) | Plain HTML and the bundled `<cobalt-grid>` element. |

The packages are not on npm yet. Until the first release, `npm install` in a starter fails. `npm run check:starters` builds every starter against the local packages instead. See [docs/EXAMPLES.md](../../docs/EXAMPLES.md).

The React starters each keep their own `vite.config.ts` and `tsconfig.json` so a single folder can be copied out or opened in StackBlitz. [shared](shared) holds the master copy, and `npm run check:starters` fails if a starter's copy differs.
