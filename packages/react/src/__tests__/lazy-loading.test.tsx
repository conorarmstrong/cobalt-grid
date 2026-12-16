import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A lazy part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Each test starts with nothing loaded. `vitest.setup.ts` loads everything for the other files.
async function fresh(liveViews = true, keys = liveViews) {
  vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const core = { ...(await import('@cobalt-grid/core')), ...(await import('@cobalt-grid/core/internal')) };
  const lib = await import('../index');
  const parts = await import('../components/lazyParts');
  // The live views of the body and the header are what the tests click on. They load after the first render, so they are in first.
  if (liveViews) {
    await parts.domLivePart.load();
    await parts.domHeaderLivePart.load();
  }
  // The keys come with the live views, so a key in a test reaches the grid in the same turn
  if (keys) await parts.inputPart.load();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanup.push(() => React.act(() => root.unmount()));
  return { React, core, lib, parts, host, root };
}

const cleanup: Array<() => void> = [];
const drawn: unknown[] = [];
const draw = ({ value }: { value: unknown }) => {
  drawn.push(value);
  return <b>{String(value)}</b>;
};
const columns = [
  { key: 'a', title: 'A', dataType: 'number' as const },
  { key: 'b', title: 'B', dataType: 'number' as const, cellRenderer: draw },
];
const rows = [
  { id: 1, a: 2 },
  { id: 2, a: 3, b: '=A1+A2' },
];
const formulaCell = (host: HTMLElement) => host.querySelectorAll('.cg-body [role="gridcell"]')[3] as HTMLElement;

beforeEach(() => drawn.splice(0));
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
  vi.doUnmock('../components/grid/Menus');
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('the live views of the body and the header', () => {
  it('draw static rows and header first, and take over when they have loaded', async () => {
    const { React, lib, parts, host, root } = await fresh(false);
    const cols = [{ key: 'a', title: 'A', dataType: 'number' as const }];
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={cols} getRowId={(r: { id: number }) => r.id} />));
    // The first render has the rows and the header, from the same models the live view draws
    expect(host.querySelectorAll('.cg-body-rows .cg-row').length).toBe(2);
    expect(host.querySelector('.cg-header-cell')).not.toBeNull();
    expect(parts.domLivePart.status()).not.toBe('idle');
    // The static markup is not the live view: a click on a cell selects nothing
    const cell = () => host.querySelector('[data-ri="1"] [data-ci="0"]') as HTMLElement;
    const before = cell();
    await React.act(async () => {
      before.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(cell().classList.contains('cg-cell-active')).toBe(false);
    await React.act(async () => {
      await parts.domLivePart.load();
      await parts.domHeaderLivePart.load();
    });
    expect(host.querySelectorAll('.cg-body-rows .cg-row').length).toBe(2);
    expect(cell()).not.toBe(before);
    await React.act(async () => {
      cell().dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    });
    expect(cell().classList.contains('cg-cell-active')).toBe(true);
  });
});

describe('the static header', () => {
  it('draws a box with the filter text for each floating filter and no header style, and the live header adds the style', async () => {
    const { React, lib, parts, host, root } = await fresh(false);
    const cols = [
      { key: 'a', title: 'A', dataType: 'number' as const, headerStyle: { color: 'rgb(1, 2, 3)' } },
      { key: 'b', title: 'B', dataType: 'number' as const, filterable: false },
    ];
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () =>
      root.render(<lib.CobaltGrid rows={rows} columns={cols} getRowId={(r: { id: number }) => r.id} showFloatingFilters apiRef={api as never} />)
    );
    await React.act(async () => api.current!.engine.setColumnFilter({ colKey: 'a', operator: 'equals', value: 7 }));
    const box = () => host.querySelector<HTMLInputElement>('[data-filter-col="a"] .cg-floating-filter-input');
    const cell = () => host.querySelector<HTMLElement>('.cg-header-cell[data-col-key="a"]')!;
    // Static: the box is there, with the filter in it, the second column has none, and the style an app gave the header is not drawn yet
    expect(box()).not.toBeNull();
    expect(box()!.value).toBe('=7');
    expect(host.querySelector('[data-filter-col="b"] input')).toBeNull();
    expect(cell().style.color).toBe('');
    await React.act(async () => {
      await parts.domHeaderLivePart.load();
    });
    expect(box()!.value).toBe('=7');
    expect(cell().style.color).toBe('rgb(1, 2, 3)');
  });
});

describe('the takeover of the static body', () => {
  it('keeps the scroll position and the focus the user gave the static viewport', async () => {
    const { React, lib, parts, host, root } = await fresh(false);
    const many = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, a: i }));
    const cols = [{ key: 'a', title: 'A', dataType: 'number' as const }];
    await React.act(async () => root.render(<lib.CobaltGrid rows={many} columns={cols} getRowId={(r: { id: number }) => r.id} height={300} />));
    const staticViewport = host.querySelector('.cg-viewport') as HTMLElement;
    expect(staticViewport.hasAttribute('data-cg-live')).toBe(false);
    staticViewport.scrollTop = 120;
    staticViewport.scrollLeft = 7;
    staticViewport.focus();
    expect(document.activeElement).toBe(staticViewport);
    await React.act(async () => {
      await parts.domLivePart.load();
      await parts.domHeaderLivePart.load();
    });
    const liveViewport = host.querySelector('.cg-viewport') as HTMLElement;
    expect(liveViewport.hasAttribute('data-cg-live')).toBe(true);
    expect(liveViewport).not.toBe(staticViewport);
    expect(liveViewport.scrollTop).toBe(120);
    expect(liveViewport.scrollLeft).toBe(7);
    expect(document.activeElement).toBe(liveViewport);
  });
});

