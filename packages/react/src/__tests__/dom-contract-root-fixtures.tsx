/**
 * Fixtures for the whole-root DOM snapshots. `dom-contract.test.tsx` mounts them with every part loaded, and
 * `dom-contract-cold.test.tsx` mounts them with nothing loaded and waits for the parts. Both write to and compare with
 * `__snapshots__/dom-contract-root/<name>.html`, so a feature that moves into a lazily loaded part must draw the same root.
 *
 * Each fixture is one prop or prop group that loads a part, on the same six rows. Nothing here reads the clock or a random
 * number, and the viewport is the 960 by 420 jsdom starting size. This file imports no component.
 */
import React from 'react';
import type { CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridApi } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import type { GridEngine } from '@cobalt-grid/core';

export type Rec = Record<string, unknown>;
export type RootProps = Partial<CobaltGridProps<Rec>>;

export const COLS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'pct', title: 'Pct', dataType: 'percent', width: 90 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80 },
  { key: 'team', title: 'Team', width: 100 },
];

export const makeRows = (n = 6): Rec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: ['Alice', 'Bob', 'Carol', 'Dave', 'Eve', 'Frank'][i % 6],
    qty: [10, 30, 20, 50, 40, 60][i % 6],
    pct: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6][i % 6],
    done: i % 2 === 1,
    team: i % 2 === 0 ? 'A' : 'B',
    parent: i === 0 ? null : i < 3 ? 1 : 2,
  }));

export interface RootFixture {
  name: string;
  props?: RootProps;
  /** Names of the exports of `components/lazyParts` the props ask for. The cold test checks each one is ready. */
  needs?: string[];
  /** Runs after mount */
  act?: (ctx: { engine: GridEngine<Rec>; api: CobaltGridApi<Rec>; root: HTMLElement }) => void | Promise<void>;
}

const noop = () => undefined;
const withColumn = (key: string, extra: Partial<CobaltGridColumn<Rec>>) => COLS.map((c) => (c.key === key ? { ...c, ...extra } : c));
const rowsWithFormula = makeRows().map((r) => (r.id === 1 ? { ...r, qty: '=B2+B3' } : r));
const groupedByTeam = { columns: ['team'] };

