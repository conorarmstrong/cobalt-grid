import { describe, it, expect, vi } from 'vitest';
import { GridEngine, formatCellValue, headerClassOf, headerStyleOf, headerTooltipOf, trackColumnHistory, type ColumnDef, type GridRow } from '../index';
import { startExport } from '../export-start';
import { exportToCSV } from '../text-writers';
import { exportToXlsxBytes } from '../io-engine';

interface R {
  code: string;
  qty: number;
}
const rows: R[] = [
  { code: 'O', qty: 1 },
  { code: 'C', qty: 2 },
];
const cols = (): ColumnDef<R>[] => [
  { key: 'code', title: 'Code', width: 100 },
  { key: 'qty', title: 'Qty', width: 100 },
  { key: 'x', title: 'X', width: 100 },
];
const make = (columns = cols()) => new GridEngine<R>({ rows: rows.map((data, i) => ({ id: i, data })), columns });

describe('renaming columns', () => {
  it('overrides the title and goes back with null', () => {
    const e = make();
    e.setColumnTitle('code', ' Status ');
    expect(e.getState().columns[0].title).toBe('Status');
    e.setColumnTitle('code', null);
    expect(e.getState().columns[0].title).toBe('Code');
  });
  it('is kept when columns are set again, saved and restored', () => {
    const e = make();
    e.setColumnTitle('qty', 'Count');
    e.setColumns(cols());
    expect(e.getState().columns[1].title).toBe('Count');
    const saved = e.serializeState();
    expect(saved.columnTitles).toEqual({ qty: 'Count' });
    const f = make();
    f.restoreState({ ...saved, columnTitles: { qty: 'Count', nope: 'x' } });
    expect(f.getState().columns[1].title).toBe('Count');
    expect(f.serializeState().columnTitles).toEqual({ qty: 'Count' });
    f.restoreState({ ...saved, columnTitles: {} });
    expect(f.getState().columns[1].title).toBe('Qty');
  });
  it('reports titles that are not valid, and a titles field that is not an object', () => {
    const e = make();
    e.setColumnTitle('code', 'Status');
    const r1 = e.restoreState({ columnTitles: { qty: 'Count', nope: 'x', x: 5 } } as never);
    expect(r1.dropped.map((d) => d.path).sort()).toEqual(['columnTitles.nope', 'columnTitles.x']);
    expect(e.getState().columns[1].title).toBe('Count');
    const r2 = e.restoreState({ columnTitles: ['a'] } as never);
    expect(r2.dropped.map((d) => d.path)).toEqual(['columnTitles']);
    expect(e.getState().columns[1].title).toBe('Count');
    const r3 = e.restoreState({ columnTitles: null } as never);
    expect(r3.dropped.map((d) => d.path)).toEqual(['columnTitles']);
  });
  it('puts back titles and pinned areas when a restore cannot be shown', () => {
    const e = make();
    e.setColumnTitle('code', 'Status');
    e.setPinnedAreas({ left: { width: 120, collapsed: false } });
    const spy = vi.spyOn(e, 'recompute').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const r = e.restoreState({ columnTitles: { code: 'Other' }, pinnedAreas: { left: { width: 300, collapsed: true } } } as never);
    spy.mockRestore();
    expect(r.dropped.some((d) => d.path === 'state')).toBe(true);
    expect(e.getState().columns[0].title).toBe('Status');
    expect(e.getColumnTitles().get('code')).toBe('Status');
    expect(e.getPinnedAreas()).toEqual({ left: { width: 120, collapsed: false } });
  });
  it('ignores unknown columns and leaves no key when none are renamed', () => {
    const e = make();
    e.setColumnTitle('nope', 'x');
    expect(e.serializeState().columnTitles).toEqual({});
    expect(e.getColumnTitles().size).toBe(0);
  });
});

describe('header functions', () => {
  it('headerValueGetter makes the title, and a typed title wins', () => {
    const e = make();
    e.setColumns([{ key: 'code', title: 'Code', headerValueGetter: ({ context }) => `Code ${String(context)}` }]);
    e.setContext('v2');
    expect(e.getState().columns[0].title).toBe('Code v2');
    e.setColumnTitle('code', 'Mine');
    expect(e.getState().columns[0].title).toBe('Mine');
  });
  it('resolves class, style and tooltip, string or function', () => {
    const c: ColumnDef<R> = {
      key: 'qty',
      title: 'Q',
      description: 'plain',
      headerClass: ({ context }) => `c-${String(context)}`,
      headerStyle: () => ({ color: 'red' }),
    };
    expect(headerClassOf(c, 1)).toBe('c-1');
    expect(headerClassOf({ key: 'a', title: 'A', headerClass: 'x' })).toBe('x');
    expect(headerStyleOf(c)).toEqual({ color: 'red' });
    expect(headerTooltipOf(c)).toBe('plain');
    expect(headerTooltipOf({ ...c, headerTooltip: ({ column }) => column.key })).toBe('qty');
  });
});

