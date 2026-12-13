// A page for the browser tests in e2e/dom-body.spec.ts: the grid drawn by the shared body, with pinned columns that have framework content.
// `?dir=rtl` and `?zoom=0.5` change the direction and the zoom. It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';
import { domBodyPart } from '../../../packages/react/src/components/lazyParts';

type Row = Record<string, unknown> & { id: number };
const q = new URLSearchParams(location.search);
const rows: Row[] = Array.from({ length: 300 }, (_, i) => ({ id: i + 1, name: `Name ${i}`, ...Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`c${k}`, `${i}.${k}`])), last: `Last ${i}` }));

const columns: CobaltGridColumn<Row>[] = [
  { key: 'name', title: 'Name', width: 140, pinned: 'left', cellRenderer: ({ value }) => <b className="mine">{String(value)}</b> },
  ...Array.from({ length: 30 }, (_, k): CobaltGridColumn<Row> => ({ key: `c${k}`, title: `C${k}`, width: 110, ...(k === 2 ? { cellRenderer: ({ value }: { value: unknown }) => <i className="mine">{String(value)}</i> } : null) })),
  { key: 'last', title: 'Last', width: 140, pinned: 'right', cellRenderer: ({ value }) => <b className="mine">{String(value)}</b> },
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
        showToolbar={false}
        showStatusBar={false}
        dir={q.get('dir') === 'rtl' ? 'rtl' : 'ltr'}
        defaultZoom={q.get('zoom') ? Number(q.get('zoom')) : undefined}
        __renderer={{ body: 'dom' }}
      />
    </div>
  );
}

// An app that draws with the shared body loads its part first, so the first draw is the shared body's
void domBodyPart.load().then(() => createRoot(document.getElementById('root')!).render(<Page />));
