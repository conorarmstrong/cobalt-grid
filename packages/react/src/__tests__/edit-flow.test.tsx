import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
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
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
];
const makeRows = (): Rec[] => [
  { id: 1, name: 'Alice', qty: 10 },
  { id: 2, name: 'Bob', qty: 20 },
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
const data = (m: ReturnType<typeof mount>, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;
const edit = (m: ReturnType<typeof mount>, id: number, key: string, value: unknown) =>
  act(() => void m.api.commitCellEdit(id, key, value));

describe('onCellEditRequest', () => {
  it('reports the change and leaves the data alone', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    edit(m, 1, 'name', 'Zed');
    expect(data(m, 1).name).toBe('Alice');
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    const { changes, source } = onCellEditRequest.mock.calls[0][0];
    expect(source).toBe('edit');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ before: 'Alice', after: 'Zed' });
    expect(changes[0].row.id).toBe(1);
    expect(changes[0].column.key).toBe('name');
    expect(m.api.canUndo).toBe(false);
  });

  it('sends a paste as one request', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    act(() => void m.api.pasteTSVAt(0, 0, 'A\t1\nB\t2'));
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onCellEditRequest.mock.calls[0][0].changes).toHaveLength(4);
    expect(data(m, 2).name).toBe('Bob');
  });

  it('still asks onBeforeCellChange first', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest, onBeforeCellChange: () => false });
    edit(m, 1, 'name', 'Zed');
    expect(onCellEditRequest).not.toHaveBeenCalled();
  });
});

describe('holdEdits', () => {
  it('keeps edits as one undo step each, and marks the cells', () => {
    const m = mount({ holdEdits: true });
    edit(m, 1, 'name', 'Zed');
    expect(data(m, 1).name).toBe('Zed');
    expect(m.api.heldEdits.count).toBe(1);
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(1);
    const [h] = m.api.getHeldEdits();
    expect(h).toMatchObject({ rowId: 1, colKey: 'name', before: 'Alice', after: 'Zed' });
    edit(m, 1, 'name', 'Yan');
    expect(m.api.getHeldEdits()[0]).toMatchObject({ before: 'Alice', after: 'Yan' });
  });

  it('drops the mark when an edit goes back to the old value, or is undone', () => {
    const m = mount({ holdEdits: true });
    edit(m, 1, 'name', 'Zed');
    edit(m, 1, 'name', 'Alice');
    expect(m.api.heldEdits.count).toBe(0);
    edit(m, 2, 'qty', 5);
    expect(m.api.heldEdits.count).toBe(1);
    act(() => m.api.undo());
    expect(m.api.heldEdits.count).toBe(0);
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(0);
  });

  it('reverts every held cell as one undo step', () => {
    const onCellValueChanged = vi.fn();
    const m = mount({ holdEdits: true, onCellValueChanged });
    edit(m, 1, 'name', 'Zed');
    edit(m, 2, 'qty', 5);
    act(() => m.api.revertEdits());
    expect(onCellValueChanged).toHaveBeenLastCalledWith(expect.any(Array), 'revert');
    expect(data(m, 1).name).toBe('Alice');
    expect(data(m, 2).qty).toBe(20);
    expect(m.api.heldEdits.count).toBe(0);
    act(() => m.api.undo());
    expect(data(m, 1).name).toBe('Zed');
    expect(data(m, 2).qty).toBe(5);
    expect(m.api.heldEdits.count).toBe(2);
  });

  it('revert goes through onBeforeCellChange', () => {
    const m = mount({ holdEdits: true, onBeforeCellChange: ({ source }) => (source === 'revert' ? false : undefined) });
    edit(m, 1, 'name', 'Zed');
    act(() => m.api.revertEdits());
    expect(data(m, 1).name).toBe('Zed');
    expect(m.api.heldEdits.count).toBe(1);
  });

  it('saves, and clears the marks', async () => {
    const onSaveEdits = vi.fn().mockResolvedValue(undefined);
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    let ok = false;
    await act(async () => {
      ok = await m.api.saveEdits();
    });
    expect(ok).toBe(true);
    expect(onSaveEdits.mock.calls[0][0].changes).toHaveLength(1);
    expect(m.api.heldEdits.count).toBe(0);
    expect(data(m, 1).name).toBe('Zed');
  });

  it('keeps the edits held when a save fails, and again when it throws', async () => {
    const onSaveEdits = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(false);
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    for (let i = 0; i < 2; i++) {
      let ok = true;
      await act(async () => {
        ok = await m.api.saveEdits();
      });
      expect(ok).toBe(false);
      expect(m.api.heldEdits).toMatchObject({ count: 1, failed: true, saving: false });
    }
  });

  it('shows the unsaved bar with working buttons', async () => {
    const onSaveEdits = vi.fn();
    const m = mount({ holdEdits: true, onSaveEdits });
    edit(m, 1, 'name', 'Zed');
    await act(async () => {
      await Promise.resolve();
    });
    const bar = m.container.querySelector('.cg-held-bar') as HTMLElement;
    expect(bar).not.toBeNull();
    expect(bar.textContent).toContain('1');
    const buttons = bar.querySelectorAll('button');
    await act(async () => {
      buttons[0].click();
    });
    expect(onSaveEdits).toHaveBeenCalledTimes(1);
    expect(m.container.querySelector('.cg-held-bar')).toBeNull();
  });
});

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<E>(sel);
function typeInto(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function openEditor(m: ReturnType<typeof mount>, ri: number, ci: number) {
  act(() => m.api.startEditing(ri, ci));
  return q<HTMLInputElement>(m.container, '.cg-cell-editor') as HTMLInputElement;
}
const enter = (el: Element) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });

