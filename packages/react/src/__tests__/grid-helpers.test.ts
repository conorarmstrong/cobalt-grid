import { percentBoxText, percentFilterValue } from '../components/grid/percent.js';
import { describe, expect, it } from 'vitest';
import { GridEngine, type CellRange, type ColumnDef } from '@cobalt-grid/core';
import {
  ROW_DRAG_WIDTH,
  ROW_SELECT_WIDTH,
  computeCenterColumnRange,
  computeColumnLayout,
  isNumericColumn,
  normalizeRect,
  parseRowRangeKey,
  resolveFilterType,
  rowRangeKey,
  type ColumnLayout,
} from '../components/grid/layout.js';
import { parseFloatingFilter } from '../components/grid/Header.js';

type Rec = Record<string, unknown>;
const col = (key: string, extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec> => ({ key, title: key, ...extra });

function layoutFor(
  cols: ColumnDef<Rec>[],
  opts: { drag?: boolean; select?: boolean; viewport?: number; defaultWidth?: number } = {}
): ColumnLayout<Rec> {
  const engine = new GridEngine<Rec>({ columns: cols, rows: [] });
  if (opts.viewport) engine.setViewportWidth(opts.viewport);
  return computeColumnLayout(engine.getState(), opts.defaultWidth ?? 150, Boolean(opts.drag), Boolean(opts.select));
}

describe('computeColumnLayout', () => {
  const cols = [
    col('a', { width: 100, pinned: 'left' }),
    col('b', { width: 120 }),
    col('c', { width: 80 }),
    col('d', { width: 60, pinned: 'right' }),
    col('e', { width: 40, pinned: 'right' }),
  ];

  it('splits columns into left, center and right zones with widths', () => {
    const l = layoutFor(cols);
    expect(l.columns.map((c) => c.key)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(l.widths).toEqual([100, 120, 80, 60, 40]);
    expect(l.pins).toEqual(['left', null, null, 'right', 'right']);
    expect(l.leftCount).toBe(1);
    expect(l.centerEnd).toBe(3);
    expect(l.leftWidth).toBe(100);
    expect(l.centerWidth).toBe(200);
    expect(l.rightWidth).toBe(100);
    expect(l.totalWidth).toBe(400);
  });

  it('computes sticky offsets and center offsets', () => {
    const l = layoutFor(cols);
    expect(l.stickyLeft[0]).toBe(0);
    expect(l.centerOffsets[1]).toBe(0);
    expect(l.centerOffsets[2]).toBe(120);
    // right zone: the last column sits at right 0, the one before it is offset by its width
    expect(l.stickyRight[4]).toBe(0);
    expect(l.stickyRight[3]).toBe(40);
  });

  it('adds leading utility widths for row drag and row select', () => {
    expect(layoutFor(cols, { select: true }).leading).toBe(ROW_SELECT_WIDTH);
    expect(layoutFor(cols, { drag: true }).leading).toBe(ROW_DRAG_WIDTH);
    const both = layoutFor(cols, { drag: true, select: true });
    expect(both.leading).toBe(ROW_DRAG_WIDTH + ROW_SELECT_WIDTH);
    expect(both.hasRowDrag).toBe(true);
    expect(both.hasRowSelect).toBe(true);
    expect(both.stickyLeft[0]).toBe(both.leading);
    expect(both.totalWidth).toBe(400 + both.leading);
  });

  it('two pinned-left columns stack their sticky offsets', () => {
    const l = layoutFor([col('a', { width: 50, pinned: 'left' }), col('b', { width: 70, pinned: 'left' }), col('c', { width: 30 })], { select: true });
    expect(l.leftCount).toBe(2);
    expect(l.stickyLeft).toEqual([ROW_SELECT_WIDTH, ROW_SELECT_WIDTH + 50, 0]);
  });

  it('with no pins every column is center and centerEnd equals the count', () => {
    const l = layoutFor([col('a'), col('b')]);
    expect(l.leftCount).toBe(0);
    expect(l.centerEnd).toBe(2);
    expect(l.widths).toEqual([150, 150]);
    expect(l.centerOffsets).toEqual([0, 150]);
    expect(l.rightWidth).toBe(0);
  });

  it('uses flex-resolved widths and falls back to column width then default', () => {
    const l = layoutFor([col('a', { flex: 1 }), col('b', { width: 100 }), col('c')], { viewport: 700 });
    expect(l.widths).toEqual([450, 100, 150]);
  });

  it('handles zero columns', () => {
    const l = layoutFor([]);
    expect(l.widths).toEqual([]);
    expect(l.totalWidth).toBe(0);
    expect(l.centerEnd).toBe(0);
  });
});

describe('computeCenterColumnRange', () => {
  const ten = Array.from({ length: 10 }, (_, i) => col(`c${i}`, { width: 100 }));

  it('returns the visible window plus overscan', () => {
    const l = layoutFor(ten);
    expect(computeCenterColumnRange(l, 0, 450)).toEqual([0, 7]);
    expect(computeCenterColumnRange(l, 0, 450, 0)).toEqual([0, 5]);
    expect(computeCenterColumnRange(l, 500, 450)).toEqual([3, 10]);
    expect(computeCenterColumnRange(l, 500, 450, 0)).toEqual([5, 10]);
  });

  it('treats a column whose right edge equals scrollLeft as off-screen', () => {
    const l = layoutFor(ten);
    expect(computeCenterColumnRange(l, 100, 200, 0)).toEqual([1, 3]);
    expect(computeCenterColumnRange(l, 99, 200, 0)).toEqual([0, 3]);
  });

  it('clamps at both ends of the column list', () => {
    const l = layoutFor(ten);
    expect(computeCenterColumnRange(l, 0, 10000)).toEqual([0, 10]);
    const [from, to] = computeCenterColumnRange(l, 5000, 450);
    expect(to).toBe(10);
    expect(from).toBeGreaterThanOrEqual(0);
    expect(from).toBeLessThanOrEqual(10);
  });

  it('subtracts leading and pinned widths from the visible width', () => {
    const cols = [col('p', { width: 100, pinned: 'left' }), ...ten.slice(0, 8), col('r', { width: 50, pinned: 'right' })];
    const l = layoutFor(cols, { select: true });
    // visible = 450 - 38 - 100 - 50 = 262: columns at offsets 0,100,200 intersect (300 >= 262)
    expect(computeCenterColumnRange(l, 0, 450, 0)).toEqual([1, 4]);
    expect(l.leftCount).toBe(1);
    expect(l.centerEnd).toBe(9);
    // range indexes are layout indexes, bounded by the center zone
    const [a, b] = computeCenterColumnRange(l, 10000, 450);
    expect(a).toBeGreaterThanOrEqual(l.leftCount);
    expect(b).toBe(l.centerEnd);
  });

  it('is empty when there is no center column', () => {
    const l = layoutFor([col('a', { width: 100, pinned: 'left' }), col('b', { width: 100, pinned: 'right' })]);
    expect(computeCenterColumnRange(l, 0, 500)).toEqual([1, 1]);
    expect(computeCenterColumnRange(layoutFor([]), 0, 500)).toEqual([0, 0]);
  });

  it('a viewport narrower than the pinned zones still yields at least the first column in view', () => {
    const l = layoutFor([col('p', { width: 300, pinned: 'left' }), ...ten]);
    const [a, b] = computeCenterColumnRange(l, 0, 200, 0);
    expect(a).toBe(1);
    expect(b).toBeGreaterThanOrEqual(1);
  });

  it('property: every column intersecting the window is inside the returned range', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let iter = 0; iter < 100; iter++) {
      const cols = Array.from({ length: 1 + Math.floor(rnd() * 30) }, (_, i) => col(`c${i}`, { width: 40 + Math.floor(rnd() * 200) }));
      const l = layoutFor(cols);
      const viewport = 100 + Math.floor(rnd() * 1000);
      const scrollLeft = Math.floor(rnd() * Math.max(1, l.centerWidth));
      const [from, to] = computeCenterColumnRange(l, scrollLeft, viewport, 0);
      for (let i = 0; i < cols.length; i++) {
        const left = l.centerOffsets[i];
        const right = left + l.widths[i];
        const intersects = right > scrollLeft && left < scrollLeft + viewport;
        if (intersects) {
          expect(i >= from && i < to, `col ${i} [${left},${right}] window [${scrollLeft},${scrollLeft + viewport}] range [${from},${to})`).toBe(true);
        }
      }
    }
  });
});

