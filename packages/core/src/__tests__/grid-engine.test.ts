import { describe, expect, it, vi, afterEach } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type {
  ColumnDef,
  ColumnFilter,
  GridRow,
  GridState,
  ServerBlockRequest,
  ServerBlockResponse,
  ServerDataSource,
  SortModelItem,
} from '../types.js';
import { ServerSideRowModel } from '../enterprise-engine.js';
import { createEnterprisePipelineHook, exportToCSV, exportToJSON, exportToPdfBytes, exportToTSV, exportToXlsxBytes, exportToXlsxStream, filterRows, AxisVirtualizer, GridVirtualizer, createGridRowsFromRecords, formatCellValue } from '../index.js';

type Rec = Record<string, unknown>;

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick<V>(rnd: () => number, items: readonly V[]): V {
  return items[Math.floor(rnd() * items.length)];
}

const col = (key: string, extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec> => ({ key, title: key, ...extra });
const ids = (rows: GridRow<Rec>[]): Array<string | number> => rows.map((r) => r.id);
const visibleKeys = (e: GridEngine<Rec>): string[] => e.getState().visibleColumns.map((c) => c.key);
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('GridEngine construction', () => {
  it('normalises plain records, GridRow inputs and getRowId', () => {
    const existing: GridRow<Rec> = { id: 'custom', data: { name: 'x' }, kind: 'data' };
    const e = new GridEngine<Rec>({
      columns: [col('name')],
      rows: [{ id: 7, name: 'a' }, { name: 'b' }, existing],
    });
    const raw = e.getState().rawRows;
    expect(ids(raw)).toEqual([7, 'row-1', 'custom']);
    expect(raw.every((r) => r.kind === 'data')).toBe(true);
    expect(raw[2]).not.toBe(existing); // defensive copy
    expect(raw[2].data).toBe(existing.data);

    const e2 = new GridEngine<Rec>({
      columns: [col('name')],
      rows: [{ name: 'a', code: 'A1' }, { name: 'b', code: 'B2' }],
      getRowId: (d) => d.code as string,
    });
    expect(ids(e2.getState().rawRows)).toEqual(['A1', 'B2']);
  });

  it('marks pinned top and bottom rows and derives column state from defs', () => {
    const e = new GridEngine<Rec>({
      columns: [col('a', { width: 90, pinned: 'left' }), col('b', { hidden: true }), col('c', { pinned: 'right' })],
      rows: [],
      pinnedTopRows: [{ id: 't', a: 1 }],
      pinnedBottomRows: [{ id: 'b', a: 2 }, { id: 'b2', a: 3 }],
    });
    const s = e.getState();
    expect(s.pinnedTopRows.map((r) => r.kind)).toEqual(['pinned-top']);
    expect(s.pinnedBottomRows.map((r) => r.kind)).toEqual(['pinned-bottom', 'pinned-bottom']);
    expect(s.columnWidths).toEqual({ a: 90 });
    expect([...s.hiddenColumns]).toEqual(['b']);
    expect(s.pinnedColumns).toEqual({ a: 'left', c: 'right' });
    expect(visibleKeys(e)).toEqual(['a', 'c']);
    expect(s.resolvedWidths).toEqual({ a: 90, c: 150 });
    expect(s.version).toBe(0);
  });

  it('applies initial sort, filter, quick search and pagination options', () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, n: i, g: i % 2 ? 'odd' : 'even' }));
    const e = new GridEngine<Rec>({
      columns: [col('n'), col('g')],
      rows,
      sortModel: [{ colKey: 'n', direction: 'desc' }],
      filters: [{ colKey: 'g', operator: 'equals', value: 'even' }],
      quickSearch: '',
      pagination: { enabled: true, pageSize: 5 },
    });
    const s = e.getState();
    expect(ids(s.visibleRows)).toEqual([28, 26, 24, 22, 20]);
    expect(s.filteredRowCount).toBe(15);
    expect(s.totalRowCount).toBe(30);
    expect(s.pageCount).toBe(3);
  });
});

describe('GridEngine columns', () => {
  const base = () =>
    new GridEngine<Rec>({
      columns: [col('a'), col('b'), col('c'), col('d'), col('e')],
      rows: [{ id: 1, a: 1 }],
    });

  it('visibleColumns are ordered pinned-left, center, pinned-right', () => {
    const e = base();
    e.setColumnPinned('d', 'left');
    e.setColumnPinned('b', 'right');
    expect(visibleKeys(e)).toEqual(['d', 'a', 'c', 'e', 'b']);
    e.setColumnPinned('a', 'left');
    expect(visibleKeys(e)).toEqual(['a', 'd', 'c', 'e', 'b']); // zone members keep columnOrder
    e.setColumnPinned('b', null);
    expect(visibleKeys(e)).toEqual(['a', 'd', 'b', 'c', 'e']);
    e.setColumnPinned('e', 'right');
    e.setColumnPinned('c', 'right');
    expect(visibleKeys(e)).toEqual(['a', 'd', 'b', 'c', 'e']);
  });

  it('an explicit unpin overrides the column def pin', () => {
    const e = new GridEngine<Rec>({ columns: [col('a'), col('b', { pinned: 'left' })], rows: [] });
    expect(visibleKeys(e)).toEqual(['b', 'a']);
    e.setColumnPinned('b', null);
    expect(visibleKeys(e)).toEqual(['a', 'b']);
  });

  it('moveColumn reorders within a zone and across zones', () => {
    const e = base();
    e.moveColumn('a', 'c');
    expect(visibleKeys(e)).toEqual(['b', 'c', 'a', 'd', 'e']);
    e.moveColumn('e', 'b');
    expect(visibleKeys(e)).toEqual(['e', 'b', 'c', 'a', 'd']);
    e.moveColumn('e', 'e');
    e.moveColumn('nope', 'a');
    e.moveColumn('a', 'nope');
    expect(visibleKeys(e)).toEqual(['e', 'b', 'c', 'a', 'd']);

    // across pin zones: dropping onto a pinned column adopts the pin
    const p = base();
    p.setColumnPinned('a', 'left');
    p.setColumnPinned('e', 'right');
    p.moveColumn('c', 'a');
    expect(p.getState().pinnedColumns.c).toBe('left');
    expect(visibleKeys(p)).toEqual(['c', 'a', 'b', 'd', 'e']);
    p.moveColumn('d', 'e');
    expect(p.getState().pinnedColumns.d).toBe('right');
    expect(visibleKeys(p)).toEqual(['c', 'a', 'b', 'e', 'd']);
    // dropping a pinned column onto an unpinned one unpins it
    p.moveColumn('c', 'b');
    expect(p.getState().pinnedColumns.c).toBeNull();
    expect(visibleKeys(p)).toEqual(['a', 'b', 'c', 'e', 'd']); // lands at the target's index
  });

  it('setColumnHidden and setColumnsHidden', () => {
    const e = base();
    e.setColumnHidden('b', true);
    expect(visibleKeys(e)).toEqual(['a', 'c', 'd', 'e']);
    e.setColumnsHidden(['a', 'c', 'zzz'], true);
    expect(visibleKeys(e)).toEqual(['d', 'e']);
    expect(e.getState().hiddenColumns.has('b')).toBe(true);
    e.setColumnsHidden(['a', 'b'], false);
    expect(visibleKeys(e)).toEqual(['a', 'b', 'd', 'e']);
    e.setColumnHidden('d', false);
    expect(visibleKeys(e)).toEqual(['a', 'b', 'd', 'e']);
  });

  it('setColumns keeps the user order and user widths, appends new columns, drops removed ones', () => {
    const e = new GridEngine<Rec>({ columns: [col('a', { width: 100 }), col('b', { width: 100 }), col('c')], rows: [] });
    e.moveColumn('c', 'a');
    e.setColumnWidth('a', 321);
    expect(visibleKeys(e)).toEqual(['c', 'a', 'b']);
    e.setColumns([col('a', { width: 100 }), col('b', { width: 250 }), col('c'), col('d')]);
    expect(visibleKeys(e)).toEqual(['c', 'a', 'b', 'd']);
    expect(e.getState().columnWidths.a).toBe(321); // user-sized wins over the new def
    expect(e.getState().columnWidths.b).toBe(250); // def width refreshed
    e.setColumns([col('a'), col('c')]);
    expect(visibleKeys(e)).toEqual(['c', 'a']);
    expect(e.getState().columnOrder).toEqual(['c', 'a']);
  });

  it('setColumnWidth clamps to default and per-column limits and records user sizing', () => {
    const e = new GridEngine<Rec>({
      columns: [col('a'), col('b', { minWidth: 100, maxWidth: 300 })],
      rows: [],
    });
    e.setColumnWidth('a', 10);
    expect(e.getColumnWidth('a')).toBe(48);
    e.setColumnWidth('a', 99999);
    expect(e.getColumnWidth('a')).toBe(1200);
    e.setColumnWidth('a', 200.6);
    expect(e.getState().columnWidths.a).toBe(201);
    e.setColumnWidth('b', 50);
    expect(e.getColumnWidth('b')).toBe(100);
    e.setColumnWidth('b', 500);
    expect(e.getColumnWidth('b')).toBe(300);
    expect(e.getState().resolvedWidths).toEqual({ a: 201, b: 300 });
  });

  it('getColumnWidth falls back to the default width', () => {
    const e = new GridEngine<Rec>({ columns: [col('a')], rows: [], defaultColumnWidth: 123 });
    expect(e.getColumnWidth('a')).toBe(123);
    expect(e.getColumnWidth('unknown')).toBe(123);
  });
});

