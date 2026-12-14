import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PART_METHODS } from '../ext/triggers';

const read = (file: string) => readFileSync(path.resolve(__dirname, '../../..', file), 'utf8');

describe('the methods of the lazy parts in each wrapper', () => {
  it.each(['vue/src/index.ts', 'solid/src/events.ts', 'preact/src/events.ts', 'svelte/src/events.ts'])('%s lists every one in ELEMENT_METHODS', (file) => {
    const list = /ELEMENT_METHODS = \[([^\]]*)\]/.exec(read(file))![1];
    for (const name of PART_METHODS) expect(list, name).toContain(`'${name}'`);
  });

  it('Svelte exports every one from the component', () => {
    const src = read('svelte/src/CobaltGrid.svelte');
    for (const name of PART_METHODS) expect(src, name).toMatch(new RegExp(`export const ${name} = `));
  });

  it('Angular has every one as a method of the component', () => {
    const src = read('angular/src/component.ts');
    for (const name of PART_METHODS) expect(src, name).toMatch(new RegExp(`\\n  ${name}\\(`));
  });
});
