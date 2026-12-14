import { describe, it, expect } from 'vitest';
import {
  FormulaEngine,
  FormulaError,
  isFormulaError,
  BUILTIN_FORMULA_FUNCTIONS,
  colIndexToLetter,
  colLetterToIndex,
  parseCellRef,
  formatCellRef,
  cellKey,
  shiftFormulaReferences,
} from '../formula-engine';
import { StableFormulaSheet, type ColumnDef, type FormulaCellProvider, type GridRow } from '../index.js';

const engine = new FormulaEngine();
const empty = { getRawCellValue: () => undefined };

function grid(rows: unknown[][]) {
  return { getRawCellValue: (r: number, c: number) => rows[r]?.[c] };
}

function ev(formula: string, provider: { getRawCellValue: (r: number, c: number) => unknown } = empty): unknown {
  const res = engine.evaluate(formula, provider);
  return isFormulaError(res) ? res.code : res;
}

describe('cell reference helpers', () => {
  it('converts columns and refs', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(701)).toBe('ZZ');
    expect(colIndexToLetter(702)).toBe('AAA');
    expect(colLetterToIndex('ZZ')).toBe(701);
    expect(colLetterToIndex('aaa')).toBe(702);
    expect(parseCellRef('$B$3')).toEqual({ col: 1, row: 2, absCol: true, absRow: true });
    expect(parseCellRef('B$3')).toEqual({ col: 1, row: 2, absCol: false, absRow: true });
    expect(parseCellRef('A0')).toBeNull();
    expect(parseCellRef('hello')).toBeNull();
    expect(formatCellRef({ col: 27, row: 9, absCol: true })).toBe('$AB10');
    expect(cellKey(3, 4)).toBe('3:4');
  });
});

describe('shiftFormulaReferences', () => {
  it('shifts relative refs and keeps absolute parts', () => {
    expect(shiftFormulaReferences('=A1+B2', 1, 1)).toBe('=B2+C3');
    expect(shiftFormulaReferences('=$A$1+A1', 2, 2)).toBe('=$A$1+C3');
    expect(shiftFormulaReferences('=$A1+A$1', 2, 2)).toBe('=$A3+C$1');
    expect(shiftFormulaReferences('=SUM($A$1:B2)', 1, 0)).toBe('=SUM($A$1:B3)');
  });
  it('does not touch strings, numbers, or function names', () => {
    expect(shiftFormulaReferences('="A1"&A1', 1, 0)).toBe('="A1"&A2');
    expect(shiftFormulaReferences('="say ""B2"" "&B2', 1, 0)).toBe('="say ""B2"" "&B3');
    expect(shiftFormulaReferences('=1E3+A1', 1, 0)).toBe('=1E3+A2');
    expect(shiftFormulaReferences('=LOG10(A1)', 1, 0)).toBe('=LOG10(A2)');
    expect(shiftFormulaReferences('=ATAN2(A1,B1)', 0, 1)).toBe('=ATAN2(B1,C1)');
  });
  it('clamps at the sheet edge and ignores non formulas', () => {
    expect(shiftFormulaReferences('=B2', -5, -5)).toBe('=A1');
    expect(shiftFormulaReferences('A1', 1, 1)).toBe('A1');
  });
});

describe('parser and operators', () => {
  it('handles precedence', () => {
    expect(ev('=2+3*4')).toBe(14);
    expect(ev('=(2+3)*4')).toBe(20);
    expect(ev('=10-4-3')).toBe(3);
    expect(ev('=100/10/5')).toBe(2);
    expect(ev('=2*3^2')).toBe(18);
  });
  it('treats unary minus tighter than power and power as left associative', () => {
    expect(ev('=-2^2')).toBe(4);
    expect(ev('=2^3^2')).toBe(64);
    expect(ev('=2^-1')).toBe(0.5);
    expect(ev('=--3')).toBe(3);
    expect(ev('=-(2+3)')).toBe(-5);
    expect(ev('=+5')).toBe(5);
    // Unary plus converts nothing, as in Excel (checked by hand): both of these are FALSE there too
    expect(ev('=+"5"=5')).toBe(false);
    expect(ev('=+TRUE=1')).toBe(false);
  });
  it('supports the percent postfix operator', () => {
    expect(ev('=50%')).toBe(0.5);
    expect(ev('=200*15%')).toBe(30);
    expect(ev('=(1+1)%')).toBe(0.02);
    expect(ev('=50%%')).toBe(0.005);
    expect(ev('=A1%', grid([[25]]))).toBe(0.25);
  });
  it('parses numbers with exponents and leading dots', () => {
    expect(ev('=1e3')).toBe(1000);
    expect(ev('=1.5E-2')).toBe(0.015);
    expect(ev('=.5+.25')).toBe(0.75);
    expect(ev('=2E+2')).toBe(200);
  });
  it('handles comparison operators', () => {
    expect(ev('=1<2')).toBe(true);
    expect(ev('=2<=2')).toBe(true);
    expect(ev('=3>=4')).toBe(false);
    expect(ev('=1<>2')).toBe(true);
    expect(ev('=1<>1')).toBe(false);
    expect(ev('=1=1')).toBe(true);
  });
  it('compares text case-insensitively and orders types', () => {
    expect(ev('="a"="A"')).toBe(true);
    expect(ev('="a"<"b"')).toBe(true);
    expect(ev('="abc">"abd"')).toBe(false);
    expect(ev('="a">1')).toBe(true);
    expect(ev('=TRUE>"z"')).toBe(true);
    expect(ev('=TRUE=1')).toBe(false);
  });
  it('handles string literals with doubled quotes', () => {
    expect(ev('="He said ""hi"""')).toBe('He said "hi"');
    expect(ev('=""')).toBe('');
    expect(ev('=LEN("a""b")')).toBe(3);
    expect(ev('="unterminated')).toBe('#ERROR!');
  });
  it('is case insensitive for functions and booleans', () => {
    expect(ev('=sum(1,2,3)')).toBe(6);
    expect(ev('=Sum(1,2)')).toBe(3);
    expect(ev('=true')).toBe(true);
    expect(ev('=False')).toBe(false);
    expect(ev('=TRUE()')).toBe(true);
    expect(ev('=FALSE()')).toBe(false);
  });
  it('reports syntax errors', () => {
    expect(ev('=1+')).toBe('#ERROR!');
    expect(ev('=(1+2')).toBe('#ERROR!');
    expect(ev('=SUM(1,2')).toBe('#ERROR!');
    expect(ev('=1 2')).toBe('#ERROR!');
    expect(ev('=@')).toBe('#ERROR!');
    expect(ev('=FOO')).toBe('#NAME?');
    expect(ev('=NOSUCHFN(1)')).toBe('#NAME?');
  });
  it('returns non formulas unchanged', () => {
    expect(engine.evaluate('hello', empty)).toBe('hello');
    expect(engine.evaluate('42', empty)).toBe('42');
  });
  it('allows whitespace and nested calls', () => {
    expect(ev('= SUM( 1 , 2 )  * 2')).toBe(6);
    expect(ev('=ROUND(AVERAGE(1,2,4),2)')).toBe(2.33);
    expect(ev('=IF(AND(1<2,OR(1>2,2>1)),"y","n")')).toBe('y');
    expect(ev('=UPPER(LEFT(CONCAT("ab","cd"),3))')).toBe('ABC');
  });
  it('supports error literals and array constants', () => {
    expect(ev('=#N/A')).toBe('#N/A');
    expect(ev('=#DIV/0!+1')).toBe('#DIV/0!');
    expect(ev('=SUM({1,2;3,4})')).toBe(10);
    expect(ev('=INDEX({1,2;3,4},2,1)')).toBe(3);
    expect(ev('=ROWS({1,2;3,4})')).toBe(2);
    expect(ev('=COLUMNS({1,2;3,4})')).toBe(2);
  });
  it('supports empty arguments', () => {
    expect(ev('=IF(TRUE,,5)')).toBe(0);
    expect(ev('=IF(FALSE,1,)')).toBe(0);
  });
});

describe('references and ranges', () => {
  const sheet = grid([
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
  ]);
  it('resolves cells and absolute refs', () => {
    expect(ev('=A1', sheet)).toBe(1);
    expect(ev('=$B$2', sheet)).toBe(5);
    expect(ev('=C$3', sheet)).toBe(9);
    expect(ev('=$A2', sheet)).toBe(4);
    expect(ev('=a1+b1', sheet)).toBe(3);
  });
  it('resolves ranges including reversed corners', () => {
    expect(ev('=SUM(A1:C3)', sheet)).toBe(45);
    expect(ev('=SUM(C3:A1)', sheet)).toBe(45);
    expect(ev('=SUM($A$1:$A$3)', sheet)).toBe(12);
    expect(ev('=SUM(A1:B2, C3)', sheet)).toBe(21);
    expect(ev('=ROWS(A1:C3)', sheet)).toBe(3);
  });
  it('coerces empty cells', () => {
    expect(ev('=Z9+1')).toBe(1);
    expect(ev('=Z9&"x"')).toBe('x');
    expect(ev('=Z9*5')).toBe(0);
    expect(ev('=Z9=0')).toBe(true);
    expect(ev('=Z9=""')).toBe(true);
    expect(ev('=ISBLANK(Z9)')).toBe(true);
  });
  it('uses getFormula before the raw value', () => {
    const p = {
      getRawCellValue: () => 'ignored',
      getFormula: (r: number, c: number) => (r === 0 && c === 0 ? '=1+1' : undefined),
    };
    expect(engine.evaluate('=A1*10', p)).toBe(20);
  });
  it('multiplies array operands element-wise', () => {
    expect(ev('=SUMPRODUCT(A1:A3*B1:B3)', sheet)).toBe(1 * 2 + 4 * 5 + 7 * 8);
    expect(ev('=SUMPRODUCT((A1:A3>1)*C1:C3)', sheet)).toBe(15);
    expect(ev('=SUMPRODUCT(--(A1:A3>1))', sheet)).toBe(2);
    expect(ev('=SUM(A1:A3*2)', sheet)).toBe(24);
  });
});

