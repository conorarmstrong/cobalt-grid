# Columnar transfer spike for `sortWorker`

Question: would a columnar copy with transferable buffers cut main thread blocking at least 2x at 1,000,000 rows?

## Verdict

**Stop. Do not build the columnar path.**

| Job | Measure | Now | Columnar | Ratio | Smaller change | Its ratio |
|---|---|---|---|---|---|---|
| First job | total blocked | 836 | 496 | 1.7x, **stop** | chunked clone, 842 | 1.0x |
| First job | longest block | 786 | 62 | 12.8x, go | chunked clone, 66 | 12.0x |
| After edit, filter+sort+group | total blocked | 747 | 53 | 14x, go | patch, 53 | 14x |
| After edit, sort only | total blocked | 816 | 262 | 3.1x, go | patch, 199 | 4.1x |

Medians of 9 runs, in ms, on a busy machine. Treat ratios as indicative.

- **First job:** columnar misses 2x on total blocked time. It passed 2x in only 4 of 9 runs. Its longest block is far shorter, but chunking the existing clone gets almost all of that.
- **After edit:** the whole gain comes from sending a patch. Columns add nothing.
- **Worth doing instead:** patch edits, and chunk the first send. Neither needs typed arrays or a codec.
- **Open choice:** if total blocked time on first load matters more than the longest block, columns are the only option tried that lowers it. It is 1.7x, and costs a second data format to maintain.

## What the code does now

- `packages/core/src/internal/worker-sort.ts` posts `{ id, data }` row objects, all in one structured clone. It does not send columns.
- Any new rows array means a full resend. An edit makes a new array.
- `columnar-table.ts` was not reused. It builds plain arrays for Arrow and Parquet. It folds `NaN`, `-0`, `undefined` and mixed types into forms that would change results.

## Method

- `bench.mjs` runs the real `GridEngine` from `packages/core/dist`, with Node worker threads. No package file is changed.
- `transport.mjs` sits behind `sortWorker.worker` and changes only how rows travel.
- Jobs run in the existing worker handler. The worker rebuilds row objects first.
- One process per variant and run. Variant order rotates.
- Data: `id`, `revenue`, `region`, `name`, as in `scripts/bench-sort-worker.mjs`.
- 20,000 rows per chunk, one chunk per macrotask.
- Total blocked: the sum of the engine call, each chunk task and each reply.
- Longest block: the largest of those. A 1 ms timer checks it as "stall".

| Variant | Meaning |
|---|---|
| page | no worker |
| clone | what ships now |
| patch | clone, plus changed rows sent alone after an edit |
| chunk | row objects cloned in chunks, no patch |
| columnar | typed arrays, dictionary or UTF-8 text, transferred in chunks, plus patch |

```bash
node bench/columnar-spike/identity.mjs
node bench/columnar-spike/bench.mjs 9 1000000   # about 15 minutes, writes results.json
```

Build measured: the nine runs used `packages/core/dist` as rebuilt on 22 Dec at 00:33. That build came from a working tree with other uncommitted changes, not the 2.6.0 release. The two worker sort sources were unchanged. The existing benchmark run used the earlier 16 Dec build. The identity check passes on both.

Machine: 16 cores, Node 26.13.1. Load averages at start 24.8, 54.6, 43.8. At end 76.2, 49.1, 43.1. Other work was running throughout. Runs 8 and 9 saw load above 60, which inflates the worst figures.

## Results

Median / worst, ms. Nine runs.

### Total main thread blocked

| Job | page | clone | patch | chunk | columnar |
|---|---|---|---|---|---|
| first load, sort number | 333 / 625 | 836 / 1431 | 839 / 1657 | 842 / 1237 | 496 / 697 |
| sort text | 470 / 862 | 36 / 50 | 37 / 43 | 37 / 45 | 39 / 50 |
| sort number | 423 / 729 | 38 / 43 | 38 / 60 | 38 / 77 | 39 / 85 |
| edit, sort only | 497 / 923 | 816 / 1707 | 199 / 337 | 878 / 1182 | 262 / 532 |
| filter | 222 / 429 | 61 / 110 | 60 / 72 | 55 / 70 | 62 / 117 |
| group | 279 / 536 | 12 / 15 | 12 / 17 | 12 / 19 | 14 / 19 |
| edit, filter+sort+group | 542 / 906 | 747 / 1096 | 53 / 66 | 663 / 1331 | 53 / 75 |

### Longest single block

