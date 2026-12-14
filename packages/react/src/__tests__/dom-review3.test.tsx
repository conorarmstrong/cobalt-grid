import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { fillPart, touchPart } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom refuses the `view: window` the grid gives its synthetic mouse events, because the test global is not its Window
  const Real = globalThis.MouseEvent;
  globalThis.MouseEvent = class extends Real {
    constructor(type: string, init: MouseEventInit = {}) {
      super(type, { ...init, view: null });
    }
  } as typeof MouseEvent;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  vi.useRealTimers();
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  delete (document as unknown as { elementsFromPoint?: unknown }).elementsFromPoint;
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
  { key: 'team', title: 'Team', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i, team: 't' }));

async function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(<CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />)
  );
  live.push({ root, container });
  await act(async () => {
    await touchPart.load();
  });
  const vp = container.querySelector('.cg-viewport') as HTMLElement;
  const rect = (left: number, top: number, width: number, height: number): DOMRect =>
    ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;
  vp.getBoundingClientRect = () => rect(0, 0, 400, 300);
  (container.querySelector('.cg-root') as HTMLElement).getBoundingClientRect = () => rect(0, 0, 400, 340);
  return { api: () => api as CobaltGridApi<Rec>, container, vp, rect };
}

function pointer(target: EventTarget, type: string, x: number, y: number) {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: x, clientY: y, button: 0, buttons: 1 });
  act(() => void target.dispatchEvent(e));
}

const cellOf = (c: HTMLElement, ri: number, ci = 0) => c.querySelector<HTMLElement>(`.cg-body .cg-row[data-ri="${ri}"] [data-ci="${ci}"]`)!;


/** jsdom events are never trusted and cannot be made so, so the grid's document listeners see them as if they were */
function trustDocumentListeners() {
  const real = document.addEventListener.bind(document);
  const spy = vi.spyOn(document, 'addEventListener').mockImplementation(((type: string, fn: EventListener, opts?: unknown) => {
    const wrapped =
      type === 'mousedown' || type === 'mouseup' || type === 'click'
        ? (e: Event) =>
            fn(
              new Proxy(e, {
                get: (t, k) => {
                  if (k === 'isTrusted') return true;
                  const v = Reflect.get(t, k) as unknown;
                  return typeof v === 'function' ? v.bind(t) : v;
                },
              })
            )
        : fn;
    real(type, wrapped as EventListener, opts as boolean);
  }) as typeof document.addEventListener);
  return () => spy.mockRestore();
}

describe('a tap on a header', () => {
  it('lets the click the browser sends after it through, and a tap straight after it', async () => {
    const restore = trustDocumentListeners();
    const g = await mount();
    const head = g.container.querySelector<HTMLElement>('.cg-header-cell[data-col-key="qty"]')!;
    head.getBoundingClientRect = () => g.rect(120, 0, 100, 30);
    const onClick = vi.fn();
    head.addEventListener('click', onClick);
    pointer(head, 'pointerdown', 180, 15);
    pointer(window, 'pointerup', 180, 15);
    act(() => void head.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
    expect(onClick).toHaveBeenCalledTimes(1);
    // A second tap within the half second after is not swallowed either
    const body = cellOf(g.container, 1);
    const onBody = vi.fn();
    body.addEventListener('mousedown', onBody);
    pointer(body, 'pointerdown', 50, 45);
    act(() => void body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })));
    expect(onBody).toHaveBeenCalledTimes(1);
    restore();
  });
});

describe('a touch fill', () => {
  async function startFill(finish: 'pointerup' | 'pointercancel') {
    const g = await mount({ enableFillHandle: true, columns: COLUMNS.map((c) => ({ ...c, editable: true })), rows: ROWS.map((r, i) => ({ ...r, team: 'abcdef'[i] })) });
    await act(async () => {
      await fillPart.load();
    });
    act(() => g.api().engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 2 }, end: { rowIndex: 1, colIndex: 2 } }]));
    act(() => g.api().engine.setActiveCell({ rowIndex: 1, colIndex: 2 }));
    const handle = g.container.querySelector<HTMLElement>('[data-fill]')!;
    expect(handle).not.toBeNull();
    const below = cellOf(g.container, 3, 2);
    (document as unknown as { elementsFromPoint: () => Element[] }).elementsFromPoint = () => [below];
    below.getBoundingClientRect = () => g.rect(220, 90, 100, 30);
    pointer(handle, 'pointerdown', 270, 55);
    pointer(window, 'pointermove', 270, 80);
    pointer(window, 'pointermove', 270, 105);
    expect(g.api().state.selectionRanges.at(-1)?.end.rowIndex).toBe(3);
    pointer(window, finish, 270, 105);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    return g;
  }

  it('fills when the finger lifts', async () => {
    const g = await startFill('pointerup');
    expect(g.api().state.visibleRows[3]!.data.team).toBe('b');
  });

  it('does not fill when the touch is cancelled, and puts the selection back', async () => {
    const g = await startFill('pointercancel');
    expect(g.api().state.visibleRows[3]!.data.team).toBe('d');
    const last = g.api().state.selectionRanges.at(-1)!;
    expect([last.start.rowIndex, last.end.rowIndex]).toEqual([1, 1]);
  });
});