export const rootFixtures: RootFixture[] = [
  { name: 'plain' },
  // Chrome
  { name: 'toolbar-off', props: { showToolbar: false } },
  { name: 'status-bar-off', props: { showStatusBar: false } },
  { name: 'toolbar-items', props: { showToolbar: true, toolbarItems: ['search', { key: 'hello', render: () => <button className="probe">Hello</button> }, 'fill', 'export'] } },
  { name: 'toolbar-extras', props: { showToolbar: true, toolbarExtras: <span className="probe">extra</span> } },
  { name: 'toolbar-ai', props: { showToolbar: true, enableVoiceInput: true, naturalLanguageFilter: true }, needs: ['aiPart'] },
  { name: 'toolbar-live-updates', props: { showToolbar: true, liveUpdatesControl: true }, needs: ['livePart'] },
  { name: 'toolbar-full-screen-tooltips', props: { showToolbar: true, enableFullScreen: true, tooltips: true }, needs: ['panelsPart'] },
  { name: 'pagination', props: { pagination: { enabled: true, pageSize: 4, pageIndex: 0 } } },
  { name: 'pagination-controls', props: { pagination: { enabled: true, pageSize: 2, pageIndex: 1 }, pageSizes: [2, 4], pageButtons: true, showStatusBar: true } },
  {
    name: 'status-bar-items',
    props: { showStatusBar: true, statusBarItems: ['rows', { key: 'mine', render: () => <span className="probe">mine</span> }] },
  },
  {
    name: 'status-bar-selection',
    props: { showStatusBar: true },
    act: ({ engine }) => (engine.setActiveCell({ rowIndex: 0, colIndex: 1 }), engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 3, colIndex: 2 } }])),
  },
  {
    name: 'formula-bar',
    props: { showFormulaBar: true, enableFormulas: true, rows: rowsWithFormula },
    act: ({ engine }) => engine.setActiveCell({ rowIndex: 0, colIndex: 1 }),
  },
  {
    name: 'filter-pills',
    props: { filterPills: true, filters: [{ colKey: 'team', operator: 'equals', value: 'A' }], sortModel: [{ colKey: 'qty', direction: 'desc' }], grouping: groupedByTeam },
  },
  { name: 'filter-pills-groups-columns', props: { filterPills: ['groups', 'columns'], grouping: groupedByTeam } },
  { name: 'group-panel', props: { showGroupPanel: true, grouping: groupedByTeam } },
  { name: 'group-panel-always', props: { groupPanelShow: 'always' } },
  { name: 'group-panel-side-bar', props: { groupPanelPosition: 'sideBar', sideBar: { open: 'groups' } }, needs: ['sideBarPart'] },
  { name: 'side-bar', props: { sideBar: true }, needs: ['sideBarPart'] },
  { name: 'side-bar-columns', props: { sideBar: { panels: ['columns', 'filters'], open: 'columns' } }, needs: ['sideBarPart'] },
  { name: 'side-bar-filters', props: { sideBar: { panels: ['columns', 'filters'], open: 'filters' } }, needs: ['sideBarPart'] },
  { name: 'title-bar', props: { titleBar: { title: 'Orders', subtitle: 'Six rows', actions: [{ key: 'a', label: 'Act', onClick: noop }] } }, needs: ['extrasPart'] },
  { name: 'popups', props: { popups: { cell: () => <div className="probe">pop</div> } }, needs: ['extrasPart'] },
  { name: 'empty-area-menu', props: { emptyAreaMenu: { items: () => [] } as never, rows: [] }, needs: ['extrasPart'] },
  { name: 'find', props: { enableFind: true }, act: async ({ api }) => void (await api.find('a')), needs: ['findPart'] },
  { name: 'record-form', props: { enableRowSelection: true }, act: ({ api }) => api.editRecord(1) },
  { name: 'record-form-add', act: ({ api }) => api.addRecord({ name: 'New' }) },
  {
    name: 'file-drop',
    props: { fileImport: true },
    act: ({ root }) => {
      const e = new Event('dragenter', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files: [] } });
      root.dispatchEvent(e);
    },
  },
  { name: 'card-view', props: { cardView: { breakpoint: 2000, titleColumn: 'name', fields: ['qty', 'team'] } }, needs: ['viewModesPart'] },
  { name: 'page-scroll', props: { pageScroll: true }, needs: ['viewModesPart'] },
  { name: 'responsive-columns', props: { columns: COLS.map((c) => ({ ...c, responsive: true })) as never, pinnedMaxWidth: 300 }, needs: ['columnsPart'] },
  { name: 'resizable-pinned-areas', props: { resizablePinnedAreas: true, columns: withColumn('name', { pinned: 'left' }) }, needs: ['columnsPart'] },
  { name: 'column-resize-on-release', props: { columnResizeMode: 'onRelease' }, needs: ['columnsPart'] },
  { name: 'charts-off', props: { enableCharts: false, showToolbar: true } },

  // Controlled state
  { name: 'controlled-sort', props: { sortModel: [{ colKey: 'qty', direction: 'asc' }], onSortModelChange: noop } },
  { name: 'controlled-filters', props: { filters: [{ colKey: 'team', operator: 'equals', value: 'B' }], onFiltersChange: noop } },
  { name: 'controlled-quick-search', props: { quickSearch: 'a', onQuickSearchChange: noop } },
  { name: 'controlled-selection', props: { enableRowSelection: true, selectedRowIds: [2, 4], onSelectedRowIdsChange: noop } },
  { name: 'controlled-grouping', props: { grouping: groupedByTeam, expandedGroups: {}, onGroupingChange: noop, onExpandedGroupsChange: noop } },
  { name: 'controlled-pagination', props: { pagination: { enabled: true, pageSize: 4, pageIndex: 1 }, onPaginationChange: noop, showStatusBar: true } },
  {
    name: 'controlled-columns',
    props: {
      columnState: { columnOrder: ['team', 'name', 'qty', 'pct', 'done'], hiddenColumns: ['done'], columnWidths: { name: 150 }, pinnedColumns: {} },
      onColumnStateChange: noop,
    },
  },
  {
    name: 'controlled-cells',
    props: {
      activeCell: { rowId: 2, colKey: 'qty' },
      cellSelection: [{ start: { rowId: 2, colKey: 'qty' }, end: { rowId: 3, colKey: 'pct' } }],
      onActiveCellChange: noop,
      onCellSelectionChange: noop,
    },
  },

  // Row features
  { name: 'row-drag-handle', props: { enableRowDrag: true, rowDragColumn: {} as never }, needs: ['rowDragPart'] },
  { name: 'row-drag-entire-row', props: { enableRowDrag: true, rowDragEntireRow: true, rowDragMultiple: true, enableRowSelection: true }, needs: ['rowDragPart'] },
  { name: 'row-resize', props: { enableRowResize: true }, needs: ['rowDragPart'] },
  { name: 'row-actions', props: { enableRowActions: true }, needs: ['rowDragPart'] },
  { name: 'pinned-rows', props: { pinnedTopRows: [{ id: 'pt', name: 'Top', qty: 1 }], pinnedBottomRows: [{ id: 'pb', name: 'Bottom', qty: 2 }] } },
  {
    name: 'detail-rows',
    props: { masterDetail: { enabled: true, detailHeight: 80 }, expandedDetailRows: [2], renderDetailRow: (r) => <div className="probe">detail {String(r.id)}</div> },
  },
  { name: 'row-numbers', props: { rowNumbers: true } },
  { name: 'row-numbers-select-drag', props: { rowNumbers: true, enableRowSelection: true, enableRowDrag: true }, needs: ['rowDragPart'] },
  { name: 'frozen-rows', props: { frozenRows: 2 }, needs: ['rowDragPart'] },
  { name: 'sticky-group-rows', props: { stickyGroupRows: true, grouping: groupedByTeam }, needs: ['rowDragPart'] },
  { name: 'row-caption', props: { rowCaption: (r) => `caption ${String(r.data.name)}` }, needs: ['rowDragPart'] },
  { name: 'draft-row', props: { draftRow: 'bottom' }, needs: ['rowDragPart'] },
  { name: 'index-bar', props: { indexBar: true }, needs: ['rowDragPart'] },
  { name: 'load-more', props: { onLoadMore: noop }, needs: ['rowDragPart'] },
  { name: 'end-panel', props: { endPanel: <div className="probe">end</div> }, needs: ['rowDragPart'] },
  { name: 'animate-rows', props: { animateRows: true, animateColumns: true }, needs: ['rowDragPart'] },
  { name: 'auto-row-height', props: { columns: withColumn('name', { wrapText: true, autoHeight: true }) } },
  { name: 'auto-row-height-grid', props: { autoHeight: true, columns: withColumn('name', { wrapText: true }) } },
  { name: 'height-auto', props: { height: 'auto' } },
  {
    name: 'cell-flash-api',
    act: ({ api }) => api.flashCells([{ rowId: 2, colKey: 'qty' }], { duration: 60000, tone: 'up' }),
  },

  // Cell features
  { name: 'calculated-columns', props: { enableCalculatedColumns: true, defaultCalculatedColumns: [{ key: 'double', title: 'Double', expression: '[qty] * 2' }], showToolbar: true }, needs: ['expressionPart'] },
  { name: 'notes', props: { cellNotes: [{ rowId: 1, colKey: 'name', text: 'First note' }], enableCellNotes: true } },
  { name: 'merges', props: { mergedCells: [{ rowId: 1, colKey: 'name', rowSpan: 2, colSpan: 2 }], enableMergeCells: true } },
  {
    name: 'conditional-formats',
    props: { conditionalFormats: [{ id: 'big', operator: 'greaterThan', value: 30, columns: ['qty'], style: { color: '#ffffff', backgroundColor: '#cc0000' } }], enableConditionalFormatting: true },
  },
  { name: 'colour-scales', props: { colourScales: [{ id: 'scale', columns: ['qty'], colours: ['#ffffff', '#00aa00'] }] } },
  {
    name: 'overlays',
    props: { overlays: [{ id: 'o1', anchor: { type: 'cell', rowId: 2, colKey: 'qty' }, content: <i className="probe">o</i> }] },
  },
  {
    name: 'range-highlights',
    props: { rangeHighlights: [{ id: 'h1', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } }, color: '#3366ff', label: 'Block' }] },
    needs: ['selectionToolsPart'],
  },
  {
    name: 'copy-outline-bulk',
    props: { copyOutline: true, bulkActions: true, enableRowSelection: true },
    act: ({ engine }) => engine.setSelectedRowIds?.([1, 2]),
    needs: ['selectionToolsPart'],
  },
  { name: 'preview-changes', props: { previewChanges: true, pasteMode: 'update' }, needs: ['selectionToolsPart'] },
  { name: 'remote-cursors', props: { remoteCursors: [{ rowKey: '2', columnKey: 'qty', userName: 'Ada', color: '#cc3366' }] }, needs: ['remoteCursorsPart'] },
  { name: 'fill-handle', props: { enableFillHandle: true }, act: ({ engine }) => engine.setActiveCell({ rowIndex: 1, colIndex: 1 }) },
  { name: 'infer-types', props: { columns: undefined, inferColumnTypes: true }, needs: ['inferPart'] },
  { name: 'select-column', props: { rowSelectColumn: {} as never, enableRowSelection: true } },
  // The touch code loads on the first touch input. Loaded, it adds `cg-swipe-on` to the root. Cold, the root has no such class yet.
  { name: 'touch', props: { swipeActions: { end: [{ key: 'del', label: 'Delete', onAction: noop }] } as never, onRefresh: noop } },
  { name: 'charts-model', props: { defaultChartModels: [{ id: 'c1', type: 'bar', title: 'Qty', categoryKey: 'name', seriesKeys: ['qty'] } as never] }, needs: ['chartPart'] },
];

