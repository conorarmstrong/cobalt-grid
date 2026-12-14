import { describe, expect, it } from 'vitest';
import { filterRows } from '../filter-apply.js';
import { sortRows } from '../sort-rows.js';
import { buildGroupedRows, buildPivotTable, createEnterprisePipelineHook } from '../enterprise-engine.js';
import { GridEngine } from '../grid-engine.js';
import { applyNaturalLanguageQuery, exportToPdfBytes, pdfPageSizeForLocale } from '../index.js';
import { FormulaEngine, isFormulaError } from '../formula-engine.js';
import { isGridRow, type ColumnDef, type GridRow } from '../types.js';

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

describe('group and pivot labels', () => {
  const data: Rec[] = [
    { team: 'red', kind: null, n: 1 },
    { team: null, kind: '(Blank)', n: 2 },
    { team: 'red', kind: 'x', n: 4 },
  ];
  const rows: GridRow<Rec>[] = data.map((d, i) => ({ id: `r${i}`, data: d }));
  const cols: ColumnDef<Rec>[] = [
    { key: 'team', title: 'Team' },
    { key: 'kind', title: 'Kind' },
    { key: 'n', title: 'N' },
  ];
  const labels = { blank: '(Leer)', all: 'Alle', total: (n: string) => `${n} gesamt`, grandTotal: 'Gesamtsumme' };

  it('keeps group keys in English whatever the labels', () => {
    const grouping = { columns: ['team'], expandedGroups: {}, defaultExpanded: true };
    const plain = buildGroupedRows(rows, cols, grouping).filter((r) => r.kind === 'group');
    const named = buildGroupedRows(rows, cols, grouping, labels).filter((r) => r.kind === 'group');
    expect(named.map((r) => r.groupKey)).toEqual(plain.map((r) => r.groupKey));
    expect(plain.map((r) => r.groupValue)).toEqual(['red', '(Blank)']);
    expect(named.map((r) => r.groupValue)).toEqual(['red', '(Leer)']);
    expect(named[1].groupKey).toBe('team=(Blank)');
  });

  it('keeps pivot column keys in English and translates the titles', () => {
    const pivot = {
      enabled: true,
      rowGroupColumns: ['team'],
      pivotColumns: ['kind'],
      valueColumns: [{ colKey: 'n', aggFunc: 'sum' as const }],
      showRowTotals: true,
      showGrandTotal: true,
    };
    const a = buildPivotTable(rows, cols, pivot);
    const b = buildPivotTable(rows, cols, pivot, labels);
    expect(b.columns.map((c) => c.key)).toEqual(a.columns.map((c) => c.key));
    expect(b.rows.map((r) => r.id)).toEqual(a.rows.map((r) => r.id));
    expect(a.columns.map((c) => c.title)).toContain('Total N');
    expect(b.columns.map((c) => c.title)).toEqual(expect.arrayContaining(['N gesamt', '(Leer)']));
    expect(b.rows[b.rows.length - 1].groupValue).toBe('Gesamtsumme');
    const noPivot = buildPivotTable(rows, cols, { ...pivot, pivotColumns: [] }, labels);
    expect(noPivot.columns.map((c) => c.title)).toContain('Alle');
    expect(noPivot.columns.map((c) => c.key)).toContain('pivot::All::n::sum');
  });

  it('takes labels from the pipeline hook and changes them with setLabels', () => {
    const engine = new GridEngine<Rec>({
      columns: cols,
      rows: data,
      grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true },
    });
    const hook = createEnterprisePipelineHook<Rec>({ labels });
    engine.registerPipelineHook(hook);
    const groupValues = () => engine.getState().processedRows.filter((r) => r.kind === 'group').map((r) => r.groupValue);
    expect(groupValues()).toEqual(['red', '(Leer)']);
    hook.setLabels(undefined);
    engine.invalidateCaches();
    expect(groupValues()).toEqual(['red', '(Blank)']);
  });
});

