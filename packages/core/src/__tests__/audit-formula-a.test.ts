import { describe, it, expect } from 'vitest';
import { FormulaEngine, isFormulaError } from '../formula-engine';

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
