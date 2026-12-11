import { describe, expect, it, vi } from 'vitest';
import { fitWidths } from '../column-fit.js';
import { querySignature } from '../server-total.js';
import { withGrandTotal } from '../totals.js';
import { GridEngine, exportToXlsxBytes, importFromXlsx, readBigInt, type ServerBlockRequest } from '../index.js';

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
    'S'
  );
  const { sheets } = await importFromXlsx(bytes);
  expect(JSON.stringify(sheets[0].rows)).toContain('1234567890123456');
});