describe('GridEngine flex columns', () => {
  const make = (cols: ColumnDef<Rec>[]) => new GridEngine<Rec>({ columns: cols, rows: [] });

  it('ignores flex until a viewport width is known', () => {
    const e = make([col('a', { flex: 1 }), col('b', { width: 100 })]);
    expect(e.getState().resolvedWidths).toEqual({ a: 150, b: 100 });
  });

  it('distributes spare space by flex weight', () => {
    const e = make([col('f1', { flex: 1 }), col('fixed', { width: 100 }), col('f2', { flex: 2 })]);
    e.setViewportWidth(700);
    expect(e.getState().resolvedWidths).toEqual({ f1: 200, fixed: 100, f2: 400 });
    e.setViewportWidth(1000);
    expect(e.getState().resolvedWidths).toEqual({ f1: 300, fixed: 100, f2: 600 });
  });

  it('gives the rounding remainder to the last flex column', () => {
    const e = make([col('a', { flex: 1 }), col('b', { flex: 1 }), col('c', { flex: 1 })]);
    e.setViewportWidth(1000);
    const w = e.getState().resolvedWidths;
    expect(w.a).toBe(333);
    expect(w.b).toBe(333);
    expect(w.c).toBe(334);
    expect(w.a + w.b + w.c).toBe(1000);
  });

  it('clamps flex columns to minWidth and maxWidth', () => {
    const e = make([col('a', { flex: 1, minWidth: 250 }), col('b', { flex: 2, maxWidth: 300 })]);
    e.setViewportWidth(600);
    expect(e.getState().resolvedWidths.a).toBe(250);
    expect(e.getState().resolvedWidths.b).toBe(300);
    // default minimum for flex columns is 60
    const t = make([col('a', { flex: 1 }), col('b', { width: 500 })]);
    t.setViewportWidth(520);
    expect(t.getState().resolvedWidths.a).toBe(60);
  });

  it('a user-resized flex column opts out of flex', () => {
    const e = make([col('a', { flex: 1 }), col('b', { flex: 1 })]);
    e.setViewportWidth(800);
    expect(e.getState().resolvedWidths).toEqual({ a: 400, b: 400 });
    e.setColumnWidth('a', 200);
    expect(e.getState().resolvedWidths).toEqual({ a: 200, b: 600 });
    e.setViewportWidth(1000);
    expect(e.getState().resolvedWidths).toEqual({ a: 200, b: 800 });
  });

  it('floors the viewport width and ignores negatives and repeats', () => {
    const e = make([col('a', { flex: 1 })]);
    const spy = vi.fn();
    e.subscribe(spy);
    e.setViewportWidth(500.9);
    expect(e.getState().resolvedWidths.a).toBe(500);
    e.setViewportWidth(500.2);
    expect(spy).toHaveBeenCalledTimes(1);
    e.setViewportWidth(-20);
    expect(e.getState().resolvedWidths.a).toBe(150);
  });

  it('does not notify when no column flexes', () => {
    const e = make([col('a', { width: 100 })]);
    const spy = vi.fn();
    e.subscribe(spy);
    e.setViewportWidth(900);
    expect(spy).not.toHaveBeenCalled();
  });

  it('hidden flex columns take no space', () => {
    const e = make([col('a', { flex: 1 }), col('b', { flex: 1 })]);
    e.setViewportWidth(600);
    e.setColumnHidden('b', true);
    expect(e.getState().resolvedWidths).toEqual({ a: 600 });
  });
});

describe('GridEngine pipeline memoisation', () => {
  const data = Array.from({ length: 20 }, (_, i) => ({ id: i, n: (i * 7) % 20, g: i % 3 }));

  it('column-only changes do not re-run the row pipeline', () => {
    let cmpCalls = 0;
    let hookCalls = 0;
    const e = new GridEngine<Rec>({
      columns: [
        col('id'),
        col('n', { comparator: (a, b) => { cmpCalls++; return (a as number) - (b as number); } }),
        col('g'),
      ],
      rows: data,
      sortModel: [{ colKey: 'n', direction: 'asc' }],
    });
    e.registerPipelineHook({ transformRows: (rows) => { hookCalls++; return rows; } });
    const c0 = cmpCalls;
    const h0 = hookCalls;
    expect(c0).toBeGreaterThan(0);

    e.setColumnWidth('n', 300);
    e.setColumnPinned('g', 'left');
    e.setColumnHidden('id', true);
    e.setColumnsHidden(['id'], false);
    e.moveColumn('g', 'n');
    e.setViewportWidth(1200);
    expect(cmpCalls).toBe(c0);
    expect(hookCalls).toBe(h0);

    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(cmpCalls).toBeGreaterThan(c0);
    expect(hookCalls).toBe(h0 + 1);
  });

  it('changing only the sort does not re-filter; changing the filter re-sorts', () => {
    let filterReads = 0;
    let sortReads = 0;
    const e = new GridEngine<Rec>({
      columns: [
        col('id'),
        col('n', { valueGetter: (r) => { sortReads++; return r.data.n; } }),
        col('g', { valueGetter: (r) => { filterReads++; return r.data.g; } }),
      ],
      rows: data,
      filters: [{ colKey: 'g', operator: 'equals', value: 1 }],
      sortModel: [{ colKey: 'n', direction: 'asc' }],
    });
    const f0 = filterReads;
    const s0 = sortReads;
    expect(f0).toBe(20);
    expect(s0).toBe(7);

    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(filterReads).toBe(f0);
    expect(sortReads).toBe(s0 + 7);

    e.setFilters([{ colKey: 'g', operator: 'equals', value: 2 }]);
    expect(filterReads).toBe(f0 + 20);
    expect(sortReads).toBe(s0 + 7 + 6);

    // identical model identity => memoised
    const model = e.getState().sortModel;
    const before = sortReads;
    e.recompute(true, 'rows');
    expect(e.getState().sortModel).toBe(model);
    expect(sortReads).toBe(before);
  });

  it('quick search re-filters, and the search cache survives sort changes', () => {
    const e = new GridEngine<Rec>({ columns: [col('id'), col('n'), col('g')], rows: data });
    e.setQuickSearch('1');
    const a = ids(e.getState().visibleRows);
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    expect(new Set(ids(e.getState().visibleRows))).toEqual(new Set(a));
    e.setQuickSearch('');
    expect(e.getState().visibleRows).toHaveLength(20);
  });

  it('pagination changes do not re-sort or re-filter', () => {
    let reads = 0;
    const e = new GridEngine<Rec>({
      columns: [col('n', { valueGetter: (r) => { reads++; return r.data.n; } })],
      rows: data,
      sortModel: [{ colKey: 'n', direction: 'asc' }],
      pagination: { enabled: true, pageSize: 5 },
    });
    const r0 = reads;
    e.setPageIndex(2);
    e.setPageIndex(3);
    expect(reads).toBe(r0);
    expect(e.getState().visibleRows).toHaveLength(5);
  });
});

