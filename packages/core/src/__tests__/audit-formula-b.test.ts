import { describe, it, expect } from 'vitest';
import { FormulaEngine, isFormulaError } from '../formula-engine';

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
