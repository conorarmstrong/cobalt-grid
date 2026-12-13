import { describe, expect, it } from 'vitest';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { buildModels, fakeEngine, normalise, writeDom, writeHtml } from '../testing/index.js';
import { cellDecor } from '../features/cell-decor.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', width: 100, cellClass: (v) => (Number(v) > 1 ? 'big' : ''), cellStyle: (v) => ({ backgroundColor: 'red', width: 5, '--mine': String(v) }) },
  { key: 'b', title: 'B', width: 100, cellClass: 'fixed', tooltip: (v) => `tip ${String(v)}` },
  { key: 'c', title: 'C', width: 100 },
];
const ROWS: Rec[] = [{ id: 1, a: 1, b: 'x', c: 'p' }, { id: 2, a: 2, b: 'y', c: 'q' }];
const engine = () => fakeEngine(ROWS, COLS);
const sheetCells = {
  note: (row: GridRow<Rec>, col: ColumnDef<Rec>) => (row.id === 2 && col.key === 'c' ? 'check this' : undefined),
  format: (row: GridRow<Rec>, col: ColumnDef<Rec>) => (col.key === 'c' ? { color: row.id === 1 ? 'blue' : 'green', backgroundColor: 'pink' } : undefined),
};
const rows = (opts: Record<string, unknown> = {}) => buildModels(engine() as never, [cellDecor as never], opts as never);

describe('cellDecor', () => {
  it('is needed for a column that sets a class, a style or a tooltip, or with sheet cells', () => {
    const plain = fakeEngine([{ id: 1, a: 1 }], [{ key: 'a', title: 'A' }]).getState() as never;
    expect(cellDecor.needed({} as never, plain)).toBe(false);
    expect(cellDecor.needed({ sheetCells } as never, plain)).toBe(true);
    expect(cellDecor.needed({} as never, engine().getState() as never)).toBe(true);
  });

  it('adds the column class, from a string or a function', () => {
    const [r1, r2] = rows();
    expect(r1.cells[0].cls).not.toContain('big');
    expect(r2.cells[0].cls).toContain('big');
    expect(r1.cells[1].cls).toContain('fixed');
  });

  it('adds the column style in CSS names, and lets the grid keep the width it set', () => {
    const [r1] = rows();
    expect(r1.cells[0].style).toMatchObject({ 'background-color': 'red', '--mine': '1', width: 100 });
  });

  it('adds the tooltip as the title', () => {
    expect(rows()[1].cells[1].attrs.title).toBe('tip y');
  });

  it('adds a note as a class, a title and a description, and a format as style', () => {
    const [r1, r2] = rows({ sheetCells });
    const c2 = r2.cells[2];
    expect(c2.cls).toContain('cg-cell-note');
    expect(c2.attrs).toMatchObject({ title: 'check this', 'aria-description': 'check this' });
    expect(r1.cells[2].cls).not.toContain('cg-cell-note');
    expect(r1.cells[2].style).toMatchObject({ color: 'blue', 'background-color': 'pink' });
    expect(c2.style.color).toBe('green');
  });

  it('puts the style of a sheet rule over the style of the column', () => {
    const e = fakeEngine(ROWS, [{ key: 'a', title: 'A', cellStyle: () => ({ color: 'red', 'font-weight': 700 }) } as ColumnDef<Rec>]);
    const [r] = buildModels(e as never, [cellDecor as never], { sheetCells: { note: () => undefined, format: () => ({ color: 'blue' }) } } as never);
    expect(r.cells[0].style).toMatchObject({ color: 'blue', 'font-weight': 700 });
  });

  it('gives a cell with another class or style another key', () => {
    const [r1, r2] = rows();
    expect(r1.cells[0].key).not.toBe(r2.cells[0].key);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = rows({ sheetCells })[1];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});
