import React, { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface Row {
  id: number;
  name: string;
  region: string;
  amount: number;
  note: string;
  status: string;
}

const NAMES = ['Layla', 'Omar', 'Noor', 'Yusuf', 'Mariam', 'Khaled'];
const REGIONS = ['Cairo', 'Riyadh', 'Amman', 'Tunis', 'Doha'];

const ROWS: Row[] = Array.from({ length: 400 }, (_, i) => ({
  id: i + 1,
  name: NAMES[i % NAMES.length],
  region: REGIONS[i % REGIONS.length],
  amount: ((i * 7919) % 100000) / 100,
  note: `Order ${i + 1} note`,
  status: i % 3 === 0 ? 'Open' : 'Closed',
}));

const COLUMNS: CobaltGridColumn<Row>[] = [
  { key: 'id', title: 'ID', dataType: 'number', width: 70, pinned: 'left', valueFormatter: (v) => String(v) },
  { key: 'name', title: 'Name', width: 160 },
  { key: 'region', title: 'Region', width: 160 },
  { key: 'amount', title: 'Amount', dataType: 'number', width: 140 },
  { key: 'note', title: 'Note', width: 260 },
  { key: 'status', title: 'Status', width: 140 },
  { key: 'status2', title: 'Status again', width: 220, valueGetter: (r) => `${r.data.name} / ${r.data.region}` },
  { key: 'amount2', title: 'Doubled', dataType: 'number', width: 120, pinned: 'right', valueGetter: (r) => r.data.amount * 2 },
];

/** A right-to-left grid. `?dir=ltr` renders the same grid left to right for comparison. */
export function RtlDemo() {
  const dir = useMemo(() => (new URLSearchParams(window.location.search).get('dir') === 'ltr' ? 'ltr' : 'rtl'), []);
  return <CobaltGrid<Row> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id} dir={dir} height={520} showGroupPanel />;
}
