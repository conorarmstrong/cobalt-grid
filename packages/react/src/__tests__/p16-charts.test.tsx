import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGrid, IntegratedChart, Sparkline, type ChartModel, type CobaltGridApi } from '../index.js';
import { bubbleRadius, histogramBins, radarPoint, timeTicks, treemapCells, waterfallBars, waterfallExtent, buildDomain } from '@cobalt-grid/core/internal/charts';
import { buildChartData } from '@cobalt-grid/core/internal/charts';

// A lazy part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
async function mount(node: React.ReactNode) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  await act(async () => {
    root.render(node);
  });
  return el;
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 60))));
const click = (e: Element) => act(() => void e.dispatchEvent(new MouseEvent('click', { bubbles: true })));

describe('chart maths for the new chart types', () => {
  it('bins values and keeps the top edge in the last bin', () => {
    const bins = histogramBins([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
    expect(bins.map((b) => b.count)).toEqual([2, 2, 2, 2, 3]);
    expect(bins[4].to).toBe(10);
    expect(histogramBins([])).toEqual([]);
    expect(histogramBins([4, 4, 4])).toEqual([{ from: 4, to: 4, count: 3 }]);
    expect(histogramBins([1, NaN, 3, Infinity], 2).reduce((s, b) => s + b.count, 0)).toBe(2);
  });

  it('floats waterfall bars on the running total and closes with the total', () => {
    const domain = buildDomain(waterfallExtent([10, -4, 6]));
    const bars = waterfallBars([10, -4, 6], domain, { left: 0, top: 0, width: 400, height: 100 });
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.total)).toEqual([10, 6, 12, 12]);
    expect(bars[3].isTotal).toBe(true);
    // The falling bar hangs from 10 to 6, so it sits under the rising one's top
    expect(bars[1].y).toBeCloseTo(bars[0].y);
    expect(bars[1].height).toBeLessThan(bars[0].height);
  });

  it('tiles the box with tree map cells in proportion to value', () => {
    const box = { left: 0, top: 0, width: 200, height: 100 };
    const cells = treemapCells([50, 30, 20, 0, -5], box);
    expect(cells.map((c) => c.index).sort()).toEqual([0, 1, 2]);
    const area = cells.reduce((s, c) => s + c.width * c.height, 0);
    expect(area).toBeCloseTo(200 * 100, 3);
    const big = cells.find((c) => c.index === 0)!;
    expect(big.width * big.height).toBeCloseTo(10000, 3);
    expect(treemapCells([0, 0], box)).toEqual([]);
  });

  it('places radar points from the top, and grows bubbles with their value', () => {
    expect(radarPoint(0, 4, 1, 100, 100, 50)).toEqual({ x: 100, y: 50 });
    const right = radarPoint(1, 4, 1, 100, 100, 50);
    expect(right.x).toBeCloseTo(150);
    expect(right.y).toBeCloseTo(100);
    expect(bubbleRadius(0, 100)).toBe(4);
    expect(bubbleRadius(100, 100)).toBe(22);
    expect(bubbleRadius(25, 100)).toBeGreaterThan(bubbleRadius(10, 100));
    expect(bubbleRadius(5, 0)).toBe(4);
  });

  it('puts time ticks on round dates', () => {
    const jan = Date.UTC(2024, 0, 1);
    const years = timeTicks(jan, Date.UTC(2030, 0, 1), 6);
    expect(years.every((t) => t.unit === 'year' && new Date(t.time).getUTCMonth() === 0)).toBe(true);
    const months = timeTicks(Date.UTC(2024, 0, 15), Date.UTC(2024, 5, 20), 6);
    expect(months.map((t) => new Date(t.time).getUTCDate())).toEqual(months.map(() => 1));
    expect(months[0].unit).toBe('month');
    const days = timeTicks(Date.UTC(2024, 0, 1, 5), Date.UTC(2024, 0, 4, 5), 6);
    expect(days.every((t) => t.time % 86_400_000 === 0 || t.unit === 'hour')).toBe(true);
    const weeks = timeTicks(Date.UTC(2024, 0, 1), Date.UTC(2024, 1, 20), 6).filter((t) => t.unit === 'day');
    for (const w of weeks) expect(new Date(w.time).getUTCDay()).toBe(1);
    expect(timeTicks(5, 1)).toEqual([]);
  });
});

