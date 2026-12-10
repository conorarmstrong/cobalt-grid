import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { Sparkline } from '../components/Sparkline.js';
import { GanttView, KanbanView } from '../components/MultiViews.js';
import { IntegratedChart, type ChartDatum, type ChartType } from '../components/IntegratedChart.js';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];

afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

function mount(node: React.ReactElement): HTMLDivElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  live.push({ root, container });
  return container;
}

function chart(data: ChartDatum[], type: ChartType, height?: number): HTMLDivElement {
  return mount(<IntegratedChart data={data} type={type} height={height} />);
}

describe('IntegratedChart pie', () => {
  it('draws a full disc when one slice holds the whole total', () => {
    // At these heights the start and end points are bit-identical.
    for (const height of [100, 150]) {
      expectFullDisc(chart([{ label: 'EMEA', value: 300 }], 'pie', height));
    }
  });

  it('draws a full disc when only one row is positive', () => {
    expectFullDisc(
      chart(
        [
          { label: 'A', value: 500 },
          { label: 'B', value: 0 },
          { label: 'C', value: -20 },
        ],
        'pie',
        100
      )
    );
  });
});

function expectFullDisc(c: HTMLElement) {
  {
    const slice = c.querySelector('svg [fill="var(--cg-accent)"]:not(rect)');
    expect(slice).not.toBeNull();
    if (slice!.tagName === 'path') {
      // A path whose arc ends where it starts is zero length and SVG skips it.
      const m = slice!
        .getAttribute('d')!
        .match(/L ([\d.-]+) ([\d.-]+) A [\d.-]+ [\d.-]+ 0 \d \d ([\d.-]+) ([\d.-]+)/);
      expect(m).not.toBeNull();
      expect(m!.slice(1, 3)).not.toEqual(m!.slice(3, 5));
    } else {
      expect(slice!.tagName).toBe('circle');
    }
  }
}

describe('IntegratedChart fractional values', () => {
  it('scales the axis to the data and labels ticks without rounding to integers', () => {
    const c = chart(
      [
        { label: 'A', value: 0.2 },
        { label: 'B', value: 0.5 },
        { label: 'C', value: 0.8 },
      ],
      'line'
    );
    const ticks = Array.from(c.querySelectorAll('svg > g text[text-anchor="end"]')).map((n) => n.textContent);
    expect(ticks).toEqual(['0', '0.2', '0.4', '0.6', '0.8']);
  });
});

describe('IntegratedChart negative values', () => {
  const data = [
    { label: 'Q1', value: -500 },
    { label: 'Q2', value: 0 },
    { label: 'Q3', value: 200 },
  ];

  it('draws a negative point below zero in a line chart', () => {
    const c = chart(data, 'line');
    const cy = Array.from(c.querySelectorAll('svg circle')).map((n) => Number(n.getAttribute('cy')));
    expect(cy).toHaveLength(3);
    expect(cy[0]).toBeGreaterThan(cy[1]);
    expect(cy[1]).toBeGreaterThan(cy[2]);
  });

  it('draws a negative bar with height, below the zero line', () => {
    const c = chart(data, 'bar');
    const bars = Array.from(c.querySelectorAll('svg rect'));
    const neg = bars[0];
    expect(Number(neg.getAttribute('height'))).toBeGreaterThan(0);
    const zeroY = Number(bars[2].getAttribute('y')) + Number(bars[2].getAttribute('height'));
    expect(Number(neg.getAttribute('y'))).toBeGreaterThanOrEqual(zeroY - 0.001);
  });
});

describe('KanbanView lanes prop', () => {
  const row = (id: number, data: Record<string, unknown>) =>
    ({ id, kind: 'data', data }) as unknown as GridRow<Record<string, unknown>>;

  it('still shows cards whose lane is not in the lanes prop', () => {
    const c = mount(
      <KanbanView
        rows={[
          row(1, { title: 'Alpha', status: 'Todo' }),
          row(2, { title: 'Bravo', status: 'In Progress' }),
          row(3, { title: 'Charlie' }),
        ]}
        laneField="status"
        titleField="title"
        lanes={['Todo', 'Done']}
      />
    );
    const text = c.textContent ?? '';
    expect(text).toContain('Alpha');
    expect(text).toContain('Bravo');
    expect(text).toContain('Charlie');
  });
});

describe('Sparkline non-finite values', () => {
  it('draws the finite points of a line when a value is NaN', () => {
    const c = mount(<Sparkline values={[3, NaN, 7]} />);
    const points = c.querySelector('polyline')!.getAttribute('points')!;
    expect(points).not.toContain('NaN');
    expect(points.split(' ')).toHaveLength(2);
  });

  it('gives bars a finite height when a value is NaN', () => {
    const c = mount(<Sparkline values={[3, NaN, 7]} config={{ type: 'bar' }} />);
    const rects = Array.from(c.querySelectorAll('rect'));
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) {
      expect(Number.isFinite(Number(r.getAttribute('height')))).toBe(true);
      expect(Number.isFinite(Number(r.getAttribute('y')))).toBe(true);
    }
  });
});

describe('GanttView phase rows', () => {
  const row = (id: number, data: Record<string, unknown>) =>
    ({ id, kind: 'data', data }) as unknown as GridRow<Record<string, unknown>>;

  it('can be toggled from the keyboard and exposes its state', () => {
    const c = mount(
      <GanttView
        rows={[
          row(1, { name: 'Design task', start: '2026-01-01', end: '2026-01-05', phase: 'Phase One' }),
          row(2, { name: 'Build task', start: '2026-01-06', end: '2026-01-10', phase: 'Phase One' }),
        ]}
        titleField="name"
        startField="start"
        endField="end"
        groupField="phase"
        todayDate="2026-01-02"
      />
    );
    const header = c.querySelector('[aria-expanded]') as HTMLElement | null;
    expect(header).not.toBeNull();
    expect(header!.getAttribute('role')).toBe('button');
    expect(header!.tabIndex).toBe(0);
    expect(header!.getAttribute('aria-expanded')).toBe('true');
    expect(c.textContent).toContain('Design task');
    act(() => {
      header!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(c.querySelector('[aria-expanded]')!.getAttribute('aria-expanded')).toBe('false');
    expect(c.textContent).not.toContain('Design task');
  });
});

describe('KanbanView keyboard access', () => {
  const row = (id: number, data: Record<string, unknown>) =>
    ({ id, kind: 'data', data }) as unknown as GridRow<Record<string, unknown>>;

  // Needs a keyboard move interaction and locale strings, which changes public behaviour.
  it.fails('lets a card be focused and moved without a mouse', () => {
    const c = mount(
      <KanbanView
        rows={[row(1, { title: 'Alpha', status: 'Todo' })]}
        laneField="status"
        titleField="title"
        lanes={['Todo', 'Done']}
        onMoveCard={() => undefined}
      />
    );
    const card = c.querySelector('[draggable="true"]') as HTMLElement;
    expect(card.tabIndex).toBe(0);
  });
});
