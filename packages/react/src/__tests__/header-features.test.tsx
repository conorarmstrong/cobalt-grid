import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '../index.js';
import { columnsPart } from '../components/lazyParts.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; code: string; amount: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const rows: Rec[] = [
  { id: 1, code: 'O', amount: 10 },
  { id: 2, code: 'C', amount: 20 },
  { id: 3, code: 'O', amount: 5 },
];

async function mount(columns: CobaltGridColumn<Rec>[], extra: Record<string, unknown> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  let api: CobaltGridApi<Rec> | null = null;
  const render = (more: Record<string, unknown> = {}) =>
    act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={columns} onGridReady={(a: CobaltGridApi<Rec>) => {
        api = a;
      }} {...extra} {...more} />));
  render();
  await act(async () => {
    await columnsPart.load();
  });
  return { el, api: () => api as CobaltGridApi<Rec>, root, render };
}
const header = (el: HTMLElement, key: string) => el.querySelector<HTMLElement>(`.cg-header-cell[data-col-key="${key}"]`)!;

it('renames a column by double click and reports it', async () => {
  const onColumnRenamed = vi.fn();
  const { el, api } = await mount([{ key: 'code', title: 'Code', renameable: true }, { key: 'amount', title: 'Amount' }], { onColumnRenamed });
  act(() => {
    header(el, 'amount').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  expect(el.querySelector('.cg-header-rename')).toBeNull();
  act(() => {
    header(el, 'code').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  await act(async () => {});
  const input = el.querySelector<HTMLInputElement>('.cg-header-rename')!;
  expect(input.value).toBe('Code');
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, 'Status');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(el.querySelector('.cg-header-rename')).toBeNull();
  expect(header(el, 'code').textContent).toContain('Status');
  expect(api().engine.serializeState().columnTitles).toEqual({ code: 'Status' });
  expect(onColumnRenamed).toHaveBeenCalledWith({ colKey: 'code', title: 'Status', previousTitle: 'Code' });
});

it('leaves the title when the rename is cancelled', async () => {
  const { el } = await mount([{ key: 'code', title: 'Code', renameable: true }]);
  act(() => {
    header(el, 'code').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  await act(async () => {});
  const input = el.querySelector<HTMLInputElement>('.cg-header-rename')!;
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  expect(el.querySelector('.cg-header-rename')).toBeNull();
  expect(header(el, 'code').textContent).toContain('Code');
});

it('works out header text, class, style and tooltip from functions', async () => {
  const { el } = await mount(
    [
      {
        key: 'code',
        title: 'Code',
        headerValueGetter: ({ context }) => `Code (${String(context)})`,
        headerClass: ({ context }) => `hc-${String(context)}`,
        headerStyle: () => ({ color: 'rgb(255, 0, 0)' }),
        headerTooltip: ({ column }) => `tip ${column.key}`,
      },
    ],
    { context: 'x' }
  );
  const h = header(el, 'code');
  expect(h.textContent).toContain('Code (x)');
  expect(h.classList.contains('hc-x')).toBe(true);
  expect(h.style.color).toBe('rgb(255, 0, 0)');
  expect(h.getAttribute('title')).toBe('tip code');
});

it('shows a custom header tooltip', async () => {
  vi.useFakeTimers();
  try {
    const { el } = await mount([{ key: 'code', title: 'Code', headerTooltipRenderer: ({ text }) => <b className="mine">{`custom ${text}`}</b> }], { tooltips: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    act(() => {
      header(el, 'code').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(document.querySelector('.cg-tooltip .mine')?.textContent).toBe('custom Code');
  } finally {
    vi.useRealTimers();
  }
});

it('shows a value under the title that follows the filters', async () => {
  const { el, api } = await mount([
    { key: 'code', title: 'Code' },
    { key: 'amount', title: 'Amount', dataType: 'number', headerSummary: { aggFunc: 'sum', label: 'Sum' } },
  ]);
  expect(header(el, 'amount').querySelector('.cg-header-summary')?.textContent).toBe('Sum 35');
  expect(header(el, 'code').querySelector('.cg-header-summary')).toBeNull();
  act(() => api().engine.setColumnFilter({ colKey: 'code', operator: 'equals', value: 'O' }, 'code'));
  expect(header(el, 'amount').querySelector('.cg-header-summary')?.textContent).toBe('Sum 15');
});

it('shows labels for codes in cells', async () => {
  const { el } = await mount([{ key: 'code', title: 'Code', valueLabels: { O: 'Open', C: 'Closed' } }]);
  const text = Array.from(el.querySelectorAll('.cg-cell-text')).map((n) => n.textContent);
  expect(text).toEqual(['Open', 'Closed', 'Open']);
});

it('undoes a column move and hide when undoColumnChanges is on, and not when off', async () => {
  const cols: CobaltGridColumn<Rec>[] = [
    { key: 'code', title: 'Code' },
    { key: 'amount', title: 'Amount' },
  ];
  const on = await mount(cols, { undoColumnChanges: true });
  await act(async () => {});
  act(() => on.api().engine.moveColumn('code', 'amount', 'after'));
  expect(on.api().engine.getState().columnOrder).toEqual(['amount', 'code']);
  act(() => {
    on.api().engine.undo();
  });
  expect(on.api().engine.getState().columnOrder).toEqual(['code', 'amount']);
  const off = await mount(cols);
  act(() => off.api().engine.moveColumn('code', 'amount', 'after'));
  expect(off.api().engine.canUndo()).toBe(false);
});

it('calls onColumnDragOutside when a header is dropped outside the grid', async () => {
  const onColumnDragOutside = vi.fn();
  const columnDragImage = vi.fn(() => 'Moving');
  const { el } = await mount([{ key: 'code', title: 'Code' }, { key: 'amount', title: 'Amount' }], { onColumnDragOutside, columnDragImage });
  const h = header(el, 'code');
  const dt = { dropEffect: 'none', effectAllowed: 'move', setData: vi.fn(), setDragImage: vi.fn() };
  const fire = (type: string, init: Record<string, unknown> = {}, target: Element = h) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    Object.assign(e, { dataTransfer: dt, clientX: 5000, clientY: 5000, ...init });
    act(() => {
      target.dispatchEvent(e);
    });
  };
  fire('dragstart');
  expect(columnDragImage).toHaveBeenCalled();
  expect(dt.setDragImage).toHaveBeenCalled();
  fire('dragend');
  expect(onColumnDragOutside).toHaveBeenCalledWith({ colKey: 'code', clientX: 5000, clientY: 5000 });
});

it('offers Rename in the column menu of a renameable column only', async () => {
  const { el } = await mount([{ key: 'code', title: 'Code', renameable: true }, { key: 'amount', title: 'Amount' }]);
  const open = async (key: string) => {
    act(() => {
      header(el, key).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  };
  await open('amount');
  expect(document.body.textContent).not.toContain('Rename column');
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  await open('code');
  const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((n) => n.textContent === 'Rename column');
  expect(item).toBeDefined();
  act(() => item!.click());
  await act(async () => {});
  expect(el.querySelector('.cg-header-rename')).not.toBeNull();
});

it('a double click that renames a column leaves the sort as it was', async () => {
  const { el, api } = await mount([{ key: 'code', title: 'Code', renameable: true }, { key: 'amount', title: 'Amount' }]);
  act(() => api().engine.setSortModel([{ colKey: 'amount', direction: 'desc' }]));
  const h = header(el, 'code');
  act(() => {
    h.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    h.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  expect(api().engine.getState().sortModel).toEqual([{ colKey: 'amount', direction: 'desc' }]);
  expect(el.querySelector('.cg-header-rename')).not.toBeNull();
});

it('a double click on an unsorted renameable column leaves it unsorted', async () => {
  const { el, api } = await mount([{ key: 'code', title: 'Code', renameable: true }]);
  const h = header(el, 'code');
  act(() => {
    h.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    h.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    h.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  });
  expect(api().engine.getState().sortModel).toEqual([]);
});

it('reports a rename from setColumnTitle but not a new title in the columns prop', async () => {
  const onColumnRenamed = vi.fn();
  const { api, render } = await mount([{ key: 'code', title: 'Code' }], { onColumnRenamed });
  act(() => api().engine.setColumnTitle('code', 'Status'));
  expect(onColumnRenamed).toHaveBeenCalledTimes(1);
  expect(onColumnRenamed).toHaveBeenCalledWith({ colKey: 'code', title: 'Status', previousTitle: 'Code' });
  onColumnRenamed.mockClear();
  const fresh: CobaltGridColumn<Rec>[] = [{ key: 'code', title: 'Other' }];
  render({ columns: fresh });
  expect(onColumnRenamed).not.toHaveBeenCalled();
});
