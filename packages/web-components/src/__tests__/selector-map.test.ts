import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { S } from '../../../../e2e/element-selectors';

const root = path.resolve(__dirname, '../../../..');

/** All source text under a folder, tests and dist left out. */
function sourceOf(dir: string): string {
  let out = '';
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__' && e.name !== 'dist' && e.name !== 'node_modules') out += sourceOf(p);
    } else if (/\.(ts|tsx|css)$/.test(e.name) && !/\.test\./.test(e.name)) out += readFileSync(p, 'utf8');
  }
  return out;
}
const elementSrc = sourceOf(path.join(root, 'packages/web-components/src'));
const reactSrc = sourceOf(path.join(root, 'packages/react/src'));
const domSrc = sourceOf(path.join(root, 'packages/dom/src'));
// A class counts as drawn when it appears as a whole word, or as the prefix of a built-up name.
const drawn = (src: string, sel: string) => new RegExp(`(?<![\\w-])${sel.slice(1)}(?![\\w])`).test(src);

describe('selector map', () => {
  it('holds empty or single class selectors', () => {
    for (const v of Object.values(S)) expect(v).toMatch(/^(\.[a-z][a-z0-9-]*)?$/);
  });

  it('names classes that the shared renderer or the element draws', () => {
    // The check box and the cell editor are the nearest class, and the editor's is the element's own
    const exempt = new Set(['.cg-cell-util']);
    for (const v of Object.values(S)) if (v && !exempt.has(v)) expect(drawn(domSrc, v) || drawn(elementSrc, v), v).toBe(true);
  });

  it('names classes that the React source draws', () => {
    const exempt = new Set(['.cg-cell-util', '.cg-cell-editor']);
    for (const v of Object.values(S)) if (v && !exempt.has(v)) expect(drawn(reactSrc, v), v).toBe(true);
  });
});
