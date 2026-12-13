import { describe, it, expect, vi } from 'vitest';
import { GridEngine, AuditGovernanceManager, computeAggregation, createEnterprisePipelineHook, resolveCellSpans, type ColumnDef, type GridRow, type GridState, type GroupingState, type PivotConfig, type ServerBlockRequest, exportToCSV, importFromCSV, exportToJSON, exportToXlsxBytes, fromAgGridOptions, fromAceGridOptions, fromMuiDataGridColumns } from '../index';
import { ServerSideRowModel, buildGroupedRows, buildPivotTable, buildTreeRows, interleaveMasterDetailRows } from '../enterprise-engine.js';

interface Sale {
  id: string;
  region: string | null | undefined;
  team?: string | null;
  quarter?: string | null;
  revenue: number | string | null;
  units?: number;
}

const mk = (data: Sale): GridRow<Sale> => ({ id: data.id, data, kind: 'data' });

const cols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'quarter', title: 'Quarter' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency', aggFunc: 'sum' },
  { key: 'units', title: 'Units', dataType: 'number', aggFunc: 'max' },
];

const grouping = (columns: string[], extra: Partial<GroupingState> = {}): GroupingState => ({
  columns,
  expandedGroups: {},
  defaultExpanded: true,
  ...extra,
});

describe('computeAggregation', () => {
  const rows: GridRow[] = [];
  it('handles every built-in function', () => {
    const v = [3, '4', null, undefined, '', 'x', 5, 3];
    expect(computeAggregation('sum', v, rows)).toBe(15);
    expect(computeAggregation('avg', v, rows)).toBe(3.75);
    expect(computeAggregation('min', v, rows)).toBe(3);
    expect(computeAggregation('max', v, rows)).toBe(5);
    expect(computeAggregation('count', v, rows)).toBe(5);
    expect(computeAggregation('first', v, rows)).toBe(3);
    expect(computeAggregation('last', v, rows)).toBe(3);
    expect(computeAggregation('distinctCount', v, rows)).toBe(4);
  });

  it('returns null for avg/min/max of nothing numeric and 0 for sum', () => {
    expect(computeAggregation('avg', [], rows)).toBeNull();
    expect(computeAggregation('min', ['a'], rows)).toBeNull();
    expect(computeAggregation('max', [null], rows)).toBeNull();
    expect(computeAggregation('sum', [], rows)).toBe(0);
    expect(computeAggregation('count', [], rows)).toBe(0);
    expect(computeAggregation('first', [], rows)).toBeUndefined();
  });

  it('calls custom functions with values and rows', () => {
    const fn = vi.fn((vals: unknown[]) => vals.length * 2);
    expect(computeAggregation(fn, [1, 2, 3], rows)).toBe(6);
    expect(fn).toHaveBeenCalledWith([1, 2, 3], rows);
  });

  it('does not overflow the stack on very large inputs', () => {
    const big = Array.from({ length: 300_000 }, (_, i) => i);
    expect(computeAggregation('min', big, rows)).toBe(0);
    expect(computeAggregation('max', big, rows)).toBe(299_999);
  });

  it('unknown function name gives null', () => {
    expect(computeAggregation('bogus' as never, [1], rows)).toBeNull();
  });
});

