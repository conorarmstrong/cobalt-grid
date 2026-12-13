import { describe, expect, it, vi } from 'vitest';
import {
  FormulaEngine,
  Workbook,
  WorkbookError,
  createWorkbookFormulaProvider,
  quoteSheetName,
  referencedSheetNames,
  rewriteSheetReferences,
  scanReferences,
  shiftFormulaReferences,
  workbookFromXlsx,
  workbookToXlsxBytes,
  type ColumnDef,
} from '../index.js';

type Rec = Record<string, unknown>;

const cols = (...keys: string[]): ColumnDef<Rec>[] =>
  keys.map((k) => ({ key: k, title: k, editable: true, dataType: 'text' as const }));

function make(): Workbook {
  return new Workbook({
    sheets: [
      { name: 'Sales', columns: cols('A', 'B'), rows: [{ A: 1, B: 2 }, { A: 3, B: 4 }] },
      { name: 'Summary', columns: cols('A', 'B'), rows: [{ A: '=Sales!A1+Sales!B2', B: "=SUM('Sales'!A1:B2)" }] },
    ],
  });
}

function cell(wb: Workbook, sheet: string, row: number, key: string): unknown {
  const s = wb.getSheetByName(sheet)!;
  // Formulas are stored bound to records, so read the A1 text a file would hold
  const r = wb.rowsAsText(s)[row];
  return r.formulas?.[key] ?? r.data[key];
}

describe('sheet name rules', () => {
  const wb = make();
  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['x'.repeat(32), 'too-long'],
    ['a\\b', 'invalid-characters'],
    ['a/b', 'invalid-characters'],
    ['a?b', 'invalid-characters'],
    ['a*b', 'invalid-characters'],
    ['a[b', 'invalid-characters'],
    ['a]b', 'invalid-characters'],
    ['a:b', 'invalid-characters'],
    ["'quoted", 'apostrophe'],
    ["quoted'", 'apostrophe'],
    ['sales', 'duplicate'],
    ['SUMMARY', 'duplicate'],
  ])('refuses %j as %s', (name, code) => {
    expect(wb.validateSheetName(name)).toBe(code);
  });

  it('accepts 31 characters and names with spaces and inner apostrophes', () => {
    expect(wb.validateSheetName('x'.repeat(31))).toBeNull();
    expect(wb.validateSheetName("Bob's data")).toBeNull();
  });

  it('lets a sheet keep its own name with a different case', () => {
    const id = wb.getSheetByName('Sales')!.id;
    expect(wb.validateSheetName('SALES', id)).toBeNull();
  });

  it('throws WorkbookError with a code on a refused rename', () => {
    const w = make();
    const id = w.sheets[0].id;
    expect(() => w.renameSheet(id, 'summary')).toThrow(WorkbookError);
    try {
      w.renameSheet(id, 'summary');
    } catch (e) {
      expect((e as WorkbookError).code).toBe('duplicate');
    }
  });

  it('builds unique names', () => {
    expect(wb.uniqueSheetName('Sales')).toBe('Sales (2)');
    expect(wb.uniqueSheetName('a:b')).toBe('a_b');
    expect(wb.uniqueSheetName('x'.repeat(40))).toHaveLength(31);
  });
});