describe('GridEngine batch, subscribe, dataVersion', () => {
  const make = () =>
    new GridEngine<Rec>({
      columns: [col('id'), col('n')],
      rows: Array.from({ length: 10 }, (_, i) => ({ id: i, n: 10 - i })),
    });

  it('batch emits once and runs the pipeline once, including nested batches', () => {
    const e = make();
    let hooks = 0;
    e.registerPipelineHook({ transformRows: (r) => { hooks++; return r; } });
    const spy = vi.fn();
    e.subscribe(spy);
    const h0 = hooks;
    const result = e.batch(() => {
      e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
      e.batch(() => {
        e.updateCell(0, 'n', 99);
        e.setQuickSearch('');
      });
      e.addRow({ id: 100, n: 5 });
      e.setColumnWidth('n', 200);
      return 'done';
    });
    expect(result).toBe('done');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(hooks).toBe(h0 + 1);
    expect(e.getState().visibleRows).toHaveLength(11);
    expect(e.getState().visibleRows[10].data.n).toBe(99);
    expect(e.getState().columnWidths.n).toBe(200);
  });

  it('a batch that only touches columns skips the row pipeline', () => {
    const e = make();
    let hooks = 0;
    e.registerPipelineHook({ transformRows: (r) => { hooks++; return r; } });
    const h0 = hooks;
    const spy = vi.fn();
    e.subscribe(spy);
    e.batch(() => {
      e.setColumnWidth('n', 300);
      e.setColumnHidden('id', true);
    });
    expect(hooks).toBe(h0);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(visibleKeys(e)).toEqual(['n']);
  });

  it('a batch of selection-only emits notifies once', () => {
    const e = make();
    const spy = vi.fn();
    e.subscribe(spy);
    e.batch(() => {
      e.toggleRowSelection(1);
      e.toggleRowSelection(2);
      e.setActiveCell({ rowIndex: 0, colIndex: 0 });
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect([...e.getState().selectedRowIds]).toEqual([1, 2]);
  });

  it('an exception inside a batch still flushes the work and rethrows', () => {
    const e = make();
    const spy = vi.fn();
    e.subscribe(spy);
    expect(() =>
      e.batch(() => {
        e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
        throw new Error('boom');
      })
    ).toThrow('boom');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(e.getState().visibleRows[0].data.n).toBe(1);
    // the engine is usable afterwards and notifies normally
    e.setSortModel([]);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('an exception in a nested batch does not flush early', () => {
    const e = make();
    const spy = vi.fn();
    e.subscribe(spy);
    e.batch(() => {
      try {
        e.batch(() => {
          e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
          throw new Error('inner');
        });
      } catch {
        /* swallowed */
      }
      expect(spy).not.toHaveBeenCalled();
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('subscribe delivers a fresh state object per emit and supports unsubscribe', () => {
    const e = make();
    const seen: GridState<Rec>[] = [];
    const off = e.subscribe((s) => seen.push(s));
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    e.toggleRowSelection(3);
    e.setActiveCell({ rowIndex: 1, colIndex: 1 });
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(3);
    expect(seen[2]).toBe(e.getState());
    expect(seen.map((s) => s.version)).toEqual([1, 2, 3]);
    off();
    e.toggleRowSelection(4);
    expect(seen).toHaveLength(3);
  });

  it('dataVersion bumps only on data changes', () => {
    const e = make();
    const dv = () => e.getState().dataVersion;
    expect(dv()).toBe(0);
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    e.setFilters([]);
    e.setQuickSearch('x');
    e.setQuickSearch('');
    e.setColumnWidth('n', 100);
    e.toggleRowSelection(1);
    e.setPageIndex(0);
    e.setActiveCell({ rowIndex: 0, colIndex: 0 });
    e.setEditingCell(null);
    e.setPinnedTopRows([]);
    expect(dv()).toBe(0);
    e.updateCell(1, 'n', 5);
    expect(dv()).toBe(1);
    e.updateCells([{ rowId: 1, colKey: 'n', value: 6 }]);
    expect(dv()).toBe(2);
    e.addRow({ id: 50, n: 1 });
    expect(dv()).toBe(3);
    e.removeRows([50]);
    expect(dv()).toBe(4);
    e.moveRow(1, 2);
    expect(dv()).toBe(5);
    e.applyTransaction({ add: [{ id: 60, n: 1 }] });
    expect(dv()).toBe(6);
    e.setRows([{ id: 1, n: 1 }]);
    expect(dv()).toBe(7);
    // no-op transaction and unknown ids change nothing
    e.applyTransaction({ update: [{ id: 'ghost', n: 1 }], remove: ['ghost'] });
    expect(dv()).toBe(7);
    expect(e.updateCell('ghost', 'n', 1)).toBe(false);
    expect(e.updateCell(1, 'ghost', 1)).toBe(false);
    expect(e.updateCells([{ rowId: 'ghost', colKey: 'n', value: 1 }])).toBe(0);
    expect(dv()).toBe(7);
  });

  it('destroy clears listeners', () => {
    const e = make();
    const spy = vi.fn();
    e.subscribe(spy);
    e.destroy();
    e.toggleRowSelection(1);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('GridEngine row data APIs', () => {
  const make = () =>
    new GridEngine<Rec>({
      columns: [col('id'), col('n'), col('s')],
      rows: Array.from({ length: 6 }, (_, i) => ({ id: i, n: i, s: `s${i}` })),
    });

  it('getRowById works after every kind of mutation', () => {
    const e = make();
    expect(e.getRowById(3)?.data.s).toBe('s3');
    expect(e.getRowById('nope')).toBeUndefined();
    e.updateCell(3, 's', 'changed');
    expect(e.getRowById(3)?.data.s).toBe('changed');
    e.addRow({ id: 10, n: 10 }, 0);
    expect(e.getRowById(10)?.data.n).toBe(10);
    expect(e.getRowById(0)?.data.n).toBe(0);
    e.removeRows([1]);
    expect(e.getRowById(1)).toBeUndefined();
    expect(e.getRowById(2)?.data.n).toBe(2);
    e.moveRow(5, 10);
    expect(e.getRowById(5)?.data.n).toBe(5);
    e.setRows([{ id: 'x', n: 1 }]);
    expect(e.getRowById('x')).toBeDefined();
    expect(e.getRowById(2)).toBeUndefined();
  });

  it('getRowById and updateCell stay correct after a transaction that updates and adds', () => {
    const e = make();
    e.applyTransaction({ update: [{ id: 2, n: 22, s: 's2' }], add: [{ id: 20, n: 20, s: 's20' }] });
    expect(e.getRowById(20)?.data.n).toBe(20);
    expect(e.updateCell(20, 'n', 21)).toBe(true);
    expect(e.getRowById(20)?.data.n).toBe(21);
  });

  it('getRowById stays correct after a transaction that updates and inserts at an index', () => {
    const e = make();
    e.applyTransaction({ update: [{ id: 4, n: 44, s: 's4' }], add: [{ id: 30, n: 30, s: 's30' }], addIndex: 1 });
    expect(ids(e.getState().rawRows)).toEqual([0, 30, 1, 2, 3, 4, 5]);
    for (const id of [0, 30, 1, 2, 3, 4, 5]) expect(e.getRowById(id)?.id).toBe(id);
    expect(e.updateCell(1, 's', 'edited')).toBe(true);
    expect(e.getState().rawRows[2].data.s).toBe('edited');
    expect(e.getState().rawRows[1].data.s).toBe('s30');
  });

  it('addRow inserts at an index or appends for out-of-range indexes', () => {
    const e = make();
    e.addRow({ id: 'a', n: 1 }, 2);
    e.addRow({ id: 'b', n: 1 }, 99);
    e.addRow({ id: 'c', n: 1 }, -1);
    e.addRow({ id: 'd', n: 1 });
    expect(ids(e.getState().rawRows)).toEqual([0, 1, 'a', 2, 3, 4, 5, 'b', 'c', 'd']);
    expect(e.getState().totalRowCount).toBe(10);
  });

  it('removeRows drops rows and their selection state', () => {
    const e = make();
    e.setSelectedRowIds([1, 2, 3]);
    e.removeRows([2, 99]);
    expect(ids(e.getState().rawRows)).toEqual([0, 1, 3, 4, 5]);
    expect([...e.getState().selectedRowIds].sort()).toEqual([1, 3]);
  });

  it('moveRow semantics and no-ops', () => {
    const e = make();
    expect(e.moveRow(0, 3)).toBe(true);
    expect(ids(e.getState().rawRows)).toEqual([1, 2, 3, 0, 4, 5]);
    expect(e.moveRow(5, 1)).toBe(true);
    expect(ids(e.getState().rawRows)).toEqual([5, 1, 2, 3, 0, 4]);
    expect(e.moveRow(1, 1)).toBe(false);
    expect(e.moveRow(1, 'x')).toBe(false);
    expect(e.moveRow('x', 1)).toBe(false);
  });

  it('applyTransaction: add, update (replace vs merge), remove, result lists', () => {
    const e = make();
    const r = e.applyTransaction({
      remove: [0],
      update: [{ id: 1, n: 100 }],
      add: [{ id: 'new', n: 7, s: 'n' }],
    });
    expect(r.removed.map((x) => x.id)).toEqual([0]);
    expect(r.updated.map((x) => x.id)).toEqual([1]);
    expect(r.added.map((x) => x.id)).toEqual(['new']);
    expect(e.getRowById(1)?.data).toEqual({ id: 1, n: 100 }); // replaced
    const m = e.applyTransaction({ update: [{ id: 2, n: 200 }], merge: true });
    expect(m.updated).toHaveLength(1);
    expect(e.getRowById(2)?.data).toEqual({ id: 2, n: 200, s: 's2' }); // merged
    // update then remove the same id: removed row is the updated one
    const both = e.applyTransaction({ update: [{ id: 3, n: 33 }], remove: [3] });
    expect(both.removed[0].data.n).toBe(33);
    expect(e.getRowById(3)).toBeUndefined();
  });

  it('applyTransaction does not mutate the previous rawRows array', () => {
    const e = make();
    const before = e.getState().rawRows;
    const snapshot = before.slice();
    e.applyTransaction({ update: [{ id: 1, n: 9 }], add: [{ id: 99, n: 1 }], remove: [2] });
    expect(before).toEqual(snapshot);
    expect(e.getState().rawRows).not.toBe(before);
  });

  it('updateCell uses valueSetter and field mapping', () => {
    const e = new GridEngine<Rec>({
      columns: [
        col('title', { field: 'name' }),
        col('upper', { valueSetter: (row, v) => ({ ...row.data, upper: String(v).toUpperCase() }) }),
      ],
      rows: [{ id: 1, name: 'a', upper: 'A' }],
    });
    e.updateCell(1, 'title', 'zed');
    expect(e.getRowById(1)?.data.name).toBe('zed');
    e.updateCell(1, 'upper', 'q');
    expect(e.getRowById(1)?.data.upper).toBe('Q');
  });

  it('updateCells applies many edits in one pass and reports the count', () => {
    const e = make();
    let hooks = 0;
    e.registerPipelineHook({ transformRows: (r) => { hooks++; return r; } });
    const h0 = hooks;
    const spy = vi.fn();
    e.subscribe(spy);
    const n = e.updateCells([
      { rowId: 0, colKey: 'n', value: 'a' },
      { rowId: 0, colKey: 's', value: 'b' },
      { rowId: 'ghost', colKey: 'n', value: 1 },
      { rowId: 1, colKey: 'ghost', value: 1 },
      { rowId: 2, colKey: 'n', value: 'c' },
    ]);
    expect(n).toBe(3);
    expect(hooks).toBe(h0 + 1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(e.getRowById(0)?.data).toEqual({ id: 0, n: 'a', s: 'b' });
    expect(e.updateCells([])).toBe(0);
  });

  it('getCellValue / formatCellValue helpers', () => {
    const e = new GridEngine<Rec>({
      columns: [col('price', { dataType: 'currency' }), col('d', { valueGetter: (r) => (r.data.price as number) * 2 })],
      rows: [{ id: 1, price: 2.5 }],
    });
    const row = e.getRowById(1) as GridRow<Rec>;
    expect(e.getCellValue(row, 'd')).toBe(5);
    expect(e.formatCellValue(row, 'price')).toBe('$2.50');
    expect(e.getCellValue(row, 'nope')).toBeUndefined();
    expect(e.formatCellValue(row, 'nope')).toBe('');
  });

  it('getDistinctValues returns natural-sorted values with blanks as a leading null', () => {
    const e = new GridEngine<Rec>({
      columns: [col('v'), col('n')],
      rows: [
        { id: 1, v: 'item10', n: 3 },
        { id: 2, v: 'Item2', n: 1 },
        { id: 3, v: null, n: 10 },
        { id: 4, v: '', n: 2 },
        { id: 5, v: 'item10', n: { obj: 1 } },
        { id: 6, v: undefined, n: 2 },
      ],
    });
    expect(e.getDistinctValues('v')).toEqual([null, 'Item2', 'item10']);
    expect(e.getDistinctValues('n')).toEqual([1, 2, 3, 10]);
    expect(e.getDistinctValues('missing')).toEqual([]);
    expect(e.getDistinctValues('v', 1)).toEqual(['item10']);
  });
});

describe('GridEngine sort, filter and pagination APIs', () => {
  const make = () =>
    new GridEngine<Rec>({
      columns: [col('id'), col('n'), col('g')],
      rows: Array.from({ length: 25 }, (_, i) => ({ id: i, n: (i * 7) % 25, g: i % 2 ? 'odd' : 'even' })),
    });

  it('toggleSort cycles asc, desc, off, and multi keeps other keys', () => {
    const e = make();
    e.toggleSort('n');
    expect(e.getState().sortModel).toEqual([{ colKey: 'n', direction: 'asc' }]);
    e.toggleSort('n');
    expect(e.getState().sortModel).toEqual([{ colKey: 'n', direction: 'desc' }]);
    e.toggleSort('n');
    expect(e.getState().sortModel).toEqual([]);
    e.toggleSort('n');
    e.toggleSort('g', true);
    expect(e.getState().sortModel.map((m) => m.colKey)).toEqual(['n', 'g']);
    e.toggleSort('n', true);
    expect(e.getState().sortModel).toEqual([
      { colKey: 'n', direction: 'desc' },
      { colKey: 'g', direction: 'asc' },
    ]);
    e.toggleSort('n', true);
    expect(e.getState().sortModel).toEqual([{ colKey: 'g', direction: 'asc' }]);
    e.toggleSort('n'); // non-multi replaces
    expect(e.getState().sortModel).toEqual([{ colKey: 'n', direction: 'asc' }]);
  });

  it('setSortModel copies its input', () => {
    const e = make();
    const model: SortModelItem[] = [{ colKey: 'n', direction: 'asc' }];
    e.setSortModel(model);
    model.push({ colKey: 'g', direction: 'asc' });
    expect(e.getState().sortModel).toHaveLength(1);
  });

  it('column filters, replacement per column, compound filters and clearFilters', () => {
    const e = make();
    e.setColumnFilter({ colKey: 'g', operator: 'equals', value: 'odd' });
    expect(e.getState().filteredRowCount).toBe(12);
    e.setColumnFilter({ colKey: 'g', operator: 'equals', value: 'even' });
    expect(e.getState().filters).toHaveLength(1);
    expect(e.getState().filteredRowCount).toBe(13);
    e.setColumnFilter({ colKey: 'n', operator: 'lt', value: 5 });
    expect(e.getState().filters).toHaveLength(2);
    e.setColumnFilter(null, 'g');
    expect(e.getState().filters.map((f) => f.colKey)).toEqual(['n']);
    e.setColumnFilter(null);
    expect(e.getState().filters).toHaveLength(1);
    // the compound tree ANDs with the n < 5 column filter: n=7 (id 1) is excluded
    e.setCompoundFilter({ logic: 'OR', conditions: [{ colKey: 'n', operator: 'equals', value: 0 }, { colKey: 'n', operator: 'equals', value: 7 }] });
    expect(ids(e.getState().visibleRows)).toEqual([0]);
    e.setColumnFilter(null, 'n');
    expect(ids(e.getState().visibleRows)).toEqual([0, 1]);
    e.setQuickSearch('zzz');
    expect(e.getState().visibleRows).toHaveLength(0);
    e.clearFilters();
    expect(e.getState().visibleRows).toHaveLength(25);
    expect(e.getState().quickSearch).toBe('');
    expect(e.getState().compoundFilter).toBeNull();
  });

  it('pagination clamps, resets on filter change and exposes pageCount', () => {
    const e = make();
    e.setPagination({ enabled: true, pageSize: 10 });
    expect(e.getState().pageCount).toBe(3);
    e.setPageIndex(2);
    expect(e.getState().visibleRows).toHaveLength(5);
    e.setPageIndex(50);
    expect(e.getState().pagination.pageIndex).toBe(2);
    e.setPageIndex(-3);
    expect(e.getState().pagination.pageIndex).toBe(0);
    e.setPageIndex(2);
    e.setQuickSearch('odd');
    expect(e.getState().pagination.pageIndex).toBe(0);
    expect(e.getState().pageCount).toBe(2);
    e.setPageSize(0);
    expect(e.getState().pagination.pageSize).toBe(1);
    expect(e.getState().pageCount).toBe(12);
    e.setPageSize(100);
    expect(e.getState().pageCount).toBe(1);
    expect(e.getState().visibleRows).toHaveLength(12);
  });

  it('removing rows re-clamps the page index', () => {
    const e = make();
    e.setPagination({ enabled: true, pageSize: 10, pageIndex: 2 });
    e.removeRows(Array.from({ length: 10 }, (_, i) => i + 15));
    expect(e.getState().pagination.pageIndex).toBe(1);
    expect(e.getState().visibleRows).toHaveLength(5);
  });
});

describe('GridEngine selection and editing state', () => {
  const make = () =>
    new GridEngine<Rec>({
      columns: [col('id'), col('n')],
      rows: Array.from({ length: 8 }, (_, i) => ({ id: i, n: i })),
      filters: [{ colKey: 'n', operator: 'gte', value: 2 }],
    });

  it('toggleRowSelection toggles or forces', () => {
    const e = make();
    e.toggleRowSelection(3);
    expect(e.getState().selectedRowIds.has(3)).toBe(true);
    e.toggleRowSelection(3);
    expect(e.getState().selectedRowIds.has(3)).toBe(false);
    e.toggleRowSelection(4, true);
    e.toggleRowSelection(4, true);
    expect([...e.getState().selectedRowIds]).toEqual([4]);
    e.toggleRowSelection(4, false);
    expect(e.getState().selectedRowIds.size).toBe(0);
  });

  it('selectAllRows covers the filtered rows only; selected set identity changes', () => {
    const e = make();
    const before = e.getState().selectedRowIds;
    e.selectAllRows(true);
    expect([...e.getState().selectedRowIds].sort()).toEqual([2, 3, 4, 5, 6, 7]);
    expect(e.getState().selectedRowIds).not.toBe(before);
    e.selectAllRows(false);
    expect(e.getState().selectedRowIds.size).toBe(0);
  });

  it('selectAllRows skips group and detail rows', () => {
    const e = make();
    e.registerPipelineHook({
      transformRows: (rows) => [
        { id: 'grp', data: {}, kind: 'group' },
        ...rows,
        { id: 'det', data: {}, kind: 'detail' },
      ],
    });
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.has('grp')).toBe(false);
    expect(e.getState().selectedRowIds.has('det')).toBe(false);
    expect(e.getState().selectedRowIds.size).toBe(6);
  });

  it('active cell resets the selection range; ranges and editing cell are settable', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 1, colIndex: 1 });
    // Addresses get rowId and colKey filled in from the indexes (roadmap 3.6)
    const at = { rowIndex: 1, colIndex: 1, rowId: 3, colKey: 'n' };
    expect(e.getState().selectionRanges).toEqual([{ start: at, end: at }]);
    e.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }]);
    expect(e.getState().selectionRanges[0].end.rowIndex).toBe(2);
    expect(e.getState().selectionRanges[0].end.rowId).toBe(4);
    e.setEditingCell({ rowIndex: 1, colIndex: 1 });
    expect(e.getState().editingCell).toEqual(at);
    e.setActiveCell(null);
    expect(e.getState().activeCell).toBeNull();
    e.setValidationErrors({ '1:n': { valid: false, message: 'bad' } });
    expect(e.getState().validationErrors['1:n'].message).toBe('bad');
  });
});

describe('GridEngine state persistence', () => {
  const cols = () => [col('a'), col('b'), col('c', { flex: 1 }), col('d')];
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: i, a: i % 5, b: `x${i}`, c: i, d: i % 2 }));

  it('serialize / JSON / restore round-trips and reproduces the same view', () => {
    const a = new GridEngine<Rec>({ columns: cols(), rows });
    a.setSortModel([{ colKey: 'a', direction: 'desc' }, { colKey: 'b', direction: 'asc', nullsPosition: 'first' }]);
    a.setFilters([{ colKey: 'd', operator: 'equals', value: 1 }]);
    a.setQuickSearch('x');
    a.setColumnHidden('c', true);
    a.setColumnPinned('b', 'right');
    a.moveColumn('d', 'a');
    a.setColumnWidth('a', 222);
    a.setPagination({ enabled: true, pageSize: 4, pageIndex: 1 });
    a.setGrouping({ columns: ['a'], defaultExpanded: false });

    const snap = JSON.parse(JSON.stringify(a.serializeState()));
    expect(snap.version).toBe(2);
    expect(snap.hiddenColumns).toEqual(['c']);
    expect(snap.pinnedColumns.b).toBe('right');

    const b = new GridEngine<Rec>({ columns: cols(), rows });
    b.restoreState(snap);
    expect(ids(b.getState().visibleRows)).toEqual(ids(a.getState().visibleRows));
    expect(visibleKeys(b)).toEqual(visibleKeys(a));
    expect(b.serializeState()).toEqual(a.serializeState());
    expect(b.getState().grouping.defaultExpanded).toBe(false);
  });

  it('serializeState returns copies, and a partial restore leaves the rest alone', () => {
    const a = new GridEngine<Rec>({ columns: cols(), rows });
    const snap = a.serializeState();
    snap.sortModel.push({ colKey: 'a', direction: 'asc' });
    snap.columnOrder.pop();
    expect(a.getState().sortModel).toHaveLength(0);
    expect(a.getState().columnOrder).toHaveLength(4);
    a.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    a.restoreState({ quickSearch: 'x1' });
    expect(a.getState().sortModel).toHaveLength(1);
    expect(a.getState().quickSearch).toBe('x1');
  });
});

// ---------- the big one: incremental updates must match a fresh engine ----------

describe('GridEngine incremental updates equal a freshly built engine (property tests)', () => {
  const NAMES = ['ann', 'Bob', 'cy', 'Dee', 'eve', 'Fay', 'gus', 'Hal', 'item2', 'item10', 'item1'];
  const GRPS = ['x', 'y', 'z'];

  const columns = (): ColumnDef<Rec>[] => [
    col('id'),
    col('name'),
    col('score'),
    col('grp'),
    // second column over the same field as `score`
    col('scoreCopy', { field: 'score' }),
    // computed column
    col('calc', { valueGetter: (r) => ((r.data.score as number | undefined) ?? 0) * 2 + ((r.data.id as number) % 3) }),
    // comparator column reading the `name` field
    col('byLen', { field: 'name', comparator: (a, b) => String(a).length - String(b).length }),
    // writing this column also rewrites `score`
    col('both', { field: 'grp', valueSetter: (row, v) => ({ ...row.data, grp: v, score: String(v).length }) }),
  ];

  const SORTABLE = ['name', 'score', 'grp', 'scoreCopy', 'calc', 'byLen', 'id'];

  function randomRecord(rnd: () => number, id: number): Rec {
    return { id, name: pick(rnd, NAMES), score: Math.floor(rnd() * 12), grp: pick(rnd, GRPS) };
  }

  function randomSort(rnd: () => number): SortModelItem[] {
    const n = pick(rnd, [0, 1, 1, 2, 3]);
    const pool = [...SORTABLE];
    const out: SortModelItem[] = [];
    for (let i = 0; i < n; i++) {
      out.push({
        colKey: pool.splice(Math.floor(rnd() * pool.length), 1)[0],
        direction: rnd() < 0.5 ? 'asc' : 'desc',
      });
    }
    return out;
  }

  function randomFilters(rnd: () => number): ColumnFilter[] {
    const n = pick(rnd, [0, 0, 1, 1, 2]);
    const out: ColumnFilter[] = [];
    const makers: Array<() => ColumnFilter> = [
      () => ({ colKey: 'name', operator: 'contains', value: pick(rnd, ['a', 'e', 'i', 'item']) }),
      () => ({ colKey: 'score', operator: 'gt', value: Math.floor(rnd() * 10) }),
      () => ({ colKey: 'grp', operator: 'in', value: [pick(rnd, GRPS), pick(rnd, GRPS)] }),
      () => ({ colKey: 'scoreCopy', operator: 'lte', value: Math.floor(rnd() * 12) }),
      () => ({ colKey: 'calc', operator: 'between', value: 2, valueTo: 12 + Math.floor(rnd() * 8) }),
      () => ({ colKey: 'id', operator: 'notEquals', value: Math.floor(rnd() * 30) }),
    ];
    for (let i = 0; i < n; i++) out.push(pick(rnd, makers)());
    return out;
  }

  function fresh(e: GridEngine<Rec>): GridEngine<Rec> {
    const s = e.getState();
    return new GridEngine<Rec>({
      columns: columns(),
      rows: s.rawRows,
      sortModel: s.sortModel,
      filters: s.filters,
      compoundFilter: s.compoundFilter,
      quickSearch: s.quickSearch,
    });
  }

  function assertEquivalent(e: GridEngine<Rec>, label: string): void {
    const f = fresh(e);
    const a = e.getState();
    const b = f.getState();
    expect(a.visibleRows.map((r) => [r.id, r.data]), label).toEqual(b.visibleRows.map((r) => [r.id, r.data]));
    expect(a.filteredRowCount, label).toBe(b.filteredRowCount);
    expect(a.totalRowCount, label).toBe(b.totalRowCount);
    // every visible row must be the current object from rawRows (no stale row objects)
    const byId = new Map(a.rawRows.map((r) => [r.id, r]));
    for (const r of a.visibleRows) expect(byId.get(r.id), `${label} stale row ${String(r.id)}`).toBe(r);
    for (const r of a.processedRows) expect(byId.get(r.id), `${label} stale processed row ${String(r.id)}`).toBe(r);
    // selection addresses always agree with the rows and columns they name
    const addrs = [a.activeCell, a.editingCell, ...a.selectionRanges.flatMap((r) => [r.start, r.end])];
    for (const ad of addrs) {
      if (!ad) continue;
      expect(a.visibleRows[ad.rowIndex]?.id, `${label} address row`).toBe(ad.rowId);
      expect(a.visibleColumns[ad.colIndex]?.key, `${label} address col`).toBe(ad.colKey);
    }
  }

  function runSequence(seed: number, steps: number, useBatches: boolean): number {
    const rnd = prng(seed);
    let nextId = 100;
    const rows = Array.from({ length: 10 + Math.floor(rnd() * 40) }, (_, i) => randomRecord(rnd, i));
    // These sequences keep an editor open and compare with a fresh engine, so rows must not be held
    const e = new GridEngine<Rec>({ columns: columns(), rows, holdRowsWhileEditing: false });
    let checks = 0;
    e.setActiveCell({ rowIndex: 2, colIndex: 1 });
    e.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 4, colIndex: 2 } }]);
    e.setEditingCell({ rowIndex: 3, colIndex: 2 });

    // Replay the row events onto a shadow list. It must always match rawRows.
    let shadow: Array<string | number> = e.getState().rawRows.map((r) => r.id);
    e.onRowsChanged((ev) => {
      for (const { index } of [...ev.removed].sort((a, b) => b.index - a.index)) shadow.splice(index, 1);
      for (const { row, index } of [...ev.added].sort((a, b) => a.index - b.index)) shadow.splice(index, 0, row.id);
      for (const m of ev.moved) {
        shadow.splice(m.fromIndex, 1);
        shadow.splice(m.toIndex, 0, m.rowId);
      }
      for (const { oldId, newId } of ev.replaced) shadow = shadow.map((id) => (id === oldId ? newId : id));
    });

    const rawIds = () => e.getState().rawRows.map((r) => r.id);
    const anyId = () => (rnd() < 0.05 ? 'ghost' : pick(rnd, rawIds().length ? rawIds() : [0]));
    const randomValue = (colKey: string): unknown => {
      switch (colKey) {
        case 'name': return pick(rnd, NAMES);
        case 'grp': case 'both': return pick(rnd, [...GRPS, 'yy', null]);
        case 'id': return Math.floor(rnd() * 30);
        default: return rnd() < 0.1 ? null : Math.floor(rnd() * 12);
      }
    };
    const cellKeys = ['name', 'score', 'grp', 'scoreCopy', 'both', 'calc', 'byLen', 'id'];

    const op = (): string => {
      const k = Math.floor(rnd() * 17);
      switch (k) {
        case 0: e.setSortModel(randomSort(rnd)); return 'sort';
        case 1: e.setFilters(randomFilters(rnd)); return 'filters';
        case 2: e.setQuickSearch(pick(rnd, ['', '', 'a', 'item', 'x', 'e y', '3'])); return 'search';
        case 3: case 4: case 5: case 6: {
          const colKey = pick(rnd, cellKeys);
          e.updateCell(anyId(), colKey, randomValue(colKey));
          return `updateCell ${colKey}`;
        }
        case 7: {
          const updates = Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => {
            const colKey = pick(rnd, cellKeys);
            return { rowId: anyId(), colKey, value: randomValue(colKey) };
          });
          e.updateCells(updates);
          return 'updateCells';
        }
        case 8: case 9: {
          const merge = rnd() < 0.5;
          const present = rawIds();
          const update = Array.from({ length: Math.floor(rnd() * 3) }, () =>
            merge
              ? { id: pick(rnd, present), score: Math.floor(rnd() * 12) }
              : { ...randomRecord(rnd, 0), id: pick(rnd, present) }
          );
          const remove = rnd() < 0.3 ? [pick(rnd, present), 'ghost'] : [];
          const add = Array.from({ length: Math.floor(rnd() * 3) }, () => randomRecord(rnd, nextId++));
          const addIndex = rnd() < 0.5 ? Math.floor(rnd() * (present.length + 2)) : undefined;
          // do not both update and remove the same id: result lists differ but state is fine either way
          e.applyTransaction({ update, remove, add, addIndex, merge });
          return `tx merge=${merge} u=${update.length} r=${remove.length} a=${add.length}`;
        }
        case 10: e.addRow(randomRecord(rnd, nextId++), rnd() < 0.5 ? Math.floor(rnd() * 20) : undefined); return 'addRow';
        case 11: if (rawIds().length > 3) e.removeRows([pick(rnd, rawIds())]); return 'removeRows';
        case 12: { const p = rawIds(); e.moveRow(pick(rnd, p), pick(rnd, p)); return 'moveRow'; }
        case 13: e.setColumnWidth('name', 100 + Math.floor(rnd() * 100)); return 'width';
        case 15: {
          const target = pick(rnd, rawIds());
          e.replaceRowId(target, `k${nextId++}`);
          return 'replaceRowId';
        }
        case 16: {
          const present = rawIds();
          const merge = rnd() < 0.5;
          const add = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () =>
            rnd() < 0.6
              ? { id: pick(rnd, present), data: randomRecord(rnd, 0) }
              : randomRecord(rnd, nextId++)
          );
          const remove = rnd() < 0.2 ? [pick(rnd, present)] : [];
          e.applyTransaction({ add, remove, upsert: true, merge, addIndex: rnd() < 0.5 ? 0 : undefined });
          return `upsert merge=${merge} a=${add.length} r=${remove.length}`;
        }
        default: {
          e.setCompoundFilter(
            rnd() < 0.4
              ? { logic: pick(rnd, ['AND', 'OR'] as const), conditions: [{ colKey: 'score', operator: 'lt', value: 8 }, { colKey: 'grp', operator: 'equals', value: 'x' }] }
              : null
          );
          return 'compound';
        }
      }
    };

    for (let step = 0; step < steps; step++) {
      let label: string;
      if (useBatches && rnd() < 0.3) {
        const parts: string[] = [];
        e.batch(() => {
          for (let i = 0; i < 1 + Math.floor(rnd() * 3); i++) parts.push(op());
        });
        label = `seed=${seed} step=${step} batch[${parts.join(', ')}]`;
      } else {
        label = `seed=${seed} step=${step} ${op()}`;
      }
      assertEquivalent(e, label);
      expect(shadow, `${label} row events`).toEqual(e.getState().rawRows.map((r) => r.id));
      checks++;
    }
    return checks;
  }

  it('random op sequences, no batching', () => {
    let total = 0;
    for (let seed = 1; seed <= 40; seed++) total += runSequence(seed, 40, false);
    expect(total).toBe(1600);
  });

  it('random op sequences, with batching', () => {
    let total = 0;
    for (let seed = 500; seed < 520; seed++) total += runSequence(seed, 40, true);
    expect(total).toBe(800);
  });

  it('editing a sorted column re-orders; editing an unrelated column keeps order and the sorted array patched', () => {
    const e = new GridEngine<Rec>({
      columns: columns(),
      rows: [
        { id: 0, name: 'a', score: 3, grp: 'x' },
        { id: 1, name: 'b', score: 1, grp: 'y' },
        { id: 2, name: 'c', score: 2, grp: 'x' },
      ],
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    expect(ids(e.getState().visibleRows)).toEqual([1, 2, 0]);
    e.updateCell(0, 'score', 0);
    expect(ids(e.getState().visibleRows)).toEqual([0, 1, 2]);
    e.updateCell(1, 'name', 'zzz');
    expect(ids(e.getState().visibleRows)).toEqual([0, 1, 2]);
    expect(e.getState().visibleRows[1].data.name).toBe('zzz');
  });

  it('editing a column that shares a field with a sorted column re-sorts', () => {
    const e = new GridEngine<Rec>({
      columns: columns(),
      rows: [
        { id: 0, name: 'a', score: 3, grp: 'x' },
        { id: 1, name: 'b', score: 1, grp: 'y' },
      ],
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    expect(ids(e.getState().visibleRows)).toEqual([1, 0]);
    e.updateCell(0, 'scoreCopy', 0);
    expect(ids(e.getState().visibleRows)).toEqual([0, 1]);
  });

  it('editing a column that shares a field with a filtered column re-filters', () => {
    const e = new GridEngine<Rec>({
      columns: columns(),
      rows: [
        { id: 0, name: 'a', score: 3, grp: 'x' },
        { id: 1, name: 'b', score: 1, grp: 'y' },
      ],
      filters: [{ colKey: 'score', operator: 'gt', value: 2 }],
    });
    expect(ids(e.getState().visibleRows)).toEqual([0]);
    e.updateCell(1, 'scoreCopy', 9);
    expect(ids(e.getState().visibleRows)).toEqual([0, 1]);
  });

  it('a valueSetter that rewrites another field still re-sorts and re-filters', () => {
    const e = new GridEngine<Rec>({
      columns: columns(),
      rows: [
        { id: 0, name: 'a', score: 3, grp: 'x' },
        { id: 1, name: 'b', score: 1, grp: 'y' },
      ],
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    e.updateCell(0, 'both', 'q'); // sets score = 1 (length of 'q')
    e.updateCell(1, 'both', 'qqqqq'); // sets score = 5
    expect(e.getState().visibleRows.map((r) => r.data.score)).toEqual([1, 5]);
    expect(ids(e.getState().visibleRows)).toEqual([0, 1]);
  });
});

// ---------- server-side row model ----------

interface PendingCall {
  req: ServerBlockRequest;
  resolve: (r: ServerBlockResponse<Rec>) => void;
  reject: (e: unknown) => void;
}

function fakeSource(total: number, blockSize = 10, maxCachedBlocks?: number) {
  const calls: PendingCall[] = [];
  const source: ServerDataSource<Rec> = {
    blockSize,
    maxCachedBlocks,
    getRows: (req) =>
      new Promise((resolve, reject) => {
        calls.push({ req, resolve, reject });
      }),
  };
  const respond = (call: PendingCall, tag = 'r'): void => {
    const rows: Rec[] = [];
    for (let i = call.req.startRow; i < Math.min(call.req.endRow, total); i++) rows.push({ id: `${tag}${i}`, n: i });
    call.resolve({ rows, totalRows: total });
  };
  return { source, calls, respond };
}

describe('GridEngine server-side mode', () => {
  const cols = [col('id'), col('n')];

  it('requests the first block on construction and reports loading flags', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    expect(e.isServerSide()).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0].req).toMatchObject({ startRow: 0, endRow: 10, sortModel: [], filters: [], quickSearch: '' });
    expect(e.getState().serverSide).toEqual({ enabled: true, loading: true, initialLoad: true, error: null });
    respond(calls[0]);
    await flush();
    const s = e.getState();
    expect(s.serverSide).toEqual({ enabled: true, loading: false, initialLoad: false, error: null });
    expect(s.filteredRowCount).toBe(35);
    expect(s.totalRowCount).toBe(35);
    expect(s.visibleRows).toHaveLength(35);
    expect(s.visibleRows[0].data.n).toBe(0);
    expect(s.visibleRows[9].data.n).toBe(9);
    e.destroy();
  });

  it('visibleRows is sparse: unloaded rows are holes', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    respond(calls[0]);
    await flush();
    const rows = e.getState().visibleRows;
    for (let i = 0; i < 10; i++) expect(i in rows).toBe(true);
    for (let i = 10; i < 35; i++) expect(i in rows).toBe(false);
    expect(e.getState().processedRows).toBe(rows);
    expect(e.getVirtualizer()).toBeDefined();
    e.destroy();
  });

  it('ensureRowsLoaded loads missing blocks once and de-duplicates', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    respond(calls[0]);
    await flush();
    e.ensureRowsLoaded(12, 27);
    expect(calls.map((c) => c.req.startRow)).toEqual([0, 10, 20]);
    expect(e.getState().serverSide.loading).toBe(true);
    e.ensureRowsLoaded(12, 27);
    e.ensureRowsLoaded(15, 18);
    expect(calls).toHaveLength(3);
    respond(calls[1]);
    respond(calls[2]);
    await flush();
    expect(e.getState().serverSide.loading).toBe(false);
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(30);
    e.ensureRowsLoaded(0, 29);
    expect(calls).toHaveLength(3); // cached
    e.ensureRowsLoaded(30, 34);
    expect(calls).toHaveLength(4);
    expect(calls[3].req).toMatchObject({ startRow: 30, endRow: 40 });
    respond(calls[3]);
    await flush();
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(35);
    expect(e.getState().visibleRows[34].data.n).toBe(34);
    e.destroy();
  });

  it('ensureRowsLoaded is a no-op on a client-side engine', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: [{ id: 1, n: 1 }] });
    expect(() => e.ensureRowsLoaded(0, 10)).not.toThrow();
    expect(e.isServerSide()).toBe(false);
    expect(() => e.refreshServerSide()).not.toThrow();
  });

  it('sort, filter and search changes clear blocks and refetch with the new query', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    respond(calls[0]);
    await flush();

    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(calls).toHaveLength(2);
    expect(calls[1].req.sortModel).toEqual([{ colKey: 'n', direction: 'desc' }]);
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(0);
    expect(e.getState().serverSide.loading).toBe(true);
    respond(calls[1], 's');
    await flush();
    expect(e.getState().visibleRows[0].id).toBe('s0');

    e.setFilters([{ colKey: 'n', operator: 'gt', value: 3 }]);
    expect(calls).toHaveLength(3);
    expect(calls[2].req.filters).toHaveLength(1);
    respond(calls[2], 'f');
    await flush();

    e.setQuickSearch('abc');
    expect(calls).toHaveLength(4);
    expect(calls[3].req.quickSearch).toBe('abc');
    respond(calls[3], 'q');
    await flush();
    expect(e.getState().visibleRows[0].id).toBe('q0');

    // setting an identical query does not refetch
    e.setQuickSearch('abc');
    expect(calls).toHaveLength(4);
    e.destroy();
  });

  it('keeps the filtered count equal to the server total after a query change', async () => {
    const totals = [35, 4];
    const calls: PendingCall[] = [];
    const source: ServerDataSource<Rec> = {
      blockSize: 10,
      getRows: (req) => new Promise((resolve, reject) => calls.push({ req, resolve, reject })),
    };
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    calls[0].resolve({ rows: Array.from({ length: 10 }, (_, i) => ({ id: i, n: i })), totalRows: totals[0] });
    await flush();
    expect(e.getState().filteredRowCount).toBe(35);
    e.setQuickSearch('x');
    calls[1].resolve({ rows: Array.from({ length: 4 }, (_, i) => ({ id: `f${i}`, n: i })), totalRows: totals[1] });
    await flush();
    expect(e.getState().filteredRowCount).toBe(4);
    expect(e.getState().visibleRows).toHaveLength(4);
    e.destroy();
  });

  it('ignores a stale response from an old query', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    // query 1 request (calls[0]) still pending; change the query
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(calls).toHaveLength(2);
    respond(calls[0], 'old');
    await flush();
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(0);
    respond(calls[1], 'new');
    await flush();
    const rows = e.getState().visibleRows;
    expect(rows[0].id).toBe('new0');
    expect(rows.filter(Boolean).every((r) => String(r.id).startsWith('new'))).toBe(true);
    expect(e.getState().serverSide.loading).toBe(false);
    e.destroy();
  });

  it('loading clears even when the stale response arrives after the fresh one', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    respond(calls[1], 'new');
    await flush();
    respond(calls[0], 'old');
    await flush();
    expect(e.getState().visibleRows[0].id).toBe('new0');
    expect(e.getState().serverSide.loading).toBe(false);
    e.destroy();
  });

  it('a rejecting data source sets the error and refreshServerSide retries', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    calls[0].reject(new Error('server down'));
    await flush();
    let ss = e.getState().serverSide;
    expect(ss.error).toBe('server down');
    expect(ss.loading).toBe(false);
    expect(ss.initialLoad).toBe(true);
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(0);

    e.refreshServerSide();
    expect(calls).toHaveLength(2);
    expect(e.getState().serverSide.loading).toBe(true);
    expect(e.getState().serverSide.error).toBeNull();
    respond(calls[1]);
    await flush();
    ss = e.getState().serverSide;
    expect(ss).toEqual({ enabled: true, loading: false, initialLoad: false, error: null });
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(10);
    e.destroy();
  });

  it('non-Error rejections are stringified', async () => {
    const { source, calls } = fakeSource(5);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    calls[0].reject('plain string');
    await flush();
    expect(e.getState().serverSide.error).toBe('plain string');
    e.destroy();
  });

  it('refreshServerSide drops cached blocks and refetches', async () => {
    const { source, calls, respond } = fakeSource(35);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    respond(calls[0], 'a');
    await flush();
    e.refreshServerSide();
    expect(calls).toHaveLength(2);
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(0);
    respond(calls[1], 'b');
    await flush();
    expect(e.getState().visibleRows[0].id).toBe('b0');
    e.destroy();
  });

  it('refetches the block the viewport is on after a refresh', async () => {
    const { source, calls, respond } = fakeSource(100);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    respond(calls[0]);
    await flush();
    e.ensureRowsLoaded(50, 59);
    respond(calls[1]);
    await flush();
    e.refreshServerSide();
    const starts = calls.slice(2).map((c) => c.req.startRow);
    expect(starts).toContain(50);
    e.destroy();
  });

  it('keeps at most maxCachedBlocks blocks and refetches evicted ones', async () => {
    const { source, calls, respond } = fakeSource(100, 10, 2);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    respond(calls[0]);
    await flush();
    for (const start of [10, 20]) {
      e.ensureRowsLoaded(start, start + 9);
      respond(calls[calls.length - 1]);
      await flush();
    }
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(20);
    const before = calls.length;
    e.ensureRowsLoaded(0, 9); // evicted: needs a refetch
    expect(calls.length).toBe(before + 1);
    expect(calls[before].req.startRow).toBe(0);
    e.destroy();
  });

  it('subscribers are notified when a block arrives', async () => {
    const { source, calls, respond } = fakeSource(10);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source });
    const spy = vi.fn();
    e.subscribe(spy);
    respond(calls[0]);
    await flush();
    expect(spy).toHaveBeenCalled();
    expect(e.getState().visibleRows).toHaveLength(10);
    e.destroy();
  });
});

