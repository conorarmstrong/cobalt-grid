import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ServerBlockResponse, type ColumnDef } from '../index';

interface Rec {
  id: string;
  dept: string | null;
  team: string;
  n: number;
}

// 9 rows in dept a (teams x and y), 4 in dept b, 2 with no dept
function makeRows(): Rec[] {
  const rows: Rec[] = [];
  for (let i = 0; i < 9; i++) rows.push({ id: `a${i}`, dept: 'a', team: i < 5 ? 'x' : 'y', n: i });
  for (let i = 0; i < 4; i++) rows.push({ id: `b${i}`, dept: 'b', team: 'x', n: 100 + i });
  for (let i = 0; i < 2; i++) rows.push({ id: `c${i}`, dept: null, team: 'z', n: 200 + i });
  return rows;
}

const cols: ColumnDef<Rec>[] = [
  { key: 'dept', title: 'Dept' },
  { key: 'team', title: 'Team' },
  { key: 'n', title: 'N', aggFunc: 'sum' },
];

/** A server that groups what it holds and answers at once. */
function groupingServer(opts: { grouped?: boolean } = {}) {
  const data = makeRows();
  const calls: ServerBlockRequest[] = [];
  const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
    calls.push(req);
    const keys = req.groupKeys ?? [];
    if (opts.grouped === false || req.groupColumns.length === 0) {
      const all = data.slice(req.startRow, req.endRow);
      return { rows: all, totalRows: data.length };
    }
    let rows = data;
    keys.forEach((k, i) => {
      rows = rows.filter((r) => ((r as never)[req.groupColumns[i]] ?? null) === k);
    });
    if (keys.length < req.groupColumns.length) {
      const col = req.groupColumns[keys.length] as 'dept' | 'team';
      const map = new Map<string | null, Rec[]>();
      for (const r of rows) {
        const k = r[col] ?? null;
        map.set(k, [...(map.get(k) ?? []), r]);
      }
      const groups = [...map.entries()]
        .sort((a, b) => (a[0] === null ? 1 : b[0] === null ? -1 : a[0] < b[0] ? -1 : 1))
        .map(([key, members]) => ({
          key,
          count: members.length,
          ...(req.aggregates?.length ? { aggregates: { n: members.reduce((s, m) => s + m.n, 0) } } : {}),
        }));
      return { rows: [], groups: groups.slice(req.startRow, req.endRow), totalRows: groups.length };
    }
    return { rows: rows.slice(req.startRow, req.endRow), totalRows: rows.length };
  });
  return { getRows, calls, data };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

async function ready(columns: string[], blockSize = 100, opts?: { grouped?: boolean }) {
  const s = groupingServer(opts);
  const e = new GridEngine<Rec>({
    columns: cols,
    rows: [],
    serverSide: { getRows: s.getRows, blockSize },
    getRowId: (r) => r.id,
    grouping: { columns },
  });
  await flush();
  const rows = () => e.getState().visibleRows;
  const open = async (groupKey: string) => {
    e.toggleGroupExpanded(groupKey);
    await flush();
  };
  return { e, s, rows, open };
}

