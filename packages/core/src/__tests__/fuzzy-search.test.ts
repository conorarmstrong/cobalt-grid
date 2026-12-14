import { beforeAll, describe, expect, it, vi } from 'vitest';
import { filterRows } from '../filter-apply.js';
import { GridEngine } from '../grid-engine.js';
import { enterprisePart } from '../internal/lazy-parts.js';
import { fuzzyMatcher, defaultTypos } from '../fuzzy-search.js';
import { parseSearchTerms } from '../filter-match.js';
import type { ColumnDef, GridRow } from '../types.js';

type R = Record<string, unknown>;
const cols: ColumnDef<R>[] = [
  { key: 'name', title: 'Name' },
  { key: 'city', title: 'City' },
];
const rows: GridRow<R>[] = [
  { id: 1, data: { name: 'Alexander Hamilton', city: 'Dublin' } },
  { id: 2, data: { name: 'Beatrice Quinn', city: 'Galway' } },
  { id: 3, data: { name: 'Carlos Mendez', city: 'Cork' } },
  { id: 4, data: { name: 'Dara Walsh', city: 'Limerick' } },
];
const fuzzy = { mode: 'fuzzy' as const };
const ids = (q: string, search = fuzzy) => filterRows(rows, cols, { quickSearch: q }, { search }).map((r) => r.id);
const matcher = (q: string, typos?: number) => fuzzyMatcher(parseSearchTerms(q), typos);

beforeAll(async () => {
  await enterprisePart.load();
});

describe('fuzzy quick search', () => {
  it('scales the typos with the length of the word', () => {
    expect([1, 3, 4, 7, 8, 20].map(defaultTypos)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('finds a word with a wrong, missing or added letter', () => {
    expect(ids('alexandar')).toEqual([1]);
    expect(ids('alxander')).toEqual([1]);
    expect(ids('alexxander')).toEqual([1]);
    expect(ids('limerik')).toEqual([4]);
    expect(ids('galwya')).toEqual([2]);
  });

  it('still finds exact words and parts of words', () => {
    expect(ids('mendez')).toEqual([3]);
    expect(ids('ham')).toEqual([1]);
  });

  it('does not tolerate typos in short words, and exact search does not either', () => {
    expect(ids('cirk')).toEqual([3]);
    expect(ids('ccr')).toEqual([]);
    expect(ids('alexandar', { mode: 'exact' })).toEqual([]);
    expect(filterRows(rows, cols, { quickSearch: 'alexandar' })).toEqual([]);
  });

  it('honours typos, match and exclusions', () => {
    expect(ids('alexandar', { mode: 'fuzzy', typos: 0 })).toEqual([]);
    expect(ids('alxandr', { mode: 'fuzzy', typos: 2 })).toEqual([1]);
    expect(ids('alexandar quinn', { mode: 'fuzzy', match: 'any' })).toEqual([1, 2]);
    expect(ids('alexandar quinn')).toEqual([]);
    expect(ids('alexandar -dublin', { mode: 'fuzzy', exclude: true })).toEqual([]);
    expect(ids('galwya -dublin', { mode: 'fuzzy', exclude: true })).toEqual([2]);
  });

  it('does not run a word across two cells', () => {
    const m = matcher('hamiltondublin', 2);
    expect(m('alexander hamilton\u0001dublin\u0001')).toBe(false);
    expect(m('hamiltondublin\u0001')).toBe(true);
    expect(matcher('hamilton', 1)('xxhamiltin\u0001')).toBe(true);
  });

  it('takes a word of more than 30 letters only exactly', () => {
    const w = 'a'.repeat(31);
    expect(matcher(w, 2)('b' + w)).toBe(true);
    expect(matcher(w, 2)('a'.repeat(30) + 'b')).toBe(false);
  });

  it('is exact until its code has loaded, then filters again', async () => {
    vi.resetModules();
    const fresh = await import('../grid-engine.js');
    const lazy = await import('../internal/lazy-parts.js');
    const part = lazy.enterprisePart;
    await lazy.pipelinePart.load();
    expect(part.get()).toBeUndefined();
    const engine = new fresh.GridEngine<R>({ columns: cols, rows: rows.map((r) => r.data), searchOptions: fuzzy, getRowId: (d) => d.name as string });
    engine.setQuickSearch('alexandar');
    expect(engine.getState().visibleRows).toHaveLength(0);
    await part.load();
    await Promise.resolve();
    expect(engine.getState().visibleRows.map((r) => r.data.name)).toEqual(['Alexander Hamilton']);
  });

  it('changes with setFilterOptions', () => {
    const engine = new GridEngine<R>({ columns: cols, rows: rows.map((r) => r.data), getRowId: (d) => d.name as string });
    engine.setQuickSearch('galwya');
    expect(engine.getState().visibleRows).toHaveLength(0);
    engine.setFilterOptions({ searchOptions: fuzzy });
    expect(engine.getState().visibleRows.map((r) => r.data.city)).toEqual(['Galway']);
  });

  it('is fast on 100000 rows', () => {
    const words = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima'];
    const big: GridRow<R>[] = Array.from({ length: 100_000 }, (_, i) => ({
      id: i,
      data: { name: `${words[i % 12]} ${words[(i * 7) % 12]} ${i}`, city: `${words[(i * 5) % 12]}ville ${words[(i * 3) % 12]}` },
    }));
    const t0 = performance.now();
    const hits = filterRows(big, cols, { quickSearch: 'charlye' }, { search: fuzzy });
    const ms = performance.now() - t0;
    console.log(`fuzzy search over 100000 rows: ${ms.toFixed(0)} ms, ${hits.length} hits`);
    expect(hits.length).toBeGreaterThan(0);
    expect(ms).toBeLessThan(1500);
    // The worst case: no row holds the word, so every row is read to its end
    const t1 = performance.now();
    const none = filterRows(big, cols, { quickSearch: 'qxzvwkjhgf' }, { search: fuzzy });
    const worst = performance.now() - t1;
    console.log(`fuzzy search, no hit, over 100000 rows: ${worst.toFixed(0)} ms`);
    expect(none).toHaveLength(0);
    expect(worst).toBeLessThan(3000);
  });
});