describe('IntegratedChart new types', () => {
  const data = [
    { label: 'A', value: 10 },
    { label: 'B', value: -4 },
    { label: 'C', value: 6 },
  ];
  const html = (props: Partial<React.ComponentProps<typeof IntegratedChart>>) =>
    renderToStaticMarkup(<IntegratedChart data={data} type="bar" {...props} />);

  it('draws a waterfall with a total bar', () => {
    const out = html({ type: 'waterfall' });
    expect(out).toContain('var(--cg-chart-positive)');
    expect(out).toContain('var(--cg-chart-negative)');
    expect(out).toContain('Total');
  });
  it('draws a histogram of counts', () => {
    const out = html({ type: 'histogram', data: Array.from({ length: 20 }, (_, i) => ({ label: String(i), value: i })), bins: 4 });
    expect(out).toContain('histogram chart');
    expect(out).toContain('Count');
    expect((out.match(/<rect /g) ?? []).length).toBeGreaterThanOrEqual(4);
  });
  it('writes the range of a histogram bin from the localeText', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ label: String(i), value: i }));
    const en = renderToStaticMarkup(<IntegratedChart data={rows} type="histogram" bins={4} />);
    expect(en).toContain('0 to 4.75');
    const de = renderToStaticMarkup(<IntegratedChart data={rows} type="histogram" bins={4} locale="de-DE" localeText={{ chartBinRange: '{from} bis {to}' }} />);
    expect(de).toContain('0 bis 4,75');
    expect(de).not.toContain('0 to 4,75');
  });
  it('draws tree map cells for positive values only', () => {
    const out = html({ type: 'treemap' });
    expect((out.match(/<rect /g) ?? []).length).toBe(2);
  });
  it('draws a radar polygon per series', () => {
    const out = html({ type: 'radar', series: [{ name: 'S1', values: [1, 2, 3] }, { name: 'S2', values: [3, 2, 1] }] });
    expect((out.match(/fill-opacity="0.18"/g) ?? []).length).toBe(2);
  });
  it('draws a bubble for each point, sized by the third series', () => {
    const out = html({
      type: 'bubble',
      series: [{ name: 'x', values: [1, 2, 3] }, { name: 'y', values: [3, 1, 2] }, { name: 'size', values: [1, 50, 100] }],
    });
    const radii = Array.from(out.matchAll(/<circle[^>]* r="([\d.]+)"/g)).map((m) => Number(m[1]));
    expect(radii).toHaveLength(3);
    expect(radii[2]).toBeGreaterThan(radii[0]);
  });
  it('lists every chart type', () => {
    const out = html({});
    for (const name of ['histogram', 'bubble', 'radar', 'waterfall', 'tree map']) expect(out).toContain(`>${name}</button>`);
  });
});

describe('chart themes', () => {
  const data = [{ label: 'A', value: 1 }];
  it('sets the chart variables from a theme object', async () => {
    const el = await mount(
      <IntegratedChart
        data={data}
        type="bar"
        theme={{ colors: ['#111111', '#222222'], gridColor: '#333333', fontFamily: 'Georgia', textColor: '#444444', background: '#555555', axisColor: '#666666' }}
      />
    );
    const drawer = el.querySelector('.cg-chart-drawer') as HTMLElement;
    expect(drawer.style.getPropertyValue('--cg-chart-1')).toBe('#111111');
    expect(drawer.style.getPropertyValue('--cg-chart-2')).toBe('#222222');
    expect(drawer.style.getPropertyValue('--cg-chart-grid')).toBe('#333333');
    expect(drawer.style.getPropertyValue('--cg-chart-font-family')).toBe('Georgia');
    expect(drawer.style.getPropertyValue('--cg-chart-text')).toBe('#444444');
    expect(drawer.style.getPropertyValue('--cg-chart-bg')).toBe('#555555');
    expect(drawer.style.getPropertyValue('--cg-chart-axis')).toBe('#666666');
  });
  it('draws with the variables, so a stylesheet can theme it', () => {
    const out = renderToStaticMarkup(<IntegratedChart data={data} type="bar" />);
    expect(out).toContain('stroke="var(--cg-chart-grid)"');
    expect(out).toContain('fill="var(--cg-chart-1)"');
    expect(out).not.toContain('style="--cg-chart');
  });
});

