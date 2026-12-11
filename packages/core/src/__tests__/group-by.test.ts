import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface R {
  id: string;
  when: string | Date | null;
  amount: number;
}
const rows: R[] = [
  { id: '1', when: '2024-01-15', amount: 10 },
  { id: '2', when: '2024-03-02', amount: 20 },
  { id: '3', when: new Date(2024, 1, 20), amount: 30 },
  { id: '4', when: '2025-12-31', amount: 40 },
  { id: '5', when: null, amount: 50 },
  { id: '6', when: 'not a date', amount: 60 },
];

function make(groupBy: ColumnDef<R>['groupBy']) {
  const columns: ColumnDef<R>[] = [
    { key: 'when', title: 'When', dataType: 'date', groupBy },
    { key: 'amount', title: 'Amount', dataType: 'number', aggFunc: 'sum' },
  ];
  const e = new GridEngine<R>({ rows, columns, grouping: { columns: ['when'], expandedGroups: {}, defaultExpanded: false } });
  e.registerPipelineHook(createEnterprisePipelineHook<R>());
  return e;
}
const groups = (e: GridEngine<R>) => e.getState().visibleRows.map((r) => `${String(r.groupValue)}=${(r.data as unknown as R).amount}:${r.groupChildCount}`);

describe('groupBy on a column', () => {
  it('groups by year', () => {
    expect(groups(make('year'))).toEqual(['2024=60:3', '2025=40:1', '(Blank)=110:2']);
  });
  it('groups by quarter', () => {
    expect(groups(make('quarter'))).toEqual(['2024 Q1=60:3', '2025 Q4=40:1', '(Blank)=110:2']);
  });
  it('groups by month, and keys stay stable', () => {
    const e = make('month');
    expect(groups(e)).toEqual(['2024-01=10:1', '2024-03=20:1', '2024-02=30:1', '2025-12=40:1', '(Blank)=110:2']);
    expect(e.getState().visibleRows[0].groupKey).toBe('when=2024-01');
  });
  it('groups by a function of the value and the row', () => {
    const e = make((v, row) => (row.data.amount >= 40 ? 'big' : typeof v === 'string' ? 'text' : 'other'));
    expect(groups(e)).toEqual(['text=30:2', 'other=30:1', 'big=150:3']);
  });
  it('is unchanged without groupBy', () => {
    expect(make(undefined).getState().visibleRows).toHaveLength(6);
  });
});