describe('server-side groups', () => {
  it('asks for the outermost level only and shows collapsed group rows with counts', async () => {
    const { e, s, rows } = await ready(['dept']);
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]).toMatchObject({ groupColumns: ['dept'], groupKeys: [], startRow: 0 });
    const r = rows();
    expect(r.map((x) => [x.kind, x.groupValue, x.groupChildCount, x.isExpanded])).toEqual([
      ['group', 'a', 9, false],
      ['group', 'b', 4, false],
      ['group', null, 2, false],
    ]);
    expect(r[0]).toMatchObject({ id: 'group::dept="a"', groupKey: 'dept="a"', groupField: 'dept', depth: 0, hasChildren: true });
    expect(r[0].data.dept).toBe('a');
    expect(e.getState().totalRowCount).toBe(3);
    e.destroy();
  });

  it('passes aggregates for columns with a built-in aggFunc and shows them on the group row', async () => {
    const { e, s, rows } = await ready(['dept']);
    expect(s.calls[0].aggregates).toEqual([{ colKey: 'n', fn: 'sum' }]);
    expect(rows()[1].data.n).toBe(406);
    e.destroy();
  });

  it('opening a group shows skeleton rows at once, then loads only that group', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    s.calls.length = 0;
    e.toggleGroupExpanded('dept="a"');
    expect(rows()).toHaveLength(3 + 9);
    expect(rows()[1]).toBeUndefined();
    await flush();
    expect(s.calls.map((c) => c.groupKeys)).toEqual([['a']]);
    expect(rows().slice(1, 10).map((r) => [r.id, r.kind, r.depth])).toEqual(
      Array.from({ length: 9 }, (_, i) => [`a${i}`, 'data', 1])
    );
    expect(rows()[10].groupKey).toBe('dept="b"');
    await open('dept="a"');
    expect(rows()).toHaveLength(3);
    e.destroy();
  });

  it('keeps a closed group in cache, so opening it again asks for nothing', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="a"');
    await open('dept="a"');
    s.calls.length = 0;
    await open('dept="a"');
    expect(s.calls).toHaveLength(0);
    expect(rows()).toHaveLength(12);
    e.destroy();
  });

  it('opens a second level inside a first, one request per open group', async () => {
    const { e, s, rows, open } = await ready(['dept', 'team']);
    await open('dept="a"');
    expect(rows().map((r) => [r.kind, r.groupValue, r.groupChildCount, r.depth]).slice(0, 3)).toEqual([
      ['group', 'a', 9, 0],
      ['group', 'x', 5, 1],
      ['group', 'y', 4, 1],
    ]);
    s.calls.length = 0;
    await open('dept="a"::team="y"');
    expect(s.calls.map((c) => c.groupKeys)).toEqual([['a', 'y']]);
    const r = rows();
    expect(r[3].id).toBe('a5');
    expect(r[3].depth).toBe(2);
    e.destroy();
  });

  it('opens the null group with a null key', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    s.calls.length = 0;
    await open('dept=null');
    expect(s.calls.map((c) => c.groupKeys)).toEqual([[null]]);
    expect(rows().map((r) => r.id).slice(3)).toEqual(['c0', 'c1']);
    e.destroy();
  });

  it('loads a big group block by block, as the viewport reaches them', async () => {
    const { e, s, rows, open } = await ready(['dept'], 4);
    await open('dept="a"');
    // group a has 9 rows: blocks of 4, 4, 1. Only the first is in the viewport range.
    expect(s.calls.filter((c) => c.groupKeys?.[0] === 'a').map((c) => c.startRow)).toEqual([0]);
    expect(rows()).toHaveLength(12);
    expect(rows()[6]).toBeUndefined();
    s.calls.length = 0;
    e.ensureRowsLoaded(6, 9);
    await flush();
    expect(s.calls.map((c) => [c.groupKeys, c.startRow])).toEqual([[['a'], 4], [['a'], 8]]);
    expect(rows()[6]?.id).toBe('a5');
    e.destroy();
  });

  it('marks the groups on a path stale and refetches only those in view', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="a"');
    await open('dept=null');
    s.calls.length = 0;
    s.data.push({ id: 'a9', dept: 'a', team: 'y', n: 9 });
    e.markServerGroupsStale([['a']]);
    await flush();
    // the outermost level (count of a) and the leaf rows of a. The null group is untouched.
    expect(s.calls.map((c) => c.groupKeys).sort()).toEqual([[], ['a']]);
    expect(rows()[0].groupChildCount).toBe(10);
    expect(rows().filter((r) => r.kind === 'data').map((r) => r.id)).toContain('a9');
    expect(e.getServerSideInfo().staleBlocks).toBe(0);
    e.destroy();
  });

  it('refetches a stale group that is out of view when it comes into view', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="b"');
    e.ensureRowsLoaded(0, 1);
    await flush();
    s.calls.length = 0;
    e.markServerGroupsStale([['b']]);
    await flush();
    expect(s.calls.map((c) => c.groupKeys)).toEqual([[]]);
    expect(e.getServerSideInfo().staleBlocks).toBe(1);
    // old rows of b are still there
    expect(rows().filter((r) => r.kind === 'data')).toHaveLength(4);
    e.ensureRowsLoaded(0, 8);
    await flush();
    expect(s.calls.map((c) => c.groupKeys)).toEqual([[], ['b']]);
    expect(e.getServerSideInfo().staleBlocks).toBe(0);
    e.destroy();
  });

  it('marking every level stale with no paths refetches what is in view', async () => {
    const { e, s, open } = await ready(['dept']);
    await open('dept="a"');
    s.calls.length = 0;
    e.markServerGroupsStale();
    await flush();
    expect(s.calls.map((c) => c.groupKeys).sort()).toEqual([[], ['a']]);
    e.destroy();
  });

  it('refreshServerBranch refetches one branch, its inner levels and its count, and leaves the rest', async () => {
    const { e, s, rows, open } = await ready(['dept', 'team']);
    await open('dept="a"');
    await open('dept="a"::team="x"');
    await open('dept="b"');
    s.calls.length = 0;
    s.data.push({ id: 'a9', dept: 'a', team: 'x', n: 9 });
    e.refreshServerBranch(['a']);
    await flush();
    expect(s.calls.map((c) => c.groupKeys).sort()).toEqual([[], ['a'], ['a', 'x']]);
    expect(rows()[0].groupChildCount).toBe(10);
    expect(e.getServerSideInfo().staleBlocks).toBe(0);
    expect(rows().filter((r) => r.kind === 'data').map((r) => r.id)).toContain('a9');
    e.destroy();
  });

  it('refreshServerBranch on a closed branch waits until it is in view, and keeps its old rows', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="b"');
    e.ensureRowsLoaded(0, 1);
    await flush();
    s.calls.length = 0;
    e.refreshServerBranch(['b']);
    await flush();
    expect(s.calls.map((c) => c.groupKeys)).toEqual([[]]);
    expect(rows().filter((r) => r.kind === 'data')).toHaveLength(4);
    e.destroy();
  });

  it('a pushed change to a group count shows without moving the open groups', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="a"');
    s.data.splice(0, 1);
    e.markServerGroupsStale([['a']]);
    await flush();
    expect(rows()[0].groupChildCount).toBe(8);
    expect(rows()[0].isExpanded).toBe(true);
    expect(rows().filter((r) => r.kind === 'data')).toHaveLength(8);
    e.destroy();
  });

  it('a sort change drops the open levels and starts again from the top', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="a"');
    s.calls.length = 0;
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    await flush();
    expect(s.calls[0]).toMatchObject({ groupKeys: [], startRow: 0 });
    expect(s.calls.every((c) => c.sortModel[0]?.colKey === 'n')).toBe(true);
    // the group is still open in state, so its rows load again
    expect(s.calls.map((c) => c.groupKeys)).toEqual([[], ['a']]);
    expect(rows()).toHaveLength(12);
    e.destroy();
  });

  it('changing the group columns resets to the new outermost level', async () => {
    const { e, s, rows } = await ready(['dept']);
    s.calls.length = 0;
    e.setGrouping({ columns: ['team'] });
    await flush();
    expect(s.calls[0]).toMatchObject({ groupColumns: ['team'], groupKeys: [] });
    expect(rows().map((r) => r.groupValue)).toEqual(['x', 'y', 'z']);
    e.destroy();
  });

  it('clearing the group columns goes back to flat rows', async () => {
    const { e, s, rows } = await ready(['dept']);
    s.calls.length = 0;
    e.setGrouping({ columns: [] });
    await flush();
    expect(s.calls[0].groupColumns).toEqual([]);
    expect(s.calls[0].groupKeys).toBeUndefined();
    expect(rows()).toHaveLength(15);
    expect(rows()[0].kind).toBe('data');
    e.destroy();
  });

  it('a refresh keeps the open groups and refetches them', async () => {
    const { e, s, rows, open } = await ready(['dept']);
    await open('dept="a"');
    s.calls.length = 0;
    e.refreshServerSide();
    await flush();
    expect(s.calls.map((c) => c.groupKeys)).toEqual([[], ['a']]);
    expect(rows()).toHaveLength(12);
    e.destroy();
  });

  it('a server that ignores grouping and returns flat rows still shows them', async () => {
    const { e, rows } = await ready(['dept'], 100, { grouped: false });
    expect(rows()).toHaveLength(15);
    expect(rows().every((r) => r.kind === 'data')).toBe(true);
    e.destroy();
  });

  it('updates a loaded leaf row of an open group in place', async () => {
    const { e, rows, open } = await ready(['dept']);
    await open('dept="b"');
    expect(e.updateServerRow('b1', { team: 'q' })).toBe(true);
    expect(rows().find((r) => r.id === 'b1')?.data.team).toBe('q');
    e.destroy();
  });

  it('finds rows by key after blocks come and go', async () => {
    const { e, rows, open } = await ready(['dept']);
    await open('dept="b"');
    expect(e.updateServerRow('b1', { team: 'q' })).toBe(true);
    expect(e.updateServerRow('nope', { team: 'q' })).toBe(false);
    await open('dept="a"');
    expect(e.updateServerRow('a3', { team: 'w' })).toBe(true);
    expect(e.updateServerRow('b2', { team: 'v' })).toBe(true);
    expect(rows().find((r) => r.id === 'a3')?.data.team).toBe('w');
    expect(rows().find((r) => r.id === 'b2')?.data.team).toBe('v');
    e.refreshServerSide();
    await flush();
    expect(e.updateServerRow('a3', { team: 'again' })).toBe(true);
    expect(rows().find((r) => r.id === 'a3')?.data.team).toBe('again');
    expect(rows().find((r) => r.id === 'b1')?.data.team).toBe('x');
    e.destroy();
  });

  it('a failed group request sets the error and a later request retries it', async () => {
    const { e, s, rows } = await ready(['dept']);
    s.getRows.mockImplementationOnce(async () => {
      throw new Error('down');
    });
    e.toggleGroupExpanded('dept="a"');
    await flush();
    expect(e.getState().serverSide.error).toBe('down');
    expect(rows()).toHaveLength(12);
    e.ensureRowsLoaded(0, 11);
    await flush();
    expect(e.getState().serverSide.error).toBeNull();
    expect(rows()[1]?.id).toBe('a0');
    e.destroy();
  });
});