describe('structure', () => {
  it('starts with one sheet when given none', () => {
    const wb = new Workbook();
    expect(wb.sheets).toHaveLength(1);
    expect(wb.activeSheet.name).toBe('Sheet1');
  });

  it('adds sheets with the next free default name and activates them', () => {
    const wb = new Workbook();
    const b = wb.addSheet();
    const c = wb.addSheet();
    expect([b.name, c.name]).toEqual(['Sheet2', 'Sheet3']);
    expect(wb.activeSheetId).toBe(c.id);
  });

  it('keeps ids stable across rename and move', () => {
    const wb = make();
    const [sales] = wb.sheets;
    wb.renameSheet(sales.id, 'Revenue');
    wb.moveSheet(sales.id, 1);
    expect(wb.getSheet(sales.id)!.name).toBe('Revenue');
    expect(wb.sheets.map((s) => s.name)).toEqual(['Summary', 'Revenue']);
    expect(wb.getSheet(sales.id)!.engine).toBe(sales.engine);
  });

  it('clamps moves', () => {
    const wb = make();
    wb.moveSheet(wb.sheets[0].id, 99);
    expect(wb.sheets.map((s) => s.name)).toEqual(['Summary', 'Sales']);
    wb.moveSheet(wb.sheets[1].id, -5);
    expect(wb.sheets.map((s) => s.name)).toEqual(['Sales', 'Summary']);
  });

  it('duplicates beside the original with a copy of the data', () => {
    const wb = make();
    const copy = wb.duplicateSheet(wb.sheets[0].id);
    expect(copy.name).toBe('Sales (2)');
    expect(wb.sheets.map((s) => s.name)).toEqual(['Sales', 'Sales (2)', 'Summary']);
    expect(wb.activeSheetId).toBe(copy.id);
    copy.engine.updateCell(copy.engine.getState().rawRows[0].id, 'A', 99);
    expect(cell(wb, 'Sales', 0, 'A')).toBe(1);
    expect(cell(wb, 'Sales (2)', 0, 'A')).toBe(99);
  });

  it('removes a sheet and moves the active sheet to a neighbour', () => {
    const wb = make();
    wb.addSheet({ name: 'Third' });
    wb.setActiveSheet(wb.sheets[1].id);
    wb.removeSheet(wb.sheets[1].id);
    expect(wb.activeSheet.name).toBe('Third');
    wb.removeSheet(wb.sheets[1].id);
    expect(wb.activeSheet.name).toBe('Sales');
  });

  it('refuses to remove the last sheet and unknown ids', () => {
    const wb = new Workbook();
    expect(() => wb.removeSheet(wb.sheets[0].id)).toThrow(/at least one/);
    expect(() => wb.setActiveSheet('nope')).toThrow(WorkbookError);
  });

  it('notifies subscribers and stops after unsubscribe', () => {
    const wb = make();
    const fn = vi.fn();
    const off = wb.subscribe(fn);
    const rev = wb.getRevision();
    wb.addSheet({ name: 'X' });
    wb.renameSheet(wb.sheets[2].id, 'Y');
    wb.moveSheet(wb.sheets[2].id, 0);
    wb.setActiveSheet(wb.sheets[1].id);
    wb.removeSheet(wb.sheets[0].id);
    expect(fn.mock.calls.map((c) => c[0].type)).toEqual(['add', 'rename', 'move', 'activate', 'remove']);
    expect(wb.getRevision()).toBe(rev + 5);
    off();
    wb.addSheet();
    expect(fn).toHaveBeenCalledTimes(5);
  });

  it('stores frozen rows and columns per sheet', () => {
    const wb = make();
    wb.setFrozen(wb.sheets[0].id, { rows: 2, columns: 1 });
    expect(wb.sheets[0].frozenRows).toBe(2);
    expect(wb.sheets[0].frozenColumns).toBe(1);
    expect(wb.sheets[1].frozenRows).toBe(0);
  });
});

describe('reference scanning', () => {
  it('finds bare, quoted and plain references and skips strings and function names', () => {
    const refs = scanReferences(`=Sheet1!A1+'My Sheet'!$B$2:C3+D4+"Other!A1"+LOG10(2)`);
    expect(refs.map((r) => [r.sheet, r.from, r.to])).toEqual([
      ['Sheet1', 'A1', undefined],
      ['My Sheet', '$B$2', 'C3'],
      [undefined, 'D4', undefined],
    ]);
  });

  it('unescapes doubled apostrophes', () => {
    expect(referencedSheetNames("='Bob''s'!A1")).toEqual(["Bob's"]);
  });

  it('quotes names only when needed', () => {
    expect(quoteSheetName('Data')).toBe('Data');
    expect(quoteSheetName('My Sheet')).toBe("'My Sheet'");
    expect(quoteSheetName('A1')).toBe("'A1'");
    expect(quoteSheetName("Bob's")).toBe("'Bob''s'");
    expect(quoteSheetName('2024')).toBe("'2024'");
  });

  it('rewrites and voids references', () => {
    const f = "=Old!A1+'Old'!B1:C2+Other!A1+\"Old!A1\"";
    expect(rewriteSheetReferences(f, (n) => (n === 'Old' ? 'New Name' : undefined))).toBe(
      "='New Name'!A1+'New Name'!B1:C2+Other!A1+\"Old!A1\""
    );
    expect(rewriteSheetReferences(f, (n) => (n === 'Old' ? null : undefined))).toBe(
      '=#REF!+#REF!+Other!A1+"Old!A1"'
    );
  });

  it('does not let the shift helper treat a sheet name as a cell', () => {
    expect(shiftFormulaReferences('=Sheet1!A1+B2', 1, 0)).toBe('=Sheet1!A2+B3');
    expect(shiftFormulaReferences("='Q1 Sales'!A1", 1, 0)).toBe("='Q1 Sales'!A2");
    expect(shiftFormulaReferences('=SUM(A1:A2)', 1, 0)).toBe('=SUM(A2:A3)');
  });
});

