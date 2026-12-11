import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef, type ServerDataSource } from '../index';

interface Rec {
  id: number;
  name: string;
}
const columns: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name' }];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function source(tag: string, total = 30): ServerDataSource<Rec> {
  return {
    blockSize: 10,
    getRows: async (req) => {
      const rows: Rec[] = [];
      for (let i = req.startRow; i < Math.min(req.endRow, total); i++) rows.push({ id: i, name: `${tag}${i}` });
      return { rows, totalRows: total };
    },
  };
}

describe('GridEngine.setServerSide', () => {
  it('starts loading from a source given after construction', async () => {
    const engine = new GridEngine<Rec>({ columns, rows: [] });
    expect(engine.getState().serverSide.enabled).toBe(false);
    engine.setServerSide(source('a'));
    expect(engine.getState().serverSide.enabled).toBe(true);
    expect(engine.getState().serverSide.initialLoad).toBe(true);
    await flush();
    const s = engine.getState();
    expect(s.serverSide.initialLoad).toBe(false);
    expect(s.visibleRows.length).toBe(30);
    expect(s.visibleRows[0].data.name).toBe('a0');
    expect(s.visibleRows[25]).toBeUndefined();
  });

  it('replaces a source and drops the old blocks', async () => {
    const engine = new GridEngine<Rec>({ columns, rows: [], serverSide: source('a') });
    await flush();
    engine.setServerSide(source('b', 12));
    await flush();
    const s = engine.getState();
    expect(s.visibleRows.length).toBe(12);
    expect(s.visibleRows[0].data.name).toBe('b0');
  });

  it('goes back to client rows with null', async () => {
    const engine = new GridEngine<Rec>({ columns, rows: [{ id: 1, name: 'x' }] });
    engine.setServerSide(source('a'));
    await flush();
    engine.setServerSide(null);
    const s = engine.getState();
    expect(s.serverSide.enabled).toBe(false);
    expect(s.visibleRows.length).toBe(1);
  });
});

describe('GridEngine.setMasterDetail', () => {
  it('turns master-detail on and shows a detail row', () => {
    const engine = new GridEngine<Rec>({ columns, rows: [{ id: 1, name: 'x' }] });
    engine.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    engine.setMasterDetail({ enabled: true, detailHeight: 100 });
    engine.toggleMasterRowExpanded(engine.getState().visibleRows[0].id);
    const rows = engine.getState().visibleRows;
    expect(rows.map((r) => r.kind)).toEqual(['data', 'detail']);
  });
});
