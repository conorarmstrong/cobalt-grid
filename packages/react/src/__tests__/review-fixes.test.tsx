import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { recordFormPart } from '../components/grid/useRecordForm.js';
import { heldBarPart } from '../components/grid/heldBarPart.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(async () => {
  await heldBarPart.preload();
  await recordFormPart.preload();
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true, min: 0, max: 50 },
];
const makeRows = (): Rec[] => [
  { id: 1, name: 'Alice', qty: 10 },
  { id: 2, name: 'Bob', qty: 20 },
  { id: 3, name: 'Carol', qty: 30 },
];

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        onGridReady={(a) => {
          api = a;
        }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return {
    container,
    get api() {
      return api as unknown as CobaltGridApi<Rec>;
    },
  };
}
type M = ReturnType<typeof mount>;
const data = (m: M, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;
const edit = (m: M, id: number, key: string, value: unknown) => act(() => void m.api.commitCellEdit(id, key, value));
const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<E>(sel);
function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const key = (el: Element, k: string, mods: { ctrl?: boolean } = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ctrlKey: mods.ctrl }));
  });
const flush = () => act(async () => void (await Promise.resolve()));

describe('held edits and rows', () => {
  it('drops held edits for removed rows, and clears the failed note when the set changes', async () => {
    const onSaveEdits = vi.fn().mockResolvedValue(false);
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    edit(m, 2, 'name', 'Yan');
    expect(m.api.heldEdits.count).toBe(2);
    act(() => m.api.engine.removeRows([2]));
    expect(m.api.heldEdits.count).toBe(1);
    await act(async () => void (await m.api.saveEdits()));
    expect(m.api.heldEdits).toMatchObject({ count: 1, failed: true });
    edit(m, 3, 'name', 'Xi');
    expect(m.api.heldEdits).toMatchObject({ count: 2, failed: false });
  });

  it('follows a replaced key, and drops cells when the rows are replaced', async () => {
    const rows = makeRows();
    const m = mount({ holdEdits: true, rows });
    edit(m, 1, 'name', 'Zed');
    act(() => void m.api.engine.replaceRowId(1, 100));
    expect(m.api.getHeldEdits()[0].rowId).toBe(100);
    expect(m.api.heldEdits.count).toBe(1);
    act(() => m.api.engine.setRows([{ id: 5, name: 'New', qty: 1 }]));
    await act(async () => void (await m.api.saveEdits()));
    expect(m.api.heldEdits.count).toBe(0);
  });
});

describe('request mode', () => {
  it('sends nothing when the row edit as a whole is refused', () => {
    const onCellEditRequest = vi.fn();
    const columns = [COLUMNS[0], { ...COLUMNS[1], validators: [(v: unknown) => (v === 50 ? 'No' : true)] }];
    const m = mount({ onCellEditRequest, invalidEdits: 'block', columns, editMode: 'row' });
    act(() => void m.api.startEditing(0, 0));
    const inputs = [...m.container.querySelectorAll<HTMLInputElement>('.cg-cell-editor')];
    typeInto(inputs[0], 'Zed');
    typeInto(inputs[1], '99');
    key(inputs[0], 'Enter');
    expect(onCellEditRequest).not.toHaveBeenCalled();
    typeInto(inputs[1], '12');
    key(inputs[0], 'Enter');
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onCellEditRequest.mock.calls[0][0].changes).toHaveLength(2);
  });

  it('reports a new record from the form with source add and adds nothing', async () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    await act(async () => {
      m.api.addRecord({ id: 9 });
      await Promise.resolve();
    });
    typeInto(q<HTMLInputElement>(document.body, '.cg-item-editor [name="name"]')!, 'Newt');
    await act(async () => q<HTMLFormElement>(document.body, '.cg-item-editor form')!.requestSubmit());
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onCellEditRequest.mock.calls[0][0].source).toBe('add');
    expect(onCellEditRequest.mock.calls[0][0].changes[0]).toMatchObject({ oldValue: undefined, newValue: 'Newt' });
    expect(m.api.engine.getRowById(9)).toBeUndefined();
  });
});

