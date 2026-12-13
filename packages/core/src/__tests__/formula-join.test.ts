import { describe, expect, it } from 'vitest';
import {
  FormulaEngine,
  GridEngine,
  StableFormulaSheet,
  VOLATILE_FUNCTIONS,
  Workbook,
  bindFormulaReferences,
  createWorkbookFormulaProvider,
  isFormulaError,
  shiftFormulaReferences,
  workbookFromXlsx,
  workbookToXlsxBytes,
  type ColumnDef,
  type FormulaCellProvider,
  type GridRow,
} from '../index.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', dataType: 'number' },
  { key: 'b', title: 'B', dataType: 'number' },
  { key: 'c', title: 'C', dataType: 'number' },
  { key: 'd', title: 'D' },
  { key: 'e', title: 'E' },
  { key: 'f', title: 'F' },
];

function dataRows(): GridRow<Rec>[] {
  return [
    { id: 'r1', data: { a: 5, b: 1 } },
    { id: 'r2', data: { a: 3, b: 2 } },
    { id: 'r3', data: { a: 8, b: 3 } },
    { id: 'r4', data: { a: 1, b: 4 } },
    { id: 'tot', data: {} },
  ];
}

/** A sheet whose last row holds the given formulas, typed against the unsorted view */
function sheetWith(formulas: Record<string, string>): { sheet: StableFormulaSheet<Rec>; rows: GridRow<Rec>[] } {
  const base = dataRows();
  const sheet = new StableFormulaSheet<Rec>();
  sheet.setData(base, columns);
  sheet.setView(base, columns);
  const bound: Record<string, string> = {};
  for (const [k, v] of Object.entries(formulas)) bound[k] = sheet.bind(v);
  const rows = base.map((r) => (r.id === 'tot' ? { ...r, formulas: bound } : r));
  sheet.setData(rows, columns);
  sheet.setView(rows, columns);
  return { sheet, rows };
}

describe('whole columns and rows in stable mode', () => {
  it('binds A:A and 1:2 to keys, and keeps $ markers', () => {
    const rows = dataRows();
    expect(bindFormulaReferences('=SUM(A:A)', rows, columns)).toBe('=SUM([*|a]:[*|a])');
    expect(bindFormulaReferences('=SUM($A:$B)', rows, columns)).toBe('=SUM([*|$a]:[*|$b])');
    expect(bindFormulaReferences('=SUM(1:2)', rows, columns)).toBe('=SUM([r1|*]:[r2|*])');
    expect(bindFormulaReferences('=SUM($2:$3)', rows, columns)).toBe('=SUM([$r2|*]:[$r3|*])');
  });

  it('encodes a literal star, bang and quote in a key', () => {
    const odd: GridRow<Rec>[] = [{ id: "a*b!'", data: {} }];
    const cols: ColumnDef<Rec>[] = [{ key: "k*!'", title: 'K' }];
    expect(bindFormulaReferences('=A1', odd, cols)).toBe('=[a%2Ab%21%27|k%2A%21%27]');
    expect(bindFormulaReferences('=SUM(A:A)', odd, cols)).toBe('=SUM([*|k%2A%21%27]:[*|k%2A%21%27])');
    const stored: GridRow<Rec>[] = [{ id: "a*b!'", data: { "k*!'": 4 }, formulas: { "k*!'": '=SUM([*|k%2A%21%27]:[*|k%2A%21%27])' } }];
    const sheet = new StableFormulaSheet<Rec>();
    sheet.setData(stored, cols);
    sheet.setView(stored, cols);
    expect(sheet.formulaTextAt(0, 0)).toBe('=SUM(A:A)');
  });

  it('gives the same result unsorted, sorted, filtered and with columns reordered', () => {
    const { sheet, rows } = sheetWith({ d: '=SUM(A:A)', e: '=SUM(1:2)', f: '=SUM($B:$B)' });
    const tot = rows[4];
    const read = (): unknown[] => ['d', 'e', 'f'].map((k) => sheet.evaluate(tot, columns.find((c) => c.key === k) as ColumnDef<Rec>));
    expect(read()).toEqual([17, 11, 10]);

    const sorted = [rows[3], rows[1], rows[0], rows[2], tot];
    sheet.setView(sorted, columns);
    expect(read()).toEqual([17, 11, 10]);

    const filtered = [rows[2], rows[0], tot];
    sheet.setView(filtered, columns);
    expect(read()).toEqual([17, 11, 10]);

    const moved = columns.slice().reverse();
    sheet.setView(sorted, moved);
    expect(read()).toEqual([17, 11, 10]);
  });

  it('shows A1 text for the view', () => {
    const { sheet, rows } = sheetWith({ d: '=SUM(A:A)', e: '=SUM(1:2)', f: '=SUM($B:$B)' });
    const tot = rows[4];
    const col = (k: string) => columns.find((c) => c.key === k) as ColumnDef<Rec>;
    expect(sheet.display(tot, col('d'))).toBe('=SUM(A:A)');
    expect(sheet.display(tot, col('e'))).toBe('=SUM(1:2)');
    // Sorted: r4, r2, r1, r3 so r1 is row 3 and r2 is row 2. Columns run F to A.
    sheet.setView([rows[3], rows[1], rows[0], rows[2], tot], columns.slice().reverse());
    expect(sheet.display(tot, col('d'))).toBe('=SUM(F:F)');
    expect(sheet.display(tot, col('e'))).toBe('=SUM(3:2)');
    expect(sheet.display(tot, col('f'))).toBe('=SUM($E:$E)');
  });

  it('lets rows added later join a whole column', () => {
    const { sheet, rows } = sheetWith({ d: '=SUM(A:A)' });
    const more = [...rows.slice(0, 4), { id: 'r5', data: { a: 10 } }, rows[4]];
    sheet.setData(more, columns);
    sheet.setView(more, columns);
    expect(sheet.evaluate(more[5], columns[3])).toBe(27);
  });

  it('gives A1 data order text and the used range of the data', () => {
    const { sheet } = sheetWith({ d: '=SUM(A:A)', e: '=SUM(1:2)' });
    expect(sheet.formulaTextAt(4, 3)).toBe('=SUM(A:A)');
    expect(sheet.formulaTextAt(4, 4)).toBe('=SUM(1:2)');
    expect(sheet.formulaTextAt(0, 0)).toBeUndefined();
    expect(sheet.dataProvider().getUsedRange?.()).toEqual({ rows: 5, cols: 6 });
  });
});

