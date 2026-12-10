import { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import {
  createGridRowsFromRecords,
  filterRows,
  sortRows,
  type ServerBlockRequest,
  type ServerBlockResponse,
  type ServerDataSource,
} from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

type Product = { id: number; name: string; price: number };

const columns: CobaltGridColumn<Product>[] = [
  { key: 'id', title: 'Id', dataType: 'number', width: 90 },
  { key: 'name', title: 'Name', flex: 1 },
  { key: 'price', title: 'Price', dataType: 'number', decimals: 2 },
];

// The mock database lives in the page.
const stored = createGridRowsFromRecords<Product>(
  Array.from({ length: 200_000 }, (_, i) => ({
    id: i + 1,
    name: `Product ${i + 1}`,
    price: ((i * 37) % 50_000) / 100,
  })),
);

// The mock server. Replace the body with a fetch call to use a real API.
async function fakeServer(req: ServerBlockRequest): Promise<ServerBlockResponse<Product>> {
  const filtered = filterRows(stored, columns, req.filters, null, req.quickSearch);
  const sorted = sortRows(filtered, columns, req.sortModel);
  await new Promise((resolve) => setTimeout(resolve, 150)); // network latency
  return {
    rows: sorted.slice(req.startRow, req.endRow).map((r) => r.data),
    totalRows: sorted.length,
  };
}

export function App() {
  const dataSource = useMemo<ServerDataSource<Product>>(
    () => ({ getRows: fakeServer, blockSize: 100, maxCachedBlocks: 20 }),
    [],
  );
  return <CobaltGrid<Product> columns={columns} serverSide={dataSource} showFloatingFilters height={440} />;
}
