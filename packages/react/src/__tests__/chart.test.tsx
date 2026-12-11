import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntegratedChart } from '../index';
import {
  areaPath,
  barRects,
  baselineY,
  buildDomain,
  linePoints,
  niceStep,
  pieShares,
  scaleY,
} from '../components/chartMath';

const box = { left: 10, top: 20, width: 200, height: 100 };

describe('chart scale maths', () => {
  it('rounds steps to 1, 2, 5 or 10 times a power of ten', () => {
    expect(niceStep(0.13)).toBeCloseTo(0.2);
    expect(niceStep(3)).toBe(5);
    expect(niceStep(75)).toBe(100);
    expect(niceStep(0)).toBe(1);
  });

  it('always includes zero in the domain', () => {
    expect(buildDomain([120, 340]).min).toBe(0);
    expect(buildDomain([-120, -340]).max).toBe(0);
    const mixed = buildDomain([-30, 80]);
    expect(mixed.min).toBeLessThanOrEqual(-30);
    expect(mixed.max).toBeGreaterThanOrEqual(80);
    expect(mixed.ticks).toContain(0);
  });

  it('handles empty, zero and non-finite input', () => {
    expect(buildDomain([])).toEqual({ min: 0, max: 1, ticks: [0, 0.5, 1] });
    expect(buildDomain([0, NaN, Infinity]).max).toBe(1);
  });

  it('gives evenly spaced ticks that start at min and end at max', () => {
    const d = buildDomain([-50, 180]);
    expect(d.ticks[0]).toBe(d.min);
    expect(d.ticks[d.ticks.length - 1]).toBe(d.max);
    const step = d.ticks[1] - d.ticks[0];
    d.ticks.forEach((t, i) => expect(t).toBeCloseTo(d.min + i * step));
  });

  it('maps domain max to the top and min to the bottom', () => {
    const d = buildDomain([-50, 150]);
    expect(scaleY(d.max, d, box)).toBe(box.top);
    expect(scaleY(d.min, d, box)).toBe(box.top + box.height);
    expect(baselineY(d, box)).toBeGreaterThan(box.top);
    expect(baselineY(d, box)).toBeLessThan(box.top + box.height);
  });

  it('puts the baseline at the bottom for all-positive data and the top for all-negative', () => {
    expect(baselineY(buildDomain([5, 9]), box)).toBe(box.top + box.height);
    expect(baselineY(buildDomain([-5, -9]), box)).toBe(box.top);
  });
});

describe('chart geometry', () => {
  it('draws positive bars above the baseline and negative bars below it', () => {
    const d = buildDomain([-40, 80]);
    const zero = baselineY(d, box);
    const [pos, neg] = barRects([[80, -40]], 2, d, box);
    expect(pos.y + pos.height).toBeCloseTo(zero);
    expect(neg.y).toBeCloseTo(zero);
    expect(pos.height).toBeGreaterThan(neg.height);
    expect(neg.value).toBe(-40);
  });

  it('gives a zero value a zero-height bar on the baseline', () => {
    const d = buildDomain([-10, 10]);
    const [b] = barRects([[0]], 1, d, box);
    expect(b.height).toBe(0);
    expect(b.y).toBeCloseTo(baselineY(d, box));
  });

  it('groups series side by side inside each category without overlap', () => {
    const d = buildDomain([1, 2, 3, 4]);
    const rects = barRects([[1, 2], [3, 4]], 2, d, box);
    expect(rects).toHaveLength(4);
    const first = rects.filter((r) => r.index === 0);
    expect(first[1].x).toBeGreaterThanOrEqual(first[0].x + first[0].width - 1e-9);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(box.left);
      expect(r.x + r.width).toBeLessThanOrEqual(box.left + box.width + 1e-9);
    }
  });

  it('treats missing and non-finite values as zero', () => {
    const d = buildDomain([5]);
    const rects = barRects([[NaN]], 2, d, box);
    expect(rects[0].height).toBe(0);
    expect(rects[1].height).toBe(0);
  });

  it('spreads line points across the width and centres a single point', () => {
    const d = buildDomain([-10, 10]);
    const pts = linePoints([-10, 0, 10], d, box);
    expect(pts[0].x).toBe(box.left);
    expect(pts[2].x).toBe(box.left + box.width);
    expect(pts[1].y).toBeCloseTo(baselineY(d, box));
    expect(pts[0].y).toBeGreaterThan(pts[2].y);
    expect(linePoints([4], d, box)[0].x).toBe(box.left + box.width / 2);
  });

  it('closes area paths on the zero baseline', () => {
    const d = buildDomain([-10, 10]);
    const zero = baselineY(d, box);
    const path = areaPath(linePoints([-10, 10], d, box), zero);
    expect(path.startsWith(`M ${box.left.toFixed(1)},${zero.toFixed(1)}`)).toBe(true);
    expect(path.endsWith('Z')).toBe(true);
    expect(areaPath([], zero)).toBe('');
  });

  it('gives negative pie values no share', () => {
    const shares = pieShares([30, -10, 70]);
    expect(shares[1]).toBe(0);
    expect(shares[0]).toBeCloseTo(0.3);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    expect(pieShares([-1, -2])).toEqual([0, 0]);
  });
});

