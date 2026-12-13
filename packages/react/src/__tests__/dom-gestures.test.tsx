import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { fillPart, selectionToolsPart } from '../components/lazyParts.js';

// The gestures of the shared body, with the body switched on for the grid. Pointer events are what a browser sends first.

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

const ROWS = (): Rec[] => Array.from({ length: 12 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: (i + 1) * 10 }));

async function mount(props: Partial<Props> = {}) {
  await act(async () => {
    await Promise.all([fillPart.load(), selectionToolsPart.load()]);
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS()}
        columns={[
          { key: 'name', title: 'Name', width: 120, editable: true },
          { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
        ]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        height={400}
        {...props}
        onGridReady={(a) => (api = a)}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}
type M = Awaited<ReturnType<typeof mount>>;

const row = (m: M, ri: number) => m.container.querySelector<HTMLElement>(`.cg-body-rows [data-ri="${ri}"]`)!;
const cell = (m: M, ri: number, ci: number) => row(m, ri).querySelector<HTMLElement>(`[data-ci="${ci}"]`)!;
const cellText = (m: M, ri: number, ci: number) => cell(m, ri, ci).textContent;

function pointer(el: Element, type: string, x: number, y: number, init: Record<string, unknown> = {}): PointerEvent {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...init });
  Object.defineProperty(ev, 'pointerId', { value: 1 });
  Object.defineProperty(ev, 'pointerType', { value: 'mouse' });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev as unknown as PointerEvent;
}

describe('the gestures of the shared body', () => {
  describe('row resize', () => {
    it('sets the height from a pointer drag on the edge, and tells the app', async () => {
      const onRowResized = vi.fn();
      const m = await mount({ enableRowResize: true, onRowResized });
      const edge = row(m, 1).querySelector<HTMLElement>('.cg-row-resize')!;
      pointer(edge, 'pointerdown', 5, 100);
      pointer(edge, 'pointermove', 5, 140);
      expect(row(m, 1).style.height).toBe('70px');
      pointer(edge, 'pointerup', 5, 140);
      expect(m.api().engine.getVirtualizer().getRowHeight(1)).toBe(70);
      expect(row(m, 2).style.top).toBe('100px');
      expect(row(m, 1).style.height).toBe('70px');
      expect(onRowResized).toHaveBeenCalledWith({ rowId: 2, height: 70 });
    });

    it('lets a grid with height auto grow when a row is made taller', async () => {
      const m = await mount({ enableRowResize: true, height: 'auto' });
      const main = () => m.container.querySelector<HTMLElement>('.cg-main')!;
      const before = parseFloat(main().style.height || main().style.minHeight || '0');
      const edge = row(m, 1).querySelector<HTMLElement>('.cg-row-resize')!;
      pointer(edge, 'pointerdown', 5, 100);
      pointer(edge, 'pointermove', 5, 140);
      pointer(edge, 'pointerup', 5, 140);
      const after = parseFloat(main().style.height || main().style.minHeight || '0');
      expect(after - before).toBe(40);
    });

    it('puts the row back on pointercancel, and does not start a selection', async () => {
      const m = await mount({ enableRowResize: true });
      const edge = row(m, 1).querySelector<HTMLElement>('.cg-row-resize')!;
      pointer(edge, 'pointerdown', 5, 100);
      pointer(edge, 'mousedown', 5, 100);
      pointer(edge, 'pointermove', 5, 150);
      pointer(edge, 'pointercancel', 5, 150);
      expect(row(m, 1).style.height).toBe('30px');
      expect(m.api().engine.getState().activeCell).toBeNull();
      expect(m.api().engine.getRowHeightOverrides().size).toBe(0);
    });

    it('sets the height back on a double click on the edge', async () => {
      const onRowResized = vi.fn();
      const m = await mount({ enableRowResize: true, onRowResized });
      act(() => void m.api().engine.setRowHeight(2, 80));
      const edge = row(m, 1).querySelector<HTMLElement>('.cg-row-resize')!;
      act(() => {
        edge.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      });
      expect(m.api().engine.getRowHeightOverrides().has(2)).toBe(false);
      expect(onRowResized).toHaveBeenCalledWith({ rowId: 2, height: null });
    });
  });

  describe('fill handle', () => {
    it('fills the cells it is dragged over, from a pointer drag', async () => {
      const m = await mount();
      act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } }]));
      const handle = m.container.querySelector<HTMLElement>('.cg-fill-handle')!;
      expect(handle.getAttribute('data-cg-part')).toBe('fillHandle');
      const taken = pointer(handle, 'pointerdown', 150, 60);
      expect(taken.defaultPrevented).toBe(true);
      const body = m.container.querySelector<HTMLElement>('.cg-viewport')!;
      const y = m.api().engine.getVirtualizer().getRowOffset(4) + 10 + (m.container.querySelector<HTMLElement>('.cg-header')?.offsetHeight ?? 0);
      pointer(body, 'pointermove', 150, y);
      expect(m.api().engine.getState().selectionRanges[0].end.rowIndex).toBe(4);
      pointer(body, 'pointerup', 150, y);
      await act(async () => {
        await Promise.resolve();
      });
      expect([2, 3, 4].map((r) => cellText(m, r, 1))).toEqual(['30', '40', '50']);
    });

    it('does not start a second drag from the mouse event that follows the pointer', async () => {
      const m = await mount();
      act(() => m.api().engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 0, colIndex: 1 } }]));
      const handle = m.container.querySelector<HTMLElement>('.cg-fill-handle')!;
      pointer(handle, 'pointerdown', 150, 20);
      pointer(handle, 'mousedown', 150, 20);
      pointer(m.container.querySelector('.cg-viewport')!, 'pointerup', 150, 20);
      // A legacy fill left running would fill on the mouse release. This one did not start.
      pointer(cell(m, 3, 1), 'mouseover', 150, 100);
      pointer(cell(m, 3, 1), 'mouseup', 150, 100);
      expect(m.api().engine.getState().selectionRanges).toHaveLength(1);
      expect(m.api().engine.getState().selectionRanges[0].end.rowIndex).toBe(0);
    });
  });

  describe('range drag', () => {
    it('follows the pointer from the pressed cell, and leaves the press to the grid', async () => {
      const m = await mount();
      const down = pointer(cell(m, 1, 0), 'pointerdown', 20, 50);
      expect(down.defaultPrevented).toBe(false);
      pointer(cell(m, 1, 0), 'mousedown', 20, 50);
      expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
      const body = m.container.querySelector<HTMLElement>('.cg-viewport')!;
      const head = m.container.querySelector<HTMLElement>('.cg-header')?.offsetHeight ?? 0;
      pointer(body, 'pointermove', 150, head + 30 * 3 + 5);
      expect(m.api().engine.getState().selectionRanges.at(-1)).toMatchObject({ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 3, colIndex: 1 } });
      pointer(body, 'pointerup', 150, head + 30 * 3 + 5);
      pointer(body, 'pointermove', 20, head + 5);
      expect(m.api().engine.getState().selectionRanges.at(-1)?.end.rowIndex).toBe(3);
    });
  });

  describe('row drag', () => {
    const drag = (type: string, el: Element, dt: Partial<DataTransfer> = {}) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'dataTransfer', { value: { setData: vi.fn(), getData: () => '', effectAllowed: '', dropEffect: '', types: [], ...dt } });
      Object.defineProperty(ev, 'clientY', { value: 0 });
      act(() => {
        el.dispatchEvent(ev);
      });
      return ev;
    };

    it('moves a row dropped on another, from a drag of the handle', async () => {
      const onRowsMoved = vi.fn();
      const m = await mount({ enableRowDrag: true, onRowsMoved });
      const handle = row(m, 0).querySelector<HTMLElement>('.cg-drag-handle')!;
      expect(handle.getAttribute('draggable')).toBe('true');
      drag('dragstart', handle);
      drag('dragover', cell(m, 3, 0));
      drag('drop', cell(m, 3, 0));
      drag('dragend', handle);
      expect(m.api().engine.getState().visibleRows.map((r) => r.id).slice(0, 4)).toEqual([2, 3, 4, 1]);
    });

    it('draws the drop mark on the row under the pointer', async () => {
      const m = await mount({ enableRowDrag: true, rowDragMultiple: true });
      const handle = row(m, 0).querySelector<HTMLElement>('.cg-drag-handle')!;
      drag('dragstart', handle);
      drag('dragover', cell(m, 2, 0));
      expect(row(m, 2).className).toMatch(/cg-row-drop-(before|after)/);
      drag('dragend', handle);
      expect(m.container.querySelector('[class*="cg-row-drop-"]')).toBeNull();
    });
  });

  describe('marks', () => {
    it('draws range highlights and takes them off again', async () => {
      const m = await mount();
      expect(m.container.querySelector('.cg-mark')).toBeNull();
      act(() => m.api().addRangeHighlight({ id: 'a', range: { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } }, color: '#0a0', label: 'Check' }));
      expect(m.container.querySelectorAll('.cg-mark-h')).toHaveLength(4);
      expect(cell(m, 0, 0).querySelector<HTMLElement>('.cg-mark')!.style.getPropertyValue('--cg-mark-color')).toBe('#0a0');
      expect(cell(m, 0, 0).querySelector('.cg-sr-only')?.textContent).toBe('Check');
      act(() => m.api().clearRangeHighlights());
      expect(m.container.querySelector('.cg-mark')).toBeNull();
    });
  });
});
