// @vitest-environment node
import React, { act } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToString, renderToStaticMarkup } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { CobaltGrid, type CobaltGridProps, Sparkline, IntegratedChart, GanttView, KanbanView, CalendarView } from '../index';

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

  it('renders the title bar text on the server', () => {
    const html = renderToString(<CobaltGrid<Row> rows={ROWS} columns={COLUMNS} titleBar={{ title: 'Quarter report', subtitle: 'Draft' }} />);
    expect(html).toContain('Quarter report');
    expect(html).toContain('Draft');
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

describe('react components render to static markup', () => {
  describe('Stage 5 — @cobalt-grid/react Components', () => {
    it('renders CobaltGrid with evaluated formulas, sparklines, badges, and status bar', () => {
      const html = renderToStaticMarkup(
        <CobaltGrid
          theme="liquid-glass"
          showFormulaBar
          showFloatingFilters
          rows={[
            { id: '1', item: 'Alpha', qty: 4, price: 25, total: '=B1*C1', trend: [10, 20, 15, 30] },
            { id: '2', item: 'Beta', qty: 2, price: 50, total: '=B2*C2', trend: [30, 25, 40, 50] },
          ]}
          columns={[
            { key: 'item', title: 'Item' },
            { key: 'qty', title: 'Qty', dataType: 'number' },
            { key: 'price', title: 'Price', dataType: 'currency' },
            { key: 'total', title: 'Total', dataType: 'currency' },
            { key: 'trend', title: 'Trend', dataType: 'sparkline', sparkline: { type: 'area' } },
          ]}
        />
      );

      expect(html).toContain('cg-theme-liquid-glass');
      expect(html).toContain('Alpha');
      expect(html).toContain('$100.00'); // evaluated =B1*C1
      expect(html).toContain('aria-label="Sparkline"');
      expect(html).toContain('cg-formula-bar');
      expect(html).toContain('cg-floating-filter-row');
    });

    it('renders Sparkline variants (line, area, bar, winloss)', () => {
      for (const type of ['line', 'area', 'bar', 'winloss'] as const) {
        const svg = renderToStaticMarkup(
          <Sparkline values={[-5, 10, -2, 18, 7]} config={{ type }} />
        );
        expect(svg).toContain('<svg');
      }
    });

    it('renders IntegratedChart across bar, line, area, pie, scatter', () => {
      const data = [
        { label: 'EMEA', value: 300 },
        { label: 'AMER', value: 560 },
      ];
      for (const type of ['bar', 'line', 'area', 'pie', 'scatter'] as const) {
        const markup = renderToStaticMarkup(
          <IntegratedChart data={data} type={type} title="Revenue" />
        );
        expect(markup).toContain('Revenue');
        expect(markup).toContain('<svg');
      }
    });

    it('renders MultiViews (Kanban, Gantt including empty state, Calendar) cleanly', () => {
      const emptyGantt = renderToStaticMarkup(
        <GanttView rows={[]} titleField="title" startField="start" endField="end" />
      );
      expect(emptyGantt).toContain('No scheduled items');

      const kanban = renderToStaticMarkup(
        <KanbanView
          rows={[{ id: '1', data: { title: 'Task A', stage: 'Done' } }]}
          laneField="stage"
          titleField="title"
        />
      );
      expect(kanban).toContain('Task A');

      const cal = renderToStaticMarkup(
        <CalendarView
          rows={[{ id: '1', data: { title: 'Launch', date: '2026-12-10' } }]}
          titleField="title"
          dateField="date"
          year={2026}
          month={11}
        />
      );
      expect(cal).toContain('Launch');
    });
  });
});
