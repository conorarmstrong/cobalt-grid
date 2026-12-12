import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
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

const ROWS: Rec[] = [
  { id: 'r1', name: 'Alpha', dept: 'Eng' },
  { id: 'r2', name: 'Beta', dept: 'Sales' },
  { id: 'r3', name: 'Gamma', dept: 'Eng' },
  { id: 'r4', name: 'Delta', dept: 'Ops' },
];

const COLUMNS: Props['columns'] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'dept', title: 'Department', width: 120 },
];

function mount(initialProps: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let currentProps = initialProps;
  const render = (nextProps: Partial<Props> = currentProps) => {
    currentProps = nextProps;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={ROWS}
          columns={COLUMNS}
          getRowId={(d) => d.id as string}
          rowHeight={30}
          {...currentProps}
          onGridReady={(a) => (api = a)}
        />
      )
    );
  };
  render(initialProps);
  live.push({ root, container });
  return {
    container,
    rerender: render,
    api: () => api as CobaltGridApi<Rec>,
  };
}

describe('hideHeader (7.182)', () => {
  it('renders header by default with aria-rowcount = rows + 1 and first row aria-rowindex = 2', () => {
    const m = mount();
    const grid = m.container.querySelector('[role="grid"]') as HTMLElement;
    expect(m.container.querySelector('.cg-header')).not.toBeNull();
    expect(m.container.querySelector('.cg-header-row')).not.toBeNull();
    expect(grid.getAttribute('aria-rowcount')).toBe('5');

    const rows = Array.from(m.container.querySelectorAll('.cg-body [role="row"]'));
    expect(rows).toHaveLength(4);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('2');
    expect(rows[3].getAttribute('aria-rowindex')).toBe('5');
  });

  it('omits header rows when hideHeader is true and keeps aria-rowcount, aria-rowindex, and body height accurate', () => {
    const m = mount({
      hideHeader: true,
      showFloatingFilters: true,
      columns: [
        { key: 'name', title: 'Name', group: 'Info', width: 120 },
        { key: 'dept', title: 'Department', group: 'Info', width: 120 },
      ],
    });
    const grid = m.container.querySelector('[role="grid"]') as HTMLElement;
    expect(m.container.querySelector('.cg-header')).toBeNull();
    expect(m.container.querySelector('.cg-header-row')).toBeNull();
    expect(m.container.querySelector('.cg-header-cell')).toBeNull();
    expect(grid.getAttribute('aria-rowcount')).toBe('4');

    const rows = Array.from(m.container.querySelectorAll('.cg-body [role="row"]'));
    expect(rows).toHaveLength(4);
    expect(rows[0].getAttribute('aria-rowindex')).toBe('1');
    expect(rows[1].getAttribute('aria-rowindex')).toBe('2');
    expect(rows[3].getAttribute('aria-rowindex')).toBe('4');

    const body = m.container.querySelector('.cg-body') as HTMLElement;
    expect(body.style.height).toBe('120px');
  });

  it('keeps pinned top rows rendered when hideHeader is true', () => {
    const m = mount({
      hideHeader: true,
      pinnedTopRows: [{ id: 'pin1', name: 'Pinned', dept: 'Top' }],
    });
    expect(m.container.querySelector('.cg-header')).not.toBeNull();
    expect(m.container.querySelector('.cg-header-row')).toBeNull();
    expect(m.container.querySelector('.cg-pinned-rows-top')?.textContent).toContain('Pinned');
  });

  it('handles ArrowUp on row 0 gracefully when hideHeader is true without entering header focus', () => {
    const m = mount({ hideHeader: true });
    const grid = m.container.querySelector('[role="grid"]') as HTMLElement;

    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });

    act(() => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(grid.getAttribute('aria-activedescendant')).not.toContain('-hdr-');

    act(() => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });

    act(() => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 0, colIndex: 0 });
  });

  it('toggles hideHeader dynamically and clears active header focus', () => {
    const m = mount({ hideHeader: false });
    const grid = m.container.querySelector('[role="grid"]') as HTMLElement;

    // Enter header focus via ArrowUp from row 0
    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    act(() => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    expect(grid.getAttribute('aria-activedescendant')).toContain('-hdr-');

    // Toggle hideHeader to true
    m.rerender({ hideHeader: true });
    expect(m.container.querySelector('.cg-header-row')).toBeNull();
    expect(grid.getAttribute('aria-rowcount')).toBe('4');
    expect(grid.getAttribute('aria-activedescendant')).not.toContain('-hdr-');
    expect(m.container.querySelector('.cg-body [role="row"]')?.getAttribute('aria-rowindex')).toBe('1');

    // Toggle hideHeader back to false
    m.rerender({ hideHeader: false });
    expect(m.container.querySelector('.cg-header-row')).not.toBeNull();
    expect(grid.getAttribute('aria-rowcount')).toBe('5');
    expect(m.container.querySelector('.cg-body [role="row"]')?.getAttribute('aria-rowindex')).toBe('2');
  });

  it('positions empty overlay at top 0px when hideHeader is true', () => {
    const m = mount({ hideHeader: true, rows: [] });
    const overlay = m.container.querySelector('.cg-overlay-empty') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.style.top).toBe('0px');
  });
});

describe('hiddenRowIds prop in React (7.219)', () => {
  it('hides specified rows without setting filters and updates dynamically', () => {
    const m = mount({ hiddenRowIds: ['r2', 'r4'] });
    const getNames = () =>
      Array.from(m.container.querySelectorAll('.cg-body [role="row"]')).map((r) =>
        r.querySelector('[data-ci="0"]')?.textContent?.trim()
      );

    expect(getNames()).toEqual(['Alpha', 'Gamma']);
    expect(m.api().engine.getState().filters).toEqual([]);
    expect(m.api().engine.getState().totalRowCount).toBe(4);
    expect(m.api().engine.getState().filteredRowCount).toBe(2);

    m.rerender({ hiddenRowIds: ['r1'] });
    expect(getNames()).toEqual(['Beta', 'Gamma', 'Delta']);

    m.rerender({ hiddenRowIds: [] });
    expect(getNames()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
  });

  it('shows empty state without clear-filters button when all rows are hidden via hiddenRowIds', () => {
    const m = mount({ hiddenRowIds: ['r1', 'r2', 'r3', 'r4'] });
    const overlay = m.container.querySelector('.cg-overlay-empty') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.querySelector('button')).toBeNull();
    expect(m.api().engine.getState().filters).toEqual([]);
  });

  it('allows imperative engine.hideRows / showRows when hiddenRowIds prop is omitted', () => {
    const m = mount();
    act(() => m.api().engine.hideRows(['r3']));
    const rows = Array.from(m.container.querySelectorAll('.cg-body [role="row"]'));
    expect(rows).toHaveLength(3);

    act(() => m.api().engine.showRows());
    expect(m.container.querySelectorAll('.cg-body [role="row"]')).toHaveLength(4);
  });
});
