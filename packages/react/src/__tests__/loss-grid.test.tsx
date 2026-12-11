import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'ro', title: 'Locked', width: 100 },
];

function mount(props: Partial<CobaltGridProps<Rec>> = {}): { container: HTMLDivElement; api: () => CobaltGridApi<Rec> } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={[
          { id: 1, name: 'Alice', qty: 10, ro: 'a' },
          { id: 2, name: 'Bob', qty: 30, ro: 'b' },
        ]}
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

const q = (root: ParentNode, sel: string): HTMLElement | null => root.querySelector<HTMLElement>(sel);
const cell = (c: HTMLElement, ri: number, ci: number): HTMLElement => q(c, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;

function clickCell(c: HTMLElement, ri: number, ci: number): void {
  act(() => {
    cell(c, ri, ci).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

function paste(c: HTMLElement, text: string): void {
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { getData: () => text, setData: () => undefined } });
  act(() => {
    (q(c, '.cg-viewport') as HTMLElement).dispatchEvent(ev);
  });
}

const notice = (c: HTMLElement) => q(c, '.cg-notice');

describe('paste notice', () => {
  it('reports counts through onPasteResult and shows a notice with a live announcement', () => {
    const onPasteResult = vi.fn();
    const m = mount({ onPasteResult });
    clickCell(m.container, 1, 0);
    // Row 1 has no row 2 below it, the locked column cannot take a value, and "lots" is not a number
    paste(m.container, 'x\tlots\tz\ny\t5\tz');
    expect(onPasteResult).toHaveBeenCalledWith({ applied: 2, skipped: 4, unparsed: 1 });
    expect(notice(m.container)?.textContent).toContain('Pasted 2 cells. 4 skipped, 1 kept as text');
    expect(q(m.container, '[aria-live="polite"]')?.textContent).toContain('Pasted 2 cells');
  });

  it('shows nothing when every cell was applied', () => {
    const onPasteResult = vi.fn();
    const m = mount({ onPasteResult });
    clickCell(m.container, 0, 0);
    paste(m.container, 'x\t5');
    expect(onPasteResult).toHaveBeenCalledWith({ applied: 2, skipped: 0, unparsed: 0 });
    expect(notice(m.container)).toBeNull();
  });

  it('goes away by itself and can be dismissed', () => {
    vi.useFakeTimers();
    const m = mount();
    clickCell(m.container, 0, 0);
    paste(m.container, 'x\t5\tz');
    expect(notice(m.container)).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(9000);
    });
    expect(notice(m.container)).toBeNull();
    paste(m.container, 'x\t5\tz');
    act(() => {
      (q(m.container, '.cg-notice-close') as HTMLElement).click();
    });
    expect(notice(m.container)).toBeNull();
  });
});

describe('clipboard copy fallback', () => {
  function openContextMenu(c: HTMLElement): void {
    act(() => {
      cell(c, 0, 1).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    });
  }
  const item = (label: string) =>
    Array.from(document.body.querySelectorAll<HTMLElement>('.cg-popover [role="menuitem"]')).find((b) => b.textContent?.startsWith(label)) as HTMLElement;

  it('Copy uses a textarea and execCommand when there is no async clipboard', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    let copied = '';
    const exec = vi.fn((cmd: string) => {
      copied = (document.querySelector('textarea') as HTMLTextAreaElement).value;
      return cmd === 'copy';
    });
    (document as unknown as { execCommand: unknown }).execCommand = exec;
    const m = mount();
    clickCell(m.container, 0, 1);
    openContextMenu(m.container);
    await act(async () => {
      item('Copy').click();
    });
    expect(exec).toHaveBeenCalledWith('copy');
    expect(copied).toBe('10');
    expect(notice(m.container)).toBeNull();
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('Cut clears the cell only when the copy worked', async () => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const exec = vi.fn(() => false);
    (document as unknown as { execCommand: unknown }).execCommand = exec;
    const m = mount();
    clickCell(m.container, 0, 1);
    openContextMenu(m.container);
    await act(async () => {
      item('Cut').click();
    });
    expect(exec).toHaveBeenCalled();
    expect(cell(m.container, 0, 1).textContent).toBe('10');
    expect(notice(m.container)?.textContent).toContain('clipboard is not available');

    exec.mockImplementation(() => true);
    openContextMenu(m.container);
    await act(async () => {
      item('Cut').click();
    });
    expect(cell(m.container, 0, 1).textContent).toBe('');
  });
});

describe('CSV download', () => {
  it('writes computed values for formulas', async () => {
    let blob: Blob | undefined;
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = (b: Blob) => {
      blob = b;
      return 'blob:x';
    };
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const m = mount({
      columns: [
        { key: 'a', title: 'A', dataType: 'number', editable: true },
        { key: 'b', title: 'B', dataType: 'number', editable: true },
        { key: 'c', title: 'C', dataType: 'number', editable: true },
      ],
      rows: [
        { id: 1, a: 1, b: 2, c: '=A1+B1' },
        { id: 2, a: 5, b: 6, c: '=A2*B2' },
      ],
    });
    act(() => m.api().exportAs('csv'));
    const text = await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.readAsText(blob as Blob);
    });
    const lines = text.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[1]).toBe('1,2,3');
    expect(lines[2]).toBe('5,6,30');
    expect(text).not.toContain('=');
  });
});
