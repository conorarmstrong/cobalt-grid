# Comparison benchmark

Cobalt Grid next to AG Grid Community, MUI X Data Grid (MIT), Handsontable and TanStack Table with TanStack Virtual. The method, versions, tables and caveats are in `docs/BENCHMARKS.md`.

This folder is a private project. It is not an npm workspace, the root build, tests and CI do not touch it, and none of the other grids is a dependency of any Cobalt Grid package. Handsontable runs with its `non-commercial-and-evaluation` key, for this evaluation only.

```bash
npm run build                 # the Cobalt Grid packages, once
npm run bench:vs              # from the repo root: installs this folder, runs everything, writes results/latest.json
node bench/compare/report.mjs # rewrites the tables in docs/BENCHMARKS.md from results/latest.json
```

The run refuses to start when the 1 minute load average is above 4, and refuses to write results if it climbed during the run. `--trial` overrides this, writes `results/trial.json` marked as a trial, and `report.mjs` will not publish it. `--max-load=N` changes the limit.

In this folder, `node run.mjs --quick` is a short check, and `--grids=cobalt,ag --sizes=10000 --runs=3 --no-build` narrows a run. Close other heavy programs first. The run records the load average, and a busy machine makes the numbers worse for every grid.

| File | What it is |
| --- | --- |
| `src/common.ts` | The seeded rows, the 20 columns, the shared sizes and the adapter interface. |
| `src/driver.ts` | The page side: timing, scripted scroll, input arming. |
| `src/entries/*.tsx` | One page per grid, with its configuration written out. |
| `run.mjs` | Builds each page, drives it in Chromium and writes the results. |
| `report.mjs` | Turns the results into Markdown tables. |
