import { afterEach, describe, expect, it, vi } from 'vitest';

// The imperative api is what apps hold on to. Its members must not change when features move into lazily loaded code, and calling any
// of them before that code has arrived must not throw.
vi.setConfig({ testTimeout: 30_000 });
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Row = { id: number; name: string; qty: number };
const ROWS: Row[] = [
  { id: 1, name: 'a', qty: 1 },
  { id: 2, name: 'b', qty: 2 },
  { id: 3, name: 'c', qty: 3 },
];
const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];
type Fn = (...args: unknown[]) => unknown;

const cleanup: Array<() => void | Promise<void>> = [];
const actEnv = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
afterEach(async () => {
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const fn of cleanup.splice(0)) await fn();
  document.body.innerHTML = '';
});

/** A page that has loaded nothing. The grid is drawn, and its api is read at once, before any part has arrived. */
async function cold(props: Record<string, unknown> = {}) {
  vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const lib = await import('../index');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  // The parts that were asked for arrive after the test body, so they are let in before the grid goes
  cleanup.push(async () => {
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 150));
    });
    await React.act(() => root.unmount());
  });
  const apiRef = { current: null as Record<string, unknown> | null };
  React.act(() => {
    root.render(<lib.CobaltGrid<Row> rows={ROWS} columns={COLUMNS} getRowId={(r) => r.id} apiRef={apiRef as never} {...props} />);
  });
  // The parts that load from here on are no business of act, which is back on when the test is over
  actEnv.IS_REACT_ACT_ENVIRONMENT = false;
  /** Lets the parts in, inside act */
  const settle = async (ms = 100) => {
    actEnv.IS_REACT_ACT_ENVIRONMENT = true;
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, ms));
    });
    actEnv.IS_REACT_ACT_ENVIRONMENT = false;
  };
  return { React, lib, host, settle, api: apiRef.current! };
}

/** The keys of what `useCobaltGrid` returns: the members the api reads live from it */
async function hookMembers(React: typeof import('react'), lib: typeof import('../index')): Promise<string[]> {
  let keys: string[] = [];
  function Probe() {
    keys = Object.keys(lib.useCobaltGrid<Row>({ rows: ROWS, columns: COLUMNS, getRowId: (r) => r.id })).sort();
    return null;
  }
  const root = (await import('react-dom/client')).createRoot(document.createElement('div'));
  cleanup.push(() => React.act(() => root.unmount()));
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  React.act(() => root.render(<Probe />));
  return keys;
}

describe('the members of the api', () => {
  it('the methods the component defines', async () => {
    const { api } = await cold();
    expect(Object.keys(api).sort()).toMatchSnapshot();
  });

  it('the members that come from the hook, and their types', async () => {
    const { React, lib, api } = await cold();
    const keys = await hookMembers(React, lib);
    // Each is reachable from the api, and is of the same kind there as in the hook
    expect(keys.map((k) => `${k}: ${typeof api[k]}`)).toMatchSnapshot();
  });
});

// Harmless arguments for each method. A method with no entry here fails the test below, so a new method must be added.
const cell = { rowIndex: 0, colIndex: 0 };
const range = { start: cell, end: { rowIndex: 1, colIndex: 1 } };
const CALLS: Record<string, unknown[]> = {
  addCalculatedColumn: [{ key: 'dbl', title: 'Double', expression: '{qty} * 2' }],
  addColumn: [{ key: 'added', title: 'Added' }],
  addRangeHighlight: [{ id: 'h', range, color: '#ff0000' }],
  addRecord: [],
  autoSizeColumns: [],
  clearRangeHighlights: [],
  clearSavedState: [],
  closeFind: [],
  closeSideBar: [],
  copySelectedRows: [],
  createChart: [{ type: 'bar', category: 'name', series: ['qty'] }],
  duplicateColumn: ['qty'],
  editRecord: [1],
  exportAs: ['csv'],
  find: ['a'],
  findNext: [],
  findPrevious: [],
  fitColumns: [],
  flashCells: [[{ rowId: 1, colKey: 'qty' }]],
  focus: [],
  getCalculatedColumns: [],
  getCellAtPoint: [1, 1],
  getCellRect: [{ rowId: 1, colKey: 'qty' }],
  getChartModels: [],
  getContext: [],
  getEditingCell: [],
  getScrollPosition: [],
  getSideBarPanel: [],
  hidePopup: [],
  importFile: [new File(['name,qty\nz,9'], 'in.csv')],
  isFullScreen: [],
  openChartBuilder: [],
  openSideBar: ['columns'],
  removeCalculatedColumn: ['dbl'],
  removeChart: ['nope'],
  removeColumn: ['added'],
  removeRangeHighlight: ['h'],
  resetColumns: [],
  scrollTo: [{ top: 0, left: 0 }],
  scrollToCell: [0, 0],
  scrollToRow: [0],
  setChartModels: [[]],
  setFullScreen: [false],
  setPinnedArea: ['left', { width: 100 }],
  setZoom: [1],
  showPopup: [{ x: 1, y: 1 }, 'hello'],
  startEditing: [0, 0],
  stopEditing: [true],
  updateChart: ['nope', { title: 'T' }],
};