describe('buildGroupedRows', () => {
  const data: Sale[] = [
    { id: '1', region: 'EMEA', team: 'A', revenue: 100, units: 1 },
    { id: '2', region: 'AMER', team: 'A', revenue: 50, units: 7 },
    { id: '3', region: 'EMEA', team: 'B', revenue: 30, units: 3 },
    { id: '4', region: 'EMEA', team: 'A', revenue: 20, units: 2 },
    { id: '5', region: 'AMER', team: 'C', revenue: 10, units: 4 },
  ];
  const rows = data.map(mk);

  it('returns input untouched without grouping columns or with only unknown ones', () => {
    expect(buildGroupedRows(rows, cols, grouping([]))).toBe(rows);
    expect(buildGroupedRows(rows, cols, grouping(['nope']))).toBe(rows);
  });

  it('builds two levels with aggregates on every level and correct counts', () => {
    const out = buildGroupedRows(rows, cols, grouping(['region', 'team']));
    const groups = out.filter((r) => r.kind === 'group');
    expect(groups).toHaveLength(2 + 4); // EMEA, AMER + EMEA/A, EMEA/B, AMER/A, AMER/C
    expect(out).toHaveLength(6 + 5);

    const emea = out.find((r) => r.groupKey === 'region=EMEA')!;
    expect(emea.depth).toBe(0);
    expect(emea.groupChildCount).toBe(3);
    expect((emea.data as Record<string, unknown>).revenue).toBe(150);
    expect((emea.data as Record<string, unknown>).units).toBe(3);

    const emeaA = out.find((r) => r.groupKey === 'region=EMEA::A')!;
    expect(emeaA.depth).toBe(1);
    expect(emeaA.groupField).toBe('team');
    expect(emeaA.groupChildCount).toBe(2);
    expect((emeaA.data as Record<string, unknown>).revenue).toBe(120);
    expect((emeaA.data as Record<string, unknown>).team).toBe('A');

    const leaves = out.filter((r) => r.kind === 'data');
    expect(leaves).toHaveLength(5);
    expect(leaves.every((l) => l.depth === 2)).toBe(true);
  });

  it('places each leaf directly under its own group and keeps first-seen group order', () => {
    const out = buildGroupedRows(rows, cols, grouping(['region']));
    expect(out.map((r) => r.id)).toEqual([
      'group::region=EMEA',
      '1',
      '3',
      '4',
      'group::region=AMER',
      '2',
      '5',
    ]);
  });

  it('respects incoming sort order for groups and for rows inside groups', () => {
    const reversed = [...rows].reverse();
    const out = buildGroupedRows(reversed, cols, grouping(['region']));
    expect(out[0].groupValue).toBe('AMER');
    expect(out.filter((r) => r.kind === 'data').map((r) => r.id)).toEqual(['5', '2', '4', '3', '1']);
  });

  it('keeps group keys unique and stable across levels and recomputes', () => {
    const twice = [
      buildGroupedRows(rows, cols, grouping(['region', 'team'])),
      buildGroupedRows(rows, cols, grouping(['region', 'team'])),
    ];
    expect(twice[0].map((r) => r.id)).toEqual(twice[1].map((r) => r.id));
    const ids = twice[0].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    // Same team label under different regions must not collide.
    const teamA = twice[0].filter((r) => r.groupValue === 'A').map((r) => r.groupKey);
    expect(teamA).toEqual(['region=EMEA::A', 'region=AMER::A']);
  });

  it('hides descendants of collapsed groups, via expandedGroups and defaultExpanded', () => {
    const collapsedOne = buildGroupedRows(
      rows,
      cols,
      grouping(['region', 'team'], { expandedGroups: { 'region=EMEA': false } })
    );
    expect(collapsedOne.find((r) => r.groupKey === 'region=EMEA')!.isExpanded).toBe(false);
    expect(collapsedOne.some((r) => r.groupKey?.startsWith('region=EMEA::'))).toBe(false);
    expect(collapsedOne.some((r) => r.id === '1')).toBe(false);
    expect(collapsedOne.some((r) => r.id === '2')).toBe(true);

    const allCollapsed = buildGroupedRows(rows, cols, grouping(['region', 'team'], { defaultExpanded: false }));
    expect(allCollapsed).toHaveLength(2);

    const reopenOne = buildGroupedRows(
      rows,
      cols,
      grouping(['region', 'team'], { defaultExpanded: false, expandedGroups: { 'region=AMER': true } })
    );
    expect(reopenOne.map((r) => r.id)).toEqual([
      'group::region=EMEA',
      'group::region=AMER',
      'group::region=AMER::A',
      'group::region=AMER::C',
    ]);
  });

  it('keeps null, undefined, empty string and the literal "(Blank)" in distinct groups', () => {
    const odd = [
      mk({ id: 'a', region: null, revenue: 1 }),
      mk({ id: 'b', region: undefined, revenue: 2 }),
      mk({ id: 'c', region: '', revenue: 4 }),
      mk({ id: 'd', region: '(Blank)', revenue: 8 }),
      mk({ id: 'e', region: 'X', revenue: 16 }),
    ];
    const out = buildGroupedRows(odd, cols, grouping(['region']));
    const groups = out.filter((r) => r.kind === 'group');
    expect(groups).toHaveLength(4);
    const blank = groups.find((g) => g.groupChildCount === 2)!;
    expect(blank.groupValue).toBe('(Blank)');
    expect((blank.data as Record<string, unknown>).revenue).toBe(3);
    const keys = groups.map((g) => g.groupKey);
    expect(new Set(keys).size).toBe(4);
    expect(new Set(out.map((r) => r.id)).size).toBe(out.length);
  });

  it('supports every aggregation name and custom functions through column aggFunc', () => {
    const names = ['sum', 'avg', 'min', 'max', 'count', 'first', 'last', 'distinctCount'] as const;
    const aggCols: ColumnDef<Sale>[] = [
      { key: 'region', title: 'Region' },
      ...names.map((n) => ({ key: `r_${n}`, field: 'revenue' as const, title: n, aggFunc: n })),
      { key: 'r_custom', field: 'revenue', title: 'c', aggFunc: (vals: unknown[]) => `n=${vals.length}` },
    ];
    const out = buildGroupedRows(rows, aggCols, grouping(['region']));
    const emea = out.find((r) => r.groupKey === 'region=EMEA')!.data as Record<string, unknown>;
    // aggCols all share field "revenue", so only the last writer survives in the data record.
    expect(emea.revenue).toBe('n=3');

    const distinct = names.map((n) => ({ ...aggCols[0], key: n, field: 'revenue' as const, title: n, aggFunc: n }));
    names.forEach((n, i) => {
      const o = buildGroupedRows(rows, [aggCols[0], distinct[i]], grouping(['region']));
      const d = o.find((r) => r.groupKey === 'region=EMEA')!.data as Record<string, unknown>;
      const expected: Record<string, unknown> = {
        sum: 150,
        avg: 50,
        min: 20,
        max: 100,
        count: 3,
        first: 100,
        last: 20,
        distinctCount: 3,
      };
      expect(d.revenue).toBe(expected[n]);
    });
  });

  it('does not mutate the input rows', () => {
    const snapshot = JSON.stringify(rows);
    buildGroupedRows(rows, cols, grouping(['region', 'team']));
    expect(JSON.stringify(rows)).toBe(snapshot);
    expect(rows[0].depth).toBeUndefined();
  });

  it('groups 100,000 rows with two levels in linear time', () => {
    const regions = ['EMEA', 'AMER', 'APAC', 'LATAM', 'MEA'];
    const big: GridRow<Sale>[] = Array.from({ length: 100_000 }, (_, i) =>
      mk({ id: `r${i}`, region: regions[i % 5], team: `T${i % 40}`, revenue: i, units: i % 9 })
    );
    buildGroupedRows(big, cols, grouping(['region', 'team'])); // warm up JIT
    const t0 = performance.now();
    const out = buildGroupedRows(big, cols, grouping(['region', 'team']));
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[perf] group 100k rows, 2 levels: ${ms.toFixed(1)}ms`);
    expect(out.length).toBe(100_000 + 5 + 5 * 8);
    // Loose budget: catches complexity blow-ups without failing on slow CI runners.
    expect(ms).toBeLessThan(2000);
  });
});

describe('buildTreeRows', () => {
  interface Node {
    id: string;
    path?: string[];
    parent?: string | number | null;
    size?: number;
  }
  const n = (data: Node): GridRow<Node> => ({ id: data.id, data, kind: 'data' });

  it('is a passthrough when disabled or unconfigured', () => {
    const rows = [n({ id: '1', path: ['a'] })];
    expect(buildTreeRows(rows, { enabled: false })).toBe(rows);
    expect(buildTreeRows(rows, { enabled: true })).toBe(rows);
  });

  describe('getDataPath mode', () => {
    const base = [
      n({ id: '1', path: ['src'] }),
      n({ id: '2', path: ['src', 'core'] }),
      n({ id: '3', path: ['src', 'core', 'a.ts'] }),
      n({ id: '4', path: ['src', 'react', 'b.tsx'] }),
      n({ id: '5', path: ['docs', 'readme.md'] }),
    ];
    const cfg = { enabled: true, getDataPath: (d: Node) => d.path ?? [] };

    it('creates filler nodes for missing ancestors with depth, path and flags', () => {
      const out = buildTreeRows(base, cfg);
      expect(out.map((r) => r.id)).toEqual(['1', '2', '3', 'tree::src/react', '4', 'tree::docs', '5']);
      const filler = out.find((r) => r.id === 'tree::src/react')!;
      expect(filler.kind).toBe('group');
      expect(filler.depth).toBe(1);
      expect(filler.hasChildren).toBe(true);
      expect(filler.treePath).toEqual(['src', 'react']);
      expect((filler.data as unknown as { name: string }).name).toBe('react');
      expect(out.find((r) => r.id === '3')!.depth).toBe(2);
      expect(out.find((r) => r.id === '3')!.hasChildren).toBe(false);
      expect(out.find((r) => r.id === '1')!.hasChildren).toBe(true);
    });

    it('collapses by real row id and by filler id', () => {
      const a = buildTreeRows(base, { ...cfg, expandedIds: { '1': false } });
      expect(a.map((r) => r.id)).toEqual(['1', 'tree::docs', '5']);
      const b = buildTreeRows(base, { ...cfg, expandedIds: { 'tree::docs': false } });
      expect(b.some((r) => r.id === '5')).toBe(false);
      const c = buildTreeRows(base, { ...cfg, defaultExpanded: false });
      expect(c.map((r) => r.id)).toEqual(['1', 'tree::docs']);
    });

    it('does not lose rows that share a path or have an empty path', () => {
      const rows = [
        n({ id: '1', path: ['a', 'b'] }),
        n({ id: '2', path: ['a', 'b'] }),
        n({ id: '3', path: [] }),
        n({ id: '4' }),
      ];
      const out = buildTreeRows(rows, cfg);
      expect(out.map((r) => String(r.id)).sort()).toEqual(['1', '2', '3', '4', 'tree::a']);
    });

    it('does not confuse a segment containing a slash with nesting', () => {
      const rows = [n({ id: '1', path: ['a/b'] }), n({ id: '2', path: ['a', 'b'] })];
      const out = buildTreeRows(rows, cfg);
      expect(out.find((r) => r.id === '1')!.treePath).toEqual(['a/b']);
      expect(out.find((r) => r.id === '2')!.treePath).toEqual(['a', 'b']);
    });

    it('a real row arriving after its descendants takes over the filler node', () => {
      const rows = [n({ id: '2', path: ['x', 'y'] }), n({ id: '1', path: ['x'] })];
      const out = buildTreeRows(rows, cfg);
      expect(out.map((r) => r.id)).toEqual(['1', '2']);
      expect(out[0].kind).toBe('data');
    });
  });

  describe('parentId mode', () => {
    const cfg = { enabled: true, idField: 'id' as const, parentIdField: 'parent' as const };
    const rows = [
      n({ id: 'a' }),
      n({ id: 'b', parent: 'a' }),
      n({ id: 'c', parent: 'b' }),
      n({ id: 'd', parent: 'a' }),
      n({ id: 'o', parent: 'ghost' }),
      n({ id: 'e', parent: '' }),
    ];

    it('orders depth-first, sets depth and flags, and promotes orphans to roots', () => {
      const out = buildTreeRows(rows, cfg);
      expect(out.map((r) => [r.id, r.depth])).toEqual([
        ['a', 0],
        ['b', 1],
        ['c', 2],
        ['d', 1],
        ['o', 0],
        ['e', 0],
      ]);
      expect(out.find((r) => r.id === 'a')!.hasChildren).toBe(true);
      expect(out.find((r) => r.id === 'c')!.hasChildren).toBe(false);
      expect(out.find((r) => r.id === 'c')!.parentId).toBe('b');
      expect(out.find((r) => r.id === 'a')!.parentId).toBeNull();
    });

    it('collapses nodes and matches numeric parent ids against string ids', () => {
      const out = buildTreeRows(rows, { ...cfg, expandedIds: { a: false } });
      expect(out.map((r) => r.id)).toEqual(['a', 'o', 'e']);
      const numeric = [n({ id: '1' }), n({ id: '2', parent: 1 })];
      expect(buildTreeRows(numeric, cfg).map((r) => r.depth)).toEqual([0, 1]);
    });

    it('terminates on cycles and a self-parent without dropping rows', () => {
      const cyc = [
        n({ id: 'x', parent: 'y' }),
        n({ id: 'y', parent: 'x' }),
        n({ id: 'z', parent: 'z' }),
        n({ id: 'w', parent: 'y' }),
      ];
      const out = buildTreeRows(cyc, cfg);
      expect(out.map((r) => r.id).sort()).toEqual(['w', 'x', 'y', 'z']);
      expect(new Set(out.map((r) => r.id)).size).toBe(4);
      expect(out.find((r) => r.id === 'z')!.hasChildren).toBe(false);
    });

    it('survives a 50,000 deep chain (no recursion)', () => {
      const chain = Array.from({ length: 50_000 }, (_, i) => n({ id: `n${i}`, parent: i === 0 ? null : `n${i - 1}` }));
      const out = buildTreeRows(chain, cfg);
      expect(out).toHaveLength(50_000);
      expect(out[49_999].depth).toBe(49_999);
    });

    it('falls back to row.id when idField is not given', () => {
      const out = buildTreeRows(rows, { enabled: true, parentIdField: 'parent' });
      expect(out.map((r) => r.depth)).toEqual([0, 1, 2, 1, 0, 0]);
    });

    it('does not mutate input rows', () => {
      buildTreeRows(rows, cfg);
      expect(rows[1].depth).toBeUndefined();
    });
  });
});

describe('buildPivotTable', () => {
  const data: Sale[] = [
    { id: '1', region: 'EMEA', team: 'A', quarter: 'Q1', revenue: 100, units: 1 },
    { id: '2', region: 'EMEA', team: 'B', quarter: 'Q2', revenue: 50, units: 2 },
    { id: '3', region: 'AMER', team: 'A', quarter: 'Q1', revenue: 30, units: 3 },
    { id: '4', region: 'AMER', team: 'A', quarter: 'Q10', revenue: 20, units: 4 },
    { id: '5', region: 'EMEA', team: 'A', quarter: 'Q2', revenue: 10, units: 5 },
  ];
  const rows = data.map(mk);
  const cfg = (extra: Partial<PivotConfig> = {}): PivotConfig => ({
    enabled: true,
    rowGroupColumns: ['region'],
    pivotColumns: ['quarter'],
    valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
    showRowTotals: true,
    showGrandTotal: true,
    ...extra,
  });
  const cell = (r: GridRow<Sale>, k: string) => (r.data as Record<string, unknown>)[k];

  it('passes through when disabled or without value columns', () => {
    expect(buildPivotTable(rows, cols, cfg({ enabled: false })).rows).toBe(rows);
    expect(buildPivotTable(rows, cols, cfg({ valueColumns: [] })).columns).toBe(cols);
  });

  it('computes cells, row totals and grand total consistently', () => {
    const { columns, rows: out } = buildPivotTable(rows, cols, cfg());
    const keys = columns.map((c) => c.key);
    expect(keys).toEqual([
      'region',
      'pivot::Q1::revenue::sum',
      'pivot::Q2::revenue::sum',
      'pivot::Q10::revenue::sum',
      'pivot::TOTAL::revenue::sum',
    ]);
    expect(out).toHaveLength(3);
    const emea = out[0];
    expect(cell(emea, 'region')).toBe('EMEA');
    expect(cell(emea, 'pivot::Q1::revenue::sum')).toBe(100);
    expect(cell(emea, 'pivot::Q2::revenue::sum')).toBe(60);
    expect(cell(emea, 'pivot::Q10::revenue::sum')).toBeNull();
    expect(cell(emea, 'pivot::TOTAL::revenue::sum')).toBe(160);
    const grand = out[2];
    expect(grand.kind).toBe('group');
    expect(cell(grand, 'region')).toBe('Grand Total');
    expect(cell(grand, 'pivot::Q1::revenue::sum')).toBe(130);
    expect(cell(grand, 'pivot::TOTAL::revenue::sum')).toBe(210);

    // Grand total equals the sum of all row totals and the sum of all column totals.
    const rowTotals = out.slice(0, 2).reduce((a, r) => a + (cell(r, 'pivot::TOTAL::revenue::sum') as number), 0);
    const colTotals = ['Q1', 'Q2', 'Q10'].reduce((a, q) => a + (cell(grand, `pivot::${q}::revenue::sum`) as number), 0);
    expect(rowTotals).toBe(210);
    expect(colTotals).toBe(210);
  });

  it('sorts pivot columns deterministically with natural order, regardless of input order', () => {
    const a = buildPivotTable(rows, cols, cfg()).columns.map((c) => c.key);
    const b = buildPivotTable([...rows].reverse(), cols, cfg()).columns.map((c) => c.key);
    expect(b).toEqual(a);
    expect(a.indexOf('pivot::Q2::revenue::sum')).toBeLessThan(a.indexOf('pivot::Q10::revenue::sum'));
  });

  it('supports multiple row groups, pivot columns and value columns', () => {
    const res = buildPivotTable(
      rows,
      cols,
      cfg({
        rowGroupColumns: ['region', 'team'],
        pivotColumns: ['quarter', 'team'],
        valueColumns: [
          { colKey: 'revenue', aggFunc: 'sum' },
          { colKey: 'units', aggFunc: 'max', label: 'Peak' },
        ],
      })
    );
    const valueCols = res.columns.filter((c) => c.key.startsWith('pivot::') && !c.key.includes('TOTAL'));
    // 5 distinct (quarter, team) pairs: Q1/A, Q10/A, Q2/A, Q2/B  -> 4, times 2 values
    expect(valueCols).toHaveLength(8);
    expect(valueCols.some((c) => c.title === 'Q1 / A (Peak)')).toBe(true);
    expect(valueCols.some((c) => c.title === 'Q2 / B (Revenue)')).toBe(true);
    expect(new Set(res.columns.map((c) => c.key)).size).toBe(res.columns.length);
    expect(res.columns.filter((c) => c.pinned === 'right')).toHaveLength(2);
    expect(res.rows).toHaveLength(3 + 1); // EMEA/A, EMEA/B, AMER/A + grand total
    const emeaA = res.rows[0];
    expect(cell(emeaA, 'region')).toBe('EMEA');
    expect(cell(emeaA, 'team')).toBe('A');
    expect(cell(emeaA, 'pivot::Q2 / A::units::max')).toBe(5);
    expect(cell(emeaA, 'pivot::TOTAL::units::max')).toBe(5);
  });

  it('applies each aggregation name per cell and for totals', () => {
    const names = ['sum', 'avg', 'min', 'max', 'count', 'first', 'last', 'distinctCount'] as const;
    const res = buildPivotTable(
      rows,
      cols,
      cfg({ pivotColumns: [], valueColumns: names.map((a) => ({ colKey: 'revenue', aggFunc: a })) })
    );
    const emea = res.rows[0];
    const expected: Record<string, unknown> = {
      sum: 160, avg: 160 / 3, min: 10, max: 100, count: 3, first: 100, last: 10, distinctCount: 3,
    };
    for (const a of names) {
      expect(cell(emea, `pivot::All::revenue::${a}`)).toBeCloseTo(expected[a] as number);
      expect(cell(emea, `pivot::TOTAL::revenue::${a}`)).toBeCloseTo(expected[a] as number);
    }
    // grand-total average is over all rows, not the average of averages
    const grand = res.rows[res.rows.length - 1];
    expect(cell(grand, 'pivot::TOTAL::revenue::avg')).toBe(42);
  });

  it('keeps generated column keys unique for duplicate value columns and reserved labels', () => {
    const odd = [
      mk({ id: '1', region: 'X', quarter: 'TOTAL', revenue: 5 }),
      mk({ id: '2', region: 'X', quarter: 'a::b', revenue: 7 }),
      mk({ id: '3', region: 'X', quarter: null, revenue: 11 }),
      mk({ id: '4', region: 'X', quarter: '(Blank)', revenue: 13 }),
    ];
    const res = buildPivotTable(
      odd,
      cols,
      cfg({ valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }, { colKey: 'revenue', aggFunc: 'sum' }] })
    );
    const keys = res.columns.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    // A real "TOTAL" quarter must not overwrite the totals column.
    const row = res.rows[0].data as Record<string, unknown>;
    expect(row['pivot::TOTAL::revenue::sum']).toBe(36);
    expect(row['pivot::%54OTAL::revenue::sum']).toBe(5);
    expect(row['pivot::a%3A%3Ab::revenue::sum']).toBe(7);
    // Null and the literal "(Blank)" share a label, so they share one column.
    expect(row['pivot::(Blank)::revenue::sum']).toBe(24);
    // Blank sorts last.
    const quarterKeys = res.columns.filter((c) => c.groupHeader).map((c) => c.groupHeader);
    expect(quarterKeys[quarterKeys.length - 1]).toBe('(Blank)');
  });

  it('handles empty input and null group values', () => {
    const empty = buildPivotTable([], cols, cfg());
    expect(empty.rows).toEqual([]);
    expect(empty.columns.map((c) => c.key)).toEqual(['region', 'pivot::TOTAL::revenue::sum']);

    const withNull = buildPivotTable(
      [mk({ id: '1', region: null, quarter: 'Q1', revenue: 1 }), mk({ id: '2', region: 'A', quarter: 'Q1', revenue: 2 })],
      cols,
      cfg()
    );
    expect(cell(withNull.rows[0], 'region')).toBe('(Blank)');
    expect(withNull.rows).toHaveLength(3);
  });

  it('uses count formatting rules and keeps source currency for sums', () => {
    const res = buildPivotTable(
      rows,
      cols,
      cfg({
        pivotColumns: [],
        valueColumns: [{ colKey: 'revenue', aggFunc: 'count' }, { colKey: 'revenue', aggFunc: 'sum' }],
      })
    );
    const count = res.columns.find((c) => c.key === 'pivot::All::revenue::count')!;
    const sum = res.columns.find((c) => c.key === 'pivot::All::revenue::sum')!;
    expect(count.dataType).toBe('number');
    expect(count.decimals).toBe(0);
    expect(sum.dataType).toBe('currency');
  });

  it('produces stable, unique row ids', () => {
    const a = buildPivotTable(rows, cols, cfg()).rows.map((r) => r.id);
    const b = buildPivotTable(rows, cols, cfg()).rows.map((r) => r.id);
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(a.length);
  });

  it('pivots 100,000 rows with many pivot columns quickly', () => {
    const regions = Array.from({ length: 50 }, (_, i) => `R${i}`);
    const big: GridRow<Sale>[] = Array.from({ length: 100_000 }, (_, i) =>
      mk({ id: `r${i}`, region: regions[i % 50], quarter: `Q${i % 20}`, revenue: i % 1000, units: i % 7 })
    );
    const config = cfg({
      valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }, { colKey: 'units', aggFunc: 'avg' }],
    });
    buildPivotTable(big, cols, config);
    const t0 = performance.now();
    const res = buildPivotTable(big, cols, config);
    const ms = performance.now() - t0;
    // eslint-disable-next-line no-console
    console.log(`[perf] pivot 100k rows, 50 row groups x 20 pivot columns x 2 values: ${ms.toFixed(1)}ms`);
    expect(res.rows).toHaveLength(51);
    expect(res.columns.length).toBe(1 + 40 + 2);
    const grand = res.rows[50].data as Record<string, unknown>;
    expect(grand['pivot::TOTAL::revenue::sum']).toBe(big.reduce((a, r) => a + (r.data.revenue as number), 0));
    // Loose budget: catches complexity blow-ups without failing on slow CI runners.
    expect(ms).toBeLessThan(5000);
  });
});

describe('interleaveMasterDetailRows', () => {
  const rows = ['1', '2', '3'].map((id) => mk({ id, region: 'X', revenue: 1 }));
  const state = (over: Partial<GridState<Sale>['masterDetail']>, expanded: string[]) =>
    ({
      masterDetail: { enabled: true, detailHeight: 180, ...over },
      expandedMasterRows: new Set(expanded),
    }) as unknown as GridState<Sale>;

  it('inserts a detail row right after its master with height and master id', () => {
    const out = interleaveMasterDetailRows(rows, state({}, ['1', '3']));
    expect(out.map((r) => r.id)).toEqual(['1', 'detail::1', '2', '3', 'detail::3']);
    expect(out[1].kind).toBe('detail');
    expect(out[1].masterRowId).toBe('1');
    expect(out[1].height).toBe(180);
    expect(new Set(out.map((r) => r.id)).size).toBe(out.length);
  });

  it('defaults the height to 220 and honours isRowMaster', () => {
    const out = interleaveMasterDetailRows(
      rows,
      state({ detailHeight: undefined, isRowMaster: (r) => r.id !== '1' }, ['1', '2'])
    );
    expect(out.map((r) => r.id)).toEqual(['1', '2', 'detail::2', '3']);
    expect(out[2].height).toBe(220);
  });

  it('skips group rows, returns same array when nothing is expanded or disabled', () => {
    const groupRow: GridRow<Sale> = { id: 'g', data: rows[0].data, kind: 'group' };
    expect(interleaveMasterDetailRows([groupRow], state({}, ['g']))).toHaveLength(1);
    expect(interleaveMasterDetailRows(rows, state({}, []))).toBe(rows);
    expect(interleaveMasterDetailRows(rows, state({ enabled: false }, ['1']))).toBe(rows);
  });

  it('supports numeric row ids', () => {
    const numeric: GridRow<Sale>[] = [{ id: 7, data: rows[0].data, kind: 'data' }];
    const st = { masterDetail: { enabled: true }, expandedMasterRows: new Set([7]) } as unknown as GridState<Sale>;
    const out = interleaveMasterDetailRows(numeric, st);
    expect(out[1].id).toBe('detail::7');
    expect(out[1].masterRowId).toBe(7);
  });
});

describe('resolveCellSpans', () => {
  const rows = [0, 1, 2].map((i) => mk({ id: String(i), region: 'X', revenue: i }));
  const baseCols = (over: Array<Partial<ColumnDef<Sale>>>): ColumnDef<Sale>[] =>
    over.map((o, i) => ({ key: `c${i}`, title: `C${i}`, ...o }));

  it('resolves colSpan and rowSpan and flags covered cells', () => {
    const spans = resolveCellSpans(
      rows,
      baseCols([{ colSpan: (_r, i) => (i === 0 ? 2 : 1), rowSpan: (_r, i) => (i === 1 ? 2 : 1) }, {}, {}])
    );
    expect(spans.get('0:0')).toEqual({ colSpan: 2, rowSpan: 1, covered: false });
    expect(spans.get('0:1')).toEqual({ colSpan: 1, rowSpan: 1, covered: true });
    expect(spans.get('1:0')).toEqual({ colSpan: 1, rowSpan: 2, covered: false });
    expect(spans.get('2:0')).toEqual({ colSpan: 1, rowSpan: 1, covered: true });
    expect(spans.has('0:2')).toBe(false);
  });

  it('clips spans at the right and bottom edges', () => {
    const spans = resolveCellSpans(rows, baseCols([{}, { colSpan: () => 9, rowSpan: () => 9 }]));
    expect(spans.get('0:1')).toEqual({ colSpan: 1, rowSpan: 3, covered: false });
    expect(spans.get('2:1')?.covered).toBe(true);
    expect(spans.has('3:1')).toBe(false);
  });

  it('treats zero, negative, fractional and NaN spans as sane values', () => {
    const spans = resolveCellSpans(
      rows,
      baseCols([{ colSpan: () => 0, rowSpan: () => Number.NaN }, { colSpan: () => 2.9 }, {}])
    );
    expect(spans.has('0:0')).toBe(false);
    expect(spans.get('0:1')).toEqual({ colSpan: 2, rowSpan: 1, covered: false });
  });

  it('never lets two spans overlap and never spans across group rows', () => {
    const withGroup: GridRow<Sale>[] = [rows[0], { id: 'g', data: rows[0].data, kind: 'group' }, rows[2]];
    const spans = resolveCellSpans(withGroup, baseCols([{ rowSpan: () => 3 }]));
    expect(spans.has('0:0')).toBe(false); // clipped to 1 -> no span at all

    const overlap = resolveCellSpans(
      rows,
      baseCols([{}, { rowSpan: (_r, i) => (i === 0 ? 3 : 1) }, { colSpan: (_r, i) => (i === 1 ? 2 : 1) }])
    );
    // row 1 col 2 would span into column 3 (out of range) -> clipped, and (1,1) belongs to col 1's span
    expect(overlap.get('0:1')).toEqual({ colSpan: 1, rowSpan: 3, covered: false });
    expect(overlap.get('1:1')?.covered).toBe(true);
    expect(overlap.get('1:2')).toBeUndefined();
  });

  it('passes row and index to the callbacks', () => {
    const seen: Array<[string, number]> = [];
    resolveCellSpans(rows, baseCols([{ colSpan: (r, i) => (seen.push([String(r.id), i]), 1) }]));
    expect(seen).toEqual([['0', 0], ['1', 1], ['2', 2]]);
  });
});

describe('createEnterprisePipelineHook with GridEngine', () => {
  const data: Sale[] = [
    { id: '1', region: 'EMEA', team: 'A', quarter: 'Q1', revenue: 100, units: 1 },
    { id: '2', region: 'AMER', team: 'A', quarter: 'Q2', revenue: 50, units: 2 },
    { id: '3', region: 'EMEA', team: 'B', quarter: 'Q1', revenue: 25, units: 3 },
  ];
  const make = () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    return engine;
  };

  it('shows pivot columns on the FIRST recompute after enabling pivot', () => {
    const engine = make();
    engine.setPivot({
      enabled: true,
      rowGroupColumns: ['region'],
      pivotColumns: ['quarter'],
      valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
    });
    const keys = engine.getState().visibleColumns.map((c) => c.key);
    expect(keys).toEqual(['region', 'pivot::Q1::revenue::sum', 'pivot::Q2::revenue::sum', 'pivot::TOTAL::revenue::sum']);
    expect(engine.getState().visibleRows).toHaveLength(3);
  });

  it('pivot columns follow filters and restore the source columns when disabled', () => {
    const engine = make();
    engine.setPivot({
      enabled: true,
      rowGroupColumns: ['region'],
      pivotColumns: ['quarter'],
      valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
    });
    engine.setFilters([{ colKey: 'quarter', operator: 'equals', value: 'Q1' }]);
    expect(engine.getState().visibleColumns.map((c) => c.key)).toEqual([
      'region',
      'pivot::Q1::revenue::sum',
      'pivot::TOTAL::revenue::sum',
    ]);
    engine.setPivot({ enabled: false });
    expect(engine.getState().visibleColumns.map((c) => c.key)).toEqual(cols.map((c) => c.key));
  });

  it('falls through to grouping when pivot is enabled without value columns', () => {
    const engine = make();
    engine.setPivot({ enabled: true });
    engine.setGrouping({ columns: ['region'] });
    expect(engine.getState().visibleRows.some((r) => r.kind === 'group')).toBe(true);
  });

  it('groups, then adds detail rows under data rows only', () => {
    const engine = make();
    engine.setGrouping({ columns: ['region'] });
    engine.setTreeData({ enabled: false });
    engine.getState().masterDetail.enabled = true;
    engine.toggleMasterRowExpanded('1');
    const ids = engine.getState().visibleRows.map((r) => r.id);
    expect(ids).toEqual(['group::region=EMEA', '1', 'detail::1', '3', 'group::region=AMER', '2']);
  });

  it('applies tree mode in preference to grouping', () => {
    const engine = new GridEngine<Sale & { parent?: string }>({
      rows: [
        { id: 'p', region: 'a', revenue: 1 },
        { id: 'c', region: 'a', revenue: 2, parent: 'p' },
      ],
      columns: [{ key: 'region', title: 'Region' }],
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent' },
      grouping: { columns: ['region'] },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale & { parent?: string }>());
    expect(engine.getState().visibleRows.map((r) => [r.id, r.depth])).toEqual([['p', 0], ['c', 1]]);
  });
});

describe('ServerSideRowModel', () => {
  const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: [] };

  interface Deferred {
    req: ServerBlockRequest;
    resolve: (total?: number) => void;
    reject: (e: Error) => void;
  }
  const controlled = (total = 1000, tag = 'v1') => {
    const calls: Deferred[] = [];
    const getRows = vi.fn(
      (req: ServerBlockRequest) =>
        new Promise<{ rows: Array<{ id: number; name: string }>; totalRows: number }>((res, rej) => {
          calls.push({
            req,
            resolve: (t) =>
              res({
                rows: Array.from({ length: req.endRow - req.startRow }, (_, i) => ({
                  id: req.startRow + i,
                  name: `${tag}-${req.startRow + i}`,
                })),
                totalRows: t ?? total,
              }),
            reject: rej,
          });
        })
    );
    return { getRows, calls };
  };
  const instant = (total = 1000) =>
    vi.fn(async (req: ServerBlockRequest) => ({
      rows: Array.from({ length: Math.max(0, Math.min(req.endRow, total) - req.startRow) }, (_, i) => ({
        id: req.startRow + i,
        name: `n${req.startRow + i}`,
      })),
      totalRows: total,
    }));

  it('requests whole blocks aligned to the block size', async () => {
    const getRows = instant();
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    await m.ensureRangeLoaded(15, 34, query);
    expect(getRows.mock.calls.map((c) => [c[0].startRow, c[0].endRow])).toEqual([
      [10, 20],
      [20, 30],
      [30, 40],
    ]);
    expect(m.getRow(15)?.data.name).toBe('n15');
    expect(m.getRow(39)?.data.name).toBe('n39');
    expect(m.getRow(9)).toBeNull();
    expect(m.getRow(40)).toBeNull();
    expect(m.getRow(-1)).toBeNull();
    expect(m.getRow(1.5)).toBeNull();
  });

  it('does not request blocks twice and treats start > end and negative ranges sanely', async () => {
    const getRows = instant();
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    await m.ensureRangeLoaded(-5, 3, query);
    await m.ensureRangeLoaded(3, 0, query);
    await m.ensureRangeLoaded(Number.NaN, 5, query);
    expect(getRows).toHaveBeenCalledTimes(1);
  });

  it('deduplicates overlapping in-flight requests per block', async () => {
    const { getRows, calls } = controlled();
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    const p1 = m.ensureRangeLoaded(0, 15, query);
    const p2 = m.ensureRangeLoaded(5, 25, query);
    expect(getRows).toHaveBeenCalledTimes(3);
    calls.forEach((c) => c.resolve());
    await Promise.all([p1, p2]);
    expect(m.getCachedBlockCount()).toBe(3);
  });

  it('evicts the least recently used block (access order, not load order)', async () => {
    const getRows = instant();
    const m = new ServerSideRowModel({ getRows, blockSize: 10, maxCachedBlocks: 3 });
    await m.ensureRangeLoaded(0, 29, query); // blocks 0,1,2
    m.getRow(5); // touch block 0, so block 1 is the LRU
    await m.ensureRangeLoaded(30, 30, query); // block 3 forces one eviction
    expect(m.getCachedBlockCount()).toBe(3);
    expect(m.getRow(15)).toBeNull();
    expect(m.getRow(5)).not.toBeNull();
    expect(m.getRow(25)).not.toBeNull();
    expect(m.getRow(35)).not.toBeNull();
    // touching through ensureRangeLoaded also refreshes recency
    await m.ensureRangeLoaded(5, 5, query);
    await m.ensureRangeLoaded(40, 40, query); // evicts block 2 (oldest untouched), keeps 0
    expect(m.getRow(25)).toBeNull();
    expect(m.getRow(5)).not.toBeNull();
  });

  it('drops stale responses after invalidate() and serves fresh data', async () => {
    const first = controlled(1000, 'old');
    let source = first;
    const m = new ServerSideRowModel({ getRows: (r) => source.getRows(r), blockSize: 10 });
    const listener = vi.fn();
    m.subscribe(listener);

    const pending = m.ensureRangeLoaded(0, 5, query);
    m.invalidate();
    expect(listener).toHaveBeenCalledTimes(1);
    source = controlled(1000, 'new');
    const fresh = m.ensureRangeLoaded(0, 5, query);

    first.calls[0].resolve(5); // stale response arrives late
    await pending;
    expect(m.getRow(0)).toBeNull();
    expect(m.getTotalRows()).toBe(0);

    source.calls[0].resolve(1000);
    await fresh;
    expect(m.getRow(0)?.data.name).toBe('new-0');
    expect(m.getTotalRows()).toBe(1000);
  });

  it('drops stale responses after the query changes', async () => {
    const { getRows, calls } = controlled();
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    const a = m.ensureRangeLoaded(0, 5, query);
    const b = m.ensureRangeLoaded(0, 5, { ...query, quickSearch: 'x' });
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(calls[1].req.quickSearch).toBe('x');
    calls[1].resolve();
    await b;
    calls[0].resolve(); // old query answer must not overwrite the new cache
    await a;
    expect(m.getCachedBlockCount()).toBe(1);
    expect(m.getRow(0)?.data.name).toBe('v1-0');
  });

  it('a stale request finishing does not clear a newer in-flight entry', async () => {
    const { getRows, calls } = controlled();
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    const old = m.ensureRangeLoaded(0, 5, query);
    m.invalidate();
    const fresh = m.ensureRangeLoaded(0, 5, query);
    calls[0].resolve();
    await old;
    // joining now must reuse the fresh in-flight request instead of firing a third one
    const joiner = m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(2);
    calls[1].resolve();
    await Promise.all([fresh, joiner]);
    expect(m.getRow(0)).not.toBeNull();
  });

  it('rejected requests do not poison the cache and can be retried', async () => {
    let fail = true;
    const getRows = vi.fn(async (req: ServerBlockRequest) => {
      if (fail) throw new Error('network');
      return { rows: [{ id: req.startRow, name: 'ok' }], totalRows: 1 };
    });
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    await expect(m.ensureRangeLoaded(0, 5, query)).rejects.toThrow('network');
    expect(m.getCachedBlockCount()).toBe(0);
    expect(m.getRow(0)).toBeNull();
    fail = false;
    await m.ensureRangeLoaded(0, 5, query);
    expect(getRows).toHaveBeenCalledTimes(2);
    expect(m.getRow(0)?.data.name).toBe('ok');
  });

  it('handles a synchronously throwing data source and recovers', async () => {
    let boom = true;
    const getRows = vi.fn((req: ServerBlockRequest) => {
      if (boom) throw new Error('sync');
      return Promise.resolve({ rows: [{ id: req.startRow }], totalRows: 1 });
    });
    const m = new ServerSideRowModel({ getRows: getRows as never, blockSize: 10 });
    await expect(m.ensureRangeLoaded(0, 1, query)).rejects.toThrow('sync');
    boom = false;
    await m.ensureRangeLoaded(0, 1, query);
    expect(m.getRow(0)).not.toBeNull();
  });

  it('only fails the blocks that failed in a multi-block range', async () => {
    const getRows = vi.fn(async (req: ServerBlockRequest) => {
      if (req.startRow === 10) throw new Error('bad block');
      return { rows: [{ id: req.startRow }], totalRows: 99 };
    });
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    await expect(m.ensureRangeLoaded(0, 25, query)).rejects.toThrow('bad block');
    await new Promise((r) => setTimeout(r, 0));
    expect(m.getRow(0)).not.toBeNull();
    expect(m.getRow(10)).toBeNull();
  });

  it('updates totalRows on each response, trims blocks past a shrunken total, and notifies', async () => {
    let total = 100;
    const getRows = vi.fn(async (req: ServerBlockRequest) => ({
      rows: Array.from({ length: 10 }, (_, i) => ({ id: req.startRow + i })),
      totalRows: total,
    }));
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    const l = vi.fn();
    const unsub = m.subscribe(l);
    await m.ensureRangeLoaded(0, 55, query);
    expect(m.getTotalRows()).toBe(100);
    expect(l).toHaveBeenCalledTimes(6);
    total = 20;
    m.invalidate();
    await m.ensureRangeLoaded(0, 5, query);
    expect(m.getTotalRows()).toBe(20);
    unsub();
    m.invalidate();
    expect(l).toHaveBeenCalledTimes(6 + 1 + 1);
  });

  it('uses row.id when present (including 0) and generates ids otherwise', async () => {
    const getRows = vi.fn(async () => ({ rows: [{ id: 0, v: 1 }, { v: 2 }] as Array<Record<string, unknown>>, totalRows: 2 }));
    const m = new ServerSideRowModel({ getRows, blockSize: 10 });
    await m.ensureRangeLoaded(0, 1, query);
    expect(m.getRow(0)?.id).toBe(0);
    expect(m.getRow(1)?.id).toBe('ssrm-1');
  });

  it('sanitises invalid block sizes', async () => {
    const getRows = instant();
    const m = new ServerSideRowModel({ getRows, blockSize: 0, maxCachedBlocks: -3 });
    await m.ensureRangeLoaded(0, 150, query);
    expect(getRows.mock.calls[0][0].endRow).toBe(100);
    expect(m.getCachedBlockCount()).toBe(2);
  });
});

describe('AuditGovernanceManager', () => {
  const change = { rowId: '1', colKey: 'price', before: 10, after: 12 };

  it('records entries in order with unique ids and timestamps', () => {
    const a = new AuditGovernanceManager();
    const e1 = a.record({ actor: 'user', action: 'cell-edit', summary: 'one', changes: [change] });
    const e2 = a.record({ actor: 'system', action: 'row-add', summary: 'two', changes: [] });
    const log = a.getLog();
    expect(log.map((e) => e.summary)).toEqual(['one', 'two']);
    expect(e1.id).not.toBe(e2.id);
    expect(log[1].timestamp).toBeGreaterThanOrEqual(log[0].timestamp);
  });

  it('hands out copies so returned logs, entries and inputs cannot rewrite history', () => {
    const a = new AuditGovernanceManager();
    const input = [{ ...change }];
    const rec = a.record({ actor: 'user', action: 'cell-edit', summary: 's', changes: input });
    input[0].after = 999;
    rec.summary = 'hacked';
    rec.changes[0].after = 123;
    const log = a.getLog();
    log[0].summary = 'tampered';
    log[0].changes[0].before = -1;
    log.pop();
    const fresh = a.getLog();
    expect(fresh).toHaveLength(1);
    expect(fresh[0].summary).toBe('s');
    expect(fresh[0].changes[0]).toEqual(change);
  });

  it('runs the proposal lifecycle: pending -> approved -> rolled back', () => {
    const a = new AuditGovernanceManager();
    const store: Record<string, unknown> = { '1:price': 10 };
    const apply = (r: string | number, c: string, v: unknown) => {
      store[`${r}:${c}`] = v;
    };
    const p = a.createAIProposal('Agent', 'raise price', [change]);
    expect(p.status).toBe('pending');
    expect(a.getLog().map((e) => e.action)).toEqual(['ai-proposal']);
    expect(a.getLog()[0].approved).toBe(false);

    expect(a.rollbackProposal(p.id, apply)).toBe(false); // cannot roll back a pending proposal
    expect(a.approveProposal(p.id, apply)).toBe(true);
    expect(store['1:price']).toBe(12);
    expect(a.approveProposal(p.id, apply)).toBe(false); // not twice
    expect(a.rollbackProposal(p.id, apply)).toBe(true);
    expect(store['1:price']).toBe(10);
    expect(a.rollbackProposal(p.id, apply)).toBe(false);

    expect(a.getProposals()[0].status).toBe('rolled-back');
    expect(a.getLog().map((e) => e.action)).toEqual(['ai-proposal', 'ai-approved', 'ai-rolled-back']);
    expect(a.getLog()[1].approved).toBe(true);
    expect(a.getLog()[2].rolledBack).toBe(true);
  });

  it('rejects a pending proposal without applying it and blocks later approval', () => {
    const a = new AuditGovernanceManager();
    const apply = vi.fn();
    const p = a.createAIProposal('Agent', 'x', [change]);
    expect(a.rejectProposal(p.id)).toBe(true);
    expect(a.rejectProposal(p.id)).toBe(false);
    expect(a.approveProposal(p.id, apply)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(a.getProposals()[0].status).toBe('rejected');
    expect(a.getLog()[1].summary).toBe('Rejected: x');
    expect(a.rejectProposal('missing')).toBe(false);
    expect(a.approveProposal('missing', apply)).toBe(false);
  });

  it('proposal objects are snapshots: mutating them does not change stored state', () => {
    const a = new AuditGovernanceManager();
    const p = a.createAIProposal('Agent', 'x', [change]);
    p.status = 'approved';
    p.changes[0].after = 'evil';
    const apply = vi.fn();
    a.getProposals()[0].changes.length = 0;
    expect(a.approveProposal(p.id, apply)).toBe(true);
    expect(apply).toHaveBeenCalledWith('1', 'price', 12);
  });

  it('undoes partially applied changes when applyChange throws and stays pending', () => {
    const a = new AuditGovernanceManager();
    const store: Record<string, unknown> = { a: 1, b: 2 };
    const p = a.createAIProposal('Agent', 'two edits', [
      { rowId: 'r', colKey: 'a', before: 1, after: 10 },
      { rowId: 'r', colKey: 'b', before: 2, after: 20 },
    ]);
    const flaky = (_r: string | number, c: string, v: unknown) => {
      if (c === 'b' && v === 20) throw new Error('write failed');
      store[c] = v;
    };
    expect(() => a.approveProposal(p.id, flaky)).toThrow('write failed');
    expect(store).toEqual({ a: 1, b: 2 });
    expect(a.getProposals()[0].status).toBe('pending');
    expect(a.getLog()).toHaveLength(1);
    // retry succeeds
    expect(a.approveProposal(p.id, (_r, c, v) => void (store[c] = v))).toBe(true);
    expect(store).toEqual({ a: 10, b: 20 });
  });

  it('rolls back several edits to the same cell in reverse order', () => {
    const a = new AuditGovernanceManager();
    const store = { v: 1 as unknown };
    const p = a.createAIProposal('Agent', 'chain', [
      { rowId: 'r', colKey: 'v', before: 1, after: 2 },
      { rowId: 'r', colKey: 'v', before: 2, after: 3 },
    ]);
    const apply = (_r: string | number, _c: string, v: unknown) => {
      store.v = v;
    };
    a.approveProposal(p.id, apply);
    expect(store.v).toBe(3);
    a.rollbackProposal(p.id, apply);
    expect(store.v).toBe(1);
  });

  it('generates distinct ids even within the same millisecond', () => {
    const a = new AuditGovernanceManager();
    const ids = new Set(Array.from({ length: 500 }, () => a.createAIProposal('x', 's', []).id));
    expect(ids.size).toBe(500);
  });
});

describe('pivot row ids', () => {
  interface Sale {
    id: string;
    region: string | null;
    revenue: number;
  }

  const mk = (data: Sale): GridRow<Sale> => ({ id: data.id, data, kind: 'data' });

  const cols: ColumnDef<Sale>[] = [
    { key: 'region', title: 'Region' },
    { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
  ];

  const cfg: PivotConfig = {
    enabled: true,
    rowGroupColumns: ['region'],
    pivotColumns: [],
    valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
    showRowTotals: false,
    showGrandTotal: false,
  };

  describe('audit: pivot row ids', () => {
    it('gives a null group and the literal "(Blank)" distinct row ids', () => {
      const res = buildPivotTable(
        [mk({ id: '1', region: null, revenue: 1 }), mk({ id: '2', region: '(Blank)', revenue: 2 })],
        cols,
        cfg
      );
      expect(res.rows).toHaveLength(2);
      const ids = res.rows.map((r) => r.id);
      expect(new Set(ids).size).toBe(2);
    });
  });
});

describe('enterprise data engine and I/O', () => {
  interface Sale {
    id: string;
    region: string;
    quarter: string;
    product: string;
    revenue: number;
    units: number;
  }

  const salesCols: ColumnDef<Sale>[] = [
    { key: 'region', title: 'Region' },
    { key: 'quarter', title: 'Quarter' },
    { key: 'product', title: 'Product' },
    { key: 'revenue', title: 'Revenue', dataType: 'currency', aggFunc: 'sum' },
    { key: 'units', title: 'Units', dataType: 'number', aggFunc: 'sum' },
  ];

  const salesData: Sale[] = [
    { id: '1', region: 'EMEA', quarter: 'Q1', product: 'Cloud', revenue: 120000, units: 12 },
    { id: '2', region: 'EMEA', quarter: 'Q2', product: 'Cloud', revenue: 180000, units: 18 },
    { id: '3', region: 'AMER', quarter: 'Q1', product: 'Cloud', revenue: 250000, units: 25 },
    { id: '4', region: 'AMER', quarter: 'Q2', product: 'AI', revenue: 310000, units: 31 },
  ];

  describe('Stage 4 — Enterprise Data Engine (Grouping, Tree, Pivot, Master-Detail, Span)', () => {
    it('performs multi-level row grouping with sum aggregations & expand/collapse', () => {
      const engine = new GridEngine<Sale>({
        rows: salesData,
        columns: salesCols,
        grouping: { columns: ['region'], defaultExpanded: true },
      });
      engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());

      const rows = engine.getState().visibleRows;
      // 2 group rows + 4 leaf rows = 6
      expect(rows).toHaveLength(6);
      const emeaGroup = rows.find((r) => r.kind === 'group' && r.groupValue === 'EMEA');
      expect(emeaGroup?.data.revenue).toBe(300000);
      expect(emeaGroup?.groupChildCount).toBe(2);

      // Collapse EMEA
      engine.toggleGroupExpanded(emeaGroup!.groupKey!);
      expect(engine.getState().visibleRows).toHaveLength(4);
    });

    it('builds hierarchical tree data via getDataPath and supports collapsing nodes', () => {
      interface NodeRec {
        id: string;
        path: string[];
        size: number;
      }
      const treeRows: NodeRec[] = [
        { id: '1', path: ['src'], size: 0 },
        { id: '2', path: ['src', 'core'], size: 0 },
        { id: '3', path: ['src', 'core', 'engine.ts'], size: 42 },
        { id: '4', path: ['src', 'react', 'Grid.tsx'], size: 88 },
      ];
      const engine = new GridEngine<NodeRec>({
        rows: treeRows,
        columns: [
          { key: 'id', title: 'ID' },
          { key: 'size', title: 'Size' },
        ],
        treeData: {
          enabled: true,
          getDataPath: (d) => d.path,
          defaultExpanded: true,
        },
      });
      engine.registerPipelineHook(createEnterprisePipelineHook<NodeRec>());

      // Includes synthesized intermediate 'src/react' folder node -> 5 rows total
      expect(engine.getState().visibleRows).toHaveLength(5);
      engine.toggleTreeNodeExpanded('1'); // collapse 'src'
      expect(engine.getState().visibleRows).toHaveLength(1);
    });

    it('builds dynamic pivot tables with row totals and grand totals', () => {
      const engine = new GridEngine<Sale>({ rows: salesData, columns: salesCols });
      const pivot = buildPivotTable(engine.getState().rawRows, salesCols, {
        enabled: true,
        rowGroupColumns: ['region'],
        pivotColumns: ['quarter'],
        valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
        showRowTotals: true,
        showGrandTotal: true,
      });

      // Columns: region, Q1, Q2, Total Revenue
      expect(pivot.columns).toHaveLength(4);
      // Rows: EMEA, AMER, Grand Total
      expect(pivot.rows).toHaveLength(3);
      const grandTotal = pivot.rows[2].data as Record<string, unknown>;
      expect(grandTotal['pivot::TOTAL::revenue::sum']).toBe(860000);
    });

    it('interleaves master-detail rows when expanded and resolves colSpan/rowSpan', () => {
      const engine = new GridEngine<Sale>({
        rows: salesData,
        columns: [
          { ...salesCols[0], colSpan: (_, idx) => (idx === 0 ? 2 : 1) },
          ...salesCols.slice(1),
        ],
        masterDetail: { enabled: true, detailHeight: 200 },
      });
      engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());

      engine.toggleMasterRowExpanded('1');
      const vis = engine.getState().visibleRows;
      expect(vis[1].kind).toBe('detail');
      expect(vis[1].masterRowId).toBe('1');
      expect(vis[1].height).toBe(200);

      const spans = resolveCellSpans(engine.getState().rawRows, engine.getState().columns);
      expect(spans.get('0:0')).toEqual({ colSpan: 2, rowSpan: 1, covered: false });
      expect(spans.get('0:1')?.covered).toBe(true);
    });

    it('caches blocks with LRU eviction and deduplicates requests in ServerSideRowModel', async () => {
      const getRows = vi.fn(async (req) => ({
        rows: Array.from({ length: req.endRow - req.startRow }, (_, i) => ({
          id: req.startRow + i,
          name: `Row ${req.startRow + i}`,
        })),
        totalRows: 1_000_000,
      }));

      const ssrm = new ServerSideRowModel({ getRows, blockSize: 50, maxCachedBlocks: 2 });
      const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: [] };

      // Parallel requests for same range should deduplicate to 1 call
      await Promise.all([
        ssrm.ensureRangeLoaded(0, 40, query),
        ssrm.ensureRangeLoaded(10, 45, query),
      ]);
      expect(getRows).toHaveBeenCalledTimes(1);
      expect(ssrm.getTotalRows()).toBe(1_000_000);
      expect(ssrm.getRow(25)?.data.name).toBe('Row 25');

      // Load 2 more blocks -> LRU evicts oldest so cache stays at maxCachedBlocks = 2
      await ssrm.ensureRangeLoaded(50, 99, query);
      await ssrm.ensureRangeLoaded(100, 149, query);
      expect(ssrm.getCachedBlockCount()).toBe(2);
    });

    it('supports governed AI proposals with approval, audit log, and one-click rollback', () => {
      const engine = new GridEngine<Sale>({ rows: salesData, columns: salesCols });
      const gov = new AuditGovernanceManager();

      const prop = gov.createAIProposal('Pricing Agent', 'Apply 10% Q2 uplift', [
        { rowId: '2', colKey: 'revenue', before: 180000, after: 198000 },
      ]);
      expect(prop.status).toBe('pending');
      expect(engine.getState().rawRows[1].data.revenue).toBe(180000);

      gov.approveProposal(prop.id, (r, c, v) => engine.updateCell(r, c, v));
      expect(engine.getState().rawRows[1].data.revenue).toBe(198000);

      gov.rollbackProposal(prop.id, (r, c, v) => engine.updateCell(r, c, v));
      expect(engine.getState().rawRows[1].data.revenue).toBe(180000);
      expect(gov.getLog()).toHaveLength(3);
    });
  });

  describe('Stage 4 — I/O Engine (CSV, JSON, Native .xlsx) & Migration Adapters', () => {
    it('round-trips RFC 4180 CSV with quotes and commas, exports JSON and valid .xlsx ZIP', () => {
      const engine = new GridEngine<Sale>({
        rows: [
          { id: '1', region: 'EMEA, UK', quarter: 'Q1', product: 'Cloud "Pro"', revenue: 1200, units: 5 },
        ],
        columns: salesCols,
      });

      const csv = exportToCSV(engine.getState().visibleRows, salesCols);
      const parsed = importFromCSV(csv);
      expect(parsed.headers).toEqual(['Region', 'Quarter', 'Product', 'Revenue', 'Units']);
      expect(parsed.records[0].Region).toBe('EMEA, UK');
      expect(parsed.records[0].Product).toBe('Cloud "Pro"');

      const json = JSON.parse(exportToJSON(engine.getState().visibleRows, salesCols));
      expect(json[0].revenue).toBe(1200);

      const xlsx = exportToXlsxBytes(engine.getState().visibleRows, salesCols, { sheetName: 'Sales' });
      // ZIP magic header: PK\x03\x04
      expect(xlsx[0]).toBe(0x50);
      expect(xlsx[1]).toBe(0x4b);
      expect(xlsx[2]).toBe(0x03);
      expect(xlsx[3]).toBe(0x04);
      expect(xlsx.length).toBeGreaterThan(500);
    });

    it('converts AG Grid, Ace Grid, and MUI DataGrid configs seamlessly', () => {
      const ag = fromAgGridOptions({
        columnDefs: [
          { field: 'company', headerName: 'Company', pinned: 'left', sortable: true },
          { field: 'arr', headerName: 'ARR', aggFunc: 'sum' },
        ],
        rowData: [{ company: 'Acme', arr: 500000 }],
        pagination: true,
        paginationPageSize: 25,
      });
      expect(ag.columns[0].pinned).toBe('left');
      expect(ag.pagination?.pageSize).toBe(25);

      const ace = fromAceGridOptions({
        columns: [{ key: 'company', title: 'Company', editable: true }],
        rows: [{ company: 'HelioBank' }],
      });
      expect(ace.columns[0].editable).toBe(true);

      const mui = fromMuiDataGridColumns([
        { field: 'revenue', headerName: 'Revenue', type: 'number', width: 140 },
      ]);
      expect(mui[0].dataType).toBe('number');
      expect(mui[0].title).toBe('Revenue');
    });
  });
});
