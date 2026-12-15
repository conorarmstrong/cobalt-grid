// A page for the browser tests in e2e/focus-not-obscured.spec.ts and e2e/reflow-text.spec.ts. It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid } from '@cobalt-grid/react';

type Row = Record<string, unknown>;
const rows: Row[] = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  name: i === 0 ? 'A rather long name that wants more room than it has' : `Name ${i}`,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, c) => [`c${c}`, `r${i} c${c}`])),
  total: i * 7,
}));

const params = new URLSearchParams(location.search);

function Page() {
  const columns = [
    { key: 'id', title: 'Identifier of the record', width: 90, pinned: 'left' as const },
    { key: 'name', title: 'Name', width: 120, pinned: 'left' as const },
    ...Array.from({ length: 12 }, (_, c) => ({ key: `c${c}`, title: `Column number ${c}`, width: 150 })),
    { key: 'total', title: 'Total', width: 100, pinned: 'right' as const, dataType: 'number' as const },
  ];
  return (
    <div style={params.has('fluid') ? undefined : { width: 700 }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id as number}
        height={360}
        rowHeight={params.has('autoRow') ? undefined : 32}
        aria-label="Records"
        sideBar={{ open: params.has('open') ? 'columns' : null }}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
