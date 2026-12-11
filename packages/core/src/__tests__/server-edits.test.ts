import { describe, it, expect, vi } from 'vitest';
import {
  GridEngine,
  type ColumnDef,
  type ServerBlockRequest,
  type ServerBlockResponse,
  type ServerDataSource,
  type ServerEditResult,
  type ServerRowChange,
} from '../index';

interface Rec {
  id: string;
  n: number;
  tag: string;
}

const cols: ColumnDef<Rec>[] = [
  { key: 'n', title: 'N', dataType: 'number', editable: true },
  { key: 'tag', title: 'Tag', editable: true },
];

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function makeServer(total = 30, extra: Partial<ServerDataSource<Rec>> = {}) {
  const data: Rec[] = Array.from({ length: total }, (_, i) => ({ id: `r${i}`, n: i, tag: 'a' }));
  const gates: Array<{ changes: ServerRowChange<Rec>[]; resolve: (r?: ServerEditResult) => void; reject: (e: Error) => void }> = [];
  const updateRows = vi.fn(
    (changes: ServerRowChange<Rec>[]) =>
      new Promise<ServerEditResult | void>((resolve, reject) => {
        gates.push({ changes, resolve, reject });
      })
  );
  const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => ({
    rows: data.slice(req.startRow, req.endRow).map((r) => ({ ...r })),
    totalRows: data.length,
  }));
  const ds: ServerDataSource<Rec> = { getRows, updateRows, blockSize: 10, maxCachedBlocks: 2, ...extra };
  return { data, gates, updateRows, getRows, ds };
}

async function open(ds: ServerDataSource<Rec>) {
  const engine = new GridEngine<Rec>({ columns: cols, serverSide: ds });
  await flush();
  return engine;
}

const cell = (e: GridEngine<Rec>, id: string, key: keyof Rec) => (e.getRowById(id)?.data as Rec)[key];

