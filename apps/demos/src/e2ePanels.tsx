// A page for the browser tests in e2e/panels.spec.ts. It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid } from '@cobalt-grid/react';

type Row = { id: number; name: string; team: string; qty: number };
const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  name: i === 0 ? 'A very long name that cannot fit in a narrow column at all' : `Name ${i}`,
  team: i % 2 ? 'red' : 'blue',
  qty: i * 3,
}));

const params = new URLSearchParams(location.search);

function Page() {
  const dir = params.get('dir') === 'rtl' ? 'rtl' : 'ltr';
  return (
    <div style={{ width: 900, marginInlineStart: 'auto' }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={[
          { key: 'name', title: 'Name', width: 120 },
          { key: 'team', title: 'Team', width: 160 },
          { key: 'qty', title: 'Qty', width: 160 },
        ]}
        getRowId={(r) => r.id}
        dir={dir}
        height={400}
        rowHeight={30}
        tooltips={{ showDelay: 50 }}
        enableFullScreen
        persistState={params.get('persist') ?? undefined}
        sideBar={{ defaultOpen: params.has('open') ? 'columns' : null, position: params.get('side') === 'start' ? 'start' : 'end' }}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