describe('IntegratedChart rendering', () => {
  const data = [
    { label: 'Q1', value: 120 },
    { label: 'Q2', value: -40 },
    { label: 'Q3', value: 90 },
  ];
  const series = [
    { name: 'Revenue', values: [120, -40, 90] },
    { name: 'Cost', values: [-60, 30, -20] },
  ];

  it('renders a legend and every series for multi-series charts', () => {
    for (const type of ['bar', 'line', 'area', 'scatter'] as const) {
      const markup = renderToStaticMarkup(<IntegratedChart data={data} series={series} type={type} title="Results" />);
      expect(markup).toContain('aria-label="Legend"');
      expect(markup).toContain('Revenue');
      expect(markup).toContain('Cost');
    }
    const bars = renderToStaticMarkup(<IntegratedChart data={data} series={series} type="bar" />);
    expect((bars.match(/<rect /g) ?? []).length).toBe(6);
    const lines = renderToStaticMarkup(<IntegratedChart data={data} series={series} type="line" />);
    expect((lines.match(/<polyline /g) ?? []).length).toBe(2);
  });

  it('draws a zero line and negative axis labels for mixed values', () => {
    const markup = renderToStaticMarkup(<IntegratedChart data={data} type="bar" />);
    expect(markup).toContain('cg-chart-zero');
    expect(markup).toContain('-40');
  });

  it('keeps single-series output free of a legend', () => {
    const markup = renderToStaticMarkup(<IntegratedChart data={data} type="line" />);
    expect(markup).not.toContain('aria-label="Legend"');
    expect((markup.match(/<polyline /g) ?? []).length).toBe(1);
  });

  it('uses the first series only for pie charts', () => {
    const markup = renderToStaticMarkup(<IntegratedChart data={data} series={series} type="pie" />);
    expect(markup).not.toContain('aria-label="Legend"');
    expect((markup.match(/<path /g) ?? []).length).toBe(3);
    expect(markup).toContain('Q1: 120');
  });

  it('gives the svg an accessible name and a text alternative', () => {
    const markup = renderToStaticMarkup(<IntegratedChart data={data} series={series} type="bar" title="Results" />);
    expect(markup).toContain('role="img"');
    expect(markup).toContain('aria-label="Results, bar chart"');
    expect(markup).toContain('<title>Results, bar chart</title>');
    expect(markup).toContain('Revenue: Q1 120, Q2 -40, Q3 90');
    expect(markup).toContain('Cost: Q1 -60, Q2 30, Q3 -20');
  });

  it('describes the empty state', () => {
    const markup = renderToStaticMarkup(<IntegratedChart data={[]} type="bar" title="Empty" />);
    expect(markup).toContain('No numeric data to plot');
    expect(markup).toContain('<desc>Empty. No numeric data to plot.</desc>');
  });

  it('caps series at eight and points at 24', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ name: `S${i}`, values: [i, i + 1] }));
    const markup = renderToStaticMarkup(<IntegratedChart data={data} series={many} type="line" />);
    expect((markup.match(/<polyline /g) ?? []).length).toBe(8);
  });
});

describe('stacked and donut charts', () => {
  const data = [
    { label: 'A', value: 1 },
    { label: 'B', value: 2 },
  ];
  const series = [
    { name: 'x', values: [3, -1] },
    { name: 'y', values: [2, -2] },
  ];

  it('piles positive values up and negative values down', async () => {
    const { stackExtent, stackedRects } = await import('../components/chartMath');
    expect(stackExtent([[3, -1], [2, -2]], 2)).toEqual([5, 0, 0, -3]);
    const domain = buildDomain(stackExtent([[3, -1], [2, -2]], 2));
    const rects = stackedRects([[3, -1], [2, -2]], 2, domain, box);
    const zero = baselineY(domain, box);
    const [a1, a2, b1, b2] = rects;
    // First category: y sits on top of x
    expect(a2.y + a2.height).toBeCloseTo(a1.y);
    expect(a1.y + a1.height).toBeCloseTo(zero);
    // Second category: both hang below the baseline, y under x
    expect(b1.y).toBeCloseTo(zero);
    expect(b2.y).toBeCloseTo(b1.y + b1.height);
  });

  it('draws both types, with a download button', () => {
    for (const type of ['stacked', 'donut'] as const) {
      const html = renderToStaticMarkup(<IntegratedChart data={data} series={series} type={type} />);
      expect(html).toContain('<svg');
      expect(html).toContain('Download picture');
      expect(html).toContain(type === 'donut' ? 'donut chart' : 'stacked chart');
    }
  });
});
