import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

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
  vi.restoreAllMocks();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, editable: (row) => row.data.id !== 3, headerCheckAll: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, copyButton: true },
];

const rows = (): Rec[] =>
  ['Alice', 'Bob', 'Carol', 'Dan'].map((name, i) => ({ id: i + 1, name, done: i === 0, qty: (i + 1) * 1000 }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const typeInto = (input: HTMLInputElement, value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const done = (m: ReturnType<typeof mount>) => m.api().engine.getState().processedRows.map((r) => (r.data as Rec).done);

describe('clear buttons', () => {
  it('empties the quick search', () => {
    const m = mount();
    const input = m.container.querySelector('.cg-search-input') as HTMLInputElement;
    expect(m.container.querySelector('.cg-search .cg-clear-btn')).toBeNull();
    typeInto(input, 'bo');
    expect(m.api().engine.getState().quickSearch).toBe('bo');
    const btn = m.container.querySelector('.cg-search .cg-clear-btn') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Clear text');
    click(btn);
    expect(m.api().engine.getState().quickSearch).toBe('');
    expect(input.value).toBe('');
    expect(m.container.querySelector('.cg-search .cg-clear-btn')).toBeNull();
  });

  it('empties a floating filter and removes the filter', () => {
    const m = mount({ showFloatingFilters: true });
    const input = m.container.querySelector('.cg-floating-filter-input') as HTMLInputElement;
    typeInto(input, 'ali');
    expect(m.api().engine.getState().filters).toHaveLength(1);
    click(m.container.querySelector('.cg-floating-filter-cell .cg-clear-btn')!);
    expect(m.api().engine.getState().filters).toHaveLength(0);
    expect(input.value).toBe('');
  });

  it('uses localeText for the name', () => {
    const m = mount({ localeText: { clearInput: 'Vider' } });
    typeInto(m.container.querySelector('.cg-search-input') as HTMLInputElement, 'x');
    expect(m.container.querySelector('.cg-search .cg-clear-btn')!.getAttribute('aria-label')).toBe('Vider');
  });
});

describe('check-all box', () => {
  const box = (m: ReturnType<typeof mount>) => m.container.querySelector('.cg-header-check') as HTMLInputElement;

  it('shows mixed, then checks every editable filtered row in one undo step', () => {
    const onBefore = vi.fn();
    const m = mount({ onBeforeCellChange: onBefore });
    expect(box(m).getAttribute('aria-checked')).toBe('mixed');
    click(box(m));
    // Carol (id 3) is read-only and stays unchecked
    expect(done(m)).toEqual([true, true, false, true]);
    expect(onBefore).toHaveBeenCalledTimes(2);
    expect(onBefore.mock.calls[0][0].source).toBe('toggle');
    expect(box(m).getAttribute('aria-checked')).toBe('true');
    click(box(m));
    expect(done(m)).toEqual([false, false, false, false]);
    act(() => m.api().undo?.());
    expect(done(m)).toEqual([true, true, false, true]);
  });

  it('leaves out rows a filter hides and rows onBeforeCellChange refuses', () => {
    const m = mount({ onBeforeCellChange: ({ row }) => (row.id === 2 ? false : undefined) });
    act(() => m.api().engine.setQuickSearch('an'));
    click(box(m));
    expect(m.api().engine.getRowById(4)!.data.done).toBe(true);
    expect(m.api().engine.getRowById(2)!.data.done).toBe(false);
    expect(m.api().engine.getRowById(3)!.data.done).toBe(false);
  });

  it('asks onBeforeAction first and stops when it says no', () => {
    const onBeforeAction = vi.fn(() => false);
    const m = mount({ onBeforeAction });
    click(box(m));
    expect(onBeforeAction).toHaveBeenCalledWith({ action: 'checkAll', colKey: 'done', checked: true });
    expect(done(m)).toEqual([true, false, false, false]);
  });

  it('holds its edits with holdEdits', () => {
    const m = mount({ holdEdits: true });
    click(box(m));
    expect(m.api().getHeldEdits()).toHaveLength(2);
  });

  it('sends one request with onCellEditRequest and leaves the data alone', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    click(box(m));
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onCellEditRequest.mock.calls[0][0].changes).toHaveLength(2);
    expect(done(m)).toEqual([true, false, false, false]);
  });

  it('is absent without the option', () => {
    const m = mount({ columns: COLUMNS.map((c) => ({ ...c, headerCheckAll: false })) });
    expect(box(m)).toBeNull();
  });
});

describe('column highlight', () => {
  it('marks one column in the DOM and clears it on leave', () => {
    const m = mount({ highlightHoveredColumn: true });
    const cell = m.container.querySelector('.cg-body [data-ri="1"] [data-ci="2"]')!;
    act(() => void cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    const marked = Array.from(m.container.querySelectorAll('.cg-col-hover'));
    expect(marked.length).toBeGreaterThan(4);
    expect(marked.every((el) => el.getAttribute('aria-colindex') === '3')).toBe(true);
    expect(marked.some((el) => el.classList.contains('cg-header-cell'))).toBe(true);
    act(() => void m.container.firstElementChild!.dispatchEvent(new MouseEvent('mouseleave')));
    expect(m.container.querySelectorAll('.cg-col-hover')).toHaveLength(0);
  });

  it('does nothing by default', () => {
    const m = mount();
    act(() => void m.container.querySelector('.cg-body [data-ci="2"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    expect(m.container.querySelectorAll('.cg-col-hover')).toHaveLength(0);
  });
});

describe('copy button', () => {
  it('writes the cell through the copy path', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const m = mount({ processCopyValue: ({ value }) => (typeof value === 'number' ? value + 1 : value) });
    const btn = m.container.querySelector('.cg-body [data-ri="1"] .cg-copy-btn') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Copy cell: Qty');
    await act(async () => void btn.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(writeText).toHaveBeenCalledWith('2001');
  });

  it('is not drawn on a button column', () => {
    const m = mount({
      columns: [...COLUMNS, { key: 'go', title: 'Go', dataType: 'button', copyButton: true } as CobaltGridColumn<Rec>],
    });
    expect(m.container.querySelector('.cg-body [data-ci="3"] .cg-copy-btn')).toBeNull();
  });

  it('respects onBeforeCopy and is absent on other columns', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const m = mount({ onBeforeCopy: () => false });
    await act(async () => void (m.container.querySelector('.cg-copy-btn') as HTMLElement).click());
    expect(writeText).not.toHaveBeenCalled();
    expect(m.container.querySelector('.cg-body [data-ci="0"] .cg-copy-btn')).toBeNull();
  });
});
