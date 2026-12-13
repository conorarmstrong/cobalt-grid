import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { alignGrids, createTransposedView } from '../grid-link.js';

type Rec = Record<string, unknown>;
const cols = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, editable: true },
  { key: 'tag', title: 'Tag' },
];
const make = () =>
  new GridEngine<Rec>({
    columns: cols,
    rows: [
      { id: 1, name: 'Ann', qty: 3, tag: 'a' },
      { id: 2, name: 'Bo', qty: 5, tag: 'b' },
    ],
    getRowId: (d) => d.id as number,
  });

describe('alignGrids', () => {
  it('shares widths, order, visibility and pinning, for the keys both grids have', () => {
    const a = make();
    const b = new GridEngine<Rec>({ columns: [cols[0], cols[1]], rows: [] });
    const stop = alignGrids([a, b]);
    a.setColumnWidth('qty', 222);
    expect(b.getState().columnWidths.qty).toBe(222);
    b.setColumnHidden('name', true);
    expect(a.getState().hiddenColumns.has('name')).toBe(true);
    a.setColumnHidden('name', false);
    a.moveColumn('qty', 'name', 'before');
    expect(b.getState().columnOrder.slice(0, 2)).toEqual(['qty', 'name']);
    b.setColumnPinned('qty', 'left');
    expect(a.getState().pinnedColumns.qty).toBe('left');
    expect(a.getState().columns.some((c) => c.key === 'tag')).toBe(true);
    stop();
    a.setColumnWidth('qty', 250);
    expect(b.getState().columnWidths.qty).toBe(222);
  });

  it('starts every grid from the first, and each part can be turned off', () => {
    const a = make();
    a.setColumnWidth('name', 200);
    a.setColumnHidden('tag', true);
    const b = make();
    alignGrids([a, b], { visibility: false });
    expect(b.getState().columnWidths.name).toBe(200);
    expect(b.getState().hiddenColumns.has('tag')).toBe(false);
  });
});

describe('createTransposedView', () => {
  const rowsOf = (v: { engine: GridEngine<Rec> }) => v.engine.getState().visibleRows.map((r) => r.data);

  it('makes records into columns and fields into rows', () => {
    const src = make();
    const v = createTransposedView(src, { labelColumn: 'name' });
    const s = v.engine.getState();
    expect(s.columns.map((c) => c.title)).toEqual(['Field', 'Ann', 'Bo']);
    expect(rowsOf(v).map((r) => r.__field__)).toEqual(['Name', 'Qty', 'Tag']);
    expect(rowsOf(v)[1]['rec:2']).toBe(5);
    v.destroy();
  });

  it('follows the source: edits, added rows, removed rows and hidden columns', () => {
    const src = make();
    const v = createTransposedView(src, { labelColumn: 'name' });
    src.updateCell(1, 'qty', 9);
    expect(rowsOf(v)[1]['rec:1']).toBe(9);
    src.setRows([...src.getState().rawRows, { id: 3, data: { id: 3, name: 'Cy', qty: 1, tag: 'c' } } as never]);
    expect(v.engine.getState().columns.map((c) => c.title)).toEqual(['Field', 'Ann', 'Bo', 'Cy']);
    src.setColumnHidden('tag', true);
    expect(rowsOf(v).map((r) => r.__field__)).toEqual(['Name', 'Qty']);
    src.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    expect(v.engine.getState().columns.map((c) => c.title)).toEqual(['Field', 'Cy', 'Bo', 'Ann']);
    v.destroy();
  });

  it('writes an edit of a cell back to the source, parsed as the source column reads it', () => {
    const src = make();
    const v = createTransposedView(src, { labelColumn: 'name' });
    expect(v.engine.updateCell('field:qty', 'rec:2', '12')).toBe(true);
    expect(src.getState().rawRows[1].data.qty).toBe(12);
    expect(rowsOf(v)[1]['rec:2']).toBe(12);
    v.destroy();
  });

  it('records an edit in the source history, and undo and redo of the view are the source\'s', async () => {
    const src = make();
    const v = createTransposedView(src, { labelColumn: 'name' });
    expect(v.engine.canUndo()).toBe(false);
    v.engine.updateCell('field:qty', 'rec:2', '12');
    await Promise.resolve();
    expect(src.canUndo()).toBe(true);
    expect(src.getHistory().getUndoCount()).toBe(1);
    expect(v.engine.canUndo()).toBe(true);
    expect(v.engine.getHistory().getUndoCount()).toBe(0);
    v.engine.undo();
    expect(src.getState().rawRows[1].data.qty).toBe(5);
    expect(rowsOf(v)[1]['rec:2']).toBe(5);
    expect(v.engine.canRedo()).toBe(true);
    v.engine.redo();
    expect(src.getState().rawRows[1].data.qty).toBe(12);
    // An undo from the source's own side takes the edit back in the view too
    src.undo();
    expect(rowsOf(v)[1]['rec:2']).toBe(5);
    v.destroy();
  });

  it('allows an edit only where the source column does', async () => {
    const src = make();
    const v = createTransposedView(src, { labelColumn: 'name' });
    const col = v.engine.getState().columns.find((c) => c.key === 'rec:1')!;
    const row = v.engine.getState().visibleRows;
    expect((col.editable as (r: unknown) => boolean)(row[0])).toBe(true);
    expect((col.editable as (r: unknown) => boolean)(row[2])).toBe(false);
    v.destroy();
  });

  it('stops following once destroyed', () => {
    const src = make();
    const v = createTransposedView(src, { labelColumn: 'name' });
    const before = v.engine;
    v.destroy();
    expect(() => src.updateCell(1, 'qty', 1)).not.toThrow();
    expect(before).toBe(v.engine);
  });
});
