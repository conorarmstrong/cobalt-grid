import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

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

function mount(n: number) {
  const rows = Array.from({ length: n }, (_, i) => ({ id: i, a: 1, b: 2 }));
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        columns={[
          { key: 'a', title: 'A', dataType: 'number', width: 80 },
          { key: 'b', title: 'B', dataType: 'number', width: 80 },
        ]}
        getRowId={(d) => d.id as number}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const select = (m: ReturnType<typeof mount>, rows: number) =>
  act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: rows - 1, colIndex: 1 } }]));
const stats = (m: ReturnType<typeof mount>) => (m.container.querySelector('.cg-status-stats') as HTMLElement | null)?.textContent ?? '';
const wait = (ms: number) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

describe('selection stats', () => {
  it('waits for a big selection to rest, then shows the figures', async () => {
    const m = mount(3000);
    select(m, 3000);
    expect(stats(m)).not.toContain('Sum');
    await wait(300);
    expect(stats(m)).toContain('Count 6,000');
    expect(stats(m)).toContain('Sum 9,000');
  });

  it('drops the old figures when a new big selection starts', async () => {
    const m = mount(3000);
    select(m, 3000);
    await wait(300);
    expect(stats(m)).toContain('Sum 9,000');
    select(m, 2500);
    expect(stats(m)).not.toContain('Sum 9,000');
    await wait(300);
    expect(stats(m)).toContain('Count 5,000');
  });

  it('works out a small selection at once', () => {
    const m = mount(100);
    select(m, 100);
    expect(stats(m)).toContain('Sum 300');
  });

  it('shows only the count above the cap', () => {
    const m = mount(30000);
    select(m, 30000);
    expect(stats(m)).toContain('Count 60,000');
    expect(stats(m)).not.toContain('Sum');
  });
});

describe('copy size', () => {
  const copy = (m: ReturnType<typeof mount>) => {
    const store: Record<string, string> = {};
    const ev = new Event('copy', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { setData: (t: string, v: string) => (store[t] = v), getData: () => '' } });
    act(() => {
      (m.container.querySelector('.cg-viewport') as HTMLElement).dispatchEvent(ev);
    });
    return store;
  };

  it('leaves out the HTML flavor above the cell limit', () => {
    const m = mount(60000);
    select(m, 60000);
    const store = copy(m);
    expect(store['text/plain']).toBeDefined();
    expect(store['text/html']).toBeUndefined();
  });

  it('keeps the HTML flavor for a normal range', () => {
    const m = mount(100);
    select(m, 100);
    expect(copy(m)['text/html']).toContain('<table>');
  });
});
