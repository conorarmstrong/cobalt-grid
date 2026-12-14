import { describe, it, expect } from 'vitest';
import { compileExpression, registerExpressionFunction, registerExpressionOperator } from '../index';

const cols: Record<string, unknown> = { price: 10, qty: 3, name: 'Ada', empty: '', txt: 'abc', age: 20 };
const resolve = (n: string) => {
  const hit = Object.keys(cols).find((k) => k.toLowerCase() === n.toLowerCase());
  return hit;
};
const calc = (src: string, values: Record<string, unknown> = cols): unknown => {
  const c = compileExpression(src, resolve);
  if (!c.ok) throw new Error(`problem ${c.problem.code}`);
  return c.evaluate((k) => values[k]);
};

describe('expressions', () => {
  it('does arithmetic with the usual precedence', () => {
    expect(calc('{price} * {qty}')).toBe(30);
    expect(calc('1 + 2 * 3')).toBe(7);
    expect(calc('(1 + 2) * 3')).toBe(9);
    expect(calc('2 ^ 3 ^ 2')).toBe(512);
    expect(calc('-{qty} + 5')).toBe(2);
    expect(calc('7 % 4')).toBe(3);
    expect(calc('1.5e1 + .5')).toBe(15.5);
  });
  it('treats blanks as zero in sums and reads numeric text', () => {
    expect(calc('{empty} + 1')).toBe(1);
    expect(calc('"4" + 1')).toBe(5);
    expect(calc('{txt} + 1')).toBe('#VALUE!');
  });
  it('compares, joins and branches', () => {
    expect(calc('{price} > 5')).toBe(true);
    expect(calc('{name} = "ada"')).toBe(true);
    expect(calc('{name} <> "bob"')).toBe(true);
    expect(calc('{name} & " is " & {age}')).toBe('Ada is 20');
    expect(calc('IF({age} >= 18, "adult", "minor")')).toBe('adult');
    expect(calc('AND({age} > 1, {price} < 5)')).toBe(false);
    expect(calc('OR({age} > 100, {price} = 10)')).toBe(true);
  });
  it('has the common functions', () => {
    expect(calc('ROUND(2.567, 2)')).toBe(2.57);
    expect(calc('ROUND(-2.5)')).toBe(-3);
    expect(calc('MAX({price}, {qty}, 4)')).toBe(10);
    expect(calc('SUM(1, 2, 3)')).toBe(6);
    expect(calc('AVERAGE(2, 4)')).toBe(3);
    expect(calc('UPPER(LEFT({name}, 2))')).toBe('AD');
    expect(calc('RIGHT("hello", 2)')).toBe('lo');
    expect(calc('LEN("héllo")')).toBe(5);
    expect(calc('MOD(-1, 3)')).toBe(2);
    expect(calc('ISBLANK({empty})')).toBe(true);
  });
  it('shows failures as error texts, and IFERROR catches them', () => {
    expect(calc('1 / 0')).toBe('#DIV/0!');
    expect(calc('SQRT(-1)')).toBe('#NUM!');
    expect(calc('IFERROR(1 / 0, "none")')).toBe('none');
    expect(calc('{price}', { price: '#DIV/0!' })).toBe('#DIV/0!');
    expect(calc('IF(true, 1, 1/0)')).toBe(1);
  });
  it('reports what it cannot read, and never throws', () => {
    const bad = (s: string) => {
      const c = compileExpression(s, resolve);
      return c.ok ? 'ok' : c.problem.code;
    };
    expect(bad('')).toBe('empty');
    expect(bad('   ')).toBe('empty');
    expect(bad('1 +')).toBe('syntax');
    expect(bad('(1')).toBe('syntax');
    expect(bad('"open')).toBe('syntax');
    expect(bad('{nope}')).toBe('unknownColumn');
    expect(bad('FOO(1)')).toBe('unknownFunction');
    expect(bad('1 2')).toBe('syntax');
    expect(bad('x')).toBe('syntax');
    expect(bad('1 # 2')).toBe('syntax');
    expect(bad('('.repeat(200) + '1' + ')'.repeat(200))).toBe('tooDeep');
    expect(bad('1+'.repeat(400) + '1')).toBe('tooLong');
  });
  it('lists the columns it reads', () => {
    const c = compileExpression('{price} * {Qty} + {price}', resolve);
    expect(c.ok && c.refs.sort()).toEqual(['price', 'qty']);
  });
  it('cannot reach the page: no globals, no constructors, no code', () => {
    for (const s of ['constructor', 'process.exit()', 'this', 'alert(1)', '__proto__', '[].constructor', 'Function("return 1")()']) {
      expect(compileExpression(s, resolve).ok).toBe(false);
    }
    expect(compileExpression('{__proto__}', resolve).ok).toBe(false);
    expect(compileExpression('{constructor}', resolve).ok).toBe(false);
  });
});

