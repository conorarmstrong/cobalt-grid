// A page for the browser tests in e2e/events-menus-pager.spec.ts. It is not part of the demos.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid } from '@cobalt-grid/react';

type Row = { id: number; name: string; team: string; qty: number };
const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: `Name ${i}`, team: i % 2 ? 'red' : 'blue', qty: i * 3 }));

const params = new URLSearchParams(location.search);
const log: unknown[] = [];
(window as unknown as { __log: unknown[] }).__log = log;

function Page() {
  const dir = params.get('dir') === 'rtl' ? 'rtl' : 'ltr';
  return (
    <div style={{ width: 700, marginInlineStart: 'auto' }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={[
          { key: 'name', title: 'Name', width: 220 },
          { key: 'team', title: 'Team', width: 220 },
          { key: 'qty', title: 'Qty', width: 220 },
        ]}
        getRowId={(r) => r.id}
        dir={dir}
        height={Number(params.get('h') ?? 400)}
        rowHeight={30}
        pagination={{ enabled: true, pageSize: 10, pageIndex: 0 }}
        autoPageSize={params.has('auto')}
        pageButtons
        pageSizes={[10, 20, 'all']}
        onCellClick={(p) => log.push({ type: 'click', row: p.row.id, col: p.column.key, value: p.value })}
        onColumnResized={(e) => log.push({ type: 'resized', ...e })}
        contextMenuItems={(_p, defaults) => [
          { key: 'more', label: 'More', items: [{ key: 'a', label: 'Option A', onSelect: () => log.push({ type: 'a' }) }, { key: 'b', label: 'Option B a longer entry', onSelect: () => undefined }] },
          ...defaults,
        ]}
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
