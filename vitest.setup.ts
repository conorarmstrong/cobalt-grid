// Most tests are about what the grid does, not when its parts arrive, so the parts are loaded first.
// `lazy-loading.test.*` resets the modules to test the loading itself.
import { expect } from 'vitest';

const file = expect.getState().testPath ?? '';
if (/packages\/(core|sync)\//.test(file)) {
  // The core tests of the engine need the row features, which load with an option, ready at once
  const { preload } = await import('@cobalt-grid/core');
  await preload('enterprise');
}
if (/packages\/(react|web-components|vue)\//.test(file)) {
  const { preload } = await import('@cobalt-grid/core');
  await preload();
}
if (/packages\/(web-components|dom|react|vue|lit|svelte|solid|preact|angular)\//.test(file)) {
  // The interactive header of the element is its own download. The names draw without it, but the tests click and drag, so it is in first.
  const { headerPart } = await import('./packages/web-components/src/parts');
  await headerPart.load();
}
if (/packages\/react\//.test(file)) {
  const { preload, domHeaderPart, domBodyPart } = await import('./packages/react/src/components/lazyParts');
  await preload();
  // The shared header is its own download. The tests that ask for it find it loaded, as an app that preloads it would.
  await domHeaderPart.load();
  await domBodyPart.load();
}

// `CG_RENDERER_HEADER=dom` drives every React grid with the shared header renderer, so the React suites run in both modes
// (`npm run test:dom-header`). It sets the default the internal `__renderer` option falls back to.
// `CG_RENDERER_BODY=dom` does the same for the body (`npm run test:dom-body`), and `CG_RENDERER_BODY=dom CG_RENDERER_HEADER=dom` for both.
if (process.env.CG_RENDERER_HEADER === 'dom' || process.env.CG_RENDERER_BODY === 'dom') {
  (globalThis as { __COBALT_RENDERER__?: unknown }).__COBALT_RENDERER__ = {
    ...(process.env.CG_RENDERER_HEADER === 'dom' ? { header: 'dom' } : null),
    ...(process.env.CG_RENDERER_BODY === 'dom' ? { body: 'dom' } : null),
  };
}
