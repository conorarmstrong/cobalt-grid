import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { LATE_LOCALE } from '../localeLate';

const src = resolve(__dirname, '..');
const dom = resolve(__dirname, '../../../dom/src');

describe('the strings only the lazy parts show', () => {
  it('are named by no file of the first load, which would show the key instead of the text', () => {
    const first = ['index.ts', 'shared-body.ts', 'feature-needs.ts', 'context.ts', 'editor.ts', 'selection-copy.ts', 'selection-util.ts', 'layout.ts'].map((f) => resolve(src, f));
    const header = ['view.ts', 'patch/fast-row.ts', 'patch/row-rec.ts', 'model/env.ts', 'header-static.ts', 'header-css.ts', 'icons.ts', 'layout.ts', 'model/header-model.ts', 'model/header-zone.ts', 'model/cell-model.ts', 'model/row-model.ts'].map((f) => resolve(dom, f));
    const named: string[] = [];
    for (const file of [...first, ...header]) {
      const code = readFileSync(file, 'utf8');
      for (const key of Object.keys(LATE_LOCALE)) if (new RegExp(`['"\`]${key}['"\`]`).test(code)) named.push(`${file.split('/src/')[1]}: ${key}`);
    }
    expect(named).toEqual([]);
  });

  it('are in the default text once a part that shows one has loaded, and not before', async () => {
    vi.resetModules();
    const { createTranslator } = await import('../locale');
    const t = createTranslator();
    expect(t('searchPlaceholder')).toBe('Search all columns');
    expect(t('opContains')).toBe('opContains');
    await import('../menu-part');
    expect(t('opContains')).toBe('Contains');
    expect(createTranslator({ opContains: 'Has' })('opContains')).toBe('Has');
  });
});
