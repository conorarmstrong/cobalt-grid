/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { drawChartSvg, CHART_TYPES } from '../ext/chart-svg';
import { S } from '../../../../e2e/element-selectors';

// Each test loads the parts again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });
/** A part downloads on its own schedule, which is slower while other tests run */
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'region', title: 'Region', width: 100 },
    { key: 'amount', title: 'Amount', width: 100, dataType: 'number' },
    { key: 'cost', title: 'Cost', width: 100, dataType: 'number' },
  ];
  el.rows = [
    { id: 1, region: 'North', amount: 10, cost: 4 },
    { id: 2, region: 'South', amount: 20, cost: 5 },
    { id: 3, region: 'North', amount: 30, cost: 6 },
    { id: 4, region: 'East', amount: 40, cost: 7 },
  ];
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: Element, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const flush = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));
const t = (key: string) => key;
afterEach(() => {
  document.body.replaceChildren();
});

describe('drawChartSvg', () => {
  const data = [{ label: 'A', value: 3 }, { label: 'B', value: 5 }, { label: 'C', value: 2 }];
  it.each(CHART_TYPES)('draws a %s chart with a title, a description and its points', (type) => {
    const svg = drawChartSvg({ data, type, title: 'Sales', t: (k) => k });
    expect(svg.querySelector('title')?.textContent).toBe('chartLabel');
    expect(svg.querySelector('desc')?.textContent).toBeTruthy();
    expect(svg.querySelectorAll('[data-i]').length).toBeGreaterThan(0);
  });

  it('writes the range of a histogram bin from the chartBinRange text', () => {
    const values = Array.from({ length: 20 }, (_, i) => ({ label: String(i), value: i }));
    const text: Record<string, string> = { chartBinRange: '{from} bis {to}' };
    const tr = (k: string, v?: Record<string, string | number>) => (text[k] ?? k).replace(/\{(\w+)\}/g, (_m, n: string) => String(v?.[n] ?? ''));
    const svg = drawChartSvg({ data: values, type: 'histogram', title: 'x', bins: 4, locale: 'de-DE', t: tr as never });
    expect(svg.innerHTML).toContain('0 bis 4,75');
  });

  it('draws the empty message when there is nothing to plot', () => {
    const svg = drawChartSvg({ data: [], type: 'bar', title: 'x', t });
    expect(svg.textContent).toContain('chartNoData');
  });

  it('makes the points buttons and picks one with Enter, Space and a click', () => {
    const onPointClick = vi.fn();
    const svg = drawChartSvg({ data, type: 'bar', title: 'Sales', onPointClick, selectedIndex: 1, t });
    const bars = Array.from(svg.querySelectorAll<SVGElement>('rect[data-i]'));
    expect(bars).toHaveLength(3);
    expect(bars[0].getAttribute('role')).toBe('button');
    expect(bars[1].getAttribute('aria-pressed')).toBe('true');
    expect(bars[0].getAttribute('opacity')).toBe('0.45');
    bars[0].dispatchEvent(new MouseEvent('click'));
    bars[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    bars[2].dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    expect(onPointClick.mock.calls.map((c) => c[0])).toEqual([0, 1, 2]);
  });

  it('tells the hover text of the point under the pointer', () => {
    const onHover = vi.fn();
    const svg = drawChartSvg({ data, type: 'pie', title: 'Sales', onHover, t });
    const slice = svg.querySelector('[data-i="1"]')!;
    slice.dispatchEvent(new MouseEvent('mouseenter'));
    expect(onHover).toHaveBeenLastCalledWith('B: 5');
    slice.dispatchEvent(new MouseEvent('mouseleave'));
    expect(onHover).toHaveBeenLastCalledWith(null);
  });

  it('puts a time axis on dated points and draws one line per series', () => {
    const day = 86_400_000;
    const svg = drawChartSvg({
      data: [{ label: 'a', value: 1, x: 0 }, { label: 'b', value: 2, x: 3 * day }, { label: 'c', value: 3, x: 6 * day }],
      series: [{ name: 'One', values: [1, 2, 3] }, { name: 'Two', values: [3, 2, 1] }],
      type: 'line', title: 'x', timeAxis: true, t,
    });
    expect(svg.querySelectorAll('polyline')).toHaveLength(2);
    expect(svg.querySelectorAll('text').length).toBeGreaterThan(3);
  });
});

describe('enable-charts', () => {
  it('adds a Chart button that opens the chart of the first rows, and closes it again', async () => {
    const el = mount({ 'enable-charts': '' });
    const button = await until(() => {
      const b = qa(el, '.toolbar button').find((x) => x.textContent === 'Chart');
      expect(b).toBeDefined();
      return b!;
    });
    expect(q(el, '.cg-chart-drawer')).toBeNull();
    button.click();
    await until(() => expect(q(el, '.cg-chart-drawer svg')).not.toBeNull());
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(qa(el, '.cg-chart-drawer svg rect[data-i]')).toHaveLength(4);
    q(el, '[data-k="range:close"]').click();
    await until(() => expect(q(el, '.cg-chart-drawer')).toBeNull());
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('charts the selected range, and changes type from the buttons', async () => {
    const el = mount({ 'enable-charts': '' });
    const button = await until(() => {
      const found = qa(el, '.toolbar button').find((x) => x.textContent === 'Chart');
      expect(found).toBeTruthy();
      return found!;
    });
    el.gridEngine.setSelectionRanges?.([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 2 } }]);
    button.click();
    await until(() => expect(q(el, '.cg-chart-drawer svg')).not.toBeNull());
    expect(qa(el, '.cg-chart-drawer svg rect[data-i]')).toHaveLength(4);
    expect(qa(el, '.cg-chart-legend li').map((l) => l.textContent)).toEqual(['Amount', 'Cost']);
    q(el, '[data-k="range:type-pie"]').click();
    await until(() => expect(q(el, '.cg-chart-drawer svg [data-i]')?.tagName.toLowerCase()).toBe('path'));
  });

  it('offers Chart selection in the cell menu', async () => {
    const el = mount({ 'enable-charts': '', 'context-menu': '' });
    // The menu entry comes with the chart part, so the right click is sent again until the entry is there
    const item = await until(() => {
      q(el, `${S.body} ${S.row}[data-ri="0"] ${S.cell}[data-ci="1"]`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
      const found = qa(el, '.mi').find((b) => b.textContent?.includes('Chart selection'));
      expect(found).toBeTruthy();
      return found!;
    });
    item.click();
    await until(() => expect(q(el, '.cg-chart-drawer svg')).not.toBeNull());
  });
});

describe('chart models', () => {
  it('makes a chart with createChart, raises the change, and removes it', async () => {
    const el = mount();
    const seen: any[] = [];
    el.addEventListener('cobalt-chart-change', (e) => seen.push((e as CustomEvent).detail));
    const made = await el.createChart({ type: 'bar', title: 'By region', category: 'region', series: ['amount'], aggregation: 'sum' });
    expect(made.id).toMatch(/^chart-/);
    await until(() => expect(q(el, '.cg-chart-drawer')).not.toBeNull());
    expect(q(el, '.cg-chart-drawer strong').textContent).toBe('By region');
    // Rows with one region are added up: North 40, South 20, East 40
    expect(qa(el, '.cg-chart-drawer svg rect[data-i]')).toHaveLength(3);
    expect(el.chartModels).toHaveLength(1);
    expect(seen[0].change).toEqual({ type: 'created', id: made.id });
    expect(await el.updateChart(made.id, { type: 'line' })).toBe(true);
    await until(() => expect(q(el, '.cg-chart-drawer polyline')).not.toBeNull());
    expect(await el.updateChart('nope', { type: 'line' })).toBe(false);
    expect(await el.removeChart(made.id)).toBe(true);
    await until(() => expect(q(el, '.cg-chart-drawer')).toBeNull());
    expect(seen.map((s) => s.change.type)).toEqual(['created', 'updated', 'removed']);
  });

  it('draws the models set as a property, and keeps them in the saved state', async () => {
    const el = mount();
    el.chartModels = [{ type: 'bar', category: 'region', series: ['amount'], title: 'One' }];
    await until(() => expect(q(el, '.cg-chart-drawer')).not.toBeNull());
    await until(() => expect((el.gridEngine as any).getStateExtra('chartModels')).toHaveLength(1));
    el.chartModels = undefined;
    await until(() => expect(q(el, '.cg-chart-drawer')).toBeNull());
  });

  it('tells the person when a chart is capped at 5000 points', async () => {
    const el = mount();
    el.rows = Array.from({ length: 5001 }, (_, i) => ({ id: i, region: `r${i}`, amount: i, cost: 1 }));
    el.chartModels = [{ type: 'line', category: 'region', series: ['amount'] }];
    await until(() => expect(q(el, '.cg-chart-note')?.textContent).toBe('Showing the first 5,000 points only'));
    el.rows = [{ id: 1, region: 'North', amount: 1, cost: 1 }];
    await until(() => expect(q(el, '.cg-chart-note')).toBeNull());
  });

  it('filters the grid when a point is picked with crossFilter, and clears it on a second pick', async () => {
    const el = mount();
    await el.createChart({ type: 'bar', category: 'region', series: ['amount'], aggregation: 'sum', crossFilter: true });
    await until(() => expect(qa(el, '.cg-chart-drawer rect[data-i]')).toHaveLength(3));
    qa(el, '.cg-chart-drawer rect[data-i]')[1].dispatchEvent(new MouseEvent('click'));
    expect(el.gridEngine.getState().filters).toEqual([{ colKey: 'region', operator: 'equals', value: 'South' }]);
    await until(() => expect(q(el, '[data-k$=":clear"]')).not.toBeNull());
    // The chart keeps the other points in view
    expect(qa(el, '.cg-chart-drawer rect[data-i]')).toHaveLength(3);
    qa(el, '.cg-chart-drawer rect[data-i]')[1].dispatchEvent(new MouseEvent('click'));
    expect(el.gridEngine.getState().filters).toEqual([]);
    qa(el, '.cg-chart-drawer rect[data-i]')[0].dispatchEvent(new MouseEvent('click'));
    await until(() => expect(q(el, '[data-k$=":clear"]')).not.toBeNull());
    (q(el, '[data-k$=":clear"]') as HTMLElement).click();
    expect(el.gridEngine.getState().filters).toEqual([]);
  });

  it('sets up a chart in the builder and changes it', async () => {
    const el = mount();
    await el.openChartBuilder();
    await until(() => expect(q(el, '.cg-chart-builder')).not.toBeNull());
    expect(q(el, '.cg-chart-builder svg')).not.toBeNull();
    const type = q(el, '.cg-chart-builder select') as HTMLSelectElement;
    type.value = 'pie';
    type.dispatchEvent(new Event('change'));
    q(el, '[data-k="builder:apply"]').click();
    await until(() => expect(el.chartModels).toHaveLength(1));
    expect(el.chartModels[0].type).toBe('pie');
    expect(q(el, '.cg-chart-builder')).toBeNull();
    await el.openChartBuilder(el.chartModels[0].id);
    await until(() => expect(q(el, '.cg-chart-builder')).not.toBeNull());
    q(el, '[data-k="builder:cancel"]').click();
    expect(q(el, '.cg-chart-builder')).toBeNull();
    expect(el.chartModels).toHaveLength(1);
  });

  it('reads a chart of the pivot result', async () => {
    const el = mount();
    el.gridEngine.setPivot({ enabled: true, rowGroupColumns: ['region'], pivotColumns: [], valueColumns: [{ colKey: 'amount', aggFunc: 'sum' }] });
    await flush(60);
    await el.createChart({ type: 'bar', source: 'pivot', crossFilter: true });
    await until(() => expect(qa(el, '.cg-chart-drawer rect[data-i]').length).toBeGreaterThan(0));
  });

  it('tells apart models set as a property without ids, so closing one keeps the other', async () => {
    const el = mount();
    el.chartModels = [
      { type: 'bar', category: 'region', series: ['amount'], title: 'One' },
      { type: 'line', category: 'region', series: ['cost'], title: 'Two' },
    ];
    await vi.waitFor(() => expect(qa(el, '.cg-chart-drawer')).toHaveLength(2));
    q(el, '.cg-chart-drawer [data-k$=":close"]').click();
    await vi.waitFor(() => expect(qa(el, '.cg-chart-drawer')).toHaveLength(1));
    expect(el.chartModels.map((m: any) => m.title)).toEqual(['Two']);
  });

  it('keeps the models the app set while the element was out of the page', async () => {
    const el = mount();
    el.chartModels = [{ type: 'bar', category: 'region', series: ['amount'], title: 'Old' }];
    await vi.waitFor(() => expect((el.gridEngine as any).getStateExtra('chartModels')).toHaveLength(1));
    el.remove();
    await flush(10);
    el.chartModels = [{ type: 'bar', category: 'region', series: ['amount'], title: 'New' }];
    document.body.appendChild(el);
    await vi.waitFor(() => expect(q(el, '.cg-chart-drawer strong')?.textContent).toBe('New'));
    expect(el.chartModels.map((m: any) => m.title)).toEqual(['New']);
  });

  it('puts focus back on a button of a chart whose id has quotes in it', async () => {
    const el = mount();
    const made = await el.createChart({ id: 'a"b]c', type: 'bar', category: 'region', series: ['amount'] });
    await vi.waitFor(() => expect(q(el, '.cg-chart-drawer')).not.toBeNull());
    const button = q(el, '.cg-chart-drawer [data-k$=":settings"]');
    button.focus();
    await el.updateChart(made.id, { title: 'Renamed' });
    await vi.waitFor(() => expect(q(el, '.cg-chart-drawer strong').textContent).toBe('Renamed'));
    expect(el.shadowRoot!.activeElement?.getAttribute('data-k')).toBe('a"b]c:settings');
  });

  it('makes the toolbar box once, however often enable-charts is switched', async () => {
    const el = mount({ 'enable-charts': '' });
    await vi.waitFor(() => expect(qa(el, '.cg-toolbar-slot')).toHaveLength(1));
    for (let i = 0; i < 3; i++) {
      el.removeAttribute('enable-charts');
      await flush(10);
      el.setAttribute('enable-charts', '');
      await flush(10);
    }
    expect(qa(el, '.cg-toolbar-slot')).toHaveLength(1);
    expect(qa(el, '.cg-toolbar-slot button')).toHaveLength(1);
  });

});
