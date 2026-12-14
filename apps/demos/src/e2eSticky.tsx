// A page for the browser test in e2e/sticky-scroll.spec.ts: a grid grouped two levels deep, with sticky group rows and sticky totals.
// It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';

type Row = { id: number; region: string; city: string; amount: number };
const rows: Row[] = Array.from({ length: 240 }, (_, i) => ({ id: i, region: `R${Math.floor(i / 120)}`, city: `C${Math.floor(i / 30)}`, amount: i }));
const columns: CobaltGridColumn<Row>[] = [
  { key: 'region', title: 'Region' },
  { key: 'city', title: 'City' },
  { key: 'amount', title: 'Amount', dataType: 'number', aggFunc: 'sum' },
];

const apiRef: { current: CobaltGridApi<Row> | null } = { current: null };
(window as unknown as { __api: typeof apiRef }).__api = apiRef;

createRoot(document.getElementById('root')!).render(
  <div style={{ width: 800 }}>
    <CobaltGrid<Row>
      rows={rows}
      columns={columns}
      getRowId={(r) => r.id}
      height={400}
      rowHeight={30}
      apiRef={apiRef}
      showToolbar={false}
      showStatusBar={false}
      grouping={{ columns: ['region', 'city'], expandedGroups: {}, defaultExpanded: true }}
      groupTotals="bottom"
      stickyGroupRows
      stickyGroupTotals
    />
  </div>
);
