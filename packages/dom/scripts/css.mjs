// The grid stylesheet is kept as ordered parts in src/css. The published cobalt-grid.css is their concatenation.
// parts.json gives the order, which is the cascade order, so a part may only move when no rule in it competes
// with a rule it moves past.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CSS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/css');

/** The part names in cascade order. */
export const cssParts = () => JSON.parse(readFileSync(path.join(CSS_DIR, 'parts.json'), 'utf8'));

/** The path of a part. */
export const partPath = (name) => path.join(CSS_DIR, `${name}.css`);

/** The whole stylesheet. `overrides` swaps the text of named parts, for a generator that has not written them yet. */
export function concatCss(overrides = {}) {
  return cssParts().map((name) => overrides[name] ?? readFileSync(partPath(name), 'utf8')).join('');
}