describe('references on other sheets in the scanner', () => {
  it('leaves sheet-qualified references as text', () => {
    const rows = dataRows();
    expect(bindFormulaReferences('=Sheet1!A1+A1', rows, columns)).toBe('=Sheet1!A1+[r1|a]');
    expect(bindFormulaReferences("='My Sheet'!A1:B2+B1", rows, columns)).toBe("='My Sheet'!A1:B2+[r1|b]");
    expect(bindFormulaReferences('=SUM(Data!A:A)+SUM(Data!2:3)', rows, columns)).toBe('=SUM(Data!A:A)+SUM(Data!2:3)');
    expect(bindFormulaReferences('=Data!$A$1', rows, columns)).toBe('=Data!$A$1');
  });
});

describe('formula engine', () => {
  const grid = (values: Record<string, unknown>): FormulaCellProvider => ({
    getRawCellValue: (r, c) => values[`${r}:${c}`],
    getUsedRange: () => ({ rows: 10, cols: 10 }),
  });

  it('skips bound references and handles whole ranges and sheet prefixes when shifting', () => {
    expect(shiftFormulaReferences('=[r1|a]+A1', 1, 0)).toBe('=[r1|a]+A2');
    expect(shiftFormulaReferences('=SUM(A:A)+SUM(1:2)+B1', 1, 1)).toBe('=SUM(B:B)+SUM(2:3)+C2');
    expect(shiftFormulaReferences("=Data!A1+'My Sheet'!B2", 1, 0)).toBe("=Data!A2+'My Sheet'!B3");
  });

  it('lists OFFSET and INDIRECT as volatile', () => {
    expect(VOLATILE_FUNCTIONS).toContain('OFFSET');
    expect(VOLATILE_FUNCTIONS).toContain('INDIRECT');
    const fe = new FormulaEngine();
    const before = fe.stats.volatile;
    fe.evaluate('=OFFSET(A1,1,0)', grid({ '1:0': 4 }), { row: 5, col: 5 });
    expect(fe.stats.volatile).toBe(before + 1);
    fe.evaluate('=INDIRECT("A2")', grid({ '1:0': 4 }), { row: 5, col: 5 });
    expect(fe.stats.volatile).toBe(before + 2);
  });

  it('counts a read on another sheet as volatile, and a local read as not', () => {
    const fe = new FormulaEngine();
    const other = grid({ '0:0': 9 });
    const main: FormulaCellProvider = { ...grid({ '0:0': 1 }), resolveSheet: (n) => (n === 'Other' ? other : undefined) };
    fe.evaluate('=A1+1', main, { row: 3, col: 3 });
    expect(fe.stats.volatile).toBe(0);
    expect(fe.evaluate('=Other!A1+1', main, { row: 3, col: 3 })).toBe(10);
    expect(fe.stats.volatile).toBeGreaterThan(0);
  });

  it('ignores sheet-qualified nodes and treats whole ranges as bounds', () => {
    const fe = new FormulaEngine();
    const refs = fe.extractReferences('=Other!A1+B2+SUM(Other!A:A)+SUM(C:C)+SUM(D1:E2)');
    expect(refs.cells).toEqual([{ row: 1, col: 1 }]);
    expect(refs.ranges).toHaveLength(2);
    expect(refs.ranges[0]).toMatchObject({ r1: 0, c1: 2, c2: 2 });
    expect(refs.ranges[0].r2).toBeGreaterThan(1000);
    expect(refs.ranges[1]).toEqual({ r1: 0, r2: 1, c1: 3, c2: 4 });
  });
});

