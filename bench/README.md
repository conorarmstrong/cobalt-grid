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

## Limits

- Scrolling is driven by setting `scrollTop` each frame, not by wheel or touch input. It is repeatable, but it skips the browser's own input handling.
- Headless Chromium runs at a fixed 60 Hz. A display at 120 Hz or more has a tighter frame budget.
- Every figure depends on the machine. A busy machine adds dropped frames and long tasks. Quote the hardware and the load with any number you publish.
- Streaming is measured with the viewport idle. It does not scroll while updates arrive.
- Chromium only. Firefox and WebKit are not measured.
