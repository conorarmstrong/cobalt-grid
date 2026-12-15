# Benchmarks

Cobalt Grid has three benchmarks.

| Benchmark | Command | Measures |
| --- | --- | --- |
| Engine | `npm run bench` | Sorting, filtering, grouping, pivots, export and transactions in Node. No rendering. |
| Rendering | `npm run bench:render` | Frame times, first render and input latency in Chromium. See `bench/README.md`. |
| Comparison | `npm run bench:vs` | Cobalt Grid next to AG Grid Community, MUI X Data Grid and TanStack Table in one browser. See [Comparison with other grids](#comparison-with-other-grids). |

## Regression guard

CI runs `npm run bench:compare`. It runs the engine benchmark three times and compares the result with `scripts/bench-baseline.json`. It exits with a non-zero code when a case is slower than its threshold.

```bash
npm run bench:compare                      # compare a fresh run with the baseline
npm run bench:compare -- --update          # write a new baseline from a fresh run
npm run bench:compare -- --attempts 5 --threshold 1.5
node scripts/benchmark.mjs --json > run.json
npm run bench:compare -- --current run.json
```

### How it copes with noisy runners

Shared CI machines vary in speed from run to run and from day to day. The guard does not compare milliseconds.

1. Every run includes a calibration case. It sorts 200,000 plain objects and does not touch the engine.
2. Each case is divided by the calibration time from the same run. This ratio mostly cancels the speed of the machine.
3. The guard compares the current ratio with the ratio stored in the baseline. A case fails when it is more than 2 times the baseline ratio.
4. Each case uses its best time from every run, and the whole benchmark runs three times. One slow moment cannot fail the build.
5. Cases that took under 2 ms in the baseline get a limit of 4 times, because timer and garbage collection jitter dominate them.

### Remaking the baseline

Do this when you change Node major version, add or rename a case, or see false alarms.

1. On GitHub, open Actions, pick Bench baseline, and choose Run workflow. It runs on a CI runner, which is what the guard compares against.
2. Wait for the job. Its last step compares a fresh run with the new file. Ratios far from 1 mean a noisy runner, so run it again.
3. Download the `bench-baseline` artifact and copy it to `scripts/bench-baseline.json`.
4. Run `npm run bench:compare` and `npx vitest run scripts/bench-compare.test.ts`, then commit the file.

To make one locally, check `uptime` first and wait for a low load average. Then run `npm run bench:baseline`. It writes the best of 5 full runs. A local file is only a stopgap for a CI runner.

### Limits

- A threshold of 2 catches large regressions only. A 30 percent slowdown passes.
- The calibration case measures plain JavaScript. A change that only hurts memory use or one code path in the engine is still caught, but a change in the JavaScript runtime that speeds up or slows down only one kind of work can move ratios.
- A failure on a noisy runner can be a false alarm. Re-run the job before investigating.
- The baseline is only as good as the machine that made it. Regenerate it with `--update` on a quiet machine, and again when you change Node major version or add a case. A case missing from the baseline is reported and not failed. A case in the baseline that is missing from the run fails, so renaming a case needs a new baseline. A case that now runs in under 1 ms is never failed, because timer noise dominates it.
- The one million row cases run only a few times, so they are the noisiest.

## Comparison with other grids

This compares Cobalt Grid with three others on one machine, in one browser, with the same rows, the same viewport and the same React. It is a harness you can run, not a verdict. Read the caveats before you quote a number.

```bash
npm run build        # the Cobalt Grid packages, once
npm run bench:vs     # installs bench/compare, runs everything, writes bench/compare/results/latest.json
node bench/compare/report.mjs   # rewrites the tables below from that file
```

The harness is `bench/compare`. It is a private project with its own `package.json` and lock file. It is not an npm workspace, so the root install, build, tests and CI never touch it, and none of the other grids is a dependency of any Cobalt Grid package. The raw numbers of every run are in `bench/compare/results/latest.json`.

### What was compared

| Grid | Version | Licence | How it was set up |
| --- | --- | --- | --- |
| Cobalt Grid | the repository build | MIT | `CobaltGrid` from `@cobalt-grid/react` with `rows`, `columns`, `getRowId`, `rowHeight`, `headerHeight`, `height`, and the toolbar and status bar off. Number columns keep `dataType: 'number'` and get `valueFormatter: String`, so cells show the plain value. Nothing is preloaded and no theme or option is tuned. Row virtualisation and column virtualisation are the defaults. |
| AG Grid Community | 37.0.0 | MIT | `AgGridReact` with the client side row model, the default theme, `rowHeight`, `headerHeight` and a text or number filter on each column. Only the modules this needs are registered: `ClientSideRowModelModule`, `TextEditorModule`, `NumberEditorModule`, `TextFilterModule` and `NumberFilterModule`. Row animation is off, because a filtered row stays in the DOM for about 400 ms while it animates away, and that would time the animation. The bundle table also shows `AllCommunityModule`, the line in the getting started guide. |
| MUI X Data Grid | 9.19.0 | MIT | `DataGrid` from `@mui/x-data-grid` with its defaults, `rowHeight` and `columnHeaderHeight`. The MIT package forces pagination and allows at most 100 rows a page, so the page size is 100 and the DOM holds one page of 100 rows at every size. The footer is hidden with `hideFooter`, the same chrome as the other pages: no toolbar, footer or status bar anywhere. Number columns get `valueFormatter: String`, because the default adds thousands separators. The scroll scenario is not run, and nothing at 100,000 and 1,000,000 rows is compared (first render, memory, sort, filter, edit), and the harness does not run it there, shown as "not compared, one page of 100 rows", because a page of 100 rows is not a scroll test and not a large render. Sort and filter work on every loaded row, but the paint that follows is one page. Its 10,000 row first render and its sort, filter and edit numbers are per page and are marked so in the tables. |
| TanStack Table + Virtual | 9.3.1 and 3.15.0 | MIT | Headless, so the page is written for the benchmark. Table does sorting and filtering with only the features it uses registered. Virtual draws the visible rows. All 20 columns of a visible row are drawn, because it has no column virtualisation here. A double click swaps a cell for a plain input. The edit goes through React state: the row is replaced in a new `data` array, so the table sorts, filters and renders again, as the other grids do, and a number column stores a number. `getRowId` is set, as it is for Cobalt Grid and AG Grid. The first click on a header sorts ascending, as in every other grid. Cells show `String(value)`. This is the smallest honest page, and it has none of the features of a finished grid: no keyboard navigation, no selection, no resize, no accessibility roles. |

Handsontable is not benchmarked, because its licence does not allow use for competing software.

Licences were checked in each package's `package.json` and `LICENSE` file. AG Grid Community (`ag-grid-community`, `ag-grid-react`, `ag-charts-types`, `ag-stack`), MUI X Data Grid and its dependencies (`@mui/x-data-grid`, `@mui/material`, `@mui/system`, `@mui/utils`, `@mui/x-internals`, `@mui/x-virtualizer`, `@base-ui/utils`, `@emotion/react`, `@emotion/styled`) and TanStack (`@tanstack/react-table`, `table-core`, `react-virtual`, `virtual-core`, `store`, `react-store`) are all MIT, with no clause against competing use. Every other package in the harness's lock file is MIT, ISC, BSD or Apache-2.0, apart from `lightningcss`, a build tool of Vite, which is MPL-2.0. The harness is private and is not a dependency of any published package.

### Method

- Data is generated in the page from a seeded random generator (seed 42), so every grid gets identical rows: 20 columns, ten of text and ten numbers, 10,000, 100,000 or 1,000,000 rows. Rows are plain objects. The first row is fixed so that a sort or a filter must change it.
- Every grid page is its own production build with Vite, so one page holds one grid. React 19.3.1 is the same copy for all.
- Each run starts a new Chromium and a new page. A session runs, in this order: first render, memory, two edits, scrolling, two filters, two sorts. The runs of the grids are interleaved, so a drift in machine speed spreads over all of them.
- Times are `performance.now()` in the page. A time stops in the task that changes the DOM: a `MutationObserver` on the page checks the expected result after each batch of mutations and takes the time in its callback, before the next frame. Earlier versions polled once a frame and then waited for a paint, so every time was rounded up to two frames. The paint time that follows is kept in `results/latest.json` as `firstPaint` and `repeatPaint`, but the tables show the DOM time. Nothing is taken off any number. The cost of the old method is measured on a scratch element in each session and printed under the tables as the measurement floor. Sorting starts at the timestamp of the `click` event for every grid, because each grid sorts on click, and editing starts at the `keydown` of Enter. Filtering starts at the call to the grid's own API, because filter menus differ too much between grids to drive the same way.
- A scenario passes only when its result is checked in the page: the first Score cell after a sort reads the lowest score and then the highest, the first row after a filter shows the country asked for, the first row after the filter is cleared shows Albania again, and the edited cell reads `ZZZ`. These are the conditions the clock waits for, so an empty row, which a grid can show for a moment while it redraws, never stops it. The sort check also needs the first sort to be ascending. A result that failed this is marked in the table.
- Chrome and number formatting are equal on every page: no toolbar, footer or status bar, and the plain value in every number cell. Cobalt Grid formats a `number` column with `Intl.NumberFormat` by default and MUI X does too, so both are given a plain `valueFormatter`. AG Grid has no formatter and TanStack uses `String`.
- Memory is the V8 heap in use after two forced garbage collections, from the DevTools protocol. A page that holds the rows and React and no grid gives the baseline.
- Sizes are the gzip level 9 size of the files of a production build.
- Rows that do not finish in 120 seconds are reported as failed.

<!-- compare:tables:start -->

**No results yet.** A trial run on a machine under heavy load (load average about 50) confirmed that the harness runs end to end for all four grids at 10,000 and 1,000,000 rows. Those numbers are not comparable and are not published. The final run needs a quiet machine, and the harness refuses to write final results when the 1 minute load average is above 4. Run `npm run bench:vs`, then `node bench/compare/report.mjs`, to fill this section.

<!-- compare:tables:end -->

### Reading the results

Pending the final run. Nothing is claimed about which grid is faster until it exists.

### Caveats

- One machine, one run of the whole suite, and Chromium only. Safari and Firefox may rank the grids differently.
- The machine must be quiet. The run refuses to start, and refuses to write its results, when the 1 minute load average is above 4 (`--max-load` changes the limit). `--trial` overrides that for a check of the harness, writes `results/trial.json` marked as a trial, and `report.mjs` will not put a trial in this file. The load average at the start and end of a run is under the machine table.
- Times are at the DOM change, in the same task, and not at a paint. They are lower than the time a user sees the change by up to one frame, about 17 ms at 60 Hz, for every grid. The measurement floor under the tables is what the earlier polling method added to a change that costs nothing.
- MUI X pages 100 rows in its free edition, so its first render at 10,000 rows, and its sort, filter and edit numbers, draw one page and are not like for like with grids that virtualise thousands of rows. Its scroll and everything it would do at 100,000 and 1,000,000 rows are left out, so every table at those sizes compares like with like.
- Headless Chromium runs at 60 Hz here, so frame times land on multiples of 16.7 ms. A grid that always makes its frame cannot be told apart from another that does.
- First render includes each grid's own set-up of 1,000,000 rows. TanStack Table builds a row object for every row. AG Grid and MUI X build a row tree. Cobalt Grid reads the array. What each does is a design choice, and none of it is wrong. It is what a user waits for.
- Filtering is called through the API and not typed into a box, so the time of the box's own debounce is left out for every grid. Sorting is a real click.
- Memory counts the JavaScript heap. It leaves out the DOM, the compositor and the browser process.
- The grids have different jobs. Cobalt Grid and AG Grid draw a grid with editing, selection and keyboard navigation. MUI X is paginated in its free edition. TanStack Table here is a bare table. The configurations switch off or leave out the extras, but a grid that does more by default still does more.
- The bundle numbers are for a page with a minimal grid. A real application imports more of each. Cobalt Grid loads parts such as formulas, export and menus when they are first used, and AG Grid and MUI X do not split in the same way. The "fetched in a run" column shows what the benchmark session itself pulled in.
- The numbers were measured by the Cobalt Grid maintainer, on Cobalt Grid's own harness. The code is in `bench/compare` so anyone can check the configurations and run it again.
- Versions change. This is one run of the versions in the machine table.
