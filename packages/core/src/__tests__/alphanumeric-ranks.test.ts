import { describe, expect, it } from 'vitest';
import { sortRows } from '../data-pipeline.js';
import { resolveSortType } from '../internal/sort-types.js';
import type { LazyPart } from '../internal/lazy-parts.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = { name: unknown };
const mk = (names: unknown[]) => names.map((name, i) => ({ id: i, data: { name }, kind: 'data' }) as unknown as GridRow<Rec>);
const col = (extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec>[] => [{ key: 'name', title: 'Name', ...extra }];
const lookup = (n: string) => resolveSortType<Rec>(n, undefined);
const part = (resolveSortType('alphanumeric', undefined) as unknown as { rankPart: LazyPart<unknown> }).rankPart;
const pair = resolveSortType('alphanumeric', undefined)!;
const ids = (names: unknown[], model: Parameters<typeof sortRows>[2]) =>
  sortRows(mk(names), col({ sortType: 'alphanumeric' }), model, lookup).map((r) => r.id);
const viaPairs = (names: unknown[], model: Parameters<typeof sortRows>[2]) =>
  sortRows(mk(names), col({ comparator: (a, b) => pair(a, b, null as never, null as never) }), model).map((r) => r.id);

const alphabet = ['a', 'A', 'b', 'Z', 'v', '0', '00', '01', '1', '2', '10', '007', '9', 'x', '-', ' ', '.', 'é', 'É', 'ß', 'İ', 'ñ', '日', '本', '😀', '٣', '9'.repeat(400)];
const random = (seed: number, count: number): unknown[] => {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  return Array.from({ length: count }, () => {
    const r = rnd();
    if (r < 0.04) return '';
    if (r < 0.08) return null;
    if (r < 0.1) return undefined;
    if (r < 0.14) return Math.floor(rnd() * 200) - 50;
    if (r < 0.16) return NaN;
    if (r < 0.18) return new Date(Math.floor(rnd() * 1e12));
    if (r < 0.2) return new Date(NaN);
    if (r < 0.22) return rnd() < 0.5;
    return Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
  });
};

describe('alphanumeric ranks part', () => {
  it('the first sort compares pairs and asks for the part, later sorts match it exactly', async () => {
    expect(part.status()).toBe('idle');
    const names = ['v10', 'v2', 'V1', 'v2b', 'v2a'];
    const model = [{ colKey: 'name', direction: 'asc' as const }];
    expect(ids(names, model)).toEqual(viaPairs(names, model));
    await part.load();
    expect(part.status()).toBe('ready');
    expect(ids(names, model)).toEqual(viaPairs(names, model));
  });

  it('gives the same order as comparing pairs on random values, both directions and null placements', async () => {
    await part.load();
    for (let seed = 1; seed <= 25; seed++) {
      const names = random(seed, 300);
      for (const direction of ['asc', 'desc'] as const) {
        for (const nullsPosition of ['first', 'last'] as const) {
          const model = [{ colKey: 'name', direction, nullsPosition }];
          expect(ids(names, model)).toEqual(viaPairs(names, model));
        }
      }
    }
  });

  it('keeps ties in input order and sorts leading zeros as equal numbers', async () => {
    await part.load();
    expect(ids(['a01', 'a1', 'a001', 'A1'], [{ colKey: 'name', direction: 'asc' }])).toEqual([0, 1, 2, 3]);
  });

  it('is not used when the column has its own comparator', async () => {
    await part.load();
    const out = sortRows(mk(['b', 'a']), col({ sortType: 'alphanumeric', comparator: () => 0 }), [{ colKey: 'name', direction: 'asc' }], lookup);
    expect(out.map((r) => r.id)).toEqual([0, 1]);
  });
});
