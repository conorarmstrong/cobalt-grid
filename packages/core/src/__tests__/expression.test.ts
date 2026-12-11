import { describe, it, expect } from 'vitest';
import { compileExpression } from '../index';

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
