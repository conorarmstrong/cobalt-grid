import { useEffect, useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import type { CellMutation } from '@cobalt-grid/core';
import { SyncClient, type SyncStatus } from '@cobalt-grid/sync';
import '@cobalt-grid/react/styles.css';
import { MockServer, MockTransport } from './mock-server';

interface Task {
  id: string;
  title: string;
  owner: string;
  status: string;
}

const columns: CobaltGridColumn<Task>[] = [
  { key: 'title', title: 'Title', flex: 1, editable: true },
  { key: 'owner', title: 'Owner', editable: true },
  { key: 'status', title: 'Status', editable: true, flashOnChange: true },
];

const NO_ROWS: Task[] = [];

// One server for the whole page. Each grid gets its own client and connection.
const server = new MockServer();

function LiveGrid({ name }: { name: string }) {
  const [api, setApi] = useState<CobaltGridApi<Task> | null>(null);
  const [status, setStatus] = useState<SyncStatus>('idle');
  const clientRef = useRef<SyncClient<Task> | null>(null);

  useEffect(() => {
    if (!api) return;
    const client = new SyncClient<Task>({
      table: 'tasks',
      engine: api.engine,
      transport: new MockTransport(server),
    });
    clientRef.current = client;
    const off = client.subscribe((event) => {
      if (event.type === 'status') setStatus(event.status);
    });
    client.start().catch((error) => console.error(error));
    return () => {
      off();
      client.stop();
      clientRef.current = null;
    };
  }, [api]);

  // Edits are applied by the grid, then handed to the client to send.
  const onCellValueChanged = (changes: CellMutation[], source: string) =>
    clientRef.current?.applyLocalChanges(changes, source);

  return (
    <section style={{ flex: 1, minWidth: 320 }}>
      <h2 style={{ fontSize: 16 }}>
        {name} <small>({status})</small>
      </h2>
      <CobaltGrid<Task>
        rows={NO_ROWS}
        columns={columns}
        theme="alpine"
        height={420}
        showToolbar={false}
        onGridReady={setApi}
        onCellValueChanged={onCellValueChanged}
      />
    </section>
  );
}

export function App() {
  return (
    <>
      <p>
        Edit a cell in either grid. The other grid updates. The server is a mock that runs in this page.{' '}
        <button onClick={() => server.simulateOtherUser()}>Simulate another user</button>
      </p>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <LiveGrid name="Grid A" />
        <LiveGrid name="Grid B" />
      </div>
    </>
  );
}