describe('normalizeRect, rowRangeKey and parseRowRangeKey', () => {
  const range = (r0: number, c0: number, r1: number, c1: number): CellRange => ({
    start: { rowIndex: r0, colIndex: c0 },
    end: { rowIndex: r1, colIndex: c1 },
  });

  it('normalizeRect orders corners', () => {
    expect(normalizeRect(range(5, 4, 2, 1))).toEqual({ r0: 2, r1: 5, c0: 1, c1: 4 });
    expect(normalizeRect(range(1, 1, 1, 1))).toEqual({ r0: 1, r1: 1, c0: 1, c1: 1 });
    expect(normalizeRect(range(0, 3, 4, 0))).toEqual({ r0: 0, r1: 4, c0: 0, c1: 3 });
  });

  it('rowRangeKey marks the top and bottom edge rows', () => {
    const rects = [normalizeRect(range(2, 1, 5, 3))];
    expect(rowRangeKey(rects, 1)).toBe('');
    expect(rowRangeKey(rects, 2)).toBe('1-3-10');
    expect(rowRangeKey(rects, 3)).toBe('1-3-00');
    expect(rowRangeKey(rects, 5)).toBe('1-3-01');
    expect(rowRangeKey(rects, 6)).toBe('');
    expect(rowRangeKey([normalizeRect(range(4, 2, 4, 2))], 4)).toBe('2-2-11');
  });

  it('joins several ranges with a semicolon and round-trips through parse', () => {
    const rects = [normalizeRect(range(0, 0, 3, 1)), normalizeRect(range(2, 4, 2, 6)), normalizeRect(range(9, 0, 9, 0))];
    const key = rowRangeKey(rects, 2);
    expect(key).toBe('0-1-00;4-6-11');
    expect(parseRowRangeKey(key)).toEqual([
      { c0: 0, c1: 1, top: false, bottom: false },
      { c0: 4, c1: 6, top: true, bottom: true },
    ]);
    for (let r = 0; r <= 10; r++) {
      const segs = parseRowRangeKey(rowRangeKey(rects, r));
      const expected = rects.filter((x) => r >= x.r0 && r <= x.r1);
      expect(segs.length).toBe(expected.length);
      segs.forEach((s, i) => {
        expect(s.c0).toBe(expected[i].c0);
        expect(s.c1).toBe(expected[i].c1);
        expect(s.top).toBe(r === expected[i].r0);
        expect(s.bottom).toBe(r === expected[i].r1);
      });
    }
  });

  it('parseRowRangeKey of an empty key is empty', () => {
    expect(parseRowRangeKey('')).toEqual([]);
    expect(rowRangeKey([], 3)).toBe('');
  });
});

