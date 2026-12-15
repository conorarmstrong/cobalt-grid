import { describe, it, expect } from 'vitest';
import { DEFAULT_LOCALE_TEXT, createTranslator, type LocalePack, type LocaleText } from '../components/grid/locale';
import { LAZY_PACK } from '../components/grid/locale';
import { LOCALE_REVIEW } from '../components/grid/localeReview';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const localesDir = resolve(__dirname, '../locales');
const files = readdirSync(localesDir).filter((f) => f.endsWith('.ts')).sort();
// Every file in the folder is a pack. A new pack is tested without editing this file.
// A pack is its core half plus the lazy half it loads with the parts. The tests read the union, as the old whole pack was.
const packs: Record<string, LocaleText> = {};
for (const f of files) {
  const code = f.replace(/\.ts$/, '');
  const core: LocalePack = (await import(`../locales/${code}.ts`))[code];
  packs[code] = { ...core, ...(await core[LAZY_PACK]!()) } as LocaleText;
}

const placeholders = (s: string) => (s.match(/\{[a-zA-Z]+\}/g) ?? []).sort();

describe('locale packs', () => {
  it('ships at least thirty-three, with right-to-left Arabic and Hebrew', () => {
    expect(Object.keys(packs).length).toBeGreaterThanOrEqual(33);
    expect(Object.keys(packs)).toEqual(expect.arrayContaining(['ar', 'he']));
  });

  it('states the review status of every pack', () => {
    expect(Object.keys(LOCALE_REVIEW).sort()).toEqual(Object.keys(packs).sort());
    for (const status of Object.values(LOCALE_REVIEW)) expect(['unreviewed', 'reviewed']).toContain(status);
  });

  it('exports each pack from package.json under locales/<code>', () => {
    const exp = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')).exports as Record<string, unknown>;
    for (const code of Object.keys(packs)) expect(exp, code).toHaveProperty([`./locales/${code}`]);
  });
});

describe.each(Object.entries(packs))('locale pack %s', (_name, pack) => {
  it('has exactly the keys of the default', () => {
    expect(Object.keys(pack).sort()).toEqual(Object.keys(DEFAULT_LOCALE_TEXT).sort());
  });

  it('is translated, not a copy of the English', () => {
    const same = Object.entries(DEFAULT_LOCALE_TEXT).filter(([k, v]) => (pack as Record<string, string>)[k] === v).length;
    expect(same / Object.keys(DEFAULT_LOCALE_TEXT).length).toBeLessThan(0.3);
  });

  it('has no empty strings', () => {
    for (const [k, v] of Object.entries(pack)) expect(v.trim(), k).not.toBe('');
  });

  it('preserves every placeholder', () => {
    for (const [k, v] of Object.entries(DEFAULT_LOCALE_TEXT)) {
      expect(placeholders((pack as Record<string, string>)[k]), k).toEqual(placeholders(v));
    }
  });

  it('fills placeholders through the translator', () => {
    const t = createTranslator(pack);
    expect(t('announceFiltered', { n: 7 })).toContain('7');
    expect(t('announceSorted', { col: 'Name', dir: t('ascending') })).not.toMatch(/[{}]/);
    expect(t('tooManyValues', { n: 500 })).toContain('500');
  });
});