describe('checkEdits', () => {
  it('holds the editor open while the check runs, then writes', async () => {
    let finish: (v: string | void) => void = () => undefined;
    const checkEdits = vi.fn(() => new Promise<string | void>((r) => (finish = r)));
    const m = mount({ checkEdits });
    const input = openEditor(m, 0, 0);
    typeInto(input, 'Zed');
    enter(input);
    expect(checkEdits).toHaveBeenCalledTimes(1);
    expect(checkEdits.mock.calls[0][0]).toMatchObject({ source: 'edit', changes: [{ before: 'Alice', after: 'Zed' }] });
    expect(data(m, 1).name).toBe('Alice');
    expect(q(m.container, '.cg-cell-editor')).not.toBeNull();
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(1);
    // A second commit while waiting does not ask again
    enter(input);
    expect(checkEdits).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(data(m, 1).name).toBe('Zed');
    expect(q(m.container, '.cg-cell-editor')).toBeNull();
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(0);
  });

  it('keeps the editor open with the message when the check refuses', async () => {
    const m = mount({ checkEdits: async () => 'Taken' });
    const input = openEditor(m, 0, 0);
    typeInto(input, 'Zed');
    enter(input);
    await act(async () => undefined);
    expect(data(m, 1).name).toBe('Alice');
    expect(q(m.container, '.cg-cell-editor')).not.toBeNull();
    expect(q(m.container, '.cg-notice-text')?.textContent).toBe('Taken');
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(0);
  });

  it('refuses with a general message when the check throws', async () => {
    const m = mount({
      checkEdits: async () => {
        throw new Error('Offline');
      },
    });
    const input = openEditor(m, 0, 0);
    typeInto(input, 'Zed');
    enter(input);
    await act(async () => undefined);
    expect(q(m.container, '.cg-notice-text')?.textContent).toBe('Offline');
  });

  it('drops the answer when the edit was cancelled meanwhile', async () => {
    let finish: (v: string | void) => void = () => undefined;
    const m = mount({ checkEdits: () => new Promise<string | void>((r) => (finish = r)) });
    const input = openEditor(m, 0, 0);
    typeInto(input, 'Zed');
    enter(input);
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await act(async () => finish());
    expect(data(m, 1).name).toBe('Alice');
    expect(m.container.querySelectorAll('.cg-cell-pending')).toHaveLength(0);
  });

  it('skips the check when the value did not change', () => {
    const checkEdits = vi.fn();
    const m = mount({ checkEdits });
    const input = openEditor(m, 0, 0);
    enter(input);
    expect(checkEdits).not.toHaveBeenCalled();
  });
});