describe('rename and delete rewrite formulas', () => {
  it('rewrites references in other sheets and in the sheet itself', () => {
    const wb = make();
    wb.renameSheet(wb.sheets[0].id, 'Q1 Sales');
    expect(cell(wb, 'Summary', 0, 'A')).toBe("='Q1 Sales'!A1+'Q1 Sales'!B2");
    expect(cell(wb, 'Summary', 0, 'B')).toBe("=SUM('Q1 Sales'!A1:B2)");
  });

  it('matches names ignoring case', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Data', columns: cols('A'), rows: [{ A: 1 }, { A: '=DATA!A1' }] },
        { name: 'Other', columns: cols('A'), rows: [] },
      ],
    });
    wb.renameSheet(wb.sheets[0].id, 'Facts');
    expect(cell(wb, 'Facts', 1, 'A')).toBe('=Facts!A1');
  });

  it('rewrites formulas held in the row formulas map', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'A1x', columns: cols('A'), rows: [{ id: 'r1', data: { A: 1 }, formulas: { A: '=B!A1' } }] },
        { name: 'B', columns: cols('A'), rows: [{ A: 7 }] },
      ],
    });
    wb.renameSheet(wb.sheets[1].id, 'C');
    expect(wb.rowsAsText(wb.sheets[0])[0].formulas).toEqual({ A: '=C!A1' });
  });

  it('turns references to a removed sheet into #REF!', () => {
    const wb = make();
    wb.removeSheet(wb.sheets[0].id);
    expect(cell(wb, 'Summary', 0, 'A')).toBe('=#REF!+#REF!');
    expect(cell(wb, 'Summary', 0, 'B')).toBe('=SUM(#REF!)');
  });

  it('leaves unrelated formulas and plain text alone', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'A', columns: cols('A', 'B'), rows: [{ A: '=B1+1', B: 'Sales!A1' }] },
        { name: 'Sales', columns: cols('A'), rows: [] },
      ],
    });
    const before = wb.sheets[0].engine.getState().rawRows;
    wb.removeSheet(wb.sheets[1].id);
    expect(wb.sheets[0].engine.getState().rawRows[0].data).toEqual(before[0].data);
  });
});

describe('refreshing dependent sheets', () => {
  it('bumps the data version of sheets that read the edited sheet, directly or through another', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Base', columns: cols('A'), rows: [{ A: 1 }] },
        { name: 'Mid', columns: cols('A'), rows: [{ A: '=Base!A1' }] },
        { name: 'Top', columns: cols('A'), rows: [{ A: '=Mid!A1' }] },
        { name: 'Alone', columns: cols('A'), rows: [{ A: 5 }] },
      ],
    });
    const v = (name: string) => wb.getSheetByName(name)!.engine.getState().dataVersion;
    const before = { Mid: v('Mid'), Top: v('Top'), Alone: v('Alone') };
    const base = wb.getSheetByName('Base')!;
    base.engine.updateCell(base.engine.getState().rawRows[0].id, 'A', 2);
    expect(v('Mid')).toBeGreaterThan(before.Mid);
    expect(v('Top')).toBeGreaterThan(before.Top);
    expect(v('Alone')).toBe(before.Alone);
  });

  it('notifies a dependent sheet engine listener', () => {
    const wb = make();
    const summary = wb.getSheetByName('Summary')!;
    const fn = vi.fn();
    summary.engine.subscribe(fn);
    const sales = wb.getSheetByName('Sales')!;
    sales.engine.updateCell(sales.engine.getState().rawRows[0].id, 'A', 10);
    expect(fn).toHaveBeenCalled();
  });

  it('does not loop when two sheets read each other', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A'), rows: [{ A: '=Q!A1' }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    const p = wb.getSheetByName('P')!;
    expect(() => p.engine.updateCell(p.engine.getState().rawRows[0].id, 'A', '=Q!A1+1')).not.toThrow();
  });
});

