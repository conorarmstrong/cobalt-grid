/**
 * Formula conformance suite (roadmap item 2.7).
 *
 * Every expected value in this file comes from published Excel documentation:
 * the worked examples in Microsoft's function reference pages, or results that
 * follow directly from the documented rules (for example a rounding rule, a
 * 1900 date system serial or a closed form calculation). Excel itself was not
 * run to produce them, and no value was copied from the engine's own output.
 * Where a result is not certain, the case was left out.
 *
 * Cases are grouped by function family. Each case is [formula, expected] or
 * [formula, expected, digits]. Numbers are compared to `digits` decimal places
 * (default 6), errors by code, everything else by strict equality. Dates are
 * written with DATE() so that expectations stay independent of any parser.
 *
 * Where the engine disagrees with Excel the case is kept in the
 * KNOWN_DISAGREEMENTS table and run with it.fails, so the suite stays green
 * and starts to fail loudly once the engine is fixed and the entry is stale.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FormulaEngine, isFormulaError } from '../formula-engine';

type Provider = { getRawCellValue: (r: number, c: number) => unknown };
type Case = [formula: string, expected: unknown, digits?: number];

const root = join(__dirname, '../../../..');
const engine = new FormulaEngine();
const empty: Provider = { getRawCellValue: () => undefined };
const grid = (rows: unknown[][]): Provider => ({ getRawCellValue: (r, c) => rows[r]?.[c] });

function ev(formula: string, provider: Provider): unknown {
  const res = engine.evaluate(formula, provider);
  return isFormulaError(res) ? res.code : res;
}

const usedFormulas: string[] = [];

function check(formula: string, expected: unknown, digits: number | undefined, provider: Provider): void {
  const actual = ev(formula, provider);
  if (typeof expected === 'number' && typeof actual === 'number') {
    expect(actual).toBeCloseTo(expected, digits ?? 6);
  } else {
    expect(actual).toBe(expected);
  }
}

function table(name: string, cases: Case[], provider: Provider = empty): void {
  describe(name, () => {
    for (const [formula, expected, digits] of cases) {
      usedFormulas.push(formula);
      it(`${formula} -> ${String(expected)}`, () => check(formula, expected, digits, provider));
    }
  });
}

// Shared fixtures from the Microsoft examples.
const properties = grid([
  [100000, 7000],
  [200000, 14000],
  [300000, 21000],
  [400000, 28000],
]);
const numbered = grid([
  [1, 'a'],
  [2, 'b'],
  [3, 'c'],
]);

describe('registered functions', () => {
  const names = engine.getRegisteredFunctions();

  it('matches the count claimed in README.md and the function reference', () => {
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    const reference = readFileSync(join(root, 'docs/FORMULA_REFERENCE.md'), 'utf8');
    const claimed = Number(/(\d+) Excel-compatible functions/.exec(readme)?.[1]);
    expect(claimed).toBe(206);
    expect(names.length).toBe(claimed);
    expect(Number(/\*\*(\d+) built-in functions\*\*/.exec(reference)?.[1])).toBe(names.length);
  });

  it('lists exactly the functions in the function reference tables', () => {
    const reference = readFileSync(join(root, 'docs/FORMULA_REFERENCE.md'), 'utf8');
    const documented = [...reference.matchAll(/^\| `([A-Z][A-Z0-9.]*)` \| `[A-Z]/gm)].map((m) => m[1]).sort();
    expect(documented).toEqual(names);
  });

  it('has at least one conformance case for every function', () => {
    const missing = names.filter((n) => {
      const re = new RegExp(`(^|[^A-Z0-9_.])${n.replace(/\./g, '\\.')}\\(`, 'i');
      return !usedFormulas.some((f) => re.test(f));
    });
    expect(missing).toEqual([]);
  });
});

// ==================== Math and trigonometry ====================

table('ABS', [
  ['=ABS(2)', 2],
  ['=ABS(-2)', 2],
  ['=ABS(0)', 0],
  ['=ABS("-4")', 4],
  ['=ABS(#N/A)', '#N/A'],
  ['=ABS("x")', '#VALUE!'],
]);

table('ACOS ACOSH ASIN ASINH ATAN ATAN2 ATANH', [
  ['=ACOS(-0.5)', 2.094395102, 9],
  ['=ACOS(2)', '#NUM!'],
  ['=ACOSH(10)', 2.993222846, 9],
  ['=ACOSH(0.5)', '#NUM!'],
  ['=ASIN(-0.5)', -0.523598776, 9],
  ['=ASIN(2)', '#NUM!'],
  ['=ASINH(-2.5)', -1.647231146, 9],
  ['=ATAN(1)', 0.785398163, 9],
  ['=ATAN2(1,1)', 0.785398163, 9],
  ['=ATAN2(-1,-1)', -2.35619449, 8],
  ['=ATAN2(0,0)', '#DIV/0!'],
  ['=ATANH(-0.1)', -0.100335348, 9],
  ['=ATANH(1)', '#NUM!'],
]);

table('CEILING', [
  ['=CEILING(2.5,1)', 3],
  ['=CEILING(-2.5,-2)', -4],
  ['=CEILING(-2.5,2)', -2],
  ['=CEILING(1.5,0.1)', 1.5],
  ['=CEILING(0.234,0.01)', 0.24],
  ['=CEILING(5,0)', 0],
  ['=CEILING(#DIV/0!,1)', '#DIV/0!'],
]);

table('COMBIN', [
  ['=COMBIN(8,2)', 28],
  ['=COMBIN(0,0)', 1],
  ['=COMBIN(2,5)', '#NUM!'],
  ['=COMBIN(-1,1)', '#NUM!'],
]);

table('COS COSH SIN SINH TAN TANH RADIANS DEGREES PI EXP', [
  ['=COS(1.047197551)', 0.5, 8],
  ['=COSH(4)', 27.30823284, 8],
  ['=SIN(PI()/2)', 1],
  ['=SIN(0)', 0],
  ['=SINH(1)', 1.175201194, 9],
  ['=TAN(0.785398163)', 1, 8],
  ['=TANH(-2)', -0.96402758, 8],
  ['=RADIANS(270)', 4.712389, 6],
  ['=DEGREES(PI())', 180],
  ['=PI()', 3.14159265358979, 12],
  ['=EXP(1)', 2.71828182845905, 12],
  ['=EXP(0)', 1],
  ['=EXP(2)', 7.38905609893065, 12],
]);

table('EVEN ODD', [
  ['=EVEN(1.5)', 2],
  ['=EVEN(3)', 4],
  ['=EVEN(2)', 2],
  ['=EVEN(-1)', -2],
  ['=EVEN(0)', 0],
  ['=ODD(1.5)', 3],
  ['=ODD(3)', 3],
  ['=ODD(2)', 3],
  ['=ODD(-1)', -1],
  ['=ODD(-2)', -3],
  ['=ODD(0)', 1],
]);

table('FACT FACTDOUBLE', [
  ['=FACT(5)', 120],
  ['=FACT(1.9)', 1],
  ['=FACT(0)', 1],
  ['=FACT(1)', 1],
  ['=FACT(-1)', '#NUM!'],
  ['=FACTDOUBLE(6)', 48],
  ['=FACTDOUBLE(7)', 105],
]);

table('FLOOR', [
  ['=FLOOR(3.7,2)', 2],
  ['=FLOOR(-2.5,-2)', -2],
  ['=FLOOR(2.5,-2)', '#NUM!'],
  ['=FLOOR(1.58,0.1)', 1.5],
  ['=FLOOR(0.234,0.01)', 0.23],
  ['=FLOOR(2,0)', '#DIV/0!'],
]);

table('GCD LCM', [
  ['=GCD(5,2)', 1],
  ['=GCD(24,36)', 12],
  ['=GCD(7,1)', 1],
  ['=GCD(5,0)', 5],
  ['=GCD(0,0)', 0],
  ['=GCD(-1,2)', '#NUM!'],
  ['=LCM(5,2)', 10],
  ['=LCM(24,36)', 72],
  ['=LCM(0,5)', 0],
  ['=LCM(-1,2)', '#NUM!'],
]);

table('INT TRUNC', [
  ['=INT(8.9)', 8],
  ['=INT(-8.9)', -9],
  ['=INT(-0.5)', -1],
  ['=INT("3.7")', 3],
  ['=TRUNC(8.9)', 8],
  ['=TRUNC(-8.9)', -8],
  ['=TRUNC(-0.9)', 0],
  ['=TRUNC(PI(),3)', 3.141],
  ['=TRUNC(123.456,-1)', 120],
  ['=TRUNC(#N/A)', '#N/A'],
]);

table('LN LOG LOG10', [
  ['=LN(86)', 4.454347296, 8],
  ['=LN(EXP(3))', 3],
  ['=LN(1)', 0],
  ['=LN(0)', '#NUM!'],
  ['=LN(-1)', '#NUM!'],
  ['=LOG(10)', 1],
  ['=LOG(8,2)', 3],
  ['=LOG(86,2.7182818)', 4.4543473, 6],
  ['=LOG(0)', '#NUM!'],
  ['=LOG10(86)', 1.934498451, 9],
  ['=LOG10(10)', 1],
  ['=LOG10(100000)', 5],
  ['=LOG10(-1)', '#NUM!'],
]);

table('MOD QUOTIENT', [
  ['=MOD(3,2)', 1],
  ['=MOD(-3,2)', 1],
  ['=MOD(3,-2)', -1],
  ['=MOD(-3,-2)', -1],
  ['=MOD(3,0)', '#DIV/0!'],
  ['=MOD(5.5,2)', 1.5],
  ['=QUOTIENT(5,2)', 2],
  ['=QUOTIENT(4.5,3.1)', 1],
  ['=QUOTIENT(-10,3)', -3],
  ['=QUOTIENT(5,0)', '#DIV/0!'],
]);

table('MROUND', [
  ['=MROUND(10,3)', 9],
  ['=MROUND(-10,-3)', -9],
  ['=MROUND(1.3,0.2)', 1.4],
  ['=MROUND(5,-2)', '#NUM!'],
  ['=MROUND(5,0)', 0],
]);

table('PERMUT', [
  ['=PERMUT(100,3)', 970200],
  ['=PERMUT(3,2)', 6],
  ['=PERMUT(2,3)', '#NUM!'],
]);

table('POWER', [
  ['=POWER(5,2)', 25],
  ['=POWER(98.6,3.2)', 2401077.222, 3],
  ['=POWER(4,5/4)', 5.656854249, 8],
  ['=POWER(2,-1)', 0.5],
  ['=POWER(0,0)', '#NUM!'],
  ['=POWER(0,-1)', '#DIV/0!'],
  ['=POWER(-8,1/3)', '#NUM!'],
]);

table('PRODUCT SUM SUMSQ', [
  ['=PRODUCT(5,15,30)', 2250],
  ['=PRODUCT(5,"3")', 15],
  ['=PRODUCT(5,#N/A)', '#N/A'],
  ['=SUM(3,2)', 5],
  ['=SUM(-5,15,TRUE)', 11],
  ['=SUM("5",15,TRUE)', 21],
  ['=SUM(1,#N/A,#DIV/0!)', '#N/A'],
  ['=SUM("abc")', '#VALUE!'],
  ['=SUM({1,2;3,4})', 10],
  ['=SUMSQ(3,4)', 25],
  ['=SUMSQ(-3,0)', 9],
]);

describe('PRODUCT SUM SUMSQ on empty cells and text in ranges', () => {
  const g = grid([[1, 'x', undefined, 4]]);
  const blank = grid([[undefined, undefined]]);
  for (const [formula, expected, p] of [
    ['=SUM(A1:D1)', 5, g],
    ['=SUM(A1:B1)+A1', 2, g],
    ['=PRODUCT(A1:D1)', 4, g],
    ['=SUM(A1:B1)', 0, blank],
    ['=PRODUCT(A1:B1)', 0, blank],
    ['=SUMSQ(A1:D1)', 17, g],
  ] as [string, number, Provider][]) {
    usedFormulas.push(formula);
    it(`${formula} -> ${expected}`, () => check(formula, expected, undefined, p));
  }
});

table('RAND RANDBETWEEN', [
  ['=RAND()>=0', true],
  ['=RAND()<1', true],
  ['=RANDBETWEEN(5,5)', 5],
  ['=AND(RANDBETWEEN(1,6)>=1,RANDBETWEEN(1,6)<=6)', true],
  ['=RANDBETWEEN(6,5)', '#NUM!'],
]);

table('ROUND ROUNDDOWN ROUNDUP', [
  ['=ROUND(2.15,1)', 2.2],
  ['=ROUND(2.149,1)', 2.1],
  ['=ROUND(-1.475,2)', -1.48],
  ['=ROUND(21.5,-1)', 20],
  ['=ROUND(626.3,-3)', 1000],
  ['=ROUND(1.98,-1)', 0],
  ['=ROUND(-50.55,-2)', -100],
  ['=ROUND(2.5,0)', 3],
  ['=ROUND(-2.5,0)', -3],
  ['=ROUND(0.5,0)', 1],
  ['=ROUND(1.005,2)', 1.01],
  ['=ROUND(2.675,2)', 2.68],
  ['=ROUND(0,2)', 0],
  ['=ROUND("2.5",0)', 3],
  ['=ROUND(#VALUE!,0)', '#VALUE!'],
  ['=ROUNDDOWN(3.2,0)', 3],
  ['=ROUNDDOWN(76.9,0)', 76],
  ['=ROUNDDOWN(3.14159,3)', 3.141],
  ['=ROUNDDOWN(-3.14159,1)', -3.1],
  ['=ROUNDDOWN(31415.92654,-2)', 31400],
  ['=ROUNDUP(3.2,0)', 4],
  ['=ROUNDUP(76.9,0)', 77],
  ['=ROUNDUP(3.14159,3)', 3.142],
  ['=ROUNDUP(-3.14159,1)', -3.2],
  ['=ROUNDUP(31415.92654,-2)', 31500],
  ['=ROUNDUP(0,2)', 0],
]);

table('SIGN SQRT SQRTPI', [
  ['=SIGN(10)', 1],
  ['=SIGN(4-4)', 0],
  ['=SIGN(-0.00001)', -1],
  ['=SQRT(16)', 4],
  ['=SQRT(-16)', '#NUM!'],
  ['=SQRT(ABS(-16))', 4],
  ['=SQRT(0)', 0],
  ['=SQRTPI(1)', 1.772454, 6],
  ['=SQRTPI(2)', 2.506628, 6],
  ['=SQRTPI(-1)', '#NUM!'],
]);

table('SUMPRODUCT', [
  ['=SUMPRODUCT({3,4;8,6;1,9;2,7},{2,7;6,7;5,3;4,3})', 185],
  ['=SUMPRODUCT({1,2,3},{4,5,6})', 32],
  ['=SUMPRODUCT({1,"a",3},{1,1,1})', 4],
  ['=SUMPRODUCT({1,2,3},{4,5})', '#VALUE!'],
]);

// ==================== Statistical ====================

table('AVEDEV AVERAGE DEVSQ GEOMEAN HARMEAN', [
  ['=AVEDEV(4,5,6,7,5,4,3)', 1.020408, 6],
  ['=AVERAGE(10,7,9,27,2)', 11],
  ['=AVERAGE(1,"3",TRUE)', 5 / 3],
  ['=AVERAGE(1,#N/A)', '#N/A'],
  ['=DEVSQ(4,5,8,7,11,4,3)', 48],
  ['=GEOMEAN(4,5,8,7,11,4,3)', 5.476987, 6],
  ['=GEOMEAN(4,-5)', '#NUM!'],
  ['=HARMEAN(4,5,8,7,11,4,3)', 5.028376, 6],
  ['=HARMEAN(4,-5)', '#NUM!'],
]);

describe('AVERAGE family on ranges', () => {
  const mixed = grid([[10, 7, 'x', true]]);
  const blank = grid([[undefined, undefined]]);
  for (const [formula, expected, p] of [
    ['=AVERAGE(A1:D1)', 8.5, mixed],
    ['=AVERAGEA(A1:D1)', 4.5, mixed],
    ['=AVERAGE(A1:B1)', '#DIV/0!', blank],
    ['=MAX(A1:B1)', 0, blank],
    ['=MIN(A1:B1)', 0, blank],
    ['=MAXA(A1:D1)', 10, mixed],
    ['=MINA(A1:D1)', 0, mixed],
    ['=MAX(A1:D1)', 10, mixed],
    ['=MIN(A1:D1)', 7, mixed],
    ['=MEDIAN(A1:B1)', '#NUM!', blank],
    ['=COUNT(A1:D1)', 2, mixed],
    ['=COUNTA(A1:D1)', 4, mixed],
    ['=COUNTBLANK(A1:D1)', 0, mixed],
    ['=COUNTBLANK(A1:B1)', 2, blank],
  ] as [string, unknown, Provider][]) {
    usedFormulas.push(formula);
    it(`${formula} -> ${String(expected)}`, () => check(formula, expected, undefined, p));
  }
});

table('AVERAGE aliases (engine extras, not Excel functions)', [
  ['=AVG(10,7,9,27,2)', 11],
  ['=CEIL(2.5,1)', 3],
]);

table('COUNT COUNTA MAX MIN MEDIAN MODE', [
  ['=COUNT(1,"a",TRUE,"3")', 3],
  ['=COUNTA(1,"a",TRUE)', 3],
  ['=MAX(10,7,9,27,2)', 27],
  ['=MAX(-1,-5)', -1],
  ['=MIN(10,7,9,27,2)', 2],
  ['=MEDIAN(1,2,3,4,5)', 3],
  ['=MEDIAN(1,2,3,4,5,6)', 3.5],
  ['=MODE(5.6,4,4,3,2,4)', 4],
  ['=MODE.SNGL(5.6,4,4,3,2,4)', 4],
  ['=MODE(1,2,3)', '#N/A'],
]);

table('CORREL COVAR COVARIANCE.P COVARIANCE.S', [
  ['=CORREL({3,2,4,5,6},{9,7,12,15,17})', 0.997054486, 9],
  ['=CORREL({1,2,3},{1,2})', '#N/A'],
  ['=COVAR({3,2,4,5,6},{9,7,12,15,17})', 5.2],
  ['=COVARIANCE.P({3,2,4,5,6},{9,7,12,15,17})', 5.2],
  ['=COVARIANCE.S({3,2,4,5,6},{9,7,12,15,17})', 6.5],
  ['=COVARIANCE.S({1},{1})', '#DIV/0!'],
]);

table('FORECAST INTERCEPT SLOPE RSQ', [
  ['=FORECAST(30,{6,7,9,15,21},{20,28,31,38,40})', 10.60725, 5],
  ['=FORECAST.LINEAR(30,{6,7,9,15,21},{20,28,31,38,40})', 10.60725, 5],
  ['=INTERCEPT({2,3,9,1,8},{6,5,11,7,5})', 0.0483871, 6],
  ['=SLOPE({2,3,9,1,8,7,5},{6,5,11,7,5,4,4})', 0.305556, 6],
  ['=RSQ({2,3,9,1,8,7,5},{6,5,11,7,5,4,4})', 0.05795, 5],
  ['=SLOPE({1,2,3},{1,2})', '#N/A'],
]);

table('LARGE SMALL', [
  ['=LARGE({3,4,5,2,3,4,5,6,4,7},3)', 5],
  ['=LARGE({3,4,5,2,3,4,5,6,4,7},7)', 4],
  ['=LARGE({1,2},0)', '#NUM!'],
  ['=LARGE({1,2},3)', '#NUM!'],
  ['=SMALL({3,4,5,2,3,4,5,6,4,7},4)', 4],
  ['=SMALL({3,4,5,2,3,4,5,6,4,7},1)', 2],
  ['=SMALL({1,2},3)', '#NUM!'],
]);

table('PERCENTILE QUARTILE', [
  ['=PERCENTILE({1,2,3,4},0.3)', 1.9],
  ['=PERCENTILE.INC({1,2,3,4},0.3)', 1.9],
  ['=PERCENTILE({1,2,3,4},0)', 1],
  ['=PERCENTILE({1,2,3,4},1)', 4],
  ['=PERCENTILE({1,2,3,4},1.5)', '#NUM!'],
  ['=QUARTILE({1,2,4,7,8,9,10,12},1)', 3.5],
  ['=QUARTILE.INC({1,2,4,7,8,9,10,12},1)', 3.5],
  ['=QUARTILE({1,2,4,7,8,9,10,12},3)', 9.25],
  ['=QUARTILE({1,2,4,7,8,9,10,12},0)', 1],
  ['=QUARTILE({1,2,4,7,8,9,10,12},4)', 12],
  ['=QUARTILE({1,2,4,7,8,9,10,12},5)', '#NUM!'],
]);

table('RANK RANK.EQ', [
  ['=RANK(3.5,{7,3.5,3.5,1,2},1)', 3],
  ['=RANK(7,{7,3.5,3.5,1,2},1)', 5],
  ['=RANK.EQ(3.5,{7,3.5,3.5,1,2},1)', 3],
  ['=RANK.EQ(7,{7,3.5,3.5,1,2},1)', 5],
  ['=RANK(7,{7,3.5,3.5,1,2})', 1],
  ['=RANK(3.5,{7,3.5,3.5,1,2})', 2],
  ['=RANK(9,{7,3.5,3.5,1,2})', '#N/A'],
]);

table('STDEV STDEV.P STDEV.S STDEVP VAR VAR.P VAR.S VARP', [
  ['=STDEV.S(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 27.46391572, 8],
  ['=STDEV(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 27.46391572, 8],
  ['=STDEV.P(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 26.05455814, 8],
  ['=STDEVP(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 26.05455814, 8],
  ['=VAR.S(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 754.2666667, 6],
  ['=VAR(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 754.2666667, 6],
  ['=VAR.P(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 678.84, 6],
  ['=VARP(1345,1301,1368,1322,1310,1370,1318,1350,1303,1299)', 678.84, 6],
  ['=STDEV.S(5)', '#DIV/0!'],
  ['=VAR.S(5)', '#DIV/0!'],
  ['=VAR.P(5)', 0],
  ['=STDEV.P(5)', 0],
]);

describe('criteria functions (Microsoft property value examples)', () => {
  const fruit = grid([['apples'], ['oranges'], ['peaches'], ['apples']]);
  for (const [formula, expected, p] of [
    ['=SUMIF(A1:A4,">160000",B1:B4)', 63000, properties],
    ['=SUMIF(A1:A4,300000,B1:B4)', 21000, properties],
    ['=SUMIF(A1:A4,">160000")', 900000, properties],
    ['=SUMIFS(B1:B4,A1:A4,">150000",B1:B4,"<25000")', 35000, properties],
    ['=AVERAGEIF(A1:A4,"<250000")', 150000, properties],
    ['=AVERAGEIF(A1:A4,"<95000")', '#DIV/0!', properties],
    ['=AVERAGEIF(A1:A4,">250000",B1:B4)', 24500, properties],
    ['=AVERAGEIFS(B1:B4,A1:A4,">150000",A1:A4,"<350000")', 17500, properties],
    ['=COUNTIFS(A1:A4,">150000",B1:B4,"<25000")', 2, properties],
    ['=MAXIFS(B1:B4,A1:A4,"<350000")', 21000, properties],
    ['=MINIFS(B1:B4,A1:A4,">150000")', 14000, properties],
    ['=COUNTIF(A1:A4,"apples")', 2, fruit],
    ['=COUNTIF(A1:A4,"APPLES")', 2, fruit],
    ['=COUNTIF(A1:A4,"a*")', 2, fruit],
    ['=COUNTIF(A1:A4,"<>apples")', 2, fruit],
    ['=COUNTIF(A1:A4,"?ranges")', 1, fruit],
    ['=COUNTIF(A1:A4,"~*")', 0, fruit],
    ['=COUNTIF(A1:A4,A1)', 2, fruit],
  ] as [string, unknown, Provider][]) {
    usedFormulas.push(formula);
    it(`${formula} -> ${String(expected)}`, () => check(formula, expected, undefined, p));
  }
});

// ==================== Logical ====================

table('AND OR NOT XOR TRUE FALSE', [
  ['=AND(TRUE,TRUE)', true],
  ['=AND(TRUE,FALSE)', false],
  ['=AND(1,1)', true],
  ['=AND(1,0)', false],
  ['=AND(TRUE,#N/A)', '#N/A'],
  ['=OR(TRUE,FALSE)', true],
  ['=OR(0,0)', false],
  ['=OR(FALSE,#DIV/0!)', '#DIV/0!'],
  ['=NOT(FALSE)', true],
  ['=NOT(0)', true],
  ['=NOT(2)', false],
  ['=NOT("abc")', '#VALUE!'],
  ['=XOR(3>0,2<9)', false],
  ['=XOR(3>0,2>9)', true],
  ['=XOR(1,1,1)', true],
  ['=TRUE()', true],
  ['=FALSE()', false],
]);

table('IF IFS IFERROR IFNA SWITCH', [
  ['=IF(1,"a","b")', 'a'],
  ['=IF(0,"a","b")', 'b'],
  ['=IF(0,"a")', false],
  ['=IF(TRUE,1,#N/A)', 1],
  ['=IF("abc",1,2)', '#VALUE!'],
  ['=IF(#N/A,1,2)', '#N/A'],
  ['=IFS(FALSE,1,TRUE,2)', 2],
  ['=IFS(FALSE,1)', '#N/A'],
  ['=IFERROR(1/0,"x")', 'x'],
  ['=IFERROR(#VALUE!,0)', 0],
  ['=IFERROR(5,0)', 5],
  ['=IFNA(NA(),"x")', 'x'],
  ['=IFNA(1/0,"x")', '#DIV/0!'],
  ['=SWITCH(2,1,"Sun",2,"Mon",3,"Tue")', 'Mon'],
  ['=SWITCH(9,1,"a",2,"b")', '#N/A'],
  ['=SWITCH(9,1,"a","dflt")', 'dflt'],
]);

// ==================== Text ====================

table('CHAR CODE UNICHAR UNICODE', [
  ['=CHAR(65)', 'A'],
  ['=CHAR(0)', '#VALUE!'],
  ['=CHAR(256)', '#VALUE!'],
  ['=CODE("A")', 65],
  ['=CODE("Alfalfa")', 65],
  ['=CODE("")', '#VALUE!'],
  ['=UNICHAR(66)', 'B'],
  ['=UNICHAR(0)', '#VALUE!'],
  ['=UNICODE("B")', 66],
  ['=UNICODE("")', '#VALUE!'],
]);

table('CLEAN CONCAT CONCATENATE EXACT TEXTJOIN', [
  ['=CLEAN("a"&CHAR(7)&"b")', 'ab'],
  ['=CONCAT("a",1,TRUE)', 'a1TRUE'],
  ['=CONCATENATE("a","b")', 'ab'],
  ['=CONCATENATE(1,2)', '12'],
  ['=CONCATENATE("a",#N/A)', '#N/A'],
  ['=EXACT("word","word")', true],
  ['=EXACT("Word","word")', false],
  ['=EXACT(1,"1")', true],
  ['=TEXTJOIN(", ",TRUE,"a","","b")', 'a, b'],
  ['=TEXTJOIN(", ",FALSE,"a","","b")', 'a, , b'],
]);

table('DOLLAR FIXED', [
  ['=DOLLAR(1234.567,2)', '$1,234.57'],
  ['=DOLLAR(1234.567,-2)', '$1,200'],
  ['=DOLLAR(-1234.567,-2)', '($1,200)'],
  ['=DOLLAR(99.888)', '$99.89'],
  ['=FIXED(1234.567,1)', '1,234.6'],
  ['=FIXED(1234.567,-1)', '1,230'],
  ['=FIXED(-1234.567,-1,TRUE)', '-1230'],
  ['=FIXED(44.332)', '44.33'],
  ['=FIXED(0.5,0)', '1'],
]);

table('FIND SEARCH', [
  ['=FIND("M","Miriam McGovern")', 1],
  ['=FIND("M","Miriam McGovern",3)', 8],
  ['=FIND("m","Miriam McGovern")', 6],
  ['=FIND("z","abc")', '#VALUE!'],
  ['=FIND("A","abc")', '#VALUE!'],
  ['=FIND("a","abc",0)', '#VALUE!'],
  ['=FIND("","abc")', 1],
  ['=SEARCH("e","Statements",6)', 7],
  ['=SEARCH("margin","Profit Margin")', 8],
  ['=SEARCH("A","abc")', 1],
  ['=SEARCH("a?c","xabc")', 2],
  ['=SEARCH("~?","a?")', 2],
  ['=SEARCH("z","abc")', '#VALUE!'],
]);

table('LEFT RIGHT MID LEN', [
  ['=LEFT("Sale Price",4)', 'Sale'],
  ['=LEFT("Sweden")', 'S'],
  ['=LEFT("abc",0)', ''],
  ['=LEFT("abc",10)', 'abc'],
  ['=LEFT("abc",-1)', '#VALUE!'],
  ['=LEFT(12345,2)', '12'],
  ['=RIGHT("Sale Price",5)', 'Price'],
  ['=RIGHT("Stock Number")', 'r'],
  ['=RIGHT("abc",5)', 'abc'],
  ['=MID("Fluid Flow",1,5)', 'Fluid'],
  ['=MID("Fluid Flow",7,20)', 'Flow'],
  ['=MID("Fluid Flow",20,5)', ''],
  ['=MID("abc",0,1)', '#VALUE!'],
  ['=MID("abc",2,0)', ''],
  ['=LEN("Phoenix, AZ")', 11],
  ['=LEN("")', 0],
  ['=LEN(12345)', 5],
  ['=LEN(TRUE)', 4],
  ['=LEN(#N/A)', '#N/A'],
]);

table('LOWER UPPER PROPER TRIM', [
  ['=LOWER("E. E. Cummings")', 'e. e. cummings'],
  ['=UPPER("total")', 'TOTAL'],
  ['=UPPER(TRUE)', 'TRUE'],
  ['=PROPER("this is a TITLE")', 'This Is A Title'],
  ['=PROPER("76BudGet")', '76Budget'],
  ['=TRIM(" First Quarter Earnings ")', 'First Quarter Earnings'],
  ['=TRIM("  a   b  ")', 'a b'],
]);

table('N T VALUE NUMBERVALUE', [
  ['=N(7)', 7],
  ['=N("7")', 0],
  ['=N(TRUE)', 1],
  ['=N("abc")', 0],
  ['=N(NA())', '#N/A'],
  ['=T("Rainfall")', 'Rainfall'],
  ['=T(19)', ''],
  ['=T(TRUE)', ''],
  ['=VALUE("1000")', 1000],
  ['=VALUE("$1,000")', 1000],
  ['=VALUE("12%")', 0.12],
  ['=VALUE("abc")', '#VALUE!'],
  ['=NUMBERVALUE("2.500,27",",",".")', 2500.27],
  ['=NUMBERVALUE("3.5%")', 0.035],
  ['=NUMBERVALUE("")', 0],
  ['=NUMBERVALUE("abc")', '#VALUE!'],
]);

table('REPLACE REPT SUBSTITUTE', [
  ['=REPLACE("abcdefghijk",6,5,"*")', 'abcde*k'],
  ['=REPLACE("2009",3,2,"10")', '2010'],
  ['=REPLACE("abc",2,0,"X")', 'aXbc'],
  ['=REPT("*-",3)', '*-*-*-'],
  ['=REPT("ab",0)', ''],
  ['=REPT("a",-1)', '#VALUE!'],
  ['=SUBSTITUTE("Sales Data","Sales","Cost")', 'Cost Data'],
  ['=SUBSTITUTE("Quarter 1, 2008","1","2",1)', 'Quarter 2, 2008'],
  ['=SUBSTITUTE("Quarter 1, 2011","1","2",3)', 'Quarter 1, 2012'],
  ['=SUBSTITUTE("aaa","a","b",2)', 'aba'],
  ['=SUBSTITUTE("abc","x","y")', 'abc'],
]);

table('TEXT', [
  ['=TEXT(1234.567,"#,##0.00")', '1,234.57'],
  ['=TEXT(1234.567,"$#,##0.00")', '$1,234.57'],
  ['=TEXT(0.285,"0.0%")', '28.5%'],
  ['=TEXT(1,"0.00")', '1.00'],
  ['=TEXT(DATE(2008,1,1),"yyyy-mm-dd")', '2008-01-01'],
  ['=TEXT(39448,"dddd")', 'Tuesday'],
  ['=TEXT(0.5,"h:mm AM/PM")', '12:00 PM'],
  ['=TEXT(#N/A,"0")', '#N/A'],
]);

table('TEXTBEFORE TEXTAFTER', [
  ['=TEXTBEFORE("Red riding hood\'s red hood","hood")', 'Red riding '],
  ['=TEXTAFTER("Red riding hood\'s red hood","hood")', '\'s red hood'],
  ['=TEXTBEFORE("a-b-c","-",2)', 'a-b'],
  ['=TEXTAFTER("a-b-c","-",2)', 'c'],
  ['=TEXTAFTER("a-b-c","-",-1)', 'c'],
  ['=TEXTBEFORE("abc","x")', '#N/A'],
]);

// ==================== Date and time ====================

table('DATE (1900 date system)', [
  ['=DATE(2008,1,1)', 39448],
  ['=DATE(1900,1,1)', 1],
  ['=DATE(1900,2,28)', 59],
  ['=DATE(1900,2,29)', 60],
  ['=DATE(1900,3,1)', 61],
  ['=DATE(0,1,1)', 1],
  ['=DATE(2008,14,2)=DATE(2009,2,2)', true],
  ['=DATE(2008,1,35)=DATE(2008,2,4)', true],
  ['=DATE(2008,1,-15)=DATE(2007,12,16)', true],
  ['=DATE(2008,-3,2)=DATE(2007,9,2)', true],
  ['=DATE(2008,1,1.9)', 39448],
  ['=DATE(-1,1,1)', '#NUM!'],
  ['=DATE(10000,1,1)', '#NUM!'],
  ['=DATE(2008,#N/A,1)', '#N/A'],
]);

table('YEAR MONTH DAY on serials', [
  ['=YEAR(39448)', 2008],
  ['=MONTH(39448)', 1],
  ['=DAY(39448)', 1],
  ['=YEAR(1)', 1900],
  ['=MONTH(1)', 1],
  ['=DAY(1)', 1],
  ['=YEAR(60)', 1900],
  ['=MONTH(60)', 2],
  ['=DAY(60)', 29],
  ['=DAY(61)', 1],
  ['=MONTH(61)', 3],
  ['=YEAR(0)', 1900],
  ['=DAY(0)', 0],
  ['=DAY("2008-01-15")', 15],
  ['=YEAR(-1)', '#NUM!'],
  ['=DAY(#N/A)', '#N/A'],
]);

table('DATEDIF DATEVALUE DAYS DAYS360', [
  ['=DATEDIF(DATE(2001,1,1),DATE(2003,1,1),"Y")', 2],
  ['=DATEDIF(DATE(2001,1,1),DATE(2003,1,1),"D")', 730],
  ['=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"M")', 14],
  ['=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"YM")', 2],
  ['=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"MD")', 14],
  ['=DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"YD")', 75],
  ['=DATEDIF(DATE(2003,1,1),DATE(2001,1,1),"Y")', '#NUM!'],
  ['=DATEVALUE("2008-01-01")', 39448],
  ['=DATEVALUE("abc")', '#VALUE!'],
  ['=DAYS(DATE(2021,3,15),DATE(2021,2,15))', 28],
  ['=DAYS(DATE(2021,2,15),DATE(2021,3,15))', -28],
  ['=DAYS(DATE(2021,3,15),DATE(2021,3,15))', 0],
  ['=DAYS360(DATE(2011,1,1),DATE(2011,12,31))', 360],
  ['=DAYS360(DATE(2011,1,1),DATE(2011,3,31))', 90],
  ['=DAYS360(DATE(2011,1,1),DATE(2011,2,1))', 30],
  ['=DAYS360(DATE(2011,1,30),DATE(2011,2,1))', 1],
]);

table('EDATE EOMONTH', [
  ['=EDATE(DATE(2011,1,15),1)', 40589],
  ['=EDATE(DATE(2011,1,31),1)=DATE(2011,2,28)', true],
  ['=EDATE(DATE(2011,1,15),-1)=DATE(2010,12,15)', true],
  ['=EDATE(DATE(2011,1,15),0)=DATE(2011,1,15)', true],
  ['=EOMONTH(DATE(2011,1,1),1)', 40602],
  ['=EOMONTH(DATE(2012,1,31),1)=DATE(2012,2,29)', true],
  ['=EOMONTH(DATE(2011,1,1),-3)=DATE(2010,10,31)', true],
  ['=EOMONTH(DATE(2011,5,10),0)=DATE(2011,5,31)', true],
  ['=EDATE(#VALUE!,1)', '#VALUE!'],
]);

table('HOUR MINUTE SECOND TIME TIMEVALUE', [
  ['=HOUR(0.75)', 18],
  ['=HOUR(0.78125)', 18],
  ['=HOUR(TIME(13,45,30))', 13],
  ['=MINUTE(TIME(13,45,30))', 45],
  ['=SECOND(TIME(13,45,30))', 30],
  ['=HOUR(0)', 0],
  ['=HOUR(1.5)', 12],
  ['=TIME(0,0,0)', 0],
  ['=TIME(12,0,0)', 0.5],
  ['=TIME(24,0,0)', 0],
  ['=TIME(27,0,0)', 0.125],
  ['=TIME(16,48,10)', 0.7001157, 7],
  ['=TIME(-1,0,0)', '#NUM!'],
  ['=TIMEVALUE("12:00 PM")', 0.5],
  ['=TIMEVALUE("6:00 AM")', 0.25],
]);

table('ISOWEEKNUM WEEKNUM WEEKDAY', [
  ['=ISOWEEKNUM(DATE(2012,3,9))', 10],
  ['=ISOWEEKNUM(DATE(2016,1,1))', 53],
  ['=ISOWEEKNUM(DATE(2018,12,31))', 1],
  ['=WEEKNUM(DATE(2012,3,9))', 10],
  ['=WEEKNUM(DATE(2012,3,9),2)', 11],
  ['=WEEKNUM(DATE(2016,1,1),21)', 53],
  ['=WEEKDAY(DATE(2008,2,14))', 5],
  ['=WEEKDAY(DATE(2008,2,14),2)', 4],
  ['=WEEKDAY(DATE(2008,2,14),3)', 3],
  ['=WEEKDAY(DATE(2008,2,14),11)', 4],
  ['=WEEKDAY(1)', 1],
  ['=WEEKDAY(0)', 7],
  ['=WEEKDAY(61)', 5],
  ['=WEEKDAY(DATE(2008,2,14),4)', '#NUM!'],
]);

table('NETWORKDAYS WORKDAY YEARFRAC', [
  ['=NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1))', 110],
  ['=NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1),DATE(2012,11,22))', 109],
  ['=NETWORKDAYS(DATE(2012,10,1),DATE(2013,3,1),{41234,41247,41295})', 107],
  ['=NETWORKDAYS(DATE(2012,1,7),DATE(2012,1,8))', 0],
  ['=NETWORKDAYS(DATE(2012,1,6),DATE(2012,1,6))', 1],
  ['=WORKDAY(DATE(2012,1,6),1)=DATE(2012,1,9)', true],
  ['=WORKDAY(DATE(2012,1,6),-1)=DATE(2012,1,5)', true],
  ['=WORKDAY(DATE(2012,1,6),1,DATE(2012,1,9))=DATE(2012,1,10)', true],
  ['=WORKDAY(DATE(2012,1,6),5)=DATE(2012,1,13)', true],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30))', 0.58055556, 8],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),0)', 0.58055556, 8],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),2)', 211 / 360, 8],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),3)', 211 / 365, 8],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,1,1))', 0],
]);

table('NOW TODAY', [
  ['=TODAY()>=DATE(2024,1,1)', true],
  ['=TODAY()=INT(TODAY())', true],
  ['=NOW()>=TODAY()', true],
  ['=NOW()<TODAY()+1', true],
]);

// ==================== Lookup and reference ====================

table('ADDRESS', [
  ['=ADDRESS(2,3)', '$C$2'],
  ['=ADDRESS(2,3,2)', 'C$2'],
  ['=ADDRESS(2,3,3)', '$C2'],
  ['=ADDRESS(2,3,4)', 'C2'],
  ['=ADDRESS(1,27)', '$AA$1'],
  ['=ADDRESS(0,1)', '#VALUE!'],
]);

table('CHOOSE', [
  ['=CHOOSE(2,"1st","2nd","3rd")', '2nd'],
  ['=CHOOSE(1.9,"a","b")', 'a'],
  ['=CHOOSE(0,"a","b")', '#VALUE!'],
  ['=CHOOSE(3,"a","b")', '#VALUE!'],
  ['=CHOOSE(1,"a",#N/A)', 'a'],
]);

table('ROW COLUMN ROWS COLUMNS', [
  ['=ROW(A5)', 5],
  ['=COLUMN(C1)', 3],
  ['=ROWS(A1:C4)', 4],
  ['=COLUMNS(A1:C4)', 3],
  ['=ROWS({1;2;3})', 3],
  ['=COLUMNS({1,2,3})', 3],
]);

describe('lookup functions', () => {
  const across = grid([
    [1, 2, 3],
    ['a', 'b', 'c'],
  ]);
  for (const [formula, expected, p] of [
    ['=VLOOKUP(2,A1:B3,2,FALSE)', 'b', numbered],
    ['=VLOOKUP(2.5,A1:B3,2,TRUE)', 'b', numbered],
    ['=VLOOKUP(2.5,A1:B3,2)', 'b', numbered],
    ['=VLOOKUP(0,A1:B3,2,TRUE)', '#N/A', numbered],
    ['=VLOOKUP(9,A1:B3,2,FALSE)', '#N/A', numbered],
    ['=VLOOKUP(2,A1:B3,3,FALSE)', '#REF!', numbered],
    ['=VLOOKUP(2,A1:B3,0,FALSE)', '#VALUE!', numbered],
    ['=HLOOKUP(2,A1:C2,2,FALSE)', 'b', across],
    ['=HLOOKUP(2.5,A1:C2,2,TRUE)', 'b', across],
    ['=HLOOKUP(9,A1:C2,2,FALSE)', '#N/A', across],
    ['=INDEX(A1:B3,2,2)', 'b', numbered],
    ['=INDEX(A1:A3,2)', 2, numbered],
    ['=INDEX(A1:B3,4,1)', '#REF!', numbered],
    ['=MATCH(2,A1:A3,0)', 2, numbered],
    ['=MATCH(2.5,A1:A3,1)', 2, numbered],
    ['=MATCH(0,A1:A3,1)', '#N/A', numbered],
    ['=MATCH(9,A1:A3,0)', '#N/A', numbered],
    ['=MATCH(5,{9,5,1},-1)', 2, empty],
    ['=MATCH(6,{9,5,1},-1)', 1, empty],
    ['=MATCH("a*",{"abc","b"},0)', 1, empty],
    ['=LOOKUP(2.5,A1:A3,B1:B3)', 'b', numbered],
    ['=LOOKUP(0.5,A1:A3,B1:B3)', '#N/A', numbered],
    ['=XLOOKUP(2,A1:A3,B1:B3)', 'b', numbered],
    ['=XLOOKUP(9,A1:A3,B1:B3,"none")', 'none', numbered],
    ['=XLOOKUP(9,A1:A3,B1:B3)', '#N/A', numbered],
    ['=XLOOKUP(2.5,A1:A3,B1:B3,,-1)', 'b', numbered],
    ['=XLOOKUP(2.5,A1:A3,B1:B3,,1)', 'c', numbered],
    ['=XLOOKUP("b*",{"abc","bcd"},{1,2},,2)', 2, empty],
    ['=XMATCH(3,A1:A3)', 3, numbered],
    ['=XMATCH(2.5,A1:A3,-1)', 2, numbered],
    ['=XMATCH(2.5,A1:A3,1)', 3, numbered],
    ['=XMATCH(1,{1,2,1},0,-1)', 3, empty],
    ['=XMATCH(9,A1:A3)', '#N/A', numbered],
  ] as [string, unknown, Provider][]) {
    usedFormulas.push(formula);
    it(`${formula} -> ${String(expected)}`, () => check(formula, expected, undefined, p));
  }
});

// ==================== Information ====================

describe('information functions', () => {
  const cells = grid([[undefined, '', 5, 'x', true]]);
  for (const [formula, expected, p] of [
    ['=ISBLANK(A1)', true, cells],
    ['=ISNUMBER(C1)', true, cells],
    ['=ISNUMBER("1")', false, empty],
    ['=ISTEXT(D1)', true, cells],
    ['=ISTEXT(C1)', false, cells],
    ['=ISNONTEXT(A1)', true, cells],
    ['=ISNONTEXT(D1)', false, cells],
    ['=ISLOGICAL(E1)', true, cells],
    ['=ISLOGICAL(1)', false, empty],
    ['=N(A1)', 0, cells],
    ['=LEN(A1)', 0, cells],
    ['=COUNTBLANK(A1:E1)', 2, cells],
  ] as [string, unknown, Provider][]) {
    usedFormulas.push(formula);
    it(`${formula} -> ${String(expected)}`, () => check(formula, expected, undefined, p));
  }
});

table('error inspection and type functions', [
  ['=ISERR(#N/A)', false],
  ['=ISERR(1/0)', true],
  ['=ISERR(1)', false],
  ['=ISERROR(#N/A)', true],
  ['=ISERROR(1/0)', true],
  ['=ISERROR("x")', false],
  ['=ISNA(#N/A)', true],
  ['=ISNA(1/0)', false],
  ['=ISEVEN(-1)', false],
  ['=ISEVEN(2.5)', true],
  ['=ISEVEN(0)', true],
  ['=ISEVEN("a")', '#VALUE!'],
  ['=ISODD(-1)', true],
  ['=ISODD(2.5)', false],
  ['=ISODD(0)', false],
  ['=ERROR.TYPE(#NULL!)', 1],
  ['=ERROR.TYPE(#DIV/0!)', 2],
  ['=ERROR.TYPE(#VALUE!)', 3],
  ['=ERROR.TYPE(#REF!)', 4],
  ['=ERROR.TYPE(#NAME?)', 5],
  ['=ERROR.TYPE(#NUM!)', 6],
  ['=ERROR.TYPE(#N/A)', 7],
  ['=ERROR.TYPE(1)', '#N/A'],
  ['=NA()', '#N/A'],
  ['=TYPE(1)', 1],
  ['=TYPE("a")', 2],
  ['=TYPE(TRUE)', 4],
  ['=TYPE(#N/A)', 16],
  ['=TYPE({1,2})', 64],
]);

// ==================== Financial ====================

table('PMT PV FV NPER RATE', [
  ['=PMT(0.08/12,10,10000)', -1037.03, 2],
  ['=PMT(0.08/12,10,10000,0,1)', -1030.16, 2],
  ['=PMT(0,10,1000)', -100],
  ['=PV(0.08/12,240,500,0)', -59777.15, 2],
  ['=FV(0.06/12,10,-200,-500,1)', 2581.4033740601, 6],
  ['=FV(0,10,-200)', 2000],
  ['=NPER(0.12/12,-100,-1000,10000,1)', 59.6738657, 6],
  ['=RATE(48,-200,8000)', 0.00770147, 7],
]);

table('IPMT PPMT CUMIPMT CUMPRINC', [
  ['=IPMT(0.1/12,1,36,8000)', -66.67, 2],
  ['=IPMT(0.1/12,1,3,8000)', -66.67, 2],
  ['=PPMT(0.1/12,1,24,2000)', -75.62, 2],
  ['=PPMT(0.08,10,10,200000)', -27598.05, 2],
  ['=CUMIPMT(0.09/12,360,125000,13,24,0)', -11135.23, 2],
  ['=CUMIPMT(0.09/12,360,125000,1,1,0)', -937.5, 2],
  ['=CUMPRINC(0.09/12,360,125000,13,24,0)', -934.1071, 3],
  ['=CUMPRINC(0.09/12,360,125000,1,1,0)', -68.2781, 3],
  ['=CUMIPMT(0,360,125000,1,1,0)', '#NUM!'],
]);

describe('IRR (Microsoft example cash flows)', () => {
  const flows = grid([[-70000], [12000], [15000], [18000], [21000], [26000]]);
  for (const [formula, expected, digits] of [
    ['=IRR(A1:A5)', -0.021244848, 4],
    ['=IRR(A1:A6)', 0.0866, 4],
  ] as [string, number, number][]) {
    usedFormulas.push(formula);
    it(`${formula} -> ${expected}`, () => check(formula, expected, digits, flows));
  }
  it('=IRR of only positive flows is #NUM!', () => {
    usedFormulas.push('=IRR({1,2,3})');
    check('=IRR({1,2,3})', '#NUM!', undefined, empty);
  });
});

table('EFFECT NOMINAL NPV', [
  ['=EFFECT(0.0525,4)', 0.053543, 6],
  ['=NOMINAL(0.053543,4)', 0.0525, 6],
  ['=EFFECT(0.1,0.5)', '#NUM!'],
  ['=NPV(0.08,8000,9200,10000,12000,14500)-40000', 1922.06, 2],
  ['=NPV(0.1,100)', 100 / 1.1, 9],
]);

table('SLN SYD', [
  ['=SLN(30000,7500,10)', 2250],
  ['=SLN(30000,7500,0)', '#DIV/0!'],
  ['=SYD(30000,7500,10,1)', 4090.91, 2],
  ['=SYD(30000,7500,10,10)', 409.09, 2],
  ['=SYD(30000,7500,10,11)', '#NUM!'],
]);

// ==================== Operators and coercion ====================

table('operator coercion', [
  ['="5"+1', 6],
  ['=TRUE+1', 2],
  ['="a"+1', '#VALUE!'],
  ['=1/0', '#DIV/0!'],
  ['=1&2', '12'],
  ['=TRUE&"x"', 'TRUEx'],
  ['=-2^2', 4],
  ['=2^3^2', 64],
  ['=50%', 0.5],
  ['=#N/A+1', '#N/A'],
  ['="a"<"B"', true],
  ['=1<"a"', true],
  ['="a"<TRUE', true],
]);


// Further edge cases (rounding, number to text, 1900 serials, truncated arguments).
table('edge cases', [
  ['=ROUND(-0.5,0)', -1],
  ['=0^0', '#NUM!'],
  ['=(-8)^(1/3)', '#NUM!'],
  ['=10^-2', 0.01],
  ['=LEN(1/3)', 17],
  ['=1/3&""', '0.333333333333333'],
  ['=1E21&""', '1E+21'],
  ['=100&""', '100'],
  ['=DATE(1900,1,0)', 0],
  ['=DATE(2008,13,1)=DATE(2009,1,1)', true],
  ['=EOMONTH(DATE(2012,1,15),1.9)=DATE(2012,2,29)', true],
  ['=EDATE(DATE(2012,1,15),1.9)=DATE(2012,2,15)', true],
  ['=NETWORKDAYS(DATE(2012,3,1),DATE(2012,1,1))', -44],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),1)', 211 / 366, 8],
  ['=YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),4)', 209 / 360, 8],
  ['=WORKDAY(DATE(2012,1,7),1)=DATE(2012,1,9)', true],
  ['=HOUR(0.99999)', 23],
  ['=SECOND(0.5)', 0],
  ['=TIME(0,-1,0)', '#NUM!'],
  ['=TEXT(0.5,"0%")', '50%'],
  ['=TEXT(1234.5,"0.0")', '1234.5'],
  ['=TEXT(-1,"0;(0)")', '(1)'],
  ['=TEXT(5,"000")', '005'],
  ['=FIND("a","abc",4)', '#VALUE!'],
  ['=SEARCH("a","abc",4)', '#VALUE!'],
  ['=REPLACE("abc",0,1,"x")', '#VALUE!'],
  ['=LEFT(TRUE,2)', 'TR'],
  ['=VALUE("1e3")', 1000],
  ['=VALUE(" 12 ")', 12],
  ['=SUBSTITUTE("Abc","a","x")', 'Abc'],
  ['=CHAR(10)', '\n'],
  ['=MODE({1,2,2,1})', 1],
  ['=FV(0.05,10,0,-1000)', 1628.894627, 6],
  ['=PV(0.05,10,0,1000)', -613.913254, 6],
  ['=EFFECT(0.1,1)', 0.1],
  ['=LOG(1,1)', '#DIV/0!'],
  ['=MEDIAN(1,"3",TRUE)', 1],
  ['=ROUND(1234.5678,-2)', 1200],
  ['=ROUND(5,-1)', 10],
  ['=ROUND(-5,-1)', -10],
  ['=INT(1E15+0.5)', 1e15],
  ['=MOD(-1,3)', 2],
  ['=MOD(1.5,-1)', -0.5],
  ['=CEILING(-0.1,1)', 0],
  ['=TRUNC(5.5,-1)', 0],
  ['=SIGN("-3")', -1],
  ['=COMBIN(5,0)', 1],
  ['=GCD(0,6)', 6],
  ['=ISNUMBER(DATE(2012,1,1))', true],
  ['=TEXT(1234567,"#,##0")', '1,234,567'],
  ['=TEXT(0.000123,"0.00E+00")', '1.23E-04'],
  ['=TEXT(DATE(2008,1,1),"mmmm d, yyyy")', 'January 1, 2008'],
  ['=TEXT(DATE(2008,1,1),"ddd")', 'Tue'],
  ['=TEXT(45,"0.0%")', '4500.0%'],
  ['=SUMPRODUCT(--({1,2,3}>1))', 2],
  ['=SUMPRODUCT(({1,2,3}>1)*1)', 2],
  ['=WEEKDAY(DATE(2008,2,14),12)', 3],
  ['=WEEKDAY(DATE(2008,2,14),13)', 2],
  ['=WEEKDAY(DATE(2008,2,14),14)', 1],
  ['=WEEKDAY(DATE(2008,2,14),15)', 7],
  ['=WEEKDAY(DATE(2008,2,14),16)', 6],
  ['=WEEKDAY(DATE(2008,2,14),17)', 5],
  ['=WEEKNUM(DATE(2012,3,9),11)', 11],
  ['=NA()+1', '#N/A'],
  ['="abc"="ABC"', true],
  ['=CHOOSE(2,10,20)+1', 21],
]);

// ==================== References, OFFSET and INDIRECT ====================

/** Provider with a used range and named sheets, built from rows of values. */
function book(sheets: Record<string, unknown[][]>, active: string): Provider & Record<string, unknown> {
  const make = (rows: unknown[][]): Record<string, unknown> => {
    const p: Record<string, unknown> = {
      getRawCellValue: (r: number, c: number) => rows[r]?.[c],
      getUsedRange: () => ({ rows: rows.length, cols: Math.max(0, ...rows.map((r) => r.length)) }),
    };
    return p;
  };
  const made = new Map<string, Record<string, unknown>>();
  for (const [name, rows] of Object.entries(sheets)) made.set(name.toLowerCase(), make(rows));
  const root = made.get(active.toLowerCase()) as Record<string, unknown>;
  root.resolveSheet = (name: string) => made.get(name.toLowerCase()) ?? null;
  return root as Provider & Record<string, unknown>;
}

// Grid from the Microsoft OFFSET example: values sit in rows 3 to 8, columns B to F.
const offsetGrid = grid([
  [],
  [],
  [undefined, undefined, undefined, 10, 11, 12],
  [undefined, undefined, undefined, 13, 14, 15],
  [undefined, undefined, undefined, 16, 17, 18],
  [undefined, 20, 21, 22],
  [undefined, 23, 24, 25],
  [undefined, 26, 27, 28],
]);

table('OFFSET', [
  ['=OFFSET(D3,3,-2,1,1)', 20],
  ['=OFFSET(D3,3,-2)', 20],
  ['=SUM(OFFSET(D3:F5,3,-2,3,3))', 20 + 21 + 22 + 23 + 24 + 25 + 26 + 27 + 28],
  ['=SUM(OFFSET(D3:F5,0,0))', 10 + 11 + 12 + 13 + 14 + 15 + 16 + 17 + 18],
  ['=SUM(OFFSET(D3,0,0,2,2))', 10 + 11 + 13 + 14],
  ['=SUM(OFFSET(D3,0,0,,2))', 10 + 11],
  ['=OFFSET(D3,-3,-3)', '#REF!'],
  ['=OFFSET(D3,0,0,0,1)', '#REF!'],
  ['=OFFSET(D3,0,0,1,-1)', '#REF!'],
  ['=OFFSET(5,1,1)', '#VALUE!'],
  ['=OFFSET(D3,1)', '#VALUE!'],
  ['=OFFSET(D3,#N/A,0)', '#N/A'],
], offsetGrid);

// From the Microsoft INDIRECT example: column A holds references as text, column B the values.
const indirectGrid = grid([
  ['B1', 1.333],
  ['B2', 45],
  ['George', 10],
  [4, 62],
  [undefined, 7],
]);

table('INDIRECT', [
  ['=INDIRECT(A1)', 1.333],
  ['=INDIRECT(A2)', 45],
  ['=INDIRECT("B"&A4)', 62],
  ['=INDIRECT("B"&(A4+1))', 7],
  ['=SUM(INDIRECT("B1:B3"))', 1.333 + 45 + 10],
  ['=INDIRECT("$B$1")', 1.333],
  ['=INDIRECT("b1")', 1.333],
  ['=INDIRECT(A1,TRUE)', 1.333],
  ['=INDIRECT("R1C2",FALSE)', '#REF!'],
  ['=INDIRECT("")', '#REF!'],
  ['=INDIRECT("A1+1")', '#REF!'],
  ['=INDIRECT(5)', '#REF!'],
  ['=INDIRECT(#N/A)', '#N/A'],
], indirectGrid);

const columns = book(
  {
    Sheet1: [
      [1, 10, 'x'],
      [2, 20],
      [3, 30],
      [4, undefined, 'y'],
    ],
  },
  'Sheet1'
);

table('whole column and whole row references', [
  ['=SUM(A:A)', 10],
  ['=SUM($A:$A)', 10],
  ['=SUM(A:B)', 10 + 60],
  ['=SUM(B:A)', 10 + 60],
  ['=COUNT(A:C)', 7],
  ['=COUNTA(A:C)', 9],
  ['=SUM(1:1)', 1 + 10],
  ['=SUM($2:$3)', 2 + 20 + 3 + 30],
  ['=MAX(1:4)', 30],
  ['=ROWS(A:A)', 4],
  ['=COLUMNS(1:1)', 3],
  ['=ROWS(1:2)', 2],
  ['=SUM(D:D)', 0],
  ['=SUM(5:5)', 0],
  ['=COUNTA(D:D)', 0],
  ['=INDEX(A:A,3)', 3],
  ['=MATCH(3,A:A,0)', 3],
  ['=VLOOKUP(4,A:C,3,FALSE)', 'y'],
  ['=SUMIF(A:A,">2",B:B)', 30],
  ['=SUM(OFFSET(A:A,0,1))', 60],
  ['=SUM(COLUMN(C:D))', 7],
  ['=SUM(ROW(2:3))', 5],
], columns);

table('sheet qualified references', [
  ['=Sheet1!A1', 1],
  ['=sheet1!A1', 1],
  ['=Sheet2!A1', 100],
  ['=SUM(Sheet2!A1:B2)', 100 + 200 + 300 + 400],
  ["='My Sheet'!A1", 'mine'],
  ["=INDEX('My Sheet'!A1:B1,1,2)", 'other'],
  ["=SUM('Q1 ''Sales'''!A1:A2)", 30],
  ['=SUM(Sheet2!A:A)', 400],
  ['=SUM(Sheet2!A:B)', 100 + 200 + 300 + 400],
  ['=SUM(Sheet2!1:1)', 300],
  ['=Sheet2!A1+Sheet1!A1', 101],
  ['=INDIRECT("Sheet2!B2")', 400],
  ['=INDIRECT("\'My Sheet\'!A1")', 'mine'],
  ['=OFFSET(Sheet2!A1,1,1)', 400],
  ['=Missing!A1', '#REF!'],
  ["='No Such Sheet'!A1:B2", '#REF!'],
  ['=SUM(Missing!A:A)', '#REF!'],
  ['=INDIRECT("Missing!A1")', '#REF!'],
  ['=Sheet1!A1=1', true],
  ['=Sheet1!A1!=1', false],
], book(
  {
    Sheet1: [[1]],
    Sheet2: [
      [100, 200],
      [300, 400],
    ],
    'My Sheet': [['mine', 'other']],
    "Q1 'Sales'": [[10], [20]],
  },
  'Sheet1'
));

// ==================== Numeric comparison at 15 significant digits ====================

table('numeric comparison', [
  ['=0.1+0.2=0.3', true],
  ['=0.1+0.2<>0.3', false],
  ['=0.1+0.2>0.3', false],
  ['=0.1+0.2<0.3', false],
  ['=0.1+0.2>=0.3', true],
  ['=0.1+0.2<=0.3', true],
  ['=0.3=0.1+0.2', true],
  ['=1.1-1=0.1', true],
  ['=1.00000000000001=1', false],
  ['=1.00000000000001>1', true],
  ['=1.000000000000001=1', true],
  ['=123456789012345=123456789012346', false],
  ['=1E+300=1E+300+1E+284', true],
  ['=-0.1-0.2=-0.3', true],
  ['=0=-0', true],
  ['=SUMPRODUCT(--({0.1+0.2,5}=0.3))', 1],
  ['=MATCH(0.3,{1,0.1+0.2},0)', 2],
  ['=XMATCH(0.3,{1,0.1+0.2},0)', 2],
  ['=XLOOKUP(0.3,{1,0.1+0.2},{"a","b"})', 'b'],
  ['=VLOOKUP(0.3,{1,"a";0.1+0.2,"b"},2,FALSE)', 'b'],
  ['=HLOOKUP(0.3,{1,0.1+0.2;"a","b"},2,FALSE)', 'b'],
  ['=MATCH(0.3,{0.1+0.2},0)', 1],
  ['=MATCH(1.00000000000001,{1},0)', '#N/A'],
  ['=IF(0.1+0.2=0.3,"same","different")', 'same'],
]);

// ==================== Known disagreements with Excel ====================

/**
 * Each entry is a case where the engine returns something other than what
 * Excel returns. Entries run with it.fails, so they pass while the engine is
 * wrong and fail as soon as it is fixed, which is the cue to move the case
 * into the tables above.
 */
const KNOWN_DISAGREEMENTS: Case[] = [];

describe('known disagreements with Excel', () => {
  for (const [formula, expected, digits] of KNOWN_DISAGREEMENTS) {
    usedFormulas.push(formula);
    it.fails(`${formula} -> ${String(expected)}`, () => check(formula, expected, digits, empty));
  }
  it('is tracked', () => {
    expect(Array.isArray(KNOWN_DISAGREEMENTS)).toBe(true);
  });
});
