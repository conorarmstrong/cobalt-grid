import { useCallback, useEffect, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import { SseTransport, SyncClient, type SyncStatus } from '@cobalt-grid/sync';

// One row of the orders table. Field names are the protocol column keys. `id` is the row key.
interface Order {
  id: string;
  customer: string;
  product: string;
  qty: number;
  price: number;
  shipped: boolean;
  due: string;
  status: string;
}

const STATUSES = ['new', 'packed', 'shipped', 'late'];

const COLUMNS: CobaltGridColumn<Order>[] = [
  { key: 'id', title: 'Key', width: 80, editable: false },
  { key: 'customer', title: 'Customer', width: 150, editable: true },
  { key: 'product', title: 'Product', width: 110, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 80, align: 'right', editable: true },
  { key: 'price', title: 'Price', dataType: 'number', width: 90, align: 'right', editable: true },
  { key: 'shipped', title: 'Shipped', dataType: 'boolean', width: 90, editable: true },
  { key: 'due', title: 'Due', dataType: 'date', width: 120, editable: true },
  {
    key: 'status',
    title: 'Status',
    dataType: 'select',
    options: STATUSES.map((s) => ({ label: s, value: s })),
    width: 110,
    editable: true,
  },
];

const NEW_ROW = {
  customer: 'New customer',
  product: 'Widget',
  qty: 1,
  price: 10,
  shipped: false,
  due: '2026-12-31',
  status: 'new',
};

// The page and the API share an origin: the reference server serves the build, and the Vite
// dev server proxies /tables to it.
const BASE_URL = window.location.origin;

function Pane({ name }: { name: string }) {
  const [api, setApi] = useState<CobaltGridApi<Order> | null>(null);
  const [status, setStatus] = useState<SyncStatus>('idle');
  const [clientId, setClientId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const clientRef = useRef<SyncClient<Order> | null>(null);

  useEffect(() => {
    if (!api) return;
    const client = new SyncClient<Order>({
      table: 'orders',
      engine: api.engine,
      transport: new SseTransport({ baseUrl: BASE_URL, table: 'orders' }),
    });
    clientRef.current = client;
    setClientId(client.clientId);
    const off = client.subscribe((e) => {
      if (e.type === 'status') setStatus(e.status);
      if (e.type === 'rejected') setMessage(`Rejected: ${e.error.message}`);
      if (e.type === 'remote') setMessage('');
    });
    client.start().catch((err: Error) => setMessage(`Could not start: ${err.message}`));
    return () => {
      off();
      client.stop();
      clientRef.current = null;
    };
  }, [api]);

  const addRow = useCallback(() => {
    clientRef.current?.addRow(NEW_ROW, { afterKey: null });
  }, []);

  const removeSelected = useCallback(() => {
    for (const id of selected) clientRef.current?.removeRow(id);
    // The engine drops removed rows from its selection without announcing it.
    setSelected([]);
  }, [selected]);

  return (
    <section className="pane" aria-label={name}>
      <header>
        <h2>{name}</h2>
        <span className={`status status-${status}`} data-testid={`status-${name}`}>
          {status}
        </span>
        <code title="Client id">{clientId.slice(0, 8)}</code>
      </header>
      <div className="bar">
        <button type="button" onClick={addRow} disabled={status !== 'live'}>
          Add row
        </button>
        <button type="button" onClick={removeSelected} disabled={status !== 'live' || selected.length === 0}>
          Remove selected{selected.length > 0 ? ` (${selected.length})` : ''}
        </button>
        <span className="message" role="status">
          {message}
        </span>
      </div>
      <CobaltGrid<Order>
        theme="obsidian"
        columns={COLUMNS}
        strictRowKeys
        height={520}
        enableRowSelection
        showFloatingFilters={false}
        onGridReady={setApi}
        onSelectionChanged={(ids) => setSelected(ids.map(String))}
        onCellValueChanged={(changes, source) => clientRef.current?.applyLocalChanges(changes, source)}
      />
    </section>
  );
}

export function App() {
  return (
    <main>
      <h1>Two grids, one server</h1>
      <p>
        Each grid is a <code>CobaltGrid</code> with its own <code>@cobalt-grid/sync</code> client, reading the{' '}
        <code>orders</code> table from the reference server and following changes over Server-Sent Events. Edit a cell, add a
        row or remove a row in one grid and it appears in the other.
      </p>
      <div className="panes">
        <Pane name="Grid A" />
        <Pane name="Grid B" />
      </div>
    </main>
  );
}
