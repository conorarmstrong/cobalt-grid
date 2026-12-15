// The same loads as vitest.setup.ts does for the react and web-components tests, which key on the test path.
const { preload } = await import('@cobalt-grid/core');
await preload();
await preload('pipeline', 'infer');
const { pluginsPart, queuePart } = await import('@cobalt-grid/core/internal');
await queuePart.load();
await pluginsPart.load();
const { cellFeaturesPart, headerPart, menuPart, pagerPart, rowFeaturesPart, selectionPart, toolsPart } = await import('../../packages/web-components/src/parts');
for (const part of [headerPart, menuPart, pagerPart, selectionPart, toolsPart, rowFeaturesPart, cellFeaturesPart]) await part.load();
await import('@cobalt-grid/dom/late-all');
const lazy = await import('../../packages/react/src/components/lazyParts');
await lazy.preload();
// jsdom has no layout engine, so the shared body draws the first rows at once
(globalThis as { __COBALT_INTERNAL__?: unknown }).__COBALT_INTERNAL__ = { syncFirstPaint: true };
