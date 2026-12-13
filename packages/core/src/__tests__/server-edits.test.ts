import { describe, it, expect, vi } from 'vitest';
import {
  GridEngine,
  type ColumnDef,
  type ServerBlockRequest,
  type ServerBlockResponse,
  type ServerDataSource,
  type ServerEditResult,
  type ServerRowChange, exportToXlsxBytes, importFromXlsx, readBigInt,
} from '../index';
import { fitWidths } from '../column-fit.js';
import { querySignature } from '../server-total.js';
import { withGrandTotal } from '../totals.js';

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

describe('swapping and editing server-side sources', () => {
  const columns = [{ key: 'name', title: 'Name', editable: true }];
  const tick = () => new Promise((r) => setTimeout(r));

  describe('swapping a server-side source', () => {
    it('goes back to client rows that can be edited', async () => {
      const updateRows = vi.fn(async () => undefined);
      const engine = new GridEngine({ columns, serverSide: { getRows: async () => ({ rows: [{ id: 1, name: 'a' }], totalRows: 1 }), updateRows } });
      await tick();
      engine.setServerSide(null);
      engine.setRows([{ id: 1, name: 'x' }]);
      engine.updateCell(1, 'name', 'y');
      expect(engine.getState().rawRows[0].data.name).toBe('y');
      expect(updateRows).not.toHaveBeenCalled();
    });

    it('takes the edit route of the new source', async () => {
      const updateRows = vi.fn(async () => undefined);
      const engine = new GridEngine({ columns, rows: [] });
      engine.setServerSide({ getRows: async () => ({ rows: [{ id: 1, name: 'a' }], totalRows: 1 }), updateRows });
      await tick();
      expect(engine.getState().serverSide.editable).toBe(true);
      engine.updateCell(1, 'name', 'b');
      await tick();
      expect(updateRows).toHaveBeenCalledTimes(1);
    });
  });

  it('a block asked for before an edit was saved is asked for again', async () => {
    const waiting: Array<(v: unknown) => void> = [];
    const requests: ServerBlockRequest[] = [];
    let first = true;
    const engine = new GridEngine({
      columns,
      serverSide: {
        blockSize: 1,
        getRows: (r) => {
          requests.push(r);
          if (first) {
            first = false;
            return Promise.resolve({ rows: [{ id: 1, name: 'a' }], totalRows: 1 });
          }
          return new Promise((res) => waiting.push(() => res({ rows: [{ id: 1, name: 'a' }], totalRows: 1 })));
        },
        updateRows: async () => undefined,
      },
    });
    await tick();
    engine.markServerBlocksStale();
    engine.ensureRowsLoaded(0, 0);
    await tick();
    const asked = requests.length;
    engine.updateCell(1, 'name', 'b');
    await tick();
    waiting.forEach((go) => go(undefined));
    await tick();
    engine.ensureRowsLoaded(0, 0);
    await tick();
    expect(requests.length).toBeGreaterThan(asked);
  });

  it('reads a big integer only where its groups look like groups', () => {
    expect(readBigInt('1,234,567', 'en-US')).toBe(1234567n);
    expect(readBigInt('12,34,567', 'en-IN')).toBe(1234567n);
    expect(readBigInt('1.234', 'de-DE')).toBe(1234n);
    expect(readBigInt('1.5', 'de-DE')).toBeNull();
    expect(readBigInt('1,5', 'en-US')).toBeNull();
    expect(readBigInt('-42')).toBe(-42n);
  });

  it('fits columns whose limits pull both ways', () => {
    const fit = fitWidths([{ width: 100, min: 120, max: 1000 }, { width: 100, min: 0, max: 60 }], 200);
    expect(fit).toEqual([140, 60]);
    expect(fitWidths([{ width: 100, min: 50, max: 400 }, { width: 300, min: 50, max: 400 }], 800)).toEqual([400, 400]);
    expect(fitWidths([{ width: 100, min: 90, max: 110 }], 500)).toEqual([110]);
    expect(fitWidths([{ width: 100, min: 10, max: 900 }, { width: 100, min: 10, max: 900 }], 301)).toEqual([150, 151]);
  });

  it('leaves pinned rows as they are when there is no grand total', () => {
    const rows = [{ id: 'p', data: {} }];
    expect(withGrandTotal(rows, null, 'bottom')).toBe(rows);
  });

  it('knows a query that holds a big integer', () => {
    expect(querySignature({ v: 5n })).not.toBe(querySignature({ v: 6n }));
  });

  it('an Excel export survives a cellStyle that throws, and a long integer keeps every digit', async () => {
    const bytes = exportToXlsxBytes(
      [{ id: 1, data: { n: 1234567890123456n } }],
      [{ key: 'n', title: 'N', dataType: 'bigint' as const, cellStyle: () => { throw new Error('no'); } }],
      { sheetName: 'S' }
    );
    const { sheets } = await importFromXlsx(bytes);
    expect(JSON.stringify(sheets[0].rows)).toContain('1234567890123456');
  });

  describe('editing many server-side cells', () => {
    const make = async (updateRows: () => Promise<unknown>) => {
      const engine = new GridEngine({
        columns,
        serverSide: {
          blockSize: 100,
          getRows: async (r) => ({ rows: Array.from({ length: 100 }, (_, i) => ({ id: r.startRow + i, name: `n${r.startRow + i}` })), totalRows: 400 }),
          updateRows: updateRows as never,
        },
      });
      engine.ensureRowsLoaded(0, 399);
      await tick();
      return engine;
    };

    it('marks every cell of a paste, tells subscribers once, and leaves earlier states alone', async () => {
      let done!: (v: unknown) => void;
      const engine = await make(() => new Promise((r) => (done = r)));
      const before = engine.getState().pendingChanges;
      const seen: number[] = [];
      engine.subscribe(() => seen.push(Object.keys(engine.getState().pendingChanges.cells).length));
      engine.updateCells(Array.from({ length: 250 }, (_, i) => ({ rowId: i, colKey: 'name', value: 'x' })));
      expect(before.cells).toEqual({});
      expect(seen).toEqual([250]);
      const during = engine.getState().pendingChanges;
      done({ rejected: [{ id: 7, colKey: 'name', message: 'no' }] });
      await tick();
      const after = engine.getState();
      expect(Object.keys(during.cells)).toHaveLength(250);
      expect(after.pendingChanges.cells).toEqual({});
      expect(Object.keys(after.pendingChanges.rejections)).toEqual(['7::name']);
      expect(after.visibleRows[7].data.name).toBe('n7');
      expect(after.visibleRows[249].data.name).toBe('x');
    });

    it('finds a row in the block it is in now', async () => {
      const engine = await make(async () => undefined);
      engine.updateCell(250, 'name', 'x');
      await tick();
      engine.setServerTotalRows(150);
      expect(engine.updateCell(250, 'name', 'y')).toBe(false);
      expect(engine.updateCell(120, 'name', 'y')).toBe(true);
    });
  });
});
