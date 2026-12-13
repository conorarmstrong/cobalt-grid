import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../index.js';
import { checkCalculatedColumn } from '../components/grid/calculatedColumns.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; price: number; qty: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const rows: Rec[] = [
  { id: 1, price: 10, qty: 3 },
  { id: 2, price: 2.5, qty: 4 },
];
const base = [
  { key: 'price', title: 'Price', dataType: 'number' as const },
  { key: 'qty', title: 'Qty', dataType: 'number' as const },
];

function mount(extra: Record<string, unknown> = {}, columns: object[] = base) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={columns as never} apiRef={apiRef} {...extra} />));
  return { el, api: () => apiRef.current! };
}
const cellsOf = (el: HTMLElement, ci: number) => [...el.querySelectorAll(`.cg-body [data-ci="${ci}"]`)].map((c) => c.textContent);

it('works out a column that has an expression', () => {
  const { el } = mount({}, [...base, { key: 'total', title: 'Total', dataType: 'number', expression: '{price} * {qty}' }]);
  expect(cellsOf(el, 2)).toEqual(['30', '10']);
});

it('reads other columns by title, and shows errors as text', () => {
  const { el } = mount({}, [
    ...base,
    { key: 'a', title: 'A', expression: '{Price} / ({qty} - 3)' },
    { key: 'b', title: 'B', expression: '{nope} + 1' },
  ]);
  expect(cellsOf(el, 2)).toEqual(['#DIV/0!', '2.5']);
  expect(cellsOf(el, 3)).toEqual(['#NAME?', '#NAME?']);
});

it('lets one calculated column read another, and survives a loop', () => {
  const { el } = mount({}, [
    ...base,
    { key: 't', title: 'T', expression: '{price} * {qty}' },
    { key: 'u', title: 'U', expression: '{T} + 1' },
    { key: 'x', title: 'X', expression: '{Y} + 1' },
    { key: 'y', title: 'Y', expression: '{X} + 1' },
  ]);
  expect(cellsOf(el, 3)).toEqual(['31', '11']);
  expect(cellsOf(el, 4)[0]).toBe('#CYCLE!');
});

it('adds class names from cellClassRules, keeping cellClass', () => {
  const { el } = mount({}, [
    base[0],
    {
      ...base[1],
      cellClass: 'own',
      cellClassRules: { low: '{value} < 4', odd: '{price} = 2.5', fn: (v: unknown) => v === 3 },
    },
  ]);
  const cells = [...el.querySelectorAll('.cg-body [data-ci="1"]')] as HTMLElement[];
  expect(cells[0].className).toMatch(/\bown\b/);
  expect(cells[0].className).toMatch(/\blow\b/);
  expect(cells[0].className).toMatch(/\bfn\b/);
  expect(cells[0].className).not.toMatch(/\bodd\b/);
  expect(cells[1].className).not.toMatch(/\blow\b/);
  expect(cells[1].className).toMatch(/\bodd\b/);
});

it('limits editing with editableWhen on top of editable', () => {
  const { el } = mount({}, [
    base[0],
    { ...base[1], editable: true, editableWhen: '{price} > 5' },
    { key: 'price2', title: 'P2', field: 'price', editable: false, editableWhen: 'true' },
  ]);
  const cell = (ri: number, ci: number) => el.querySelector(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"], .cg-body [data-ri="${ri}"][data-ci="${ci}"]`) as HTMLElement;
  const dbl = (c: HTMLElement) => act(() => void c.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  dbl(cell(0, 1));
  expect(el.querySelector('.cg-body input')).not.toBeNull();
  act(() => void el.querySelector('.cg-body input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  dbl(cell(1, 1));
  expect(el.querySelector('.cg-body input')).toBeNull();
  dbl(cell(0, 2));
  expect(el.querySelector('.cg-body input')).toBeNull();
});

it('adds and removes a column through the api, and tells the app', async () => {
  const onChange = vi.fn();
  const { el, api } = mount({ onCalculatedColumnsChange: onChange });
  let res: unknown;
  await act(async () => {
    res = await api().addCalculatedColumn({ key: 'tot', title: 'Total', expression: '{price} * {qty}' });
  });
  expect(res).toEqual({ ok: true });
  expect(cellsOf(el, 2)).toEqual(['30', '10']);
  expect(onChange).toHaveBeenLastCalledWith([{ key: 'tot', title: 'Total', expression: '{price} * {qty}' }]);
  expect(api().getCalculatedColumns()).toHaveLength(1);
  act(() => api().removeCalculatedColumn('tot'));
  expect(el.querySelectorAll('.cg-body [data-ci="2"]').length).toBe(0);
  expect(onChange).toHaveBeenLastCalledWith([]);
});

it('refuses a taken key, a bad expression and a loop', async () => {
  const { api } = mount();
  const add = async (c: { key: string; title: string; expression: string }) => {
    let r: unknown;
    await act(async () => {
      r = await api().addCalculatedColumn(c);
    });
    return r as { ok: boolean; problem?: { code: string } };
  };
  expect((await add({ key: 'price', title: 'P', expression: '1' })).problem?.code).toBe('duplicateKey');
  expect((await add({ key: 'a', title: 'A', expression: '1 +' })).problem?.code).toBe('syntax');
  expect((await add({ key: 'a', title: 'A', expression: '{zip}' })).problem?.code).toBe('unknownColumn');
  expect((await add({ key: 'a', title: ' ', expression: '1' })).problem?.code).toBe('noTitle');
  expect(api().getCalculatedColumns()).toEqual([]);
});

it('starts with defaultCalculatedColumns, and the form adds a column', async () => {
  const { el, api } = mount({
    enableCalculatedColumns: true,
    showToolbar: true,
    defaultCalculatedColumns: [{ key: 'd', title: 'D', expression: '{qty} * 2' }],
  });
  expect(cellsOf(el, 2)).toEqual(['6', '8']);
  expect(api().getCalculatedColumns()).toHaveLength(1);
  const btn = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Add calculated column'))!;
  await act(async () => {
    btn.click();
  });
  const panel = document.querySelector('.cg-calc-panel')!;
  expect(panel).not.toBeNull();
  const [name, expr] = panel.querySelectorAll<HTMLInputElement>('input.cg-input');
  const set = (input: HTMLInputElement, v: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  act(() => set(name, 'Sum'));
  act(() => set(expr, '{price} + {qty}'));
  act(() => panel.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  expect(cellsOf(el, 3)).toEqual(['13', '6.5']);
  // a bad one says why
  act(() => set(panel.querySelectorAll<HTMLInputElement>('input.cg-input')[0], 'Bad'));
  act(() => set(panel.querySelectorAll<HTMLInputElement>('input.cg-input')[1], '{nope}'));
  act(() => panel.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
  expect(document.querySelector('.cg-calc-error')?.textContent).toBe('There is no column called nope.');
});

describe('calculated column checks', () => {
  it('a column read by two routes is not a loop', () => {
    const columns = [{ key: 'price', title: 'Price' }, { key: 'qty', title: 'Qty' }];
    const total = { key: 'total', title: 'Total', expression: '{price} * {qty}' };
    expect(checkCalculatedColumn({ key: 'margin', title: 'Margin', expression: '{total} - {price}' }, columns, [total])).toBeNull();
  });
});
