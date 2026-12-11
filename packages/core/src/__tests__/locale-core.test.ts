import { describe, expect, it } from 'vitest';
import { filterRows, sortRows } from '../data-pipeline.js';
import { buildGroupedRows, buildPivotTable, createEnterprisePipelineHook } from '../enterprise-engine.js';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;

const rowsOf = (key: string, values: unknown[]): GridRow<Rec>[] =>
  values.map((v, i) => ({ id: `r${i}`, data: { [key]: v } }));
const sortedValues = (rows: GridRow<Rec>[], col: ColumnDef<Rec>): unknown[] =>
  sortRows(rows, [col], [{ colKey: col.key, direction: 'asc' }]).map((r) => r.data[col.key]);

describe('sorting follows the column locale', () => {
  it('sorts Swedish a-umlaut after z and German a-umlaut with a', () => {
    const rows = rowsOf('n', ['Zebra', 'Ärlig', 'Apa', 'Öl']);
    expect(sortedValues(rows, { key: 'n', title: 'N', locale: 'sv' })).toEqual(['Apa', 'Zebra', 'Ärlig', 'Öl']);
    expect(sortedValues(rows, { key: 'n', title: 'N', locale: 'de' })).toEqual(['Apa', 'Ärlig', 'Öl', 'Zebra']);
  });

  it('puts Turkish dotless i before i', () => {
    const rows = rowsOf('n', ['ilk', 'ışık', 'ikinci', 'zeki']);
    const out = sortedValues(rows, { key: 'n', title: 'N', locale: 'tr' }) as string[];
    expect(out.indexOf('ışık')).toBeLessThan(out.indexOf('ilk'));
  });

  it('follows the host when there is no locale', () => {
    const rows = rowsOf('n', ['b', 'ä', 'a', 'z']);
    const host = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    expect(sortedValues(rows, { key: 'n', title: 'N' })).toEqual(['b', 'ä', 'a', 'z'].sort(host.compare));
  });

  it('keeps ASCII order equal to the collator for every locale on the fast path', () => {
    const words = [
      'a', 'b', 'c', 'ch', 'cz', 'cs', 'd', 'dz', 'e', 'f', 'g', 'gy', 'h', 'i', 'j', 'k', 'l', 'll', 'lj', 'm',
      'n', 'ny', 'o', 'p', 'q', 'r', 'rr', 's', 'sz', 't', 'th', 'u', 'v', 'w', 'x', 'y', 'z', 'aa', 'ab', 'zz',
      'a b', 'a1', 'a10', 'a2', 'b2', 'ca', 'cb', 'cha', 'da', 'ha', 'ia', 'ja', 'za', 'ae', 'oe', 'ue', 'ss',
      'ij', 'i j', '1', '01', '10', '9',
    ];
    const values: string[] = [];
    for (const w of words) values.push(w, w.toUpperCase(), `x${w}`, `${w}x`, `a${w}b`);
    const unique = [...new Set(values)];
    const locales = [
      'en', 'en-GB', 'de', 'de-AT', 'fr', 'fr-CA', 'es', 'es-MX', 'it', 'pt', 'pt-BR', 'nl', 'ro', 'ca', 'ga',
      'is', 'sv', 'fi', 'pl', 'sl', 'vi', 'ja', 'zh', 'ko', 'ru', 'el', 'id', 'ms', 'sw', 'eu', 'gl', 'mt', 'af', 'lb',
      // Languages with their own order must give the collator's answer too, by taking the slow path
      'tr', 'da', 'nb', 'et', 'lt', 'lv', 'cs', 'sk', 'hu', 'hr', 'cy', 'sq', 'az', 'es-u-co-trad', 'de-u-co-phonebk',
    ];
    for (const locale of locales) {
      const col: ColumnDef<Rec> = { key: 'n', title: 'N', locale };
      const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
      const got = sortedValues(rowsOf('n', unique), col) as string[];
      for (let i = 1; i < got.length; i++) {
        expect(collator.compare(got[i - 1], got[i]), `${locale}: ${got[i - 1]} before ${got[i]}`).toBeLessThanOrEqual(0);
      }
    }
  });

  it('gives the collator order for text with punctuation under a locale', () => {
    const rows = rowsOf('n', ['a~', 'a', '~a', '_a', 'a-b', 'ab']);
    const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
    const got = sortedValues(rows, { key: 'n', title: 'N', locale: 'en' }) as string[];
    for (let i = 1; i < got.length; i++) expect(collator.compare(got[i - 1], got[i])).toBeLessThanOrEqual(0);
  });

  it('orders distinct values for a set filter by the grid locale', () => {
    const engine = new GridEngine<Rec>({
      columns: [{ key: 'n', title: 'N' }],
      rows: rowsOf('n', ['Zebra', 'Ärlig', 'Apa']).map((r) => r.data),
      locale: 'sv',
    });
    expect(engine.getDistinctValues('n')).toEqual(['Apa', 'Zebra', 'Ärlig']);
    engine.setFormat({ locale: 'de' });
    expect(engine.getDistinctValues('n')).toEqual(['Apa', 'Ärlig', 'Zebra']);
  });

  it('orders pivot columns by the column locale and in English without one', () => {
    const rows = rowsOf('k', ['Zebra', 'Ärlig', 'Apa']).map((r) => ({ ...r, data: { ...r.data, v: 1 } }));
    const pivot = {
      enabled: true,
      rowGroupColumns: [],
      pivotColumns: ['k'],
      valueColumns: [{ colKey: 'v', aggFunc: 'sum' as const }],
      showRowTotals: false,
      showGrandTotal: false,
    };
    const titles = (locale?: string) =>
      buildPivotTable(rows, [{ key: 'k', title: 'K', locale }, { key: 'v', title: 'V' }], pivot).columns.map((c) => c.title);
    expect(titles('sv')).toEqual(['Apa', 'Zebra', 'Ärlig']);
    expect(titles('de')).toEqual(['Apa', 'Ärlig', 'Zebra']);
    expect(titles(undefined)).toEqual(['Apa', 'Ärlig', 'Zebra']);
  });
});