describe('time axis', () => {
  const day = 86_400_000;
  const t0 = Date.UTC(2024, 0, 1);
  const data = [
    { label: 'c', value: 3, x: t0 + 60 * day },
    { label: 'a', value: 1, x: t0 },
    { label: 'b', value: 2, x: t0 + 30 * day },
  ];
  it('puts points by time, in date order, with round ticks', async () => {
    const el = await mount(<IntegratedChart data={data} type="line" timeAxis locale="en-GB" />);
    const xs = Array.from(el.querySelectorAll('svg circle')).map((c) => Number(c.getAttribute('cx')));
    expect(xs[0]).toBeLessThan(xs[1]);
    // 0, 30 and 60 days apart, so the middle one is half way
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1] , 0);
    const ticks = Array.from(el.querySelectorAll('svg text')).map((n) => n.textContent);
    expect(ticks.some((t) => /Jan|Feb|Mar/.test(t ?? ''))).toBe(true);
  });
  it('uneven gaps give uneven spacing', async () => {
    const uneven = [{ label: 'a', value: 1, x: t0 }, { label: 'b', value: 2, x: t0 + 10 * day }, { label: 'c', value: 3, x: t0 + 100 * day }];
    const el = await mount(<IntegratedChart data={uneven} type="line" timeAxis />);
    const xs = Array.from(el.querySelectorAll('svg circle')).map((c) => Number(c.getAttribute('cx')));
    expect(xs[2] - xs[1]).toBeGreaterThan((xs[1] - xs[0]) * 5);
  });
});

describe('standalone chart language', () => {
  it('takes a language code in localeText and loads the pack', async () => {
    const el = await mount(<IntegratedChart data={[{ label: 'A', value: 1, key: 'a' }]} type="bar" localeText="de" />);
    await vi.waitFor(async () => {
      await act(async () => new Promise((r) => setTimeout(r, 10)));
      expect(Array.from(el.querySelectorAll('button')).some((b) => b.textContent === 'Als Bild laden')).toBe(true);
    }, { timeout: 8000 });
  });
});