describe('record form', () => {
  const dialog = (m: ReturnType<typeof mount>) => q<HTMLFormElement>(m.container.ownerDocument.body, '.cg-item-editor form');
  const field = (name: string) => q<HTMLInputElement>(document.body, `.cg-item-editor [name="${name}"]`) as HTMLInputElement;
  const submit = async () =>
    act(async () => {
      q<HTMLFormElement>(document.body, ".cg-item-editor form")!.requestSubmit();
    });
  const open = async (m: ReturnType<typeof mount>, fn: () => void) => {
    await act(async () => {
      fn();
      await Promise.resolve();
    });
  };

  it('edits a record as one undo step', async () => {
    const onCellValueChanged = vi.fn();
    const m = mount({ onCellValueChanged });
    await open(m, () => m.api.editRecord(1));
    expect(dialog(m)).not.toBeNull();
    expect(field('name').value).toBe('Alice');
    typeInto(field('name'), 'Zed');
    typeInto(field('qty'), '11');
    await submit();
    expect(data(m, 1)).toMatchObject({ name: 'Zed', qty: 11 });
    expect(dialog(m)).toBeNull();
    expect(onCellValueChanged).toHaveBeenCalledTimes(1);
    act(() => m.api.undo());
    expect(data(m, 1)).toMatchObject({ name: 'Alice', qty: 10 });
  });

  it('blocks an invalid entry and keeps the form open', async () => {
    const columns: CobaltGridColumn<Rec>[] = [
      { key: 'name', title: 'Name', width: 120, editable: true, validators: [(v) => (v === 'bad' ? 'Nope' : true)] },
    ];
    const m = mount({ columns });
    await open(m, () => m.api.editRecord(1));
    typeInto(field('name'), 'bad');
    await submit();
    expect(data(m, 1).name).toBe('Alice');
    expect(q(document.body, '.cg-item-editor [role="alert"]')?.textContent).toContain('Nope');
  });

  it('waits for checkEdits and shows its message', async () => {
    const checkEdits = vi.fn().mockResolvedValueOnce('Taken').mockResolvedValueOnce(undefined);
    const m = mount({ checkEdits });
    await open(m, () => m.api.editRecord(1));
    typeInto(field('name'), 'Zed');
    await submit();
    expect(checkEdits.mock.calls[0][0].source).toBe('record');
    expect(q(document.body, '.cg-item-editor [role="alert"]')?.textContent).toBe('Taken');
    expect(data(m, 1).name).toBe('Alice');
    await submit();
    expect(data(m, 1).name).toBe('Zed');
    expect(dialog(m)).toBeNull();
  });

  it('adds a record as one undo step, after the check', async () => {
    const checkEdits = vi.fn().mockResolvedValue(undefined);
    const m = mount({ checkEdits });
    await open(m, () => m.api.addRecord({ id: 9 }));
    typeInto(field('name'), 'Newt');
    typeInto(field('qty'), '4');
    await submit();
    expect(checkEdits.mock.calls[0][0].source).toBe('add');
    expect(data(m, 9)).toMatchObject({ name: 'Newt', qty: 4 });
    act(() => m.api.undo());
    expect(m.api.engine.getRowById(9)).toBeUndefined();
  });

  it('refuses an add when onBeforeCellChange refuses', async () => {
    const m = mount({ onBeforeCellChange: () => false });
    await open(m, () => m.api.addRecord({ id: 9 }));
    typeInto(field('name'), 'Newt');
    await submit();
    expect(m.api.engine.getRowById(9)).toBeUndefined();
    expect(dialog(m)).not.toBeNull();
  });

  it('closes on Escape without writing', async () => {
    const m = mount();
    await open(m, () => m.api.editRecord(1));
    typeInto(field('name'), 'Zed');
    act(() => {
      dialog(m)!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(dialog(m)).toBeNull();
    expect(data(m, 1).name).toBe('Alice');
  });
});