describe('valueLabels', () => {
  const labelled: ColumnDef<R> = { key: 'code', title: 'Code', valueLabels: { O: 'Open', C: 'Closed' } };
  const row = (v: string) => ({ id: 1, data: { code: v, qty: 0 } }) as GridRow<R>;
  it('shows labels, and codes with no label as they are', () => {
    expect(formatCellValue('O', row('O'), labelled)).toBe('Open');
    expect(formatCellValue('Z', row('Z'), labelled)).toBe('Z');
    expect(formatCellValue('toString', row('x'), labelled)).toBe('toString');
  });
  it('takes a function', () => {
    const c: ColumnDef<R> = { key: 'code', title: 'C', valueLabels: (v) => (v === 1 ? 'One' : undefined) };
    expect(formatCellValue(1, row('x'), c)).toBe('One');
    expect(formatCellValue(2, row('x'), c)).toBe('2');
  });
  it('writes labels in exports, or codes with exportLabels false', () => {
    const data = rows.map((d, i) => ({ id: i, data: d })) as GridRow<R>[];
    const go = (c: ColumnDef<R>) => {
      const s = startExport('csv' as never, {}, data, [c], 'f', {})!;
      return exportToCSV(s.rows, s.columns, { formatted: true });
    };
    expect(go(labelled)).toBe('Code\r\nOpen\r\nClosed');
    expect(go({ ...labelled, exportLabels: false })).toBe('Code\r\nO\r\nC');
  });
});

describe('valueLabels on a number column in exports', () => {
  type N = { n: number };
  const col: ColumnDef<N> = { key: 'n', title: 'N', dataType: 'number', valueLabels: { 1: 'One', 2: '12' }, valueFormatter: (v) => `#${String(v)}` };
  const data = [1, 2, 3].map((n, i) => ({ id: i, data: { n } })) as GridRow<N>[];
  it('does not run the formatter on a label in a csv', () => {
    const s = startExport('csv' as never, {}, data, [col], 'f', {})!;
    expect(exportToCSV(s.rows, s.columns, { formatted: true })).toBe('N\r\nOne\r\n12\r\n#3');
  });
  it('writes a label as text in an xlsx, even when it looks like a number', async () => {
    const s = startExport('xlsx' as never, {}, data, [col], 'f', {})!;
    const bytes = exportToXlsxBytes(s.rows, s.columns);
    const { importFromXlsx } = await import('../io-engine');
    const sheet = (await importFromXlsx(bytes, { headerRow: false })).sheets[0];
    expect(sheet.matrix.map((r) => r[0])).toEqual(['N', 'One', '12', 3]);
  });
});

describe('column history', () => {
  it('undoes and redoes resize, move, pin and hide', () => {
    const e = make();
    const t = trackColumnHistory(e);
    e.setColumnWidth('code', 200);
    expect(e.canUndo()).toBe(true);
    e.undo();
    expect(e.getColumnWidth('code')).toBe(100);
    e.redo();
    expect(e.getColumnWidth('code')).toBe(200);
    e.undo();
    e.moveColumn('code', 'x', 'after');
    expect(e.getState().columnOrder).toEqual(['qty', 'x', 'code']);
    e.undo();
    expect(e.getState().columnOrder).toEqual(['code', 'qty', 'x']);
    e.setColumnPinned('qty', 'left');
    e.undo();
    expect(e.getState().pinnedColumns.qty ?? null).toBe(null);
    e.setColumnHidden('x', true);
    expect(e.getState().hiddenColumns.has('x')).toBe(true);
    e.undo();
    expect(e.getState().hiddenColumns.has('x')).toBe(false);
    e.redo();
    expect(e.getState().hiddenColumns.has('x')).toBe(true);
    t.dispose();
  });
  it('makes one step of a drag and stops when disposed', () => {
    const e = make();
    const t = trackColumnHistory(e);
    for (const w of [110, 120, 130]) e.setColumnWidth('code', w);
    expect(e.getHistory().getUndoCount()).toBe(1);
    e.undo();
    expect(e.getColumnWidth('code')).toBe(100);
    e.redo();
    expect(e.getColumnWidth('code')).toBe(130);
    t.dispose();
    e.setColumnWidth('qty', 150);
    expect(e.getHistory().getUndoCount()).toBe(1);
  });
  it('does not record new columns', () => {
    const e = make();
    const t = trackColumnHistory(e);
    e.setColumns(cols().slice(0, 2));
    expect(e.canUndo()).toBe(false);
    t.dispose();
  });
});
