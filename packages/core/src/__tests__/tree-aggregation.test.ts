import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef, type GridRow } from '../index';
import { buildTreeRows } from '../enterprise-engine.js';

interface Node {
  id: string;
  path?: string[];
  parent?: string | null;
  size?: number | null;
  label?: string;
}

const n = (data: Node): GridRow<Node> => ({ id: data.id, data, kind: 'data' });

const cols: ColumnDef<Node>[] = [
  { key: 'label', title: 'Label' },
  { key: 'size', title: 'Size', dataType: 'number', aggFunc: 'sum' },
];

const pathCfg = { enabled: true, aggregate: true, getDataPath: (d: Node) => d.path ?? [] };
const idCfg = { enabled: true, aggregate: true, idField: 'id' as const, parentIdField: 'parent' as const };

const sizeOf = (out: GridRow<Node>[], id: string) => out.find((r) => r.id === id)!.data.size;

describe('tree aggregation: opt-in', () => {
  const rows = [
    n({ id: 'a', parent: null, size: 100 }),
    n({ id: 'b', parent: 'a', size: 1 }),
    n({ id: 'c', parent: 'a', size: 2 }),
  ];

  it('does nothing unless aggregate is true', () => {
    const base = buildTreeRows(rows, { ...idCfg, aggregate: undefined }, cols);
    expect(buildTreeRows(rows, { ...idCfg, aggregate: false }, cols)).toEqual(base);
    expect(buildTreeRows(rows, idCfg)).toEqual(base);
    expect(sizeOf(base, 'a')).toBe(100);
  });

  it('does nothing when no column has an aggFunc', () => {
    const plain: ColumnDef<Node>[] = [{ key: 'size', title: 'Size' }];
    expect(sizeOf(buildTreeRows(rows, idCfg, plain), 'a')).toBe(100);
  });

  it('does not mutate input rows or their data', () => {
    buildTreeRows(rows, idCfg, cols);
    expect(rows[0].data.size).toBe(100);
    expect(rows[0].depth).toBeUndefined();
  });

  it('the engine option defaults to off', () => {
    const e = new GridEngine<Node>({ rows: rows.map((r) => r.data), columns: cols, treeData: { enabled: true, idField: 'id', parentIdField: 'parent' } });
    expect(e.getState().treeData.aggregate).toBe(false);
  });
});

describe('tree aggregation: parent id trees', () => {
  const rows = [
    n({ id: 'root', parent: null, size: 1000 }),
    n({ id: 'x', parent: 'root', size: 999 }),
    n({ id: 'x1', parent: 'x', size: 1 }),
    n({ id: 'x2', parent: 'x', size: 2 }),
    n({ id: 'y', parent: 'root', size: 4 }),
    n({ id: 'lone', parent: null, size: 7 }),
  ];

  it('rolls leaf values up every level and ignores the parent own value', () => {
    const out = buildTreeRows(rows, idCfg, cols);
    expect(sizeOf(out, 'x')).toBe(3);
    expect(sizeOf(out, 'root')).toBe(7);
    expect(sizeOf(out, 'y')).toBe(4);
    expect(sizeOf(out, 'x1')).toBe(1);
    expect(sizeOf(out, 'lone')).toBe(7);
  });

  it('still counts rows hidden under a collapsed parent', () => {
    const out = buildTreeRows(rows, { ...idCfg, expandedIds: { root: false } }, cols);
    expect(out.map((r) => r.id)).toEqual(['root', 'lone']);
    expect(sizeOf(out, 'root')).toBe(7);
    const inner = buildTreeRows(rows, { ...idCfg, expandedIds: { x: false } }, cols);
    expect(sizeOf(inner, 'root')).toBe(7);
    expect(sizeOf(inner, 'x')).toBe(3);
  });

  it('emits the same rows in the same order as without aggregation', () => {
    const cfg = { ...idCfg, expandedIds: { x: false } };
    const a = buildTreeRows(rows, cfg, cols).map((r) => [r.id, r.depth, r.parentId, r.hasChildren, r.isExpanded]);
    const b = buildTreeRows(rows, { ...cfg, aggregate: false }, cols).map((r) => [r.id, r.depth, r.parentId, r.hasChildren, r.isExpanded]);
    expect(a).toEqual(b);
  });

  it('terminates on cycles and keeps every row', () => {
    const cyc = [
      n({ id: 'p', parent: 'q', size: 1 }),
      n({ id: 'q', parent: 'p', size: 2 }),
      n({ id: 'k', parent: 'q', size: 5 }),
    ];
    const out = buildTreeRows(cyc, idCfg, cols);
    expect(out.map((r) => r.id).sort()).toEqual(['k', 'p', 'q']);
    expect(out.find((r) => r.id === 'k')!.data.size).toBe(5);
  });

  it('handles a 50,000 deep chain with a leaf at the bottom', () => {
    const chain = Array.from({ length: 50_000 }, (_, i) =>
      n({ id: `n${i}`, parent: i === 0 ? null : `n${i - 1}`, size: i === 49_999 ? 9 : 100 })
    );
    const out = buildTreeRows(chain, idCfg, cols);
    expect(out).toHaveLength(50_000);
    expect(sizeOf(out, 'n0')).toBe(9);
    expect(sizeOf(out, 'n25000')).toBe(9);
  });
});

