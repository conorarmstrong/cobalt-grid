# @cobalt-grid/codemod

A command-line tool that rewrites AG Grid and MUI DataGrid source files to Cobalt Grid. It reports everything it could not convert, with the file, line and reason, and leaves a `TODO(cobalt-grid-codemod)` comment at each site.

It uses the TypeScript compiler API and edits files by text range. Code it does not touch keeps its formatting.

## Use

```sh
npx @cobalt-grid/codemod --dry-run src
npx @cobalt-grid/codemod src
```

| Option | Effect |
| --- | --- |
| `--dry-run` | Prints a diff and changes nothing. |
| `--report <file>` | Writes the report. A `.json` name gives JSON, anything else Markdown. When files are written the default is `cobalt-grid-codemod-report.md`. |
| `-h`, `--help` | Shows the help. |

It reads `.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs` and `.cjs` files, and skips `node_modules`, `dist`, `build`, `coverage` and `.git`. Only files that import `ag-grid-react`, `ag-grid-community`, `ag-grid-enterprise` or `@mui/x-data-grid`, `-pro` or `-premium` are changed.

Run it on a clean git tree so you can review the result as a diff.

## What it converts

- Imports from the AG Grid and MUI packages, to `@cobalt-grid/react` and `@cobalt-grid/core`.
- `<AgGridReact>` and `<DataGrid>` to `<CobaltGrid>`, with props renamed.
- Column definition object literals, including column groups, which it flattens to `groupHeader`.
- Common grid API calls on a value it can trace to a grid API.

The full mapping and the cases it reports are in the [migration guide](../../docs/MIGRATION_GUIDE.md#the-codemod).

## What it never does

It does not guess. An option, prop, import or call with no known equivalent is reported and left visible in a TODO comment that keeps the original code. A file with syntax errors is reported and not changed.

## Programmatic use

```ts
import { transformSource } from '@cobalt-grid/codemod';

const { output, changed, findings } = transformSource(source, 'grid.tsx');
```
