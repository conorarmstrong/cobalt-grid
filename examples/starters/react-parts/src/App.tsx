import { useState } from 'react';
import { useCobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import {
  GridPartsBody,
  GridPartsCell,
  GridPartsHeader,
  GridPartsHeaderCell,
  GridPartsRoot,
  GridPartsRow,
} from '@cobalt-grid/react/parts';

interface Account {
  id: number;
  company: string;
  arr: number;
  status: 'active' | 'trial';
}

const columns: CobaltGridColumn<Account>[] = [
  { key: 'company', title: 'Company', width: 220 },
  { key: 'arr', title: 'ARR', dataType: 'currency', width: 140 },
  { key: 'status', title: 'Status', width: 120 },
];

const rows: Account[] = Array.from({ length: 5000 }, (_, i) => ({
  id: i + 1,
  company: `Company ${i + 1}`,
  arr: ((i * 7919) % 90000) + 5000,
  status: i % 3 === 0 ? 'trial' : 'active',
}));

// Your own grid from the parts. The engine sorts, filters and virtualises. You own the markup and the styles.
export function App() {
  const api = useCobaltGrid<Account>({ rows, columns, getRowId: (row) => row.id });
  const [search, setSearch] = useState('');
  const selected = api.state.selectedRowIds.size;

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <input
        type="search"
        placeholder="Search"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          api.engine.setQuickSearch(e.target.value);
        }}
      />
      <GridPartsRoot api={api} height={360} rowHeight={32} style={{ border: '1px solid #ccd', borderRadius: 6 }}>
        <GridPartsHeader<Account>>
          {(column) => (
            <GridPartsHeaderCell column={column} style={{ background: '#eef', fontWeight: 600, padding: '0 8px', lineHeight: '32px' }} />
          )}
        </GridPartsHeader>
        <GridPartsBody<Account>>
          {(row, index) => (
            <GridPartsRow
              key={row.id}
              row={row}
              index={index}
              onClick={() => api.engine.toggleRowSelection(row.id)}
              style={{ background: api.state.selectedRowIds.has(row.id) ? '#dde4ff' : index % 2 ? '#fafaff' : '#fff', cursor: 'pointer' }}
            >
              {api.state.visibleColumns.map((column) => (
                <GridPartsCell key={column.key} row={row} column={column} style={{ padding: '0 8px', lineHeight: '32px' }}>
                  {column.key === 'status' ? <strong>{row.data.status}</strong> : undefined}
                </GridPartsCell>
              ))}
            </GridPartsRow>
          )}
        </GridPartsBody>
      </GridPartsRoot>
      <p aria-live="polite">
        {api.state.visibleRows.length} rows, {selected} selected
      </p>
    </div>
  );
}
