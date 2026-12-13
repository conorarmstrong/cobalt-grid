import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BODY_KEYS, ELEMENT_MARKUP, HEADER_KEYS, REACT_MARKUP, S } from '../../../../e2e/element-selectors';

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
  it('has the same keys for both markups', () => {
    expect(Object.keys(REACT_MARKUP).sort()).toEqual(Object.keys(ELEMENT_MARKUP).sort());
  });

  it('holds empty or single class selectors', () => {
    for (const markup of [ELEMENT_MARKUP, REACT_MARKUP]) {
      for (const v of Object.values(markup)) expect(v).toMatch(/^(\.[a-z][a-z0-9-]*)?$/);
    }
  });

  it('targets the shared renderer for the header and for plain rows, and the element markup for the rest of the body', () => {
    const shared = [...HEADER_KEYS, ...BODY_KEYS] as readonly string[];
    for (const k of Object.keys(ELEMENT_MARKUP) as Array<keyof typeof S>) {
      expect(S[k], k).toBe(shared.includes(k) ? REACT_MARKUP[k] : ELEMENT_MARKUP[k]);
    }
  });

  it('names classes that the element source draws', () => {
    const shared = new Set<string>([...HEADER_KEYS, ...BODY_KEYS]);
    for (const [k, v] of Object.entries(ELEMENT_MARKUP)) if (v && !shared.has(k)) expect(drawn(elementSrc, v), v).toBe(true);
  });

  it('names header classes that the shared renderer draws', () => {
    // The pinned cells, the viewport and the fill handle are classes the shared renderer's CSS and models write
    for (const k of [...HEADER_KEYS, ...BODY_KEYS]) {
      const v = S[k];
      if (v) expect(drawn(domSrc, v), v).toBe(true);
    }
  });

  it('names classes that the React source draws', () => {
    // Entries marked "check" in the map are the nearest class and are exempt.
    const exempt = new Set(['.cg-cell-util', '.cg-cell-editor']);
    for (const v of Object.values(REACT_MARKUP)) if (v && !exempt.has(v)) expect(drawn(reactSrc, v), v).toBe(true);
  });
});
