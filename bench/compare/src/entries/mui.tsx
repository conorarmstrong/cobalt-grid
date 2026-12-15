import { createRoot } from 'react-dom/client';
import { DataGrid, useGridApiRef, gridFilteredSortedRowIdsSelector, type GridColDef } from '@mui/x-data-grid';
import { COLUMNS, HEADER_HEIGHT, ROW_HEIGHT, COL_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, type Adapter, type Row } from '../common';
import { install } from '../driver';

type Api = ReturnType<typeof useGridApiRef>;
let apiRef: Api | null = null;

// Config: the MIT DataGrid with its defaults. Row height, header height and column width are set to the shared values.
// The MIT package forces pagination and caps a page at 100 rows, so the page size is 100 and only one page is in the DOM.
// The footer is hidden, as the toolbar and status bar are in the other grids. Numbers show the plain value.
const columns: GridColDef[] = COLUMNS.map((c) => ({
  field: c.key,
  headerName: c.title,
  width: COL_WIDTH,
  type: c.kind === 'number' ? 'number' : 'string',
  editable: c.key !== 'id',
  ...(c.kind === 'number' ? { valueFormatter: (value: unknown) => String(value) } : {}),
}));

function App({ rows }: { rows: Row[] }) {
  apiRef = useGridApiRef();
  return (
    <div style={{ width: VIEW_WIDTH, height: VIEW_HEIGHT }}>
      <DataGrid
        apiRef={apiRef}
        rows={rows}
        columns={columns}
        rowHeight={ROW_HEIGHT}
        columnHeaderHeight={HEADER_HEIGHT}
        initialState={{ pagination: { paginationModel: { pageSize: 100, page: 0 } } }}
        pageSizeOptions={[100]}
        hideFooter
      />
    </div>
  );
}

const adapter: Adapter = {
  mount: (el, rows) => createRoot(el).render(<App rows={rows} />),
  ready: () => !!document.querySelector('.MuiDataGrid-row[data-rowindex="0"] .MuiDataGrid-cell'),
  scroller: () => document.querySelector<HTMLElement>('.MuiDataGrid-virtualScroller'),
  firstRowText: () => document.querySelector('.MuiDataGrid-row[data-rowindex="0"]')?.textContent ?? '',
  headerEl: (key) => document.querySelector<HTMLElement>(`.MuiDataGrid-columnHeader[data-field="${key}"] .MuiDataGrid-columnHeaderTitleContainer`),
  cellEl: (i, key) => document.querySelector<HTMLElement>(`.MuiDataGrid-row[data-rowindex="${i}"] .MuiDataGrid-cell[data-field="${key}"]`),
  setFilter: (key, text) => apiRef!.current!.setFilterModel({ items: [{ field: key, operator: 'contains', value: text }] }),
  clearFilter: () => apiRef!.current!.setFilterModel({ items: [] }),
  visibleRowCount: () => gridFilteredSortedRowIdsSelector(apiRef!).length,
};
install(adapter);
