import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Line {
  id: number;
  item: string;
  qty: number;
  price: number;
  total: number | string;
}

// References follow the visible grid, so turn off everything that moves cells.
const base = {
  sortable: false,
  filterable: false,
  reorderable: false,
  suppressMenu: true,
  editable: true,
} as const;

const columns: CobaltGridColumn<Line>[] = [
  { ...base, key: 'item', title: 'A · Item' },
  { ...base, key: 'qty', title: 'B · Qty', dataType: 'number' },
  { ...base, key: 'price', title: 'C · Price', dataType: 'number', decimals: 2 },
  { ...base, key: 'total', title: 'D · Total', dataType: 'number', decimals: 2 },
];

const rows: Line[] = [
  { id: 1, item: 'Widgets', qty: 4, price: 2.5, total: '=B1*C1' },
  { id: 2, item: 'Gadgets', qty: 2, price: 10, total: '=B2*C2' },
  { id: 3, item: 'Sprockets', qty: 12, price: 0.75, total: '=B3*C3' },
  { id: 4, item: 'Total', qty: 0, price: 0, total: '=SUM(D1:D3)' },
];

export function App() {
  return <CobaltGrid<Line> rows={rows} columns={columns} showToolbar={false} showFormulaBar enableCharts={false} height={280} />;
}