describe('formulas', () => {
  it('load themselves, and the cell shows a mark and never its formula', async () => {
    const { React, core, lib, host, root } = await fresh();
    const request = vi.spyOn(core.formulasPart, 'request');
    request.mockImplementation(() => undefined);
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    expect(formulaCell(host).textContent).toBe('…');
    expect(formulaCell(host).getAttribute('aria-busy')).toBe('true');
    expect(host.textContent).not.toContain('=A1');
    expect(request).toHaveBeenCalled();
    // The column's own renderer is not asked to draw a value that is not there
    expect(drawn).not.toContain('…');
    await React.act(async () => {
      await core.formulasPart.load();
    });
    expect(formulaCell(host).textContent).toBe('5');
    expect(formulaCell(host).hasAttribute('aria-busy')).toBe(false);
  });

  it('are not loaded by a grid that has none', async () => {
    const { React, core, lib, root } = await fresh();
    await React.act(async () => root.render(<lib.CobaltGrid rows={[rows[0]!]} columns={columns} />));
    await new Promise((r) => setTimeout(r, 20));
    expect(core.formulasPart.status()).toBe('idle');
  });

  it('are there from the first draw after preload', async () => {
    const { React, lib, host, root } = await fresh();
    await lib.preload('formulas');
    React.act(() => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    expect(formulaCell(host).textContent).toBe('5');
  });

  it('work in positional mode too', async () => {
    const { React, core, lib, host, root } = await fresh();
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} formulaReferences="positional" />));
    await React.act(async () => {
      await core.formulasPart.load();
    });
    expect(formulaCell(host).textContent).toBe('5');
  });

  it('copy event puts the formula, not the loading mark, in the html flavor too', async () => {
    const { React, core, lib, host, root } = await fresh();
    vi.spyOn(core.formulasPart, 'request').mockImplementation(() => undefined);
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} apiRef={api as never} />));
    await React.act(async () => api.current!.engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } }]));
    const store: Record<string, string> = {};
    const ev = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { setData: (t: string, v: string) => (store[t] = v), getData: () => '' } });
    await React.act(async () => void host.querySelector('.cg-viewport')!.dispatchEvent(ev));
    expect(store['text/html']).toContain('=A1+A2');
    expect(store['text/html']).not.toContain('\u2026');
  });

  it('copy as formulas while loading, and loadFormulas gives the engine', async () => {
    const { React, core, lib, root } = await fresh();
    vi.spyOn(core.formulasPart, 'request').mockImplementation(() => undefined);
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} apiRef={api as never} />));
    expect(api.current!.formulaEngine).toBeNull();
    expect(api.current!.copyRangeToTSV({ start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } })).toBe('=A1+A2');
    let engine: unknown;
    await React.act(async () => {
      engine = await api.current!.loadFormulas();
    });
    expect(engine).toBe(api.current!.formulaEngine);
    expect(api.current!.getEvaluatedValue(1, 1)).toBe(5);
  });

  it('say so when they cannot load, and Retry loads them', async () => {
    const { React, core, lib, host, root } = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    const real = core.formulasPart.load;
    Object.assign(
      core.formulasPart,
      core.createLazyPart('formulas', async () => {
        if (!ok) throw new Error('offline');
        return real();
      })
    );
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    const retry = await vi.waitFor(() => {
      const btn = host.querySelector<HTMLButtonElement>('.cg-notice .cg-btn');
      expect(btn).not.toBeNull();
      return btn!;
    });
    expect(host.querySelector('.cg-notice')!.textContent).toContain('could not be loaded');
    ok = true;
    await React.act(async () => {
      retry.click();
      await core.formulasPart.load();
    });
    expect(formulaCell(host).textContent).toBe('5');
    expect(host.querySelector('.cg-notice')).toBeNull();
  });
});

