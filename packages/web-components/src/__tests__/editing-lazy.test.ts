import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

let tag = 0;

async function fresh(withSelection = true) {
  vi.resetModules();
  const lib = await import('../index');
  const parts = await import('../parts');
  // These tests are about the editing code. The shared view's own parts are in, so a cell is drawn in the turn it is asked for.
  await import('@cobalt-grid/dom/late-all');
  // The element's own editor loads with the selection, which starts an edit from the keyboard
  if (withSelection) await parts.selectionPart.load();
  const name = `edit-lazy-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const mount = (attrs: string[] = []) => {
    const el = document.createElement(name) as CobaltGridElement;
    for (const a of attrs) el.setAttribute(a, '');
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A', editable: true }];
    el.rows = [{ id: 1, a: 'x' }, { id: 2, a: 'y' }];
    return el;
  };
  return { parts, mount };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<cobalt-grid> loading the editing code', () => {
  it('leaves it alone on a grid that cannot be edited', async () => {
    const { parts } = await fresh();
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'x' }];
    expect(parts.editingPart.status()).toBe('idle');
    expect(parts.extrasPart.status()).toBe('idle');
  });

  it('loads it for an editable grid, and the menus only when one opens', async () => {
    const { parts, mount } = await fresh();
    const el = mount();
    await vi.waitFor(() => expect(parts.editingPart.status()).toBe('ready'));
    expect(parts.extrasPart.status()).toBe('idle');
    el.shadowRoot!.querySelector<HTMLElement>(`${S.cell}`)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(`${S.fillHandle}`)).not.toBeNull());
    el.setAttribute('formula-bar', '');
    await vi.waitFor(() => expect(parts.extrasPart.status()).toBe('ready'));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.fbar')).not.toBeNull());
  });

  it('opens the editor of a double click that came before the selection code, once that is in', async () => {
    const { mount } = await fresh(false);
    const el = mount();
    el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="0"] ${S.cell}`)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(`${S.row}[data-ri="0"] input`)).not.toBeNull());
    expect(el.gridEngine.getState().editingCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('keeps editing before the code has arrived, without undo', async () => {
    const { mount } = await fresh();
    const el = mount();
    const seen: unknown[] = [];
    el.addEventListener('cobalt-cell-edit', (e) => seen.push((e as CustomEvent).detail));
    const cell = el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="0"] ${S.cell}`)!;
    cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The edited cell is drawn again, with its editor
    const input = el.shadowRoot!.querySelector<HTMLInputElement>(`${S.row}[data-ri="0"] input`)!;
    input.value = 'z';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(seen).toEqual([{ rowId: 1, colKey: 'a', value: 'z' }]);
    expect(el.canUndo).toBe(false);
  });

  it('reports the real change for an edit made before the code has arrived', async () => {
    const { mount } = await fresh();
    const el = mount();
    const changed: unknown[] = [];
    el.addEventListener('cobalt-cells-changed', (e) => changed.push((e as CustomEvent).detail));
    const cell = el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="0"] ${S.cell}`)!;
    cell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    // The edited cell is drawn again, with its editor
    const input = el.shadowRoot!.querySelector<HTMLInputElement>(`${S.row}[data-ri="0"] input`)!;
    input.value = 'z';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(changed).toEqual([{ changes: [{ rowId: 1, colKey: 'a', before: 'x', after: 'z' }], source: 'edit' }]);
  });
});
