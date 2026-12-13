import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '..');
const item = JSON.parse(readFileSync(resolve(root, 'examples/shadcn/cobalt-grid.json'), 'utf8'));
const stylesheet = readFileSync(resolve(root, 'packages/react/src/styles/cobalt-grid.css'), 'utf8');

describe('shadcn registry item', () => {
  it('is up to date with the component file', () => {
    expect(() => execFileSync('node', [resolve(root, 'scripts/build-shadcn-registry.mjs'), '--check'], { stdio: 'pipe' })).not.toThrow();
  });

  it('carries the component source and what shadcn needs to install it', () => {
    expect(item.$schema).toBe('https://ui.shadcn.com/schema/registry-item.json');
    expect(item.name).toBe('cobalt-grid');
    expect(item.dependencies).toEqual(['@cobalt-grid/react']);
    expect(item.files).toHaveLength(1);
    expect(item.files[0].content).toBe(readFileSync(resolve(root, 'examples/shadcn/cobalt-grid.tsx'), 'utf8'));
    expect(item.files[0].content).toContain('export function DataGrid');
  });

  it('sets only variables the stylesheet declares, and reads only shadcn tokens', () => {
    const vars = item.css['.cg-root.cg-vars, .cg-portal.cg-vars'] as Record<string, string>;
    for (const name of Object.keys(vars).filter((k) => k.startsWith('--cg-'))) {
      expect(stylesheet, name).toContain(`${name}:`);
    }
    const shadcn = new Set(['background', 'foreground', 'card', 'popover', 'muted', 'muted-foreground', 'accent', 'primary', 'primary-foreground', 'border', 'input', 'destructive', 'radius']);
    for (const value of Object.values(vars)) {
      for (const [, token] of value.matchAll(/var\(--([a-z-]+)\)/g)) {
        expect(shadcn.has(token) || token.startsWith('cg-'), token).toBe(true);
      }
    }
  });
});
