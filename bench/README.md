# Rendering benchmark

Measures what a user feels in a real browser. It is separate from the engine benchmark in `scripts/benchmark.mjs`, and it is not part of `npm run test:e2e`.

```bash
npm run bench:render                   # builds the demo site, then runs every scenario in Chromium
node bench/render-bench.mjs --quick    # fewer samples, for a smoke test
node bench/render-bench.mjs --json     # JSON on stdout
```

It needs the Playwright Chromium build (`npx playwright install chromium`). The script serves the built demo site with Vite preview on port 5299.

## What it measures

| Scenario | Demo | How |
| --- | --- | --- |
| Time to first render | Overview and one million rows | A new page per run. Time from navigation start until the first data row is in the DOM and painted. The one million row figure includes generating the rows in the page. |
| Steady scroll | One million rows | `scrollTop` moves 20 rows every animation frame for 5 seconds. |
| Fling | One million rows | `scrollTop` starts at 5,000 rows a frame and decays by 4 percent a frame, for 3 seconds. |
| Cell edit | Overview | Type into a cell, press Enter. Time from the Enter key event to the paint that shows the new text. The one million row demo has no editable columns. |
| Sort | One million rows | Click the Customer header. Time from the click event to the paint that shows a new first row. |
| Filter | One million rows | Type `Ger` in the Country floating filter. Time from the input event to the paint that shows fewer rows. Any debounce the grid applies is included. |
| Streaming | Trading | The Stream prices button at 100, 1,000 and 5,000 updates a second. Frame times for 6 seconds, after a 1.5 second settle. |

Frame times come from `requestAnimationFrame` timestamps. A dropped frame is a gap of more than 25 ms. Long tasks come from a `PerformanceObserver`. Latencies start at the input event's own `timeStamp` and end after the next paint, found by queuing a message task from inside a `requestAnimationFrame` callback.

## The wide scenario

```bash
node bench/render-bench.mjs --wide                                   # Chromium, three runs of each case
node bench/render-bench.mjs --wide --browsers=chromium,firefox,webkit --runs=2
node bench/render-bench.mjs --wide --quick                           # one short run of each case
```

This is the go/no-go gate of the shared renderer (design step 0b, decision 6.1). It does not use the demo site. It builds the spike in `bench/spike` and compares today's React grid with the spike's prototype renderer. The page is 2560 by 1440 at zoom 0.5, with 200 columns of 50 px and 8,000 rows, so about 11,000 cells are on screen. Each case runs in four variants: `plain`, `custom3` (three columns with a trivial renderer), `trivial` (every column has `<b>{value}</b>`) and `heavy` (every column has a renderer with five elements and two hooks).

| Measure | How |
| --- | --- |
| Vertical scroll | `scrollTop` moves 20 rows every animation frame. This is the gate. |
| Diagonal scroll | The same, and `scrollLeft` sweeps back and forth by 150 px a frame, so cells are created and removed on every frame. |
| Frame p50 and p95 | The gap between animation frames. |
| Busy p95 | Main thread time per frame, from a message loop that runs between tasks. It counts the tasks React runs after a frame, which the frame gap also shows once frames are slower than the display. |
| First render | From navigation start to the paint after the last cell has text. |
| Commit probe | Slots bound in a scroll frame and not yet rendered by React at the microtask after the frame, and after the paint. Zero means the portal commit lands before the browser paints. |
| `addEventListener` calls | What a portal target costs, counted in a separate run. |
| StrictMode | The prototype mounted inside `React.StrictMode`. |

Grids: `react` is `CobaltGrid` as it is today. `proto-row` is the prototype with one portal target for each row. `proto-cell` is the prototype with one portal target for each cell, which is how the design first described the bridge. The gate is evaluated for both. See `bench/spike/README.md`.

Frames in this scenario are slower than the display, so the frame gap is the cost of the frame. The machine has no GPU in headless mode, so layout, style and paint are slower than on a desktop. Compare the grids with each other, not with a display.

## Limits

- Scrolling is driven by setting `scrollTop` each frame, not by wheel or touch input. It is repeatable, but it skips the browser's own input handling.
- Headless Chromium runs at a fixed 60 Hz. A display at 120 Hz or more has a tighter frame budget.
- Every figure depends on the machine. A busy machine adds dropped frames and long tasks. Quote the hardware and the load with any number you publish.
- Streaming is measured with the viewport idle. It does not scroll while updates arrive.
- The demo scenarios run in Chromium only. The wide scenario also runs in Firefox and WebKit as a smoke test.
