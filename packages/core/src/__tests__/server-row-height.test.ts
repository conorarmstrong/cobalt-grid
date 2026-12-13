import { describe, it, expect } from 'vitest';
import { GridEngine, type ColumnDef } from '../index';

interface Rec {
  id: string;
  n: number;
}
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function make(extra: Record<string, unknown> = {}) {
  return new GridEngine<Rec>({
    rows: [],
    columns: cols,
    defaultRowHeight: 20,
    serverSide: {
      blockSize: 5,
      getRows: async (req) => ({
        rows: Array.from({ length: Math.max(0, Math.min(req.endRow, 20) - req.startRow) }, (_, i) => ({ id: `r${req.startRow + i}`, n: req.startRow + i })),
        totalRows: 20,
      }),
    },
    ...extra,
  });
}

describe('row heights in a server-side grid', () => {
  it('uses getRowHeight for the rows that have arrived', async () => {
    const e = make({ getRowHeight: (row: { data: Rec }) => (row.data.n === 1 ? 50 : undefined) });
    await flush();
    const v = e.getVirtualizer();
    expect(v.getRowHeight(1)).toBe(50);
    expect(v.getRowHeight(0)).toBe(20);
    expect(v.getRowOffset(2)).toBe(70);
    // Rows not loaded yet keep the row height
    expect(v.getRowHeight(12)).toBe(20);
  });

  it('applies a measured height from the resolver, and again after refreshRowHeights', async () => {
    const e = make();
    await flush();
    let tall = 80;
    e.setRowHeightResolver((row) => (row.data.n === 3 ? tall : undefined));
    expect(e.getVirtualizer().getRowHeight(3)).toBe(80);
    tall = 40;
    e.refreshRowHeights();
    expect(e.getVirtualizer().getRowHeight(3)).toBe(40);
  });

  it('keeps heights as new blocks arrive', async () => {
    const e = make();
    e.setRowHeightResolver((row) => (row.data.n === 7 ? 60 : undefined));
    await flush();
    e.ensureRowsLoaded(5, 9);
    await flush();
    expect(e.getVirtualizer().getRowHeight(7)).toBe(60);
  });
});
