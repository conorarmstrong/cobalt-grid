import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

describe('web-components bundle', () => {
  let code = '';

  beforeAll(() => {
    const out = path.join(mkdtempSync(path.join(tmpdir(), 'cg-bundle-')), 'cobalt-grid.bundle.js');
    const script = path.resolve(__dirname, '../../scripts/build-bundle.mjs');
    execFileSync(process.execPath, [script, out], { stdio: 'pipe' });
    code = readFileSync(out, 'utf8');
  });

  it('has no bare or relative imports left', () => {
    // A text such as "Data from" ends in `from"`, and is followed by the next key of its object, which an import never is
    const specifiers = [
      ...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|(?<=^|[;}])import\s*)["']([^"']+)["'](?!\s*,\s*\w+\s*:)/g),
    ]
      .map((m) => m[1])
      // A text such as "Data from" ends in `from"`, and the next object key is read as a path
      .filter((spec) => !/[,:]/.test(spec));
    expect(specifiers).toEqual([]);
    expect(code).not.toContain('@cobalt-grid/core');
  });

  it('runs standalone and hydrates a table', () => {
    // Turn the trailing ES export into a returned object so jsdom can evaluate it.
    const m = code.match(/export\s*\{([^}]*)\}\s*;?\s*$/);
    expect(m).not.toBeNull();
    const pairs = m![1].split(',').map((p) => {
      const [local, exported] = p.trim().split(/\s+as\s+/);
      return `${JSON.stringify(exported ?? local)}:${local}`;
    });
    const body = code.slice(0, m!.index) + `;return {${pairs.join(',')}};`;
    const mod = new Function(body)() as { defineCobaltGridElement: () => void };
    expect(typeof mod.defineCobaltGridElement).toBe('function');

    mod.defineCobaltGridElement();
    document.body.innerHTML = `
      <cobalt-grid>
        <table>
          <thead><tr><th data-key="name">Name</th></tr></thead>
          <tbody><tr data-id="a"><td>Standalone</td></tr></tbody>
        </table>
      </cobalt-grid>`;
    const el = document.querySelector('cobalt-grid') as HTMLElement;
    expect(el.shadowRoot?.textContent).toContain('Standalone');
  });
});