describe('cycles across sheets', () => {
  it('flags every cell on a loop that spans sheets', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A', 'B'), rows: [{ A: '=Q!A1', B: 1 }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: '=R!A1' }] },
        { name: 'R', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    const [p, q, r] = wb.sheets;
    expect(Array.from(wb.getCircularCells()).sort()).toEqual(
      [`${p.id}|0|0`, `${q.id}|0|0`, `${r.id}|0|0`].sort()
    );
  });

  it('follows ranges and leaves a plain chain alone', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A'), rows: [{ A: '=SUM(Q!A1:A3)' }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: 1 }, { A: 2 }, { A: '=P!A1' }] },
        { name: 'Chain', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    const cells = wb.getCircularCells();
    expect(cells.size).toBe(2);
    expect(cells.has(`${wb.sheets[2].id}|0|0`)).toBe(false);
  });

  it('leaves a loop inside one sheet to the formula engine', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A', 'B'), rows: [{ A: '=B1', B: '=A1' }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    expect(wb.getCircularCells().size).toBe(0);
  });

  it('clears when the loop is broken', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A'), rows: [{ A: '=Q!A1' }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    expect(wb.getCircularCells().size).toBe(2);
    const q = wb.sheets[1];
    q.engine.updateCell(q.engine.getState().rawRows[0].id, 'A', 3);
    expect(wb.getCircularCells().size).toBe(0);
  });

  it('copes with a long chain', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => ({ A: i === 0 ? 1 : `=A${i}` }));
    const wb = new Workbook({
      sheets: [
        { name: 'L', columns: cols('A'), rows },
        { name: 'M', columns: cols('A'), rows: [{ A: '=L!A5000' }] },
      ],
    });
    expect(wb.getCircularCells().size).toBe(0);
  });
});

describe('serialise and restore', () => {
  it('round trips names, order, ids, rows, formulas, frozen state and the active sheet', () => {
    const wb = make();
    wb.setFrozen(wb.sheets[1].id, { rows: 1 });
    wb.setActiveSheet(wb.sheets[1].id);
    const json = JSON.parse(JSON.stringify(wb.serialize()));
    const back = Workbook.restore(json);
    expect(back.sheets.map((s) => [s.id, s.name])).toEqual(wb.sheets.map((s) => [s.id, s.name]));
    expect(back.activeSheetId).toBe(wb.activeSheetId);
    expect(back.sheets[1].frozenRows).toBe(1);
    expect(cell(back, 'Summary', 0, 'A')).toBe('=Sales!A1+Sales!B2');
    expect(back.addSheet().id).not.toBe(wb.sheets[0].id);
  });

  it('drops function properties and accepts replacements', () => {
    const fmt = (v: unknown) => `#${String(v)}`;
    const wb = new Workbook({
      sheets: [{ name: 'F', columns: [{ key: 'A', title: 'A', valueFormatter: fmt }], rows: [{ A: 1 }] }],
    });
    const snap = wb.serialize();
    expect('valueFormatter' in snap.sheets[0].columns[0]).toBe(false);
    const id = wb.sheets[0].id;
    const back = Workbook.restore(snap, { columns: { [id]: [{ key: 'A', title: 'A', valueFormatter: fmt }] } });
    expect(back.sheets[0].columns[0].valueFormatter).toBe(fmt);
  });

  it('rejects an unknown snapshot', () => {
    expect(() => Workbook.restore({ version: 9 } as never)).toThrow(/Unsupported/);
  });
});

