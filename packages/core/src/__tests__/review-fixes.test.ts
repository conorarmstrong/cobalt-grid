import { describe, it, expect } from 'vitest';
import { GridEngine, compileColumnFilter, type ServerBlockResponse } from '../index';

type Row = { id: number; name: string; when?: Date; version?: string };

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('review fixes', () => {
  it('setRows drops cached search text for row objects mutated in place', () => {
    const rows: Row[] = [{ id: 1, name: 'Alpha' }, { id: 2, name: 'Beta' }];
    const engine = new GridEngine<Row>({ rows, columns: [{ key: 'name', title: 'Name' }] });
    engine.setQuickSearch('alpha');
    expect(engine.getState().visibleRows).toHaveLength(1);
    rows[0].name = 'Zed';
    engine.setRows(rows);
    expect(engine.getState().visibleRows).toHaveLength(0);
    engine.setQuickSearch('zed');
    expect(engine.getState().visibleRows).toHaveLength(1);
  });

  it('invalidateCaches re-runs filter and sort for state the engine cannot see', () => {
    let factor = 1;
    const engine = new GridEngine<Row>({
      rows: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }],
      columns: [{ key: 'score', title: 'Score', valueGetter: (r) => r.data.id * factor }],
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([1, 2]);
    factor = -1;
    engine.recompute();
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([1, 2]); // memoised
    engine.invalidateCaches();
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([2, 1]);
  });

  it('a response from before refreshServerSide cannot clear loading or surface its error', async () => {
    const calls: Array<ReturnType<typeof deferred<ServerBlockResponse<Row>>>> = [];
    const engine = new GridEngine<Row>({
      columns: [{ key: 'name', title: 'Name' }],
      serverSide: {
        blockSize: 10,
        getRows: () => {
          const d = deferred<ServerBlockResponse<Row>>();
          calls.push(d);
          return d.promise;
        },
      },
    });
    expect(calls).toHaveLength(1);
    engine.refreshServerSide();
    expect(calls).toHaveLength(2);

    calls[0].reject(new Error('old request failed'));
    await flush();
    expect(engine.getState().serverSide.error).toBeNull();
    expect(engine.getState().serverSide.loading).toBe(true);
    expect(calls).toHaveLength(2); // the stale failure did not trigger another fetch

    calls[1].resolve({ rows: [{ id: 1, name: 'fresh' }], totalRows: 1 });
    await flush();
    expect(engine.getState().serverSide.loading).toBe(false);
    expect(engine.getState().visibleRows[0]?.data.name).toBe('fresh');
  });

  it('destroy stops server notifications and attach resumes them', async () => {
    const d = deferred<ServerBlockResponse<Row>>();
    const engine = new GridEngine<Row>({
      columns: [{ key: 'name', title: 'Name' }],
      serverSide: { blockSize: 10, getRows: () => d.promise },
    });
    engine.destroy();
    engine.attach();
    let emits = 0;
    engine.subscribe(() => emits++);
    d.resolve({ rows: [{ id: 1, name: 'x' }], totalRows: 1 });
    await flush();
    expect(emits).toBeGreaterThan(0);
    expect(engine.getState().visibleRows[0]?.data.name).toBe('x');
  });

  it('set filters list and match Date values by timestamp', () => {
    const engine = new GridEngine<Row>({
      rows: [
        { id: 1, name: 'a', when: new Date('2026-01-02T00:00:00Z') },
        { id: 2, name: 'b', when: new Date('2026-01-02T00:00:00Z') },
        { id: 3, name: 'c', when: new Date('2026-03-01T00:00:00Z') },
      ],
      columns: [{ key: 'when', title: 'When', dataType: 'date' }],
    });
    const distinct = engine.getDistinctValues('when');
    expect(distinct).toHaveLength(2);
    engine.setColumnFilter({ colKey: 'when', operator: 'in', value: [distinct[0]] });
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([1, 2]);
  });

  it('version-like strings are compared as text, not parsed as dates', () => {
    const col = { key: 'version', title: 'Version' };
    const gt = compileColumnFilter<Row>({ colKey: 'version', operator: 'equals', value: '1.2.3' }, col);
    expect(gt({ id: 1, data: { id: 1, name: '', version: '1.2.3' } })).toBe(true);
    expect(gt({ id: 2, data: { id: 2, name: '', version: '01.02.03' } })).toBe(false);
  });
});
