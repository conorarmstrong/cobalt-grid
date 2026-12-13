import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error plain script without types
import { generate } from './locales.mjs';

const src = resolve(__dirname, '../packages/react/locales-src');
const json = (f: string) => JSON.parse(readFileSync(resolve(src, f), 'utf8'));

describe('locale catalogue', () => {
  it('has generated files that match the catalogue, run `npm run locales` if this fails', () => {
    const stale = (generate() as [string, string][]).filter(([file, content]) => readFileSync(file, 'utf8') !== content);
    expect(stale.map(([file]) => file)).toEqual([]);
  });

  it('has a json file for every language and no key listed twice', () => {
    const keys = json('keys.json');
    const all: string[] = [...keys.core, ...keys.lazy];
    expect(new Set(all).size).toBe(all.length);
    const files = readdirSync(src).filter((f) => f.endsWith('.json') && !['keys.json', 'languages.json'].includes(f));
    expect(files.map((f) => f.replace('.json', '')).sort()).toEqual(['en', ...Object.keys(json('languages.json'))].sort());
  });

  it('uses only catalogue keys in the element default', () => {
    const keys = json('keys.json');
    const all = new Set([...keys.core, ...keys.lazy]);
    for (const k of [...keys.element.keys, ...Object.keys(keys.element.overrides)]) expect(all.has(k), k).toBe(true);
  });

  it('keeps the placeholders of English in every language', () => {
    const ph = (s: string) => (s.match(/\{[a-zA-Z]+\}/g) ?? []).sort();
    const en = json('en.json');
    for (const code of Object.keys(json('languages.json'))) {
      const t = json(`${code}.json`);
      for (const k of Object.keys(en)) expect(ph(t[k]), `${code}.${k}`).toEqual(ph(en[k]));
    }
  });
});