describe('calling the api before the parts have loaded', () => {
  it('has a harmless call for every method, so the list above stays whole', async () => {
    const { api } = await cold();
    expect(Object.keys(api).sort()).toEqual(Object.keys(CALLS).sort());
  });

  it('none of the methods throws, and none of the promises they give is rejected', async () => {
    const { settle, api } = await cold({ enableFind: true, enableCharts: true, sideBar: true, enableCalculatedColumns: true, fileImport: true });
    // jsdom has no downloads and no canvas
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const problems: string[] = [];
    const pending: Array<Promise<unknown>> = [];
    for (const [name, args] of Object.entries(CALLS)) {
      try {
        const result = (api[name] as Fn)(...args);
        if (result instanceof Promise) pending.push(result.catch((e: unknown) => void problems.push(`${name} rejected: ${String(e)}`)));
      } catch (e) {
        problems.push(`${name} threw: ${String(e)}`);
      }
    }
    await Promise.all(pending);
    await settle();
    expect(problems).toEqual([]);
  });

  it('none of the methods that come from the hook throws either', async () => {
    const { React, lib, api } = await cold();
    const hookCalls: Record<string, unknown[]> = {
      applyEdits: [[]],
      applySmartFill: [range, { start: { rowIndex: 2, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } }],
      bindEntry: ['x'],
      clearRanges: [[]],
      commitCellEdit: [1, 'name', 'z'],
      commitCellEdits: [[], 'edit'],
      copyRangeToTSV: [range],
      deleteRows: [[]],
      getEvaluatedValue: [0, 0],
      getHeldEdits: [],
      getRangeValues: [range],
      getRawFormulaOrValue: [0, 0],
      insertRow: [],
      isEditHeld: [1, 'name'],
      loadFormulas: [],
      pasteMatrixAt: [0, 0, []],
      pasteTSVAt: [0, 0, ''],
      pushUndoAction: ['step', { undo: () => undefined, redo: () => undefined }],
      prepareRowsForExport: [[], []],
      previewFormula: ['=1+1', null],
      redo: [],
      requestAdd: [[]],
      revertEdits: [],
      rowDataTick: [{ id: 1, kind: 'data', data: ROWS[0] }],
      saveEdits: [],
      undo: [],
      valuesForExport: [[], []],
    };
    // Every function the hook hands out has a call here
    expect(Object.keys(hookCalls).sort()).toEqual((await hookMembers(React, lib)).filter((k) => typeof api[k] === 'function').sort());
    const problems: string[] = [];
    const pending: Array<Promise<unknown>> = [];
    for (const [name, args] of Object.entries(hookCalls)) {
      try {
        const result = (api[name] as Fn)(...args);
        if (result instanceof Promise) pending.push(result.catch((e: unknown) => void problems.push(`${name} rejected: ${String(e)}`)));
      } catch (e) {
        problems.push(`${name} threw: ${String(e)}`);
      }
    }
    await Promise.all(pending);
    expect(problems).toEqual([]);
  });

  it('the api object is the same one on every render, and its live members stay live', async () => {
    const { React, lib, host, settle, api } = await cold();
    await settle();
    const root = (await import('react-dom/client')).createRoot(host.appendChild(document.createElement('div')));
    cleanup.push(() => React.act(() => root.unmount()));
    const seen: unknown[] = [];
    const draw = async (rows: Row[]) => {
      actEnv.IS_REACT_ACT_ENVIRONMENT = true;
      await React.act(async () => {
        root.render(<lib.CobaltGrid<Row> rows={rows} columns={COLUMNS} getRowId={(r) => r.id} onGridReady={(a) => void seen.push(a)} />);
      });
    };
    await draw(ROWS);
    await draw(ROWS.slice(0, 2));
    await settle(50);
    expect(seen).toHaveLength(1);
    const other = seen[0] as { state: { visibleRows: unknown[] } };
    expect(other.state.visibleRows).toHaveLength(2);
    expect((api as unknown as { state: { visibleRows: unknown[] } }).state.visibleRows).toHaveLength(3);
  });
});
