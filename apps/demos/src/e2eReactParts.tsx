// A page for the browser tests in e2e/react-parts.spec.ts. It is not part of the demos.
// `?f=` picks the feature to turn on: toolbar, pager, statusbar, sidebar, menus, find, export, rowdrag, detail, chart, formulabar or autoheight.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '@cobalt-grid/react';

type Row = { id: number; name: string; team: string; qty: number; total: number };
const params = new URLSearchParams(location.search);
const features = new Set((params.get('f') ?? '').split(',').filter(Boolean));
const rows: Row[] = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  name: `Name ${i + 1}`,
  team: i % 2 ? 'red' : 'blue',
  qty: i * 3,
  total: i * 7,
}));

function featureProps(): Partial<CobaltGridProps<Row>> {
  return {
    showToolbar: features.has('toolbar') || features.has('chart'),
    showStatusBar: features.has('statusbar') || features.has('pager'),
    showFormulaBar: features.has('formulabar'),
    enableFormulas: features.has('formulabar'),
    enableFind: features.has('find'),
    enableRowDrag: features.has('rowdrag'),
    ...(features.has('pager') && { pagination: { enabled: true, pageSize: 10, pageIndex: 0 }, pageButtons: true, pageSizes: [10, 20, 'all' as const] }),
    ...(features.has('sidebar') && { sideBar: { open: 'columns' as const } }),
    ...(features.has('detail') && {
      renderDetailRow: (row: { data: Row }) => <div className="e2e-detail">Detail of {row.data.name}</div>,
      masterDetail: { enabled: true },
      expandedDetailRows: [2],
    }),
  };
}

function Page() {
  return (
    <div style={{ width: 900 }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={[
          // With `autoheight` the names wrap in a narrow column, so rows are measured taller than `rowHeight`
          features.has('autoheight')
            ? { key: 'name', title: 'Name', width: 60, wrapText: true, autoHeight: true }
            : { key: 'name', title: 'Name', width: 140 },
          { key: 'team', title: 'Team', width: 140 },
          { key: 'qty', title: 'Qty', dataType: 'number', width: 140, editable: true },
          { key: 'total', title: 'Total', dataType: 'number', width: 140, editable: true },
        ]}
        getRowId={(r) => r.id}
        height={420}
        rowHeight={30}
        onGridReady={(api: CobaltGridApi<Row>) => {
          (window as unknown as { gridApi: CobaltGridApi<Row> }).gridApi = api;
        }}
        {...featureProps()}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