describe('server-side editing', () => {
  it('stays read-only without updateRows', async () => {
    const { ds } = makeServer(30, { updateRows: undefined });
    const e = await open(ds);
    expect(e.getState().serverSide.editable).toBeUndefined();
    expect(e.updateCell('r1', 'n', 99)).toBe(false);
  });

  it('shows an edit at once as pending and confirms it', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    expect(e.getState().serverSide.editable).toBe(true);
    expect(e.updateCell('r1', 'n', 99)).toBe(true);
    expect(cell(e, 'r1', 'n')).toBe(99);
    expect(e.getState().visibleRows[1].data.n).toBe(99);
    expect(e.getState().pendingChanges.cells['r1::n']).toBe(true);
    expect(gates[0].changes).toEqual([{ id: 'r1', changes: { n: 99 }, row: { id: 'r1', n: 99, tag: 'a' } }]);
    gates[0].resolve();
    await flush();
    expect(e.getState().pendingChanges.cells['r1::n']).toBeUndefined();
    expect(cell(e, 'r1', 'n')).toBe(99);
  });

  it('sends one call for a batch of cells, one entry per row', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCells([
      { rowId: 'r1', colKey: 'n', value: 5 },
      { rowId: 'r1', colKey: 'tag', value: 'z' },
      { rowId: 'r2', colKey: 'n', value: 6 },
    ]);
    expect(gates).toHaveLength(1);
    expect(gates[0].changes.map((c) => [c.id, c.changes])).toEqual([
      ['r1', { n: 5, tag: 'z' }],
      ['r2', { n: 6 }],
    ]);
  });

  it('rolls back a refused cell with its reason, and keeps the rest', async () => {
    const { ds, gates } = makeServer();
    const onEditError = vi.fn();
    ds.onEditError = onEditError;
    const e = await open(ds);
    e.updateCells([
      { rowId: 'r1', colKey: 'n', value: 5 },
      { rowId: 'r2', colKey: 'n', value: 6 },
    ]);
    gates[0].resolve({ rejected: [{ id: 'r1', colKey: 'n', message: 'Too small', code: 'range' }] });
    await flush();
    expect(cell(e, 'r1', 'n')).toBe(1);
    expect(cell(e, 'r2', 'n')).toBe(6);
    const s = e.getState().pendingChanges;
    expect(s.cells).toEqual({});
    expect(s.rejections['r1::n']).toMatchObject({ message: 'Too small', code: 'range' });
    expect(onEditError).toHaveBeenCalledWith(expect.objectContaining({ kind: 'update', message: 'Too small', code: 'range' }));
  });

  it('rolls back a whole row when the refusal names no column, to the server value when given', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCells([
      { rowId: 'r1', colKey: 'n', value: 5 },
      { rowId: 'r1', colKey: 'tag', value: 'z' },
    ]);
    gates[0].resolve({ rejected: [{ id: 'r1', message: 'Locked' }] });
    await flush();
    expect(cell(e, 'r1', 'n')).toBe(1);
    expect(cell(e, 'r1', 'tag')).toBe('a');
    expect(e.getState().pendingChanges.rejections['r1::n'].message).toBe('Locked');
    expect(e.getState().pendingChanges.rejections['r1::tag'].message).toBe('Locked');

    e.updateCell('r2', 'n', 7);
    gates[1].resolve({ rejected: [{ id: 'r2', colKey: 'n', message: 'Clamped', value: 3 }] });
    await flush();
    expect(cell(e, 'r2', 'n')).toBe(3);
  });

  it('rolls back everything when the call fails', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCell('r1', 'n', 5);
    gates[0].reject(new Error('offline'));
    await flush();
    expect(cell(e, 'r1', 'n')).toBe(1);
    expect(e.getState().pendingChanges.rejections['r1::n'].message).toBe('offline');
  });

  it('sends a second edit to a cell after the first answers, and a refusal of the first keeps the second', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCell('r1', 'n', 5);
    e.updateCell('r1', 'n', 6);
    e.updateCell('r1', 'n', 7);
    expect(gates).toHaveLength(1);
    expect(cell(e, 'r1', 'n')).toBe(7);
    gates[0].resolve({ rejected: [{ id: 'r1', colKey: 'n', message: 'No' }] });
    await flush();
    // The newest value still shows and is sent next
    expect(cell(e, 'r1', 'n')).toBe(7);
    expect(e.getState().pendingChanges.cells['r1::n']).toBe(true);
    expect(gates).toHaveLength(2);
    expect(gates[1].changes[0].changes).toEqual({ n: 7 });
    // If that is refused too, the cell goes back to the value from before the first edit
    gates[1].resolve({ rejected: [{ id: 'r1', colKey: 'n', message: 'No again' }] });
    await flush();
    expect(cell(e, 'r1', 'n')).toBe(1);
  });

  it('lets edits to other cells go while one is in flight', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCell('r1', 'n', 5);
    e.updateCell('r2', 'n', 6);
    expect(gates).toHaveLength(2);
  });

  it('keeps a pending edit when its block leaves the cache and comes back', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCell('r1', 'n', 99);
    e.ensureRowsLoaded(10, 29);
    await flush();
    e.ensureRowsLoaded(20, 29);
    await flush();
    // maxCachedBlocks is 2, so block 0 is gone
    expect(e.getRowById('r1')).toBeUndefined();
    e.ensureRowsLoaded(0, 5);
    await flush();
    expect(cell(e, 'r1', 'n')).toBe(99);
    expect(e.getState().pendingChanges.cells['r1::n']).toBe(true);
    gates[0].resolve({ rejected: [{ id: 'r1', colKey: 'n', message: 'No' }] });
    await flush();
    e.ensureRowsLoaded(0, 5);
    // The refusal fell on a row that is cached again, so it is back to the server value
    expect(cell(e, 'r1', 'n')).toBe(1);
  });

  it('does not write over a cell whose edit was refused while its block was away', async () => {
    const { ds, gates } = makeServer();
    const e = await open(ds);
    e.updateCell('r1', 'n', 99);
    e.ensureRowsLoaded(10, 29);
    await flush();
    e.ensureRowsLoaded(20, 29);
    await flush();
    gates[0].resolve({ rejected: [{ id: 'r1', colKey: 'n', message: 'No' }] });
    await flush();
    e.ensureRowsLoaded(0, 5);
    await flush();
    expect(cell(e, 'r1', 'n')).toBe(1);
    expect(e.getState().pendingChanges.cells).toEqual({});
  });

  it('refetches blocks after an edit to a sorted column', async () => {
    const { ds, gates, getRows } = makeServer();
    const e = new GridEngine<Rec>({ columns: cols, serverSide: ds, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    await flush();
    getRows.mockClear();
    e.updateCell('r1', 'n', 99);
    gates[0].resolve();
    await flush();
    expect(getRows).toHaveBeenCalled();
  });

  it('does not refetch after an edit that cannot move a row', async () => {
    const { ds, gates, getRows } = makeServer();
    const e = await open(ds);
    getRows.mockClear();
    e.updateCell('r1', 'tag', 'q');
    gates[0].resolve();
    await flush();
    expect(getRows).not.toHaveBeenCalled();
  });

  it('adds rows through addRows, refetches and corrects the total', async () => {
    const { ds, data } = makeServer();
    const addRows = vi.fn(async (rows: Rec[]) => {
      data.push(...rows.map((r, i) => ({ ...r, id: `new${i}`, n: 100 })));
      return { totalRows: data.length };
    });
    ds.addRows = addRows;
    const e = await open(ds);
    expect(e.getState().totalRowCount).toBe(30);
    e.addRow({} as Rec, 3, 'ui');
    expect(addRows).toHaveBeenCalledWith([{}], { index: 3 });
    await flush();
    await flush();
    expect(e.getState().totalRowCount).toBe(31);
  });

  it('removes rows through removeRows with pending marks, refetching after', async () => {
    const { ds, data, getRows } = makeServer();
    let release!: () => void;
    const removeRows = vi.fn(
      (ids: Array<string | number>) =>
        new Promise<void>((resolve) => {
          release = () => {
            for (const id of ids) data.splice(data.findIndex((r) => r.id === id), 1);
            resolve();
          };
        })
    );
    ds.removeRows = removeRows;
    const e = await open(ds);
    e.setSelectedRowIds(['r1']);
    e.removeRows(['r1', 'r2'], 'ui');
    expect(e.getState().pendingChanges.rows['r1']).toBe(true);
    getRows.mockClear();
    release();
    await flush();
    await flush();
    expect(e.getState().pendingChanges.rows).toEqual({});
    expect(getRows).toHaveBeenCalled();
    expect(e.getState().totalRowCount).toBe(28);
    expect(e.getState().selectedRowIds.has('r1')).toBe(false);
  });

  it('reports a refused remove on the row', async () => {
    const { ds } = makeServer();
    const onEditError = vi.fn();
    ds.onEditError = onEditError;
    ds.removeRows = async () => ({ rejected: [{ id: 'r1', message: 'In use' }] });
    const e = await open(ds);
    e.removeRows(['r1', 'r2'], 'ui');
    await flush();
    expect(e.getState().pendingChanges.rejections['r1'].message).toBe('In use');
    expect(e.getState().pendingChanges.rows).toEqual({});
    expect(onEditError).toHaveBeenCalledWith(expect.objectContaining({ kind: 'remove', message: 'In use' }));
  });

  it('edits rows inside a server-side group', async () => {
    const { ds, gates } = makeServer();
    ds.getRows = async (req) =>
      req.groupKeys && req.groupKeys.length === 0
        ? { rows: [], totalRows: 1, groups: [{ key: 'a', count: 3 }] }
        : { rows: [0, 1, 2].map((i) => ({ id: `g${i}`, n: i, tag: 'a' })), totalRows: 3 };
    const e = new GridEngine<Rec>({ columns: cols, serverSide: ds, grouping: { columns: ['tag'], expandedGroups: { 'tag="a"': true }, defaultExpanded: false } });
    await flush();
    await flush();
    expect(cell(e, 'g1', 'n')).toBe(1);
    e.updateCell('g1', 'n', 40);
    expect(cell(e, 'g1', 'n')).toBe(40);
    expect(e.getState().visibleRows.find((r) => r.id === 'g1')?.data.n).toBe(40);
    gates[0].resolve();
    await flush();
    expect(e.getState().pendingChanges.cells).toEqual({});
  });
});