describe('xlsx', () => {
  function threeSheets(): Workbook {
    return new Workbook({
      sheets: [
        {
          name: 'Sheet1',
          columns: [
            { key: 'Item', title: 'Item', dataType: 'text' },
            { key: 'Qty', title: 'Qty', dataType: 'number' },
            { key: 'Due', title: 'Due', dataType: 'date' },
            { key: 'Paid', title: 'Paid', dataType: 'boolean' },
          ],
          rows: [
            { Item: 'Bolt', Qty: 10, Due: '2025-03-01', Paid: true },
            { Item: 'Nut', Qty: 20, Due: '2025-04-01', Paid: false },
          ],
        },
        {
          name: 'Q1 Totals',
          columns: [
            { key: 'Label', title: 'Label', dataType: 'text' },
            { key: 'Total', title: 'Total', dataType: 'number' },
          ],
          rows: [
            { Label: 'Sum', Total: '=SUM(Sheet1!B1:B2)' },
            { Label: 'First', Total: '=Sheet1!B1*2' },
          ],
        },
        {
          name: 'Report',
          columns: [{ key: 'Value', title: 'Value', dataType: 'number' }],
          rows: [{ Value: "='Q1 Totals'!B1+1" }, { Value: '=A1+1' }],
        },
      ],
    });
  }

  it('keeps sheet order, names, formulas and column types through a round trip', async () => {
    const wb = threeSheets();
    const back = await workbookFromXlsx(workbookToXlsxBytes(wb));
    expect(back.sheets.map((s) => s.name)).toEqual(['Sheet1', 'Q1 Totals', 'Report']);
    expect(back.sheets[0].columns.map((c) => [c.key, c.dataType])).toEqual([
      ['Item', 'text'],
      ['Qty', 'number'],
      ['Due', 'date'],
      ['Paid', 'boolean'],
    ]);
    expect(cell(back, 'Sheet1', 0, 'Item')).toBe('Bolt');
    expect(cell(back, 'Sheet1', 1, 'Qty')).toBe(20);
    expect(cell(back, 'Sheet1', 0, 'Paid')).toBe(true);
    expect(cell(back, 'Q1 Totals', 0, 'Total')).toBe('=SUM(Sheet1!B1:B2)');
    expect(cell(back, 'Q1 Totals', 1, 'Total')).toBe('=Sheet1!B1*2');
    expect(cell(back, 'Report', 0, 'Value')).toBe("='Q1 Totals'!B1+1");
  });

  it('writes sheet-qualified formulas shifted for the header row', () => {
    const wb = threeSheets();
    const text = new TextDecoder().decode(workbookToXlsxBytes(wb));
    expect(text).toContain('SUM(Sheet1!B2:B3)');
    expect(text).toContain('&apos;Q1 Totals&apos;!B2+1');
  });

  it('reads a single sheet file as a workbook of one', async () => {
    const wb = new Workbook({ sheets: [{ name: 'Only', columns: cols('A'), rows: [{ A: 'x' }] }] });
    const back = await workbookFromXlsx(workbookToXlsxBytes(wb));
    expect(back.sheets).toHaveLength(1);
    expect(back.sheets[0].name).toBe('Only');
  });
});

