# Starter projects

Five small Vite projects, one per way of using Cobalt Grid. Each depends on the published package names at `^1.6.5`. They are not npm workspace members, so each one installs on its own.

| Starter | Shows |
| --- | --- |
| [react-basic](react-basic) | A React grid with editing, filters, selection and a sparkline. |
| [react-spreadsheet](react-spreadsheet) | Formulas, a formula bar and a totals row. |
| [react-server-side](react-server-side) | The server-side row model against a mock server in the page. |
| [react-live](react-live) | Two grids kept in step with `@cobalt-grid/sync` against a mock server in the page. |
| [vanilla-web-component](vanilla-web-component) | Plain HTML and the bundled `<cobalt-grid>` element. |

The packages are not on npm yet. Until the first release, `npm install` in a starter fails. `npm run check:starters` builds every starter against the local packages instead. See [docs/EXAMPLES.md](../../docs/EXAMPLES.md).

The React starters each keep their own `vite.config.ts` and `tsconfig.json` so a single folder can be copied out or opened in StackBlitz. [shared](shared) holds the master copy, and `npm run check:starters` fails if a starter's copy differs.