describe('isNumericColumn and resolveFilterType', () => {
  it('numeric data types', () => {
    expect(isNumericColumn(col('a', { dataType: 'number' }))).toBe(true);
    expect(isNumericColumn(col('a', { dataType: 'currency' }))).toBe(true);
    expect(isNumericColumn(col('a', { dataType: 'percent' }))).toBe(true);
    expect(isNumericColumn(col('a', { dataType: 'text' }))).toBe(false);
    expect(isNumericColumn(col('a'))).toBe(false);
  });

  it('resolves the filter type from dataType, with filterType overriding', () => {
    const t = (extra: Partial<ColumnDef<Rec>>) => resolveFilterType(col('a', extra));
    expect(t({})).toBe('text');
    expect(t({ dataType: 'text' })).toBe('text');
    expect(t({ dataType: 'sparkline' })).toBe('text');
    expect(t({ dataType: 'custom' })).toBe('text');
    for (const dt of ['number', 'currency', 'percent', 'rating', 'progress'] as const) expect(t({ dataType: dt })).toBe('number');
    expect(t({ dataType: 'date' })).toBe('date');
    for (const dt of ['badge', 'select', 'boolean'] as const) expect(t({ dataType: dt })).toBe('set');
    expect(t({ dataType: 'number', filterType: 'text' })).toBe('text');
    expect(t({ dataType: 'text', filterType: 'set' })).toBe('set');
    expect(t({ filterType: 'date' })).toBe('date');
  });
});

