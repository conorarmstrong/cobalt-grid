import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { DEFAULT_SORT_CYCLE, nextInSortCycle, resolveColumn, resolveColumns, resolveSortCycle } from '../column-defaults.js';
import { fitWidths } from '../column-fit.js';
import { columnsInGroup, groupBands, groupDepth, groupPath } from '../column-groups.js';
import type { ColumnDef } from '../types.js';

type Rec = Record<string, unknown>;
const col = (key: string, extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec> => ({ key, title: key, ...extra });

describe('defaultColumn and columnTypes', () => {
  it('merges default, then types in order, under the column itself', () => {
    const c = { key: 'a', title: 'A', type: ['money', 'wide'], width: 90 } as ColumnDef<Rec>;
    const out = resolveColumn(c, { sortable: false, width: 10 }, { money: { dataType: 'currency', width: 20 }, wide: { width: 300, minWidth: 5 } });
    expect(out).toMatchObject({ key: 'a', sortable: false, dataType: 'currency', minWidth: 5, width: 90 });
  });

  it('lets a later type win over an earlier one', () => {
    const out = resolveColumn({ key: 'a', title: 'A', type: ['x', 'y'] }, undefined, { x: { width: 1 }, y: { width: 2 } });
    expect(out.width).toBe(2);
  });

  it('ignores an undefined own setting and an unknown type', () => {
    const out = resolveColumn({ key: 'a', title: 'A', type: 'nope', width: undefined }, { width: 70 }, {});
    expect(out.width).toBe(70);
  });

  it('keeps identity when nothing changes', () => {
    const a = col('a');
    const list = [a, col('b', { width: 5 })];
    expect(resolveColumns(list)).toBe(list);
    expect(resolveColumns(list, { width: 5 })[0]).not.toBe(a);
    const same = [col('b', { width: 5 })];
    expect(resolveColumns(same, { width: 5 })).toBe(same);
  });

  it('does not read a type name from the prototype', () => {
    const out = resolveColumn({ key: 'a', title: 'A', type: 'constructor' }, undefined, {});
    expect(out.width).toBeUndefined();
  });
});

describe('sort cycle', () => {
  it('defaults to asc, desc, off', () => {
    expect(resolveSortCycle(undefined)).toBe(DEFAULT_SORT_CYCLE);
    expect(nextInSortCycle(DEFAULT_SORT_CYCLE, null)).toBe('asc');
    expect(nextInSortCycle(DEFAULT_SORT_CYCLE, 'asc')).toBe('desc');
    expect(nextInSortCycle(DEFAULT_SORT_CYCLE, 'desc')).toBe(null);
  });

  it('cleans a cycle and prefers the column over the grid', () => {
    expect(resolveSortCycle({ sortCycle: ['desc', 'desc', 'x' as never, null] })).toEqual(['desc', null]);
    expect(resolveSortCycle({ sortCycle: [] }, ['desc'])).toEqual(['desc']);
    expect(resolveSortCycle({ sortCycle: ['asc'] }, ['desc'])).toEqual(['asc']);
  });

  it('goes through desc, asc, off on header clicks', () => {
    const e = new GridEngine<Rec>({ columns: [col('n')], rows: [{ n: 2 }, { n: 1 }], sortCycle: ['desc', 'asc', null] });
    const dirs: Array<string | undefined> = [];
    for (let i = 0; i < 4; i++) {
      e.toggleSort('n');
      dirs.push(e.getState().sortModel[0]?.direction);
    }
    expect(dirs).toEqual(['desc', 'asc', undefined, 'desc']);
  });

  it('stays on the last direction when the cycle has no off step', () => {
    const e = new GridEngine<Rec>({ columns: [col('n', { sortCycle: ['asc', 'desc'] })], rows: [{ n: 2 }] });
    const dirs: Array<string | undefined> = [];
    for (let i = 0; i < 3; i++) {
      e.toggleSort('n');
      dirs.push(e.getState().sortModel[0]?.direction);
    }
    expect(dirs).toEqual(['asc', 'desc', 'asc']);
  });

  it('applies setSortCycle and multi-sort', () => {
    const e = new GridEngine<Rec>({ columns: [col('a'), col('b')], rows: [{ a: 1, b: 2 }] });
    e.setSortCycle(['desc', null]);
    e.toggleSort('a');
    e.toggleSort('b', true);
    expect(e.getState().sortModel.map((s) => s.direction)).toEqual(['desc', 'desc']);
    e.toggleSort('a', true);
    expect(e.getState().sortModel.map((s) => s.colKey)).toEqual(['b']);
  });
});

describe('fit columns', () => {
  it('scales to a target and respects limits', () => {
    expect(fitWidths([{ width: 100, min: 10, max: 1000 }, { width: 100, min: 10, max: 1000 }], 400)).toEqual([200, 200]);
    expect(fitWidths([{ width: 100, min: 10, max: 120 }, { width: 100, min: 10, max: 1000 }], 400)).toEqual([120, 280]);
    expect(fitWidths([{ width: 100, min: 150, max: 1000 }, { width: 100, min: 10, max: 1000 }], 200)).toEqual([150, 50]);
    const odd = fitWidths([{ width: 100, min: 1, max: 999 }, { width: 100, min: 1, max: 999 }, { width: 100, min: 1, max: 999 }], 100);
    expect(odd.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('fills the viewport in width mode, and leaves user-sized and fixed columns', () => {
    const e = new GridEngine<Rec>({
      columns: [col('a', { width: 100 }), col('b', { width: 100 }), col('c', { width: 100, resizable: false })],
      fitColumns: 'width',
    });
    e.setViewportWidth(700);
    const w = e.getState().resolvedWidths;
    expect(w.c).toBe(100);
    expect(w.a + w.b).toBe(600);
    e.setColumnWidth('a', 200);
    const w2 = e.getState().resolvedWidths;
    expect(w2.a).toBe(200);
    expect(w2.b).toBe(400);
    expect(w2.c).toBe(100);
    e.setFitColumns(undefined);
    expect(e.getState().resolvedWidths.b).toBe(100);
  });

  it('does nothing in width mode when flex fills the space', () => {
    const e = new GridEngine<Rec>({ columns: [col('a', { width: 100 }), col('b', { flex: 1 })], fitColumns: 'width' });
    e.setViewportWidth(500);
    expect(e.getState().resolvedWidths).toEqual({ a: 100, b: 400 });
  });

  it('fits once on request without marking columns as user-sized', () => {
    const e = new GridEngine<Rec>({ columns: [col('a', { width: 100 }), col('b', { width: 100 })] });
    e.setViewportWidth(500);
    e.fitColumnsToWidth();
    expect(e.getState().resolvedWidths).toEqual({ a: 250, b: 250 });
    expect(e.isColumnSizedByUser('a')).toBe(false);
  });

  it('setFittedWidth does not override a user size', () => {
    const e = new GridEngine<Rec>({ columns: [col('a', { width: 100 }), col('b', { width: 100 })] });
    e.setColumnWidth('a', 300);
    e.setFittedWidth('a', 120);
    e.setFittedWidth('b', 120);
    expect(e.getState().resolvedWidths).toEqual({ a: 300, b: 120 });
  });
});

describe('group paths', () => {
  it('reads a string or an array', () => {
    expect(groupPath({ groupHeader: 'A' })).toEqual(['A']);
    expect(groupPath({ groupHeader: ['A', 'B'] })).toEqual(['A', 'B']);
    expect(groupPath({ groupHeader: '' })).toEqual([]);
    expect(groupPath({})).toEqual([]);
    expect(groupDepth([{ groupHeader: 'A' }, { groupHeader: ['A', 'B', 'C'] }, {}])).toBe(3);
  });

  it('builds a run per level and splits when the parent differs', () => {
    const cols = [
      { groupHeader: ['Sales', 'Q1'] },
      { groupHeader: ['Sales', 'Q1'] },
      { groupHeader: ['Sales', 'Q2'] },
      { groupHeader: ['Cost', 'Q1'] },
      { groupHeader: 'Plain' },
      {},
    ];
    expect(groupBands(cols, 0).map((b) => [b.name, b.span])).toEqual([['Sales', 3], ['Cost', 1], ['Plain', 1], ['', 1]]);
    expect(groupBands(cols, 1).map((b) => [b.name, b.span])).toEqual([['Q1', 2], ['Q2', 1], ['Q1', 1], ['', 1], ['', 1]]);
  });

  it('does not join groups across zones, and joins matching empty cells', () => {
    const cols = [{ groupHeader: 'A' }, { groupHeader: 'A' }, {}, {}];
    expect(groupBands(cols, 0, (i) => (i === 0 ? 0 : 1)).map((b) => [b.name, b.span])).toEqual([['A', 1], ['A', 1], ['', 2]]);
  });

  it('finds the columns under a group, hidden ones too', () => {
    const all = [
      { key: 'a', groupHeader: ['X', 'Y'] },
      { key: 'b', groupHeader: ['X', 'Z'] },
      { key: 'c', groupHeader: 'X' },
    ];
    expect(columnsInGroup(all, 'X', 0)).toEqual(['a', 'b', 'c']);
    expect(columnsInGroup(all, `X\u0001Y`, 1)).toEqual(['a']);
  });
});
