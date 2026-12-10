# Editable examples

Five starter projects live in [`examples/starters`](../examples/starters). Each is a complete Vite project that depends on the published package names. The StackBlitz links below open them in the browser, where you can change the code and see the result.

**The links work only after the first npm release.** The packages are not on npm yet, so StackBlitz cannot install them and the projects will not start today.

| Starter | Shows | Open |
| --- | --- | --- |
| react-basic | A React grid with editing, filters and selection. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-basic) |
| react-spreadsheet | Formulas and a formula bar. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-spreadsheet) |
| react-server-side | The server-side row model against a mock in the page. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-server-side) |
| react-live | Two grids kept in step by `@cobalt-grid/sync`, against a mock server in the page. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/react-live) |
| vanilla-web-component | Plain HTML and the bundled `<cobalt-grid>` element. | [Open in StackBlitz](https://stackblitz.com/github/conorarmstrong/cobalt-grid/tree/main/examples/starters/vanilla-web-component) |

## Run one locally

After the first release:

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

The script packs the four packages into a temporary directory, copies each starter, installs the tarballs in place of the registry versions and runs the starter's build. Pass starter names to check only those. It needs network access for React, Vite and TypeScript, and never publishes anything.
