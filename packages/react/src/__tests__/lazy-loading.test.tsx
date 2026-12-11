import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Each test starts with nothing loaded. `vitest.setup.ts` loads everything for the other files.
async function fresh() {
  vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const core = await import('@cobalt-grid/core');
  const lib = await import('../index');
  const parts = await import('../components/lazyParts');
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