describe('tree aggregation: path trees', () => {
  const rows = [
    n({ id: '1', path: ['src'], size: 500 }),
    n({ id: '2', path: ['src', 'core', 'a.ts'], size: 10 }),
    n({ id: '3', path: ['src', 'core', 'b.ts'], size: 20 }),
    n({ id: '4', path: ['src', 'react', 'c.tsx'], size: 5 }),
    n({ id: '5', path: ['docs', 'readme.md'], size: 1 }),
    n({ id: '6', path: [], size: 3 }),
  ];

  it('aggregates onto real parents and filler nodes', () => {
    const out = buildTreeRows(rows, pathCfg, cols);
    expect(sizeOf(out, '1')).toBe(35);
    expect(sizeOf(out, 'tree::src/core')).toBe(30);
    expect(sizeOf(out, 'tree::src/react')).toBe(5);
    expect(sizeOf(out, 'tree::docs')).toBe(1);
    expect(sizeOf(out, '2')).toBe(10);
    expect(sizeOf(out, '6')).toBe(3);
  });

  it('filler rows keep their label', () => {
    const out = buildTreeRows(rows, pathCfg, cols);
    const filler = out.find((r) => r.id === 'tree::src/core')!;
    expect(filler.kind).toBe('group');
    expect((filler.data as Node & { name: string }).name).toBe('core');
  });

  it('counts collapsed branches', () => {
    const out = buildTreeRows(rows, { ...pathCfg, defaultExpanded: false }, cols);
    expect(out.map((r) => r.id)).toEqual(['1', 'tree::docs', '6']);
    expect(sizeOf(out, '1')).toBe(35);
  });

  it('rows sharing a path count as leaves of the parent', () => {
    const shared = [
      n({ id: 'p', path: ['a'], size: 100 }),
      n({ id: 'l1', path: ['a', 'b'], size: 1 }),
      n({ id: 'l2', path: ['a', 'b'], size: 2 }),
    ];
    const out = buildTreeRows(shared, pathCfg, cols);
    expect(sizeOf(out, 'p')).toBe(3);
    expect(sizeOf(out, 'l1')).toBe(1);
    expect(sizeOf(out, 'l2')).toBe(2);
  });
});

describe('tree aggregation: functions', () => {
  const rows = [
    n({ id: 'p', parent: null, size: 0 }),
    n({ id: 'a', parent: 'p', size: 4, label: 'x' }),
    n({ id: 'b', parent: 'p', size: 2, label: 'y' }),
    n({ id: 'c', parent: 'p', size: null, label: 'x' }),
    n({ id: 'd', parent: 'p', size: 6, label: 'z' }),
  ];
  const run = (aggFunc: ColumnDef<Node>['aggFunc'], key: 'size' | 'label' = 'size') =>
    buildTreeRows(rows, idCfg, [{ key, title: key, aggFunc }]).find((r) => r.id === 'p')!.data[key];

  it('matches the grouping built-ins', () => {
    expect(run('sum')).toBe(12);
    expect(run('avg')).toBe(4);
    expect(run('min')).toBe(2);
    expect(run('max')).toBe(6);
    expect(run('count')).toBe(3);
    expect(run('first')).toBe(4);
    expect(run('last')).toBe(6);
    expect(run('distinctCount', 'label')).toBe(3);
    expect(run('first', 'label')).toBe('x');
    expect(run('last', 'label')).toBe('z');
  });

  it('calls custom functions with the leaf values and leaf rows', () => {
    const seen: Array<{ values: unknown[]; ids: unknown[] }> = [];
    const out = buildTreeRows(rows, idCfg, [
      {
        key: 'size',
        title: 'Size',
        aggFunc: (values, leafRows) => {
          seen.push({ values, ids: leafRows.map((r) => r.id) });
          return values.length;
        },
      },
    ]);
    expect(sizeOf(out, 'p')).toBe(4);
    expect(seen).toEqual([{ values: [4, 2, null, 6], ids: ['a', 'b', 'c', 'd'] }]);
  });

  it('reads the column field and valueGetter, like grouping does', () => {
    const out = buildTreeRows(rows, idCfg, [
      { key: 'double', title: 'Double', field: 'size', aggFunc: 'sum', valueGetter: (r) => (r.data.size ?? 0) * 2 },
    ]);
    expect((out.find((r) => r.id === 'p')!.data as unknown as { size: number }).size).toBe(24);
  });
});

