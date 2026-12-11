import { describe, expect, it } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, computeFacets, generateStateSchema, fetchAllServerRows } from '../index.js';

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
