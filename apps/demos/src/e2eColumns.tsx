// A page for the browser tests in e2e/columns-p2.spec.ts. It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid } from '@cobalt-grid/react';

type Row = { id: number; name: string; team: string; qty: number; note: string };
const rows: Row[] = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, name: `Name ${i}`, team: i % 2 ? 'red' : 'blue', qty: i * 3, note: `Note ${i}` }));

const params = new URLSearchParams(location.search);

function Page() {
  return (
    <div>
      <div style={{ width: 700 }}>
        <CobaltGrid<Row>
          rows={rows}
          columns={[
            { key: 'name', title: 'Name', width: 160 },
            { key: 'team', title: 'The team the person works in', width: 120, wrapHeader: true },
            { key: 'qty', title: 'Quantity ordered', width: 60, headerOrientation: 'vertical' },
            { key: 'note', title: 'Note', width: 160, lockPinned: params.has('lock') },
          ]}
          getRowId={(r) => r.id}
          height={360}
          rowHeight={30}
          headerHeight="auto"
          dragToPin
          dragToHide
          selectColumnOnHeaderClick={params.has('select')}
          multiSortKey={params.has('ctrl') ? 'ctrl' : undefined}
        />
      </div>
      <div id="outside" style={{ marginTop: 40, padding: 20, background: '#eee' }}>
        Outside the grid
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
