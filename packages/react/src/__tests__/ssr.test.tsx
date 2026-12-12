// @vitest-environment node
import React, { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { CobaltGrid, type CobaltGridProps } from '../index';

type Row = { id: string; team: string; name: string; score: number };
const ROWS: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: `r${i}`,
  team: ['red', 'blue', 'green'][i % 3]!,
  name: `Person ${i}`,
  score: i,
}));
const COLUMNS = [
  { key: 'team', title: 'Team' },
  { key: 'name', title: 'Name' },
  { key: 'score', title: 'Score', dataType: 'number' as const },
];

const CASES: Array<[string, () => CobaltGridProps<Row>]> = [
  ['plain', () => ({ rows: ROWS, columns: COLUMNS })],
  ['grouped', () => ({ rows: ROWS, columns: COLUMNS, grouping: { columns: ['team'], defaultExpanded: true } })],
  [
    'pinned columns',
    () => ({
      rows: ROWS,
      columns: [{ ...COLUMNS[0]!, pinned: 'left' as const }, COLUMNS[1]!, { ...COLUMNS[2]!, pinned: 'right' as const }],
    }),
  ],
  [
    'server-side',
    () => ({
      columns: COLUMNS,
      serverSide: {
        blockSize: 50,
        getRows: async (req) => ({ rows: ROWS.slice(req.startRow, req.endRow), totalRows: ROWS.length }),
      },
    }),
  ],
];

