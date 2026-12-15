import { createRoot } from 'react-dom/client';
import { createRef } from 'react';
import { HotTable, type HotTableRef } from '@handsontable/react-wrapper';
import { registerAllModules } from 'handsontable/registry';
import 'handsontable/styles/handsontable.css';
import 'handsontable/styles/ht-theme-main.css';
import { COLUMNS, ROW_HEIGHT, COL_WIDTH, VIEW_HEIGHT, VIEW_WIDTH, type Adapter, type Row } from '../common';
import { install } from '../driver';

registerAllModules();
const ref = createRef<HotTableRef>();
const hot = () => ref.current!.hotInstance!;

// Config: licence key "non-commercial-and-evaluation", for this evaluation benchmark only.
// Fixed row height and column width, no automatic sizing, column sorting and the filters plugin on, no row headers.
const columns = COLUMNS.map((c) => ({ data: c.key, type: c.kind === 'number' ? 'numeric' : 'text', readOnly: c.key === 'id' }));
const colHeaders = COLUMNS.map((c) => c.title);
const colIndex = (key: string) => COLUMNS.findIndex((c) => c.key === key);

const adapter: Adapter = {
  mount(el, rows: Row[]) {
    createRoot(el).render(
      <HotTable
        ref={ref}
        data={rows as never}
        columns={columns as never}
        colHeaders={colHeaders}
        rowHeaders={false}
        width={VIEW_WIDTH}
        height={VIEW_HEIGHT}
        rowHeights={ROW_HEIGHT}
        colWidths={COL_WIDTH}
        autoRowSize={false}
        autoColumnSize={false}
        columnSorting={true}
        filters={true}
        themeName="ht-theme-main"
        licenseKey="non-commercial-and-evaluation"
      />
    );
  },
  ready: () => !!ref.current?.hotInstance?.getCell(0, 0),
  scroller: () => ref.current?.hotInstance?.rootElement.querySelector<HTMLElement>('.ht_master .wtHolder') ?? null,
  firstRowText: () => ref.current?.hotInstance?.rootElement.querySelector('.ht_master tbody tr')?.textContent ?? '',
  headerEl: (key) => hot().getCell(-1, colIndex(key)) as HTMLElement | null,
  cellEl: (i, key) => hot().getCell(i, colIndex(key)) as HTMLElement | null,
  setFilter(key, text) {
    const f = hot().getPlugin('filters');
    f.clearConditions();
    f.addCondition(colIndex(key), 'contains', [text]);
    f.filter();
  },
  clearFilter() {
    const f = hot().getPlugin('filters');
    f.clearConditions();
    f.filter();
  },
  visibleRowCount: () => hot().countRows(),
};
install(adapter);
