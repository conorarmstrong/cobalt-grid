import { describe, it, expect, afterEach } from 'vitest';
import { computeSmartFill, coercePastedValue, type CellRange, type ColumnDef } from '../index';

const range = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { rowIndex: r1, colIndex: c1 },
  end: { rowIndex: r2, colIndex: c2 },
});

const fillDown = (src: unknown[], extra: number) => {
  const grid = [...src, ...Array(extra).fill(null)];
  const out = computeSmartFill(range(0, 0, src.length - 1, 0), range(0, 0, src.length + extra - 1, 0), (r) => grid[r]);
  return out.sort((a, b) => a.rowIndex - b.rowIndex).map((o) => o.value);
};

const dateCol: ColumnDef = { key: 'k', title: 'K', dataType: 'date' };

describe('audit: smart fill of numeric strings', () => {
  it('continues negative numeric strings', () => {
    expect(fillDown(['-3', '-2', '-1'], 3)).toEqual(['0', '1', '2']);
    expect(fillDown(['-2', '-1'], 3)).toEqual(['0', '1', '2']);
  });

  it('does not corrupt digit runs beyond safe integer range', () => {
    const out = fillDown(['ID9007199254740993'], 2);
    expect(out).not.toContain('ID9007199254740992');
    expect(out).toEqual(['ID9007199254740993', 'ID9007199254740993']);
  });
});

describe('audit: date paste', () => {
  const origTZ = process.env.TZ;
  afterEach(() => {
    if (origTZ === undefined) delete process.env.TZ;
    else process.env.TZ = origTZ;
  });

  it('leaves letters-plus-digits text unchanged', () => {
    for (const s of ['Room 5', 'foo 12', 'Item 3', 'x 2020']) {
      expect(coercePastedValue(s, dateCol)).toBe(s);
    }
  });

  it('keeps the calendar date of a zone-less datetime east of UTC', () => {
    process.env.TZ = 'Europe/Helsinki';
    expect(coercePastedValue('2024-03-05T00:30:00', dateCol)).toBe('2024-03-05');
  });

  it('keeps the calendar date of a zone-less datetime west of UTC', () => {
    process.env.TZ = 'America/Los_Angeles';
    expect(coercePastedValue('2024-03-05T23:30:00', dateCol)).toBe('2024-03-05');
  });
});