describe('cross-sheet evaluation', () => {
  it('reads a cell and a range from another sheet', () => {
    const wb = make();
    const summary = wb.getSheetByName('Summary')!;
    const base = {
      getRawCellValue: (r: number, c: number) => (r === 0 && c === 0 ? '=Sales!A1+Sales!B2' : undefined),
      getFormula: (r: number, c: number) => (r === 0 && c === 0 ? '=Sales!A1+Sales!B2' : undefined),
    };
    const p = createWorkbookFormulaProvider(wb, summary.id, base);
    const fe = new FormulaEngine();
    expect(fe.evaluate('=Sales!A1+Sales!B2', p, { row: 0, col: 0 })).toBe(5);
    expect(fe.evaluate("=SUM('Sales'!A1:B2)", p, { row: 0, col: 1 })).toBe(10);
  });

  it('follows a formula held in the other sheet', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'One', columns: cols('A'), rows: [{ A: '=Two!A1*2' }] },
        { name: 'Two', columns: cols('A'), rows: [{ A: '=A2+1' }, { A: 4 }] },
      ],
    });
    const p = createWorkbookFormulaProvider(wb, wb.sheets[0].id, { getRawCellValue: () => undefined });
    expect(new FormulaEngine().evaluate('=Two!A1*2', p, { row: 0, col: 0 })).toBe(10);
  });

  it('answers #REF! for an unknown sheet', () => {
    const wb = make();
    const p = createWorkbookFormulaProvider(wb, wb.sheets[0].id, { getRawCellValue: () => undefined });
    const out = new FormulaEngine().evaluate('=Nope!A1', p, { row: 0, col: 0 }) as { code?: string };
    expect(out.code).toBe('#REF!');
  });

  it('answers #CIRC! for a loop across sheets', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A'), rows: [{ A: '=Q!A1' }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    const p = createWorkbookFormulaProvider(wb, wb.sheets[0].id, {
      getRawCellValue: () => '=Q!A1',
      getFormula: () => '=Q!A1',
    });
    const out = new FormulaEngine().evaluate('=Q!A1', p, { row: 0, col: 0 }) as { code?: string };
    expect(out.code).toBe('#CIRC!');
  });
});

describe('provider adapter', () => {
  it('resolves names to the other sheets and flags cells on a loop', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A'), rows: [{ A: '=Q!A1' }] },
        { name: 'Q', columns: cols('A', 'B'), rows: [{ A: '=P!A1', B: 9 }] },
      ],
    });
    const base = { getRawCellValue: () => 'base' };
    const p = createWorkbookFormulaProvider(wb, wb.sheets[0].id, base);
    expect(p.resolveSheet!('missing')).toBeUndefined();
    expect(p.resolveSheet!('p')).toBe(p);
    const q = p.resolveSheet!('Q')!;
    expect(p.resolveSheet!('q')).toBe(q);
    expect(q.getRawCellValue(0, 1)).toBe(9);
    expect(q.getFormula!(0, 1)).toBeUndefined();
    expect(q.getFormula!(0, 0)).toBeUndefined();
    expect(String(q.getRawCellValue(0, 0))).toBe('#CIRC!');
  });
});

describe('whole column and row references to another sheet', () => {
  const build = () =>
    new Workbook({
      sheets: [
        { name: 'Old', columns: cols('A'), rows: [{ A: 2 }, { A: 3 }] },
        { name: 'View', columns: cols('A', 'B'), rows: [{ A: '=SUM(Old!A:A)', B: '=SUM(Old!1:2)' }] },
      ],
    });
  const valueAt = (wb: Workbook, f: string) =>
    new FormulaEngine().evaluate(
      f,
      createWorkbookFormulaProvider(wb, wb.sheets[1].id, {
        getRawCellValue: (r, c) => (r === 0 && c === 0 ? wb.sheets[1].engine.getState().rawRows[0].data.A : undefined),
        getUsedRange: () => ({ rows: 1, cols: 2 }),
      }),
      { row: 5, col: 5 }
    );

  it('evaluate, count as a dependency and follow a rename', () => {
    const wb = build();
    expect(valueAt(wb, '=SUM(Old!A:A)')).toBe(5);
    const view = wb.sheets[1].engine;
    const before = view.getState().dataVersion;
    const old = wb.sheets[0].engine;
    old.updateCell(old.getState().rawRows[0].id, 'A', 10);
    expect(view.getState().dataVersion).toBeGreaterThan(before);
    wb.renameSheet(wb.sheets[0].id, 'New');
    expect(wb.rowsAsText(wb.sheets[1])[0].data).toEqual({ A: '=SUM(New!A:A)', B: '=SUM(New!1:2)' });
    wb.removeSheet(wb.sheets[0].id);
    expect(wb.rowsAsText(wb.sheets[0])[0].data).toEqual({ A: '=SUM(#REF!)', B: '=SUM(#REF!)' });
  });

  it('a loop through a whole column is an error, not a hang', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'P', columns: cols('A'), rows: [{ A: '=SUM(Q!A:A)' }] },
        { name: 'Q', columns: cols('A'), rows: [{ A: '=P!A1' }] },
      ],
    });
    expect(String(valueAt(wb, '=P!A1'))).toBe('#CIRC!');
  });
});