describe('OFFSET and INDIRECT in a stable sheet', () => {
  it('refresh after an edit to a cell they reach', () => {
    const { sheet, rows } = sheetWith({ d: '=OFFSET(A1,2,0)', e: '=INDIRECT("A"&2)+SUM(OFFSET(B1,0,0,2,1))' });
    const tot = rows[4];
    expect(sheet.evaluate(tot, columns[3])).toBe(8);
    expect(sheet.evaluate(tot, columns[4])).toBe(3 + 3);
    const versionBefore = sheet.rowVersion('tot');
    const edited = rows.map((r) => (r.id === 'r3' ? { ...r, data: { a: 50, b: 3 } } : r.id === 'r2' ? { ...r, data: { a: 7, b: 2 } } : r));
    sheet.setData(edited, columns);
    sheet.setView(edited, columns);
    expect(sheet.evaluate(edited[4], columns[3])).toBe(50);
    expect(sheet.evaluate(edited[4], columns[4])).toBe(7 + 3);
    expect(sheet.rowVersion('tot')).not.toBe(versionBefore);
  });
});

describe('invalidateCaches reaches the formula cache', () => {
  it('refreshes formulas that read a valueGetter', () => {
    let factor = 2;
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', dataType: 'number', valueGetter: (row) => (row.data.a as number) * factor },
      { key: 'b', title: 'B', dataType: 'number' },
    ];
    const engine = new GridEngine<Rec>({
      columns: cols,
      rows: [
        { id: 'r1', data: { a: 5 } },
        { id: 'r2', data: { b: '=A1+1' } },
      ],
    });
    const sheet = new StableFormulaSheet<Rec>();
    const sync = (): GridRow<Rec>[] => {
      const s = engine.getState();
      sheet.setEpoch(engine.cacheVersion);
      sheet.setData(s.rawRows, s.columns);
      sheet.setView(s.visibleRows, s.visibleColumns);
      return s.rawRows;
    };
    const rows = sync();
    sheet.bindLoaded(rows);
    expect(sheet.evaluate(rows[1], cols[1])).toBe(11);
    const version = sheet.rowVersion('r2');
    factor = 3;
    engine.invalidateCaches();
    const after = sync();
    expect(after).toBe(rows);
    expect(sheet.evaluate(after[1], cols[1])).toBe(16);
    expect(sheet.rowVersion('r2')).not.toBe(version);
    expect(engine.cacheVersion).toBe(1);
  });

  it('invalidateAll drops results and bumps every row version', () => {
    const { sheet, rows } = sheetWith({ d: '=SUM(A:A)' });
    sheet.evaluate(rows[4], columns[3]);
    const before = rows.map((r) => sheet.rowVersion(r.id));
    sheet.invalidateAll();
    expect(rows.map((r) => sheet.rowVersion(r.id)).every((v, i) => v !== before[i])).toBe(true);
  });
});

