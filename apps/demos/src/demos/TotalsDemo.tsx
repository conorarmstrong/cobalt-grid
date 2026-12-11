import React from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface Sale {
  id: number;
  region: string;
  amount: number;
}

const REGIONS = ['Europe', 'Americas', 'Asia'];
const ROWS: Sale[] = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, region: REGIONS[i % 3], amount: i + 1 }));

const COLUMNS: CobaltGridColumn<Sale>[] = [
  { key: 'region', title: 'Region', width: 180 },
  { key: 'amount', title: 'Amount', width: 140, dataType: 'number', aggFunc: 'sum' },
];

/** Group totals at the bottom of each open group and a grand total pinned to the bottom. */
export const TotalsDemo: React.FC = () => (
  <div style={{ padding: 16 }}>
    <CobaltGrid<Sale>
      theme="obsidian"
      columns={COLUMNS}
      rows={ROWS}
      grouping={{ columns: ['region'], expandedGroups: {}, defaultExpanded: true }}
      groupTotals="bottom"
      grandTotal="bottom"
      height={420}
    />
  </div>
);