describe('chart clicks', () => {
  it('reports a click and the datum, and shows the clear control', async () => {
    const onPointClick = vi.fn();
    const onClearSelection = vi.fn();
    const data = [{ label: 'A', value: 1, key: 'a' }, { label: 'B', value: 2, key: 'b' }];
    const el = await mount(<IntegratedChart data={data} type="bar" onPointClick={onPointClick} selectedIndex={1} onClearSelection={onClearSelection} />);
    const bars = Array.from(el.querySelectorAll('svg rect[role="button"]'));
    expect(bars).toHaveLength(2);
    expect(bars[1].getAttribute('aria-pressed')).toBe('true');
    click(bars[0]);
    expect(onPointClick).toHaveBeenCalledWith(0, data[0]);
    act(() => bars[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(onPointClick).toHaveBeenLastCalledWith(1, data[1]);
    const clear = Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Clear chart filter')!;
    click(clear);
    expect(onClearSelection).toHaveBeenCalled();
  });
  it('is not focusable without a click handler', async () => {
    const el = await mount(<IntegratedChart data={[{ label: 'A', value: 1 }]} type="bar" />);
    expect(el.querySelector('svg rect[role="button"]')).toBeNull();
  });
});

describe('sparkline cell visuals', () => {
  const svg = (values: number[], config: React.ComponentProps<typeof Sparkline>['config']) =>
    renderToStaticMarkup(<Sparkline values={values} config={config} />);
  it('draws a bullet bar with a target and bands', () => {
    const out = svg([60, 80, 50, 100], { type: 'bullet' });
    expect((out.match(/<rect/g) ?? []).length).toBe(1 + 2 + 1);
    expect(out).toContain('<line');
  });
  it('draws a pie from the positive values', () => {
    const out = svg([1, 2, 0, -3, 1], { type: 'pie' });
    expect((out.match(/<path/g) ?? []).length).toBe(3);
    expect(svg([5], { type: 'pie' })).toContain('<circle');
    expect(svg([0, -1], { type: 'pie' })).toBe('');
  });
  it('draws a timeline of dots', () => {
    const out = svg([1, 5, 10], { type: 'timeline' });
    expect((out.match(/<circle/g) ?? []).length).toBe(3);
  });
  it('draws an arrow for each value', () => {
    const out = svg([1, -1, 0, 5], { type: 'arrows', negativeColor: 'red' });
    expect((out.match(/<polygon/g) ?? []).length).toBe(3);
    expect(out).toContain('fill="red"');
    expect((out.match(/<line/g) ?? []).length).toBe(1);
  });
  it('adds a tooltip for each value', () => {
    const out = svg([1, 2, 3], { type: 'line', tooltip: true });
    expect((out.match(/<title>/g) ?? []).length).toBe(3);
    expect(svg([1, 2, 3], { type: 'bar', tooltip: true }).match(/<title>/g)).toHaveLength(3);
    expect(svg([1, 2, 3], { type: 'line' })).not.toContain('<title>');
  });
  it('marks the lowest, highest, first and last points', () => {
    const out = svg([5, 1, 9, 4], { type: 'line', markers: ['min', 'max', 'first', 'last'], minColor: 'blue', maxColor: 'green' });
    expect((out.match(/<circle/g) ?? []).length).toBe(4);
    expect(out).toContain('fill="blue"');
    expect(out).toContain('fill="green"');
    const bars = svg([5, 1, 9], { type: 'bar', markers: ['max'], maxColor: 'green' });
    expect((bars.match(/fill="green"/g) ?? []).length).toBe(1);
  });
  it('draws an axis line only when asked', () => {
    expect(svg([1, 2], { type: 'line' })).not.toContain('<line');
    expect(svg([-1, 2], { type: 'line', axis: true })).toContain('<line');
    expect(svg([1, 2], { type: 'bar', axis: true })).toContain('<line');
  });
  it('is unchanged without the new options', () => {
    expect(svg([1, 2, 3], { type: 'line', showPoints: true })).toContain('<circle');
  });
});

interface Sale {
  id: string;
  region: string;
  year: string;
  revenue: number;
  cost: number;
  day: string;
}
const rows: Sale[] = [
  { id: '1', region: 'EMEA', year: '2023', revenue: 100, cost: 10, day: '2024-01-01' },
  { id: '2', region: 'AMER', year: '2024', revenue: 50, cost: 20, day: '2024-02-01' },
  { id: '3', region: 'EMEA', year: '2024', revenue: 25, cost: 30, day: '2024-01-15' },
];
const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'year', title: 'Year' },
  { key: 'revenue', title: 'Revenue', dataType: 'number' },
  { key: 'cost', title: 'Cost', dataType: 'number' },
  { key: 'day', title: 'Day', dataType: 'date' },
];

