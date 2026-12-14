import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

let tag = 0;

/** New modules, so the editors have not loaded, as on a page's first load */
async function fresh() {
  vi.resetModules();
  const lib = await import('../index');
  const parts = await import('../parts');
  await import('@cobalt-grid/dom/late-all');
  await parts.selectionPart.load();
  const name = `editor-host-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const mount = (columns: unknown[], rows: unknown[], attrs: string[] = []) => {
    const el = document.createElement(name) as CobaltGridElement;
    for (const a of attrs) el.setAttribute(a, '');
    document.body.appendChild(el);
    el.columns = columns as never;
    el.rows = rows as never;
    return el;
  };
  return { parts, mount };
}

const cellAt = (el: CobaltGridElement, ri: number, ci = 0) => el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`)!;
const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<cobalt-grid> editing with the shared editors', () => {
  const cols = [
    { key: 'a', title: 'A', editable: true },
    { key: 'n', title: 'N', dataType: 'number', editable: true },
  ];
  const rows = [{ id: 1, a: 'x', n: 1 }, { id: 2, a: 'y', n: 2 }, { id: 3, a: 'z', n: 3 }];

  it('loads the editors at idle once the editing code is in, and not for a grid that cannot be edited', async () => {
    const { parts, mount } = await fresh();
    mount([{ key: 'a', title: 'A' }], rows);
    await new Promise((r) => setTimeout(r, 30));
    expect(parts.editorHostPart.get()).toBeNull();
    mount(cols, rows);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
  });

  it('opens a shared editor on a double click, and Enter stores the value, moves down and is one undo step', async () => {
    const { parts, mount } = await fresh();
    const el = mount(cols, rows);
    const seen: unknown[] = [];
    el.addEventListener('cobalt-cell-edit', (e) => seen.push((e as CustomEvent).detail));
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 10));
    cellAt(el, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = cellAt(el, 0).querySelector<HTMLInputElement>('input.cg-cell-editor')!;
    expect(input.value).toBe('x');
    input.value = 'uno';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    key(input, 'Enter');
    expect(el.gridEngine.getRowById(1)?.data.a).toBe('uno');
    expect(seen).toEqual([{ rowId: 1, colKey: 'a', value: 'uno' }]);
    expect(el.gridEngine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
    expect(el.gridEngine.getState().editingCell).toBeNull();
    el.undo();
    expect(el.gridEngine.getRowById(1)?.data.a).toBe('x');
    expect(el.canUndo).toBe(false);
  });

  it('stores a typed number as a number, with a key that starts the edit', async () => {
    const { parts, mount } = await fresh();
    const el = mount(cols, rows);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 10));
    cellAt(el, 0, 1).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    el.shadowRoot!.querySelector<HTMLElement>('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: '7', bubbles: true, cancelable: true }));
    const input = cellAt(el, 0, 1).querySelector<HTMLInputElement>('input.cg-cell-editor')!;
    expect(input.value).toBe('7');
    key(input, 'Enter');
    expect(el.gridEngine.getRowById(1)?.data.n).toBe(7);
  });

  it('still stores a number typed before the editors have arrived', async () => {
    const { parts, mount } = await fresh();
    const el = mount(cols, rows);
    expect(parts.editorHostPart.get()).toBeNull();
    cellAt(el, 0, 1).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = cellAt(el, 0, 1).querySelector<HTMLInputElement>('input')!;
    input.value = '42';
    key(input, 'Enter');
    expect(el.gridEngine.getRowById(1)?.data.n).toBe(42);
  });

  it('shows a formula as A1 text and stores a typed formula bound', async () => {
    const { parts, mount } = await fresh();
    const el = mount([{ key: 'a', title: 'A', dataType: 'number', editable: true }, { key: 'b', title: 'B', dataType: 'number', editable: true }], [{ id: 1, a: 2, b: '=A1*2' }]);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 10));
    cellAt(el, 0, 1).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = cellAt(el, 0, 1).querySelector<HTMLInputElement>('input.cg-cell-editor')!;
    expect(input.value).toBe('=A1*2');
    input.value = '=A1*3';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    key(input, 'Enter');
    expect(el.gridEngine.getRowById(1)?.data.b).toBe('=[1|a]*3');
  });

  it('validates the row after an edit, as the element has always done', async () => {
    const { parts, mount } = await fresh();
    const el = mount([{ key: 'a', title: 'A', editable: true, validators: [(v: unknown) => ({ valid: v !== 'bad', message: 'No bad' })] }], rows);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 10));
    cellAt(el, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const input = cellAt(el, 0).querySelector<HTMLInputElement>('input.cg-cell-editor')!;
    input.value = 'bad';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    key(input, 'Enter');
    expect(el.gridEngine.getRowById(1)?.data.a).toBe('bad');
    expect(Object.values(el.gridEngine.getState().validationErrors).map((v) => v.message)).toEqual(['No bad']);
  });

  it('opens a column with editorPlacement popup in the pop-up layer', async () => {
    const { parts, mount } = await fresh();
    const el = mount([{ key: 'a', title: 'A', editable: true, editorPlacement: 'popup' }], rows);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 10));
    cellAt(el, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const pop = el.shadowRoot!.querySelector('.cg-popup-layer .cg-editor-pop');
    expect(pop).not.toBeNull();
    expect(cellAt(el, 0).querySelector('input')).toBeNull();
    const input = pop!.querySelector<HTMLInputElement>('input')!;
    input.value = 'pop';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    key(input, 'Enter');
    expect(el.gridEngine.getRowById(1)?.data.a).toBe('pop');
    expect(el.shadowRoot!.querySelector('.cg-editor-pop')).toBeNull();
  });

  it('opens a column with editorPlacement dialog in a titled dialog', async () => {
    const { parts, mount } = await fresh();
    const el = mount([{ key: 'a', title: 'Name', editable: true, editorPlacement: 'dialog' }], rows);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 10));
    cellAt(el, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const dialog = el.shadowRoot!.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-label')).toBe('Name');
    key(dialog!.querySelector('input')!, 'Escape');
    expect(el.shadowRoot!.querySelector('[role="dialog"]')).toBeNull();
    expect(el.gridEngine.getState().editingCell).toBeNull();
  });

  it('does not open an editor on a boolean cell', async () => {
    const { parts, mount } = await fresh();
    const el = mount([{ key: 'd', title: 'D', dataType: 'boolean', editable: true }], [{ id: 1, d: false }]);
    await vi.waitFor(() => expect(parts.editorHostPart.get()).not.toBeNull());
    cellAt(el, 0).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(el.gridEngine.getState().editingCell).toBeNull();
  });
});