describe('server-side rendering', () => {
  beforeAll(() => {
    // The point of this file: nothing may rely on a DOM.
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    expect(typeof ResizeObserver).toBe('undefined');
  });

  afterEach(() => {
    for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Element', 'MutationObserver', 'requestAnimationFrame', 'cancelAnimationFrame']) {
      delete (globalThis as Record<string, unknown>)[k];
    }
    vi.restoreAllMocks();
  });

  it.each(CASES)('%s grid renders on the server and hydrates without warnings', async (_name, make) => {
    const html = renderToString(<CobaltGrid<Row> {...make()} />);
    expect(html).toContain('cg-');
    expect(html).toContain('Team');

    // Hydrate in a DOM that only exists from here on.
    const dom = new JSDOM(`<!doctype html><body><div id="root">${html}</div></body>`, { pretendToBeVisual: true });
    const g = globalThis as Record<string, unknown>;
    g.window = dom.window;
    g.document = dom.window.document;
    g.HTMLElement = dom.window.HTMLElement;
    g.Node = dom.window.Node;
    g.Element = dom.window.Element;
    g.MutationObserver = dom.window.MutationObserver;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
    g.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
    g.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
    g.IS_REACT_ACT_ENVIRONMENT = true;

    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a));
    const container = dom.window.document.getElementById('root')!;
    const root = await act(async () =>
      hydrateRoot(container, <CobaltGrid<Row> {...make()} />, { onRecoverableError: (e) => errors.push(e) })
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    spy.mockRestore();
    expect(errors).toEqual([]);
    await act(async () => root.unmount());
  });

  it('does not leave the grid hidden when persistState hydrates with the panels part already loaded', async () => {
    const { panelsPart } = await import('../components/lazyParts');
    // The server has not loaded the part, so its markup is hidden
    const get = vi.spyOn(panelsPart, 'get').mockReturnValue(undefined);
    const html = renderToString(<CobaltGrid<Row> rows={ROWS} columns={COLUMNS} persistState="ssr-test" />);
    get.mockRestore();
    expect(html).toContain('visibility:hidden');
    const dom = new JSDOM(`<!doctype html><body><div id="root">${html}</div></body>`, { pretendToBeVisual: true });
    const g = globalThis as Record<string, unknown>;
    g.window = dom.window;
    g.document = dom.window.document;
    g.HTMLElement = dom.window.HTMLElement;
    g.Node = dom.window.Node;
    g.Element = dom.window.Element;
    g.MutationObserver = dom.window.MutationObserver;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
    g.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
    g.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
    g.IS_REACT_ACT_ENVIRONMENT = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const container = dom.window.document.getElementById('root')!;
    const root = await act(async () => hydrateRoot(container, <CobaltGrid<Row> rows={ROWS} columns={COLUMNS} persistState="ssr-test" />));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    spy.mockRestore();
    expect((container.firstElementChild as HTMLElement).style.visibility).not.toBe('hidden');
    await act(async () => root.unmount());
  });

  it('renders the same markup and ids on every server render', () => {
    const a = renderToString(<CobaltGrid<Row> rows={ROWS} columns={COLUMNS} />);
    const b = renderToString(<CobaltGrid<Row> rows={ROWS} columns={COLUMNS} />);
    expect(a).toBe(b);
  });

  it('renders the header and a first screen of rows only', () => {
    const html = renderToString(<CobaltGrid<Row> rows={ROWS} columns={COLUMNS} height={300} />);
    expect(html).toContain('Person 0');
    expect(html).not.toContain('Person 199');
  });

  it('server-side grid renders the header without calling getRows', () => {
    const getRows = vi.fn(async () => ({ rows: [], totalRows: 0 }));
    const html = renderToString(<CobaltGrid<Row> columns={COLUMNS} serverSide={{ getRows }} />);
    expect(html).toContain('Team');
    expect(getRows).not.toHaveBeenCalled();
  });

  it('renders inferred columns on the server when columns prop is omitted', () => {
    const html = renderToString(<CobaltGrid<Row> rows={ROWS} />);
    expect(html).toContain('Team');
    expect(html).toContain('Score');
    expect(html).toContain('Person 0');
  });

  it('uses initialViewportSize for SSR row and column virtualization and defaults to 960x420', () => {
    const defaultHtml = renderToString(<CobaltGrid<Row> rows={ROWS} columns={COLUMNS} />);
    expect(defaultHtml).toContain('--cg-viewport-width:960px');

    const smallHtml = renderToString(
      <CobaltGrid<Row> rows={ROWS} columns={COLUMNS} initialViewportSize={{ width: 320, height: 120 }} />
    );
    const largeHtml = renderToString(
      <CobaltGrid<Row> rows={ROWS} columns={COLUMNS} initialViewportSize={{ width: 1440, height: 1200 }} />
    );
    expect(smallHtml).toContain('--cg-viewport-width:320px');
    expect(largeHtml).toContain('--cg-viewport-width:1440px');

    // Larger initial height renders substantially more rows on the server
    const countRows = (h: string) => (h.match(/Person \d+/g) ?? []).length;
    expect(countRows(smallHtml)).toBeGreaterThan(0);
    expect(countRows(largeHtml)).toBeGreaterThan(countRows(smallHtml));

    // Larger initial width renders more horizontal columns on the server
    const wideColumns = Array.from({ length: 30 }, (_, i) => ({ key: `c${i}`, title: `Col ${i}`, width: 120 }));
    const wideRows = [Object.fromEntries(wideColumns.map((c, i) => [c.key, `v${i}`]))];
    const narrowColsHtml = renderToString(
      <CobaltGrid rows={wideRows} columns={wideColumns} initialViewportSize={{ width: 300 }} />
    );
    const wideColsHtml = renderToString(
      <CobaltGrid rows={wideRows} columns={wideColumns} initialViewportSize={{ width: 2400 }} />
    );
    expect(narrowColsHtml).toContain('--cg-viewport-width:300px');
    expect(wideColsHtml).toContain('--cg-viewport-width:2400px');
    expect((wideColsHtml.match(/Col \d+/g) ?? []).length).toBeGreaterThan((narrowColsHtml.match(/Col \d+/g) ?? []).length);
  });

  it('clamps out-of-range initialViewportSize and falls back on invalid values', () => {
    const clampedHtml = renderToString(
      <CobaltGrid<Row> rows={ROWS} columns={COLUMNS} initialViewportSize={{ width: 99_999, height: 99_999 }} />
    );
    expect(clampedHtml).toContain('--cg-viewport-width:8192px');

    const invalidHtml = renderToString(
      <CobaltGrid<Row> rows={ROWS} columns={COLUMNS} initialViewportSize={{ width: -50, height: Number.NaN }} />
    );
    expect(invalidHtml).toContain('--cg-viewport-width:960px');
  });

  it('hydrates without warnings when initialViewportSize is set', async () => {
    const props: CobaltGridProps<Row> = {
      rows: ROWS,
      columns: COLUMNS,
      initialViewportSize: { width: 1280, height: 640 },
    };
    const html = renderToString(<CobaltGrid<Row> {...props} />);
    expect(html).toContain('--cg-viewport-width:1280px');

    const dom = new JSDOM(`<!doctype html><body><div id="root">${html}</div></body>`, { pretendToBeVisual: true });
    const g = globalThis as Record<string, unknown>;
    g.window = dom.window;
    g.document = dom.window.document;
    g.HTMLElement = dom.window.HTMLElement;
    g.Node = dom.window.Node;
    g.Element = dom.window.Element;
    g.MutationObserver = dom.window.MutationObserver;
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
    g.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
    g.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
    g.IS_REACT_ACT_ENVIRONMENT = true;

    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a));
    const container = dom.window.document.getElementById('root')!;
    const root = await act(async () =>
      hydrateRoot(container, <CobaltGrid<Row> {...props} />, { onRecoverableError: (e) => errors.push(e) })
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    spy.mockRestore();
    expect(errors).toEqual([]);
    await act(async () => root.unmount());
  });
});
