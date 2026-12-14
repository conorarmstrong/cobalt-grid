// Most tests are about what the grid does, not when its parts arrive, so the parts are loaded first.
// `lazy-loading.test.*` resets the modules to test the loading itself.
import { expect } from 'vitest';

const file = expect.getState().testPath ?? '';
if (/packages\/(core|sync)\//.test(file)) {
  // The core tests of the engine need the row features, which load with an option, ready at once
  const { preload } = await import('@cobalt-grid/core');
  await preload('enterprise', 'pipeline', 'infer');
  // Holding rows while a cell is edited loads with the first edit, and the tests edit in the turn that opens the editor
  const { orderPart, pluginsPart, queuePart } = await import('@cobalt-grid/core/internal');
  await orderPart.load();
  await queuePart.load();
  await pluginsPart.load();
}
if (/packages\/(react|web-components|vue)\//.test(file)) {
  const { preload } = await import('@cobalt-grid/core');
  await preload();
}
if (/packages\/(web-components|dom|react|vue|lit|svelte|solid|preact|angular)\//.test(file)) {
  // The filter and sort code and the column reader are downloads too, and the tests filter, sort and read columns in the turn that sets them
  const { preload } = await import('@cobalt-grid/core');
  await preload('pipeline', 'infer');
  const { orderPart, pluginsPart, queuePart } = await import('@cobalt-grid/core/internal');
  await orderPart.load();
  await queuePart.load();
  await pluginsPart.load();
  // The interactive header of the element is its own download. The names draw without it, but the tests click and drag, so it is in first.
  const { cellFeaturesPart, headerPart, menuPart, pagerPart, rowFeaturesPart, selectionPart, toolsPart } = await import('./packages/web-components/src/parts');
  await headerPart.load();
  // The menus and the pagination bar are downloads too, loaded at first use. The tests open them in the same turn.
  await menuPart.load();
  await pagerPart.load();
  await selectionPart.load();
  await toolsPart.load();
  // The features of the shared view that the element draws a grid with are downloads too
  await rowFeaturesPart.load();
  await cellFeaturesPart.load();
  // The shared view's own parts (the model path, the pinned rows and the rest) load at first use too, and a test reads the rows in the same turn
  await import('@cobalt-grid/dom/late-all');
}
if (/packages\/react\//.test(file)) {
  const { preload } = await import('./packages/react/src/components/lazyParts');
  await preload();
  // jsdom has no layout engine, so the shared body draws the first rows at once and the tests read them in the same turn
  (globalThis as { __COBALT_INTERNAL__?: unknown }).__COBALT_INTERNAL__ = { syncFirstPaint: true };
}
