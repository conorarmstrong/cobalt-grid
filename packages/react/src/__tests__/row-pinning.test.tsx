import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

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
});

const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: `r${i + 1}`, name: `n${i + 1}` }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[{ key: 'name', title: 'Name', width: 120 }]}
        getRowId={(d) => d.id as string}
        rowHeight={30}
        {...props}
        onGridReady={(a) => (api = a)}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const bodyIds = (c: HTMLElement) => [...c.querySelectorAll('.cg-body [data-ri]')].map((r) => r.textContent?.match(/n\d/)?.[0]).join(',');
const pinnedText = (c: HTMLElement, where: 'top' | 'bottom') => c.querySelector(`.cg-pinned-rows-${where}`)?.textContent ?? '';
function contextMenu(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }));
  });
}
const menuLabels = () => [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent?.trim());
const choose = (label: string) =>
  act(() => {
    ([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent?.trim() === label) as HTMLElement).click();
  });

describe('pinning rows', () => {
  it('takes the right click on a pinned row and opens the menu once the menus part has loaded', async () => {
    const m = mount({ enableRowPinning: true });
    act(() => void m.api().engine.pinRows(['r2'], 'top'));
    const { menusPart } = await import('../components/lazyParts.js');
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 });
    // The setup preloads the parts, so hide the menus part for the click, as if it had not arrived
    const hidden = vi.spyOn(menusPart, 'get').mockReturnValue(undefined);
    act(() => void (m.container.querySelector('.cg-pinned-rows-top .cg-row') as Element).dispatchEvent(ev));
    hidden.mockRestore();
    expect(ev.defaultPrevented).toBe(true);
    await act(async () => {
      await menusPart.load();
    });
    expect(menuLabels()).toContain('Unpin row');
  });

  it('offers no pin entries without enableRowPinning', () => {
    const m = mount();
    contextMenu(m.container.querySelector('.cg-body [data-ri="1"] [data-ci]') as Element);
    expect(menuLabels()).not.toContain('Pin to top');
  });

  it('pins from the row menu, unpins from the pinned row menu, and says so', () => {
    const onRowsPinned = vi.fn();
    const m = mount({ enableRowPinning: true, onRowsPinned });
    contextMenu(m.container.querySelector('.cg-body [data-ri="1"] [data-ci]') as Element);
    choose('Pin to top');
    expect(onRowsPinned).toHaveBeenCalledWith({ rowIds: ['r2'], position: 'top' });
    expect(pinnedText(m.container, 'top')).toContain('n2');
    expect(bodyIds(m.container)).not.toContain('n2');
    contextMenu(m.container.querySelector('.cg-pinned-rows-top .cg-row') as Element);
    expect(menuLabels()).toContain('Unpin row');
    choose('Unpin row');
    expect(pinnedText(m.container, 'top')).toBe('');
    expect(bodyIds(m.container)).toContain('n2');
  });

  it('keeps selected rows pinned and lets the checkbox in the pinned zone unselect them', () => {
    const m = mount({ pinSelectedRows: 'bottom', enableRowSelection: true });
    act(() => m.api().engine.setSelectedRowIds(['r1', 'r4']));
    expect(pinnedText(m.container, 'bottom')).toContain('n1');
    expect(pinnedText(m.container, 'bottom')).toContain('n4');
    expect(bodyIds(m.container)).toBe('n2,n3,n5,n6');
    const box = m.container.querySelector('.cg-pinned-rows-bottom .cg-checkbox') as HTMLInputElement;
    act(() => box.click());
    expect([...m.api().engine.getState().selectedRowIds]).toEqual(['r4']);
    expect(bodyIds(m.container)).toContain('n1');
  });
});