describe('wrapping the provider', () => {
  it('lets a stable sheet reach another sheet, with one object per sheet', () => {
    const seen = new Set<unknown>();
    const other: FormulaCellProvider = { getRawCellValue: (r, c) => (r === 0 && c === 0 ? 100 : undefined) };
    const { sheet, rows } = sheetWith({ d: '=Other!A1+A1', e: '=Other!A1+Other!A1' });
    sheet.wrapProvider((base) => {
      const self: FormulaCellProvider = {
        ...base,
        resolveSheet: (name) => {
          const target = name === 'Other' ? other : name === 'Main' ? self : undefined;
          seen.add(target);
          return target;
        },
      };
      return self;
    });
    expect(sheet.evaluate(rows[4], columns[3])).toBe(105);
    expect(sheet.evaluate(rows[4], columns[4])).toBe(200);
    expect(seen.has(undefined)).toBe(false);
    // Taking the wrapper off goes back to a sheet that knows no others
    sheet.wrapProvider(undefined);
    const bad = sheet.evaluate(rows[4], columns[3]);
    expect(isFormulaError(bad)).toBe(true);
  });
});

function twoSheets(): Workbook {
  const cols = (): ColumnDef<Rec>[] => [
    { key: 'A', title: 'A', editable: true },
    { key: 'B', title: 'B', dataType: 'number', editable: true },
    { key: 'C', title: 'C', dataType: 'number', editable: true },
  ];
  return new Workbook({
    sheets: [
      {
        name: 'Data',
        columns: cols(),
        rows: [
          { id: 'd1', data: { A: '=B1*C1', B: 2, C: 3 } },
          { id: 'd2', data: { A: '=B2*C2', B: 4, C: 5 } },
        ],
      },
      { name: 'View', columns: cols(), rows: [{ id: 'v1', data: { A: '=Data!A2+B1', B: 1 } }] },
    ],
  });
}

function evalIn(wb: Workbook, sheetName: string, row: number, col: number): unknown {
  const sheet = wb.getSheetByName(sheetName)!;
  const rows = sheet.engine.getState().rawRows;
  sheet.formulas.setData(rows, sheet.engine.getState().columns);
  sheet.formulas.setView(rows, sheet.engine.getState().columns);
  sheet.formulas.wrapProvider((base) => createWorkbookFormulaProvider(wb, sheet.id, base));
  const out = sheet.formulas.evaluate(rows[row], sheet.columns[col]);
  return isFormulaError(out) ? out.code : out;
}

describe('workbook sheets own a formula sheet', () => {
  it('binds formulas loaded as A1 when the sheet is made, grid or not', () => {
    const wb = twoSheets();
    const data = wb.getSheetByName('Data')!;
    const rows = data.engine.getState().rawRows;
    expect(data.formulas.boundFormula(rows[0], data.columns[0])).toBe('=[d1|B]*[d1|C]');
    expect(data.formulas.boundFormula(rows[1], data.columns[0])).toBe('=[d2|B]*[d2|C]');
  });

  it('reads the same record on another sheet after a row is inserted at the top', () => {
    const wb = twoSheets();
    expect(evalIn(wb, 'View', 0, 0)).toBe(21);
    const data = wb.getSheetByName('Data')!;
    data.engine.addRow({ B: 100, C: 100 }, 0);
    // Data!A2 was bound to the record d2 when the sheet was made, and it is still that record
    expect(evalIn(wb, 'View', 0, 0)).toBe(20 + 1);
    // And the formula of the old second row still reads its own record
    data.engine.addRow({ B: 7, C: 7 }, 0);
    const rows = data.engine.getState().rawRows;
    expect(data.formulas.formulaTextAt(3, 0)).toBe('=B4*C4');
    expect(rows[3].id).toBe('d2');
  });

  it('binds formulas on rows added later without a grid', () => {
    const wb = twoSheets();
    const data = wb.getSheetByName('Data')!;
    data.engine.addRow({ A: '=B1+C1', B: 1, C: 1 }, 2);
    data.engine.addRow({ B: 0, C: 0 }, 0);
    const rows = data.engine.getState().rawRows;
    const added = rows.find((r) => r.data.A === '=B1+C1')!;
    expect(data.formulas.boundFormula(added, data.columns[0])).toMatch(/^=\[d1\|B\]\+\[d1\|C\]$/);
  });

  it('detects a cycle through a whole column with A1 text', () => {
    const cols = (): ColumnDef<Rec>[] => [{ key: 'A', title: 'A' }, { key: 'B', title: 'B' }];
    const wb = new Workbook({
      sheets: [
        { name: 'One', columns: cols(), rows: [{ A: '=SUM(Two!B:B)' }] },
        { name: 'Two', columns: cols(), rows: [{ B: '=One!A1' }] },
      ],
    });
    expect(wb.getCircularCells().size).toBe(2);
  });

  it('refreshes the formula sheet of a dependent sheet when invalidateCaches runs', () => {
    const wb = twoSheets();
    expect(evalIn(wb, 'View', 0, 0)).toBe(21);
    const data = wb.getSheetByName('Data')!;
    data.engine.updateCell('d2', 'B', 10);
    expect(evalIn(wb, 'View', 0, 0)).toBe(51);
    data.engine.updateCell('d2', 'B', 20);
    expect(evalIn(wb, 'View', 0, 0)).toBe(101);
  });
});