describe('parseFloatingFilter', () => {
  const text = col('t');
  const num = col('n', { dataType: 'number' });
  const date = col('d', { dataType: 'date' });

  it('empty input clears the filter', () => {
    expect(parseFloatingFilter('', text)).toBeNull();
    expect(parseFloatingFilter('   ', num)).toBeNull();
  });

  it('text columns: contains by default and the four quick operators', () => {
    expect(parseFloatingFilter('abc', text)).toEqual({ colKey: 't', operator: 'contains', value: 'abc' });
    expect(parseFloatingFilter('  abc  ', text)).toEqual({ colKey: 't', operator: 'contains', value: 'abc' });
    expect(parseFloatingFilter('=exact', text)).toEqual({ colKey: 't', operator: 'equals', value: 'exact' });
    expect(parseFloatingFilter('!nope', text)).toEqual({ colKey: 't', operator: 'notContains', value: 'nope' });
    expect(parseFloatingFilter('^pre', text)).toEqual({ colKey: 't', operator: 'startsWith', value: 'pre' });
    expect(parseFloatingFilter('suf$', text)).toEqual({ colKey: 't', operator: 'endsWith', value: 'suf' });
  });

  it('text columns: a lone operator character is searched literally', () => {
    expect(parseFloatingFilter('=', text)).toEqual({ colKey: 't', operator: 'contains', value: '=' });
    expect(parseFloatingFilter('!', text)).toEqual({ colKey: 't', operator: 'contains', value: '!' });
    expect(parseFloatingFilter('^', text)).toEqual({ colKey: 't', operator: 'contains', value: '^' });
    expect(parseFloatingFilter('$', text)).toEqual({ colKey: 't', operator: 'contains', value: '$' });
  });

  it('text columns: comparison characters are not operators', () => {
    expect(parseFloatingFilter('>5', text)).toEqual({ colKey: 't', operator: 'contains', value: '>5' });
  });

  it('number columns: every comparison operator', () => {
    const cases: Array<[string, string]> = [
      ['>5', 'gt'],
      ['>=5', 'gte'],
      ['<5', 'lt'],
      ['<=5', 'lte'],
      ['=5', 'equals'],
      ['!=5', 'notEquals'],
      ['<>5', 'notEquals'],
    ];
    for (const [input, operator] of cases) {
      expect(parseFloatingFilter(input, num), input).toEqual({ colKey: 'n', operator, value: '5' });
    }
    expect(parseFloatingFilter('> 5', num)).toEqual({ colKey: 'n', operator: 'gt', value: '5' });
    expect(parseFloatingFilter('>=-2.5', num)).toEqual({ colKey: 'n', operator: 'gte', value: '-2.5' });
  });

  it('number columns: ranges, bare numbers and pending operators', () => {
    expect(parseFloatingFilter('5..10', num)).toEqual({ colKey: 'n', operator: 'between', value: '5', valueTo: '10' });
    expect(parseFloatingFilter('5 .. 10', num)).toEqual({ colKey: 'n', operator: 'between', value: '5', valueTo: '10' });
    expect(parseFloatingFilter('1.5..2.5', num)).toEqual({ colKey: 'n', operator: 'between', value: '1.5', valueTo: '2.5' });
    expect(parseFloatingFilter('42', num)).toEqual({ colKey: 'n', operator: 'equals', value: '42' });
    expect(parseFloatingFilter('-3.5', num)).toEqual({ colKey: 'n', operator: 'equals', value: '-3.5' });
    expect(parseFloatingFilter('>', num)).toBeNull();
    expect(parseFloatingFilter('!=', num)).toBeNull();
    expect(parseFloatingFilter('abc', num)).toEqual({ colKey: 'n', operator: 'contains', value: 'abc' });
  });

  // BUG: Header.tsx line 51-52. The operator regex backtracks, so a half-typed two-character
  // operator matches the one-character alternative with the second character as the value:
  // '>=' becomes {gt, '='}, '<=' becomes {lt, '='} and '<>' becomes {lt, '>'}. The
  // "operator typed, value pending" guard on line 57 is never reached for them, so a bogus
  // filter is applied while the user is still typing.
  it('number columns: a half-typed two-character operator is pending, not a filter', () => {
    expect(parseFloatingFilter('>=', num)).toBeNull();
    expect(parseFloatingFilter('<=', num)).toBeNull();
    expect(parseFloatingFilter('<>', num)).toBeNull();
  });

  it('date columns accept the same quick operators; bare text is contains', () => {
    expect(parseFloatingFilter('>2024-01-01', date)).toEqual({ colKey: 'd', operator: 'gt', value: '2024-01-01' });
    expect(parseFloatingFilter('<=2024-12-31', date)).toEqual({ colKey: 'd', operator: 'lte', value: '2024-12-31' });
    expect(parseFloatingFilter('2024-01-01..2024-06-30', date)).toEqual({
      colKey: 'd',
      operator: 'between',
      value: '2024-01-01',
      valueTo: '2024-06-30',
    });
    expect(parseFloatingFilter('2024-05', date)).toEqual({ colKey: 'd', operator: 'contains', value: '2024-05' });
  });

  it('set-type columns (boolean) use the text quick operators', () => {
    const b = col('b', { dataType: 'boolean' });
    expect(parseFloatingFilter('true', b)).toEqual({ colKey: 'b', operator: 'contains', value: 'true' });
    expect(parseFloatingFilter('=true', b)).toEqual({ colKey: 'b', operator: 'equals', value: 'true' });
  });

  it('currency and percent columns behave as numbers', () => {
    expect(parseFloatingFilter('>100', col('p', { dataType: 'currency' }))).toEqual({ colKey: 'p', operator: 'gt', value: '100' });
  });

  it('percent columns read the text as percentages and store ratios', () => {
    const p = col('p', { dataType: 'percent' });
    expect(parseFloatingFilter('>10', p)).toEqual({ colKey: 'p', operator: 'gt', value: 0.1 });
    expect(parseFloatingFilter('>=12.5%', p)).toEqual({ colKey: 'p', operator: 'gte', value: 0.125 });
    expect(parseFloatingFilter('50', p)).toEqual({ colKey: 'p', operator: 'equals', value: 0.5 });
    expect(parseFloatingFilter('5..10%', p)).toEqual({ colKey: 'p', operator: 'between', value: 0.05, valueTo: 0.1 });
    expect(parseFloatingFilter('>1,5', col('p', { dataType: 'percent', locale: 'de-DE' }))).toEqual({
      colKey: 'p',
      operator: 'gt',
      value: 0.015,
    });
    // Below 1 is the ratio, unless there is a percent sign
    expect(parseFloatingFilter('>0.1', p)).toEqual({ colKey: 'p', operator: 'gt', value: 0.1 });
    expect(parseFloatingFilter('>0.5%', p)).toEqual({ colKey: 'p', operator: 'gt', value: 0.005 });
    // Text that is not a number is kept so it can be reported
    expect(parseFloatingFilter('>abc', p)).toEqual({ colKey: 'p', operator: 'gt', value: 'abc' });
  });

  it('a percent filter shown in a box reads back as the same filter', () => {
    for (const locale of [undefined, 'de-DE']) {
      for (const ratio of [0.125, 0.005, 0.01, 0.0099, 1, -0.2, -0.004, 0, 1 / 3, 1e-7]) {
        expect(percentFilterValue(percentBoxText(ratio, locale), locale), `${ratio} ${locale}`).toBe(ratio);
      }
    }
  });

  it('a filterType override wins over dataType', () => {
    expect(parseFloatingFilter('>5', col('n', { dataType: 'number', filterType: 'text' }))).toEqual({
      colKey: 'n',
      operator: 'contains',
      value: '>5',
    });
  });

  it('produces filters the engine understands', () => {
    const engine = new GridEngine<Rec>({
      columns: [num, text],
      rows: [
        { id: 1, n: 3, t: 'alpha' },
        { id: 2, n: 8, t: 'beta' },
        { id: 3, n: 12, t: 'gamma' },
      ],
    });
    const run = (input: string, c: ColumnDef<Rec>) => {
      engine.setFilters([]);
      const f = parseFloatingFilter(input, c);
      if (f) engine.setColumnFilter(f);
      return engine.getState().visibleRows.map((r) => r.id);
    };
    expect(run('>5', num)).toEqual([2, 3]);
    expect(run('3..8', num)).toEqual([1, 2]);
    expect(run('!=8', num)).toEqual([1, 3]);
    expect(run('^g', text)).toEqual([3]);
    expect(run('a$', text)).toEqual([1, 2, 3]);
    expect(run('!a', text)).toEqual([]);
    expect(run('=beta', text)).toEqual([2]);
  });
});