describe('chart model data', () => {
  const t = ((k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k)) as never;
  const getValue = (r: number, c: number) => (rows[r] as unknown as Record<string, unknown>)[columns[c].key];
  const g = rows.map((data) => ({ id: data.id, data, kind: 'data' as const }));
  const build = (m: Partial<ChartModel>) => buildChartData({ type: 'bar', ...m }, g as never, columns, getValue, t);

  it('plots a point for each row by default', () => {
    const out = build({});
    expect(out.data.map((d) => [d.label, d.value])).toEqual([['EMEA', 100], ['AMER', 50], ['EMEA', 25]]);
    expect(out.categoryKey).toBe('region');
  });
  it('combines rows by category', () => {
    expect(build({ aggregation: 'sum' }).data.map((d) => [d.label, d.value])).toEqual([['EMEA', 125], ['AMER', 50]]);
    expect(build({ aggregation: 'avg' }).data[0].value).toBe(62.5);
    expect(build({ aggregation: 'count' }).data[0].value).toBe(2);
    expect(build({ aggregation: 'min' }).data[0].value).toBe(25);
    expect(build({ aggregation: 'max' }).data[0].value).toBe(100);
  });
  it('plots several series and a chosen category', () => {
    const out = build({ category: 'year', series: ['revenue', 'cost'], aggregation: 'sum' });
    expect(out.data.map((d) => d.label)).toEqual(['2023', '2024']);
    expect(out.series.map((s) => [s.name, s.values])).toEqual([['Revenue', [100, 75]], ['Cost', [10, 50]]]);
  });
  it('sorts by date on a time axis', () => {
    const out = build({ category: 'day', timeAxis: true });
    expect(out.data.map((d) => d.label)).toEqual(['2024-01-01', '2024-01-15', '2024-02-01']);
    expect(out.data[0].x).toBe(Date.UTC(2024, 0, 1));
  });
  it('is empty without a number column or an unknown series', () => {
    expect(buildChartData({ type: 'bar' }, g as never, [columns[0]], getValue, t).data).toEqual([]);
  });
});

