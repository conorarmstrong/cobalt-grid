/**
 * The first commit of a cold grid.
 *
 * Nothing is preloaded: the modules are reset, the grid mounts, and the root is read right after its first commit, before any
 * lazily loaded part has arrived. The test then waits until the parts the props ask for have loaded and compares the two:
 * what the first commit drew with what the same mount draws once everything is there.
 *
 * Only the shape is compared: each element as its tag and its class list, counted. A feature that moves into a lazily loaded
 * part has to keep its shell in the first commit (the same elements and classes, so the page does not jump when the part
 * arrives), and this test is where that shows.
 *
 * Where the first commit differs from the loaded state today, the difference is written to
 * `__snapshots__/first-frame/differences.txt` as it is. A line starting with `-` is an element the loaded grid has and the first
 * commit lacks, `+` one the first commit has and the loaded grid does not. A fixture that is not in the file has no
 * difference. A refactor must not add to the file. When it shrinks the file, update it with `-u`.
 *
 * What the differences are today, by kind:
 * - Controls and panels that only the loaded part draws: the side bar, the record form, the find bar, the index bar, the pin
 *   splitters, the title bar subtitle and actions, the end panel, the frozen rows band, the draft row, the bulk bar, the
 *   chart, the voice and plain-language filter controls, the live updates button, overlays, remote cursors, range highlights.
 * - Marks of the live view and of the fixture's act: the active cell, the fill handle, find hits, the flash of a cell.
 * - Grouping, pills, detail rows and tree: the row code loads with the core, so the first commit has a loading overlay
 *   and no group rows. A filter or a quick search is not applied yet, so all the rows are drawn.
 * - Columns read from the rows (`inferColumnTypes`): the header cells are drawn once the reader has loaded.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normaliseRoot } from './dom-contract-serialise.js';
import { mountRootFixture, rootFixtures } from './dom-contract-root-fixtures.js';

// A lazy part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanup: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanup.splice(0)) fn();
  document.body.innerHTML = '';
});

/** Each element of the dump as `tag.class class`, counted */
function shape(html: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of html.split('\n')) {
    const m = /^\s*<([\w-]+)([^>]*)>/.exec(line);
    if (!m) continue;
    const cls = /class="([^"]*)"/.exec(m[2])?.[1] ?? '';
    const key = `${m[1]}.${cls}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function difference(first: string, loaded: string): string[] {
  const a = shape(first);
  const b = shape(loaded);
  const out: string[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const n = (b.get(k) ?? 0) - (a.get(k) ?? 0);
    if (n > 0) out.push(`- ${n} ${k}`);
    if (n < 0) out.push(`+ ${-n} ${k}`);
  }
  return out.sort();
}

const found: Array<[string, string[]]> = [];

describe('the first commit of a cold grid', () => {
  it.each(rootFixtures.map((f) => [f.name, f] as const))('%s', async (_name, f) => {
    vi.resetModules();
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const lib = await import('../index');
    const parts = await import('../components/lazyParts');
    let first = '';
    const mounted = await mountRootFixture(
      f,
      { act: React.act as never, createRoot, Grid: lib.CobaltGrid as never, parts: parts as unknown as Record<string, unknown> },
      normaliseRoot,
      (root) => {
        first = normaliseRoot(root);
        // It is the first commit: the live views and the parts the props ask for are not there yet
        expect(parts.domLivePart.status()).not.toBe('ready');
        for (const n of f.needs ?? []) expect((parts as unknown as Record<string, { status: () => string }>)[n].status(), n).not.toBe('ready');
      }
    );
    cleanup.push(() => void React.act(() => mounted.unmount()));
    // Both reads are of the grid root. There is one, and it is not empty.
    expect(first).toMatch(/^<div class="[^"]*\bcg-root\b/);
    const diff = difference(first, mounted.html);
    if (diff.length > 0) found.push([f.name, diff]);
  });

  it('writes the differences', async () => {
    const text = found
      .sort(([x], [y]) => (x < y ? -1 : 1))
      .map(([name, lines]) => `${name}\n${lines.map((l) => `  ${l}`).join('\n')}\n`)
      .join('\n');
    await expect(text).toMatchFileSnapshot('./__snapshots__/first-frame/differences.txt');
  });
});
