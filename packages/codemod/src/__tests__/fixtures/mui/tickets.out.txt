import { useState } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CellRendererParams } from '@cobalt-grid/react';
import type { RowId } from '@cobalt-grid/core';

interface Ticket {
  id: number;
  title: string;
  status: string;
  hours: number;
  owner: string;
}

const columns: CobaltGridColumn<Ticket>[] = [
  { key: 'title', pinned: 'left', field: 'title', title: 'Title', flex: 1, editable: true },
  {
    key: 'status', field: 'status',
    title: 'Status',
    dataType: 'select',
    options: [{ value: 'Open', label: 'Open' }, { value: 'Closed', label: 'Closed' }, { value: 'hold', label: 'On hold' }],
    editable: true,
  },
  {
    key: 'hours', align: 'right', field: 'hours',
    title: 'Hours',
    dataType: 'number',
    valueFormatter: (value) => `${Number(value).toFixed(1)} h`,
  },
  {
    key: 'owner', hidden: true, field: 'owner',
    title: 'Owner',
    description: 'Who owns it',
    valueGetter: ({ data: row }) => row.owner.toUpperCase(),
    comparator: (a, b) => String(a).localeCompare(String(b)),
    cellRenderer: ({ value, row: { data: row } }) => <span title={row.title}>{String(value)}</span>,
    suppressMenu: true,
  },
];

export function Tickets({ rows }: { rows: Ticket[] }) {
  const [selected, setSelected] = useState<RowId[]>([]);
  const cell = (params: CellRendererParams<Ticket>) => String(params.value);
  void cell;
  void selected;
  void setSelected;
  return (
    <CobaltGrid
      rows={rows}
      columns={columns}
      getRowId={(row) => row.id}
      enableRowSelection
      showStatusBar={false}
      loading={false}
      sortModel={[{ colKey: 'hours', direction: 'desc' }]}
      pagination={{ enabled: true, pageIndex: 0, pageSize: 25 }}
      onRowClicked={({ data: row }) => console.log(row.title)}
    />
  );
}
