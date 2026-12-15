import { createRoot } from 'react-dom/client';
import { useRef, useState } from 'react';
import {
  useTable,
  tableFeatures,
  rowSortingFeature,
  columnFilteringFeature,
  createSortedRowModel,
  createFilteredRowModel,
  sortFn_basic,
  sortFn_text,
  filterFn_includesString,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { COLUMNS, HEADER_HEIGHT, ROW_HEIGHT, COL_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, type Adapter, type Row } from '../common';
import { install } from '../driver';

// Config: TanStack Table v9 is headless, so this file is the whole grid. Client side sorting and filtering, only the
// features it uses are registered, rows are virtualised with TanStack Virtual (rows only, all 20 columns are drawn),
// and a double click edits a cell in a plain input. The edit goes through React state: the row is replaced in a new data
// array, so the table re-sorts, re-filters and re-renders, as the other grids do. Row and column sizes are the shared values.
const features = tableFeatures({
  rowSortingFeature,
  columnFilteringFeature,
  sortedRowModel: createSortedRowModel(),
  filteredRowModel: createFilteredRowModel(),
  sortFns: { basic: sortFn_basic, text: sortFn_text },
  filterFns: { includesString: filterFn_includesString },
});

const columns = COLUMNS.map((c) => ({
  accessorKey: c.key,
  header: c.title,
  size: COL_WIDTH,
  sortFn: c.kind === 'number' ? 'basic' : 'text',
  filterFn: 'includesString',
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let tableRef: any = null;

const WIDTH = COLUMNS.length * COL_WIDTH;

function App({ data: initial }: { data: Row[] }) {
  const [data, setData] = useState(initial);
  const [editing, setEditing] = useState<{ ri: number; key: string } | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const table: any = useTable({ features, columns: columns as never, data, getRowId: (r: Row) => String(r.id) } as never);
  tableRef = table;
  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);
  const virt = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: () => ROW_HEIGHT, overscan: 5 });

  const commit = (ri: number, key: string, text: string) => {
    const index = rows[ri].index as number;
    const kind = COLUMNS.find((c) => c.key === key)?.kind;
    const value = kind === 'number' && text.trim() !== '' && Number.isFinite(Number(text)) ? Number(text) : text;
    setData((prev) => {
      const next = prev.slice();
      next[index] = { ...prev[index], [key]: value };
      return next;
    });
    setEditing(null);
  };

  return (
    <div ref={scrollRef} data-scroller style={{ width: VIEW_WIDTH, height: VIEW_HEIGHT, overflow: 'auto', position: 'relative', font: '13px sans-serif' }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', width: WIDTH, height: HEADER_HEIGHT, background: '#f3f4f6' }}>
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        {table.getHeaderGroups()[0].headers.map((h: any) => (
          <div key={h.id} data-hkey={h.column.id} onClick={() => h.column.toggleSorting(h.column.getIsSorted() === 'asc')} style={{ width: COL_WIDTH, lineHeight: `${HEADER_HEIGHT}px`, padding: '0 8px', boxSizing: 'border-box', fontWeight: 600, cursor: 'pointer' }}>
            {h.column.id[0].toUpperCase() + h.column.id.slice(1)}
            {h.column.getIsSorted() === 'asc' ? ' ^' : h.column.getIsSorted() === 'desc' ? ' v' : ''}
          </div>
        ))}
      </div>
      <div style={{ height: virt.getTotalSize(), width: WIDTH, position: 'relative' }}>
        {virt.getVirtualItems().map((item) => {
          const original = rows[item.index].original as Row;
          return (
            <div key={rows[item.index].id} data-ri={item.index} style={{ position: 'absolute', top: 0, transform: `translateY(${item.start}px)`, height: ROW_HEIGHT, width: WIDTH, display: 'flex' }}>
              {COLUMNS.map((c) => (
                <div
                  key={c.key}
                  data-key={c.key}
                  onDoubleClick={() => c.key !== 'id' && setEditing({ ri: item.index, key: c.key })}
                  style={{ width: COL_WIDTH, lineHeight: `${ROW_HEIGHT}px`, padding: '0 8px', boxSizing: 'border-box', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', borderBottom: '1px solid #e5e7eb' }}
                >
                  {editing && editing.ri === item.index && editing.key === c.key ? (
                    <input
                      autoFocus
                      defaultValue={String(original[c.key])}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commit(item.index, c.key, e.currentTarget.value);
                        else if (e.key === 'Escape') setEditing(null);
                      }}
                      style={{ width: '100%', boxSizing: 'border-box', height: ROW_HEIGHT - 2 }}
                    />
                  ) : (
                    String(original[c.key])
                  )}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const adapter: Adapter = {
  mount: (el, rows) => createRoot(el).render(<App data={rows} />),
  ready: () => !!document.querySelector('[data-ri="0"] [data-key]'),
  scroller: () => document.querySelector<HTMLElement>('[data-scroller]'),
  firstRowText: () => document.querySelector('[data-ri="0"]')?.textContent ?? '',
  headerEl: (key) => document.querySelector<HTMLElement>(`[data-hkey="${key}"]`),
  cellEl: (i, key) => document.querySelector<HTMLElement>(`[data-ri="${i}"] [data-key="${key}"]`),
  setFilter: (key, text) => tableRef.getColumn(key).setFilterValue(text),
  clearFilter: () => tableRef.getColumn('country').setFilterValue(undefined),
  visibleRowCount: () => tableRef.getRowModel().rows.length,
};

install(adapter);
