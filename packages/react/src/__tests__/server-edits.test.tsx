import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; a: string };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() =>
    root.render(<CobaltGrid<Rec> columns={[{ key: 'a', title: 'A', editable: true }]} apiRef={apiRef} {...props} />)
  );
  return { el, api: apiRef };
}

const source = (extra: object = {}) => ({
  getRows: async () => ({ rows: [{ id: 1, a: 'x' }, { id: 2, a: 'y' }], totalRows: 2 }),
  ...extra,
});

it('a paste into a server-side grid goes to updateRows, shows pending, and undoes', async () => {
  let release!: () => void;
  const updateRows = vi.fn(() => new Promise<void>((r) => (release = r)));
  const changes: unknown[] = [];
  const { el, api } = mount({ serverSide: source({ updateRows }), onCellValueChanged: (c) => changes.push(c) });
  await wait();
  act(() => void api.current!.pasteTSVAt(0, 0, 'new'));
  expect(updateRows).toHaveBeenCalledTimes(1);
  expect(changes).toHaveLength(1);
  expect(el.querySelector('.cg-cell-pending')?.textContent).toContain('new');
  await act(async () => release());
  expect(el.querySelector('.cg-cell-pending')).toBeNull();
  expect(api.current!.canUndo).toBe(true);
  act(() => api.current!.undo());
  expect(updateRows).toHaveBeenCalledTimes(2);
  expect(updateRows.mock.calls[1][0][0].changes).toEqual({ a: 'x' });
});

it('shows a refused edit rolled back with its reason', async () => {
  const updateRows = async () => ({ rejected: [{ id: 1, colKey: 'a', message: 'Read only' }] });
  const { el, api } = mount({ serverSide: source({ updateRows }) });
  await wait();
  act(() => void api.current!.pasteTSVAt(0, 0, 'new'));
  await wait();
  expect(el.querySelector('.cg-cell-rejected')?.textContent).toContain('x');
  expect(el.querySelector('.cg-cell-rejected')?.getAttribute('title')).toBe('Read only');
});

it('a server-side grid without updateRows stays read-only', async () => {
  const changes: unknown[] = [];
  const { api } = mount({ serverSide: source(), onCellValueChanged: (c) => changes.push(c) });
  await wait();
  act(() => void api.current!.pasteTSVAt(0, 0, 'new'));
  expect(changes).toEqual([]);
});

it('shows n+ and sets aria-rowcount to -1 while the total is unknown', async () => {
  const { el } = mount({
    serverSide: { blockSize: 2, getRows: async (r: { startRow: number }) => ({ rows: [{ id: r.startRow, a: 'x' }, { id: r.startRow + 1, a: 'y' }], hasMore: true }) },
  });
  await wait();
  expect(el.querySelector('.cg-status-bar strong')?.textContent).toBe('2+');
  expect(el.querySelector('[role="grid"]')?.getAttribute('aria-rowcount')).toBe('-1');
});

function menuLabels(): string[] {
  return Array.from(document.querySelectorAll('.cg-popover [role="menuitem"]')).map((b) => b.textContent ?? '');
}

it('offers insert and delete row only when the data source can', async () => {
  const open = (el: HTMLElement) => {
    const c = el.querySelector('.cg-body [data-ci]') as HTMLElement;
    act(() => {
      c.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 2 }));
      c.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
    });
  };
  const a = mount({ serverSide: source() });
  await wait();
  open(a.el);
  expect(menuLabels().some((l) => l.includes('Delete'))).toBe(false);
  act(() => live.shift()!.unmount());
  document.body.innerHTML = '';
  const addRows = vi.fn(async () => undefined);
  const removeRows = vi.fn(async () => undefined);
  const b = mount({ serverSide: source({ addRows, removeRows }) });
  await wait();
  open(b.el);
  const labels = menuLabels();
  expect(labels.some((l) => l.includes('Delete'))).toBe(true);
  expect(labels.some((l) => l.includes('Insert'))).toBe(true);
  const del = Array.from(document.querySelectorAll<HTMLElement>('.cg-popover [role="menuitem"]')).find((x) => x.textContent?.includes('Delete'))!;
  act(() => del.click());
  expect(removeRows).toHaveBeenCalledWith([1]);
});
