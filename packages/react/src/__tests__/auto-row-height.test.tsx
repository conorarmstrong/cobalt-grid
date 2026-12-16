import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import type { RowMeasurer } from '../hooks/useAutoRowHeight.js';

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

const rows: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i, note: `note ${i}`, name: `n${i}` }));

function mount(props: Partial<React.ComponentProps<typeof CobaltGrid<Rec>>>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        columns={[
          { key: 'name', title: 'Name', width: 100 },
          { key: 'note', title: 'Note', width: 120, wrapText: true, autoHeight: true },
        ]}
        onGridReady={(a) => (api = a)}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

describe('automatic row height', () => {
  it('feeds injected measurements to the virtualiser', () => {
    const measure: RowMeasurer<Rec> = vi.fn((_el, ctx) =>
      new Map([['note', ctx.rowIndex === 2 ? 90 : 30]])
    );
    const m = mount({ measureRow: measure });
    const virt = m.api().engine.getVirtualizer();
    expect(measure).toHaveBeenCalled();
    expect(virt.getRowHeight(2)).toBe(90);
    expect(virt.getRowHeight(1)).toBe(30);
    expect(virt.getRowOffset(3)).toBe(150);
    const row2 = m.container.querySelector<HTMLElement>('.cg-body [data-ri="2"]');
    expect(row2?.style.height).toBe('90px');
  });

  it('marks wrapping cells', () => {
    const m = mount({ measureRow: () => null });
    expect(m.container.querySelector('.cg-body [data-ri="0"] .cg-cell-wrap[data-ck="note"]')).not.toBeNull();
    expect(m.container.querySelector('.cg-body [data-ri="0"] [data-ck="name"]')).toBeNull();
  });

  it('measures again when the column width changes', () => {
    const widthsSeen: number[] = [];
    const measure: RowMeasurer<Rec> = (el) => {
      const w = Number(el.querySelector('[data-ck="note"]')?.getAttribute('style')?.match(/width: (\d+)px/)?.[1]);
      widthsSeen.push(w);
      return new Map([['note', w < 100 ? 120 : 40]]);
    };
    const m = mount({ measureRow: measure });
    const virt = m.api().engine.getVirtualizer();
    expect(virt.getRowHeight(0)).toBe(40);
    act(() => m.api().engine.setColumnWidth('note', 80));
    expect(virt.getRowHeight(0)).toBe(120);
    expect(widthsSeen).toContain(80);
  });

  it('measures again when a cell value changes', () => {
    const measure: RowMeasurer<Rec> = (el) => {
      const text = el.querySelector('[data-ck="note"]')?.textContent ?? '';
      return new Map([['note', text.length > 10 ? 100 : 30]]);
    };
    const m = mount({ measureRow: measure });
    const virt = m.api().engine.getVirtualizer();
    expect(virt.getRowHeight(1)).toBe(30);
    act(() => m.api().engine.updateCell(1, 'note', 'a much longer note than before'));
    expect(virt.getRowHeight(1)).toBe(100);
  });

  it('keeps the measured heights when the column opts out and back in', () => {
    const measure: RowMeasurer<Rec> = vi.fn((_el, ctx) => new Map([['note', ctx.rowIndex === 2 ? 90 : 30]]));
    const cols = (auto: boolean) => [
      { key: 'name', title: 'Name', width: 100 },
      { key: 'note', title: 'Note', width: 120, wrapText: true, autoHeight: auto },
    ];
    const m = mount({ measureRow: measure, columns: cols(true) });
    const root = live[live.length - 1]!.root;
    const draw = (auto: boolean) =>
      act(() =>
        root.render(<CobaltGrid<Rec> rows={rows} getRowId={(d) => d.id as number} rowHeight={30} columns={cols(auto)} measureRow={measure} />)
      );
    draw(false);
    expect(m.api().engine.getVirtualizer().getRowHeight(2)).toBe(30);
    vi.mocked(measure).mockClear();
    draw(true);
    expect(m.api().engine.getVirtualizer().getRowHeight(2)).toBe(90);
  });

  it('leaves the uniform path alone when no column opts in', () => {
    const measure = vi.fn(() => null);
    const m = mount({
      measureRow: measure,
      columns: [
        { key: 'name', title: 'Name', width: 100 },
        { key: 'note', title: 'Note', width: 120, wrapText: true },
      ],
    });
    expect(measure).not.toHaveBeenCalled();
    expect(m.api().engine.getVirtualizer().getRowHeight(2)).toBe(30);
  });

  it('opts wrapping columns in through the grid option', () => {
    const measure = vi.fn(() => new Map([['note', 70]]));
    const m = mount({
      autoHeight: true,
      measureRow: measure,
      columns: [
        { key: 'name', title: 'Name', width: 100 },
        { key: 'note', title: 'Note', width: 120, wrapText: true },
      ],
    });
    expect(m.api().engine.getVirtualizer().getRowHeight(0)).toBe(70);
  });
});

describe('automatic row height with server-side rows', () => {
  const flushAsync = async () => {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
  };

  it('measures the rows that have arrived and leaves the others at the row height', async () => {
    const measure: RowMeasurer<Rec> = (_el, ctx) => new Map([['note', ctx.rowIndex === 2 ? 90 : 30]]);
    const m = mount({
      rows: undefined,
      measureRow: measure,
      serverSide: {
        blockSize: 4,
        getRows: async (req) => ({
          rows: rows.slice(req.startRow, req.endRow),
          totalRows: 40,
        }),
      },
    });
    await flushAsync();
    const virt = m.api().engine.getVirtualizer();
    expect(virt.getRowHeight(2)).toBe(90);
    expect(virt.getRowHeight(1)).toBe(30);
    expect(virt.getRowOffset(3)).toBe(150);
    // Rows 4 and on are not loaded: they keep the row height
    expect(virt.getRowHeight(10)).toBe(30);
  });
});

describe('scroll anchoring', () => {
  it('moves scrollTop by what the rows above the first visible row gained', async () => {
    const many: Rec[] = Array.from({ length: 1000 }, (_, i) => ({ id: i, note: `n${i}`, name: `m${i}` }));
    const m = mount({ rows: many, measureRow: () => new Map([['note', 90]]) });
    const vp = m.container.querySelector<HTMLElement>('.cg-viewport') as HTMLElement;
    const virt = m.api().engine.getVirtualizer();
    const first = virt.getRowIndexAtOffset(3000);
    const within = 3000 - virt.getRowOffset(first);
    await act(async () => {
      vp.scrollTop = 3000;
      vp.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, 60));
    });
    // The overscan rows above the first visible row were measured taller. The same row must
    // still sit at the same place in the viewport, so scrollTop moved down with it.
    expect(virt.getRowOffset(first)).toBeGreaterThan(first * 30);
    expect(vp.scrollTop).toBeGreaterThan(3000);
    expect(vp.scrollTop).toBe(virt.getRowOffset(first) + within);
  });
});
