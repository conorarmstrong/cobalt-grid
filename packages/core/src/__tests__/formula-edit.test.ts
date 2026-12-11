import { describe, expect, it } from 'vitest';
import {
  callContext,
  editRefText,
  findEditRefs,
  pointInto,
  pointSlot,
  signatureArg,
  signatureText,
  suggestNames,
} from '../internal/formula-edit.js';

describe('findEditRefs', () => {
  it('finds cells and ranges and skips strings, numbers and function names', () => {
    const refs = findEditRefs('=SUM(A1:B2, "C3") + LOG10(5) + 1E3 + $D$4');
    expect(refs.map((r) => [r.r0, r.c0, r.r1, r.c1])).toEqual([
      [0, 0, 1, 1],
      [3, 3, 3, 3],
    ]);
  });
  it('gives the same cells the same colour and cycles through six', () => {
    const refs = findEditRefs('=A1+B1+A1+C1+D1+E1+F1+G1');
    expect(refs[0].colour).toBe(refs[2].colour);
    expect(refs.map((r) => r.colour)).toEqual([0, 1, 0, 2, 3, 4, 5, 0]);
  });
  it('finds whole columns and ignores other sheets', () => {
    const refs = findEditRefs('=SUM(B:B)+Sheet2!A1');
    expect(refs).toHaveLength(1);
    expect(refs[0].c0).toBe(1);
    expect(refs[0].r1).toBeGreaterThan(1e6);
  });
  it('names nothing in plain text', () => {
    expect(findEditRefs('A1')).toEqual([]);
  });
});

describe('pointSlot and pointInto', () => {
  it('accepts a click after an operator, bracket or comma', () => {
    for (const t of ['=', '=1+', '=SUM(', '=IF(A1,', '=A1 * ']) {
      expect(pointSlot(t, t.length, t.length)).toEqual({ start: t.length, end: t.length });
    }
  });
  it('refuses after an operand, in a string and in plain text', () => {
    expect(pointSlot('=A1', 3, 3)).toEqual({ start: 1, end: 3 });
    expect(pointSlot('=1', 2, 2)).toBeNull();
    expect(pointSlot('="a+', 4, 4)).toBeNull();
    expect(pointSlot('5+', 2, 2)).toBeNull();
  });
  it('replaces a reference it put there', () => {
    const first = pointInto('=SUM(', { start: 5, end: 5 }, 'A1');
    expect(first).toEqual({ text: '=SUM(A1', start: 5, end: 7 });
    const slot = pointSlot(first.text, first.start, first.end);
    expect(pointInto(first.text, slot!, 'A1:B3').text).toBe('=SUM(A1:B3');
  });
  it('writes a range from any corner order', () => {
    expect(editRefText(2, 1, 0, 0)).toBe('A1:B3');
    expect(editRefText(0, 27)).toBe('AB1');
  });
});

describe('callContext and suggestions', () => {
  it('reads the name being typed', () => {
    const c = callContext('=SU', 3);
    expect(c.prefix).toBe('SU');
    expect(c.prefixStart).toBe(1);
  });
  it('does not take letters of a reference or a number', () => {
    expect(callContext('=A1B', 4).prefix).toBe('');
    expect(callContext('=1E', 3).prefix).toBe('');
  });
  it('finds the function and argument', () => {
    expect(callContext('=IF(A1, SUM(B1,', 15)).toMatchObject({ fn: 'SUM', arg: 1 });
    expect(callContext('=IF(A1, SUM(B1), ', 17)).toMatchObject({ fn: 'IF', arg: 2 });
    expect(callContext('=IF("a,b",', 10)).toMatchObject({ fn: 'IF', arg: 1 });
  });
  it('is quiet inside a string', () => {
    expect(callContext('="SU', 4).prefix).toBe('');
  });
  it('suggests by prefix', () => {
    expect(suggestNames('su', ['ABS', 'SUM', 'SUMIF', 'SUBSTITUTE'])).toEqual(['SUM', 'SUMIF', 'SUBSTITUTE']);
    expect(suggestNames('SUM', ['SUM', 'SUMIF'])).toEqual(['SUMIF']);
    expect(suggestNames('', ['SUM'])).toEqual([]);
  });
  it('shows a signature and the argument', () => {
    expect(signatureText('vlookup')).toBe('VLOOKUP(lookup_value, table, column_index, [range_lookup])');
    expect(signatureText('NOPE')).toBeNull();
    expect(signatureArg('SUM', 5)).toBe(1);
    expect(signatureArg('IF', 5)).toBe(-1);
  });
});
