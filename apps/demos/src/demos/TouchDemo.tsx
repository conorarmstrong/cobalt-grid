import React, { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface Row {
  id: number;
  name: string;
  region: string;
  amount: number;
  qty: number;
  note: string;
  status: string;
}

const NAMES = ['Layla', 'Omar', 'Noor', 'Yusuf', 'Mariam', 'Khaled'];
const REGIONS = ['Cairo', 'Riyadh', 'Amman', 'Tunis', 'Doha'];

const COLUMNS: CobaltGridColumn<Row>[] = [
  { key: 'id', title: 'ID', dataType: 'number', width: 90, valueFormatter: (v) => String(v) },
  { key: 'name', title: 'Name', width: 150, rowHeader: true, editable: true },
  { key: 'region', title: 'Region', width: 150, editable: true },
  { key: 'amount', title: 'Amount', dataType: 'number', width: 130, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 110, editable: true },
  { key: 'note', title: 'Note', width: 260, editable: true },
  { key: 'status', title: 'Status', width: 140, editable: true },
  { key: 'amount2', title: 'Doubled', dataType: 'number', width: 130, valueGetter: (r) => r.data.amount * 2 },
  { key: 'note2', title: 'Note again', width: 260, valueGetter: (r) => r.data.note },
  { key: 'region2', title: 'Region again', width: 200, valueGetter: (r) => r.data.region },
];

/**
 * A grid for touch and pen. `?dir=rtl` mirrors it, `?rows=1000000` makes it a scaled sheet and
 * `?zoom=1.5` draws it at 150%. `?swipe=1` turns on swipe actions, which record their presses in `window.swipes`.
 */
export function TouchDemo() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const count = Number(params.get('rows') ?? 400);
  const rows = useMemo<Row[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        name: NAMES[i % NAMES.length],
        region: REGIONS[i % REGIONS.length],
        amount: ((i * 7919) % 100000) / 100,
        qty: (i * 13) % 97,
        note: `Order ${i + 1} note`,
        status: i % 3 === 0 ? 'Open' : 'Closed',
      })),
    [count]
  );
  return (
    <CobaltGrid<Row>
      rows={rows}
      columns={COLUMNS}
      getRowId={(d) => d.id}
      dir={params.get('dir') === 'rtl' ? 'rtl' : 'ltr'}
      zoom={params.get('zoom') ? Number(params.get('zoom')) : undefined}
      height={520}
      aria-label="Orders"
      data-testid="touch-grid"
      showGroupPanel
      enableRowDrag
      enableRowSelection
      swipeActions={
        params.get('swipe')
          ? {
              left: [{ key: 'del', label: 'Delete', tone: 'danger', onAction: ({ row }) => ((window as unknown as { swipes: unknown[] }).swipes ??= []).push(['del', row.id]) }],
              right: [{ key: 'star', label: 'Star', onAction: ({ row }) => ((window as unknown as { swipes: unknown[] }).swipes ??= []).push(['star', row.id]) }],
            }
          : undefined
      }
    />
  );
}
