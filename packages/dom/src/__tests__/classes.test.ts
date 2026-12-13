// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLASSES } from '../classes.js';

const root = path.resolve(__dirname, '../../../..');

/** The class names in the "Built-in renderer classes" table and the remote cursor table of docs/THEMING.md. */
function documented(): string[] {
  const md = readFileSync(path.join(root, 'docs/THEMING.md'), 'utf8');
  const start = md.indexOf('## Built-in renderer classes');
  const end = md.indexOf('## CSS layers');
  const names = new Set<string>();
  for (const line of md.slice(start, end).split('\n')) {
    if (!line.startsWith('| `cg-')) continue;
    const cell = line.split('|')[1];
    for (const m of cell.matchAll(/`(cg-[a-z-]+)`/g)) names.add(m[1]);
  }
  return [...names];
}

describe('CLASSES', () => {
  it('holds every class THEMING.md lists', () => {
    const names = new Set<string>(Object.values(CLASSES));
    expect(documented().filter((n) => !names.has(n))).toEqual([]);
  });

  it('names each class once', () => {
    const values = Object.values(CLASSES);
    expect(new Set(values).size).toBe(values.length);
  });

  it('only names classes the stylesheet or the docs know', () => {
    const css = readFileSync(path.join(root, 'packages/react/src/styles/cobalt-grid.css'), 'utf8');
    const docs = readFileSync(path.join(root, 'docs/THEMING.md'), 'utf8');
    const unknown = Object.values(CLASSES).filter((n) => !css.includes(`.${n}`) && !docs.includes(`\`${n}\``));
    expect(unknown).toEqual([]);
  });
});