describe('menus, charts and export', () => {
  const exportButton = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLButtonElement>('.cg-toolbar button')].find((b) => b.textContent?.includes('Export'))!;

  it('a menu opens once it has loaded', async () => {
    const { React, lib, parts, host, root } = await fresh();
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    await React.act(async () => {
      exportButton(host).click();
    });
    await React.act(async () => {
      await parts.menusPart.load();
    });
    expect(document.querySelector('[role="menu"]')?.textContent).toContain('Excel');
  });

  it('a menu that cannot load says so', async () => {
    vi.doMock('../components/grid/Menus', () => {
      throw new Error('offline');
    });
    const { React, lib, parts, host, root } = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    await React.act(async () => {
      exportButton(host).click();
      await parts.menusPart.load().catch(() => undefined);
    });
    expect(host.querySelector('.cg-notice')?.textContent).toContain('could not be loaded');
  });

  it('exportAs waits for the writers, and a CSV waits for formulas', async () => {
    const { React, core, lib, root } = await fresh();
    vi.spyOn(core.formulasPart, 'request').mockImplementation(() => undefined);
    const files: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (files.push(b), 'blob:x')) as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} apiRef={api as never} />));
    expect(core.exportPart.get()).toBeUndefined();
    await React.act(() => api.current!.exportAs('csv'));
    const text = await new Promise<string>((done) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result));
      r.readAsText(files[0]!);
    });
    expect(text).toContain('3,5');
    expect(core.exportPart.get()).toBeUndefined();
    await React.act(() => api.current!.exportAs('xlsx'));
    await React.act(() => api.current!.exportAs('pdf'));
    expect(files.length).toBe(3);
    expect(files[1]!.size).toBeGreaterThan(400);
  });

  const catchFiles = () => {
    const files: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (files.push(b), 'blob:x')) as never;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    return files;
  };
  const textOf = (blob: Blob) =>
    new Promise<string>((done) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result));
      r.readAsText(blob);
    });

  it('an export before its part loads waits for it and writes the same file', async () => {
    const { React, core, lib, parts, root } = await fresh();
    await core.preload('formulas', 'export');
    const files = catchFiles();
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} apiRef={api as never} />));
    expect(parts.exportRunPart.get()).toBeUndefined();
    let done: Promise<void> | undefined;
    React.act(() => {
      done = api.current!.exportAs('csv', 'first');
    });
    expect(files.length).toBe(0);
    await React.act(() => done!);
    expect(parts.exportRunPart.status()).toBe('ready');
    // Once loaded, an export writes its file at once
    React.act(() => void api.current!.exportAs('csv', 'second'));
    expect(files.length).toBe(2);
    expect(await textOf(files[0]!)).toBe(await textOf(files[1]!));
    expect(await textOf(files[0]!)).toContain('3,5');
  });

  it('an export whose part cannot load says so and writes nothing', async () => {
    const { React, lib, parts, host, root } = await fresh();
    vi.spyOn(parts.exportRunPart, 'load').mockRejectedValue(new Error('offline'));
    const files = catchFiles();
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} apiRef={api as never} />));
    await React.act(() => api.current!.exportAs('csv'));
    expect(files.length).toBe(0);
    expect(host.querySelector('.cg-notice')?.textContent).toContain('could not be loaded');
  });

  it('an export does not run for a grid that has gone before its part arrives', async () => {
    const { React, lib, parts, root } = await fresh();
    const files = catchFiles();
    // Hold the load until the grid has gone, however fast the import is
    const realLoad = parts.exportRunPart.load.bind(parts.exportRunPart);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held = vi.spyOn(parts.exportRunPart, 'load').mockImplementation(async () => {
      await gate;
      return realLoad();
    });
    vi.spyOn(parts.exportRunPart, 'request').mockImplementation(() => undefined);
    const api = { current: null as import('../index').CobaltGridApi | null };
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} apiRef={api as never} />));
    const done = api.current!.exportAs('json');
    await React.act(async () => root.unmount());
    release();
    await done;
    held.mockRestore();
    expect(parts.exportRunPart.status()).toBe('ready');
    expect(files.length).toBe(0);
  });

  it('a cell menu opened before the menus load shows its items, the custom ones too, once they have', async () => {
    const { React, lib, parts, host, root } = await fresh();
    vi.spyOn(parts.menusPart, 'request').mockImplementation(() => undefined);
    const contextMenuItems = vi.fn((_p: unknown, defaults: Array<Record<string, unknown>>) => [...defaults, { key: 'mine', label: 'Mine', onSelect: () => undefined }]);
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} contextMenuItems={contextMenuItems as never} />));
    expect(parts.menusPart.get()).toBeUndefined();
    await React.act(async () => {
      host.querySelector('.cg-body [role="gridcell"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await React.act(async () => {
      await parts.menusPart.load();
    });
    const labels = [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent);
    expect(labels.some((l) => l?.startsWith('Copy'))).toBe(true);
    expect(labels.some((l) => l?.includes('CSV'))).toBe(true);
    expect(labels).toContain('Mine');
    expect(contextMenuItems).toHaveBeenCalledWith(expect.objectContaining({ rowIndex: 0, colIndex: 0 }), expect.any(Array));
  });

  it('a cell menu that cannot load says so and opens nothing', async () => {
    vi.doMock('../components/grid/Menus', () => {
      throw new Error('offline');
    });
    const { React, lib, parts, host, root } = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    await React.act(async () => {
      host.querySelector('.cg-body [role="gridcell"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      await parts.menusPart.load().catch(() => undefined);
    });
    expect(host.querySelector('.cg-notice')?.textContent).toContain('could not be loaded');
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('a chart loads when it is opened', async () => {
    const { React, lib, parts, host, root } = await fresh();
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} />));
    expect(parts.chartPart.status()).toBe('idle');
    const chart = [...host.querySelectorAll<HTMLButtonElement>('.cg-toolbar button')].find((b) => b.textContent?.includes('Chart'))!;
    await React.act(async () => {
      chart.click();
    });
    await React.act(async () => {
      await parts.chartPart.load();
    });
    expect(host.querySelector('svg[role="img"], .cg-chart, [class*="cg-chart"]')).not.toBeNull();
  });

  it('preload with no names loads every part', async () => {
    const { core, lib, parts } = await fresh();
    await lib.preload();
    expect([core.formulasPart, core.exportPart, parts.menusPart, parts.chartPart].map((p) => p.status())).toEqual(Array(4).fill('ready'));
    expect([parts.aiPart, parts.selectionToolsPart, parts.importRunPart].map((p) => p.status())).toEqual(Array(3).fill('ready'));
  });
});

