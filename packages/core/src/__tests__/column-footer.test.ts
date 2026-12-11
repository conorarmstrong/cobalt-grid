import { describe, it, expect } from 'vitest';
import { computeColumnFooters, hasColumnFooters, type ColumnDef, type GridRow } from '../index';

interface Sale {
  region: string;
  revenue: number;
}
const rows: GridRow<Sale>[] = [
  { id: 1, data: { region: 'A', revenue: 100 } },
  { id: 2, data: { region: 'B', revenue: 50 } },
  { id: 3, data: { region: 'A', revenue: 25 }, kind: 'group' },
];

describe('column footers', () => {
  it('knows when no column has one', () => {
    expect(hasColumnFooters<Sale>([{ key: 'region', title: 'R' }])).toBe(false);
    expect(hasColumnFooters<Sale>([{ key: 'region', title: 'R', footer: 'x' }])).toBe(true);
  });

  it('shows a plain label', () => {
    const cols: ColumnDef<Sale>[] = [{ key: 'region', title: 'R', footer: 'Total' }, { key: 'revenue', title: 'V' }];
    expect(computeColumnFooters(cols, rows)).toEqual([{ text: 'Total', value: undefined }, null]);
  });

  it('aggregates data rows only, and formats like the column', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'revenue', title: 'V', dataType: 'currency', currency: 'EUR', locale: 'en-IE', footer: { aggFunc: 'sum' } },
    ];
    const [cell] = computeColumnFooters(cols, rows);
    expect(cell?.value).toBe(150);
    expect(cell?.text).toContain('150');
    expect(cell?.text).toContain('€');
  });

  it('puts the label before the value and lets format replace the value text', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'revenue', title: 'V', footer: { aggFunc: 'count', label: 'Rows:' } },
      { key: 'revenue', title: 'V', footer: { aggFunc: 'max', format: ({ value }) => `top ${String(value)}` } },
    ];
    const cells = computeColumnFooters(cols, rows);
    expect(cells[0]?.text).toBe('Rows: 2');
    expect(cells[1]?.text).toBe('top 100');
  });

  it('does not aggregate when told the rows are partial, and survives a throwing format', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'revenue', title: 'V', footer: { aggFunc: 'sum', label: 'Sum' } },
      {
        key: 'revenue',
        title: 'V',
        footer: {
          format: () => {
            throw new Error('x');
          },
        },
      },
    ];
    const cells = computeColumnFooters(cols, rows, { aggregate: false });
    expect(cells[0]).toEqual({ text: 'Sum', value: undefined });
    expect(cells[1]?.text).toBe('');
  });
});
