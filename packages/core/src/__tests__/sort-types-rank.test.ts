import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createEnterprisePipelineHook } from '../enterprise-engine.js';
import { sortRows } from '../data-pipeline.js';
import { resolveSortType } from '../internal/sort-types.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = { name: string; note?: string };
const hooked = <E extends GridEngine<Rec>>(e: E): E => (e.registerPipelineHook(createEnterprisePipelineHook<Rec>()), e);
const mk = (names: string[]) => names.map((name, i) => ({ id: i, data: { name }, kind: 'data' }) as unknown as GridRow<Rec>);
const col = (extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec>[] => [{ key: 'name', title: 'Name', ...extra }];
const order = (names: string[], extra: Partial<ColumnDef<Rec>>, direction: 'asc' | 'desc' = 'asc', types?: Record<string, (a: unknown, b: unknown) => number>) =>
  sortRows(mk(names), col(extra), [{ colKey: 'name', direction }], (n) => resolveSortType(n, types)).map((r) => r.data.name);

describe('sortType', () => {
  it('caseInsensitive ignores case and numbers sort as text', () => {
    expect(order(['b', 'A', 'a10', 'a2', 'C'], { sortType: 'caseInsensitive' })).toEqual(['A', 'a10', 'a2', 'b', 'C']);
  });

  it('alphanumeric compares digit runs as numbers', () => {
    expect(order(['v10', 'v2', 'V1', 'v2b', 'v2a'], { sortType: 'alphanumeric' })).toEqual(['V1', 'v2', 'v2a', 'v2b', 'v10']);
    expect(order(['v10', 'v2'], { sortType: 'alphanumeric' }, 'desc')).toEqual(['v10', 'v2']);
  });

  it('natural is the default order', () => {
    expect(order(['a10', 'a2'], { sortType: 'natural' })).toEqual(['a2', 'a10']);
  });

  it('runs a registered name, and comparator wins over it', () => {
    const byLength = (a: unknown, b: unknown) => String(a).length - String(b).length;
    expect(order(['ccc', 'a', 'bb'], { sortType: 'len' }, 'asc', { len: byLength })).toEqual(['a', 'bb', 'ccc']);
    expect(order(['ccc', 'a', 'bb'], { sortType: 'len', comparator: () => 0 }, 'asc', { len: byLength })).toEqual(['ccc', 'a', 'bb']);
  });

  it('an unknown name sorts as natural, and blanks stay last', () => {
    expect(order(['a10', '', 'a2'], { sortType: 'nope' })).toEqual(['a2', 'a10', '']);
    expect(order(['b', '', 'a'], { sortType: 'caseInsensitive' })).toEqual(['a', 'b', '']);
  });

  it('does not read inherited names', () => {
    expect(order(['b', 'a'], { sortType: 'toString' }, 'asc', {})).toEqual(['a', 'b']);
  });
});

describe('postSort', () => {
  const rows = mk(['b', 'total', 'a']);
  const make = (postSort?: (r: GridRow<Rec>[]) => GridRow<Rec>[]) =>
    hooked(new GridEngine<Rec>({ rows, columns: col(), postSort }));
  const names = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.data.name);

  it('reorders after the sort, with and without a sort', () => {
    const last = (r: GridRow<Rec>[]) => [...r.filter((x) => x.data.name !== 'total'), ...r.filter((x) => x.data.name === 'total')];
    const e = make(last);
    expect(names(e)).toEqual(['b', 'a', 'total']);
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(names(e)).toEqual(['a', 'b', 'total']);
  });

  it('can be set and cleared later', () => {
    const e = make();
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(names(e)).toEqual(['a', 'b', 'total']);
    e.setSortOptions({ postSort: (r) => [...r].reverse() });
    expect(names(e)).toEqual(['total', 'b', 'a']);
    e.setSortOptions({});
    expect(names(e)).toEqual(['a', 'b', 'total']);
  });

  it('ignores a result that is not an array', () => {
    const e = make((() => undefined) as never);
    expect(names(e)).toEqual(['b', 'total', 'a']);
  });

  it('takes sortTypes from the options', () => {
    const e = hooked(
      new GridEngine<Rec>({
        rows: mk(['ccc', 'a', 'bb']),
        columns: col({ sortType: 'len' }),
        sortTypes: { len: (a, b) => String(a).length - String(b).length },
      })
    );
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(names(e)).toEqual(['a', 'bb', 'ccc']);
  });

  it('the engine finds built-in types through the enterprise hook', () => {
    const e = new GridEngine<Rec>({ rows: mk(['b', 'A', 'a10', 'a2']), columns: col({ sortType: 'caseInsensitive' }) });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(names(e)).toEqual(['A', 'a10', 'a2', 'b']);
  });
});

describe('quick search ranking', () => {
  const data = [
    { id: 0, data: { name: 'Big cat house', note: '' }, kind: 'data' },
    { id: 1, data: { name: 'cat', note: '' }, kind: 'data' },
    { id: 2, data: { name: 'Category', note: '' }, kind: 'data' },
    { id: 3, data: { name: 'Bobcat', note: 'cat' }, kind: 'data' },
    { id: 4, data: { name: 'Cathy', note: 'cat' }, kind: 'data' },
  ] as unknown as GridRow<Rec>[];
  const columns: ColumnDef<Rec>[] = [
    { key: 'name', title: 'Name' },
    { key: 'note', title: 'Note' },
  ];
  const run = (rank: boolean | undefined, q = 'cat') => {
    const e = new GridEngine<Rec>({ rows: data, columns, searchOptions: rank === undefined ? undefined : { rank } });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    e.setQuickSearch(q);
    return e.getState().visibleRows.map((r) => r.id);
  };

  it('is off by default', () => {
    expect(run(undefined)).toEqual([0, 1, 2, 3, 4]);
    expect(run(false)).toEqual([0, 1, 2, 3, 4]);
  });

  it('puts exact before prefix before contains, then more matching columns', () => {
    // Bobcat and Cathy also match the note, so two cells beat the one cell of "cat"
    expect(run(true)).toEqual([3, 4, 1, 2, 0]);
  });

  it('sums over words and leaves an empty search alone', () => {
    expect(run(true, '')).toEqual([0, 1, 2, 3, 4]);
    expect(run(true, 'big house')).toEqual([0]);
  });

  it('the column sort breaks ties', () => {
    const e = new GridEngine<Rec>({ rows: data, columns, searchOptions: { rank: true } });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    e.setQuickSearch('cat');
    e.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    // 3 and 4 tie on score and cells; name desc puts Cathy before Bobcat
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual([4, 3, 1, 2, 0]);
  });
});

describe('alphanumeric ranks', () => {
  it('give the same order as comparing pairs, with ties, blanks, both directions and nulls placements', () => {
    const parts = ['a', 'A', 'b', 'v', '01', '1', '2', '10', 'x', '-', ' '];
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const names = Array.from({ length: 400 }, () => (rnd() < 0.05 ? '' : Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => parts[Math.floor(rnd() * parts.length)]).join('')));
    const pair = resolveSortType('alphanumeric', undefined)!;
    for (const direction of ['asc', 'desc'] as const) {
      for (const nullsPosition of ['first', 'last'] as const) {
        const model = [{ colKey: 'name', direction, nullsPosition }];
        const ranked = sortRows(mk(names), col({ sortType: 'alphanumeric' }), model, (n) => resolveSortType(n, undefined)).map((r) => r.id);
        const paired = sortRows(mk(names), col({ comparator: (a, b) => pair(a, b, null as never, null as never) }), model).map((r) => r.id);
        expect(ranked).toEqual(paired);
      }
    }
  });
});
