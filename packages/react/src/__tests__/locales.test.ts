import { describe, it, expect } from 'vitest';
import { DEFAULT_LOCALE_TEXT, createTranslator } from '../components/grid/locale';
import { de } from '../locales/de';
import { fr } from '../locales/fr';
import { es } from '../locales/es';

const placeholders = (s: string) => (s.match(/\{[a-zA-Z]+\}/g) ?? []).sort();
const packs = { de, fr, es };

describe.each(Object.entries(packs))('locale pack %s', (_name, pack) => {
  it('has exactly the keys of the default', () => {
    expect(Object.keys(pack).sort()).toEqual(Object.keys(DEFAULT_LOCALE_TEXT).sort());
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