describe('coercion and error propagation', () => {
  it('coerces booleans and numeric text in arithmetic', () => {
    expect(ev('=TRUE+1')).toBe(2);
    expect(ev('="5"+1')).toBe(6);
    expect(ev('="abc"+1')).toBe('#VALUE!');
    expect(ev('=1&2')).toBe('12');
    expect(ev('="a"&TRUE')).toBe('aTRUE');
    expect(ev('=0.1+0.2&""')).toBe('0.3');
  });
  it('produces the standard error codes', () => {
    expect(ev('=1/0')).toBe('#DIV/0!');
    expect(ev('=0/0')).toBe('#DIV/0!');
    expect(ev('="x"*2')).toBe('#VALUE!');
    expect(ev('=NA()')).toBe('#N/A');
    expect(ev('=SQRT(-1)')).toBe('#NUM!');
    expect(ev('=0^0')).toBe('#NUM!');
    expect(ev('=0^-1')).toBe('#DIV/0!');
    expect(ev('=10^400')).toBe('#NUM!');
    expect(ev('=A1:Z', empty)).toBe('#REF!');
  });
  it('propagates errors through operators and functions', () => {
    expect(ev('=1+(1/0)')).toBe('#DIV/0!');
    expect(ev('=SUM(1,1/0)')).toBe('#DIV/0!');
    expect(ev('=-NA()')).toBe('#N/A');
    expect(ev('=NA()&"x"')).toBe('#N/A');
    expect(ev('=ABS(NA())')).toBe('#N/A');
    expect(ev('=SUM(A1:A2)', grid([[1], ['x']]))).toBe(1);
    expect(ev('=SUM(A1:A2)', grid([[1], [new FormulaError('#REF!')]]))).toBe('#REF!');
  });
  it('lets tolerant functions see errors', () => {
    const g = grid([[1], [new FormulaError('#N/A')], [3]]);
    expect(ev('=COUNT(A1:A3)', g)).toBe(2);
    expect(ev('=COUNTA(A1:A3)', g)).toBe(3);
    expect(ev('=ISERROR(A2)', g)).toBe(true);
    expect(ev('=ISERROR(A1)', g)).toBe(false);
    expect(ev('=ISNA(A2)', g)).toBe(true);
    expect(ev('=ISERR(A2)', g)).toBe(false);
    expect(ev('=ISERR(1/0)')).toBe(true);
    expect(ev('=SUMIF(A1:A3,">1")', g)).toBe(3);
  });
  it('reports error type numbers', () => {
    expect(ev('=ERROR.TYPE(1/0)')).toBe(2);
    expect(ev('=ERROR.TYPE(NA())')).toBe(7);
    expect(ev('=ERROR.TYPE(SQRT(-1))')).toBe(6);
    expect(ev('=ERROR.TYPE(1)')).toBe('#N/A');
    expect(ev('=TYPE(1)')).toBe(1);
    expect(ev('=TYPE("a")')).toBe(2);
    expect(ev('=TYPE(TRUE)')).toBe(4);
    expect(ev('=TYPE(NA())')).toBe(16);
    expect(ev('=TYPE({1,2})')).toBe(64);
  });
  it('validates argument counts', () => {
    expect(ev('=ABS()')).toBe('#VALUE!');
    expect(ev('=ABS(1,2)')).toBe('#VALUE!');
    expect(ev('=PI(1)')).toBe('#VALUE!');
  });
});

describe('lazy evaluation', () => {
  it('IF only evaluates the chosen branch', () => {
    let reads = 0;
    const p = { getRawCellValue: () => { reads++; return 1; } };
    expect(engine.evaluate('=IF(TRUE, 1, A1+B1+C1)', p)).toBe(1);
    expect(reads).toBe(0);
    expect(engine.evaluate('=IF(FALSE, A1+B1, 7)', p)).toBe(7);
    expect(reads).toBe(0);
  });
  it('shields a failing branch', () => {
    expect(ev('=IF(TRUE,1,1/0)')).toBe(1);
    expect(ev('=IF(FALSE,1/0,2)')).toBe(2);
    expect(ev('=IF(1/0,1,2)')).toBe('#DIV/0!');
    expect(ev('=IFERROR(1,1/0)')).toBe(1);
    expect(ev('=IFERROR(1/0,"bad")')).toBe('bad');
    expect(ev('=IFNA(NA(),"na")')).toBe('na');
    expect(ev('=IFNA(1/0,"na")')).toBe('#DIV/0!');
    expect(ev('=IFS(FALSE,1,TRUE,2,1/0,3)')).toBe(2);
    expect(ev('=IFS(FALSE,1)')).toBe('#N/A');
    expect(ev('=SWITCH(2,1,"a",2,"b",1/0)')).toBe('b');
    expect(ev('=SWITCH(9,1,"a","dflt")')).toBe('dflt');
    expect(ev('=SWITCH(9,1,"a")')).toBe('#N/A');
    expect(ev('=SWITCH("X","x","hit")')).toBe('hit');
    expect(ev('=CHOOSE(2,1/0,"two",1/0)')).toBe('two');
    expect(ev('=CHOOSE(5,1,2)')).toBe('#VALUE!');
  });
  it('IF treats text and numbers as logical values', () => {
    expect(ev('=IF(1,"y","n")')).toBe('y');
    expect(ev('=IF(0,"y","n")')).toBe('n');
    expect(ev('=IF("TRUE","y","n")')).toBe('y');
    expect(ev('=IF("abc","y","n")')).toBe('#VALUE!');
    expect(ev('=IF(FALSE,1)')).toBe(false);
  });
  it('registered functions override lazy builtins', () => {
    const e = new FormulaEngine();
    e.registerFunction('IF', ([a, b]) => `custom:${String(a)}:${String(b)}`);
    expect(e.evaluate('=IF(1,2,3)', empty)).toBe('custom:1:2');
  });
  it('registerFunction works for new functions', () => {
    const e = new FormulaEngine();
    e.registerFunction('double', ([x]) => Number(x) * 2);
    expect(e.evaluate('=DOUBLE(21)', empty)).toBe(42);
    expect(e.getRegisteredFunctions()).toContain('DOUBLE');
    expect(isFormulaError(e.evaluate('=DOUBLE(1/0)', empty))).toBe(true);
  });
});

