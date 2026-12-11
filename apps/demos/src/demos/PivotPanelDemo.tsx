import React, { useState } from 'react';
import { CobaltGrid, PivotPanel, type CobaltGridColumn } from '@cobalt-grid/react';
import type { GridEngine } from '@cobalt-grid/core';

interface Sale {
  id: number;
  region: string;
  country: string;
  year: string;
  quarter: string;
  revenue: number;
}

const COUNTRIES: Array<[string, string]> = [
  ['Europe', 'Ireland'],
  ['Europe', 'France'],
  ['Americas', 'Canada'],
  ['Americas', 'Brazil'],
  ['Asia', 'Japan'],
];
const ROWS: Sale[] = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  region: COUNTRIES[i % 5][0],
  country: COUNTRIES[i % 5][1],
  year: String(2023 + (i % 2)),
  quarter: `Q${(i % 4) + 1}`,
  revenue: 100 + ((i * 37) % 400),
}));

const COLUMNS: CobaltGridColumn<Sale>[] = [
  { key: 'region', title: 'Region', width: 140 },
  { key: 'country', title: 'Country', width: 140 },
  { key: 'year', title: 'Year', width: 90 },
  { key: 'quarter', title: 'Quarter', width: 90 },
  { key: 'revenue', title: 'Revenue', width: 120, dataType: 'number' },
];

/** A pivot built with the panel, with subtotals, closable groups and the records behind a cell. */
export const PivotPanelDemo: React.FC = () => {
  const [engine, setEngine] = useState<GridEngine<Sale> | null>(null);
  const [records, setRecords] = useState<number | null>(null);
  return (
    <div style={{ padding: 16, display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <CobaltGrid<Sale>
          theme="obsidian"
          columns={COLUMNS}
          rows={ROWS}
          pivot={{
            rowGroupColumns: ['region', 'country'],
            pivotColumns: ['year', 'quarter'],
            valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
            rowSubtotals: 'top',
            columnSubtotals: 'start',
          }}
          enablePivotSwitch
          onPivotDrillDown={({ records: found }) => setRecords(found.length)}
          onGridReady={(api) => setEngine(api.engine)}
          height={460}
        />
        {records !== null && <p role="status">{records} records behind the cell</p>}
      </div>
      <div style={{ width: 300, flexShrink: 0 }}>{engine && <PivotPanel engine={engine} theme="obsidian" />}</div>
    </div>
  );
};
