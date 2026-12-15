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
  // A narrow page keeps one pinned column. Three pinned columns would fill a 320 pixel wide screen.
  const narrow = params.has('fluid');
  const columns = [
    { key: 'id', title: 'Identifier of the record', width: 90, pinned: 'left' as const },
    { key: 'name', title: 'Name', width: 120, pinned: narrow ? undefined : ('left' as const) },
    ...Array.from({ length: 12 }, (_, c) => ({ key: `c${c}`, title: `Column number ${c}`, width: 150 })),
    { key: 'total', title: 'Total', width: 100, pinned: narrow ? undefined : ('right' as const), dataType: 'number' as const },
  ];
  return (
    <div style={{ ...(params.has('fluid') ? {} : { width: 700 }) }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id as number}
        height={360}
        rowHeight={Number(params.get('rowHeight') ?? 32)}
        aria-label="Records"
        rootProps={params.has('fs') ? { style: { '--cg-font-size': `${params.get('fs')}px` } as React.CSSProperties } : undefined}
        sideBar={{ open: params.has('open') ? 'columns' : null }}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
