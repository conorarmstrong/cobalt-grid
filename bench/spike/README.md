# Wide benchmark page

The page behind `node bench/render-bench.mjs --wide`. It is not exported and not part of any package's published files. It mounts the real `CobaltGrid`, built from source with the same aliases as `apps/demos`, with 200 columns of 50 px and 8,000 rows at zoom 0.5.

```bash
node bench/render-bench.mjs --wide                          # Chromium
node bench/render-bench.mjs --wide --browsers=chromium,firefox,webkit
node bench/render-bench.mjs --wide --quick                  # fewer frames
```

Open the page by hand with `npx vite bench/spike` and `?variant=plain|custom3|trivial|heavy`.

- `main.tsx`: mounts the grid. It loads the live body and header parts first, as an app that wants the live view at the first draw would.
- `data.tsx`: the shared data and the four cell variants.
