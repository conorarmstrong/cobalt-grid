import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error plain .mjs without types
import { elementVars, stale } from './themes.mjs';
import { THEME_VARS } from '../packages/web-components/src/theme-vars';
import { LATE_THEME_VARS } from '../packages/web-components/src/theme-vars-late';

const table = JSON.parse(readFileSync(resolve(__dirname, 'theme-tokens.json'), 'utf8')) as {
  themes: Array<{ name: string }>;
};

describe('theme token table', () => {
  it('has no stale generated file (run npm run themes)', () => {
    expect(stale()).toEqual([]);
  });

  it('gives the element every theme, split between first load and late', () => {
    const all = { ...THEME_VARS, ...LATE_THEME_VARS };
    expect(Object.keys(all).sort()).toEqual(table.themes.map((t) => t.name).sort());
    for (const t of table.themes) expect(all[t.name]).toEqual(elementVars(t));
    expect(Object.keys(THEME_VARS)).toEqual(['obsidian', 'alpine']);
  });
});
