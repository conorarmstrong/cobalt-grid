import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { fillDownExtent } from '../components/grid/fillRules.js';
import { fillFromEdge } from '../components/grid/fillEdge.js';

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

const rows = (): Rec[] => Array.from({ length: 6 }, (_, i) => ({ id: i + 1, a: i === 0 ? 5 : null, b: i === 5 ? 7 : null, tag: `t${i}` }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows()}
        columns={[
          { key: 'tag', title: 'Tag', width: 100 },
          { key: 'a', title: 'A', dataType: 'number', width: 100, editable: true },
          { key: 'b', title: 'B', dataType: 'number', width: 100, editable: true },
        ]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        onGridReady={(a) => (api = a)}
        {...props}
      />
    )
  );
  live.push({ root, container });
  const state = () => api!.engine.getState();
  const col = (key: string) => state().visibleRows.map((r) => (r.data as Rec)[key]);
  const select = (r0: number, c0: number, r1: number, c1: number) =>
    act(() => {
      api!.engine.setActiveCell({ rowIndex: r0, colIndex: c0 });
      api!.engine.setSelectionRanges([{ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } }]);
    });
  const key = (k: string, mods: { shift?: boolean } = {}) =>
    act(() => {
      (container.querySelector('.cg-viewport') as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, shiftKey: mods.shift, bubbles: true, cancelable: true }));
    });
  return { api: () => api!, col, select, key, container };
}

describe('fill keys', () => {
  it('Ctrl+D fills down from the top row', () => {
    const m = mount();
    m.select(0, 1, 3, 1);
    m.key('d');
    expect(m.col('a').slice(0, 4)).toEqual([5, 5, 5, 5]);
  });

  it('Ctrl+R does nothing until the app sets a key, and Ctrl+Shift+D fills down as before', () => {
    const m = mount();
    m.select(0, 1, 0, 2);
    m.key('r');
    expect(m.col('b')[0]).toBe(null);
    const n = mount();
    n.select(0, 1, 3, 1);
    n.key('D', { shift: true });
    expect(n.col('a').slice(0, 4)).toEqual([5, 5, 5, 5]);
  });

  it('fillRight, fillLeft and fillUp fill from the keys the app sets', () => {
    const keyboardShortcuts = { fillRight: 'Ctrl+R', fillLeft: 'Ctrl+Shift+R', fillUp: 'Ctrl+Shift+D' };
    const m = mount({ keyboardShortcuts });
    m.select(0, 1, 0, 2);
    m.key('r');
    expect(m.col('b')[0]).toBe(5);
    const n = mount({ keyboardShortcuts });
    n.select(5, 1, 5, 2);
    n.key('R', { shift: true });
    expect(n.col('a')[5]).toBe(7);
    const u = mount({ keyboardShortcuts });
    u.select(3, 2, 5, 2);
    u.key('D', { shift: true });
    expect(u.col('b').slice(3)).toEqual([7, 7, 7]);
  });

  it('is one undo step', () => {
    const m = mount();
    m.select(0, 1, 3, 1);
    m.key('d');
    act(() => m.api().undo());
    expect(m.col('a').slice(0, 4)).toEqual([5, null, null, null]);
  });
});

describe('double-click on the fill handle', () => {
  it('fills down as far as the column beside it has data, as one undo step', () => {
    const m = mount();
    m.select(0, 1, 0, 1);
    const handle = m.container.querySelector('[data-fill]') as HTMLElement;
    expect(handle).not.toBeNull();
    act(() => {
      handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    });
    expect(m.col('a')).toEqual([5, 5, 5, 5, 5, 5]);
    expect(m.api().engine.getState().selectionRanges[0].end.rowIndex).toBe(5);
    act(() => m.api().undo());
    expect(m.col('a')).toEqual([5, null, null, null, null, null]);
  });
});

describe('fillOperation', () => {
  it('is asked for each cell, and undefined leaves it to the built-in fill', () => {
    const seen: Array<[number, string, number]> = [];
    const m = mount({
      fillOperation: (p) => {
        seen.push([p.rowIndex, p.direction, p.index]);
        return p.rowIndex === 2 ? 'mine' : undefined;
      },
    });
    m.select(0, 1, 3, 1);
    m.key('d');
    expect(m.col('a').slice(0, 4)).toEqual([5, 5, 'mine', 5]);
    expect(seen).toEqual([[1, 'down', 1], [2, 'down', 2], [3, 'down', 3]]);
  });

  it('null blanks the cell', () => {
    const m = mount({ fillOperation: () => null });
    m.select(0, 1, 2, 1);
    m.key('d');
    expect(m.col('a').slice(0, 3)).toEqual([5, null, null]);
  });
});

describe('fill helpers', () => {
  const rect = { r0: 1, r1: 1, c0: 1, c1: 1 };
  it('works out the sources and targets', () => {
    expect(fillFromEdge({ r0: 0, r1: 0, c0: 0, c1: 3 }, 'down')).toBeNull();
    expect(fillFromEdge({ r0: 0, r1: 2, c0: 0, c1: 3 }, 'up')?.source).toEqual({ start: { rowIndex: 2, colIndex: 0 }, end: { rowIndex: 2, colIndex: 3 } });
    expect(fillFromEdge({ r0: 0, r1: 2, c0: 0, c1: 3 }, 'left')?.source).toEqual({ start: { rowIndex: 0, colIndex: 3 }, end: { rowIndex: 2, colIndex: 3 } });
  });
  it('double-click extent follows the data beside the block', () => {
    const data: Record<string, unknown> = { '2:0': 'x', '3:0': 'y', '4:0': 'z', '6:0': 'later' };
    const at = (r: number, c: number) => data[`${r}:${c}`];
    expect(fillDownExtent(rect, 3, at)?.target.end).toEqual({ rowIndex: 4, colIndex: 1 });
    expect(fillDownExtent({ ...rect, r1: 9, r0: 9 }, 3, at)).toBeNull();
    const right: Record<string, unknown> = { '2:2': 1 };
    expect(fillDownExtent(rect, 3, (r, c) => right[`${r}:${c}`])?.target.end.rowIndex).toBe(2);
  });
});
