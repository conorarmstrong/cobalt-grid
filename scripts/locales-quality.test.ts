import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const src = resolve(__dirname, '../packages/react/locales-src');
const json = (f: string) => JSON.parse(readFileSync(resolve(src, f), 'utf8')) as Record<string, unknown>;
const en = json('en.json') as Record<string, string>;
const languages = json('languages.json') as Record<string, string>;
const keys = json('keys.json') as { core: string[]; lazy: string[] };
const enKeys = Object.keys(en);

/** English values that a pack may keep as they are: acronyms, formats and code. */
const SAME_ALLOWED_VALUES = new Set(['OK', 'CSV', 'PDF', 'XLSX', 'ID', 'JSON', 'CSV (.csv)', 'PDF (.pdf)', 'JSON (.json)', 'Excel (.xlsx)', 'Markdown']);
/** Keys whose English text is a code sample, so it is not translated. */
const SAME_ALLOWED_KEYS = new Set(['expressionPlaceholder']);
/** A string is warned about above this many times the English length, and fails above the second number. */
const WARN_RATIO = 2.5;
const FAIL_RATIO = 4;
/** Short English strings grow by more than their ratio in any language, so the ratio applies from this length. */
const MIN_LENGTH = 6;

const placeholders = (s: string) => (s.match(/\{[a-zA-Z]+\}/g) ?? []).sort();
const hasWords = (s: string) => /\p{L}{2,}/u.test(s.replace(/\{[a-zA-Z]+\}/g, ''));

const packs = Object.keys(languages).map((code) => [code, json(`${code}.json`)] as const);
const warnings: string[] = [];

describe.each(packs)('locale pack %s', (code, pack) => {
  const strings = Object.entries(pack).filter(([k]) => k !== '_meta') as [string, string][];

  it('has a review status', () => {
    expect(['unreviewed', 'reviewed'], code).toContain((pack._meta as { review?: string } | undefined)?.review);
  });

  it('has every key of English and no unknown key', () => {
    const have = strings.map(([k]) => k);
    expect(enKeys.filter((k) => !have.includes(k)), 'missing').toEqual([]);
    expect(have.filter((k) => !(k in en)), 'unknown').toEqual([]);
  });

  it('has the placeholders of English in every string', () => {
    const bad = enKeys.filter((k) => typeof pack[k] === 'string' && placeholders(pack[k] as string).join() !== placeholders(en[k]).join());
    expect(bad).toEqual([]);
  });

  it('has no empty string', () => {
    expect(enKeys.filter((k) => typeof pack[k] !== 'string' || (pack[k] as string).trim() === '')).toEqual([]);
  });

  it('keeps English only for acronyms, code and placeholders', () => {
    const same = enKeys.filter((k) => pack[k] === en[k] && hasWords(en[k]) && !SAME_ALLOWED_VALUES.has(en[k]) && !SAME_ALLOWED_KEYS.has(k));
    // A language may share a few words with English, such as Standard or Format. A copy of whole sentences means untranslated text.
    const sentences = same.filter((k) => en[k].split(/\s+/).length > 2);
    expect(sentences, 'untranslated sentences').toEqual([]);
    expect(same.length / enKeys.length, `${code} keeps English: ${same.join(', ')}`).toBeLessThan(0.06);
  });

  it('has no string far longer than English', () => {
    const long = enKeys
      .filter((k) => en[k].length >= MIN_LENGTH && typeof pack[k] === 'string')
      .map((k) => ({ k, ratio: (pack[k] as string).length / en[k].length }))
      .filter((x) => x.ratio > WARN_RATIO);
    for (const x of long) warnings.push(`${code}.${x.k} is ${x.ratio.toFixed(1)}x English`);
    expect(long.filter((x) => x.ratio > FAIL_RATIO).map((x) => `${x.k} ${x.ratio.toFixed(1)}x`)).toEqual([]);
  });
});

describe('locale catalogue', () => {
  it('lists the same keys in keys.json as in English', () => {
    expect([...keys.core, ...keys.lazy].sort()).toEqual([...enKeys].sort());
  });

  it('reports the strings that risk a layout cut-off', () => {
    if (warnings.length) console.warn(`Strings over ${WARN_RATIO}x the English length (fail above ${FAIL_RATIO}x):\n  ${warnings.join('\n  ')}`);
    expect(true).toBe(true);
  });
});
