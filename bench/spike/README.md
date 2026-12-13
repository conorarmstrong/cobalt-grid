# Renderer spike (design step 0b)

Throwaway prototype for roadmap 3.9 and decision 6.1. It is not exported and not part of any package's published files. It exists to measure the go/no-go gate in the design: a recycled row pool, plain cells written straight to the DOM, and the React cell bridge (`SlotRow`, portals, `useSyncExternalStore`) against today's React grid.

```bash
node bench/render-bench.mjs --wide                          # Chromium
node bench/render-bench.mjs --wide --browsers=chromium,firefox,webkit
node bench/render-bench.mjs --wide --quick                  # fewer frames
```

Open the page by hand with `npx vite bench/spike` and `?impl=react|proto&variant=plain|custom3|trivial|heavy`.

- `proto/view.ts`: the framework-free view. Row pool keyed by row index modulo the pool size, plain cells, one rAF for scroll, slot hooks for content the framework owns.
- `proto/slots.tsx`: the React bridge. One `SlotRow` per recycled row slot, each subscribed to the slot store with `useSyncExternalStore`, rendering one portal per custom cell.
- `proto/ProtoGrid.tsx`: the React adapter. Mounts the view in a layout effect.
- `data.tsx`: the shared data and the four cell variants.

What the spike leaves out on purpose: pinned columns, selection, editing, grouping, spans, ARIA beyond the row and column indexes, events. It only has to be faithful for the part of the cost that scrolling touches.
