import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 5 }, (_, i) => ({ id: `r${i + 1}`, name: `n${i + 1}` }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[{ key: 'name', title: 'Name', width: 120 }]}
        getRowId={(d) => d.id as string}
        rowHeight={30}
        masterDetail={{ enabled: true, detailHeight: 100 }}
        renderDetailRow={(r) => <div className="probe">detail {String(r.masterRowId)}</div>}
        {...current}
        onGridReady={(a) => (api = a)}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    api: () => api as CobaltGridApi<Rec>,
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}
const probes = (c: HTMLElement) => [...c.querySelectorAll('.probe')].map((p) => p.textContent).join(',');
const toggle = (c: HTMLElement, ri: number) => act(() => (c.querySelector(`.cg-body [data-ri="${ri}"] .cg-expand-btn`) as HTMLElement).click());

describe('detail rows', () => {
  it('opens one at a time with singleOpen', () => {
    const m = mount({ masterDetail: { enabled: true, detailHeight: 100, singleOpen: true } });
    toggle(m.container, 0);
    expect(probes(m.container)).toBe('detail r1');
    toggle(m.container, 2);
    expect(probes(m.container)).toBe('detail r2');
  });

  it('applies expandedDetailRows on mount and again when it changes, and leaves the user free between', () => {
    const m = mount({ expandedDetailRows: ['r2'] });
    expect(probes(m.container)).toBe('detail r2');
    toggle(m.container, 0);
    expect(probes(m.container)).toBe('detail r1,detail r2');
    m.rerender({ expandedDetailRows: ['r2'] });
    expect(probes(m.container)).toBe('detail r1,detail r2');
    m.rerender({ expandedDetailRows: ['r3'] });
    expect(probes(m.container)).toBe('detail r3');
  });

  it('waits for the parent when controlled', () => {
    const onExpandedDetailRowsChange = vi.fn();
    const m = mount({ expandedDetailRows: ['r3'], onExpandedDetailRowsChange });
    expect(probes(m.container)).toBe('detail r3');
    toggle(m.container, 0);
    expect(onExpandedDetailRowsChange).toHaveBeenCalledWith(['r3', 'r1']);
    expect(probes(m.container)).toBe('detail r3');
    m.rerender({ expandedDetailRows: ['r3', 'r1'] });
    expect(probes(m.container)).toBe('detail r1,detail r3');
    m.rerender({ expandedDetailRows: [] });
    expect(probes(m.container)).toBe('');
  });

  it('takes the height of its content with autoDetailHeight', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const h = this.classList.contains('cg-detail-measure') ? 180 : 0;
      return { height: h, width: 0, top: 0, left: 0, right: 0, bottom: h, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const m = mount({ masterDetail: { enabled: true, detailHeight: 100, autoDetailHeight: true }, expandedDetailRows: ['r1'] });
    const detail = m.api().engine.getState().visibleRows[1];
    expect(detail.kind).toBe('detail');
    expect(detail.height).toBeGreaterThanOrEqual(180);
    expect(m.api().engine.getVirtualizer().getRowHeight(1)).toBe(detail.height! );
  });
});

describe('detail rows with server-side rows', () => {
  it('draws a detail panel under an open master row and pinned copies of pinned rows', async () => {
    const m = mount({
      rows: undefined,
      serverSide: {
        blockSize: 10,
        getRows: async (req) => ({
          rows: ROWS.slice(req.startRow, req.endRow),
          totalRows: ROWS.length,
        }),
      },
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    toggle(m.container, 1);
    expect(probes(m.container)).toBe('detail r2');
    expect(m.container.querySelector('.cg-body [data-ri="3"]')?.textContent).toContain('n3');
    act(() => {
      m.api().engine.pinRows(['r4'], 'top');
    });
    expect(m.api().engine.getState().pinnedTopRows.map((r) => r.id)).toEqual(['r4']);
  });
});
