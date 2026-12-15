import { createRoot } from 'react-dom/client';
import { createRef } from 'react';
import { AgGridReact } from 'ag-grid-react';
import type { ColDef, GridApi } from 'ag-grid-community';
import { COLUMNS, HEADER_HEIGHT, ROW_HEIGHT, COL_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, type Adapter, type Row } from '../common';
import { install } from '../driver';

const gridRef = createRef<AgGridReact>();
const api = () => gridRef.current!.api as GridApi;
// Config: client side row model, the default theme, row and header height and column width set to the shared values.
// Row animation is off: it keeps rows that left in the DOM for about 400 ms, and the clock would time the animation.
// Sorting, filtering and editing are switched on for every column, which is what the other grids do by default.
const columnDefs: ColDef[] = COLUMNS.map((c) => ({
  field: c.key,
  headerName: c.title,
  width: COL_WIDTH,
  sortable: true,
  filter: c.kind === 'number' ? 'agNumberColumnFilter' : 'agTextColumnFilter',
  editable: c.key !== 'id',
  cellDataType: false,
}));
const getRowId = (p: { data: Row }) => String(p.data.id);

const adapter: Adapter = {
  mount(el, rows) {
    createRoot(el).render(
      <div style={{ width: VIEW_WIDTH, height: VIEW_HEIGHT }}>
        <AgGridReact
          rowData={rows}
          columnDefs={columnDefs}
          getRowId={getRowId}
          rowHeight={ROW_HEIGHT}
          headerHeight={HEADER_HEIGHT}
          animateRows={false}
          ref={gridRef}
        />
      </div>
    );
  },
  ready: () => !!document.querySelector('.ag-row[row-index="0"] .ag-cell'),
  scroller: () => document.querySelector<HTMLElement>('.ag-grid-viewport'),
  firstRowText: () => document.querySelector('.ag-row[row-index="0"]')?.textContent ?? '',
  headerEl: (key) => document.querySelector<HTMLElement>(`.ag-header-cell[col-id="${key}"] .ag-header-cell-label`),
  cellEl: (i, key) => document.querySelector<HTMLElement>(`.ag-row[row-index="${i}"] .ag-cell[col-id="${key}"]`),
  setFilter: (key, text) => api().setFilterModel({ [key]: { filterType: 'text', type: 'contains', filter: text } }),
  clearFilter: () => api().setFilterModel(null),
};
install(adapter);