describe('large transactions and distinct values', () => {
  type Row = { id: number; a?: number };

  describe('audit grid-engine', () => {
    it('applyTransaction inserts a very large batch at addIndex', () => {
      const engine = new GridEngine<Row>({
        rows: [{ id: 1 }, { id: 2 }],
        columns: [{ key: 'a', title: 'A' }],
      });
      const add: Row[] = [];
      for (let i = 0; i < 200000; i++) add.push({ id: 100 + i });
      const res = engine.applyTransaction({ add, addIndex: 1 });
      expect(res.added).toHaveLength(200000);
      const rows = engine.getState().rawRows;
      expect(rows).toHaveLength(200002);
      expect(rows[0].id).toBe(1);
      expect(rows[1].id).toBe(100);
      expect(rows[200001].id).toBe(2);
    });

    it('getDistinctValues reports NaN as blank and sorts numerically', () => {
      const engine = new GridEngine<Row>({
        rows: [3, NaN, 1, NaN, 2].map((a, i) => ({ id: i, a })),
        columns: [{ key: 'a', title: 'A' }],
      });
      expect(engine.getDistinctValues('a')).toEqual([null, 1, 2, 3]);
    });
  });
});

describe('restoreState, options and server group ids', () => {
  type Rec = Record<string, unknown>;
  const cols = [
    { key: 'region', title: 'Region' },
    { key: 'team', title: 'Team' },
    { key: 'revenue', title: 'Revenue', dataType: 'number' as const, aggFunc: 'sum' as const },
    { key: 'd', title: 'D', dataType: 'date' as const },
  ];
  const rows = [
    { id: '1', region: 'E', team: 'A', revenue: 1, d: '2024-03-04' },
    { id: '2', region: 'W', team: 'B', revenue: 2, d: '2024-03-12' },
  ];
  const pivotBase = { enabled: true, rowGroupColumns: ['region'], pivotColumns: ['team'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] };
  const make = () => {
    const e = new GridEngine<Rec>({ columns: cols, rows } as never);
    e.registerPipelineHook(createEnterprisePipelineHook());
    return e;
  };

  afterEach(() => vi.useRealTimers());

  describe('restoreState pivot validation', () => {
    for (const bad of [5, { a: 1 }, true]) {
      it(`drops a pivot filter whose values is ${JSON.stringify(bad)}`, () => {
        const e = make();
        let report: ReturnType<typeof e.restoreState> | undefined;
        expect(() => {
          report = e.restoreState({ version: 2, pivot: { ...pivotBase, filters: [{ colKey: 'region', values: bad }] } } as never);
        }).not.toThrow();
        expect(report!.dropped.some((d) => d.path.startsWith('pivot.filters[0]'))).toBe(true);
        expect(e.getState().pivot.filters ?? []).toHaveLength(0);
      });
    }
    it('drops malformed label, top and total filters and keeps a good one', () => {
      const e = make();
      const { dropped } = e.restoreState({
        version: 2,
        pivot: {
          ...pivotBase,
          filters: [
            { colKey: 'region', label: { operator: 'equals', value: 5 } },
            { colKey: 'region', top: { n: 'x' } },
            { colKey: 'region', total: 7 },
            { colKey: 'region', values: ['E'] },
          ],
        },
      } as never);
      expect(dropped.map((d) => d.path)).toEqual(['pivot.filters[0].label', 'pivot.filters[1].top', 'pivot.filters[2].total']);
      expect(e.getState().pivot.filters).toEqual([{ colKey: 'region', values: ['E'] }]);
    });
    it('drops a value column with an unknown aggFunc', () => {
      const e = make();
      const { dropped } = e.restoreState({ version: 2, pivot: { ...pivotBase, valueColumns: [{ colKey: 'revenue', aggFunc: 'nope' }] } } as never);
      expect(dropped.map((d) => d.path)).toEqual(['pivot.valueColumns[0]']);
    });
    it('rolls back to the previous state when the recompute throws', () => {
      const e = make();
      e.restoreState({ version: 2, quickSearch: 'keep', pivot: { ...pivotBase, enabled: false } } as never);
      const real = e.recompute.bind(e);
      const spy = vi.spyOn(e, 'recompute').mockImplementationOnce(() => {
        throw new Error('boom');
      });
      const report = e.restoreState({ version: 2, quickSearch: 'changed', pivot: pivotBase } as never);
      spy.mockRestore();
      expect(report.dropped.some((d) => d.path === 'state' && d.reason.includes('boom'))).toBe(true);
      expect(e.getState().quickSearch).toBe('keep');
      expect(e.getState().pivot.enabled).toBe(false);
      expect(() => real(true)).not.toThrow();
    });
  });

  describe('restoreState compound filter', () => {
    const compound = { logic: 'AND', conditions: [{ colKey: 'region', operator: 'equals', value: 'E' }] };
    it('is kept by a restore of only filters', () => {
      const e = new GridEngine<Rec>({ columns: cols, rows } as never);
      e.restoreState({ compoundFilter: compound } as never);
      e.restoreState({ filters: [] } as never, { only: ['filters'] });
      expect(e.getState().compoundFilter).not.toBeNull();
    });
    it('is cleared by a whole-state restore with no compound filter', () => {
      const e = new GridEngine<Rec>({ columns: cols, rows } as never);
      e.restoreState({ compoundFilter: compound } as never);
      e.restoreState({ version: 2, filters: [] } as never);
      expect(e.getState().compoundFilter).toBeNull();
    });
  });

  describe('relative filters across midnight in memos', () => {
    it('facet counts follow the new day', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2024, 2, 4, 23, 59));
      const e = new GridEngine<Rec>({ columns: cols, rows } as never);
      e.setFilters([{ colKey: 'd', operator: 'relative', value: 'today' }]);
      expect([...e.getFilterFacets('region').counts.keys()]).toEqual(['E']);
      vi.setSystemTime(new Date(2024, 2, 12, 0, 1));
      expect([...e.getFilterFacets('region').counts.keys()]).toEqual(['W']);
    });
    it('the pivot columns follow the new day', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2024, 2, 4, 23, 59));
      const e = make();
      e.restoreState({ version: 2, pivot: pivotBase } as never);
      e.setFilters([{ colKey: 'd', operator: 'relative', value: 'today' }]);
      const teams = () => e.getState().visibleColumns.map((c) => c.key).filter((k) => k.startsWith('pivot::') && !k.includes('TOTAL'));
      expect(teams().join()).toContain('A');
      expect(teams().join()).not.toContain('B');
      vi.setSystemTime(new Date(2024, 2, 12, 0, 1));
      e.setPagination({ pageIndex: 0 });
      expect(teams().join()).toContain('B');
      expect(teams().join()).not.toContain('A');
    });
  });

  describe('options arguments must be objects', () => {
    const rows = [{ id: '1', kind: 'data', data: { region: 'E' } }] as never[];
    const columns = [{ key: 'region', title: 'Region' }] as never[];
    const calls: Array<[string, (bad: unknown) => unknown]> = [
      ['exportToXlsxBytes', (b) => exportToXlsxBytes(rows, columns, b as never)],
      ['exportToXlsxStream', (b) => exportToXlsxStream(rows, columns, b as never)],
      ['exportToJSON', (b) => exportToJSON(rows, columns, b as never)],
      ['exportToPdfBytes', (b) => exportToPdfBytes(rows, columns, b as never)],
      ['exportToCSV', (b) => exportToCSV(rows, columns, b as never)],
      ['exportToTSV', (b) => exportToTSV(rows, columns, b as never)],
    ];
    for (const [name, call] of calls) {
      it(`${name} throws a TypeError for a string, and takes an object or nothing`, () => {
        expect(() => call('Sheet')).toThrow(TypeError);
        expect(() => call('Sheet')).toThrow(new RegExp(name));
        expect(() => call(undefined)).not.toThrow();
        expect(() => call({})).not.toThrow();
      });
    }
    it('filterRows throws for an array query', () => {
      expect(() => filterRows(rows, columns, [] as never)).toThrow(TypeError);
      expect(() => filterRows(rows, columns, {})).not.toThrow();
    });
  });

  describe('applyExternalUpdate', () => {
    it('writes the raw value and does not run valueSetter', () => {
      const setter = vi.fn((row: { data: Rec }, v: unknown) => ({ ...row.data, region: `set:${String(v)}` }));
      const e = new GridEngine<Rec>({ columns: [{ key: 'region', title: 'R', valueSetter: setter }], rows } as never);
      e.applyExternalUpdate('1', { region: 'pushed' });
      expect(setter).not.toHaveBeenCalled();
      expect(e.getRowById('1')!.data.region).toBe('pushed');
      e.updateCell('1', 'region', 'typed');
      expect(e.getRowById('1')!.data.region).toBe('set:typed');
    });
  });

  describe('pivot columns keep their identity', () => {
    it('when the data changes and the pivot has nested column groups', () => {
      const e = new GridEngine<Rec>({ columns: [...cols, { key: 'q', title: 'Q' }], rows: rows.map((r) => ({ ...r, q: 'Q1' })) } as never);
      e.registerPipelineHook(createEnterprisePipelineHook());
      e.restoreState({ version: 2, pivot: { ...pivotBase, pivotColumns: ['team', 'q', 'd'], columnSubtotals: 'end' } } as never);
      const first = [...e.getState().visibleColumns];
      expect(first.some((c) => Array.isArray(c.groupHeader))).toBe(true);
      e.setRows(rows.map((r) => ({ ...r, q: 'Q1', revenue: 9 })) as never);
      const after = e.getState().visibleColumns;
      expect(after).toHaveLength(first.length);
      first.forEach((c, i) => expect(after[i]).toBe(c));
    });
  });

  describe('server groups keep a duplicate id findable after a key change', () => {
    it('finds the second row of a key once the first row changes key', async () => {
      const getRows = async (req: { groupKeys?: unknown[]; groupColumns: string[] }) =>
        (req.groupKeys?.length ?? 0) < req.groupColumns.length
          ? { rows: [], groups: [{ key: 'a', count: 1 }, { key: 'b', count: 1 }], totalRows: 2 }
          : { rows: [{ id: 'dup', g: String(req.groupKeys?.[0]), v: 1 }], totalRows: 1 };
      const tree = new ServerSideRowModel<Rec>({ getRows: getRows as never, blockSize: 10 }).groups;
      const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: ['g'] };
      await tree.ensureRangeLoaded(0, 10, query, () => true);
      await tree.ensureRangeLoaded(0, 10, query, () => true);
      expect(tree.mapRow('dup', (r) => ({ ...r, id: 'renamed' }))).toBe(true);
      expect(tree.mapRow('dup', (r) => r)).toBe(true);
    });
  });
});

