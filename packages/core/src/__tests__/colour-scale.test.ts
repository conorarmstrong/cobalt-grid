import { describe, expect, it } from 'vitest';
import {
  colourScaleColour,
  colourScaleDomain,
  colourScaleGradient,
  compileColourScales,
  isColourScale,
  type ColourScale,
  type ColumnDef,
  type GridRow,
} from '../index';

type Rec = { n: unknown; m: unknown };
const two: ColourScale = { id: 'a', colours: ['#000000', '#ffffff'] };
const three: ColourScale = { id: 'b', colours: ['#ff0000', '#ffff00', '#00ff00'] };

describe('colourScaleDomain', () => {
  it('runs from the smallest to the largest number, skipping everything else', () => {
    expect(colourScaleDomain(two, [3, 'x', null, 9, NaN, 5, Infinity])).toEqual({ min: 3, max: 9 });
    expect(colourScaleDomain(two, ['a', null])).toBeNull();
  });
  it('takes fixed ends', () => {
    expect(colourScaleDomain({ ...two, min: 0, max: 100 }, [3, 9])).toEqual({ min: 0, max: 100 });
  });
  it('puts the middle of three colours at the median, the halfway point or a number', () => {
    expect(colourScaleDomain(three, [1, 2, 9])).toEqual({ min: 1, mid: 2, max: 9 });
    expect(colourScaleDomain(three, [1, 2, 3, 10])).toEqual({ min: 1, mid: 2.5, max: 10 });
    expect(colourScaleDomain({ ...three, mid: 'mid' }, [0, 2, 10])).toEqual({ min: 0, mid: 5, max: 10 });
    expect(colourScaleDomain({ ...three, mid: 4 }, [0, 10])).toEqual({ min: 0, mid: 4, max: 10 });
    expect(colourScaleDomain({ ...three, mid: 99 }, [0, 10])).toEqual({ min: 0, mid: 10, max: 10 });
  });
});

describe('colourScaleColour', () => {
  it('blends two colours', () => {
    const d = { min: 0, max: 10 };
    expect(colourScaleColour(two, d, 0)).toBe('#000000');
    expect(colourScaleColour(two, d, 10)).toBe('#ffffff');
    expect(colourScaleColour(two, d, 5)).toBe('#808080');
  });
  it('holds the end colours outside the domain', () => {
    const d = { min: 0, max: 10 };
    expect(colourScaleColour(two, d, -5)).toBe('#000000');
    expect(colourScaleColour(two, d, 50)).toBe('#ffffff');
  });
  it('passes through the middle colour of three', () => {
    const d = { min: 0, mid: 4, max: 10 };
    expect(colourScaleColour(three, d, 0)).toBe('#ff0000');
    expect(colourScaleColour(three, d, 4)).toBe('#ffff00');
    expect(colourScaleColour(three, d, 10)).toBe('#00ff00');
    expect(colourScaleColour(three, d, 2)).toBe('#ff8000');
    expect(colourScaleColour(three, d, 7)).toBe('#80ff00');
  });
  it('reads short hex, and a scale whose ends are equal does not divide by zero', () => {
    expect(colourScaleColour({ id: 'c', colours: ['#f00', '#00f'] }, { min: 5, max: 5 }, 5)).toBe('#0000ff');
    expect(colourScaleColour({ id: 'c', colours: ['#f00', '#00f'] }, { min: 5, max: 5 }, 4)).toBe('#ff0000');
  });
  it('runs downwards when min is above max', () => {
    expect(colourScaleColour(two, { min: 10, max: 0 }, 10)).toBe('#000000');
    expect(colourScaleColour(two, { min: 10, max: 0 }, 0)).toBe('#ffffff');
  });
});

describe('isColourScale and gradient', () => {
  it('needs an id and two or three hex colours', () => {
    expect(isColourScale(two)).toBe(true);
    expect(isColourScale({ id: 'x', colours: ['red', 'blue'] })).toBe(false);
    expect(isColourScale({ id: 'x', colours: ['#fff'] })).toBe(false);
    expect(isColourScale({ colours: ['#fff', '#000'] })).toBe(false);
    expect(isColourScale(null)).toBe(false);
  });
  it('draws a gradient across the colours', () => {
    expect(colourScaleGradient(three)).toBe('linear-gradient(to right, #ff0000, #ffff00, #00ff00)');
    expect(colourScaleGradient(two, 'to top')).toBe('linear-gradient(to top, #000000, #ffffff)');
    expect(colourScaleGradient({ id: 'x', colours: ['red', 'blue'] })).toBe('');
  });
});

describe('compileColourScales', () => {
  const columns = [
    { key: 'n', title: 'N' },
    { key: 'm', title: 'M' },
  ] as ColumnDef<Rec>[];
  const row = (id: number, n: unknown, m: unknown, kind?: string) => ({ id, data: { n, m }, ...(kind ? { kind } : {}) }) as unknown as GridRow<Rec>;
  const rows = [row(1, 0, 'a'), row(2, 10, 5), row(3, 5, 5)];

  it('shades each number of a column and gives a text colour that reads on it', () => {
    const f = compileColourScales([two], columns, rows);
    expect(f(rows[0], columns[0])).toEqual({ backgroundColor: '#000000', color: '#ffffff' });
    expect(f(rows[1], columns[0])).toEqual({ backgroundColor: '#ffffff', color: '#000000' });
    expect(f(rows[2], columns[0])).toEqual({ backgroundColor: '#808080', color: '#000000' });
  });
  it('leaves cells with no number alone and works each column on its own', () => {
    const f = compileColourScales([two], columns, rows);
    expect(f(rows[0], columns[1])).toBeUndefined();
    expect(f(rows[1], columns[1])?.backgroundColor).toBe('#ffffff');
  });
  it('limits a scale to its columns, and skips group rows and bad scales', () => {
    const f = compileColourScales([{ ...two, columns: ['m'] }, { id: 'bad', colours: ['x', 'y'] as never }], columns, rows);
    expect(f(rows[1], columns[0])).toBeUndefined();
    expect(f(rows[1], columns[1])).toBeDefined();
    expect(f(row(9, 1, 1, 'group'), columns[1])).toBeUndefined();
  });
  it('lets a later scale win on a column', () => {
    const f = compileColourScales([two, { ...two, id: 'later', colours: ['#ff0000', '#ff0000'] }], columns, rows);
    expect(f(rows[1], columns[0])?.backgroundColor).toBe('#ff0000');
  });
});
