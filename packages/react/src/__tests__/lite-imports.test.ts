import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const src = path.resolve(process.cwd(), 'packages/react/src');

/** Every module a source file reaches through its imports and exports, dynamic ones included, and the packages it names. */
function reach(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const walk = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1]!;
      if (!spec.startsWith('.')) {
        packages.add(spec);
        continue;
      }
      const base = path.resolve(path.dirname(file), spec.replace(/\.js$/, ''));
      const found = ['.ts', '.tsx', '/index.ts'].map((e) => base + e).find((f) => existsSync(f));
      if (found) walk(found);
    }
  };
  walk(path.join(src, entry));
  return { files: [...files].map((f) => path.relative(src, f)), packages: [...packages] };
}

describe('the React entries stay apart', () => {
  it('the full component does not import the element', () => {
    const { packages } = reach('index.ts');
    expect(packages.filter((p) => p.includes('web-components'))).toEqual([]);
  });

  it('the light component does not import the React grid', () => {
    const { files, packages } = reach('lite.ts');
    expect(files.every((f) => f === 'lite.ts' || f.startsWith('lite/'))).toBe(true);
    expect(packages.filter((p) => p.startsWith('@cobalt-grid/') && p !== '@cobalt-grid/web-components' && p !== '@cobalt-grid/core')).toEqual([]);
    expect(packages).not.toContain('@cobalt-grid/dom');
  });

  it('the light component loads the element only when it mounts', () => {
    const text = readFileSync(path.join(src, 'lite/CobaltGridLite.tsx'), 'utf8');
    expect(text).toMatch(/import\('@cobalt-grid\/web-components'\)/);
    expect(text).not.toMatch(/^import (?!type )[^;]*from '@cobalt-grid\/web-components'/m);
    expect(text.split('\n')[0]).toBe("'use client';");
  });
});