describe('group selection, row ids and deferred order', () => {
  type Rec = Record<string, unknown>;
  const cols: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name' }];

  describe('bug 1: capped group selection deselects', () => {
    const rows = [1, 2, 3, 4].map((i) => ({ id: String(i), region: 'EMEA' }));
    function make() {
      const e = new GridEngine<Rec>({
        rows,
        columns: [{ key: 'region', title: 'Region' }],
        groupSelectsChildren: true,
        maxSelectedRows: 2,
        grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true },
      });
      e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
      return e;
    }
    it('second toggle clears, and a blocked toggle does not emit', () => {
      const e = make();
      const g = () => e.getState().processedRows.find((r) => r.groupKey === 'region=EMEA')!;
      e.toggleGroupSelection(g());
      expect(e.getState().selectedRowIds.size).toBe(2);
      e.toggleGroupSelection(g());
      expect(e.getState().selectedRowIds.size).toBe(0);
      // forced select at the limit changes nothing and does not emit
      e.toggleGroupSelection(g());
      let n = 0;
      e.subscribe(() => n++);
      e.toggleGroupSelection(g(), true);
      expect(n).toBe(0);
    });
  });

  describe('bugs 2 and 11: auto row ids never collide', () => {
    it('setRows with nested tree', () => {
      const e = new GridEngine<Rec>({ rows: [], columns: cols, treeData: { enabled: true, childrenField: 'children' } });
      e.setRows([{ name: 'Root', children: [{ name: 'C1' }, { name: 'C2' }] }]);
      e.addRow({ name: 'New' });
      const ids = e.getState().rawRows.map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
    it('setTreeData after removals', () => {
      const rows: Rec[] = Array.from({ length: 10 }, (_, i) => ({ name: `n${i}`, ...(i === 9 ? { children: [{ name: 'C1' }] } : {}) }));
      const e = new GridEngine<Rec>({ rows, columns: cols });
      e.removeRows(['row-0', 'row-1', 'row-2', 'row-3', 'row-4', 'row-5', 'row-6', 'row-7']);
      e.setTreeData({ enabled: true, childrenField: 'children' });
      e.addRow({ name: 'New' });
      const ids = e.getState().rawRows.map((r) => r.id);
      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(4);
    });
  });

  describe('bug 13: replaceRowId migrates children and hidden rows', () => {
    it('nested tree children follow the new id', () => {
      const e = new GridEngine<Rec>({
        rows: [{ id: 'tmp-1', name: 'P', children: [{ id: 'k', name: 'K' }] }],
        columns: cols,
        treeData: { enabled: true, childrenField: 'children' },
      });
      e.replaceRowId('tmp-1', 'srv-1');
      expect(e.getState().rawRows.find((r) => r.id === 'k')!.parentId).toBe('srv-1');
    });
    it('hidden rows stay hidden', () => {
      const e = new GridEngine<Rec>({ rows: [{ id: 'tmp-1', name: 'a' }, { id: 'b', name: 'b' }], columns: cols });
      e.hideRows(['tmp-1']);
      e.replaceRowId('tmp-1', 'srv-1');
      expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b']);
      expect(e.getState().hiddenRowIds.has('srv-1')).toBe(true);
      expect(e.getState().hiddenRowIds.has('tmp-1')).toBe(false);
    });
  });

  describe('bug 17: restoreState keeps auto columns', () => {
    it('infers columns after applyState', () => {
      const e = new GridEngine<Rec>({ rows: [] });
      e.restoreState(e.serializeState());
      e.setRows([{ id: 1, name: 'Alice' }]);
      expect(e.getState().columns.length).toBeGreaterThan(0);
    });
  });

  describe('bugs 22 and 23: deferred order follows tree filterMode', () => {
    const rows = [
      { id: 'p', parent: null, name: 'match' },
      { id: 'c', parent: 'p', name: 'other' },
      { id: 'x', parent: null, name: 'zzz' },
    ];
    function make(filterMode: 'strict' | 'includeParents' | 'includeChildren') {
      const e = new GridEngine<Rec>({
        rows,
        columns: cols,
        deferReordering: true,
        treeData: { enabled: true, idField: 'id', parentIdField: 'parent', filterMode },
      });
      e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
      e.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'other' });
      return e;
    }
    const ids = (e: GridEngine<Rec>) => e.getState().processedRows.map((r) => String(r.id));
    it('22: changing filterMode releases the hold', () => {
      const e = make('strict');
      expect(ids(e)).toEqual(['c']);
      e.updateCell('x', 'name', 'zzz2');
      e.setTreeData({ filterMode: 'includeParents' });
      expect(ids(e)).toEqual(['p', 'c']);
    });
    it('23: rows added during a hold honour filterMode', () => {
      const e = make('includeChildren');
      e.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'match' });
      e.updateCell('x', 'name', 'zzz2');
      e.addRow({ id: 'c2', parent: 'p', name: 'other2' });
      expect(ids(e)).toContain('c2');
    });
  });

  describe('review fix: setColumns([]) returns to inferred columns', () => {
    it('infers columns from the rows after explicit columns are cleared', () => {
      const e = new GridEngine<Rec>({ rows: [{ id: '1', name: 'A', age: 3 }], columns: cols });
      e.setColumns([]);
      expect(e.getState().columns.map((c) => c.key)).toEqual(expect.arrayContaining(['name', 'age']));
      e.setRows([{ id: '2', name: 'B', age: 4, city: 'X' }]);
      expect(e.getState().columns.map((c) => c.key)).toContain('name');
    });
  });
});

