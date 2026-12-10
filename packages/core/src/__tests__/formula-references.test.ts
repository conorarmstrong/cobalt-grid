import { describe, it, expect } from 'vitest';
import { FormulaEngine, isFormulaError, shiftFormulaReferences, type FormulaCellProvider } from '../formula-engine';

function sheet(rows: unknown[][]): FormulaCellProvider {
  return {
    getRawCellValue: (r, c) => rows[r]?.[c],
    getUsedRange: () => ({ rows: rows.length, cols: Math.max(0, ...rows.map((r) => r.length)) }),
  };
}

function withSheets(active: unknown[][], others: Record<string, FormulaCellProvider>): FormulaCellProvider {
  const root = sheet(active);
  root.resolveSheet = (name) => (name.toLowerCase() === 'main' ? root : others[name] ?? null);
  return root;
}

const val = (fe: FormulaEngine, f: string, p: FormulaCellProvider, origin?: { row: number; col: number }): unknown => {
  const r = fe.evaluate(f, p, origin);
  return isFormulaError(r) ? r.code : r;
};

describe('whole column bounds', () => {
  it('reads only the used range', () => {
    const reads: string[] = [];
    const p: FormulaCellProvider = {
      getRawCellValue: (r, c) => {
        reads.push(`${r}:${c}`);
        return r + 1;
      },
      getUsedRange: () => ({ rows: 3, cols: 1 }),
    };
    expect(val(new FormulaEngine(), '=SUM(A:A)', p)).toBe(6);
    expect(reads.length).toBe(3);
  });

  it('reads a bounded number of cells for A:XFD and 1:1048576', () => {
    let reads = 0;
    const p: FormulaCellProvider = {
      getRawCellValue: () => {
        reads++;
        return 1;
      },
      getUsedRange: () => ({ rows: 4, cols: 5 }),
    };
    const fe = new FormulaEngine();
    expect(val(fe, '=SUM(A:XFD)', p)).toBe(20);
    expect(val(fe, '=SUM(1:1048576)', p)).toBe(20);
    expect(reads).toBe(40);
  });

  it('is #REF! when the provider has no used range', () => {
    const p: FormulaCellProvider = { getRawCellValue: () => 1 };
    expect(val(new FormulaEngine(), '=SUM(A:A)', p)).toBe('#REF!');
    expect(val(new FormulaEngine(), '=SUM(1:1)', p)).toBe('#REF!');
  });

  it('rejects columns and rows past the grid', () => {
    const p = sheet([[1]]);
    expect(val(new FormulaEngine(), '=SUM(A:XFE)', p)).toBe('#REF!');
    expect(val(new FormulaEngine(), '=SUM(1:1048577)', p)).toBe('#REF!');
  });

  it('detects a cycle when a formula sums its own column', () => {
    const rows: unknown[][] = [[1], [2], ['=SUM(A:A)']];
    const p = sheet(rows);
    expect(val(new FormulaEngine(), rows[2][0] as string, p, { row: 2, col: 0 })).toBe('#CIRC!');
  });
});

