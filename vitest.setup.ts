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
if (/packages\/react\//.test(file)) {
  const { preload } = await import('./packages/react/src/components/lazyParts');
  await preload();
}
