import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Account {
  id: number;
  company: string;
  arr: number;
  growth: number;
  trend: number[];
}

const columns: CobaltGridColumn<Account>[] = [
  { key: 'company', title: 'Company', pinned: 'left', flex: 1 },
  { key: 'arr', title: 'ARR', dataType: 'currency', editable: true },
  { key: 'growth', title: 'Growth', dataType: 'percent' },
  { key: 'trend', title: 'Trend', dataType: 'sparkline' },
];

const rows: Account[] = [
  { id: 1, company: 'Northstar', arr: 184000, growth: 0.21, trend: [4, 6, 5, 9, 12] },
  { id: 2, company: 'Harbour', arr: 64000, growth: -0.04, trend: [9, 8, 8, 7, 6] },
  { id: 3, company: 'Linden', arr: 97500, growth: 0.11, trend: [3, 4, 6, 6, 7] },
  { id: 4, company: 'Marlow', arr: 41200, growth: 0.07, trend: [5, 5, 6, 5, 7] },
  { id: 5, company: 'Quayside', arr: 152300, growth: 0.33, trend: [2, 4, 7, 9, 14] },
];

export function App() {
  return (
    <CobaltGrid<Account>
      rows={rows}
      columns={columns}
      theme="alpine"
      height={360}
      showFloatingFilters
      enableRowSelection
    />
  );
}