| Job | page | clone | patch | chunk | columnar |
|---|---|---|---|---|---|
| first load, sort number | 333 / 625 | 786 / 1379 | 811 / 1606 | 66 / 252 | 62 / 121 |
| sort text | 470 / 862 | 25 / 40 | 23 / 31 | 24 / 33 | 22 / 41 |
| sort number | 423 / 729 | 28 / 34 | 28 / 33 | 30 / 69 | 28 / 77 |
| edit, sort only | 497 / 923 | 781 / 1687 | 136 / 313 | 163 / 268 | 236 / 504 |
| filter | 222 / 429 | 35 / 62 | 36 / 37 | 34 / 39 | 36 / 94 |
| group | 279 / 536 | 7 / 10 | 6 / 13 | 7 / 14 | 8 / 10 |
| edit, filter+sort+group | 542 / 906 | 698 / 1054 | 29 / 34 | 27 / 116 | 32 / 39 |

The stall timer agrees within about 20 ms at the median.

`patch` and `columnar` share one after-edit path. Their gap on "edit, sort only" is noise, not an effect of columns. What is left there is mostly the engine's own `updateCell` work.

### Until the rows were in place

| Job | page | clone | patch | chunk | columnar |
|---|---|---|---|---|---|
| first load, sort number | 333 / 626 | 2350 / 3940 | 2358 / 4309 | 1796 / 2827 | 1094 / 1677 |
| sort text | 470 / 862 | 628 / 1052 | 644 / 1180 | 634 / 1072 | 557 / 891 |
| sort number | 423 / 729 | 560 / 1068 | 561 / 954 | 682 / 1024 | 600 / 2428 |
| edit, sort only | 497 / 923 | 2392 / 4335 | 738 / 1090 | 1864 / 2661 | 832 / 1334 |
| filter | 222 / 429 | 489 / 787 | 457 / 707 | 521 / 776 | 496 / 807 |
| group | 279 / 536 | 457 / 674 | 342 / 544 | 521 / 666 | 387 / 580 |
| edit, filter+sort+group | 542 / 906 | 3660 / 5204 | 1674 / 3202 | 3018 / 4951 | 1844 / 3941 |

## The existing benchmark

`node scripts/bench-sort-worker.mjs 1000000`, one run, load 14.

| Job | Page blocked | Worker blocked | Until placed |
|---|---|---|---|
| first sort, number | invalid | invalid | invalid |
| second sort, number | invalid | invalid | invalid |
| first sort, text | 531 | 1018 | 3289 |
| second sort, text | 531 | 9 | 612 |
| filter, number | 54 | 773 | 2150 |
| sort matches | 209 | 3 | 298 |
| group matches | 319 | 9 | 500 |
| filter, text | 175 | 3 | 336 |

It has no first-job-after-edit case.

**Script bug:** the number column rows report 2 to 3 ms. The lazy pipeline part has not loaded yet, so nothing is sorted. `bench.mjs` preloads `pipelinePart` and `enterprisePart`. The table in `docs/API.md` should be checked against a fixed script.

## Identity check

`identity.mjs`: 20,000 awkward rows, 80 steps, chunks of 977.

- `clone`, `patch`, `chunk` and `columnar` each match the page path on every row id and group summary.
- The codec round trip differs on 0 rows.
- Covered: blanks, `null`, `undefined`, absent fields, `NaN`, `-0`, infinities, invalid dates, mixed types, bigint, nested fields, lone surrogates, a leading BOM, duplicate keys, multi-column stability, `cs` and `tr` locales.
- `bench.mjs` result hashes at 1,000,000 rows: 0 differ from the page path.

**One failure.** A value changed in place, followed by `setRows` with a new array, is **stale** under `patch` and `columnar`. Both find edits by comparing object identity. `clone` and `chunk` are correct. A shipped patch must use the engine's own list of edited row ids, or resend for `setRows`.

## Caveats

For patching:

- The patch only applies when the new array lines up with the last one, row for row.
- With sort and group on, editing a column outside the sort resends everything, twice in a 5,000 row check. The group job receives the sorted array, not the raw one. Fixing that needs positions as well as changed rows.
- Inserts, deletes and `setRows` were not patched.

For chunking:

- Rows edited while chunks are in flight would give a mixed snapshot. The prototype ignores this.
- Total blocked time does not fall. Only the longest block does.
- `setImmediate` was used. A browser needs `MessageChannel` or `scheduler.yield`, since `setTimeout` is clamped.

For the columnar figures, all of which favour it or are untested:

- It sends only fields the columns read. It skips `data.id`, which `clone` sends.
- It does not resend when `setColumns` adds a field.
- A faster worker that reads the arrays directly was not tried. That affects time to placed, not blocking.
- Sending only the columns a job needs was not tried.

General:

- Node worker threads, not a browser. Browser clone costs may differ.
- Four narrow fields. Wider rows would change every ratio.
- The engine still builds its `{ id, data }` array before the prototype sees it, about 28 ms per send.
- On first load every worker variant blocks more in total than the page path does, 496 to 842 ms against 333 ms.

## Noticed in passing

After an edit to the sorted column, rows show **unsorted** until the worker answers. That is about 2.4 s with the current code. `sortInWorker` only keeps the last order for the same array. `docs/API.md` says rows keep their last order while waiting.
