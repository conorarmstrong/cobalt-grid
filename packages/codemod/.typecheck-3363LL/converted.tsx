import { useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn, type CobaltGridApi } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';

interface Trade {
  id: string;
  symbol: string;
  side: string;
  qty: number;
  price: number;
}

const columnDefs: (CobaltGridColumn<Trade> | CobaltGridColumn<Trade>)[] = [
  { key: 'symbol', field: 'symbol', title: 'Symbol', pinned: 'left', width: 120, filterable: true, filterType: 'text' },
  { key: 'qty', groupHeader: 'Position', field: 'qty', title: 'Qty', dataType: 'number', align: 'right', editable: true, filterable: true, filterType: 'number' },
      {
        key: 'price', title: 'price', groupHeader: 'Position', field: 'price',
        dataType: 'number',
        hidden: false,
        valueFormatter: (value) => `$${Number(value).toFixed(2)}`,
        cellStyle: () => ({ fontWeight: 'bold' }),
      },
  {
    key: 'notional',
    title: 'Notional',
    valueGetter: ({ data }) => (data ? data.qty * data.price : 0),
    aggFunc: 'sum',
    sortable: true,
    reorderable: false,
  },
  {
    key: 'side', title: 'side', field: 'side',
    cellRenderer: ({ value, row: { data } }) => <b title={data.symbol}>{String(value)}</b>,
    cellClass: 'side-cell',
    description: 'Buy or sell',
  },
];

export function Trades({ rows }: { rows: Trade[] }) {
  const [api, setApi] = useState<CobaltGridApi<Trade> | null>(null);
  const apiRef = useRef<CobaltGridApi<Trade> | null>(null);

  const exportIt = () => {
    api?.exportAs('csv', 'trades.csv');
    api?.exportAs('xlsx');
  };

  return (
    <div className="ag-theme-alpine" style={{ height: 400 }}>
      <button onClick={exportIt}>Export</button>
      <CobaltGrid<Trade>
        columns={columnDefs}
        rows={rows}
        getRowId={(data) => data.id}
        pagination={{ enabled: true, pageSize: 50 }}
        rowHeight={40}
        enableRowSelection
        onGridReady={(api) => {
          setApi(api);
          apiRef.current = api;
          api.autoSizeColumns(['symbol']);
          api.scrollToRow(0, 'start');
          const selected = [...api.state.selectedRowIds].flatMap((id) => { const row = api.engine.getRowById(id); return row ? [row.data] : []; });
          console.log(selected);
          api.engine.setColumnHidden('qty', true);
          api.engine.applyTransaction({ add: [{ id: 'x', symbol: 'A', side: 'B', qty: 1, price: 2 }] });
        }}
        onRowClicked={({ data }) => console.log(data.symbol)}
      />
    </div>
  );
}
