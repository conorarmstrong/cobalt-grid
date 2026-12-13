import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridProps, CalendarView, type CobaltGridApi } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  document.body.innerHTML = '';
});

function mount(props: Partial<CobaltGridProps>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(<CobaltGrid rows={[{ id: 1, a: 1 }]} columns={[{ key: 'a', title: 'A' }]} {...props} />));
  return el;
}

it('draws the built-in parts when no render prop is given', () => {
  const el = mount({ showFormulaBar: true });
  expect(el.querySelector('.cg-toolbar')).not.toBeNull();
  expect(el.querySelector('.cg-formula-bar')).not.toBeNull();
  expect(el.querySelector('.cg-status-bar')).not.toBeNull();
});

it('replaces the toolbar, formula bar and status bar, and hands over the default', () => {
  const el = mount({
    showFormulaBar: true,
    renderToolbar: ({ api }) => <div id="mine">{api.engine.getState().visibleRows.length} rows</div>,
    renderFormulaBar: () => null,
    renderStatusBar: ({ defaultNode }) => <section id="wrap">{defaultNode}</section>,
  });
  expect(el.querySelector('.cg-toolbar')).toBeNull();
  expect(el.querySelector('#mine')?.textContent).toBe('1 rows');
  expect(el.querySelector('.cg-formula-bar')).toBeNull();
  expect(el.querySelector('#wrap .cg-status-bar')).not.toBeNull();
});

describe('integrator fixes', () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  type Rec = Record<string, unknown>;
  const live: Root[] = [];
  afterEach(() => {
    for (const r of live.splice(0)) act(() => r.unmount());
    document.body.innerHTML = '';
  });

  function mount(node: React.ReactElement) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    live.push(root);
    act(() => root.render(node));
    return { el, render: (n: React.ReactElement) => act(() => root.render(n)) };
  }

  const columns: CobaltGridProps<Rec>['columns'] = [
    { key: 'p', title: 'P', dataType: 'currency', editable: true },
    { key: 'd', title: 'D', dataType: 'date', editable: true },
  ];
  const rows = [{ id: 1, p: 1234.5, d: new Date(2026, 6, 1) }];
  const cells = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('.cg-body [data-ci]')).map((c) => c.textContent!.replace(/\s/g, ' '));

  it('locale and currency props format the grid and can change', () => {
    const grid = (p: Partial<CobaltGridProps<Rec>>) => <CobaltGrid<Rec> rows={rows} columns={columns} {...p} />;
    const { el, render } = mount(grid({}));
    expect(cells(el)).toEqual(['$1,234.50', '2026-07-01']);
    render(grid({ locale: 'en-IE', currency: 'EUR' }));
    expect(cells(el)).toEqual(['€1,234.50', '01/07/2026']);
    render(grid({ locale: 'en-IE', currency: 'EUR', columns: [...columns] }));
    expect(cells(el)).toEqual(['€1,234.50', '01/07/2026']);
    render(grid({}));
    expect(cells(el)).toEqual(['$1,234.50', '2026-07-01']);
  });

  it('a number typed, or copied and pasted, in a comma locale keeps its value', () => {
    const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
    mount(<CobaltGrid<Rec> rows={rows} columns={columns} locale="de-DE" apiRef={apiRef} />);
    const api = apiRef.current!;
    const at = (c: number) => ({ rowIndex: 0, colIndex: c });
    const text = api.copyRangeToTSV({ start: at(0), end: at(0) });
    expect(text).toBe('1234,5');
    act(() => api.pasteTSVAt(0, 0, text));
    expect(api.engine.getState().rawRows[0].data.p).toBe(1234.5);
    act(() => api.pasteTSVAt(0, 0, '1.999,25'));
    expect(api.engine.getState().rawRows[0].data.p).toBe(1999.25);
  });

  it('editing a number in a comma locale and leaving it alone does not change it', () => {
    const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
    const { el } = mount(<CobaltGrid<Rec> rows={rows} columns={columns} locale="de-DE" apiRef={apiRef} />);
    const value = () => apiRef.current!.engine.getState().rawRows[0].data.p;
    const edit = (typed?: string) => {
      act(() => apiRef.current!.startEditing(0, 0));
      const input = el.querySelector<HTMLInputElement>('.cg-cell-editor')!;
      const start = input.value;
      if (typed !== undefined) {
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        act(() => {
          set.call(input, typed);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
      }
      act(() => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      return start;
    };
    expect(edit()).toBe('1234,5');
    expect(value()).toBe(1234.5);
    edit('2,5');
    expect(value()).toBe(2.5);
    edit('1.999,25');
    expect(value()).toBe(1999.25);
  });

  it('the calendar puts a local date on its own day', () => {
    const { el } = mount(
      <CalendarView
        rows={[{ id: 1, data: { t: 'Launch', d: new Date(2026, 6, 1) } }]}
        titleField="t"
        dateField="d"
        year={2026}
        month={6}
      />
    );
    expect(el.textContent).toContain('Launch');
  });

  it('a set filter on more values than it can list keeps the rows it did not list', async () => {
    const many = Array.from({ length: 6000 }, (_, i) => ({ id: i, c: `v${String(i).padStart(4, '0')}` }));
    const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
    const { el } = mount(<CobaltGrid<Rec> rows={many} columns={[{ key: 'c', title: 'C', filterType: 'set' }]} apiRef={apiRef} />);
    act(() => {
      el.querySelector<HTMLElement>('.cg-header-cell .cg-header-menu-btn')!.click();
    });
    act(() => {
      Array.from(document.querySelectorAll<HTMLElement>('.cg-popover [role="tab"]'))[1]?.click();
    });
    const boxes = document.querySelectorAll<HTMLInputElement>('.cg-check-list input');
    expect(boxes.length).toBeGreaterThan(1);
    act(() => boxes[0].click());
    expect(apiRef.current!.engine.getState().filteredRowCount).toBe(5999);
    expect(document.querySelectorAll<HTMLInputElement>('.cg-check-list input')[0].checked).toBe(false);
  });

  it('a paste into a server-side grid is not reported as done', async () => {
    const changes: unknown[] = [];
    const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
    mount(
      <CobaltGrid<Rec>
        columns={[{ key: 'a', title: 'A', editable: true }]}
        serverSide={{ getRows: async () => ({ rows: [{ id: 1, a: 'x' }], totalRows: 1 }) }}
        apiRef={apiRef}
        onCellValueChanged={(c) => changes.push(c)}
      />
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 80));
    });
    act(() => apiRef.current!.pasteTSVAt(0, 0, 'y'));
    expect(changes).toEqual([]);
    expect(apiRef.current!.canUndo).toBe(false);
  });
});