describe('virtualizer and data pipeline state', () => {
  interface Employee {
    id: string;
    name: string;
    dept: string;
    salary: number;
    active: boolean;
    meta?: { city: string };
  }

  const sampleColumns: ColumnDef<Employee>[] = [
    { key: 'id', title: 'ID', width: 80, pinned: 'left' },
    { key: 'name', title: 'Name', width: 180, sortable: true, filterable: true },
    { key: 'dept', title: 'Department', width: 150, sortable: true, filterable: true },
    { key: 'salary', title: 'Salary', dataType: 'currency', width: 140, sortable: true },
    { key: 'active', title: 'Active', dataType: 'boolean', width: 90 },
    { key: 'city', title: 'City', field: 'meta.city' as keyof Employee & string, width: 120, pinned: 'right' },
  ];

  const sampleEmployees: Employee[] = [
    { id: '1', name: 'Alice Vance', dept: 'Engineering', salary: 165000, active: true, meta: { city: 'Dublin' } },
    { id: '2', name: 'Bob Chen', dept: 'Design', salary: 132000, active: true, meta: { city: 'London' } },
    { id: '3', name: 'Clara Novak', dept: 'Engineering', salary: 185000, active: false, meta: { city: 'Berlin' } },
    { id: '4', name: 'David Park', dept: 'Sales', salary: 115000, active: true, meta: { city: 'New York' } },
    { id: '5', name: 'Eva Morales', dept: 'Engineering', salary: 150000, active: true, meta: { city: 'Madrid' } },
  ];

  describe('Stage 2 — Virtualizer', () => {
    it('handles 1,000,000 uniform rows in O(1) time', () => {
      const virt = new AxisVirtualizer({ count: 1_000_000, defaultSize: 36, overscan: 5 });
      expect(virt.getTotalSize()).toBe(36_000_000);
      const range = virt.getRange(18_000_000, 720);
      expect(range.startIndex).toBe(499_995);
      expect(range.endIndex).toBe(500_025);
      expect(range.items.length).toBe(31);
    });

    it('handles variable row heights accurately via binary search', () => {
      const heights = [20, 40, 60, 80, 100];
      const virt = new AxisVirtualizer({
        count: heights.length,
        defaultSize: 36,
        getItemSize: (i) => heights[i],
        overscan: 0,
      });
      expect(virt.getTotalSize()).toBe(300);
      expect(virt.findIndexAtOffset(0)).toBe(0);
      expect(virt.findIndexAtOffset(25)).toBe(1);
      expect(virt.findIndexAtOffset(65)).toBe(2);
      expect(virt.findIndexAtOffset(125)).toBe(3);
      expect(virt.findIndexAtOffset(250)).toBe(4);
    });

    it('partitions pinned left, center scrollable, and pinned right columns', () => {
      const gVirt = new GridVirtualizer({
        rowCount: 100,
        defaultRowHeight: 36,
        columns: sampleColumns,
        columnWidths: {},
        pinnedColumns: { id: 'left', city: 'right' },
        defaultColumnWidth: 150,
      });

      const metrics = gVirt.computeViewport(0, 0, 360, 500);
      expect(metrics.leftPinnedCols).toHaveLength(1);
      expect(metrics.leftPinnedWidth).toBe(80);
      expect(metrics.rightPinnedCols).toHaveLength(1);
      expect(metrics.rightPinnedWidth).toBe(120);
      expect(metrics.centerTotalWidth).toBe(180 + 150 + 140 + 90);
    });
  });

  describe('Stage 2 — GridEngine Data Pipeline & State', () => {
    it('normalizes records and supports dot-path field access & currency formatting', () => {
      const rows = createGridRowsFromRecords(sampleEmployees);
      const engine = new GridEngine({ rows, columns: sampleColumns });
      const first = engine.getState().visibleRows[0];
      expect(engine.getCellValue(first, 'city')).toBe('Dublin');
      expect(formatCellValue(165000, first, sampleColumns[3])).toBe('$165,000.00');
    });

    it('supports multi-column sorting', () => {
      const engine = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });
      engine.setSortModel([
        { colKey: 'dept', direction: 'asc' },
        { colKey: 'salary', direction: 'desc' },
      ]);
      const names = engine.getState().visibleRows.map((r) => r.data.name);
      expect(names).toEqual(['Bob Chen', 'Clara Novak', 'Alice Vance', 'Eva Morales', 'David Park']);
    });

    it('supports column filters, compound AND/OR filters, and global quickSearch', () => {
      const engine = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });

      engine.setColumnFilter({ colKey: 'salary', operator: 'gte', value: 150000 });
      expect(engine.getState().filteredRowCount).toBe(3);

      engine.setQuickSearch('dublin');
      expect(engine.getState().filteredRowCount).toBe(1);
      expect(engine.getState().visibleRows[0].data.name).toBe('Alice Vance');

      engine.clearFilters();
      engine.setCompoundFilter({
        logic: 'OR',
        conditions: [
          { colKey: 'dept', operator: 'equals', value: 'Design' },
          { colKey: 'salary', operator: 'gt', value: 180000 },
        ],
      });
      expect(engine.getState().visibleRows.map((r) => r.data.name)).toEqual([
        'Bob Chen',
        'Clara Novak',
      ]);
    });

    it('supports pagination, column resizing/reordering/hiding, and state persistence', () => {
      const engine = new GridEngine({
        rows: sampleEmployees,
        columns: sampleColumns,
        pagination: { enabled: true, pageSize: 2 },
      });

      expect(engine.getState().pageCount).toBe(3);
      expect(engine.getState().visibleRows).toHaveLength(2);
      engine.setPageIndex(2);
      expect(engine.getState().visibleRows).toHaveLength(1);

      engine.setColumnWidth('name', 260);
      engine.setColumnHidden('active', true);
      engine.moveColumn('salary', 'name');

      const snapshot = engine.serializeState();
      const restored = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });
      restored.restoreState(snapshot);

      expect(restored.getState().columnWidths.name).toBe(260);
      expect(restored.getState().hiddenColumns.has('active')).toBe(true);
      expect(restored.getState().columnOrder.indexOf('salary')).toBeLessThan(
        restored.getState().columnOrder.indexOf('name')
      );
      expect(restored.getState().pagination.pageIndex).toBe(2);
    });

    it('notifies subscribers on cell updates and row mutations', () => {
      const engine = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });
      const listener = vi.fn();
      const unsub = engine.subscribe(listener);

      engine.updateCell('1', 'salary', 199000);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(engine.getState().rawRows[0].data.salary).toBe(199000);

      engine.removeRows(['2', '3']);
      expect(engine.getState().totalRowCount).toBe(3);

      engine.moveRow('5', '1');
      expect(engine.getState().rawRows[0].id).toBe('5');

      unsub();
      engine.addRow({ id: '6', name: 'Frank', dept: 'Ops', salary: 120000, active: true });
      expect(listener).toHaveBeenCalledTimes(3);
    });
  });
});