describe('checkEdits beyond the cell editor', () => {
  it('checks a formula bar change and a row edit once with all changes', async () => {
    const checkEdits = vi.fn().mockResolvedValue('Taken');
    const m = mount({ checkEdits, editMode: 'row' });
    act(() => void m.api.startEditing(0, 0));
    const inputs = [...m.container.querySelectorAll<HTMLInputElement>('.cg-cell-editor')];
    expect(inputs.length).toBeGreaterThan(1);
    typeInto(inputs[0], 'Zed');
    typeInto(inputs[1], '11');
    key(inputs[0], 'Enter');
    await flush();
    expect(checkEdits).toHaveBeenCalledTimes(1);
    expect(checkEdits.mock.calls[0][0].changes).toHaveLength(2);
    expect(data(m, 1).name).toBe('Alice');
    expect(q(m.container, '.cg-notice-text')?.textContent).toBe('Taken');
  });

  it('checks Ctrl + Enter over a selection', async () => {
    const checkEdits = vi.fn().mockResolvedValue(undefined);
    const m = mount({ checkEdits, fillSelectionOnCtrlEnter: true });
    act(() => {
      m.api.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 0 } }]);
      m.api.startEditing(0, 0);
    });
    const input = q<HTMLInputElement>(m.container, '.cg-cell-editor')!;
    typeInto(input, 'All');
    key(input, 'Enter', { ctrl: true });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(checkEdits).toHaveBeenCalledTimes(1);
    expect(checkEdits.mock.calls[0][0].changes).toHaveLength(3);
    expect([1, 2, 3].map((id) => data(m, id).name)).toEqual(['All', 'All', 'All']);
  });
});

describe('record form', () => {
  const field = (name: string) => q<HTMLInputElement>(document.body, `.cg-item-editor [name="${name}"]`) as HTMLInputElement;
  const submit = () => act(async () => q<HTMLFormElement>(document.body, '.cg-item-editor form')!.requestSubmit());
  const open = (m: M, fn: () => void) =>
    act(async () => {
      fn();
      await Promise.resolve();
    });

  it('does not write when the form closed while the check ran', async () => {
    let finish: (v: void) => void = () => undefined;
    const m = mount({ checkEdits: () => new Promise<void>((r) => (finish = r)) });
    await open(m, () => m.api.editRecord(1));
    typeInto(field('name'), 'Zed');
    await submit();
    key(q(document.body, '.cg-item-editor form')!, 'Escape');
    await act(async () => finish());
    expect(data(m, 1).name).toBe('Alice');
  });

  it('leaves a field changed elsewhere alone when the user did not touch it', async () => {
    const m = mount();
    await open(m, () => m.api.editRecord(1));
    act(() => void m.api.commitCellEdit(1, 'qty', 40));
    typeInto(field('name'), 'Zed');
    await submit();
    expect(data(m, 1)).toMatchObject({ name: 'Zed', qty: 40 });
  });

  it('keeps a number within the column limits', async () => {
    const m = mount();
    await open(m, () => m.api.editRecord(1));
    typeInto(field('qty'), '500');
    await submit();
    expect(data(m, 1).qty).toBe(50);
  });
});

describe('row options', () => {
  it('leaves selection settings of your own engine alone when no prop is given', () => {
    const engine = new GridEngine<Rec>({ rows: makeRows(), columns: COLUMNS, getRowId: (d) => d.id as number });
    const spy = vi.spyOn(engine, 'setSelectionOptions');
    mount({ engine, selectionMode: 'single', rows: undefined });
    expect(spy).toHaveBeenCalled();
    for (const [options] of spy.mock.calls) {
      expect(Object.keys(options)).not.toContain('selectAllScope');
      expect(Object.keys(options)).not.toContain('groupSelectsChildren');
    }
  });
});
