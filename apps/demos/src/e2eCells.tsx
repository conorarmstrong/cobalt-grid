// A page for the browser tests in e2e/cells.spec.ts. It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';

type Row = Record<string, unknown> & { id: number };
const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  name: `Name ${i}`,
  qty: i,
  price: 2.5,
  tags: ['a', 'b', 'c'],
  secret: `secret-${i}`,
  site: i % 2 ? 'https://example.com/' : 'javascript:alert(1)',
  note: '**bold** text',
  ...Object.fromEntries(Array.from({ length: 12 }, (_, k) => [`c${k}`, i + k])),
}));

const columns: CobaltGridColumn<Row>[] = [
  { key: 'name', title: 'Name', width: 160, footer: 'Total', pinned: 'left' },
  { key: 'qty', title: 'Qty', width: 140, dataType: 'number', footer: { aggFunc: 'sum' } },
  { key: 'price', title: 'Price', width: 140, dataType: 'number', footer: { aggFunc: 'avg', label: 'Avg' } },
  { key: 'tags', title: 'Tags', width: 160, dataType: 'tags', options: [{ value: 'a', label: 'Alpha', color: '#2563eb' }] },
  { key: 'secret', title: 'Secret', width: 140, dataType: 'masked', content: { keep: 2 } },
  { key: 'site', title: 'Site', width: 160, dataType: 'link' },
  { key: 'note', title: 'Note', width: 160, dataType: 'markdown' },
  ...Array.from({ length: 12 }, (_, k): CobaltGridColumn<Row> => ({ key: `c${k}`, title: `C${k}`, width: 140, dataType: 'number', footer: k === 11 ? 'End' : undefined })),
];

const apiRef: { current: CobaltGridApi<Row> | null } = { current: null };
(window as unknown as { __api: typeof apiRef }).__api = apiRef;

function Page() {
  return (
    <div style={{ width: 800 }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id}
        height={400}
        rowHeight={30}
        apiRef={apiRef}
        showToolbar
        enableCalculatedColumns
        context={{ from: 'page' }}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