describe('workbook files and snapshots', () => {
  it('writes A1 text to xlsx for formulas edited in a grid, and reads it back', async () => {
    const wb = twoSheets();
    const data = wb.getSheetByName('Data')!;
    // What a grid does: bind typed text against the view, then store it
    data.formulas.setView(data.engine.getState().visibleRows, data.engine.getState().visibleColumns);
    data.engine.updateCell('d1', 'A', data.formulas.bind('=B1+C2'));
    expect(String(data.engine.getRowById('d1')?.data.A)).toContain('[d1|B]');
    data.engine.addRow({ B: 1, C: 1 }, 0);
    const bytes = workbookToXlsxBytes(wb);
    const back = await workbookFromXlsx(bytes);
    const out = back.getSheetByName('Data')!;
    expect(out.formulas.formulaTextAt(1, 0)).toBe('=B2+C3');
    expect(out.formulas.formulaTextAt(2, 0)).toBe('=B3*C3');
    for (const s of back.sheets) {
      for (const row of s.engine.getState().rawRows) expect(JSON.stringify(row)).not.toContain('|');
    }
  });

  it('serialises and restores A1 text even when row ids are regenerated', () => {
    const wb = twoSheets();
    wb.getSheetByName('Data')!.engine.addRow({ B: 1, C: 1 }, 0);
    const snap = wb.serialize();
    expect(JSON.stringify(snap)).not.toContain('[d1|');
    for (const s of snap.sheets) s.rows = s.rows.map((r, i) => ({ ...r, id: `fresh-${s.id}-${i}` }));
    const copy = Workbook.restore(snap);
    expect(evalIn(copy, 'Data', 1, 0)).toBe(6);
    expect(evalIn(copy, 'Data', 2, 0)).toBe(20);
    // View read the record d2 and the snapshot wrote its position then, A3
    expect(evalIn(copy, 'View', 0, 0)).toBe(21);
  });

  it('duplicates a sheet with working formulas', () => {
    const wb = twoSheets();
    const data = wb.getSheetByName('Data')!;
    data.engine.addRow({ B: 1, C: 1 }, 0);
    const copy = wb.duplicateSheet(data.id, 'Copy');
    expect(copy.formulas.formulaTextAt(1, 0)).toBe('=B2*C2');
    expect(JSON.stringify(copy.engine.getState().rawRows)).not.toContain('[d1|');
    expect(evalIn(wb, 'Copy', 2, 0)).toBe(20);
  });

  it('keeps bindings through a rename, then gives #REF! when the sheet is removed', () => {
    const wb = twoSheets();
    const view = wb.getSheetByName('View')!;
    const data = wb.getSheetByName('Data')!;
    wb.renameSheet(data.id, 'Info');
    const stored = String(view.engine.getState().rawRows[0].data.A);
    expect(stored).toBe('=Info![d2|A]+[v1|B]');
    view.engine.addRow({ B: 9 }, 0);
    expect(evalIn(wb, 'View', 1, 0)).toBe(21);
    wb.removeSheet(wb.getSheetByName('Info')!.id);
    const after = String(view.engine.getState().rawRows[1].data.A);
    expect(after).toBe('=#REF!+[v1|B]');
    expect(evalIn(wb, 'View', 1, 0)).toBe('#REF!');
  });

  it('reads A1 as data order in positional mode', () => {
    const wb = twoSheets();
    const data = wb.getSheetByName('Data')!;
    data.formulas.setPositional(true);
    wb.getSheetByName('View')!.formulas.setPositional(true);
    data.engine.addRow({ B: 100, C: 100 }, 0);
    // Nothing is bound, so the first formula now reads the new first row, and View reads Data by position
    expect(data.formulas.formulaTextAt(1, 0)).toBe('=B1*C1');
    expect(evalIn(wb, 'View', 0, 0)).toBe(10001);
  });
});
