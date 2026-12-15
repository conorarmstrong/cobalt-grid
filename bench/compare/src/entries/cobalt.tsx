import { createRoot } from 'react-dom/client';
import { createRef } from 'react';
import { CobaltGrid, type CobaltGridApi } from '@cobalt-grid/react';
import '@cobalt-grid/react/styles.css';
import { COLUMNS, HEADER_HEIGHT, ROW_HEIGHT, COL_WIDTH, VIEW_HEIGHT, type Adapter, type Row } from '../common';
import { install } from '../driver';

const apiRef = createRef<CobaltGridApi<Row>>() as { current: CobaltGridApi<Row> | null };
// Config: defaults, with the same row height, header height and column width as the other grids. No toolbar, no status
// bar and no footer anywhere, and number cells show the plain value, as in every other grid page.
const columns = COLUMNS.map((c) => ({
  key: c.key,
  title: c.title,
  width: COL_WIDTH,
  dataType: c.kind === 'number' ? ('number' as const) : ('text' as const),
  editable: c.key !== 'id',
  ...(c.kind === 'number' ? { valueFormatter: (v: unknown) => String(v) } : {}),
}));

const adapter: Adapter = {
  mount(el, rows) {
    createRoot(el).render(
      <CobaltGrid<Row>
        rows={rows}
        columns={columns}
        getRowId={(r) => r.id as number}
        rowHeight={ROW_HEIGHT}
        headerHeight={HEADER_HEIGHT}
        height={VIEW_HEIGHT}
        showToolbar={false}
        showStatusBar={false}
        apiRef={apiRef}
      />
    );
  },
  ready: () => !!document.querySelector('.cg-row[data-ri="0"] .cg-cell'),
  scroller: () => document.querySelector<HTMLElement>('.cg-viewport'),
  firstRowText: () => document.querySelector('.cg-row[data-ri="0"]')?.textContent ?? '',
  headerEl: (key) => document.querySelector<HTMLElement>(`.cg-header-cell[data-col-key="${key}"]`),
  cellEl: (i, key) => document.querySelector<HTMLElement>(`.cg-row[data-ri="${i}"] .cg-cell[data-ci="${COLUMNS.findIndex((c) => c.key === key)}"]`),
  visibleRowCount: () => apiRef.current?.state.visibleRows.length ?? null,
  setFilter: (key, text) => void apiRef.current!.engine.setFilters([{ colKey: key, operator: 'contains', value: text }]),
  clearFilter: () => void apiRef.current!.engine.setFilters([]),
};
install(adapter);