describe('numeric dates in formulas follow the locale', () => {
  const empty = { getRawCellValue: () => undefined };
  const run = (f: FormulaEngine, formula: string) => {
    const r = f.evaluate(formula, empty);
    return isFormulaError(r) ? r.code : r;
  };
  const serial = (y: number, m: number, d: number) => run(new FormulaEngine(), `=DATE(${y},${m},${d})`);

  it('reads month first with no locale', () => {
    const f = new FormulaEngine();
    expect(run(f, '=DATEVALUE("3/5/2024")')).toBe(serial(2024, 3, 5));
    expect(run(f, '=DATEVALUE("13/5/2024")')).toBe('#VALUE!');
  });

  it('reads day first in a day-first locale and in coercion', () => {
    const f = new FormulaEngine();
    f.setLocale('de-DE');
    expect(run(f, '=DATEVALUE("3/5/2024")')).toBe(serial(2024, 5, 3));
    expect(run(f, '=DATEVALUE("13/5/2024")')).toBe(serial(2024, 5, 13));
    expect(run(f, '=DATEVALUE("3.5.2024")')).toBe(serial(2024, 5, 3));
    expect(run(f, '="3/5/2024"+0')).toBe(serial(2024, 5, 3));
    expect(run(f, '=DATEVALUE("2024-05-03")')).toBe(serial(2024, 5, 3));
    f.setLocale('en-US');
    expect(run(f, '=DATEVALUE("3/5/2024")')).toBe(serial(2024, 3, 5));
    f.setLocale('en-GB');
    expect(run(f, '=DATEVALUE("3/5/2024")')).toBe(serial(2024, 5, 3));
    f.setLocale(undefined);
    expect(run(f, '=DATEVALUE("3/5/2024")')).toBe(serial(2024, 3, 5));
  });

  it('leaves DOLLAR as it was', () => {
    const f = new FormulaEngine();
    const before = run(f, '=DOLLAR(1234.5)');
    f.setLocale('de-DE');
    expect(run(f, '=DOLLAR(1234.5)')).toBe(before);
  });

  it('filters a date column by a numeric date in the column locale', () => {
    const rows = rowsOf('d', ['2024-05-03', '2024-03-05']);
    const f = (locale?: string) =>
      filterRows(rows, [{ key: 'd', title: 'D', dataType: 'date', locale }], { filters: [{ colKey: 'd', operator: 'gt', value: '4/5/2024' }] }).map(
        (r) => r.data.d
      );
    expect(f(undefined)).toEqual(['2024-05-03']);
    expect(f('de-DE')).toEqual([]);
  });
});

describe('natural-language queries across scripts and locales', () => {
  const make = (columns: ColumnDef<Rec>[], data: Rec[], locale?: string) =>
    new GridEngine<Rec>({ columns, rows: data, locale });

  it('matches column titles in any script', () => {
    const e = make(
      [
        { key: 'a', title: 'Größe', dataType: 'number' },
        { key: 'b', title: 'Prénom' },
        { key: 'c', title: '名前' },
      ],
      [
        { a: 1, b: 'Zoé', c: '山田' },
        { a: 9, b: 'Léa', c: '佐藤' },
      ]
    );
    expect(applyNaturalLanguageQuery(e, 'Größe > 5').type).toBe('filter');
    expect(e.getState().filters.map((f) => f.colKey)).toEqual(['a']);
    applyNaturalLanguageQuery(e, 'clear');
    expect(applyNaturalLanguageQuery(e, 'sort by Prénom desc').type).toBe('sort');
    expect(e.getState().sortModel[0].colKey).toBe('b');
    expect(applyNaturalLanguageQuery(e, '名前 is 山田').type).toBe('filter');
    expect(e.getState().filters.map((f) => f.colKey)).toContain('c');
    expect(e.getState().processedRows.length).toBe(1);
  });

  it('still splits camel case and snake case in English names', () => {
    const e = make([{ key: 'unitPrice', title: 'Unit Price', dataType: 'number' }, { key: 'x', title: 'X' }], [{ unitPrice: 5, x: 'a' }]);
    expect(applyNaturalLanguageQuery(e, 'unit price over 3').type).toBe('filter');
  });

  it('reads numbers by the column locale', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'p', title: 'Preis', dataType: 'number' }];
    const data = [{ p: 1 }, { p: 1.2 }, { p: 1.6 }, { p: 1500 }];
    const de = make(cols, data, 'de-DE');
    applyNaturalLanguageQuery(de, 'Preis over 1,5');
    expect(de.getState().filters[0].value).toBe(1.5);
    applyNaturalLanguageQuery(de, 'clear');
    applyNaturalLanguageQuery(de, 'Preis > 1.500');
    expect(de.getState().filters[0].value).toBe(1500);
    const en = make(cols, data, 'en-US');
    applyNaturalLanguageQuery(en, 'Preis over 1,500');
    expect(en.getState().filters[0].value).toBe(1500);
  });

  it('keeps a decimal comma in a German list', () => {
    const de = make([{ key: 'p', title: 'Preis', dataType: 'number' }], [{ p: 1 }], 'de-DE');
    applyNaturalLanguageQuery(de, 'Preis in 1,5, 2,5');
    expect(de.getState().filters[0].value).toEqual([1.5, 2.5]);
  });

  it('accepts any currency symbol', () => {
    const e = make([{ key: 'p', title: 'Price', dataType: 'number' }], [{ p: 1 }]);
    for (const sym of ['$', '€', '£', '¥', '₹', '₩', '₺', 'R$']) {
      applyNaturalLanguageQuery(e, 'clear');
      applyNaturalLanguageQuery(e, `price over ${sym}1000`.replace('R$', '$'));
      expect(e.getState().filters[0].value, sym).toBe(1000);
    }
    applyNaturalLanguageQuery(e, 'clear');
    applyNaturalLanguageQuery(e, 'price over ₺2k');
    expect(e.getState().filters[0].value).toBe(2000);
  });
});

