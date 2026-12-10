import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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
    const slice = c.querySelector('svg [fill="#6366f1"]:not(rect)');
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
