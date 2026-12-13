import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { preload } from '../components/lazyParts.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await preload('formulas', 'formulaAssist');
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const columns: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', dataType: 'number', width: 100, editable: true },
  { key: 'b', title: 'B', dataType: 'number', width: 100, editable: true },
];

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={[
          { id: 1, a: 4, b: 5 },
          { id: 2, a: 6, b: 7 },
        ]}
        columns={columns}
        getRowId={(d) => d.id as number}
        onGridReady={(x) => {
          api = x;
        }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

type M = ReturnType<typeof mount>;
const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
const viewport = (m: M) => q(m.container, '.cg-viewport') as HTMLElement;
const cell = (m: M, ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
const editor = (m: M) => q<HTMLInputElement>(m.container, '.cg-cell-editor');
const notice = (m: M) => q(m.container, '.cg-notice-text')?.textContent ?? null;
const data = (m: M, id: number): Rec => (m.api().engine.getRowById(id) as GridRow<Rec>).data;

function press(el: Element, key: string): void {
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
}
function clickCell(m: M, ri: number, ci: number): void {
  act(() => {
    cell(m, ri, ci).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}
function setValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function open(m: M, ri: number, ci: number, text: string): HTMLInputElement {
  clickCell(m, ri, ci);
  press(viewport(m), 'F2');
  const input = editor(m) as HTMLInputElement;
  setValue(input, text);
  return input;
}
const preview = (m: M) => q(m.container, '.cg-formula-preview, .cg-formula-preview-error')?.textContent ?? null;
const help = () => q(document.body, '.cg-formula-help .cg-formula-preview, .cg-formula-help .cg-formula-preview-error')?.textContent ?? null;

describe('formula preview', () => {
  it('shows the result while a formula is typed in the cell editor', async () => {
    const m = mount();
    open(m, 0, 0, '=B1*2');
    await act(async () => {});
    expect(help()).toBe('= 10');
  });

  it('follows each change and shows a formula error as its code', async () => {
    const m = mount();
    const input = open(m, 0, 0, '=B1+1');
    await act(async () => {});
    expect(help()).toBe('= 6');
    setValue(input, '=1/0');
    expect(help()).toBe('= #DIV/0!');
  });

  it('says why a formula cannot be read', async () => {
    const m = mount();
    open(m, 0, 0, '=(1+');
    await act(async () => {});
    expect(help()).toBeTruthy();
    expect(q(document.body, '.cg-formula-help .cg-formula-preview-error')).not.toBeNull();
  });

  it('shows nothing for plain text, and stores nothing while typing', async () => {
    const m = mount();
    open(m, 0, 0, '12');
    await act(async () => {});
    expect(help()).toBeNull();
    open(m, 1, 0, '=B1+1');
    await act(async () => {});
    expect(help()).toBe('= 6');
    // Nothing is stored until the edit is saved
    expect(data(m, 2).a).toBe(6);
  });

  it('shows the result in the formula bar while it has focus', async () => {
    const m = mount({ showFormulaBar: true });
    clickCell(m, 0, 0);
    const bar = q(m.container, '.cg-formula-input') as HTMLInputElement;
    expect(preview(m)).toBeNull();
    act(() => bar.focus());
    setValue(bar, '=B1+B2');
    await act(async () => {});
    expect(preview(m)).toBe('= 12');
    act(() => bar.blur());
    expect(preview(m)).toBeNull();
  });
});

describe('formula check', () => {
  it('block keeps the editor open with the reason when the formula cannot be read', () => {
    const m = mount({ invalidEdits: 'block' });
    const input = open(m, 0, 0, '=(1+');
    press(input, 'Enter');
    expect(data(m, 1).a).toBe(4);
    expect(editor(m)).not.toBeNull();
    expect(notice(m)).toMatch(/^The formula cannot be saved\. \S/);
    setValue(editor(m) as HTMLInputElement, '=B1+1');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(editor(m)).toBeNull();
    expect(cell(m, 0, 0).textContent).toBe('6');
  });

  it('revert puts the old value back', () => {
    const m = mount({ invalidEdits: 'revert' });
    press(open(m, 0, 0, '=(1+'), 'Enter');
    expect(data(m, 1).a).toBe(4);
    expect(editor(m)).toBeNull();
    expect(notice(m)).toMatch(/^Not saved\. The formula cannot be saved\. \S/);
  });

  it('keep stores a formula that cannot be read, as before', () => {
    const m = mount();
    press(open(m, 0, 0, '=(1+'), 'Enter');
    expect(data(m, 1).a).toBe('=(1+');
  });

  it('validateFormula can refuse with a message or false, and is given the typed text', () => {
    const seen: string[] = [];
    const validateFormula = vi.fn(({ formula }: { formula: string }) => {
      seen.push(formula);
      if (formula.includes('SUM')) return 'No SUM here';
      if (formula.includes('NOW')) return false;
      return undefined;
    });
    const m = mount({ invalidEdits: 'block', validateFormula });
    press(open(m, 0, 0, '=SUM(B1:B2)'), 'Enter');
    expect(notice(m)).toBe('No SUM here');
    expect(data(m, 1).a).toBe(4);
    setValue(editor(m) as HTMLInputElement, '=NOW()');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(notice(m)).toBe('The formula cannot be saved.');
    setValue(editor(m) as HTMLInputElement, '=B1+1');
    press(editor(m) as HTMLInputElement, 'Enter');
    expect(cell(m, 0, 0).textContent).toBe('6');
    expect(seen).toEqual(['=SUM(B1:B2)', '=NOW()', '=B1+1']);
  });

  it('is not asked about plain values, and a hook that throws refuses', () => {
    const validateFormula = vi.fn(() => {
      throw new Error('x');
    });
    const m = mount({ invalidEdits: 'block', validateFormula });
    press(open(m, 0, 0, '9'), 'Enter');
    expect(validateFormula).not.toHaveBeenCalled();
    expect(data(m, 1).a).toBe(9);
    press(open(m, 1, 0, '=A1'), 'Enter');
    expect(editor(m)).not.toBeNull();
  });

  it('the formula bar obeys the check', () => {
    const m = mount({ invalidEdits: 'block', showFormulaBar: true });
    clickCell(m, 0, 0);
    const bar = q(m.container, '.cg-formula-input') as HTMLInputElement;
    setValue(bar, '=(1+');
    press(bar, 'Enter');
    expect(data(m, 1).a).toBe(4);
    expect(notice(m)).toMatch(/^The formula cannot be saved\. \S/);
  });

  it('works with positional references too', () => {
    const m = mount({ invalidEdits: 'block', formulaReferences: 'positional' });
    press(open(m, 0, 0, '=(1+'), 'Enter');
    expect(data(m, 1).a).toBe(4);
    expect(editor(m)).not.toBeNull();
  });
});
