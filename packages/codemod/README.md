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
| `--strict` | Exits 1 when anything was left unconverted. Without it the exit code is 0 unless the command line was wrong. |
| `-h`, `--help` | Shows the help. |

It reads `.ts`, `.tsx`, `.js`, `.jsx`, `.mts`, `.cts`, `.mjs` and `.cjs` files, and skips `node_modules`, `dist`, `build`, `coverage` and `.git`. Directories with those names are skipped, and the run lists each one it skipped, in the summary and in the report. If a skipped directory holds files that mention AG Grid or MUI DataGrid, that is reported as not converted. `.vue` and `.html` files are not supported. Each one that mentions AG Grid or MUI DataGrid is reported as not converted, so that `--strict` fails on it. Only files that import `ag-grid-react`, `ag-grid-community`, `ag-grid-enterprise` or `@mui/x-data-grid`, `-pro` or `-premium` are changed.

Use `--strict` in a script or in CI to be sure nothing was left behind.

Run it on a clean git tree so you can review the result as a diff.

## What it converts

- Imports from the AG Grid and MUI packages, to `@cobalt-grid/react` and `@cobalt-grid/core`.
- `<AgGridReact>` and `<DataGrid>` to `<CobaltGrid>`, with props renamed.
- Column definition object literals, including column groups, which it flattens to `groupHeader`.
- Common grid API calls on a value it can trace to a grid API.

The full mapping and the cases it reports are in the [migration guide](../../docs/MIGRATION_GUIDE.md#the-codemod).

## What it reports and does not convert

- A column pushed onto a list after it was built, such as `cols.push({ field: 'z' })`.
- An attribute given twice on one grid element. The last one is used, so the earlier one is commented out and reported.
- A grid component used as a type, such as `useRef<AgGridReact>`. It becomes `unknown` with a TODO comment.

## What it never does

It does not guess. An option, prop, import or call with no known equivalent is reported and left visible in a TODO comment that keeps the original code. A file with syntax errors is reported and not changed.

## Programmatic use

```ts
import { transformSource } from '@cobalt-grid/codemod';

const { output, changed, findings } = transformSource(source, 'grid.tsx');
```

`transformSource` returns a `TransformResult`: `{ output, changed, findings }`. A `Finding` is `{ file, line, column, level, construct, reason }`. `level` is a `Level`, either `'unconverted'` (the codemod left it for you) or `'review'` (it converted it, and the result needs a look).

To run over files and folders, use `runCodemod(targets, options?)`. `RunOptions` is `{ dryRun? }`. With `dryRun` nothing is written. It returns a `RunResult`, which is a `Report` (`filesScanned`, `filesChanged`, `findings`, `skippedDirs`) plus `diff`, a unified diff of every change. `unifiedDiff(file, before, after, context?)` makes the same kind of diff for one file. `formatReportMarkdown(report, root)` and `formatReportJson(report, root)` turn a report into text, with file paths made relative to `root`.