describe('cycles, memoisation and dependencies', () => {
  it('detects direct and indirect cycles', () => {
    const rows: unknown[][] = [['=B1', '=C1', '=A1']];
    const p = grid(rows);
    const r = engine.evaluate('=A1', p, { row: 1, col: 0 });
    expect(isFormulaError(r) && r.code).toBe('#CIRC!');
    const self = engine.evaluate('=A1+1', grid([['=A1+1']]), { row: 0, col: 0 });
    expect(isFormulaError(self) && self.code).toBe('#CIRC!');
  });
  it('lets IFERROR hide a cycle and keeps cycle detection stable', () => {
    const p = grid([['=B1', '=A1']]);
    expect(engine.evaluate('=IFERROR(A1,"loop")', p)).toBe('loop');
  });
  it('evaluates a 1000 deep chain', () => {
    const N = 1000;
    const p = { getRawCellValue: (r: number) => (r === 0 ? 1 : r < N ? `=A${r}+1` : undefined) };
    expect(engine.evaluate(`=A${N}`, p, { row: N, col: 3 })).toBe(N);
  });
  it('evaluates a heavy diamond fan out in linear time', () => {
    const p = { getRawCellValue: (r: number) => (r === 0 ? 1 : r < 70 ? `=A${r}+A${r}` : undefined) };
    const t0 = performance.now();
    expect(engine.evaluate('=A69', p)).toBe(2 ** 68);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
  it('memoises within a pass and honours invalidate', () => {
    const e = new FormulaEngine();
    let reads = 0;
    let base = 1;
    const p = {
      getRawCellValue: (r: number, c: number) => {
        reads++;
        return c === 0 ? base : '=A1*2';
      },
    };
    e.beginPass();
    expect(e.evaluate('=B1+B1', p)).toBe(4);
    const after = reads;
    expect(e.evaluate('=B1', p)).toBe(2);
    expect(reads).toBe(after + 1);
    base = 5;
    expect(e.evaluate('=B1', p)).toBe(2);
    e.invalidate();
    expect(e.evaluate('=B1', p)).toBe(10);
    e.endPass();
    base = 6;
    expect(e.evaluate('=B1', p)).toBe(12);
  });
  it('is correct without any pass when data changes between calls', () => {
    const e = new FormulaEngine();
    let base = 1;
    const p = { getRawCellValue: (_r: number, c: number) => (c === 0 ? base : '=A1+1') };
    expect(e.evaluate('=B1', p)).toBe(2);
    base = 9;
    expect(e.evaluate('=B1', p)).toBe(10);
  });
  it('tracks dependencies and affected cells', () => {
    const e = new FormulaEngine();
    e.updateDependencies(0, 1, '=A1*2');
    e.updateDependencies(0, 2, '=B1+SUM(A1:A2)');
    expect(e.extractDependencies('=SUM(A1:B2)+{1,2}+C3%').sort()).toEqual(['0:0', '0:1', '1:0', '1:1', '2:2']);
    expect(e.getAffectedCells(0, 0)).toEqual([
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ]);
    e.updateDependencies(0, 2, undefined);
    expect(e.getAffectedCells(0, 0)).toEqual([{ row: 0, col: 1 }]);
  });
});

describe('math functions', () => {
  it('sums and aggregates with Excel text rules', () => {
    expect(ev('=SUM(1,"2",TRUE)')).toBe(4);
    expect(ev('=SUM("abc")')).toBe('#VALUE!');
    expect(ev('=SUM(A1:A3)', grid([[1], ['2'], [true]]))).toBe(1);
    expect(ev('=SUM(A1)', grid([['text']]))).toBe(0);
    expect(ev('=PRODUCT(2,3,4)')).toBe(24);
    expect(ev('=PRODUCT(A1:A2)', grid([[]]))).toBe(0);
    expect(ev('=SUMSQ(3,4)')).toBe(25);
    expect(ev('=SUMPRODUCT({1,2,3},{4,5,6})')).toBe(32);
    expect(ev('=SUMPRODUCT({1,2},{1,2,3})')).toBe('#VALUE!');
  });
  it('rounds like Excel', () => {
    expect(ev('=ROUND(2.5,0)')).toBe(3);
    expect(ev('=ROUND(-2.5,0)')).toBe(-3);
    expect(ev('=ROUND(2.675,2)')).toBe(2.68);
    expect(ev('=ROUND(1234.567,-2)')).toBe(1200);
    expect(ev('=ROUND(1.005,2)')).toBe(1.01);
    expect(ev('=ROUNDUP(3.141,2)')).toBe(3.15);
    expect(ev('=ROUNDUP(-3.141,2)')).toBe(-3.15);
    expect(ev('=ROUNDDOWN(3.999,2)')).toBe(3.99);
    expect(ev('=ROUNDDOWN(-3.999,0)')).toBe(-3);
    expect(ev('=ROUNDUP(0.1*3,1)')).toBe(0.3);
    expect(ev('=TRUNC(-8.9)')).toBe(-8);
    expect(ev('=TRUNC(3.14159,3)')).toBe(3.141);
    expect(ev('=INT(-1.5)')).toBe(-2);
    expect(ev('=INT(8.9)')).toBe(8);
  });
  it('handles MROUND, CEILING, FLOOR', () => {
    expect(ev('=MROUND(10,3)')).toBe(9);
    expect(ev('=MROUND(11,3)')).toBe(12);
    expect(ev('=MROUND(-10,-3)')).toBe(-9);
    expect(ev('=MROUND(5,-2)')).toBe('#NUM!');
    expect(ev('=CEILING(2.5,1)')).toBe(3);
    expect(ev('=CEILING(4.42,0.05)')).toBe(4.45);
    expect(ev('=CEILING(-2.5,2)')).toBe(-2);
    expect(ev('=CEILING(-2.5,-2)')).toBe(-4);
    expect(ev('=CEILING(2.5,-2)')).toBe('#NUM!');
    expect(ev('=CEIL(2.1)')).toBe(3);
    expect(ev('=FLOOR(2.5,1)')).toBe(2);
    expect(ev('=FLOOR(-2.5,2)')).toBe(-4);
    expect(ev('=FLOOR(3.7,0.5)')).toBe(3.5);
    expect(ev('=FLOOR(1,0)')).toBe('#DIV/0!');
  });
  it('handles MOD, POWER, roots and logs', () => {
    expect(ev('=MOD(10,3)')).toBe(1);
    expect(ev('=MOD(-10,3)')).toBe(2);
    expect(ev('=MOD(10,-3)')).toBe(-2);
    expect(ev('=MOD(5,0)')).toBe('#DIV/0!');
    expect(ev('=POWER(2,10)')).toBe(1024);
    expect(ev('=POWER(0,0)')).toBe('#NUM!');
    expect(ev('=SQRT(16)')).toBe(4);
    expect(ev('=SQRTPI(1)')).toBeCloseTo(Math.sqrt(Math.PI), 10);
    expect(ev('=EXP(0)')).toBe(1);
    expect(ev('=LN(1)')).toBe(0);
    expect(ev('=LN(0)')).toBe('#NUM!');
    expect(ev('=LOG(100)')).toBe(2);
    expect(ev('=LOG(8,2)')).toBeCloseTo(3, 10);
    expect(ev('=LOG(8,1)')).toBe('#DIV/0!');
    expect(ev('=LOG10(1000)')).toBeCloseTo(3, 10);
    expect(ev('=PI()')).toBe(Math.PI);
    expect(ev('=SIGN(-4)')).toBe(-1);
    expect(ev('=SIGN(0)')).toBe(0);
    expect(ev('=ABS(-3.5)')).toBe(3.5);
  });
  it('handles number theory', () => {
    expect(ev('=GCD(12,18)')).toBe(6);
    expect(ev('=GCD(12,18,8)')).toBe(2);
    expect(ev('=GCD(5,0)')).toBe(5);
    expect(ev('=GCD(-1,2)')).toBe('#NUM!');
    expect(ev('=LCM(4,6)')).toBe(12);
    expect(ev('=LCM(2,3,4)')).toBe(12);
    expect(ev('=FACT(5)')).toBe(120);
    expect(ev('=FACT(0)')).toBe(1);
    expect(ev('=FACT(-1)')).toBe('#NUM!');
    expect(ev('=FACTDOUBLE(7)')).toBe(105);
    expect(ev('=COMBIN(5,2)')).toBe(10);
    expect(ev('=COMBIN(2,5)')).toBe('#NUM!');
    expect(ev('=PERMUT(5,2)')).toBe(20);
    expect(ev('=QUOTIENT(7,2)')).toBe(3);
    expect(ev('=QUOTIENT(-7,2)')).toBe(-3);
    expect(ev('=QUOTIENT(1,0)')).toBe('#DIV/0!');
    expect(ev('=EVEN(3)')).toBe(4);
    expect(ev('=EVEN(-1)')).toBe(-2);
    expect(ev('=EVEN(2)')).toBe(2);
    expect(ev('=ODD(2)')).toBe(3);
    expect(ev('=ODD(-2)')).toBe(-3);
    expect(ev('=ODD(0)')).toBe(1);
  });
  it('handles trigonometry', () => {
    expect(ev('=SIN(0)')).toBe(0);
    expect(ev('=COS(0)')).toBe(1);
    expect(ev('=TAN(0)')).toBe(0);
    expect(ev('=ASIN(1)')).toBeCloseTo(Math.PI / 2, 10);
    expect(ev('=ACOS(1)')).toBe(0);
    expect(ev('=ASIN(2)')).toBe('#NUM!');
    expect(ev('=ATAN(1)')).toBeCloseTo(Math.PI / 4, 10);
    expect(ev('=ATAN2(1,1)')).toBeCloseTo(Math.PI / 4, 10);
    expect(ev('=ATAN2(-1,0)')).toBeCloseTo(Math.PI, 10);
    expect(ev('=ATAN2(0,0)')).toBe('#DIV/0!');
    expect(ev('=SINH(0)')).toBe(0);
    expect(ev('=COSH(0)')).toBe(1);
    expect(ev('=TANH(0)')).toBe(0);
    expect(ev('=ASINH(0)')).toBe(0);
    expect(ev('=ACOSH(1)')).toBe(0);
    expect(ev('=ATANH(0)')).toBe(0);
    expect(ev('=DEGREES(PI())')).toBeCloseTo(180, 10);
    expect(ev('=RADIANS(180)')).toBeCloseTo(Math.PI, 10);
  });
  it('handles random numbers', () => {
    const r = ev('=RAND()') as number;
    expect(r).toBeGreaterThanOrEqual(0);
    expect(r).toBeLessThan(1);
    for (let i = 0; i < 30; i++) {
      const v = ev('=RANDBETWEEN(3,5)') as number;
      expect(v >= 3 && v <= 5 && Number.isInteger(v)).toBe(true);
    }
    expect(ev('=RANDBETWEEN(5,3)')).toBe('#NUM!');
  });
});

describe('criteria functions', () => {
  const sheet = grid([
    ['apple', 5, 'red'],
    ['Apricot', 10, 'red'],
    ['banana', 15, 'yellow'],
    ['cherry', 20, 'red'],
    ['', 25, 'green'],
  ]);
  it('COUNTIF with operators', () => {
    expect(ev('=COUNTIF(B1:B5,">=10")', sheet)).toBe(4);
    expect(ev('=COUNTIF(B1:B5,"<10")', sheet)).toBe(1);
    expect(ev('=COUNTIF(B1:B5,"<>10")', sheet)).toBe(4);
    expect(ev('=COUNTIF(B1:B5,15)', sheet)).toBe(1);
    expect(ev('=COUNTIF(B1:B5,"=15")', sheet)).toBe(1);
    expect(ev('=COUNTIF(B1:B5,">"&B2)', sheet)).toBe(3);
  });
  it('COUNTIF with text and wildcards', () => {
    expect(ev('=COUNTIF(A1:A5,"apple")', sheet)).toBe(1);
    expect(ev('=COUNTIF(A1:A5,"APPLE")', sheet)).toBe(1);
    expect(ev('=COUNTIF(A1:A5,"ap*")', sheet)).toBe(2);
    expect(ev('=COUNTIF(A1:A5,"*an*")', sheet)).toBe(1);
    expect(ev('=COUNTIF(A1:A5,"?herry")', sheet)).toBe(1);
    expect(ev('=COUNTIF(A1:A5,"??????")', sheet)).toBe(2);
    expect(ev('=COUNTIF(A1:A5,"<>apple")', sheet)).toBe(4);
    expect(ev('=COUNTIF(A1:A5,"<>a*")', sheet)).toBe(3);
    expect(ev('=COUNTIF(A1:A5,"")', sheet)).toBe(1);
    expect(ev('=COUNTIF(A1:A5,"<>")', sheet)).toBe(4);
    expect(ev('=COUNTIF(A1:A3,"~*")', grid([['*'], ['a'], ['b']]))).toBe(1);
  });
  it('SUMIF and AVERAGEIF', () => {
    expect(ev('=SUMIF(C1:C5,"red",B1:B5)', sheet)).toBe(35);
    expect(ev('=SUMIF(B1:B5,">=15")', sheet)).toBe(60);
    expect(ev('=SUMIF(A1:A5,"a*",B1:B5)', sheet)).toBe(15);
    expect(ev('=AVERAGEIF(C1:C5,"red",B1:B5)', sheet)).toBeCloseTo(35 / 3, 10);
    expect(ev('=AVERAGEIF(C1:C5,"blue",B1:B5)', sheet)).toBe('#DIV/0!');
    expect(ev('=AVERAGEIF(B1:B5,">10")', sheet)).toBe(20);
  });
  it('multi criteria functions', () => {
    expect(ev('=COUNTIFS(C1:C5,"red",B1:B5,">5")', sheet)).toBe(2);
    expect(ev('=SUMIFS(B1:B5,C1:C5,"red",B1:B5,"<20")', sheet)).toBe(15);
    expect(ev('=AVERAGEIFS(B1:B5,C1:C5,"red")', sheet)).toBeCloseTo(35 / 3, 10);
    expect(ev('=MINIFS(B1:B5,C1:C5,"red")', sheet)).toBe(5);
    expect(ev('=MAXIFS(B1:B5,C1:C5,"red")', sheet)).toBe(20);
    expect(ev('=MAXIFS(B1:B5,C1:C5,"none")', sheet)).toBe(0);
    expect(ev('=SUMIFS(B1:B5,C1:C4,"red")', sheet)).toBe('#VALUE!');
    expect(ev('=COUNTIFS(A1:A5,"a*",C1:C5,"red")', sheet)).toBe(2);
  });
  it('matches booleans and dates', () => {
    expect(ev('=COUNTIF(A1:A3,TRUE)', grid([[true], [false], [true]]))).toBe(2);
    expect(ev('=COUNTIF(A1:A3,">2024-01-01")', grid([[45000], [45500], [46000]]))).toBe(2);
  });
});

describe('statistical functions', () => {
  const data = grid([[2], [4], [4], [4], [5], [5], [7], [9]]);
  it('computes central tendency', () => {
    expect(ev('=AVERAGE(A1:A8)', data)).toBe(5);
    expect(ev('=AVERAGE(1,"3")')).toBe(2);
    expect(ev('=AVERAGE(A1:A2)', grid([['x'], ['y']]))).toBe('#DIV/0!');
    expect(ev('=AVERAGEA(A1:A3)', grid([[2], ['x'], [true]]))).toBe(1);
    expect(ev('=AVG(1,2,3)')).toBe(2);
    expect(ev('=MEDIAN(A1:A8)', data)).toBe(4.5);
    expect(ev('=MEDIAN(3,1,2)')).toBe(2);
    expect(ev('=MEDIAN(A1:A2)', grid([[], []]))).toBe('#NUM!');
    expect(ev('=MODE(A1:A8)', data)).toBe(4);
    expect(ev('=MODE.SNGL(1,2,2,3,3)')).toBe(2);
    expect(ev('=MODE(1,2,3)')).toBe('#N/A');
    expect(ev('=GEOMEAN(2,8)')).toBeCloseTo(4, 10);
    expect(ev('=GEOMEAN(0,1)')).toBe('#NUM!');
    expect(ev('=HARMEAN(1,2,4)')).toBeCloseTo(12 / 7, 10);
  });
  it('computes counts and extremes', () => {
    const g = grid([[1, 'a', true, null, '']]);
    expect(ev('=COUNT(A1:E1)', g)).toBe(1);
    expect(ev('=COUNT(1,"2","x",TRUE)')).toBe(3);
    expect(ev('=COUNTA(A1:E1)', g)).toBe(3);
    expect(ev('=COUNTBLANK(A1:E1)', g)).toBe(2);
    expect(ev('=MIN(A1:A8)', data)).toBe(2);
    expect(ev('=MAX(A1:A8)', data)).toBe(9);
    expect(ev('=MIN(A1:A2)', grid([[]]))).toBe(0);
    expect(ev('=MAXA(1,TRUE,"x")')).toBe(1);
    expect(ev('=MINA(5,"x")')).toBe(0);
  });
  it('computes dispersion', () => {
    expect(ev('=STDEV.P(A1:A8)', data)).toBe(2);
    expect(ev('=STDEVP(A1:A8)', data)).toBe(2);
    expect(ev('=STDEV.S(A1:A8)', data)).toBeCloseTo(2.138089935, 8);
    expect(ev('=STDEV(A1:A8)', data)).toBeCloseTo(2.138089935, 8);
    expect(ev('=VAR.P(A1:A8)', data)).toBe(4);
    expect(ev('=VARP(A1:A8)', data)).toBe(4);
    expect(ev('=VAR.S(A1:A8)', data)).toBeCloseTo(32 / 7, 10);
    expect(ev('=VAR(A1:A8)', data)).toBeCloseTo(32 / 7, 10);
    expect(ev('=STDEV(5)')).toBe('#DIV/0!');
    expect(ev('=DEVSQ(A1:A8)', data)).toBe(32);
    expect(ev('=AVEDEV(1,2,3)')).toBeCloseTo(2 / 3, 10);
  });
  it('computes order statistics', () => {
    expect(ev('=LARGE(A1:A8,1)', data)).toBe(9);
    expect(ev('=LARGE(A1:A8,2)', data)).toBe(7);
    expect(ev('=SMALL(A1:A8,1)', data)).toBe(2);
    expect(ev('=SMALL(A1:A8,3)', data)).toBe(4);
    expect(ev('=LARGE(A1:A8,9)', data)).toBe('#NUM!');
    expect(ev('=RANK(7,A1:A8)', data)).toBe(2);
    expect(ev('=RANK(7,A1:A8,1)', data)).toBe(7);
    expect(ev('=RANK.EQ(4,A1:A8)', data)).toBe(5);
    expect(ev('=RANK(100,A1:A8)', data)).toBe('#N/A');
    expect(ev('=PERCENTILE(A1:A8,0.5)', data)).toBe(4.5);
    expect(ev('=PERCENTILE.INC(A1:A8,0)', data)).toBe(2);
    expect(ev('=PERCENTILE(A1:A8,1.5)', data)).toBe('#NUM!');
    expect(ev('=QUARTILE(A1:A8,1)', data)).toBe(4);
    expect(ev('=QUARTILE(A1:A8,3)', data)).toBe(5.5);
    expect(ev('=QUARTILE(A1:A8,5)', data)).toBe('#NUM!');
  });
  it('computes regression statistics', () => {
    const xy = grid([
      [1, 2],
      [2, 4],
      [3, 6.5],
      [4, 8],
    ]);
    const cols = '(B1:B4,A1:A4)';
    expect(ev(`=SLOPE${cols}`, xy)).toBeCloseTo(2.05, 10);
    expect(ev(`=INTERCEPT${cols}`, xy)).toBeCloseTo(-0.0, 1);
    expect(ev('=FORECAST(5,B1:B4,A1:A4)', xy)).toBeCloseTo(10.25 - 0.0, 1);
    expect(ev('=FORECAST.LINEAR(5,B1:B4,A1:A4)', xy)).toBeCloseTo(10.25, 1);
    expect(ev('=CORREL(A1:A4,B1:B4)', xy)).toBeGreaterThan(0.99);
    expect(ev('=RSQ(B1:B4,A1:A4)', xy)).toBeGreaterThan(0.98);
    expect(ev('=COVAR(A1:A4,B1:B4)', xy)).toBeCloseTo(2.5625 - 0.0, 1);
    expect(ev('=COVARIANCE.P(A1:A4,B1:B4)', xy)).toBeCloseTo(ev('=COVAR(A1:A4,B1:B4)', xy) as number, 12);
    expect(ev('=COVARIANCE.S(A1:A4,B1:B4)', xy)).toBeCloseTo(((ev('=COVAR(A1:A4,B1:B4)', xy) as number) * 4) / 3, 10);
    expect(ev('=CORREL({1,2,3},{2,4,6})')).toBeCloseTo(1, 10);
    expect(ev('=CORREL({1,2,3},{1,2})')).toBe('#N/A');
    expect(ev('=SLOPE({1,2,3},{2,4,6})')).toBeCloseTo(0.5, 10);
  });
});

describe('logical functions', () => {
  it('AND OR NOT XOR', () => {
    expect(ev('=AND(TRUE,1,"TRUE")')).toBe(true);
    expect(ev('=AND(TRUE,0)')).toBe(false);
    expect(ev('=OR(FALSE,0,1)')).toBe(true);
    expect(ev('=OR(FALSE,0)')).toBe(false);
    expect(ev('=NOT(TRUE)')).toBe(false);
    expect(ev('=NOT(0)')).toBe(true);
    expect(ev('=XOR(TRUE,TRUE,TRUE)')).toBe(true);
    expect(ev('=XOR(TRUE,TRUE)')).toBe(false);
    expect(ev('=AND(A1:A3)', grid([[true], ['x'], [1]]))).toBe(true);
    expect(ev('=AND(A1:A2)', grid([['x'], ['y']]))).toBe('#VALUE!');
    expect(ev('=AND("abc")')).toBe('#VALUE!');
    expect(ev('=AND(TRUE,NA())')).toBe('#N/A');
  });
  it('TRUE and FALSE functions', () => {
    expect(BUILTIN_FORMULA_FUNCTIONS.TRUE([])).toBe(true);
    expect(BUILTIN_FORMULA_FUNCTIONS.FALSE([])).toBe(false);
  });
  it('information functions', () => {
    expect(ev('=ISNUMBER(1)')).toBe(true);
    expect(ev('=ISNUMBER("1")')).toBe(false);
    expect(ev('=ISTEXT("a")')).toBe(true);
    expect(ev('=ISTEXT(1)')).toBe(false);
    expect(ev('=ISNONTEXT(1)')).toBe(true);
    expect(ev('=ISLOGICAL(TRUE)')).toBe(true);
    expect(ev('=ISLOGICAL(1)')).toBe(false);
    expect(ev('=ISBLANK(A1)', grid([[null]]))).toBe(true);
    expect(ev('=ISBLANK(A1)', grid([[0]]))).toBe(false);
    expect(ev('=ISEVEN(4)')).toBe(true);
    expect(ev('=ISEVEN(3)')).toBe(false);
    expect(ev('=ISODD(3)')).toBe(true);
    expect(ev('=ISODD(-3)')).toBe(true);
    expect(ev('=ISNA(NA())')).toBe(true);
    expect(ev('=ISERROR("x")')).toBe(false);
    expect(ev('=N(5)')).toBe(5);
    expect(ev('=N(TRUE)')).toBe(1);
    expect(ev('=N("x")')).toBe(0);
    expect(ev('=T("x")')).toBe('x');
    expect(ev('=T(5)')).toBe('');
  });
});

describe('text functions', () => {
  it('slices text', () => {
    expect(ev('=LEFT("Hello",2)')).toBe('He');
    expect(ev('=LEFT("Hello")')).toBe('H');
    expect(ev('=RIGHT("Hello",3)')).toBe('llo');
    expect(ev('=RIGHT("Hello",0)')).toBe('');
    expect(ev('=RIGHT("Hi",10)')).toBe('Hi');
    expect(ev('=MID("Hello",2,3)')).toBe('ell');
    expect(ev('=MID("Hello",0,3)')).toBe('#VALUE!');
    expect(ev('=LEFT("x",-1)')).toBe('#VALUE!');
    expect(ev('=LEN("Hello")')).toBe(5);
    expect(ev('=LEN(12345)')).toBe(5);
  });
  it('changes case and cleans', () => {
    expect(ev('=UPPER("abc")')).toBe('ABC');
    expect(ev('=LOWER("ABC")')).toBe('abc');
    expect(ev('=PROPER("hello wORLD-foo bar")')).toBe('Hello World-Foo Bar');
    expect(ev('=TRIM("  a   b  ")')).toBe('a b');
    expect(ev('=CLEAN("a"&CHAR(7)&"b")')).toBe('ab');
  });
  it('searches and replaces', () => {
    expect(ev('=FIND("l","Hello")')).toBe(3);
    expect(ev('=FIND("l","Hello",4)')).toBe(4);
    expect(ev('=FIND("L","Hello")')).toBe('#VALUE!');
    expect(ev('=SEARCH("L","Hello")')).toBe(3);
    expect(ev('=SEARCH("h*o","say Hello")')).toBe(5);
    expect(ev('=SEARCH("z","Hello")')).toBe('#VALUE!');
    expect(ev('=SUBSTITUTE("a-b-c","-","+")')).toBe('a+b+c');
    expect(ev('=SUBSTITUTE("a-b-c","-","+",2)')).toBe('a-b+c');
    expect(ev('=SUBSTITUTE("a-b-c","-","+",5)')).toBe('a-b-c');
    expect(ev('=REPLACE("abcdef",2,3,"XY")')).toBe('aXYef');
    expect(ev('=REPT("ab",3)')).toBe('ababab');
    expect(ev('=REPT("ab",-1)')).toBe('#VALUE!');
    expect(ev('=EXACT("a","a")')).toBe(true);
    expect(ev('=EXACT("a","A")')).toBe(false);
  });
  it('joins text', () => {
    expect(ev('=CONCAT("a",1,TRUE)')).toBe('a1TRUE');
    expect(ev('=CONCATENATE("a","b")')).toBe('ab');
    expect(ev('=CONCAT(A1:B1)', grid([['x', 'y']]))).toBe('xy');
    expect(ev('=TEXTJOIN(", ",TRUE,"a","","b")')).toBe('a, b');
    expect(ev('=TEXTJOIN("-",FALSE,"a","","b")')).toBe('a--b');
    expect(ev('=TEXTJOIN("/",TRUE,A1:C1)', grid([['x', '', 'z']]))).toBe('x/z');
  });
  it('splits around delimiters', () => {
    expect(ev('=TEXTBEFORE("a-b-c","-")')).toBe('a');
    expect(ev('=TEXTBEFORE("a-b-c","-",2)')).toBe('a-b');
    expect(ev('=TEXTBEFORE("a-b-c","-",-1)')).toBe('a-b');
    expect(ev('=TEXTAFTER("a-b-c","-")')).toBe('b-c');
    expect(ev('=TEXTAFTER("a-b-c","-",-1)')).toBe('c');
    expect(ev('=TEXTAFTER("aXbxc","x",1,1)')).toBe('bxc');
    expect(ev('=TEXTBEFORE("abc","z")')).toBe('#N/A');
    expect(ev('=TEXTBEFORE("abc","z",1,0,0,"none")')).toBe('none');
    expect(ev('=TEXTAFTER("abc","z",1,0,1)')).toBe('');
    expect(ev('=TEXTBEFORE("abc","z",1,0,1)')).toBe('abc');
  });
  it('converts between text and numbers', () => {
    expect(ev('=VALUE("42")')).toBe(42);
    expect(ev('=VALUE("1,234.5")')).toBe(1234.5);
    expect(ev('=VALUE("50%")')).toBe(0.5);
    expect(ev('=VALUE("abc")')).toBe('#VALUE!');
    expect(ev('=VALUE("2024-01-01")')).toBe(45292);
    expect(ev('=NUMBERVALUE("1.234,5",",",".")')).toBe(1234.5);
    expect(ev('=NUMBERVALUE("5%")')).toBe(0.05);
    expect(ev('=NUMBERVALUE("x")')).toBe('#VALUE!');
    expect(ev('=CHAR(65)')).toBe('A');
    expect(ev('=CHAR(0)')).toBe('#VALUE!');
    expect(ev('=CODE("A")')).toBe(65);
    expect(ev('=UNICHAR(8364)')).toBe('€');
    expect(ev('=UNICODE("€")')).toBe(8364);
  });
  it('formats numbers with FIXED and DOLLAR', () => {
    expect(ev('=FIXED(1234.567,1)')).toBe('1,234.6');
    expect(ev('=FIXED(1234.567)')).toBe('1,234.57');
    expect(ev('=FIXED(1234.567,0,TRUE)')).toBe('1235');
    expect(ev('=FIXED(-0.5,0)')).toBe('-1');
    expect(ev('=DOLLAR(1234.567)')).toBe('$1,234.57');
    expect(ev('=DOLLAR(-1234.567,1)')).toBe('($1,234.6)');
  });
  it('formats with TEXT number codes', () => {
    expect(ev('=TEXT(1234.5,"#,##0.00")')).toBe('1,234.50');
    expect(ev('=TEXT(1234.5,"0")')).toBe('1235');
    expect(ev('=TEXT(0.5,"0.0")')).toBe('0.5');
    expect(ev('=TEXT(5,"000")')).toBe('005');
    expect(ev('=TEXT(0.256,"0.0%")')).toBe('25.6%');
    expect(ev('=TEXT(0.5,"0%")')).toBe('50%');
    expect(ev('=TEXT(1234567,"#,##0")')).toBe('1,234,567');
    expect(ev('=TEXT(1234567,"#,###,")')).toBe('1,235');
    expect(ev('=TEXT(0.5,"#.##")')).toBe('.5');
    expect(ev('=TEXT(5,"#.##")')).toBe('5.');
    expect(ev('=TEXT(-5,"0.00")')).toBe('-5.00');
    expect(ev('=TEXT(-5,"0.00;(0.00)")')).toBe('(5.00)');
    expect(ev('=TEXT(0,"0.00;-0.00;""zero""")')).toBe('zero');
    expect(ev('=TEXT(1234.5,"$#,##0.00")')).toBe('$1,234.50');
    expect(ev('=TEXT(5,"0 ""units""")')).toBe('5 units');
    expect(ev('=TEXT(1234567,"0.00E+00")')).toBe('1.23E+06');
    expect(ev('=TEXT(0.00012,"0.0E-00")')).toBe('1.2E-04');
    expect(ev('=TEXT(5551234567,"(000) 000-0000")')).toBe('(555) 123-4567');
    expect(ev('=TEXT("abc","@")')).toBe('abc');
    expect(ev('=TEXT("abc","[x]@")')).toBe('abc');
    expect(ev('=TEXT(12.3,"General")')).toBe('12.3');
    expect(ev('=TEXT("12.5","0.0")')).toBe('12.5');
  });
  it('formats with TEXT date codes', () => {
    expect(ev('=TEXT(45000,"yyyy-mm-dd")')).toBe('2023-03-15');
    expect(ev('=TEXT(DATE(2024,3,5),"dddd, mmmm d, yyyy")')).toBe('Tuesday, March 5, 2024');
    expect(ev('=TEXT(DATE(2024,3,5),"ddd d mmm yy")')).toBe('Tue 5 Mar 24');
    expect(ev('=TEXT(DATE(2024,3,5),"m/d/yyyy")')).toBe('3/5/2024');
    expect(ev('=TEXT(0.75,"h:mm AM/PM")')).toBe('6:00 PM');
    expect(ev('=TEXT(0.75,"hh:mm:ss")')).toBe('18:00:00');
    expect(ev('=TEXT(DATE(2024,3,5)+0.5,"yyyy-mm-dd hh:mm")')).toBe('2024-03-05 12:00');
    expect(ev('=TEXT(0.5,"h am/pm")')).toBe('12 pm');
    expect(ev('=TEXT("2024-12-25","d mmmm")')).toBe('25 December');
    expect(ev('=TEXT(1.5,"[h]:mm")')).toBe('36:00');
  });
});

describe('date and time functions', () => {
  it('uses Excel serial numbers', () => {
    expect(ev('=DATE(2024,1,1)')).toBe(45292);
    expect(ev('=DATE(1900,1,1)')).toBe(1);
    expect(ev('=DATE(1900,3,1)')).toBe(61);
    expect(ev('=DATE(1900,2,29)')).toBe(60);
    expect(ev('=DATE(1970,1,1)')).toBe(25569);
    expect(ev('=DATE(2024,14,1)')).toBe(ev('=DATE(2025,2,1)'));
    expect(ev('=DATE(2024,1,0)')).toBe(ev('=DATE(2023,12,31)'));
    expect(ev('=DATE(24,1,1)')).toBe(ev('=DATE(1924,1,1)'));
    expect(ev('=DATE(2024,2,30)')).toBe(ev('=DATE(2024,3,1)'));
  });
  it('extracts parts from serials, ISO strings and Date objects', () => {
    expect(ev('=YEAR(45292)')).toBe(2024);
    expect(ev('=MONTH(45292)')).toBe(1);
    expect(ev('=DAY(45322)')).toBe(31);
    expect(ev('=YEAR("2024-06-15")')).toBe(2024);
    expect(ev('=MONTH("2024-06-15")')).toBe(6);
    expect(ev('=DAY("2024-06-15T10:30:00")')).toBe(15);
    expect(ev('=YEAR(A1)', grid([[new Date(Date.UTC(2020, 4, 17))]]))).toBe(2020);
    expect(ev('=DAY(A1)', grid([[new Date(Date.UTC(2020, 4, 17))]]))).toBe(17);
    expect(ev('=YEAR("garbage")')).toBe('#VALUE!');
    expect(ev('=YEAR(60)')).toBe(1900);
    expect(ev('=MONTH(60)')).toBe(2);
    expect(ev('=DAY(60)')).toBe(29);
  });
  it('handles times', () => {
    expect(ev('=TIME(12,0,0)')).toBe(0.5);
    expect(ev('=TIME(25,0,0)')).toBeCloseTo(1 / 24, 12);
    expect(ev('=HOUR(0.75)')).toBe(18);
    expect(ev('=MINUTE(TIME(10,45,30))')).toBe(45);
    expect(ev('=SECOND(TIME(10,45,30))')).toBe(30);
    expect(ev('=HOUR("2024-01-01 08:15:00")')).toBe(8);
    expect(ev('=TIMEVALUE("6:00 PM")')).toBe(0.75);
    expect(ev('=TIMEVALUE("12:30")')).toBeCloseTo(0.5208333, 6);
  });
  it('returns today and now as serials', () => {
    const today = ev('=TODAY()') as number;
    const now = ev('=NOW()') as number;
    expect(Number.isInteger(today)).toBe(true);
    expect(today).toBeGreaterThan(45000);
    expect(Math.floor(now)).toBeGreaterThanOrEqual(today);
    expect(now - today).toBeLessThan(2);
  });
  it('computes weekdays and week numbers', () => {
    expect(ev('=WEEKDAY(DATE(2024,1,15))')).toBe(2);
    expect(ev('=WEEKDAY(DATE(2024,1,14))')).toBe(1);
    expect(ev('=WEEKDAY(DATE(2024,1,14),2)')).toBe(7);
    expect(ev('=WEEKDAY(DATE(2024,1,15),2)')).toBe(1);
    expect(ev('=WEEKDAY(DATE(2024,1,15),3)')).toBe(0);
    expect(ev('=WEEKDAY(DATE(2024,1,15),11)')).toBe(1);
    expect(ev('=WEEKDAY(DATE(2024,1,15),17)')).toBe(2);
    expect(ev('=WEEKDAY(DATE(2024,1,15),9)')).toBe('#NUM!');
    expect(ev('=WEEKDAY(1)')).toBe(1);
    expect(ev('=WEEKNUM(DATE(2024,1,1))')).toBe(1);
    expect(ev('=WEEKNUM(DATE(2024,1,7))')).toBe(2);
    expect(ev('=WEEKNUM(DATE(2024,12,31))')).toBe(53);
    expect(ev('=WEEKNUM(DATE(2024,1,7),2)')).toBe(1);
    expect(ev('=WEEKNUM(DATE(2021,1,3),21)')).toBe(53);
    expect(ev('=ISOWEEKNUM(DATE(2021,1,3))')).toBe(53);
    expect(ev('=ISOWEEKNUM(DATE(2024,1,1))')).toBe(1);
    expect(ev('=ISOWEEKNUM(DATE(2024,12,30))')).toBe(1);
    expect(ev('=ISOWEEKNUM(DATE(2020,12,31))')).toBe(53);
  });
  it('shifts months', () => {
    expect(ev('=EDATE(DATE(2024,1,31),1)')).toBe(ev('=DATE(2024,2,29)'));
    expect(ev('=EDATE(DATE(2024,3,15),-3)')).toBe(ev('=DATE(2023,12,15)'));
    expect(ev('=EDATE("2024-01-15",12)')).toBe(ev('=DATE(2025,1,15)'));
    expect(ev('=EOMONTH(DATE(2024,2,10),0)')).toBe(ev('=DATE(2024,2,29)'));
    expect(ev('=EOMONTH(DATE(2024,1,31),1)')).toBe(ev('=DATE(2024,2,29)'));
    expect(ev('=EOMONTH(DATE(2024,11,5),3)')).toBe(ev('=DATE(2025,2,28)'));
  });
  it('computes differences', () => {
    const a = 'DATE(2020,1,15)';
    const b = 'DATE(2024,3,10)';
    expect(ev(`=DATEDIF(${a},${b},"Y")`)).toBe(4);
    expect(ev(`=DATEDIF(${a},${b},"M")`)).toBe(49);
    expect(ev(`=DATEDIF(${a},${b},"D")`)).toBe(1516);
    expect(ev(`=DATEDIF(${a},${b},"YM")`)).toBe(1);
    expect(ev(`=DATEDIF(${a},${b},"MD")`)).toBe(24);
    expect(ev(`=DATEDIF(${a},${b},"YD")`)).toBe(55);
    expect(ev(`=DATEDIF(${b},${a},"D")`)).toBe('#NUM!');
    expect(ev(`=DATEDIF(${a},${b},"Q")`)).toBe('#NUM!');
    expect(ev('=DATEDIF("2024-01-01","2024-01-31")')).toBe(30);
    expect(ev('=DAYS(DATE(2024,3,1),DATE(2024,2,1))')).toBe(29);
    expect(ev('=DAYS("2024-01-10","2024-01-01")')).toBe(9);
    expect(ev('=DAYS360(DATE(2024,1,1),DATE(2024,12,31))')).toBe(360);
    expect(ev('=DAYS360(DATE(2024,1,31),DATE(2024,3,31))')).toBe(60);
    expect(ev('=DAYS360(DATE(2024,1,1),DATE(2024,3,31),TRUE)')).toBe(89);
    expect(ev('=DAYS360(DATE(2024,3,1),DATE(2024,1,1))')).toBe(-60);
  });
  it('computes year fractions', () => {
    expect(ev('=YEARFRAC(DATE(2024,1,1),DATE(2024,7,1))')).toBe(0.5);
    expect(ev('=YEARFRAC(DATE(2024,1,1),DATE(2024,7,1),2)')).toBeCloseTo(182 / 360, 10);
    expect(ev('=YEARFRAC(DATE(2023,1,1),DATE(2023,7,1),3)')).toBeCloseTo(181 / 365, 10);
    expect(ev('=YEARFRAC(DATE(2023,1,1),DATE(2024,1,1),1)')).toBeCloseTo(1, 10);
    expect(ev('=YEARFRAC(DATE(2024,1,1),DATE(2024,12,31),1)')).toBeCloseTo(365 / 366, 10);
    expect(ev('=YEARFRAC(DATE(2024,7,1),DATE(2024,1,1))')).toBe(0.5);
    expect(ev('=YEARFRAC(DATE(2024,1,1),DATE(2025,1,1),4)')).toBe(1);
    expect(ev('=YEARFRAC(DATE(2024,1,1),DATE(2025,1,1),7)')).toBe('#NUM!');
  });
  it('counts working days', () => {
    expect(ev('=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,31))')).toBe(23);
    expect(ev('=NETWORKDAYS(DATE(2024,1,1),DATE(2024,1,31),DATE(2024,1,1))')).toBe(22);
    expect(ev('=NETWORKDAYS(DATE(2024,1,31),DATE(2024,1,1))')).toBe(-23);
    expect(ev('=NETWORKDAYS(DATE(2024,1,6),DATE(2024,1,7))')).toBe(0);
    expect(ev('=WORKDAY(DATE(2024,1,5),1)')).toBe(ev('=DATE(2024,1,8)'));
    expect(ev('=WORKDAY(DATE(2024,1,5),5)')).toBe(ev('=DATE(2024,1,12)'));
    expect(ev('=WORKDAY(DATE(2024,1,8),-1)')).toBe(ev('=DATE(2024,1,5)'));
    expect(ev('=WORKDAY(DATE(2024,1,5),1,DATE(2024,1,8))')).toBe(ev('=DATE(2024,1,9)'));
    expect(ev('=NETWORKDAYS(A1,B1,C1:C2)', grid([[45292, 45322, 45293], [null, null, 45294]]))).toBe(21);
  });
  it('parses date text', () => {
    expect(ev('=DATEVALUE("2024-03-05")')).toBe(ev('=DATE(2024,3,5)'));
    expect(ev('=DATEVALUE("3/5/2024")')).toBe(ev('=DATE(2024,3,5)'));
    expect(ev('=DATEVALUE("Mar 5, 2024")')).toBe(ev('=DATE(2024,3,5)'));
    expect(ev('=DATEVALUE("5 March 2024")')).toBe(ev('=DATE(2024,3,5)'));
    expect(ev('=DATEVALUE("2024-02-30")')).toBe('#VALUE!');
    expect(ev('=DATEVALUE("Item 1")')).toBe('#VALUE!');
    expect(ev('=DATEVALUE(5)')).toBe('#VALUE!');
    expect(ev('="2024-01-02"-"2024-01-01"')).toBe(1);
  });
});

describe('lookup functions', () => {
  const table = grid([
    ['id', 'name', 'price'],
    [1, 'Ant', 10],
    [2, 'Bee', 20],
    [3, 'Cat', 30],
    [5, 'Eel', 50],
  ]);
  it('VLOOKUP exact and approximate', () => {
    expect(ev('=VLOOKUP(2,A2:C5,2,FALSE)', table)).toBe('Bee');
    expect(ev('=VLOOKUP(2,A2:C5,3,0)', table)).toBe(20);
    expect(ev('=VLOOKUP(4,A2:C5,2,FALSE)', table)).toBe('#N/A');
    expect(ev('=VLOOKUP(4,A2:C5,2,TRUE)', table)).toBe('Cat');
    expect(ev('=VLOOKUP(4,A2:C5,2)', table)).toBe('Cat');
    expect(ev('=VLOOKUP(0,A2:C5,2,TRUE)', table)).toBe('#N/A');
    expect(ev('=VLOOKUP(99,A2:C5,2,TRUE)', table)).toBe('Eel');
    expect(ev('=VLOOKUP(2,A2:C5,4,FALSE)', table)).toBe('#REF!');
    expect(ev('=VLOOKUP(2,A2:C5,0,FALSE)', table)).toBe('#VALUE!');
    expect(ev('=VLOOKUP("bee",B2:C5,2,FALSE)', table)).toBe(20);
    expect(ev('=VLOOKUP("C*",B2:C5,2,FALSE)', table)).toBe(30);
    expect(ev('=VLOOKUP("2",A2:C5,2,FALSE)', table)).toBe('#N/A');
  });
  it('HLOOKUP', () => {
    expect(ev('=HLOOKUP("name",A1:C5,2,FALSE)', table)).toBe('Ant');
    expect(ev('=HLOOKUP("price",A1:C5,5,FALSE)', table)).toBe(50);
    expect(ev('=HLOOKUP("zzz",A1:C5,2,FALSE)', table)).toBe('#N/A');
    expect(ev('=HLOOKUP("name",A1:C5,9,FALSE)', table)).toBe('#REF!');
  });
  it('MATCH', () => {
    expect(ev('=MATCH(3,A2:A5,0)', table)).toBe(3);
    expect(ev('=MATCH(4,A2:A5,1)', table)).toBe(3);
    expect(ev('=MATCH(4,A2:A5)', table)).toBe(3);
    expect(ev('=MATCH(4,A2:A5,0)', table)).toBe('#N/A');
    expect(ev('=MATCH("c*",B2:B5,0)', table)).toBe(3);
    expect(ev('=MATCH("eel",B2:B5,0)', table)).toBe(4);
    expect(ev('=MATCH(25,{50,40,30,20},-1)')).toBe(3);
    expect(ev('=MATCH(1,{1,2,2,3},1)')).toBe(1);
    expect(ev('=MATCH(2,{1,2,2,3},1)')).toBe(3);
  });
  it('INDEX', () => {
    expect(ev('=INDEX(A2:C5,2,3)', table)).toBe(20);
    expect(ev('=INDEX(A2:C5,4,2)', table)).toBe('Eel');
    expect(ev('=INDEX(B2:B5,3)', table)).toBe('Cat');
    expect(ev('=INDEX(A1:C1,2)', table)).toBe('name');
    expect(ev('=INDEX(A2:C5,9,1)', table)).toBe('#REF!');
    expect(ev('=SUM(INDEX(A2:C5,0,3))', table)).toBe(110);
    expect(ev('=SUM(INDEX(A2:C5,2,0))', table)).toBe(22);
    expect(ev('=INDEX(A2:C5,MATCH("Cat",B2:B5,0),3)', table)).toBe(30);
  });
  it('XLOOKUP and XMATCH', () => {
    expect(ev('=XLOOKUP(3,A2:A5,B2:B5)', table)).toBe('Cat');
    expect(ev('=XLOOKUP(4,A2:A5,B2:B5)', table)).toBe('#N/A');
    expect(ev('=XLOOKUP(4,A2:A5,B2:B5,"none")', table)).toBe('none');
    expect(ev('=XLOOKUP(4,A2:A5,B2:B5,,-1)', table)).toBe('Cat');
    expect(ev('=XLOOKUP(4,A2:A5,B2:B5,,1)', table)).toBe('Eel');
    expect(ev('=XLOOKUP("c*",B2:B5,A2:A5,,2)', table)).toBe(3);
    expect(ev('=XLOOKUP("c*",B2:B5,A2:A5)', table)).toBe('#N/A');
    expect(ev('=XLOOKUP(2,{1,2,2},{"a","b","c"},,0,-1)')).toBe('c');
    expect(ev('=XLOOKUP(2,A2:A5,A2:C5)', table)).toEqual([[2, 'Bee', 20]]);
    expect(ev('=XLOOKUP("price",A1:C1,A2:C5)', table)).toEqual([[10], [20], [30], [50]]);
    expect(ev('=XMATCH(3,A2:A5)', table)).toBe(3);
    expect(ev('=XMATCH(4,A2:A5,1)', table)).toBe(4);
    expect(ev('=XMATCH(2,{2,2,2},0,-1)')).toBe(3);
    expect(ev('=XMATCH(9,A2:A5)', table)).toBe('#N/A');
  });
  it('LOOKUP', () => {
    expect(ev('=LOOKUP(4,A2:A5,B2:B5)', table)).toBe('Cat');
    expect(ev('=LOOKUP(0,A2:A5,B2:B5)', table)).toBe('#N/A');
    expect(ev('=LOOKUP(2,A2:B5)', table)).toBe('Bee');
    expect(ev('=LOOKUP(3,{1,2,3},{"x","y","z"})')).toBe('z');
  });
  it('CHOOSE, ROW, COLUMN, ROWS, COLUMNS, ADDRESS', () => {
    expect(ev('=CHOOSE(2,"a","b","c")')).toBe('b');
    expect(ev('=ROW(C7)')).toBe(7);
    expect(ev('=COLUMN(C7)')).toBe(3);
    expect(ev('=ROW(B2:B4)')).toEqual([[2], [3], [4]]);
    expect(ev('=COLUMN(B2:D2)')).toEqual([[2, 3, 4]]);
    expect(ev('=ROWS(A1:B5)')).toBe(5);
    expect(ev('=COLUMNS(A1:D5)')).toBe(4);
    expect(ev('=ADDRESS(3,2)')).toBe('$B$3');
    expect(ev('=ADDRESS(3,2,4)')).toBe('B3');
    expect(ev('=ADDRESS(3,2,2)')).toBe('B$3');
    expect(ev('=ADDRESS(3,2,3)')).toBe('$B3');
    expect(ev('=ROW(5)')).toBe('#VALUE!');
    expect(ev('=ROW()')).toBe('#VALUE!');
    expect(engine.evaluate('=ROW()', empty, { row: 4, col: 2 })).toBe(5);
    expect(engine.evaluate('=COLUMN()', empty, { row: 4, col: 2 })).toBe(3);
  });
});

describe('financial functions', () => {
  it('computes loan payments', () => {
    expect(ev('=PMT(0.05/12,60,10000)') as number).toBeCloseTo(-188.7123, 3);
    expect(ev('=PMT(0,10,1000)')).toBe(-100);
    expect(ev('=PMT(0.05/12,60,10000,0,1)') as number).toBeCloseTo(-187.9293, 3);
    expect(ev('=IPMT(0.05/12,1,60,10000)') as number).toBeCloseTo(-41.6667, 3);
    expect(ev('=PPMT(0.05/12,1,60,10000)') as number).toBeCloseTo(-147.0456, 3);
    expect(ev('=IPMT(0.05/12,1,60,10000,0,1)')).toBe(0);
    expect((ev('=IPMT(0.05/12,7,60,10000)') as number) + (ev('=PPMT(0.05/12,7,60,10000)') as number)).toBeCloseTo(
      ev('=PMT(0.05/12,60,10000)') as number,
      8
    );
    expect(ev('=CUMIPMT(0.05/12,60,10000,1,60,0)') as number).toBeCloseTo(-1322.7402, 2);
    expect(ev('=CUMPRINC(0.05/12,60,10000,1,60,0)') as number).toBeCloseTo(-10000, 6);
    expect(ev('=CUMIPMT(0.05/12,60,10000,0,60,0)')).toBe('#NUM!');
  });
  it('computes values over time', () => {
    expect(ev('=FV(0.06/12,120,-100)') as number).toBeCloseTo(16387.9347, 3);
    expect(ev('=FV(0,10,-100)')).toBe(1000);
    expect(ev('=PV(0.08/12,240,-500)') as number).toBeCloseTo(59777.1458, 3);
    expect(ev('=PV(0,10,-100)')).toBe(1000);
    expect(ev('=NPER(0.05/12,-200,5000)') as number).toBeCloseTo(26.9, 0);
    expect(ev('=NPER(0,-100,1000)')).toBe(10);
    expect(ev('=RATE(60,-188.7123364,10000)') as number).toBeCloseTo(0.05 / 12, 6);
    expect(ev('=NPV(0.1,-1000,500,500,500)') as number).toBeCloseTo(221.2964, 3);
    expect(ev('=NPV(0.1,A1:A3)', grid([[100], [100], [100]])) as number).toBeCloseTo(248.6852, 3);
    expect(ev('=IRR({-100,30,40,50,60})') as number).toBeCloseTo(0.24888, 4);
    expect(ev('=IRR({1,2,3})')).toBe('#NUM!');
    expect(ev('=SLN(10000,1000,9)')).toBe(1000);
    expect(ev('=SYD(10000,1000,5,1)')).toBe(3000);
    expect(ev('=EFFECT(0.12,12)') as number).toBeCloseTo(0.126825, 5);
    expect(ev('=NOMINAL(0.126825,12)') as number).toBeCloseTo(0.12, 4);
  });
});

describe('library shape', () => {
  it('exports at least 150 uppercase functions', () => {
    const names = Object.keys(BUILTIN_FORMULA_FUNCTIONS);
    expect(names.length).toBeGreaterThanOrEqual(150);
    for (const n of names) expect(n).toBe(n.toUpperCase());
  });
  it('keeps the legacy function names', () => {
    for (const n of ['AVG', 'CEIL', 'CEILING', 'STDEV', 'XLOOKUP', 'VLOOKUP', 'INDEX', 'MATCH', 'DATEDIF', 'SUMIF']) {
      expect(typeof BUILTIN_FORMULA_FUNCTIONS[n]).toBe('function');
    }
  });
  it('exposes every required function', () => {
    const required = `SUM SUMIF SUMIFS SUMPRODUCT SUMSQ PRODUCT ABS ROUND ROUNDUP ROUNDDOWN MROUND CEILING FLOOR INT TRUNC MOD
      POWER SQRT EXP LN LOG LOG10 PI RAND RANDBETWEEN SIGN GCD LCM FACT COMBIN PERMUT QUOTIENT EVEN ODD SIN COS TAN ASIN ACOS
      ATAN ATAN2 SINH COSH TANH DEGREES RADIANS AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS
      MIN MAX MINIFS MAXIFS MEDIAN MODE STDEV STDEV.S STDEV.P STDEVP VAR VAR.S VAR.P VARP LARGE SMALL RANK RANK.EQ PERCENTILE
      PERCENTILE.INC QUARTILE CORREL COVAR SLOPE INTERCEPT FORECAST GEOMEAN HARMEAN IF IFS IFERROR IFNA AND OR NOT XOR SWITCH
      TRUE FALSE CONCAT CONCATENATE TEXTJOIN LEFT RIGHT MID LEN UPPER LOWER PROPER TRIM CLEAN SUBSTITUTE REPLACE REPT FIND SEARCH
      EXACT TEXT VALUE FIXED DOLLAR CHAR CODE T N NUMBERVALUE TEXTBEFORE TEXTAFTER TODAY NOW DATE TIME YEAR MONTH DAY HOUR MINUTE
      SECOND WEEKDAY WEEKNUM ISOWEEKNUM EDATE EOMONTH DATEDIF DAYS DAYS360 NETWORKDAYS WORKDAY DATEVALUE YEARFRAC VLOOKUP HLOOKUP
      XLOOKUP LOOKUP INDEX MATCH XMATCH CHOOSE ROW COLUMN ROWS COLUMNS ISBLANK ISNUMBER ISTEXT ISLOGICAL ISERROR ISERR ISNA
      ISEVEN ISODD NA TYPE ERROR.TYPE PMT PV FV NPV IRR NPER RATE SLN IPMT PPMT CUMIPMT`.split(/\s+/);
    for (const n of required) expect(BUILTIN_FORMULA_FUNCTIONS[n], n).toBeTypeOf('function');
  });
  it('evaluates 10,000 formulas quickly', () => {
    const e = new FormulaEngine();
    const p = { getRawCellValue: (r: number, c: number) => (r + 1) * (c + 2) };
    const t0 = performance.now();
    for (let i = 0; i < 10_000; i++) e.evaluate('=SUM(A1:C3) * 1.15 + IF(A1 > 0, 10, 0)', p);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(e.evaluate('=SUM(A1:C3) * 1.15 + IF(A1 > 0, 10, 0)', p)).toBeCloseTo(54 * 1.15 + 10, 8);
  });
});

describe('TEXT formats', () => {
  const engine = new FormulaEngine();
  const empty = { getRawCellValue: () => undefined };
  function ev(formula: string): unknown {
    const res = engine.evaluate(formula, empty);
    return isFormulaError(res) ? res.code : res;
  }

  describe('audit formula A: TEXT formats', () => {
    it('keeps the currency symbol in [$symbol-locale] groups', () => {
      expect(ev('=TEXT(1234.5,"[$€-407] #,##0.00")')).toBe('€ 1,234.50');
      expect(ev('=TEXT(1234.5,"[$£-809]#,##0.00")')).toBe('£1,234.50');
      expect(ev('=TEXT(1234.5,"[$-409]#,##0.00")')).toBe('1,234.50');
    });

    it('formats numbers through a bare @ section', () => {
      expect(ev('=TEXT(42,"@")')).toBe('42');
      expect(ev('=TEXT(1/3,"@")')).toBe('0.333333333333333');
    });

    it('prints fractional seconds', () => {
      expect(ev('=TEXT(45000.123456,"hh:mm:ss.000")')).toBe('02:57:46.598');
      expect(ev('=TEXT(45000.123456,"ss.0")')).toBe('46.6');
    });

    it('carries the day when the time rounds up to 24:00:00', () => {
      expect(ev('=TEXT(43831.999999,"yyyy-mm-dd hh:mm:ss")')).toBe('2020-01-02 00:00:00');
    });

    it('honours [>n] conditions when choosing a section', () => {
      expect(ev('=TEXT(2,"[>3]""big"";""small""")')).toBe('small');
      expect(ev('=TEXT(5,"[>3]""big"";""small""")')).toBe('big');
      expect(ev('=TEXT(5,"[<3]""low"";""high""")')).toBe('high');
    });

  });
});

describe('RATE, WORKDAY and TEXT rounding', () => {
  const engine = new FormulaEngine();
  const empty = { getRawCellValue: () => undefined };
  function ev(formula: string): unknown {
    const res = engine.evaluate(formula, empty);
    return isFormulaError(res) ? res.code : res;
  }

  describe('audit formula b', () => {
    it('RATE honours a non-zero fv', () => {
      expect(ev('=RATE(10,0,-1000,2000)') as number).toBeCloseTo(Math.pow(2, 0.1) - 1, 8);
      const r = ev('=RATE(10,-100,-1000,5000)') as number;
      expect(typeof r).toBe('number');
      const p = Math.pow(1 + r, 10);
      expect(-1000 * p + (-100 * (p - 1)) / r + 5000).toBeCloseTo(0, 4);
    });

    it('WORKDAY and NETWORKDAYS reject huge inputs quickly', () => {
      const t = Date.now();
      expect(ev('=WORKDAY(45000,300000000)')).toBe('#NUM!');
      expect(ev('=WORKDAY(45000,1E10)')).toBe('#NUM!');
      expect(ev('=NETWORKDAYS(1,300000000)')).toBe('#NUM!');
      expect(ev('=NETWORKDAYS(0,1E12)')).toBe('#NUM!');
      expect(Date.now() - t).toBeLessThan(500);
    });

    it('TEXT carries a rounded 24:00:00 into the date', () => {
      expect(ev('=TEXT(45000.999999999,"yyyy-mm-dd hh:mm:ss")')).toBe('2023-03-16 00:00:00');
    });
  });
});

describe('formula review fixes', () => {
  type Rec = Record<string, unknown>;

  function sheetOf(rows: unknown[][]): FormulaCellProvider {
    return {
      getRawCellValue: (r, c) => rows[r]?.[c],
      getUsedRange: () => ({ rows: rows.length, cols: Math.max(0, ...rows.map((r) => r.length)) }),
    };
  }

  const fe = new FormulaEngine();
  const ev = (f: string, p: FormulaCellProvider = sheetOf([])): unknown => {
    const r = fe.evaluate(f, p);
    return isFormulaError(r) ? r.code : r;
  };

  describe('a reference qualified with the sheet own name', () => {
    const columns: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', dataType: 'number' },
      { key: 'b', title: 'B' },
    ];

    it('is a precedent, so incremental recalc invalidates it', () => {
      const sheet = new StableFormulaSheet<Rec>();
      const base: GridRow<Rec>[] = [{ id: 'r1', data: { a: 1 } }];
      sheet.setData(base, columns);
      sheet.setView(base, columns);
      sheet.wrapProvider((p) => {
        const self: FormulaCellProvider = { ...p, resolveSheet: (n) => (n === 'P' ? self : undefined) };
        return self;
      });
      let rows: GridRow<Rec>[] = [{ id: 'r1', data: { a: 1 }, formulas: { b: sheet.bind('=P!A1') } }];
      sheet.setData(rows, columns);
      sheet.setView(rows, columns);
      expect(sheet.evaluate(rows[0], columns[1])).toBe(1);
      rows = [{ ...rows[0], data: { a: 9 } }];
      sheet.setData(rows, columns);
      sheet.setView(rows, columns);
      expect(sheet.evaluate(rows[0], columns[1])).toBe(9);
    });
  });

  describe('dates before 1900', () => {
    it('parsed text before 1900-01-01 is not a date', () => {
      expect(ev('=DATEVALUE("1899-12-31")')).toBe('#VALUE!');
      expect(ev('=YEAR("1899-12-31")')).toBe('#VALUE!');
    });

    it('EDATE and EOMONTH going before serial 1 are #NUM!', () => {
      expect(ev('=EDATE(DATE(1900,1,1),-1)')).toBe('#NUM!');
      expect(ev('=EOMONTH(DATE(1900,1,1),-2)')).toBe('#NUM!');
      // Checked in Excel: the end of the month before serial 1 is serial 0, which Excel refuses
      expect(ev('=EOMONTH(1,-1)')).toBe('#NUM!');
    });

    it('DATE still adds 1900 to a year below 1900', () => {
      expect(ev('=YEAR(DATE(99,1,1))')).toBe(1999);
    });
  });

  describe('LARGE and SMALL truncate k', () => {
    it('truncates', () => {
      expect(ev('=LARGE({10,20,30},1.9)')).toBe(30);
      expect(ev('=SMALL({10,20,30},1.9)')).toBe(10);
      expect(ev('=SMALL({10,20,30},2.2)')).toBe(20);
    });
    it('is #NUM! for k below 1 after truncating', () => {
      expect(ev('=LARGE({10,20,30},0.9)')).toBe('#NUM!');
      expect(ev('=SMALL({10,20,30},0.2)')).toBe('#NUM!');
    });
  });

  describe('SUMIF and AVERAGEIF with a short sum range', () => {
    const p = sheetOf([
      [1, 10],
      [2, 20],
      [3, 30],
    ]);
    it('resizes the sum range to the criteria range', () => {
      expect(ev('=SUMIF(A1:A3,">0",B1)', p)).toBe(60);
      expect(ev('=AVERAGEIF(A1:A3,">1",B1)', p)).toBe(25);
      expect(ev('=SUMIF(A1:A3,">1",B2:B2)', p)).toBe(30);
    });
    it('lists the resized range as a precedent', () => {
      expect(fe.extractReferences('=SUMIF(A1:A3,">0",B1)').ranges).toContainEqual({ r1: 0, r2: 2, c1: 1, c2: 1 });
      expect(fe.extractDependencies('=SUMIF(A1:A3,">0",B1)')).toContain('2:1');
    });
    it('leaves a full sized sum range alone', () => {
      expect(ev('=SUMIF(A1:A3,">1",B1:B3)', p)).toBe(50);
    });
  });

  describe('EOMONTH and Excel February 1900', () => {
    it('sees the phantom 29 Feb 1900', () => {
      expect(ev('=EOMONTH(DATE(1900,1,1),1)')).toBe(60);
      expect(ev('=EDATE(DATE(1900,1,31),1)')).toBe(60);
      expect(ev('=EOMONTH(DATE(1900,2,29),0)')).toBe(60);
      expect(ev('=EOMONTH(DATE(1900,2,29),1)')).toBe(91);
    });
  });

  describe('CHAR and CODE use Windows-1252 for 128 to 159', () => {
    it('maps the euro and friends', () => {
      expect(ev('=CHAR(128)')).toBe('€');
      expect(ev('=CHAR(150)')).toBe('–');
      expect(ev('=CODE("€")')).toBe(128);
      expect(ev('=CODE("–")')).toBe(150);
    });
    it('keeps Latin-1 above 159', () => {
      expect(ev('=CHAR(233)')).toBe('é');
      expect(ev('=CODE("é")')).toBe(233);
      expect(ev('=CHAR(160)')).toBe(' ');
    });
  });
});

describe('percent is exact in decimal', () => {
  it('the % operator moves the decimal point', () => {
    expect(ev('=1.1%')).toBe(0.011);
    expect(ev('=0.07%')).toBe(0.0007);
    expect(ev('=50%')).toBe(0.5);
    expect(ev('=1E-7%')).toBe(1e-9);
  });
  it('NUMBERVALUE and text with a percent sign move the decimal point', () => {
    expect(ev('=NUMBERVALUE("1.1%")')).toBe(0.011);
    expect(ev('=NUMBERVALUE("0.07%")')).toBe(0.0007);
    expect(ev('=NUMBERVALUE("1.1%%")')).toBe(0.00011);
    expect(ev('="1.1%"+0')).toBe(0.011);
  });
});