describe('registered functions and operators', () => {
  it('calls a function of your own, without regard to case, and removes it', () => {
    const off = registerExpressionFunction('double', (x) => Number(x) * 2);
    expect(calc('DOUBLE({qty}) + 1')).toBe(7);
    expect(calc('double(2)')).toBe(4);
    off();
    expect(compileExpression('double(2)', resolve).ok).toBe(false);
  });
  it('lets a function replace a built-in one but not IF', () => {
    const off = registerExpressionFunction('abs', () => 'mine');
    expect(calc('ABS(-3)')).toBe('mine');
    off();
    expect(calc('ABS(-3)')).toBe(3);
    expect(() => registerExpressionFunction('if', () => 1)).toThrow();
    expect(() => registerExpressionFunction('1x', () => 1)).toThrow();
  });
  it('turns a thrown error into #VALUE! and passes returned error text on', () => {
    const a = registerExpressionFunction('boom', () => {
      throw new Error('x');
    });
    const b = registerExpressionFunction('na', () => '#N/A');
    expect(calc('boom()')).toBe('#VALUE!');
    expect(calc('na() + 1')).toBe('#N/A');
    expect(calc('IFERROR(na(), 5)')).toBe(5);
    a();
    b();
  });
  it('adds a word operator at a level', () => {
    const off = registerExpressionOperator('contains', { level: 'compare', apply: (a, b) => String(a).includes(String(b)) });
    expect(calc('{name} CONTAINS "d"')).toBe(true);
    expect(calc('{name} contains "z"')).toBe(false);
    // Binds like a comparison, so it is looser than `&`
    expect(calc('{name} & "x" contains "dax"')).toBe(true);
    expect(calc('{name} contains "d" & "x"')).toBe(false);
    off();
    expect(compileExpression('{name} contains "d"', resolve).ok).toBe(false);
  });
  it('adds a symbol operator and reads the longest symbol', () => {
    const a = registerExpressionOperator('<=>', { level: 'compare', apply: (x, y) => Math.sign(Number(x) - Number(y)) });
    const b = registerExpressionOperator('**', { level: 'power', apply: (x, y) => Math.pow(Number(x), Number(y)) });
    const c = registerExpressionOperator('+-', { level: 'add', apply: (x, y) => Number(x) + Number(y) - 1 });
    expect(calc('{price} <=> {qty}')).toBe(1);
    expect(calc('2 ** 3 ** 2')).toBe(512);
    expect(calc('1 +- 5 * 2')).toBe(10);
    // The built-in `<=` still reads as before
    expect(calc('1 <= 2')).toBe(true);
    a();
    b();
    c();
    expect(compileExpression('1 <=> 2', resolve).ok).toBe(false);
  });
  it('refuses a built-in symbol, a bad symbol and a bad level', () => {
    const apply = () => 1;
    expect(() => registerExpressionOperator('+', { level: 'add', apply })).toThrow();
    expect(() => registerExpressionOperator('a b', { level: 'add', apply })).toThrow();
    expect(() => registerExpressionOperator('"', { level: 'add', apply })).toThrow();
    expect(() => registerExpressionOperator('foo', { level: 'nope' as 'add', apply })).toThrow();
  });
  it('keeps a name that opens a call as a function', () => {
    const f = registerExpressionFunction('has', () => 'fn');
    const o = registerExpressionOperator('has', { level: 'compare', apply: () => 'op' });
    expect(calc('has(1)')).toBe('fn');
    expect(calc('1 has 2')).toBe('op');
    f();
    o();
  });
});

describe('expression comparison edge cases', () => {
  const calc = (src: string, values: Record<string, unknown> = {}): unknown => {
    const c = compileExpression(src, (n) => Object.keys(values).find((k) => k === n.toLowerCase()));
    if (!c.ok) throw new Error(`problem ${c.problem.code}`);
    return c.evaluate((k) => values[k]);
  };
  const d1 = new Date(2026, 0, 1);
  const d2 = new Date(2026, 0, 2);
  it('compares dates by time and bigints as integers', () => {
    expect(calc('{a} = {a}', { a: d1 })).toBe(true);
    expect(calc('{a} > {a}', { a: d1 })).toBe(false);
    expect(calc('{a} > {b}', { a: d2, b: d1 })).toBe(true);
    expect(calc('{a} < {b}', { a: d2, b: d1 })).toBe(false);
    expect(calc('{a} = {b}', { a: 2n, b: 2n })).toBe(true);
    expect(calc('{a} > {b}', { a: 2n, b: 10n })).toBe(false);
    expect(calc('{a} < {b}', { a: 2n, b: 10n })).toBe(true);
  });
  it('stops on an error value on either side of a text comparison', () => {
    // A column reference to an error already stops. These reach the comparison as text values.
    expect(calc('"#DIV/0!" = "ok"')).toBe('#DIV/0!');
    expect(calc('"ok" = "#DIV/0!"')).toBe('#DIV/0!');
    expect(calc('"ok" & "" = "#N/A" & ""')).toBe('#N/A');
  });
  it('treats other text that starts with # as plain text in IF', () => {
    expect(calc('IF("#sku", 1, 0)')).not.toBe('#sku');
    expect(calc('IF({a}, 1, 0)', { a: '#N/A' })).toBe('#N/A');
  });
});
