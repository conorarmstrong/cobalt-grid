import { describe, it, expect } from 'vitest';
import { type ColumnDef, type GridRow, type PivotConfig } from '../index';
import { buildPivotTable } from '../enterprise-engine.js';

interface Sale {
  id: string;
  region: string | null;
  revenue: number;
}

const mk = (data: Sale): GridRow<Sale> => ({ id: data.id, data, kind: 'data' });

const cols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];

const cfg: PivotConfig = {
  enabled: true,
  rowGroupColumns: ['region'],
  pivotColumns: [],
  valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
  showRowTotals: false,
  showGrandTotal: false,
};

describe('audit: pivot row ids', () => {
  it('gives a null group and the literal "(Blank)" distinct row ids', () => {
    const res = buildPivotTable(
      [mk({ id: '1', region: null, revenue: 1 }), mk({ id: '2', region: '(Blank)', revenue: 2 })],
      cols,
      cfg
    );
    expect(res.rows).toHaveLength(2);
    const ids = res.rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(2);
  });
});
