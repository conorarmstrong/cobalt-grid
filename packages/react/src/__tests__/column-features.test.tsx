import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

interface Mounted {
  container: HTMLDivElement;
  api: CobaltGridApi<Rec>;
  rerender: (next: Partial<Props>) => void;
}

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const ROWS: Rec[] = [
  { id: 1, a: 'x', n: 10, when: '2026-03-01T10:30', big: 9007199254740993n, obj: { k: 1 } },
  { id: 2, a: 'y', n: 30, when: '2026-03-02T08:00', big: 9007199254740992n, obj: [1, 2] },
  { id: 3, a: 'z', n: 20, when: '2026-03-01T07:15', big: 5n, obj: null },
];
const COLS: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', width: 100 },
  { key: 'n', title: 'N', dataType: 'number', width: 100 },
];

function mount(props: Partial<Props> = {}): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current: Partial<Props> = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLS}
        getRowId={(d) => d.id as number}
        {...current}
        onGridReady={(a) => {
          api = a;
        }}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    get api() {
      return api as CobaltGridApi<Rec>;
    },
    rerender: (next) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E[] => Array.from(root.querySelectorAll<E>(sel));
const viewport = (m: Mounted) => q(m.container, '.cg-viewport') as HTMLElement;
const header = (m: Mounted, key: string) => q(m.container, `.cg-header-cell[data-col-key="${key}"]`) as HTMLElement;
const state = (m: Mounted) => m.api.engine.getState();
const click = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
function press(el: Element, key: string): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}
const cellText = (m: Mounted, ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`)?.textContent;

describe('defaultColumn and columnTypes', () => {
  it('merges defaults and types under the column', () => {
    const m = mount({
      columns: [
        { key: 'a', title: 'A', type: 'wide' },
        { key: 'n', title: 'N', type: ['wide', 'money'], width: 120 },
      ],
      defaultColumn: { width: 90, sortable: false },
      columnTypes: { wide: { width: 210 }, money: { dataType: 'number', sortable: true } },
    });
    const cols = state(m).columns;
    expect(cols.map((c) => c.width)).toEqual([210, 120]);
    expect(cols.map((c) => c.sortable)).toEqual([false, true]);
    expect(cols[1].dataType).toBe('number');
  });

  it('does not reset the columns when inline defaults have the same settings', () => {
    const m = mount({ defaultColumn: { align: 'center' }, columnTypes: { t: { resizable: false } } });
    const spy = vi.spyOn(m.api.engine, 'setColumns');
    m.rerender({ defaultColumn: { align: 'center' }, columnTypes: { t: { resizable: false } } });
    m.rerender({ defaultColumn: { align: 'center' }, columnTypes: { t: { resizable: false } } });
    expect(spy).not.toHaveBeenCalled();
    m.rerender({ defaultColumn: { align: 'right' } });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(state(m).columns[0].align).toBe('right');
  });

  it('adds nothing to a grid that sets neither', () => {
    const m = mount();
    expect(state(m).columns[0]).toBe(COLS[0]);
  });
});

describe('sortCycle', () => {
  it('goes through the cycle on header clicks and Enter', () => {
    const m = mount({ sortCycle: ['desc', 'asc', null] });
    const dirs = () => state(m).sortModel.map((s) => s.direction);
    click(header(m, 'n'));
    expect(dirs()).toEqual(['desc']);
    click(header(m, 'n'));
    expect(dirs()).toEqual(['asc']);
    click(header(m, 'n'));
    expect(dirs()).toEqual([]);
  });

  it('lets a column override the grid and keeps the default without one', () => {
    const m = mount({
      sortCycle: ['desc', null],
      columns: [
        { key: 'a', title: 'A', width: 100, sortCycle: ['asc'] },
        { key: 'n', title: 'N', width: 100 },
      ],
    });
    click(header(m, 'a'));
    click(header(m, 'a'));
    expect(state(m).sortModel).toEqual([{ colKey: 'a', direction: 'asc' }]);
    click(header(m, 'n'));
    expect(state(m).sortModel).toEqual([{ colKey: 'n', direction: 'desc' }]);
    const plain = mount();
    click(header(plain, 'n'));
    expect(state(plain).sortModel[0].direction).toBe('asc');
  });
});

describe('fitColumns', () => {
  it('width mode fills the viewport and api.fitColumns fits once', () => {
    const m = mount({ fitColumns: 'width' });
    act(() => m.api.engine.setViewportWidth(600));
    expect(Object.values(state(m).resolvedWidths).reduce((a, b) => a + b, 0)).toBe(600);
    const once = mount();
    act(() => once.api.engine.setViewportWidth(500));
    act(() => once.api.fitColumns());
    expect(Object.values(state(once).resolvedWidths).reduce((a, b) => a + b, 0)).toBe(500);
    expect(once.api.engine.isColumnSizedByUser('a')).toBe(false);
  });
});

describe('nested column groups', () => {
  const GROUPED: CobaltGridColumn<Rec>[] = [
    { key: 'a', title: 'A', width: 100 },
    { key: 'q1a', title: 'Q1 a', width: 100, groupHeader: ['Sales', 'Q1'] },
    { key: 'q1b', title: 'Q1 b', width: 100, groupHeader: ['Sales', 'Q1'] },
    { key: 'q2a', title: 'Q2 a', width: 100, groupHeader: ['Sales', 'Q2'] },
    { key: 'c', title: 'Cost', width: 100, groupHeader: 'Cost' },
  ];
  const bandRows = (m: Mounted) => qa(m.container, '.cg-header-row-bands');
  const bandTexts = (row: Element) => qa(row, '.cg-header-band').map((b) => b.textContent);

  it('draws one row per level with spans and row indexes', () => {
    const m = mount({ columns: GROUPED });
    const rows = bandRows(m);
    expect(rows.length).toBe(2);
    expect(bandTexts(rows[0])).toEqual(['', 'Sales', 'Cost']);
    expect(bandTexts(rows[1])).toEqual(['', 'Q1', 'Q2', '']);
    expect(rows.map((r) => r.getAttribute('aria-rowindex'))).toEqual(['1', '2']);
    expect(q(m.container, '.cg-header-row:not(.cg-header-row-bands)')?.getAttribute('aria-rowindex')).toBe('3');
    expect(qa(rows[0], '.cg-header-band').map((b) => b.getAttribute('aria-colspan'))).toEqual([null, '3', null]);
    expect(viewport(m).getAttribute('aria-rowcount')).toBe(String(ROWS.length + 1 + 2));
    expect(q(m.container, '.cg-body [data-ri="0"]')?.getAttribute('aria-rowindex')).toBe('4');
  });

  it('collapses an inner group, then the outer one, and expands without losing the inner state', () => {
    const m = mount({ columns: GROUPED });
    const visible = () => state(m).visibleColumns.map((c) => c.key);
    const band = (row: number, text: string) => qa(bandRows(m)[row], '.cg-header-band').find((b) => b.textContent === text) as HTMLElement;
    click(band(1, 'Q1'));
    expect(visible()).toEqual(['a', 'q1a', 'q2a', 'c']);
    click(band(0, 'Sales'));
    expect(visible()).toEqual(['a', 'q1a', 'c']);
    click(band(0, 'Sales'));
    expect(visible()).toEqual(['a', 'q1a', 'q2a', 'c']);
    click(band(1, 'Q1'));
    expect(visible()).toEqual(['a', 'q1a', 'q1b', 'q2a', 'c']);
  });

  it('keyboard: arrows move between rows, Enter collapses, and the change is announced', () => {
    const m = mount({ columns: GROUPED });
    const body = q(m.container, '.cg-body [data-ri="0"] [data-ci="1"]') as HTMLElement;
    act(() => {
      body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    press(viewport(m), 'ArrowUp');
    expect(viewport(m).getAttribute('aria-activedescendant')).toBe(header(m, 'q1a').id);
    press(viewport(m), 'ArrowUp');
    const inner = viewport(m).getAttribute('aria-activedescendant') as string;
    expect(document.getElementById(inner)?.textContent).toBe('Q1');
    press(viewport(m), 'Enter');
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['a', 'q1a', 'q2a', 'c']);
    expect(q(m.container, '.cg-sr-only')?.textContent).toBe('Q1 collapsed');
    press(viewport(m), 'ArrowUp');
    expect(document.getElementById(viewport(m).getAttribute('aria-activedescendant') as string)?.textContent).toBe('Sales');
    press(viewport(m), 'ArrowDown');
    press(viewport(m), 'ArrowDown');
    expect(viewport(m).getAttribute('aria-activedescendant')).toBe(header(m, 'q1a').id);
  });

  it('keeps working with pinning and a split group', () => {
    const m = mount({ columns: GROUPED });
    act(() => m.api.engine.setColumnPinned('q1b', 'right'));
    expect(bandTexts(bandRows(m)[0])).toEqual(['', 'Sales', 'Cost', 'Sales']);
    act(() => m.api.engine.moveColumn('c', 'q1a', 'before'));
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['a', 'c', 'q1a', 'q2a', 'q1b']);
  });

  it('is unchanged for a single level and for none', () => {
    const one = mount({ columns: [{ key: 'a', title: 'A', width: 100, groupHeader: 'G' }, { key: 'n', title: 'N', width: 100, groupHeader: 'G' }] });
    expect(bandRows(one).length).toBe(1);
    expect(bandTexts(bandRows(one)[0])).toEqual(['G']);
    const none = mount();
    expect(bandRows(none).length).toBe(0);
    expect(q(none.container, '.cg-body [data-ri="0"]')?.getAttribute('aria-rowindex')).toBe('2');
  });
});

describe('cell types', () => {
  const TYPED: CobaltGridColumn<Rec>[] = [
    { key: 'when', title: 'When', dataType: 'datetime', width: 160, editable: true },
    { key: 'big', title: 'Big', dataType: 'bigint', width: 200, editable: true },
    { key: 'obj', title: 'Obj', dataType: 'object', width: 140 },
  ];

  it('shows each type', () => {
    const m = mount({ columns: TYPED });
    expect(cellText(m, 0, 0)).toBe('2026-03-01 10:30');
    expect(cellText(m, 0, 1)).toBe('9,007,199,254,740,993');
    expect(cellText(m, 0, 2)).toBe('{"k":1}');
    expect(cellText(m, 1, 2)).toBe('[1,2]');
    expect(cellText(m, 2, 2)).toBe('');
  });

  it('sorts a bigint column exactly', () => {
    const m = mount({ columns: TYPED });
    click(header(m, 'big'));
    expect(state(m).visibleRows.map((r) => r.id)).toEqual([3, 2, 1]);
  });

  it('copies in a form a paste reads back, and pastes into a bigint cell without rounding', () => {
    const m = mount({ columns: TYPED });
    const tsv = m.api.copyRangeToTSV({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 2 } });
    expect(tsv).toBe('2026-03-01T10:30\t9007199254740993\t"{""k"":1}"');
    act(() => {
      m.api.pasteTSVAt(2, 1, '12345678901234567890');
    });
    expect((m.api.engine.getRowById(3) as GridRow<Rec>).data.big).toBe(12345678901234567890n);
  });

  it('flags unreadable datetime text from a paste', () => {
    const m = mount({ columns: TYPED });
    let result = { unparsed: 0 };
    act(() => {
      result = m.api.pasteTSVAt(0, 0, 'not a date');
    });
    expect(result.unparsed).toBe(1);
    expect(Object.values(state(m).validationErrors)[0]?.message).toBe('Could not read this as a date and time. The text was kept.');
  });

  it('opens a native date and time editor and stores ISO text', () => {
    const m = mount({ columns: TYPED });
    const cell = q(m.container, '.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement;
    act(() => {
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    press(viewport(m), 'F2');
    const input = q<HTMLInputElement>(m.container, '.cg-cell-editor') as HTMLInputElement;
    expect(input.type).toBe('datetime-local');
    expect(input.value).toBe('2026-03-01T10:30');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
    act(() => {
      set.call(input, '2026-04-05T11:45');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    press(input, 'Enter');
    expect((m.api.engine.getRowById(1) as GridRow<Rec>).data.when).toBe('2026-04-05T11:45');
  });

  it('does not edit an object column by default', () => {
    const m = mount({ columns: TYPED });
    const cell = q(m.container, '.cg-body [data-ri="0"] [data-ci="2"]') as HTMLElement;
    act(() => {
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    press(viewport(m), 'F2');
    expect(q(m.container, '.cg-cell-editor')).toBeNull();
  });
});

describe('actions column', () => {
  const onEdit = vi.fn();
  const onDelete = vi.fn();
  const ACT: CobaltGridColumn<Rec>[] = [
    { key: 'a', title: 'A', width: 100 },
    {
      key: 'act',
      title: 'Actions',
      dataType: 'actions',
      width: 220,
      actions: (row) => [
        { key: 'edit', label: 'Edit', onSelect: () => onEdit(row.id) },
        { key: 'view', label: 'View', href: 'https://example.com/x' },
        { key: 'bad', label: 'Bad', href: 'javascript:alert(1)' },
        { key: 'del', label: 'Delete', inMenu: true, onSelect: () => onDelete(row.id) },
        { key: 'off', label: 'Off', disabled: true },
      ],
    },
  ];

  it('draws buttons and a menu button, and keeps them out of sort, filter and copy', () => {
    const m = mount({ columns: ACT, showFloatingFilters: true });
    const cell = q(m.container, '.cg-body [data-ri="0"] [data-ci="1"]') as HTMLElement;
    expect(qa(cell, '[data-cg-action]').map((b) => b.getAttribute('data-cg-action'))).toEqual(['edit', 'view', 'bad', 'off', 'more']);
    expect(q(cell, 'a[data-cg-action="view"]')?.getAttribute('href')).toBe('https://example.com/x');
    expect(q(cell, 'a[data-cg-action="bad"]')).toBeNull();
    expect(q<HTMLButtonElement>(cell, '[data-cg-action="off"]')?.disabled).toBe(true);
    click(header(m, 'act'));
    expect(state(m).sortModel).toEqual([]);
    expect(header(m, 'act').getAttribute('aria-sort')).toBeNull();
    expect(q(m.container, '[data-filter-col="act"] input')).toBeNull();
    expect(m.api.copyRangeToTSV({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 1 } })).toBe('x\t');
  });

  it('runs actions, and the menu runs the ones marked inMenu', async () => {
    const m = mount({ columns: ACT });
    const cell = q(m.container, '.cg-body [data-ri="1"] [data-ci="1"]') as HTMLElement;
    click(q(cell, '[data-cg-action="edit"]') as HTMLElement);
    expect(onEdit).toHaveBeenCalledWith(2);
    click(q(cell, '[data-cg-action="off"]') as HTMLElement);
    click(q(cell, '[data-cg-action="more"]') as HTMLElement);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((b) => b.textContent === 'Delete');
    expect(item).toBeTruthy();
    click(item as HTMLElement);
    expect(onDelete).toHaveBeenCalledWith(2);
  });

  it('Enter on the cell enters the buttons, arrows move between them, Escape returns', () => {
    const m = mount({ columns: ACT });
    const cell = q(m.container, '.cg-body [data-ri="0"] [data-ci="1"]') as HTMLElement;
    act(() => {
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    press(viewport(m), 'Enter');
    expect(document.activeElement?.getAttribute('data-cg-action')).toBe('edit');
    press(document.activeElement as Element, 'ArrowRight');
    expect(document.activeElement?.getAttribute('data-cg-action')).toBe('view');
    press(document.activeElement as Element, 'End');
    expect(document.activeElement?.getAttribute('data-cg-action')).toBe('more');
    press(document.activeElement as Element, 'ArrowRight');
    expect(document.activeElement?.getAttribute('data-cg-action')).toBe('more');
    press(document.activeElement as Element, 'Home');
    expect(document.activeElement?.getAttribute('data-cg-action')).toBe('edit');
    press(document.activeElement as Element, 'Escape');
    expect(document.activeElement).toBe(viewport(m));
    expect(state(m).editingCell).toBeNull();
  });
});
