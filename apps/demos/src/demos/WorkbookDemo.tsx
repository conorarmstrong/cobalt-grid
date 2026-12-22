import React, { useMemo } from 'react';
import { CobaltWorkbook } from '@cobalt-grid/react';
import type { ColumnDef, WorkbookSheetInit } from '@cobalt-grid/core';

type Rec = Record<string, unknown>;

const col = (key: string, title: string, extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec> => ({
  key,
  title,
  width: 130,
  editable: true,
  sortable: false,
  filterable: false,
  ...extra,
});

function buildSheets(): WorkbookSheetInit[] {
  const regions = ['North', 'South', 'East', 'West'];
  const orders = regions.map((region, i) => ({
    region,
    units: 120 + i * 35,
    price: 9.5 + i,
    revenue: `=B${i + 1}*C${i + 1}`,
  }));
  const costs = ['Staff', 'Rent', 'Software', 'Travel'].map((item, i) => ({
    item,
    q1: 4200 - i * 700,
    q2: 4300 - i * 650,
    total: `=B${i + 1}+C${i + 1}`,
  }));
  // snippet:start
  return [
    {
      name: 'Orders',
      columns: [
        col('region', 'Region'),
        col('units', 'Units', { dataType: 'number' }),
        col('price', 'Price', { dataType: 'currency', decimals: 2 }),
        col('revenue', 'Revenue', { dataType: 'currency', decimals: 2 }),
      ],
      rows: orders,
    },
    {
      name: 'Costs',
      columns: [
        col('item', 'Item'),
        col('q1', 'Q1', { dataType: 'currency', decimals: 0 }),
        col('q2', 'Q2', { dataType: 'currency', decimals: 0 }),
        col('total', 'Total', { dataType: 'currency', decimals: 0 }),
      ],
      rows: costs,
    },
    {
      name: 'Summary',
      columns: [
        col('measure', 'Measure'),
        col('amount', 'Amount', { dataType: 'currency', decimals: 0 }),
      ],
      rows: [
        { measure: 'Revenue', amount: '=SUM(Orders!D1:D4)' },
        { measure: 'Costs', amount: '=SUM(Costs!D1:D4)' },
        { measure: 'Profit', amount: '=B1-B2' },
      ],
    },
    {
      name: 'Notes',
      columns: [col('topic', 'Topic', { width: 200 }), col('note', 'Note', { width: 420 })],
      rows: [
        { topic: 'Tabs', note: 'Click to switch. Double-click or press F2 to rename.' },
        { topic: 'Order', note: 'Drag a tab, or use the right-click menu to move it.' },
        { topic: 'Keys', note: 'Ctrl+PageUp and Ctrl+PageDown switch sheets.' },
        { topic: 'State', note: 'Each sheet keeps its scroll, selection, sort and filters.' },
      ],
    },
  ];
  // snippet:end
}

export const WorkbookDemo: React.FC = () => {
  const sheets = useMemo(buildSheets, []);
  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Workbook</h2>
          <p>Edit a price on Orders and the Summary sheet follows. Import or export the whole workbook as .xlsx.</p>
        </div>
      </div>
      <CobaltWorkbook gridProps={{ enableZoom: true, enableCellFormatting: true }} defaultSheets={sheets} fileName="cobalt-workbook" height={520} />
    </div>
  );
};
