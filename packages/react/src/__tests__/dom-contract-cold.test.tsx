/**
 * The whole-root DOM snapshots of `dom-contract.test.tsx`, mounted cold.
 *
 * `vitest.setup.ts` loads every part first. Here the modules are reset before each fixture, nothing is preloaded, and the
 * grid mounts with its shells. The test waits until the parts the props ask for have loaded and nothing else is downloading,
 * then compares the root with the file the loaded run wrote. Both must draw the same root, so a feature that moves into a
 * lazily loaded part cannot change what the user sees once it has arrived.
 *
 * The files are written by `dom-contract.test.tsx` (`-u` there). This test only reads them.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normaliseRoot } from './dom-contract-serialise.js';
import { mountRootFixture, rootFixtures } from './dom-contract-root-fixtures.js';

// A lazy part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0)) await fn();
  document.body.innerHTML = '';
});

// KNOWN DIFFERENCE, today. With every part loaded, the grid draws an empty live region for remote cursors,
// `<div aria-live="polite" class="cg-sr-only" data-remote-cursor-announcer>`, even when no cursor is set. Cold, the part is
// requested only by a grid that has `remoteCursors`, so the region is not there. The loaded file keeps the line. Here it is
// left out of the expected text for the fixtures with no cursors, and nowhere else. A refactor must not add other differences.
const ANNOUNCER = /^ *<div aria-live="polite" class="cg-sr-only" data-remote-cursor-announcer><\/div>\n/m;
const expected = (name: string, cursors: boolean): string => {
  const text = read(name);
  return (KNOWN[name] ?? ((t: string) => t))(cursors ? text : text.replace(ANNOUNCER, ''));
};
// KNOWN DIFFERENCE, today. A grid with `pageScroll` has `cg-paged` on its viewport when every part is loaded. Cold, the first
// render is static markup, the live view replaces the viewport node when it arrives, and the page-scroll mode is attached to the
// node that is gone, so the live viewport has no `cg-paged`. It is a bug of today. The expectation below pins it, so a change
// cannot make it worse. When it is fixed, delete this entry.
//
// KNOWN DIFFERENCE, today. A grid with `swipeActions` has `cg-swipe-on` on its root when the touch code is loaded, which the touch
// module adds to the root itself. Cold, that code loads on the first touch input, so the root has no `cg-swipe-on` until then.
const KNOWN: Record<string, (text: string) => string> = {
  touch: (text) => text.replace('class="cg-root cg-swipe-on ', 'class="cg-root '),
  'page-scroll': (text) => text.replace('class="cg-paged cg-viewport"', 'class="cg-viewport"'),
};
const read = (name: string): string => readFileSync(join(dirname(fileURLToPath(import.meta.url)), '__snapshots__', 'dom-contract-root', `${name}.html`), 'utf8');

describe('DOM contract of the whole root, mounted cold', () => {
  it.each(rootFixtures.map((f) => [f.name, f] as const))('%s', async (_name, f) => {
    vi.resetModules();
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const lib = await import('../index');
    const parts = await import('../components/lazyParts');
    // Nothing has loaded: the live views of the body and the header, and the parts, are all idle
    expect(parts.domLivePart.status()).toBe('idle');
    const mounted = await mountRootFixture(
      f,
      { act: React.act as never, createRoot, Grid: lib.CobaltGrid as never, parts: parts as unknown as Record<string, unknown> },
      normaliseRoot
    );
    cleanup.push(() => React.act(async () => mounted.unmount()) as unknown as Promise<void>);
    expect(mounted.html).toBe(expected(f.name, Boolean(f.props?.remoteCursors)));
  });
});
