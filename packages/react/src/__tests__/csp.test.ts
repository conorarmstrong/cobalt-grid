import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// A strict content security policy blocks inline style attributes written as markup, inline <style>
// elements without a nonce, eval and new Function. The grid's code must not need any of them.
const root = process.cwd();
function sources(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (name === '__tests__' || name === 'node_modules' || name === 'dist') continue;
    if (statSync(full).isDirectory()) sources(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) out.push(full);
  }
  return out;
}

const FORBIDDEN: Array<[string, RegExp]> = [
  ['setAttribute style', /setAttribute\(\s*['"]style['"]/],
  ['new Function', /new Function\(/],
  ['eval', /(^|[^.\w])eval\(/],
  ['inline style element in markup', /(innerHTML|insertAdjacentHTML)[^;\n]*<style[\s>]/],
  ['style attribute in an innerHTML string', /innerHTML\s*=\s*`[^`]*\sstyle=/],
];

describe('content security policy', () => {
  const files = ['core', 'react', 'web-components', 'vue', 'sync'].flatMap((p) => {
    try {
      return sources(path.join(root, 'packages', p, 'src'));
    } catch {
      return [];
    }
  });

  it('finds the sources', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it.each(FORBIDDEN)('nothing uses %s', (_name, pattern) => {
    const hits = files.filter((f) => pattern.test(readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
  });

  it('the element adds its CSS as a constructable sheet, with a nonce for the fallback', () => {
    const text = readFileSync(path.join(root, 'packages/web-components/src/shadow-css.ts'), 'utf8');
    expect(text).toContain('adoptedStyleSheets');
    expect(text).toContain("setAttribute('nonce'");
  });

  it('the layered stylesheet wraps the plain one', () => {
    const css = readFileSync(path.join(root, 'packages/react/src/styles/cobalt-grid.layered.css'), 'utf8');
    expect(css).toMatch(/@import url\('\.\/cobalt-grid\.css'\) layer\(cobalt-grid\);/);
    expect(css.indexOf('@layer cobalt-grid;')).toBeLessThan(css.indexOf('@import'));
  });
});