describe('fill', () => {
  const fillRows = [
    { id: 1, a: 5 },
    { id: 2, a: null },
    { id: 3, a: null },
  ];
  const fillColumns = [{ key: 'a', title: 'A', dataType: 'number' as const, editable: true, width: 100 }];
  const values = (api: { current: import('../index').CobaltGridApi | null }) =>
    api.current!.engine.getState().visibleRows.map((r) => (r.data as { a: unknown }).a);

  async function setup(extra: Record<string, unknown> = {}) {
    const f = await fresh();
    // The idle preload would load the part before the test can look at it
    vi.spyOn(f.parts.fillPart, 'request').mockImplementation(() => undefined);
    const api = { current: null as import('../index').CobaltGridApi | null };
    await f.React.act(async () =>
      f.root.render(<f.lib.CobaltGrid rows={fillRows} columns={fillColumns} getRowId={(d: { id: number }) => d.id} apiRef={api as never} {...extra} />)
    );
    await f.React.act(async () => {
      api.current!.engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
      api.current!.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
    });
    return { ...f, api };
  }
  const ctrlD = (host: HTMLElement) =>
    host.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true, cancelable: true }));

  it('is not loaded by a grid that has not filled', async () => {
    const { parts } = await setup();
    expect(parts.fillPart.status()).toBe('idle');
  });

  it('the first Ctrl+D before the part has loaded fills once it has, as one undo step', async () => {
    const { React, parts, host, api } = await setup();
    expect(parts.fillPart.get()).toBeUndefined();
    let prevented = false;
    await React.act(async () => {
      prevented = !ctrlD(host);
      // Nothing is filled yet, and the part is on its way
      expect(values(api)).toEqual([5, null, null]);
    });
    expect(prevented).toBe(true);
    await React.act(async () => {
      await parts.fillPart.load();
    });
    expect(values(api)).toEqual([5, 5, 5]);
    await React.act(async () => api.current!.undo());
    expect(values(api)).toEqual([5, null, null]);
  });

  it('keeps to onBeforeCellChange when it fills after the load', async () => {
    const { React, parts, host, api } = await setup({
      onBeforeCellChange: (p: { row: { id: unknown } }) => (p.row.id === 2 ? false : undefined),
    });
    await React.act(async () => {
      ctrlD(host);
      await parts.fillPart.load();
    });
    expect(values(api)).toEqual([5, null, 5]);
  });

  it('does not fill a read-only grid', async () => {
    const { React, parts, host, api } = await setup({ readOnly: true });
    await React.act(async () => {
      ctrlD(host);
      await parts.fillPart.load();
    });
    expect(values(api)).toEqual([5, null, null]);
  });

  it('a drag of the fill handle loads the part and fills on mouse up', async () => {
    const { React, parts, host, api } = await setup();
    await React.act(async () => {
      api.current!.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }]);
    });
    const request = vi.mocked(parts.fillPart.request);
    const handle = host.querySelector<HTMLElement>('[data-fill]')!;
    await React.act(async () => {
      handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    });
    expect(request).toHaveBeenCalled();
    await React.act(async () => {
      api.current!.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await parts.fillPart.load();
    });
    expect(values(api)).toEqual([5, 5, 5]);
  });

  it('says so when the part cannot load, and fills nothing', async () => {
    const { React, parts, host, api } = await setup();
    vi.spyOn(parts.fillPart, 'load').mockRejectedValue(new Error('offline'));
    await React.act(async () => {
      ctrlD(host);
    });
    expect(values(api)).toEqual([5, null, null]);
    expect(host.textContent).toContain('could not be loaded');
  });

  it('does not fill a grid that has gone before the part arrives', async () => {
    const { React, parts, host, api, root } = await setup();
    const engine = api.current!.engine;
    // Hold the load until the grid has gone, however fast the import is
    const realLoad = parts.fillPart.load.bind(parts.fillPart);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held = vi.spyOn(parts.fillPart, 'load').mockImplementation(async () => {
      await gate;
      return realLoad();
    });
    await React.act(async () => {
      ctrlD(host);
    });
    await React.act(async () => root.unmount());
    held.mockRestore();
    await React.act(async () => {
      release();
      await parts.fillPart.load();
    });
    expect(engine.getState().visibleRows.map((r) => (r.data as { a: unknown }).a)).toEqual([5, null, null]);
  });
});

