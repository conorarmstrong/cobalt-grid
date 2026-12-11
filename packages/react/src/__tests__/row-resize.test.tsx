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
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `n${i + 1}` }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[{ key: 'name', title: 'Name', width: 120 }]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        enableRowResize
        rowNumbers
        {...props}
        onGridReady={(a) => (api = a)}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const row = (c: HTMLElement, ri: number) => c.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"]`) as HTMLElement;
const grip = (c: HTMLElement, ri: number) => row(c, ri).querySelector<HTMLElement>('.cg-row-resize') as HTMLElement;
const heightOf = (m: { api: () => CobaltGridApi<Rec> }, i: number) => m.api().engine.getVirtualizer().getRowHeight(i);

function pointer(el: Element, type: string, clientY: number) {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY });
  act(() => {
    el.dispatchEvent(ev);
  });
}

describe('resizing rows', () => {
  it('has no grip without enableRowResize', () => {
    const m = mount({ enableRowResize: false });
    expect(grip(m.container, 0)).toBeNull();
  });

  it('sets the height on release and moves the rows below', () => {
    const onRowResized = vi.fn();
    const m = mount({ onRowResized });
    const g = grip(m.container, 1);
    pointer(g, 'pointerdown', 100);
    pointer(g, 'pointermove', 140);
    expect(row(m.container, 1).style.height).toBe('70px');
    pointer(g, 'pointerup', 140);
    expect(heightOf(m, 1)).toBe(70);
    expect(row(m.container, 2).style.top).toBe('100px');
    expect(onRowResized).toHaveBeenCalledWith({ rowId: 2, height: 70 });
  });

  it('keeps the height within the limits', () => {
    const m = mount();
    const g = grip(m.container, 0);
    pointer(g, 'pointerdown', 100);
    pointer(g, 'pointerup', -500);
    expect(heightOf(m, 0)).toBe(16);
    const g2 = grip(m.container, 0);
    pointer(g2, 'pointerdown', 0);
    pointer(g2, 'pointerup', 5000);
    expect(heightOf(m, 0)).toBe(800);
  });

  it('puts the height back when the engine refuses it, and does not start on server rows', () => {
    const m = mount();
    vi.spyOn(m.api().engine, 'setRowHeight').mockReturnValue(false);
    const g = grip(m.container, 1);
    pointer(g, 'pointerdown', 100);
    pointer(g, 'pointermove', 140);
    pointer(g, 'pointerup', 140);
    expect(row(m.container, 1).style.height).not.toBe('70px');
    vi.spyOn(m.api().engine, 'isServerSide').mockReturnValue(true);
    pointer(g, 'pointerdown', 100);
    pointer(g, 'pointermove', 140);
    expect(row(m.container, 1).style.height).not.toBe('70px');
  });

  it('clears the height on a double click', () => {
    const m = mount();
    act(() => void m.api().engine.setRowHeight(1, 90));
    expect(heightOf(m, 0)).toBe(90);
    pointer(grip(m.container, 0), 'dblclick', 0);
    expect(heightOf(m, 0)).toBe(30);
  });

  it('changes the active row with Alt + Shift + Page Up, Page Down and Home', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 2, colIndex: 0 }));
    const key = (k: string) =>
      act(() => {
        (m.container.querySelector('.cg-viewport') as HTMLElement).dispatchEvent(
          new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, altKey: true, shiftKey: true })
        );
      });
    key('PageUp');
    key('PageUp');
    expect(heightOf(m, 2)).toBe(50);
    key('PageDown');
    expect(heightOf(m, 2)).toBe(40);
    key('Home');
    expect(heightOf(m, 2)).toBe(30);
  });
});
