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

// `CG_BODY_PROBE=<file>` with `CG_RENDERER_BODY=dom` appends, for every test, the reasons its grids kept the React body. It is how
// `packages/react/test-support/dom-body-pending.json` is made.
if (process.env.CG_RENDERER_BODY === 'dom' && process.env.CG_BODY_PROBE && /packages\/react\//.test(file)) {
  const { appendFileSync } = await import('node:fs');
  const { probe } = await import('./packages/react/src/components/grid/DomBody');
  const { afterEach } = await import('vitest');
  const seen = new Set<string>();
  probe.report = (r) => {
    seen.add(r ?? 'dom');
  };
  afterEach(() => {
    const test = expect.getState().currentTestName ?? '';
    if (seen.size > 0) appendFileSync(process.env.CG_BODY_PROBE!, JSON.stringify({ file: file.split('/packages/react/src/')[1], test, reasons: [...seen] }) + '\n');
    seen.clear();
  });
}

// Under `CG_RENDERER_BODY=dom` the tests in `packages/react/test-support/dom-body-pending.json` `skip` do not run: they assert something the
// shared body does differently on purpose, or needs a feature a later renderer step brings.
if (process.env.CG_RENDERER_BODY === 'dom' && /packages\/react\//.test(file)) {
  const { readFileSync } = await import('node:fs');
  const { beforeEach } = await import('vitest');
  const list = JSON.parse(readFileSync('./packages/react/test-support/dom-body-pending.json', 'utf8')) as { skip: Array<{ file: string; test: string }> };
  const skipped = new Set(list.skip.map((s) => `${s.file}::${s.test}`));
  beforeEach((ctx) => {
    const names = [ctx.task.name];
    for (let s = ctx.task.suite; s; s = s.suite) if (s.name) names.unshift(s.name);
    if (skipped.has(`${file.split('/packages/react/src/')[1]}::${names.join(' ')}`)) ctx.skip();
  });
}