describe('remote cursors', () => {
  const sam = { rowKey: '2', columnKey: 'a', userName: 'Sam Ortiz', color: '#e11d48' };

  it('are not loaded by a grid without cursors, nor by an empty list', async () => {
    const { React, lib, parts, root, host } = await fresh();
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} columns={columns} getRowId={(d: { id: number }) => d.id} remoteCursors={[]} />));
    await new Promise((r) => setTimeout(r, 20));
    expect(parts.remoteCursorsPart.status()).toBe('idle');
    expect(host.querySelector('[data-remote-cursor-announcer]')).toBeNull();
  });

  it('load when the grid is given cursors, then draw them and announce the user who joined', async () => {
    const { React, lib, parts, root, host } = await fresh();
    const grid = (cursors: (typeof sam)[]) => <lib.CobaltGrid rows={rows} columns={columns} getRowId={(d: { id: number }) => d.id} remoteCursors={cursors} />;
    await React.act(async () => root.render(grid([])));
    expect(parts.remoteCursorsPart.status()).toBe('idle');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await React.act(async () => root.render(grid([sam])));
      await React.act(async () => {
        await parts.remoteCursorsPart.load();
      });
      expect(host.querySelector('.cg-remote-cursor-label')?.textContent).toBe('Sam Ortiz');
      await React.act(async () => {
        vi.advanceTimersByTime(1100);
      });
      expect(host.querySelector('[data-remote-cursor-announcer]')?.textContent).toBe('Sam Ortiz joined');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a grid that starts with cursors does not announce the ones that were there', async () => {
    const { React, lib, parts, root, host } = await fresh();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await React.act(async () =>
        root.render(<lib.CobaltGrid rows={rows} columns={columns} getRowId={(d: { id: number }) => d.id} remoteCursors={[sam]} />)
      );
      await React.act(async () => {
        await parts.remoteCursorsPart.load();
      });
      await React.act(async () => {
        vi.advanceTimersByTime(1100);
      });
      expect(host.querySelector('.cg-remote-cursor-label')?.textContent).toBe('Sam Ortiz');
      expect(host.querySelector('[data-remote-cursor-announcer]')?.textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('server rendering', () => {
  it('starts no download, and preload puts results in the page', async () => {
    const { React, core, lib } = await fresh();
    const { renderToString } = await import('react-dom/server');
    expect(renderToString(React.createElement(lib.CobaltGrid as never, { rows, columns } as never))).toContain('…');
    await lib.preload('formulas');
    expect(renderToString(React.createElement(lib.CobaltGrid as never, { rows, columns } as never))).toContain('<b>5</b>');
    expect(core.formulasPart.preloaded()).toBe(true);
  });

  it('hydrates without a mismatch when another grid has loaded formulas already', async () => {
    const { React, core, lib } = await fresh();
    const { renderToString } = await import('react-dom/server');
    const { hydrateRoot } = await import('react-dom/client');
    const el = () => React.createElement(lib.CobaltGrid as never, { rows, columns } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    host.innerHTML = renderToString(el());
    await core.formulasPart.load();
    const errors: unknown[] = [];
    let root!: ReturnType<typeof hydrateRoot>;
    await React.act(async () => {
      root = hydrateRoot(host, el(), { onRecoverableError: (e) => errors.push(e) });
    });
    cleanup.push(() => React.act(() => root.unmount()));
    expect(errors).toEqual([]);
    expect(formulaCell(host).textContent).toBe('5');
  });
});

describe('cell notes', () => {
  it('Shift+F2 before the note code arrives opens the note, and starts no cell edit', async () => {
    const { React, lib, parts, host, root } = await fresh();
    // Hold the part back until the key has been pressed
    const request = vi.spyOn(parts.sheetDialogsPart, 'request');
    request.mockImplementation(() => undefined);
    await React.act(async () =>
      root.render(
        <lib.CobaltGrid
          rows={[{ id: 1, a: 1 }, { id: 2, a: 2 }]}
          columns={[{ key: 'a', title: 'A', dataType: 'number' as const, editable: true }]}
          getRowId={(d: { id: number }) => d.id}
          enableCellNotes
        />
      )
    );
    expect(parts.sheetDialogsPart.status()).not.toBe('ready');
    const target = host.querySelector<HTMLElement>('.cg-body [data-ri="1"] [data-ci="0"]')!;
    React.act(() => {
      target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      host.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect(host.querySelector('.cg-cell-editor')).toBeNull();
    await React.act(async () => {
      await parts.sheetDialogsPart.load();
    });
    await vi.waitFor(() => expect(document.querySelector('textarea.cg-note-text')).toBeTruthy(), { timeout: 8000 });
    expect(host.querySelector('.cg-cell-editor')).toBeNull();
  });
});

describe('keys', () => {
  const keyRows = [{ id: 1, a: 1 }, { id: 2, a: 2 }, { id: 3, a: 3 }];
  const keyColumns = [{ key: 'a', title: 'A', dataType: 'number' as const, editable: true }];
  async function setup(extra: Record<string, unknown> = {}) {
    const f = await fresh(true, false);
    // Hold the part back until a key has been pressed. The mount also asks for it with `load`, for the announcer, which
    // would otherwise let it arrive whenever the download ends. So the load calls made while the grid mounts never finish.
    vi.spyOn(f.parts.inputPart, 'request').mockImplementation(() => undefined);
    const held = vi.spyOn(f.parts.inputPart, 'load').mockImplementation(() => new Promise(() => undefined));
    const api = { current: null as import('../index').CobaltGridApi | null };
    await f.React.act(async () =>
      f.root.render(<f.lib.CobaltGrid rows={keyRows} columns={keyColumns} getRowId={(d: { id: number }) => d.id} apiRef={api as never} {...extra} />)
    );
    held.mockRestore();
    await f.React.act(async () => api.current!.engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    return { ...f, api, extra };
  }
  const press = (host: HTMLElement, init: KeyboardEventInit) =>
    host.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));

  it('is requested when a grid mounts', async () => {
    const f = await fresh(true, false);
    await f.React.act(async () => f.root.render(<f.lib.CobaltGrid rows={keyRows} columns={keyColumns} getRowId={(d: { id: number }) => d.id} />));
    await vi.waitFor(async () => {
      await f.React.act(async () => new Promise((r) => setTimeout(r, 10)));
      expect(f.parts.inputPart.status()).toBe('ready');
    }, { timeout: 8000 });
  });

  it('a key pressed before the part has loaded is replayed once it has, and the page does not scroll meanwhile', async () => {
    const { React, parts, host, api } = await setup();
    expect(parts.inputPart.get()).toBeUndefined();
    let prevented = false;
    await React.act(async () => {
      prevented = !press(host, { key: 'ArrowDown' });
      expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
    });
    expect(prevented).toBe(true);
    await React.act(async () => {
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
  });

  it('keys pressed before the part has loaded are replayed in order', async () => {
    const { React, parts, host, api } = await setup();
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
      press(host, { key: 'ArrowDown' });
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 0 });
  });


  it('a paste typed before the part has loaded pastes once, when the browser sends its own paste event', async () => {
    const { React, parts, host } = await setup();
    const readText = vi.fn(async () => 'x');
    Object.defineProperty(navigator, 'clipboard', { value: { readText, writeText: vi.fn(async () => undefined) }, configurable: true });
    await React.act(async () => {
      press(host, { key: 'v', ctrlKey: true });
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', { value: { getData: () => 'x' } });
      host.querySelector('.cg-viewport')!.dispatchEvent(paste);
      await parts.inputPart.load();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(readText).not.toHaveBeenCalled();
  });

  it('a key the app left alone in onCellKeyDown is replayed', async () => {
    const { React, parts, host, api } = await setup({ onCellKeyDown: () => undefined });
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 1 });
  });

  it('a key the app claimed with onCellKeyDown is not replayed', async () => {
    const { React, parts, host, api } = await setup({ onCellKeyDown: (p: { event: KeyboardEvent }) => p.event.preventDefault() });
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 0 });
  });

  it('a replayed key reads the props of the render the part arrived in', async () => {
    const { React, parts, host, api, lib, root } = await setup();
    // Hold the part back until the app has rendered again
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = parts.inputPart.load.bind(parts.inputPart);
    vi.spyOn(parts.inputPart, 'load').mockImplementation(() => gate.then(real));
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
    });
    await React.act(async () =>
      root.render(<lib.CobaltGrid rows={keyRows} columns={keyColumns} getRowId={(d: { id: number }) => d.id} apiRef={api as never} navigateToNextCell={() => ({ rowIndex: 2, colIndex: 0 })} />)
    );
    await React.act(async () => {
      release();
      await gate;
    });
    // The replay runs once the part has loaded, which is slower under coverage
    await vi.waitFor(() => expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 0 }), { timeout: 8000 });
  });

  it('keys typed into a cell editor do not have their scroll blocked while the part loads', async () => {
    const { React, host } = await setup();
    const input = document.createElement('input');
    host.querySelector('.cg-body [data-ci="0"]')!.appendChild(input);
    let prevented = false;
    await React.act(async () => {
      prevented = !input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    });
    expect(prevented).toBe(false);
  });

  it('the first key typed into a cell before the part has loaded starts an edit with that character once it has', async () => {
    const { React, parts, host, api } = await setup();
    await React.act(async () => {
      press(host, { key: '7' });
      expect(api.current!.engine.getState().editingCell).toBeNull();
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().editingCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
    await vi.waitFor(() => expect((host.querySelector('.cg-cell-editor') as HTMLInputElement | null)?.value).toBe('7'), { timeout: 8000 });
  });

  it('a paste before the part has loaded is taken at once and writes the cell', async () => {
    const { React, parts, host, api } = await setup();
    let prevented = false;
    await React.act(async () => {
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '42' } });
      prevented = !host.querySelector('.cg-viewport')!.dispatchEvent(paste);
    });
    expect(parts.inputPart.get()).toBeUndefined();
    expect(prevented).toBe(true);
    expect(api.current!.engine.getRowById(1)).toMatchObject({ data: { a: 42 } });
  });

  it('a copy chord with no clipboard event, pressed before the part has loaded, copies once it has', async () => {
    const { React, parts, host, api } = await setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { readText: vi.fn(async () => ''), writeText }, configurable: true });
    await React.act(async () => {
      api.current!.engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
      press(host, { key: 'c', ctrlKey: true });
      await parts.inputPart.load();
    });
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('2'), { timeout: 8000 });
  });

  it('the arrow keys move into the header, and on along it, though they were pressed before the part had loaded', async () => {
    const { React, parts, host, api } = await setup();
    const viewport = () => host.querySelector('.cg-viewport')!;
    await React.act(async () => {
      press(host, { key: 'ArrowUp' });
      expect(viewport().getAttribute('aria-activedescendant')).not.toMatch(/-hdr-/);
      await parts.inputPart.load();
    });
    // The row the cell was on is the first, so the key took focus to the header
    expect(viewport().getAttribute('aria-activedescendant')).toMatch(/-hdr-header-0$/);
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
    });
    expect(viewport().getAttribute('aria-activedescendant')).not.toMatch(/-hdr-/);
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('F2 in row edit mode before the part has loaded opens the row once it has', async () => {
    const two = [{ key: 'a', title: 'A', dataType: 'number' as const, editable: true }, { key: 'b', title: 'B', dataType: 'number' as const, editable: true }];
    const { React, parts, host } = await setup({ editMode: 'row', columns: two });
    await React.act(async () => {
      press(host, { key: 'F2' });
      expect(host.querySelectorAll('.cg-cell-editor').length).toBe(0);
      await parts.inputPart.load();
    });
    await vi.waitFor(() => expect(host.querySelectorAll('.cg-cell-editor').length).toBe(2), { timeout: 8000 });
  });

  it('a copy chord pressed before the part has loaded copies the range it was pressed on, though keys follow it', async () => {
    const { React, parts, host, api } = await setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { readText: vi.fn(async () => ''), writeText }, configurable: true });
    await React.act(async () => {
      api.current!.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }]);
      press(host, { key: 'c', ctrlKey: true });
      press(host, { key: 'ArrowDown' });
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('1'), { timeout: 8000 });
  });

  it('a cut chord pressed before the part has loaded clears the cells it was pressed on, though keys follow it', async () => {
    const { React, parts, host, api } = await setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { readText: vi.fn(async () => ''), writeText }, configurable: true });
    await React.act(async () => {
      api.current!.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }]);
      press(host, { key: 'x', ctrlKey: true });
      press(host, { key: 'ArrowDown' });
      await parts.inputPart.load();
    });
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('1'), { timeout: 8000 });
    await vi.waitFor(() => expect(api.current!.engine.getRowById(1)).toMatchObject({ data: { a: null } }), { timeout: 8000 });
    expect(api.current!.engine.getRowById(2)).toMatchObject({ data: { a: 2 } });
  });

  it('a copy chord the app claimed in onCellKeyDown, or pressed with a cell open, copies nothing once the part has loaded', async () => {
    const claim = vi.fn((p: { event: KeyboardEvent }) => p.event.preventDefault());
    const { React, parts, host, api } = await setup({ onCellKeyDown: claim });
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { readText: vi.fn(async () => ''), writeText }, configurable: true });
    await React.act(async () => {
      press(host, { key: 'c', ctrlKey: true });
      await parts.inputPart.load();
    });
    await React.act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(claim).toHaveBeenCalled();
    expect(writeText).not.toHaveBeenCalled();
    expect(api.current).not.toBeNull();
  });

  it('a copy chord pressed with a cell open copies nothing once the part has loaded', async () => {
    const { React, parts, host, api } = await setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { readText: vi.fn(async () => ''), writeText }, configurable: true });
    await React.act(async () => {
      api.current!.engine.setEditingCell({ rowIndex: 0, colIndex: 0, rowId: 1, colKey: 'a' });
      press(host, { key: 'c', ctrlKey: true });
      await parts.inputPart.load();
    });
    await React.act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(writeText).not.toHaveBeenCalled();
  });

  it('says so when the part cannot load for a copy chord', async () => {
    const { React, parts, host } = await setup();
    vi.spyOn(parts.inputPart, 'load').mockRejectedValue(new Error('offline'));
    await React.act(async () => {
      press(host, { key: 'c', ctrlKey: true });
    });
    await vi.waitFor(() => expect(host.textContent).toContain('clipboard is not available'));
  });

  it('the copy button starts the clipboard write in the click, before the part has loaded', async () => {
    const { React, parts, host } = await setup({ columns: [{ key: 'a', title: 'A', dataType: 'number' as const, copyButton: true }] });
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { readText: vi.fn(async () => ''), writeText }, configurable: true });
    const btn = host.querySelector('.cg-body [data-ri="0"] .cg-copy-btn') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    await React.act(async () => {
      btn.click();
      expect(writeText).toHaveBeenCalledWith('1');
    });
    expect(parts.inputPart.get()).toBeUndefined();
  });

  it('startEditing opens a row edit at once, before the part has loaded', async () => {
    const two = [{ key: 'a', title: 'A', dataType: 'number' as const, editable: true }, { key: 'b', title: 'B', dataType: 'number' as const, editable: true }];
    const { React, parts, host, api } = await setup({ editMode: 'row', columns: two });
    let started = false;
    await React.act(async () => {
      started = api.current!.startEditing(0, 0);
    });
    expect(parts.inputPart.get()).toBeUndefined();
    expect(started).toBe(true);
    expect(host.querySelectorAll('.cg-cell-editor').length).toBe(2);
  });

  it('says so when the part cannot load, and the key does nothing', async () => {
    const { React, parts, host, api } = await setup();
    vi.spyOn(parts.inputPart, 'load').mockRejectedValue(new Error('offline'));
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(host.textContent).toContain('could not be loaded');
  });

  it('does not act on a grid that has gone before the part arrives', async () => {
    const { React, parts, host, api, root } = await setup();
    const engine = api.current!.engine;
    await React.act(async () => {
      press(host, { key: 'ArrowDown' });
      root.unmount();
      await parts.inputPart.load();
    });
    expect(engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });
  const cellAt = (host: HTMLElement, ri: number) => host.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="0"]`)!;
  const mouse = (el: Element, type: string, init: MouseEventInit = {}) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...init }));

  it('a press before the part has loaded selects the cell once it has, and a button let go meanwhile ends the drag', async () => {
    const { React, parts, host, api } = await setup();
    await React.act(async () => {
      mouse(cellAt(host, 2), 'mousedown');
      mouse(cellAt(host, 2), 'mouseup');
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 0 });
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 0 });
    // The drag has ended: moving over another cell does not extend the selection
    await React.act(async () => {
      mouse(cellAt(host, 1), 'mouseover');
    });
    expect(api.current!.engine.getState().selectionRanges.at(-1)).toMatchObject({ end: { rowIndex: 2 } });
  });

  it('a press and release before the part has loaded fires onRowClicked once it has', async () => {
    const onRowClicked = vi.fn();
    const { React, parts, host } = await setup({ onRowClicked });
    await React.act(async () => {
      mouse(cellAt(host, 2), 'mousedown');
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      expect(onRowClicked).not.toHaveBeenCalled();
      await parts.inputPart.load();
    });
    expect(onRowClicked).toHaveBeenCalledTimes(1);
    expect(onRowClicked.mock.calls[0][1]).toBe(2);
  });

  it('a double click before the part has loaded opens the editor once it has', async () => {
    const { React, parts, host, api } = await setup();
    await React.act(async () => {
      mouse(cellAt(host, 1), 'dblclick');
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().editingCell).toMatchObject({ rowIndex: 1 });
  });

  it('the browser menu does not open on a right click before the part has loaded, and the grid menu opens once it has', async () => {
    const { React, parts, host } = await setup();
    let prevented = false;
    await React.act(async () => {
      prevented = !mouse(cellAt(host, 1), 'contextmenu', { button: 2 });
      await parts.inputPart.load();
      await parts.menusPart.load();
    });
    expect(prevented).toBe(true);
    await vi.waitFor(() => expect(document.querySelector('.cg-popover')).not.toBeNull(), { timeout: 8000 });
  });

  it('the first click opens the editor of editTrigger click, though the part had not loaded', async () => {
    const { React, parts, host, api } = await setup({ editTrigger: 'click' });
    await React.act(async () => {
      mouse(cellAt(host, 1), 'mousedown');
      mouse(cellAt(host, 1), 'mouseup');
      mouse(cellAt(host, 1), 'click');
      await parts.inputPart.load();
    });
    expect(api.current!.engine.getState().editingCell).toMatchObject({ rowIndex: 1 });
  });

  it('the browser menu is left alone outside the cells while the part loads', async () => {
    const { React, host } = await setup();
    let prevented = true;
    await React.act(async () => {
      prevented = !host.querySelector('.cg-body')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    });
    expect(prevented).toBe(false);
  });

});

describe('the filter and sort code and the column reader', () => {
  it('are asked for in the first render of a grid with an initial sort or no columns, not at idle', async () => {
    const { React, core, lib, host, root } = await fresh(false);
    expect(core.pipelinePart.status()).toBe('idle');
    await React.act(async () =>
      root.render(<lib.CobaltGrid rows={rows} columns={columns} getRowId={(r: { id: number }) => r.id} sortModel={[{ colKey: 'a', direction: 'desc' }]} />)
    );
    expect(core.pipelinePart.status()).not.toBe('idle');
    await React.act(async () => {
      await core.pipelinePart.load();
    });
    expect(host.querySelector('.cg-body [role="gridcell"]')?.textContent).toBe('3');
    expect(core.inferPart.status()).toBe('idle');
    await React.act(async () => root.render(<lib.CobaltGrid rows={rows} getRowId={(r: { id: number }) => r.id} />));
    expect(core.inferPart.status()).not.toBe('idle');
  });

  it('are loaded by preload() with no names, and by their names', async () => {
    const { core, lib } = await fresh(false);
    await lib.preload('pipeline', 'infer');
    expect(core.pipelinePart.preloaded()).toBe(true);
    expect(core.inferPart.preloaded()).toBe(true);
  });

  it('are loaded by preload() with no names', async () => {
    const { core, lib } = await fresh(false);
    await lib.preload();
    expect(core.pipelinePart.preloaded()).toBe(true);
    expect(core.inferPart.preloaded()).toBe(true);
  });
});

describe('rows that wait for the filter and sort code', () => {
  it('show as they are with no loading overlay, then sorted', async () => {
    const { React, core, lib, host, root } = await fresh(false);
    const many = [{ id: 1, a: 3 }, { id: 2, a: 1 }, { id: 3, a: 2 }];
    const cols = [{ key: 'a', title: 'A', dataType: 'number' as const }];
    const first = () => host.querySelector('.cg-body [role="gridcell"]')?.textContent;
    // Hold the part back so it cannot arrive before the assertions
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = core.pipelinePart.load.bind(core.pipelinePart);
    vi.spyOn(core.pipelinePart, 'load').mockImplementation(() => gate.then(real));
    await React.act(async () =>
      root.render(<lib.CobaltGrid rows={many} columns={cols} getRowId={(r: { id: number }) => r.id} sortModel={[{ colKey: 'a', direction: 'asc' }]} />)
    );
    expect(core.pipelinePart.status()).not.toBe('ready');
    expect(first()).toBe('3');
    expect(host.querySelector('.cg-overlay-loading')).toBeNull();
    await React.act(async () => {
      release();
      await gate;
      await core.pipelinePart.load();
    });
    expect(first()).toBe('1');
  });

  it('say a sort once the code has arrived, and a row count does not replace it', async () => {
    const { React, core, lib, host, root } = await fresh(false);
    const live = () => host.querySelector('[aria-live="polite"]:not([data-remote-cursor-announcer])')!.textContent?.replace(/\u200b/g, '');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = core.pipelinePart.load.bind(core.pipelinePart);
    vi.spyOn(core.pipelinePart, 'load').mockImplementation(() => gate.then(real));
    const grid = (sort: 'asc' | undefined) => (
      <lib.CobaltGrid rows={many} columns={cols} getRowId={(r: { id: number }) => r.id} sortModel={sort ? [{ colKey: 'a', direction: sort }] : []} />
    );
    await React.act(async () => root.render(grid(undefined)));
    await React.act(async () => root.render(grid('asc')));
    expect(core.pipelinePart.status()).not.toBe('ready');
    expect(live()).not.toContain('Sorted by');
    await React.act(async () => {
      release();
      await gate;
      await core.pipelinePart.load();
    });
    await vi.waitFor(() => expect(live()).toBe('Sorted by A ascending'));
    await new Promise((r) => setTimeout(r, 20));
    expect(live()).toBe('Sorted by A ascending');
  });

  it('say the row count of a filter made while the code was loading, once it has arrived', async () => {
    const { React, core, lib, host, root } = await fresh(false);
    const live = () => host.querySelector('[aria-live="polite"]:not([data-remote-cursor-announcer])')!.textContent?.replace(/\u200b/g, '');
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = core.pipelinePart.load.bind(core.pipelinePart);
    vi.spyOn(core.pipelinePart, 'load').mockImplementation(() => gate.then(real));
    const grid = (quickSearch: string) => (
      <lib.CobaltGrid rows={many} columns={cols} getRowId={(r: { id: number }) => r.id} sortModel={[{ colKey: 'a', direction: 'asc' }]} quickSearch={quickSearch} />
    );
    await React.act(async () => root.render(grid('')));
    await React.act(async () => root.render(grid('1')));
    expect(live()).not.toContain('rows shown');
    await React.act(async () => {
      release();
      await gate;
      await core.pipelinePart.load();
    });
    await vi.waitFor(() => expect(live()).toBe('1 rows shown'));
  });

  const failing = (core: { pipelinePart: { load: () => Promise<unknown> }; createLazyPart: (name: string, load: () => Promise<unknown>) => object }, state: { ok: boolean }) => {
    const real = core.pipelinePart.load;
    Object.assign(
      core.pipelinePart,
      core.createLazyPart('pipeline', async () => {
        if (!state.ok) throw new Error('offline');
        return real();
      })
    );
  };
  const many = [{ id: 1, a: 3 }, { id: 2, a: 1 }, { id: 3, a: 2 }];
  const cols = [{ key: 'a', title: 'A', dataType: 'number' as const }];
  const firstCell = (host: HTMLElement) => host.querySelector('.cg-body [role="gridcell"]')?.textContent;

  it('say so in a slim bar that leaves the rows usable when they cannot load, and Retry sorts them', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { React, core, lib, host, root } = await fresh(false);
    const state = { ok: false };
    failing(core, state);
    await React.act(async () =>
      root.render(<lib.CobaltGrid rows={many} columns={cols} getRowId={(r: { id: number }) => r.id} sortModel={[{ colKey: 'a', direction: 'asc' }]} />)
    );
    // Step through the retries in small steps, so the bar is read as soon as it shows,
    // before its own one-second timer turns it from an alert into a status
    for (let waited = 0; waited < 60_000 && !host.querySelector('.cg-part-notice'); waited += 100) {
      await React.act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
    }
    const bar = host.querySelector<HTMLElement>('.cg-part-notice')!;
    expect(bar).not.toBeNull();
    expect(bar.textContent).toContain('could not be loaded');
    expect(bar.getAttribute('role')).toBe('alert');
    // The rows are not covered: no overlay, and the cells are there
    expect(host.querySelector('.cg-overlay')).toBeNull();
    expect(firstCell(host)).toBe('3');
    // Announced once as an alert, then it is a status
    await React.act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });
    expect(host.querySelector('.cg-part-notice')!.getAttribute('role')).toBe('status');
    state.ok = true;
    const retry = bar.querySelector<HTMLButtonElement>('button')!;
    expect(retry.textContent).toBe('Retry');
    await React.act(async () => {
      retry.click();
      await vi.advanceTimersByTimeAsync(50);
    });
    await vi.waitFor(() => expect(firstCell(host)).toBe('1'));
    expect(host.querySelector('.cg-part-notice')).toBeNull();
    vi.useRealTimers();
  });

  it('the header check-all box waits for the filter, so it does not tick rows the filter hides', async () => {
    const { React, core, lib, host, root } = await fresh(true);
    const flags = [{ id: 1, name: 'ann', done: false }, { id: 2, name: 'bob', done: false }, { id: 3, name: 'anna', done: false }];
    const api: { current: { engine: { getRowById(id: number): { data: { done: boolean } } } } | null } = { current: null };
    // Hold the part back, so the click comes before it arrives
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = core.pipelinePart.load.bind(core.pipelinePart);
    vi.spyOn(core.pipelinePart, 'load').mockImplementation(() => gate.then(real));
    await React.act(async () =>
      root.render(
        <lib.CobaltGrid
          rows={flags}
          columns={[{ key: 'name', title: 'Name' }, { key: 'done', title: 'Done', dataType: 'boolean' as const, editable: true, headerCheckAll: true }]}
          getRowId={(r: { id: number }) => r.id}
          quickSearch="an"
          apiRef={api as never}
        />
      )
    );
    expect(core.pipelinePart.status()).not.toBe('ready');
    const box = host.querySelector<HTMLInputElement>('.cg-header-check')!;
    await React.act(async () => box.click());
    expect(api.current!.engine.getRowById(2).data.done).toBe(false);
    await React.act(async () => {
      release();
      await core.pipelinePart.load();
    });
    await vi.waitFor(() => expect(api.current!.engine.getRowById(1).data.done).toBe(true));
    expect(api.current!.engine.getRowById(3).data.done).toBe(true);
    expect(api.current!.engine.getRowById(2).data.done).toBe(false);
  });
});