describe('case folding follows the locale', () => {
  const rows = rowsOf('city', ['İstanbul', 'Ankara', 'ISPARTA']);
  const names = (out: GridRow<Rec>[]) => out.map((r) => r.data.city);

  it('matches a Turkish capital dotted I in quick search', () => {
    const tr: ColumnDef<Rec>[] = [{ key: 'city', title: 'City', locale: 'tr' }];
    expect(names(filterRows(rows, tr, [], null, 'istanbul'))).toEqual(['İstanbul']);
    expect(names(filterRows(rows, tr, [], null, 'ısparta'))).toEqual(['ISPARTA']);
    const none: ColumnDef<Rec>[] = [{ key: 'city', title: 'City' }];
    expect(names(filterRows(rows, none, [], null, 'istanbul'))).toEqual([]);
  });

  it('matches it in a text filter', () => {
    const tr: ColumnDef<Rec>[] = [{ key: 'city', title: 'City', locale: 'tr' }];
    const f = [{ colKey: 'city', operator: 'contains' as const, value: 'istanbul' }];
    expect(names(filterRows(rows, tr, f, null, ''))).toEqual(['İstanbul']);
    expect(names(filterRows(rows, [{ key: 'city', title: 'City' }], f, null, ''))).toEqual([]);
  });

  it('folds like toLowerCase for languages with no special casing', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'city', title: 'City', locale: 'de' }];
    expect(names(filterRows(rows, cols, [], null, 'isparta'))).toEqual(['ISPARTA']);
    for (const l of ['en', 'de', 'fr', 'es', 'sv', 'pl', 'ja']) {
      const s = 'İIıi ÄÖÜß ÉÈ Σ';
      expect(s.toLocaleLowerCase(l)).toBe(s.toLowerCase());
    }
  });
});