describe('charts in the grid', () => {
  const grid = async (props: Record<string, unknown> = {}) => {
    const api = { current: null } as React.MutableRefObject<CobaltGridApi<Sale> | null>;
    const el = await mount(<CobaltGrid<Sale> rows={rows} columns={columns} apiRef={api} {...props} />);
    return { el, api };
  };
  const drawers = (el: HTMLElement) => el.querySelectorAll('.cg-chart-drawer');

  it('creates, changes, lists and removes charts from code', async () => {
    const onChartModelsChange = vi.fn();
    const { el, api } = await grid({ onChartModelsChange });
    expect(api.current!.getChartModels()).toEqual([]);
    let made!: ChartModel;
    act(() => {
      made = api.current!.createChart({ type: 'bar', category: 'region', series: ['revenue'], aggregation: 'sum', title: 'By region' });
    });
    expect(made.id).toBeTruthy();
    expect(onChartModelsChange).toHaveBeenLastCalledWith([made], { type: 'created', id: made.id });
    await settle();
    expect(drawers(el)).toHaveLength(1);
    expect(el.querySelector('.cg-chart-drawer strong')!.textContent).toBe('By region');
    expect(el.querySelectorAll('.cg-chart-drawer svg rect[fill]').length).toBeGreaterThanOrEqual(2);

    act(() => void api.current!.updateChart(made.id!, { type: 'pie', title: 'Pie' }));
    expect(onChartModelsChange).toHaveBeenLastCalledWith(expect.any(Array), { type: 'updated', id: made.id });
    expect(api.current!.getChartModels()[0]).toMatchObject({ id: made.id, type: 'pie', title: 'Pie', category: 'region' });
    expect(api.current!.updateChart('nope', {})).toBe(false);

    act(() => void api.current!.removeChart(made.id!));
    expect(drawers(el)).toHaveLength(0);
    expect(onChartModelsChange).toHaveBeenLastCalledWith([], { type: 'removed', id: made.id });
    expect(api.current!.removeChart(made.id!)).toBe(false);
  });

  it('tells the person when a chart is capped at 5000 points', async () => {
    const big = Array.from({ length: 5001 }, (_, i) => ({ id: i, region: `r${i}`, revenue: i, cost: 1 })) as unknown as Sale[];
    const api = { current: null } as React.MutableRefObject<CobaltGridApi<Sale> | null>;
    const el = await mount(<CobaltGrid<Sale> rows={big} columns={columns} apiRef={api} defaultChartModels={[{ id: 'c', type: 'line', category: 'region', series: ['revenue'] }]} />);
    await settle();
    expect(el.querySelector('.cg-chart-note')?.textContent).toBe('Showing the first 5,000 points only');
    const small = await grid({ defaultChartModels: [{ id: 'c', type: 'line', category: 'region', series: ['revenue'] }] });
    await settle();
    expect(small.el.querySelector('.cg-chart-note')).toBeNull();
  });

  it('gives ids to models without one, and replaces a chart made again with the same id', async () => {
    const { api } = await grid();
    let a!: ChartModel;
    let b!: ChartModel;
    act(() => {
      a = api.current!.createChart({ type: 'bar', id: 'x' });
      b = api.current!.createChart({ type: 'line' });
    });
    expect(a.id).toBe('x');
    expect(b.id).toBeTruthy();
    expect(b.id).not.toBe('x');
    act(() => void api.current!.createChart({ type: 'pie', id: 'x' }));
    expect(api.current!.getChartModels().map((m) => [m.id, m.type])).toEqual([[b.id, 'line'], ['x', 'pie']]);
  });

  it('restores saved models, from a prop and from code, through JSON', async () => {
    const saved: ChartModel[] = [{ id: 'one', type: 'bar', title: 'One', series: ['revenue'] }, { id: 'two', type: 'line', title: 'Two', series: ['cost'], theme: { colors: ['#123456'] } }];
    const { el, api } = await grid({ defaultChartModels: JSON.parse(JSON.stringify(saved)) });
    await settle();
    expect(drawers(el)).toHaveLength(2);
    expect(api.current!.getChartModels()).toEqual(saved);
    expect((drawers(el)[1] as HTMLElement).style.getPropertyValue('--cg-chart-1')).toBe('#123456');
    const onChange = vi.fn();
    const second = await grid({ onChartModelsChange: onChange });
    act(() => second.api.current!.setChartModels(saved));
    expect(onChange).toHaveBeenLastCalledWith(saved, { type: 'restored' });
    await settle();
    expect(drawers(second.el)).toHaveLength(2);
    act(() => second.api.current!.setChartModels([]));
    expect(drawers(second.el)).toHaveLength(0);
  });

  it('filters the grid when a bar is clicked, keeps the other bars, and clears', async () => {
    const { el, api } = await grid({ defaultChartModels: [{ id: 'c', type: 'bar', category: 'region', series: ['revenue'], aggregation: 'sum', crossFilter: true }] });
    await settle();
    const bars = () => Array.from(el.querySelectorAll('.cg-chart-drawer svg rect[role="button"]'));
    expect(bars()).toHaveLength(2);
    click(bars()[1]);
    expect(api.current!.engine.getState().filters).toMatchObject([{ colKey: 'region', operator: 'equals', value: 'AMER' }]);
    expect(api.current!.engine.getState().visibleRows).toHaveLength(1);
    // The chart still shows both bars, with the chosen one marked
    expect(bars()).toHaveLength(2);
    expect(bars()[1].getAttribute('aria-pressed')).toBe('true');
    click(bars()[1]);
    expect(api.current!.engine.getState().filters).toHaveLength(0);
    expect(api.current!.engine.getState().visibleRows).toHaveLength(3);
    click(bars()[0]);
    const clear = Array.from(el.querySelectorAll('.cg-chart-drawer button')).find((b) => b.textContent === 'Clear chart filter')!;
    click(clear);
    expect(api.current!.engine.getState().filters).toHaveLength(0);
    expect(bars()[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('draws the chart live from the rows the filter left out, so an edit shows', async () => {
    const { el, api } = await grid({ defaultChartModels: [{ id: 'c', type: 'bar', category: 'region', series: ['revenue'], aggregation: 'sum', crossFilter: true }] });
    await settle();
    const label = () => el.querySelector('.cg-chart-drawer svg desc')!.textContent!;
    click(el.querySelectorAll('.cg-chart-drawer svg rect[role="button"]')[1]);
    expect(label()).toContain('125');
    act(() => api.current!.engine.updateCell('2', 'revenue', 70));
    await settle();
    expect(label()).toContain('70');
    // A row of the other category changes too, and the chart follows
    act(() => api.current!.engine.updateCell('1', 'revenue', 300));
    await settle();
    expect(label()).toContain('325');
  });

  it('sets the histogram bins from the builder', async () => {
    const { el, api } = await grid();
    act(() => api.current!.openChartBuilder());
    await settle();
    const builder = el.querySelector('.cg-chart-builder') as HTMLElement;
    expect(builder.querySelector('input[id$="-bins"]')).toBeNull();
    const type = builder.querySelector('select[id$="-type"]') as HTMLSelectElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(type, 'histogram');
      type.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const bins = builder.querySelector('input[id$="-bins"]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(bins, '3');
      bins.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(Array.from(builder.querySelectorAll('button')).find((b) => b.textContent === 'Add chart')!);
    expect(api.current!.getChartModels()[0]).toMatchObject({ type: 'histogram', bins: 3 });
  });

  it('puts chart models in serializeState and takes them back from restoreState', async () => {
    const { api } = await grid({ defaultChartModels: [{ id: 'c', type: 'bar', category: 'region' }] });
    await settle();
    const saved = JSON.parse(JSON.stringify(api.current!.engine.serializeState()));
    expect(saved.chartModels).toEqual([{ id: 'c', type: 'bar', category: 'region' }]);
    const other = await grid();
    expect(other.api.current!.getChartModels()).toEqual([]);
    expect(other.api.current!.engine.serializeState().chartModels).toBeUndefined();
    act(() => void other.api.current!.engine.restoreState({ ...saved, chartModels: [...saved.chartModels, { nope: 1 }] }));
    await settle();
    expect(other.api.current!.getChartModels().map((m) => m.id)).toEqual(['c']);
    act(() => other.api.current!.removeChart('c'));
    await settle();
    expect(other.api.current!.engine.serializeState().chartModels).toBeUndefined();
  });

  it('lets go of the selection when the filter is cleared elsewhere', async () => {
    const { el, api } = await grid({ defaultChartModels: [{ id: 'c', type: 'bar', category: 'region', series: ['revenue'], aggregation: 'sum', crossFilter: true }] });
    await settle();
    click(el.querySelectorAll('.cg-chart-drawer svg rect[role="button"]')[0]);
    act(() => api.current!.engine.clearFilters());
    expect(el.querySelector('.cg-chart-drawer svg rect[aria-pressed="true"]')).toBeNull();
    expect(Array.from(el.querySelectorAll('.cg-chart-drawer button')).some((b) => b.textContent === 'Clear chart filter')).toBe(false);
  });

  it('has no click behaviour without crossFilter', async () => {
    const { el } = await grid({ defaultChartModels: [{ id: 'c', type: 'bar', category: 'region', series: ['revenue'] }] });
    await settle();
    expect(el.querySelector('.cg-chart-drawer svg rect[role="button"]')).toBeNull();
  });

  it('charts the pivot result, without its total row, and filters by the row field', async () => {
    const { el, api } = await grid({
      defaultChartModels: [{ id: 'p', type: 'bar', source: 'pivot', crossFilter: true }],
      pivot: { enabled: true, rowGroupColumns: ['region'], pivotColumns: ['year'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], showRowTotals: true, showGrandTotal: true },
    });
    await settle();
    const desc = el.querySelector('.cg-chart-drawer svg desc')!.textContent!;
    expect(desc).toContain('EMEA');
    expect(desc).toContain('AMER');
    expect(desc).not.toContain('Grand Total');
    expect(desc).toContain('2023');
    expect(desc).not.toContain('Total Revenue');
    click(el.querySelector('.cg-chart-drawer svg rect[role="button"]')!);
    expect(api.current!.engine.getState().filters).toMatchObject([{ colKey: 'region', operator: 'equals', value: 'EMEA' }]);
  });

  it('is empty for a pivot chart without a pivot', async () => {
    const { el } = await grid({ defaultChartModels: [{ id: 'p', type: 'bar', source: 'pivot' }] });
    await settle();
    expect(el.querySelector('.cg-chart-drawer svg desc')!.textContent).toContain('No numeric data');
  });

  it('opens the builder, previews live, and adds the chart', async () => {
    const onChange = vi.fn();
    const { el, api } = await grid({ onChartModelsChange: onChange });
    act(() => api.current!.openChartBuilder());
    await settle();
    const builder = el.querySelector('.cg-chart-builder') as HTMLElement;
    expect(builder).not.toBeNull();
    const select = (label: string) => builder.querySelector(`select[id$="-${label}"]`) as HTMLSelectElement;
    const choose = (s: HTMLSelectElement, value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(s, value);
        s.dispatchEvent(new Event('change', { bubbles: true }));
      });
    choose(select('category'), 'year');
    expect(builder.querySelector('.cg-chart-builder-preview svg desc')!.textContent).toContain('2023');
    const box = Array.from(builder.querySelectorAll('fieldset input')).find((i) => i.parentElement!.textContent!.includes('Cost')) as HTMLInputElement;
    click(box);
    choose(select('type'), 'stacked');
    expect(builder.querySelector('.cg-chart-builder-preview svg')!.getAttribute('aria-label')).toContain('stacked');
    click(Array.from(builder.querySelectorAll('button')).find((b) => b.textContent === 'Add chart')!);
    expect(el.querySelector('.cg-chart-builder')).toBeNull();
    const [model] = api.current!.getChartModels();
    expect(model).toMatchObject({ type: 'stacked', category: 'year', series: ['revenue', 'cost'], aggregation: 'sum' });
    expect(onChange).toHaveBeenLastCalledWith([model], { type: 'created', id: model.id });
  });

  it('changes a chart from its settings button, and cancels without a change', async () => {
    const { el, api } = await grid({ defaultChartModels: [{ id: 'a', type: 'bar', title: 'Old', category: 'region', series: ['revenue'] }] });
    await settle();
    click(Array.from(el.querySelectorAll('.cg-chart-drawer button')).find((b) => b.textContent === 'Chart settings')!);
    const builder = el.querySelector('.cg-chart-builder') as HTMLElement;
    const title = builder.querySelector('input[id$="-title"]') as HTMLInputElement;
    expect(title.value).toBe('Old');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(title, 'New');
      title.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(Array.from(builder.querySelectorAll('button')).find((b) => b.textContent === 'Cancel')!);
    expect(api.current!.getChartModels()[0].title).toBe('Old');
    act(() => api.current!.openChartBuilder('a'));
    const again = el.querySelector('.cg-chart-builder') as HTMLElement;
    const t2 = again.querySelector('input[id$="-title"]') as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(t2, 'New');
      t2.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(Array.from(again.querySelectorAll('button')).find((b) => b.textContent === 'Apply')!);
    expect(api.current!.getChartModels()[0]).toMatchObject({ id: 'a', title: 'New', category: 'region' });
  });

  it('opens the builder from the selection chart', async () => {
    const { el } = await grid();
    click(Array.from(el.querySelectorAll('.cg-toolbar button')).find((b) => b.textContent === 'Chart')!);
    await settle();
    click(Array.from(el.querySelectorAll('.cg-chart-drawer button')).find((b) => b.textContent === 'Chart settings')!);
    await settle();
    expect(el.querySelector('.cg-chart-builder')).not.toBeNull();
  });
});
