# Editable examples

Nine starter projects live in [`examples/starters`](../examples/starters). Each is a complete Vite project that depends on the published package names. The StackBlitz links below open them in the browser, where you can change the code and see the result.

The packages are on npm, so StackBlitz installs them and the projects start. The links use StackBlitz's documented form for a GitHub subfolder, `https://stackblitz.com/github/<owner>/<repo>/tree/<branch>/<path>`. StackBlitz runs the `dev` script (or `start` if there is none), so every starter has a `dev` script and, being a Vite project, an `index.html`. The dependencies are plain registry versions, with no paths outside the folder.

How they were checked: each starter was copied to an empty directory outside the repository, then `npm install` from the public registry and `npm run build` (which type-checks the React starters) ran at `@cobalt-grid/*` 2.0.0. All nine passed with no changes. The opening of the links in StackBlitz itself needs a browser and was not run here.

| Starter | Shows | Open |
| --- | --- | --- |
| react-basic | A React grid with editing, filters and selection. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-basic) |
| react-spreadsheet | Formulas and a formula bar. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-spreadsheet) |
| react-server-side | The server-side row model against a mock in the page. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-server-side) |
| react-live | Two grids kept in step by `@cobalt-grid/sync`, against a mock server in the page. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-live) |
| react-tanstack-query | Rows from TanStack Query, with an optimistic save that rolls back. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-tanstack-query) |
| react-router-state | Sort, search, a filter and the page kept in the address with React Router. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-router-state) |
| react-form-edit | A React Hook Form form that edits the clicked row. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-form-edit) |
| react-parts | A grid built from the headless parts. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-parts) |
| vanilla-web-component | Plain HTML and the bundled `<cobalt-grid>` element. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/vanilla-web-component) |

## Run one locally

```bash
cd examples/starters/react-basic
npm install
npm run dev
```

The starters are not npm workspace members, so a root `npm install` does not touch them.

## Check them before release

```bash
npm run build:packages
npm run check:starters
```

The script packs the packages into a temporary directory, copies each starter, installs the tarballs in place of the registry versions and runs the starter's build. Pass starter names to check only those. It needs network access for React, Vite, TypeScript and the libraries some starters use (TanStack Query, React Router and React Hook Form). Those are dependencies of the starters only, never of the Cobalt Grid packages, and never publishes anything.

To check the published packages instead, run `npm run check:starters:npm`. It skips packing, installs from the registry at the versions in each starter's `package.json`, builds, and checks that each starter has a `dev` or `start` script and an `index.html`. The `Starters from npm` workflow runs it after each release, weekly, and on demand. The default check stays fast and uses your own build.

## Add to a shadcn/ui project

`examples/shadcn` holds a shadcn registry item, a `DataGrid` component themed with your shadcn tokens. See [Theming](THEMING.md#install-it-with-the-shadcn-cli).
