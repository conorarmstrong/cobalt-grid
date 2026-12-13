import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef, computeFacets, generateStateSchema, fetchAllServerRows } from '../index';

interface Sale {
  id: string;
  region: string;
  team: string;
  revenue: number;
}

const data: Sale[] = [
  { id: '1', region: 'EMEA', team: 'A', revenue: 100 },
  { id: '2', region: 'AMER', team: 'A', revenue: 50 },
  { id: '3', region: 'EMEA', team: 'B', revenue: 25 },
];
const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];

function make(options: Record<string, unknown>) {
  const engine = new GridEngine<Sale>({ rows: data, columns, ...options });
  engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return engine;
}
const view = (e: GridEngine<Sale>) => e.getState().visibleRows.map((r) => (r.kind === 'group' ? `G:${String(r.groupValue)}` : r.id));

describe('expandAll, collapseAll and expandToLevel', () => {
  const grouping = { columns: ['region', 'team'], expandedGroups: {}, defaultExpanded: true };

  it('collapses every group, then opens them all again', () => {
    const e = make({ grouping });
    e.collapseAll();
    expect(view(e)).toEqual(['G:EMEA', 'G:AMER']);
    e.expandAll();
    expect(view(e)).toEqual(['G:EMEA', 'G:A', '1', 'G:B', '3', 'G:AMER', 'G:A', '2']);
  });

  it('opens to a level', () => {
    const e = make({ grouping });
    e.expandToLevel(1);
    expect(view(e)).toEqual(['G:EMEA', 'G:A', 'G:B', 'G:AMER', 'G:A']);
    e.expandToLevel(2);
    expect(view(e)).toHaveLength(8);
  });

  it('forgets groups the user opened or closed before', () => {
    const e = make({ grouping });
    e.toggleGroupExpanded('region=EMEA');
    e.expandToLevel(1);
    expect(view(e)[1]).toBe('G:A');
  });

  it('lets a group opened after the call keep its own setting', () => {
    const e = make({ grouping });
    e.collapseAll();
    e.toggleGroupExpanded('region=AMER');
    expect(view(e)).toEqual(['G:EMEA', 'G:AMER', 'G:A']);
  });

  it('survives saving and restoring the state', () => {
    const e = make({ grouping });
    e.expandToLevel(1);
    const saved = e.serializeState();
    const f = make({ grouping });
    f.restoreState(saved);
    expect(view(f)).toEqual(view(e));
  });

  it('ignores a level that is not a number', () => {
    const e = make({ grouping });
    e.expandToLevel(NaN);
    expect(view(e)).toHaveLength(8);
  });

  it('works on tree data', () => {
    const rows = [
      { id: 'a', name: 'a', parent: '' },
      { id: 'b', name: 'b', parent: 'a' },
      { id: 'c', name: 'c', parent: 'b' },
    ];
    const e = new GridEngine<(typeof rows)[number]>({
      rows,
      columns: [{ key: 'name', title: 'Name' }],
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent' },
    });
    e.registerPipelineHook(createEnterprisePipelineHook());
    const ids = () => e.getState().visibleRows.map((r) => r.id);
    expect(ids()).toEqual(['a', 'b', 'c']);
    e.collapseAll();
    expect(ids()).toEqual(['a']);
    e.expandToLevel(1);
    expect(ids()).toEqual(['a', 'b']);
    e.expandAll();
    expect(ids()).toEqual(['a', 'b', 'c']);
  });
});

describe('expanding to a level and enterprise hooks', () => {
  const tick = () => new Promise((r) => setTimeout(r));
  type Row = { id: number; team: string; n: number };
  const rows: Row[] = [
    { id: 1, team: 'a', n: 1 },
    { id: 2, team: 'a', n: 2 },
    { id: 3, team: 'b', n: 3 },
  ];
  const columns = [
    { key: 'team', title: 'Team' },
    { key: 'n', title: 'N', dataType: 'number' as const },
  ];

  describe('expanding to a level', () => {
    it('opens a group closed by the level at the first click', () => {
      const e = new GridEngine<Row>({ columns, rows, grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true } });
      e.registerPipelineHook(createEnterprisePipelineHook<Row>());
      e.expandToLevel(0);
      const group = e.getState().processedRows.find((r) => r.kind === 'group')!;
      expect(group.isExpanded).toBe(false);
      e.toggleGroupExpanded(group.groupKey!);
      expect(e.getState().processedRows.find((r) => r.groupKey === group.groupKey)!.isExpanded).toBe(true);
    });
  });

  it('a paged server grid with no rows shows an empty page', async () => {
    const e = new GridEngine<Row>({ columns, pagination: { enabled: true, pageSize: 10, pageIndex: 0 }, serverSide: { paging: 'page', getRows: async () => ({ rows: [], totalRows: 0 }) } });
    e.ensureRowsLoaded(0, 9);
    await tick();
    expect(e.getState().visibleRows).toHaveLength(0);
  });

  it('an export from a server that sends short blocks loses no rows', async () => {
    const all = Array.from({ length: 230 }, (_, i) => ({ id: i, team: 't', n: i }));
    const source = { blockSize: 100, getRows: async (r: { startRow: number; endRow: number }) => ({ rows: all.slice(r.startRow, Math.min(r.endRow, r.startRow + 50)), totalRows: all.length }) };
    const out = await fetchAllServerRows(source as never, { sortModel: [], filters: [], quickSearch: '', groupColumns: [] } as never);
    expect(out.rows.map((r) => r.id)).toEqual(all.map((r) => r.id));
    expect(out.complete).toBe(true);
  });

  it('counts no values for a masked column', () => {
    const col = { key: 's', title: 'S', dataType: 'masked' as const };
    const f = computeFacets([{ id: 1, data: { s: 'secret' } }], [col], [], null, '', undefined, col);
    expect(f.counts.size).toBe(0);
  });

  it('a state schema offers relative dates and is valid with no columns', () => {
    const s = JSON.stringify(generateStateSchema([]));
    expect(s).not.toContain('"oneOf":[]');
    expect(JSON.stringify(generateStateSchema(columns))).toContain('relative');
  });

  it('ignores a detail height that is not a number', () => {
    const e = new GridEngine<Row>({ columns, rows, masterDetail: { enabled: true } });
    e.setDetailHeight(1, Number.NaN);
    expect(e.getState().masterDetail.measuredHeights?.has(1) ?? false).toBe(false);
  });

  it('a calculated column treats an id that starts with # as text', async () => {
    const { compileExpression } = await import('../expression.js');
    const c = compileExpression('{id} & " paid"', (k) => (k === 'id' ? 'id' : undefined));
    expect(c.ok && c.evaluate(() => '#1001')).toBe('#1001 paid');
  });
});
