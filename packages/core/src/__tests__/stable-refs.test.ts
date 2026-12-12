import { describe, expect, it } from 'vitest';
import {
  StableFormulaSheet,
  bindFormulaReferences,
  exportToXlsxBytes,
  importFromXlsx,
  isFormulaError,
  shiftFormulaReferences,
  type ColumnDef,
  type GridRow,
} from '../index.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B' },
];

function rows(): GridRow<Rec>[] {
  return [
    { id: 'r1', data: { a: 1, b: 10 } },
    { id: 'r2', data: { a: 2, b: 20 } },
    { id: 'r3', data: { a: 3, b: '=SUM(A1:A3)*$B$1' } },
    { id: 'r4', data: { a: 4, b: '=A2+B2' } },
  ];
}

function sheetFor(data: GridRow<Rec>[], view: GridRow<Rec>[] = data): StableFormulaSheet<Rec> {
  const s = new StableFormulaSheet<Rec>();
  s.setData(data, columns);
  s.setView(view, columns);
  s.bindLoaded(data);
  return s;
}

describe('bindFormulaReferences', () => {
  it('binds A1 text to keys and keeps absolute markers', () => {
    const out = bindFormulaReferences('=A1+$B$2', rows(), columns);
    expect(out).toBe('=[r1|a]+[$r2|$b]');
  });

  it('binds ranges by corner and clamps an end past the data', () => {
    expect(bindFormulaReferences('=SUM(A1:B2)', rows(), columns)).toBe('=SUM([r1|a]:[r2|b])');
    expect(bindFormulaReferences('=SUM(B1:B1000)', rows(), columns)).toBe('=SUM([r1|b]:[r4|b])');
  });

  it('turns a reference past the data into #REF!', () => {
    expect(bindFormulaReferences('=A9', rows(), columns)).toBe('=#REF!');
    expect(bindFormulaReferences('=SUM(A9:A10)', rows(), columns)).toBe('=SUM(#REF!)');
  });

  it('leaves strings, numbers and function names alone', () => {
    expect(bindFormulaReferences('=LOG10(100)&"A1"+1E3', rows(), columns)).toBe('=LOG10(100)&"A1"+1E3');
  });

  it('encodes awkward keys', () => {
    const odd: GridRow<Rec>[] = [{ id: 'a|b]$', data: { a: 7 } }];
    const bound = bindFormulaReferences('=A1', odd, columns);
    expect(bound).toBe('=[a%7Cb%5D%24|a]');
    const holder: GridRow<Rec> = { id: 'x', data: { a: 1 }, formulas: { b: bound } };
    const s = new StableFormulaSheet<Rec>();
    s.setData([odd[0], holder], columns);
    expect(s.evaluate(holder, columns[1])).toBe(7);
  });
});

describe('shiftFormulaReferences with bound references', () => {
  it('does not shift a bound reference whose key looks like A1', () => {
    expect(shiftFormulaReferences('=[r12|a]+A1', 1, 0)).toBe('=[r12|a]+A2');
  });
});

describe('StableFormulaSheet', () => {
  it('evaluates the same in any view', () => {
    const data = rows();
    const plain = sheetFor(data);
    const sorted = sheetFor(data, [data[3], data[2], data[1], data[0]]);
    for (const row of data) {
      for (const col of columns) {
        const a = plain.evaluate(row, col);
        const b = sorted.evaluate(row, col);
        expect(isFormulaError(a) ? a.code : a).toEqual(isFormulaError(b) ? b.code : b);
      }
    }
    expect(plain.evaluate(data[2], columns[1])).toBe(60);
    expect(plain.evaluate(data[3], columns[1])).toBe(22);
  });

  it('shows A1 text for the view and regenerates it when the view changes', () => {
    const data = rows();
    const s = sheetFor(data);
    expect(s.display(data[3], columns[1])).toBe('=A2+B2');
    s.setView([data[3], data[2], data[1], data[0]], columns);
    expect(s.display(data[3], columns[1])).toBe('=A3+B3');
    expect(s.display(data[2], columns[1])).toBe('=SUM(A4:A2)*$B$4');
  });

  it('keeps a reference to a row that is off the page as a bound reference', () => {
    const data = rows();
    const s = sheetFor(data, [data[3]]);
    expect(s.display(data[3], columns[1])).toBe('=[r2|a]+[r2|b]');
    // Editing the shown text keeps the binding
    expect(s.bind('=[r2|a]+[r2|b]')).toBe('=[r2|a]+[r2|b]');
  });

  it('follows records when a row is inserted before them', () => {
    const data = rows();
    const s = sheetFor(data);
    const next = [{ id: 'new', data: { a: 100, b: 100 } } as GridRow<Rec>, ...data];
    s.setData(next, columns);
    s.setView(next, columns);
    expect(s.evaluate(data[2], columns[1])).toBe(60);
    expect(s.evaluate(data[3], columns[1])).toBe(22);
  });

  it('gives #REF! for a removed row and includes the records between range corners', () => {
    const data = rows();
    const s = sheetFor(data);
    const without = data.filter((r) => r.id !== 'r2');
    s.setData(without, columns);
    s.setView(without, columns);
    const out = s.evaluate(data[3], columns[1]);
    expect(isFormulaError(out) && out.code).toBe('#REF!');
    // The range A1:A3 ran from r1 to r3, so it now holds the two that remain
    expect(s.evaluate(data[2], columns[1])).toBe((1 + 3) * 10);
  });

  it('includes pushed rows that land between corners, in data order', () => {
    const data = rows();
    const s = sheetFor(data);
    const next = [data[0], { id: 'mid', data: { a: 1000, b: 0 } } as GridRow<Rec>, ...data.slice(1)];
    s.setData(next, columns);
    s.setView(next, columns);
    expect(s.evaluate(data[2], columns[1])).toBe((1 + 1000 + 2 + 3) * 10);
  });

  it('follows a swapped row key through an alias', () => {
    const data = rows();
    const s = sheetFor(data);
    const next = data.map((r) => (r.id === 'r2' ? { ...r, id: 'r2b' } : r));
    s.alias('r2', 'r2b');
    s.setData(next, columns);
    expect(s.evaluate(next[3], columns[1])).toBe(22);
  });

  it('writes export text for the export layout', () => {
    const data = rows();
    const s = sheetFor(data);
    const reversed = [data[3], data[2], data[1], data[0]];
    const out = s.forExport(reversed, columns);
    expect(out[0].formulas?.b).toBe('=A3+B3');
    expect(out[1].formulas?.b).toBe('=SUM(A4:A2)*$B$4');
    // Not in the export: a #REF!
    const partial = s.forExport([data[3]], columns);
    expect(partial[0].formulas?.b).toBe('=#REF!+#REF!');
  });

  it('round trips formulas through XLSX', async () => {
    const data = rows();
    const s = sheetFor(data);
    const reversed = [data[3], data[2], data[1], data[0]];
    const bytes = exportToXlsxBytes(s.forExport(reversed, columns), columns, { sheetName: 'Data' });
    const back = await importFromXlsx(bytes);
    const recs = back.sheets[0].rows;
    expect(recs[0].B).toBe('=A3+B3');
    expect(recs[1].B).toBe('=SUM(A4:A2)*$B$4');
  });
});