// ---------- mounting ----------

/** What a test hands in, so the cold test can use the React, the grid and the parts of its own module graph. */
export interface RootEnv {
  act: (fn: () => Promise<void>) => Promise<void>;
  createRoot: (el: Element) => { render: (node: React.ReactNode) => void; unmount: () => void };
  Grid: React.ComponentType<Record<string, unknown>>;
  /** The exports of `components/lazyParts`, to read their status */
  parts: Record<string, unknown>;
}

const status = (parts: Record<string, unknown>, name: string): string => {
  const p = parts[name] as { status?: () => string } | undefined;
  return typeof p?.status === 'function' ? p.status() : 'none';
};

/** True while any lazy part of the React grid is still downloading */
export const anyLoading = (parts: Record<string, unknown>): boolean => Object.keys(parts).some((k) => status(parts, k) === 'loading');

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Mounts a fixture and returns the whole grid root once it has settled: the parts the fixture asked for are ready, no
 * part is downloading, and two reads in a row, 25 ms apart, are the same.
 */
export async function mountRootFixture(
  f: RootFixture,
  env: RootEnv,
  serialise: (root: Element) => string,
  /** Called right after the first commit and the fixture's `act`, before any microtask of a download can run. Mounts and acts in a synchronous `act`. */
  firstCommit?: (root: HTMLElement) => void
): Promise<{ html: string; unmount: () => void }> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = env.createRoot(container);
  let api!: CobaltGridApi<Rec>;
  const Grid = env.Grid;
  const element = (
    <Grid
      rows={makeRows()}
      columns={COLS}
      getRowId={(d: Rec) => d.id as number}
      {...(f.props as Record<string, unknown>)}
      onGridReady={(a: CobaltGridApi<Rec>) => {
        api = a;
      }}
    />
  );
  const rootEl = (): HTMLElement => {
    const el = container.querySelector('.cg-root');
    if (!el) throw new Error(`${f.name}: no .cg-root`);
    return el as HTMLElement;
  };
  const engine = () => api.engine as GridEngine<Rec>;
  if (firstCommit) {
    const sync = env.act as unknown as (fn: () => void) => void;
    sync(() => root.render(element));
    // An act that returns a promise starts it, and the first read does not wait for it
    if (f.act) sync(() => void f.act!({ engine: engine(), api, root: rootEl() }));
    firstCommit(rootEl());
  } else {
    await env.act(async () => root.render(element));
    if (f.act) await env.act(async () => void (await f.act!({ engine: engine(), api, root: rootEl() })));
  }
  let prev = '';
  let same = 0;
  let html = '';
  for (let i = 0; i < 200 && same < 2; i++) {
    await env.act(async () => sleep(25));
    html = serialise(rootEl());
    same = html === prev && !anyLoading(env.parts) ? same + 1 : 0;
    prev = html;
  }
  if (same < 2) throw new Error(`${f.name}: the grid did not settle`);
  for (const n of f.needs ?? []) if (status(env.parts, n) !== 'ready') throw new Error(`${f.name}: part ${n} is ${status(env.parts, n)}, not ready`);
  return {
    html,
    unmount: () => {
      root.unmount();
      container.remove();
    },
  };
}