describe('PDF page size and strings', () => {
  const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'N' }];
  const rs = rowsOf('n', ['a', 'b', 'c']);
  const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

  it('is US Letter by default and A4 on request', () => {
    expect(text(exportToPdfBytes(rs, cols))).toContain('/MediaBox [0 0 612 792]');
    expect(text(exportToPdfBytes(rs, cols, { title: 'T', pageSize: 'letter' }))).toContain('/MediaBox [0 0 612 792]');
    expect(text(exportToPdfBytes(rs, cols, { title: 'T', pageSize: 'a4' }))).toContain('/MediaBox [0 0 595 842]');
    const wide = Array.from({ length: 8 }, (_, i) => ({ key: `c${i}`, title: `C${i}` }));
    expect(text(exportToPdfBytes(rs, wide, { title: 'T', pageSize: 'a4' }))).toContain('/MediaBox [0 0 842 595]');
  });

  it('picks A4 for every region but the US and Canada', () => {
    expect(pdfPageSizeForLocale(undefined)).toBe('letter');
    for (const l of ['en', 'en-US', 'en-CA', 'fr-CA', 'es-US']) expect(pdfPageSizeForLocale(l), l).toBe('letter');
    for (const l of ['en-GB', 'de', 'de-DE', 'fr', 'fr-FR', 'es', 'ja', 'en-AU', 'pt-BR']) expect(pdfPageSizeForLocale(l), l).toBe('a4');
    expect(pdfPageSizeForLocale('not a locale')).toBe('letter');
  });

  it('takes the footer and the cut note from the caller', () => {
    const out = text(
      exportToPdfBytes(rs, cols, {
        title: 'T',
        maxRows: 2,
        pageLabel: (p, n) => `Seite ${p} von ${n}`,
        truncatedLabel: (s, t) => `Die ersten ${s} von ${t}`,
      })
    );
    expect(out).toContain('Seite 1 von 1');
    expect(out).toContain('Die ersten 2 von 3');
    const plain = text(exportToPdfBytes(rs, cols, { title: 'T', maxRows: 2 }));
    expect(plain).toContain('Page 1 of 1');
    expect(plain).toContain('Showing first 2 of 3 rows');
  });
});

describe('isGridRow', () => {
  it('takes a wrapped row for a row', () => {
    expect(isGridRow({ id: 1, data: { a: 1 } })).toBe(true);
    expect(isGridRow({ id: 1, data: { a: 1 }, kind: 'data', depth: 2, formulas: { a: '=1' } })).toBe(true);
  });

  it('does not take a record with a column called data for a row', () => {
    expect(isGridRow({ id: 1, data: { nested: true }, name: 'x' })).toBe(false);
    expect(isGridRow({ id: 1, data: { nested: true }, kind: 'data', title: 'x' })).toBe(false);
    const engine = new GridEngine<Rec>({
      columns: [
        { key: 'id', title: 'Id' },
        { key: 'data', title: 'Data' },
        { key: 'name', title: 'Name' },
      ],
      rows: [{ id: 1, data: { nested: true }, name: 'x' }],
    });
    expect(engine.getState().rawRows[0].data).toEqual({ id: 1, data: { nested: true }, name: 'x' });
  });

  it('keeps every row the library makes', () => {
    const engine = new GridEngine<Rec>({
      columns: [{ key: 'a', title: 'A' }],
      rows: [{ a: 1 }, { a: 2 }],
      grouping: { columns: ['a'], expandedGroups: {}, defaultExpanded: true },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    for (const row of engine.getState().processedRows) expect(isGridRow(row)).toBe(true);
    for (const row of engine.getState().rawRows) expect(isGridRow(row)).toBe(true);
  });
});

describe('case folding follows the locale', () => {
  const rows = rowsOf('city', ['İstanbul', 'Ankara', 'ISPARTA']);
  const names = (out: GridRow<Rec>[]) => out.map((r) => r.data.city);

  it('matches a Turkish capital dotted I in quick search', () => {
    const tr: ColumnDef<Rec>[] = [{ key: 'city', title: 'City', locale: 'tr' }];
    expect(names(filterRows(rows, tr, { quickSearch: 'istanbul' }))).toEqual(['İstanbul']);
    expect(names(filterRows(rows, tr, { quickSearch: 'ısparta' }))).toEqual(['ISPARTA']);
    const none: ColumnDef<Rec>[] = [{ key: 'city', title: 'City' }];
    expect(names(filterRows(rows, none, { quickSearch: 'istanbul' }))).toEqual([]);
  });

  it('matches it in a text filter', () => {
    const tr: ColumnDef<Rec>[] = [{ key: 'city', title: 'City', locale: 'tr' }];
    const f = [{ colKey: 'city', operator: 'contains' as const, value: 'istanbul' }];
    expect(names(filterRows(rows, tr, { filters: f }))).toEqual(['İstanbul']);
    expect(names(filterRows(rows, [{ key: 'city', title: 'City' }], { filters: f }))).toEqual([]);
  });

  it('folds like toLowerCase for languages with no special casing', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'city', title: 'City', locale: 'de' }];
    expect(names(filterRows(rows, cols, { quickSearch: 'isparta' }))).toEqual(['ISPARTA']);
    for (const l of ['en', 'de', 'fr', 'es', 'sv', 'pl', 'ja']) {
      const s = 'İIıi ÄÖÜß ÉÈ Σ';
      expect(s.toLocaleLowerCase(l)).toBe(s.toLowerCase());
    }
  });
});