describe('sheet qualified references', () => {
  it('uses resolveSheet and keeps memos apart per sheet', () => {
    const other = sheet([[5, '=A1*2']]);
    const p = withSheets([[1, '=Other!B1+A1']], { Other: other });
    const fe = new FormulaEngine();
    fe.beginPass();
    expect(val(fe, '=Other!B1+A1', p, { row: 5, col: 5 })).toBe(11);
    expect(val(fe, '=B1', p, { row: 5, col: 6 })).toBe(11);
    fe.endPass();
  });

  it('is #REF! without resolveSheet or for an unknown sheet', () => {
    const plain: FormulaCellProvider = { getRawCellValue: () => 1 };
    expect(val(new FormulaEngine(), '=Other!A1', plain)).toBe('#REF!');
    expect(val(new FormulaEngine(), '=Nope!A1', withSheets([[1]], {}))).toBe('#REF!');
  });

  it('detects a cycle across sheets', () => {
    const a = sheet([['=B!A1']]);
    const b = sheet([['=A!A1']]);
    // names resolve against the sheet evaluation started in
    a.resolveSheet = (n) => (n === 'B' ? b : n === 'A' ? a : null);
    expect(val(new FormulaEngine(), '=B!A1', a, { row: 3, col: 3 })).toBe('#CIRC!');
  });

  it('does not mistake a cell on the same sheet for the one on the other', () => {
    const other = sheet([[99]]);
    const p = withSheets([[1]], { Other: other });
    expect(val(new FormulaEngine(), '=A1+Other!A1', p)).toBe(100);
  });

  it('lets a formula reach its own sheet by name', () => {
    const p = withSheets([[7, '=Main!A1+1']], {});
    expect(val(new FormulaEngine(), '=Main!B1', p, { row: 4, col: 4 })).toBe(8);
  });

  it('parses quoted names with spaces and doubled quotes', () => {
    const fe = new FormulaEngine();
    const names: string[] = [];
    const p = sheet([[1]]);
    p.resolveSheet = (n) => {
      names.push(n);
      return p;
    };
    fe.evaluate("='My Sheet'!A1+'It''s'!A1", p);
    expect(names).toEqual(['My Sheet', "It's"]);
  });

  it('keeps != as an operator after a cell reference', () => {
    expect(val(new FormulaEngine(), '=A1!=2', sheet([[1]]))).toBe(true);
  });
});

describe('OFFSET and INDIRECT', () => {
  it('keeps working across a pass and cell formulas', () => {
    const p = sheet([[1], [2], ['=OFFSET(A1,1,0)'], ['=INDIRECT("A"&2)']]);
    const fe = new FormulaEngine();
    expect(val(fe, '=OFFSET(A1,1,0)', p, { row: 2, col: 0 })).toBe(2);
    expect(val(fe, '=A3+A4', p)).toBe(4);
  });

  it('detects a cycle through INDIRECT and OFFSET', () => {
    const p = sheet([['=INDIRECT("A1")'], ['=OFFSET(A2,0,0)']]);
    const fe = new FormulaEngine();
    expect(val(fe, '=INDIRECT("A1")', p, { row: 0, col: 0 })).toBe('#CIRC!');
    expect(val(fe, '=OFFSET(A2,0,0)', p, { row: 1, col: 0 })).toBe('#CIRC!');
    expect(val(fe, '=A1', p)).toBe('#CIRC!');
  });

  it('does not support R1C1', () => {
    expect(val(new FormulaEngine(), '=INDIRECT("R1C1",FALSE)', sheet([[1]]))).toBe('#REF!');
  });

  it('lets registerFunction replace them', () => {
    const fe = new FormulaEngine();
    fe.registerFunction('OFFSET', () => 'mine');
    expect(val(fe, '=OFFSET(A1,0,0)', sheet([[1]]))).toBe('mine');
    expect(fe.isVolatile('=OFFSET(A1,0,0)')).toBe(false);
  });
});

describe('dependency tracking', () => {
  it('marks OFFSET and INDIRECT cells volatile', () => {
    const fe = new FormulaEngine();
    expect(fe.isVolatile('=OFFSET(A1,1,1)')).toBe(true);
    expect(fe.isVolatile('=1+SUM(INDIRECT("A1"))')).toBe(true);
    expect(fe.isVolatile('=SUM(A1:A3)')).toBe(false);
  });

  it('always includes volatile cells and their dependents', () => {
    const fe = new FormulaEngine();
    fe.updateDependencies(0, 1, '=INDIRECT("Z9")');
    fe.updateDependencies(0, 2, '=B1+1');
    fe.updateDependencies(5, 5, '=1+1');
    expect(fe.getAffectedCells(20, 20)).toEqual([
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ]);
    fe.updateDependencies(0, 1, '=1');
    expect(fe.getAffectedCells(20, 20)).toEqual([]);
  });

  it('finds cells with whole column references', () => {
    const fe = new FormulaEngine();
    fe.updateDependencies(0, 3, '=SUM(A:B)');
    fe.updateDependencies(1, 3, '=SUM(3:3)');
    expect(fe.getAffectedCells(7, 0)).toEqual([{ row: 0, col: 3 }]);
    expect(fe.getAffectedCells(7, 2)).toEqual([]);
    expect(fe.getAffectedCells(2, 9)).toEqual([{ row: 1, col: 3 }]);
    expect(fe.extractDependencies('=SUM(A:B)')).toEqual([]);
    fe.updateDependencies(0, 3, undefined);
    expect(fe.getAffectedCells(7, 0)).toEqual([]);
  });

  it('tracks other sheets by name', () => {
    const fe = new FormulaEngine();
    fe.updateDependencies(0, 0, '=Other!A1+A1');
    expect(fe.extractDependencies('=Other!A1:A2')).toEqual(['other!0:0', 'other!1:0']);
    expect(fe.getAffectedCells(0, 0, 'OTHER')).toEqual([{ row: 0, col: 0 }]);
    expect(fe.getAffectedCells(0, 0, 'Third')).toEqual([]);
    expect(fe.getAffectedCells(0, 0)).toEqual([{ row: 0, col: 0 }]);
  });
});