describe('tree aggregation: filtering and the engine', () => {
  const data: Node[] = [
    { id: 'root', parent: null, size: 0 },
    { id: 'a', parent: 'root', size: 1 },
    { id: 'b', parent: 'root', size: 10 },
    { id: 'c', parent: 'root', size: 100 },
  ];

  it('aggregates only the rows that pass the filter', () => {
    const e = new GridEngine<Node>({
      rows: data,
      columns: cols,
      treeData: { enabled: true, aggregate: true, idField: 'id', parentIdField: 'parent' },
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Node>());
    expect(e.getState().visibleRows.find((r) => r.id === 'root')!.data.size).toBe(111);
    e.setFilters([{ colKey: 'size', operator: 'lt', value: 50 }]);
    // root has size 0 so it passes; c is filtered out
    expect(e.getState().visibleRows.find((r) => r.id === 'root')!.data.size).toBe(11);
    e.setFilters([{ colKey: 'size', operator: 'gt', value: 5 }]);
    const ids = e.getState().visibleRows.map((r) => r.id);
    expect(ids).toEqual(['b', 'c']);
  });

  it('filler nodes in a path tree reflect only matching leaves', () => {
    const files: Node[] = [
      { id: '1', path: ['d', 'a'], size: 1 },
      { id: '2', path: ['d', 'b'], size: 10 },
      { id: '3', path: ['d', 'c'], size: 100 },
    ];
    const e = new GridEngine<Node>({
      rows: files,
      columns: cols,
      treeData: { enabled: true, aggregate: true, getDataPath: (d) => d.path ?? [] },
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Node>());
    expect(e.getState().visibleRows.find((r) => r.id === 'tree::d')!.data.size).toBe(111);
    e.setFilters([{ colKey: 'size', operator: 'gt', value: 5 }]);
    expect(e.getState().visibleRows.find((r) => r.id === 'tree::d')!.data.size).toBe(110);
  });

  it('toggling a node does not change aggregates', () => {
    const e = new GridEngine<Node>({
      rows: data,
      columns: cols,
      treeData: { enabled: true, aggregate: true, idField: 'id', parentIdField: 'parent' },
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Node>());
    e.toggleTreeNodeExpanded('root');
    const rows = e.getState().visibleRows;
    expect(rows.map((r) => r.id)).toEqual(['root']);
    expect(rows[0].data.size).toBe(111);
  });
});

describe('tree aggregation: random trees match a naive reference', () => {
  const prng = (seed: number) => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  const bySize = (r: GridRow<Node>) => r.data.size;
  const aggCols: ColumnDef<Node>[] = [
    { key: 'size', title: 'Size', aggFunc: 'sum' },
    { key: 'a', title: 'A', valueGetter: bySize, aggFunc: 'avg' },
    { key: 'b', title: 'B', valueGetter: bySize, aggFunc: 'min' },
    { key: 'c', title: 'C', valueGetter: bySize, aggFunc: 'max' },
    { key: 'd', title: 'D', valueGetter: bySize, aggFunc: 'count' },
    { key: 'e', title: 'E', valueGetter: bySize, aggFunc: 'distinctCount' },
    { key: 'f', title: 'F', valueGetter: bySize, aggFunc: 'first' },
    { key: 'g', title: 'G', valueGetter: bySize, aggFunc: 'last' },
    { key: 'h', title: 'H', valueGetter: bySize, aggFunc: (v) => v.length },
  ];
  const fields = ['size', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  for (let seed = 1; seed <= 25; seed++) {
    it(`parent id tree, seed ${seed}`, () => {
      const rnd = prng(seed);
      const count = 5 + Math.floor(rnd() * 60);
      const data: Node[] = [];
      for (let i = 0; i < count; i++) {
        data.push({
          id: `r${i}`,
          parent: i === 0 || rnd() < 0.15 ? null : `r${Math.floor(rnd() * i)}`,
          size: rnd() < 0.15 ? null : Math.floor(rnd() * 20),
        });
      }
      const expandedIds: Record<string, boolean> = {};
      for (const d of data) if (rnd() < 0.2) expandedIds[d.id] = false;

      const kids = new Map<string, Node[]>();
      for (const d of data) if (d.parent) kids.set(d.parent, [...(kids.get(d.parent) ?? []), d]);
      const leavesOf = (d: Node): Node[] => {
        const k = kids.get(d.id);
        return k ? k.flatMap(leavesOf) : [d];
      };

      const out = buildTreeRows(data.map(n), { ...idCfg, expandedIds }, aggCols);
      for (const row of out) {
        const k = kids.get(row.data.id);
        if (!k) continue;
        const vals = leavesOf(row.data).map((l) => l.size);
        const nums = vals.filter((v): v is number => typeof v === 'number');
        const got = row.data as unknown as Record<string, unknown>;
        const want: Record<string, unknown> = {
          size: nums.reduce((s, v) => s + v, 0),
          a: nums.length ? nums.reduce((s, v) => s + v, 0) / nums.length : null,
          b: nums.length ? Math.min(...nums) : null,
          c: nums.length ? Math.max(...nums) : null,
          d: nums.length,
          e: new Set(nums).size,
          f: vals[0],
          g: vals[vals.length - 1],
          h: vals.length,
        };
        for (const f of fields) {
          if (typeof want[f] === 'number' && f === 'a') expect(got[f] as number).toBeCloseTo(want[f] as number, 9);
          else expect(got[f], `${row.id} ${f}`).toEqual(want[f]);
        }
      }
    });

    it(`path tree, seed ${seed}`, () => {
      const rnd = prng(seed + 1000);
      const names = ['a', 'b', 'c'];
      const data: Node[] = [];
      const count = 5 + Math.floor(rnd() * 40);
      for (let i = 0; i < count; i++) {
        const len = 1 + Math.floor(rnd() * 4);
        data.push({
          id: `r${i}`,
          path: Array.from({ length: len }, () => names[Math.floor(rnd() * names.length)]),
          size: Math.floor(rnd() * 20),
        });
      }
      const out = buildTreeRows(data.map(n), { ...pathCfg, defaultExpanded: rnd() < 0.5 }, [aggCols[0]]);
      // reference: a row is a descendant if its path strictly extends the node path
      const primary = new Map<string, string>();
      for (const d of data) if (!primary.has(d.path!.join('\u0001'))) primary.set(d.path!.join('\u0001'), d.id);
      const isPrefix = (p: string[], q: string[]) => p.length < q.length && p.every((s, i) => s === q[i]);
      for (const row of out) {
        const path = row.treePath!;
        const below = data.filter((d) => isPrefix(path, d.path!));
        if (!row.hasChildren) continue;
        // leaves below: rows with no row strictly beneath them, plus later rows that
        // repeat a path (they sit beside the first one, not under it)
        const leaves = below.filter(
          (d) => !data.some((o) => isPrefix(d.path!, o.path!)) || primary.get(d.path!.join('\u0001')) !== d.id
        );
        const want = leaves.reduce((s, l) => s + (l.size ?? 0), 0);
        expect((row.data as Node).size, `${row.id}`).toBe(want);
      }
    });
  }
});

describe('tree aggregation: scale', () => {
  it('aggregates 100,000 rows in one pass', () => {
    const total = 100_000;
    const data: Node[] = [{ id: 'r0', parent: null, size: 0 }];
    for (let i = 1; i < total; i++) data.push({ id: `r${i}`, parent: `r${Math.floor((i - 1) / 4)}`, size: 1 });
    const start = performance.now();
    const out = buildTreeRows(data.map(n), idCfg, cols);
    const ms = performance.now() - start;
    expect(out).toHaveLength(total);
    const parents = new Set(data.map((d) => d.parent));
    const leaves = data.filter((d) => !parents.has(d.id)).length;
    expect(sizeOf(out, 'r0')).toBe(leaves);
    expect(ms).toBeLessThan(3000);
  });

  it('aggregates 100,000 path rows', () => {
    const data: Node[] = Array.from({ length: 100_000 }, (_, i) => ({
      id: `r${i}`,
      path: [`g${i % 10}`, `h${i % 100}`, `f${i}`],
      size: 1,
    }));
    const start = performance.now();
    const out = buildTreeRows(data.map(n), pathCfg, cols);
    const ms = performance.now() - start;
    expect(sizeOf(out, 'tree::g0')).toBe(10_000);
    expect(ms).toBeLessThan(3000);
  });
});