describe('numeric comparison scope', () => {
  const fe = new FormulaEngine();
  const p = sheet([[0.1 + 0.2, 0.3]]);
  it('applies to cell values and operators', () => {
    expect(val(fe, '=A1=B1', p)).toBe(true);
    expect(val(fe, '=A1>B1', p)).toBe(false);
    expect(val(fe, '=A1<>B1', p)).toBe(false);
  });
  it('does not change arithmetic, rounding, text or sorting style functions', () => {
    expect(val(fe, '=(0.1+0.2)-0.3', p)).not.toBe(0);
    expect(val(fe, '=MAX(A1,B1)', p)).toBe(0.1 + 0.2);
    expect(val(fe, '=SWITCH(A1,B1,"y","n")', p)).toBe('n');
    expect(val(fe, '=A1&""', p)).toBe('0.3');
  });
});

describe('shiftFormulaReferences', () => {
  it('leaves sheet names alone and shifts the reference after them', () => {
    expect(shiftFormulaReferences('=Sheet1!A1+Q1!B2', 1, 1)).toBe('=Sheet1!B2+Q1!C3');
    expect(shiftFormulaReferences("='My Sheet'!A1:B2", 1, 1)).toBe("='My Sheet'!B2:C3");
    expect(shiftFormulaReferences("='A1'!A1", 1, 0)).toBe("='A1'!A2");
  });
  it('shifts whole column and whole row references', () => {
    expect(shiftFormulaReferences('=SUM(A:B)', 5, 1)).toBe('=SUM(B:C)');
    expect(shiftFormulaReferences('=SUM($A:B)', 5, 1)).toBe('=SUM($A:C)');
    expect(shiftFormulaReferences('=SUM(1:2)', 1, 5)).toBe('=SUM(2:3)');
    expect(shiftFormulaReferences('=SUM($1:2)', 1, 5)).toBe('=SUM($1:3)');
    expect(shiftFormulaReferences('=SUM(A:B)', 0, -5)).toBe('=SUM(A:A)');
  });
  it('still shifts A1!=B1 style comparisons and leaves numbers alone', () => {
    expect(shiftFormulaReferences('=A1!=B1', 1, 0)).toBe('=A2!=B2');
    expect(shiftFormulaReferences('=1.5+2', 1, 1)).toBe('=1.5+2');
  });
  it('moves absolute parts when asked', () => {
    expect(shiftFormulaReferences('=SUM($A:$A)+SUM($1:$1)', 1, 1, true)).toBe('=SUM($B:$B)+SUM($2:$2)');
  });
});

describe('dependency tracking at scale', () => {
  it('finds the cells affected by an edit in a column of whole column formulas quickly', () => {
    const fe = new FormulaEngine();
    const n = 20000;
    for (let r = 0; r < n; r++) fe.updateDependencies(r, 1, `=A${r + 1}/SUM(A:A)`);
    const start = performance.now();
    const affected = fe.getAffectedCells(0, 0);
    const ms = performance.now() - start;
    expect(affected.length).toBe(n);
    expect(ms).toBeLessThan(1000);
  });
});
