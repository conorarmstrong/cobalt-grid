import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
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
const cellText = (m: Mounted, ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`)?.textContent;

const clickWith = (el: Element, init: MouseEventInit) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  });

describe('multiSortKey and maxSortColumns', () => {
  const COLS3: CobaltGridColumn<Rec>[] = [
    { key: 'a', title: 'A', width: 100 },
    { key: 'n', title: 'N', width: 100 },
    { key: 'id', title: 'Id', width: 100 },
  ];
  const sorted = (m: Mounted) => state(m).sortModel.map((s) => s.colKey);

  it('keeps the old keys by default', () => {
    const m = mount({ columns: COLS3 });
    clickWith(header(m, 'a'), {});
    clickWith(header(m, 'n'), { ctrlKey: true });
    expect(sorted(m)).toEqual(['a', 'n']);
  });

  it('only Shift adds with multiSortKey shift', () => {
    const m = mount({ columns: COLS3, multiSortKey: 'shift' });
    clickWith(header(m, 'a'), {});
    clickWith(header(m, 'n'), { ctrlKey: true });
    expect(sorted(m)).toEqual(['n']);
    clickWith(header(m, 'id'), { shiftKey: true });
    expect(sorted(m)).toEqual(['n', 'id']);
  });

  it('never sorts by one column, and always adds on a plain click', () => {
    const never = mount({ columns: COLS3, multiSortKey: 'never' });
    clickWith(header(never, 'a'), {});
    clickWith(header(never, 'n'), { shiftKey: true });
    expect(sorted(never)).toEqual(['n']);
    const always = mount({ columns: COLS3, multiSortKey: 'always' });
    clickWith(header(always, 'a'), {});
    clickWith(header(always, 'n'), {});
    expect(sorted(always)).toEqual(['a', 'n']);
  });

  it('maxSortColumns drops the oldest, and the rule is live', () => {
    const m = mount({ columns: COLS3, maxSortColumns: 2 });
    for (const k of ['a', 'n', 'id']) clickWith(header(m, k), { shiftKey: true });
    expect(sorted(m)).toEqual(['n', 'id']);
    m.rerender({ multiSortKey: 'never' });
    clickWith(header(m, 'a'), { shiftKey: true });
    expect(sorted(m)).toEqual(['a']);
  });

  it('Enter on a focused header follows the rule', () => {
    const m = mount({ columns: COLS3, multiSortKey: 'never' });
    act(() => m.api.engine.toggleSort('a'));
    act(() => m.api.engine.toggleSort('n', true));
    expect(sorted(m)).toEqual(['n']);
  });
});

describe('selectColumnOnHeaderClick', () => {
  const ranges = (m: Mounted) => state(m).selectionRanges.map((r) => [r.start.rowIndex, r.start.colIndex, r.end.rowIndex, r.end.colIndex]);

  it('does nothing new without the prop: a header click sorts', () => {
    const m = mount();
    click(header(m, 'a'));
    expect(state(m).sortModel).toHaveLength(1);
    expect(state(m).selectionRanges).toHaveLength(0);
  });

  it('selects the column and does not sort', () => {
    const m = mount({ selectColumnOnHeaderClick: true });
    click(header(m, 'n'));
    expect(ranges(m)).toEqual([[0, 1, 2, 1]]);
    expect(state(m).sortModel).toHaveLength(0);
  });

  it('Ctrl adds a column and Shift extends from the active one', () => {
    const m = mount({
      selectColumnOnHeaderClick: true,
      columns: [...COLS, { key: 'id', title: 'Id', width: 100 }],
    });
    click(header(m, 'a'));
    clickWith(header(m, 'id'), { ctrlKey: true });
    expect(ranges(m)).toEqual([[0, 0, 2, 0], [0, 2, 2, 2]]);
    click(header(m, 'a'));
    clickWith(header(m, 'id'), { shiftKey: true });
    expect(ranges(m)).toEqual([[0, 0, 2, 2]]);
  });

  it('Ctrl+Space selects the active column', () => {
    const m = mount({ selectColumnOnHeaderClick: true });
    act(() => m.api.engine.setActiveCell({ rowIndex: 1, colIndex: 1 }));
    const ev = new KeyboardEvent('keydown', { key: ' ', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => {
      viewport(m).dispatchEvent(ev);
    });
    expect(ranges(m)).toEqual([[0, 1, 2, 1]]);
    expect(ev.defaultPrevented).toBe(true);
  });
});

describe('header, group header and filter row heights', () => {
  const head = (m: Mounted) => q(m.container, '.cg-header') as HTMLElement;

  it('sets nothing without the props', () => {
    const m = mount();
    expect(head(m).style.getPropertyValue('--cg-header-height')).toBe('');
    expect(head(m).getAttribute('style')).not.toContain('--cg-');
  });

  it('sets the three heights as custom properties, and follows a change', () => {
    const m = mount({ headerHeight: 52, groupHeaderHeight: 20, floatingFilterHeight: 44 });
    expect(head(m).style.getPropertyValue('--cg-header-height')).toBe('52px');
    expect(head(m).style.getPropertyValue('--cg-group-header-height')).toBe('20px');
    expect(head(m).style.getPropertyValue('--cg-filter-row-height')).toBe('44px');
    m.rerender({ headerHeight: 60 });
    expect(head(m).style.getPropertyValue('--cg-header-height')).toBe('60px');
  });

  it('ignores a size that is not a positive number', () => {
    const m = mount({ headerHeight: 0, groupHeaderHeight: -3, floatingFilterHeight: NaN });
    expect(head(m).getAttribute('style')).not.toContain('--cg-');
  });
});

describe('column locks and switches', () => {
  // Menus of earlier mounts in the same test stay open, so read the newest popover
  const lastPopover = () => qa(document.body, '.cg-popover').pop() as HTMLElement;
  const menuLabels = () => qa(lastPopover(), '[role="menuitem"]').map((b) => b.textContent ?? '');
  const openMenu = (m: Mounted, key: string) => click(q(header(m, key), '.cg-header-menu-btn') as HTMLElement);

  it('a plain column keeps its pin, group and hide entries', () => {
    const m = mount();
    openMenu(m, 'a');
    const labels = menuLabels();
    expect(labels).toContain('Pin left');
    expect(labels).toContain('Hide column');
    expect(labels.some((l) => l.startsWith('Group by'))).toBe(true);
  });

  it('lockPinned and pinnable false take the pin entries out of the menu', () => {
    for (const flag of [{ lockPinned: true }, { pinnable: false }]) {
      const m = mount({ columns: [{ key: 'a', title: 'A', width: 100, ...flag }, COLS[1]] });
      openMenu(m, 'a');
      expect(menuLabels().filter((l) => l.startsWith('Pin'))).toEqual([]);
      expect(menuLabels()).toContain('Hide column');
    }
  });

  it('lockVisible and hideable false disable Hide, and groupable false removes Group by', () => {
    for (const flag of [{ lockVisible: true }, { hideable: false }]) {
      const m = mount({ columns: [{ key: 'a', title: 'A', width: 100, ...flag }, COLS[1]] });
      openMenu(m, 'a');
      const hide = qa(lastPopover(), '[role="menuitem"]').find((b) => b.textContent === 'Hide column') as HTMLButtonElement;
      expect(hide.disabled || hide.getAttribute('aria-disabled') === 'true').toBe(true);
    }
    const g = mount({ columns: [{ key: 'a', title: 'A', width: 100, groupable: false }, COLS[1]] });
    openMenu(g, 'a');
    expect(menuLabels().some((l) => l.startsWith('Group by'))).toBe(false);
  });

  it('a locked column is not draggable, and a drop that would shift it does nothing', () => {
    const m = mount({
      columns: [
        { key: 'a', title: 'A', width: 100, lockPosition: true },
        { key: 'n', title: 'N', width: 100 },
        { key: 'id', title: 'Id', width: 100 },
      ],
    });
    expect(header(m, 'a').getAttribute('draggable')).toBe('false');
    expect(header(m, 'n').getAttribute('draggable')).toBe('true');
    expect(m.api.engine.canMoveColumn('id', 'a', 'before')).toBe(false);
    expect(m.api.engine.canMoveColumn('id', 'n', 'before')).toBe(true);
  });

  it('pasteable false skips the column and keeps its cells', () => {
    const m = mount({
      columns: [
        { key: 'a', title: 'A', width: 100, editable: true, pasteable: false },
        { key: 'n', title: 'N', width: 100, editable: true },
      ],
    });
    let result: { applied: number; skipped: number } | undefined;
    act(() => {
      result = m.api.pasteTSVAt(0, 0, 'Q\t55');
    });
    expect(result).toMatchObject({ applied: 1, skipped: 1 });
    expect(cellText(m, 0, 0)).toBe('x');
    expect(cellText(m, 0, 1)).toBe('55');
  });
});

describe('columnGroupShow', () => {
  const COLS_G: CobaltGridColumn<Rec>[] = [
    { key: 'a', title: 'A', width: 100 },
    { key: 'n', title: 'N', width: 100, groupHeader: 'Sales' },
    { key: 'detail', title: 'Detail', width: 100, groupHeader: 'Sales', columnGroupShow: 'open' },
    { key: 'sum', title: 'Sum', width: 100, groupHeader: 'Sales', columnGroupShow: 'closed' },
  ];
  const shown = (m: Mounted) => state(m).visibleColumns.map((c) => c.key);
  const band = (m: Mounted) => qa(m.container, '.cg-header-band').find((b) => b.textContent === 'Sales') as HTMLElement;

  it('starts open: closed-only columns are hidden', async () => {
    const m = mount({ columns: COLS_G });
    await act(async () => {});
    expect(shown(m)).toEqual(['a', 'n', 'detail']);
  });

  it('collapsing swaps them, and expanding swaps them back', async () => {
    const m = mount({ columns: COLS_G });
    await act(async () => {});
    click(band(m));
    expect(shown(m)).toEqual(['a', 'n', 'sum']);
    click(band(m));
    expect(shown(m)).toEqual(['a', 'n', 'detail']);
  });

  it('a refused collapse leaves the band open even when the engine made a new hidden set', async () => {
    const m = mount({
      columns: COLS_G.filter((c) => c.key !== 'sum'),
      onBeforeAction: (p) => p.action !== 'columnVisibility',
    });
    await act(async () => {});
    click(band(m));
    expect(shown(m)).toEqual(['a', 'n', 'detail']);
    expect(band(m).getAttribute('aria-expanded')).toBe('true');
  });

  it('without the setting a collapsed group keeps its first column, as before', () => {
    const m = mount({
      columns: COLS_G.map(({ columnGroupShow: _s, ...c }) => c),
    });
    click(band(m));
    expect(shown(m)).toEqual(['a', 'n']);
  });
});

describe('autoSizeOptions', () => {
  // jsdom has no canvas: 8 px for each character
  const realContext = HTMLCanvasElement.prototype.getContext;
  beforeAll(() => {
    HTMLCanvasElement.prototype.getContext = (() => ({ font: '', measureText: (t: string) => ({ width: t.length * 8 }) })) as never;
  });
  afterAll(() => {
    HTMLCanvasElement.prototype.getContext = realContext;
  });
  const rows = [...Array.from({ length: 8 }, (_, i) => ({ id: i, a: 'abcd' })), { id: 9, a: 'x'.repeat(60) }];
  const cols: CobaltGridColumn<Rec>[] = [{ key: 'a', title: 'A very long header title', width: 100 }];
  const widthOf = (m: Mounted) => state(m).columnWidths.a;

  it('fits to the header by default', () => {
    const m = mount({ rows, columns: cols });
    act(() => m.api.autoSizeColumns(['a']));
    expect(widthOf(m)).toBe(Math.max('A very long header title'.length * 8 + 56, 60 * 8 + 24) + 2);
  });

  it('skipHeader and ignoreOutliers narrow the fit', () => {
    const m = mount({ rows, columns: [{ ...cols[0], title: 'A very long header title' }] });
    act(() => m.api.autoSizeColumns(['a'], { skipHeader: true, ignoreOutliers: true }));
    expect(widthOf(m)).toBe(4 * 8 + 24 + 2);
  });

  it('measureCell replaces the measure, and undefined keeps it', () => {
    const m = mount({ rows, columns: cols, autoSizeOptions: { skipHeader: true, measureCell: ({ text }) => (text.length > 10 ? 300 : undefined) } });
    act(() => m.api.autoSizeColumns(['a']));
    expect(widthOf(m)).toBe(302);
  });

  it('the grid prop applies to the menu and the api, and a call can override it', () => {
    const m = mount({ rows, columns: cols, autoSizeOptions: { skipHeader: true, ignoreOutliers: true } });
    act(() => m.api.autoSizeColumns(['a']));
    expect(widthOf(m)).toBe(58);
    act(() => m.api.autoSizeColumns(['a'], { ignoreOutliers: false }));
    expect(widthOf(m)).toBe(60 * 8 + 24 + 2);
  });
});

describe('dragToPin and dragToHide', () => {
  const dragEvent = (type: string, el: Element, extra: Record<string, unknown> = {}) => {
    const transfer = { effectAllowed: '', dropEffect: 'move', types: ['application/x-cg-column'], setData: () => undefined, getData: () => '' };
    const ev = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: transfer }, extra);
    act(() => {
      el.dispatchEvent(ev);
    });
    return ev;
  };
  const rect = (el: Element, r: { left: number; right: number; top: number; bottom: number }) => {
    el.getBoundingClientRect = () => ({ ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => ({}) }) as DOMRect;
  };
  const setup = async (props: Partial<Props>) => {
    const m = mount({ columns: [...COLS, { key: 'id', title: 'Id', width: 100 }], ...props });
    const root = q(m.container, '.cg-root') as HTMLElement;
    rect(viewport(m), { left: 0, right: 500, top: 0, bottom: 300 });
    rect(root, { left: 0, right: 500, top: 0, bottom: 300 });
    // The drag code loads on first use
    await act(async () => {});
    return { m, root };
  };

  it('does nothing without the props', async () => {
    const { m, root } = await setup({});
    dragEvent('dragstart', header(m, 'n'));
    dragEvent('dragover', header(m, 'a'), { clientX: 5, clientY: 20 });
    expect(root.className).not.toContain('cg-drag-pin');
    dragEvent('drop', header(m, 'a'), { clientX: 5, clientY: 20 });
    expect(state(m).pinnedColumns.n).toBeUndefined();
  });

  it('pins at the start and end edges, and shows where', async () => {
    const { m, root } = await setup({ dragToPin: true });
    dragEvent('dragstart', header(m, 'n'));
    const over = dragEvent('dragover', header(m, 'a'), { clientX: 10, clientY: 20 });
    expect(over.defaultPrevented).toBe(true);
    expect(root.classList.contains('cg-drag-pin-start')).toBe(true);
    dragEvent('drop', header(m, 'a'), { clientX: 10, clientY: 20 });
    expect(state(m).pinnedColumns.n).toBe('left');
    expect(root.classList.contains('cg-drag-pin-start')).toBe(false);
    dragEvent('dragend', header(m, 'n'), { dataTransfer: { dropEffect: 'move' } });
    dragEvent('dragstart', header(m, 'id'));
    dragEvent('dragover', header(m, 'a'), { clientX: 495, clientY: 20 });
    expect(root.classList.contains('cg-drag-pin-end')).toBe(true);
    dragEvent('drop', header(m, 'a'), { clientX: 495, clientY: 20 });
    expect(state(m).pinnedColumns.id).toBe('right');
  });

  it('mid-grid is an ordinary drag, and a lockPinned column is not pinned', async () => {
    const { m, root } = await setup({ dragToPin: true, columns: [{ key: 'a', title: 'A', width: 100, lockPinned: true }, COLS[1]] });
    dragEvent('dragstart', header(m, 'a'));
    dragEvent('dragover', header(m, 'n'), { clientX: 10, clientY: 20 });
    expect(root.className).not.toContain('cg-drag-pin');
    dragEvent('drop', header(m, 'n'), { clientX: 10, clientY: 20 });
    expect(state(m).pinnedColumns.a).toBeUndefined();
    dragEvent('dragend', header(m, 'a'), { dataTransfer: { dropEffect: 'none' } });
    dragEvent('dragstart', header(m, 'n'));
    dragEvent('dragover', header(m, 'a'), { clientX: 250, clientY: 20 });
    expect(root.className).not.toContain('cg-drag-pin');
  });

  it('hides a column dropped outside the grid, and not one dropped inside it', async () => {
    const { m } = await setup({ dragToHide: true });
    dragEvent('dragstart', header(m, 'n'));
    dragEvent('dragover', header(m, 'a'), { clientX: 250, clientY: 20 });
    dragEvent('dragend', header(m, 'n'), { dataTransfer: { dropEffect: 'none' } });
    expect(state(m).hiddenColumns.has('n')).toBe(false);
    dragEvent('dragstart', header(m, 'n'));
    dragEvent('dragover', document.body, { clientX: 900, clientY: 20 });
    // No drop after the page took the drag is an Escape cancel
    dragEvent('dragend', header(m, 'n'), { dataTransfer: { dropEffect: 'none' } });
    expect(state(m).hiddenColumns.has('n')).toBe(false);
    dragEvent('dragstart', header(m, 'n'));
    dragEvent('dragover', document.body, { clientX: 900, clientY: 20 });
    dragEvent('drop', document.body, { clientX: 900, clientY: 20 });
    dragEvent('dragend', header(m, 'n'), { dataTransfer: { dropEffect: 'move' } });
    expect(state(m).hiddenColumns.has('n')).toBe(true);
  });

  it('keeps the last column and honours lockVisible', async () => {
    const { m } = await setup({ dragToHide: true, columns: [{ key: 'a', title: 'A', width: 100, lockVisible: true }, COLS[1]] });
    dragEvent('dragstart', header(m, 'a'));
    dragEvent('dragover', document.body, { clientX: 900, clientY: 20 });
    dragEvent('drop', document.body, { clientX: 900, clientY: 20 });
    dragEvent('dragend', header(m, 'a'), { dataTransfer: { dropEffect: 'move' } });
    expect(state(m).hiddenColumns.has('a')).toBe(false);
  });
});

describe('wrapHeader, headerOrientation and headerHeight auto', () => {
  const head = (m: Mounted) => q(m.container, '.cg-header') as HTMLElement;
  const realRect = Element.prototype.getBoundingClientRect;
  beforeAll(() => {
    // jsdom has no layout: a wrapped label is 40 px, a vertical one 90 px, and others 0
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const cls = this.className?.toString() ?? '';
      const inVertical = this.parentElement?.className?.toString().includes('cg-header-vertical');
      const height = cls.includes('cg-header-label') && this.closest('[aria-hidden="true"]') ? (inVertical ? 90 : cls.includes('cg-header-wrap') ? 40 : 0) : 0;
      return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: height, width: 0, height, toJSON: () => ({}) } as DOMRect;
    };
  });
  afterAll(() => {
    Element.prototype.getBoundingClientRect = realRect;
  });

  it('marks wrapped and vertical headers', () => {
    const m = mount({
      columns: [
        { key: 'a', title: 'A long title', width: 100, wrapHeader: true },
        { key: 'n', title: 'N', width: 100, headerOrientation: 'vertical' },
        { key: 'id', title: 'Id', width: 100 },
      ],
    });
    expect(q(header(m, 'a'), '.cg-header-label')?.className).toContain('cg-header-wrap');
    expect(header(m, 'n').className).toContain('cg-header-vertical');
    expect(header(m, 'id').className).not.toContain('cg-header-vertical');
    expect(q(header(m, 'id'), '.cg-header-label')?.className).not.toContain('cg-header-wrap');
  });

  it('auto grows the row to the tallest wrapped label, and a number is used as given', async () => {
    const wrapped: CobaltGridColumn<Rec>[] = [{ key: 'a', title: 'A long title', width: 60, wrapHeader: true }, COLS[1]];
    const auto = mount({ columns: wrapped, headerHeight: 'auto' });
    await act(async () => {});
    expect(head(auto).style.getPropertyValue('--cg-header-height')).toBe('54px');
    const fixed = mount({ columns: wrapped, headerHeight: 70 });
    expect(head(fixed).style.getPropertyValue('--cg-header-height')).toBe('70px');
  });

  it('auto follows a vertical label, and sets nothing when no column needs room', async () => {
    const vertical = mount({ columns: [{ key: 'a', title: 'Quarterly total', width: 40, headerOrientation: 'vertical' }, COLS[1]], headerHeight: 'auto' });
    await act(async () => {});
    expect(head(vertical).style.getPropertyValue('--cg-header-height')).toBe('104px');
    const plain = mount({ headerHeight: 'auto' });
    expect(head(plain).style.getPropertyValue('--cg-header-height')).toBe('');
  });
});

describe('headerComponent', () => {
  const custom: CobaltGridColumn<Rec>[] = [
    {
      key: 'a',
      title: 'A',
      width: 160,
      headerComponent: (p) => (
        <span className="mine">
          <b>{p.title}</b>
          <button type="button" className="mine-sort" onClick={(e) => {
              e.stopPropagation();
              p.toggleSort();
            }}>
            sort
          </button>
          {p.sortIndicator}
          {p.menuButton}
        </span>
      ),
    },
    COLS[1],
  ];

  it('draws the component and leaves out the built-in controls', () => {
    const m = mount({ columns: custom });
    const h = header(m, 'a');
    expect(q(h, '.mine b')?.textContent).toBe('A');
    // Only the placed menu button: there is one, inside the component
    expect(qa(h, '.cg-header-menu-btn')).toHaveLength(1);
    expect(q(h, '.mine .cg-header-menu-btn')).not.toBeNull();
    expect(q(header(m, 'n'), '.cg-header-menu-btn')).not.toBeNull();
  });

  it('leaves out what the component does not place', () => {
    const m = mount({
      columns: [{ key: 'a', title: 'A', width: 100, headerComponent: (p) => <i>{p.title}</i> }, COLS[1]],
    });
    expect(q(header(m, 'a'), '.cg-header-menu-btn')).toBeNull();
    click(q(header(m, 'a'), 'i') as HTMLElement);
    expect(state(m).sortModel).toHaveLength(1);
    expect(q(header(m, 'a'), '.cg-sort-indicator')).toBeNull();
  });

  it('toggleSort sorts, the placed indicator shows it, and the menu button opens the menu', () => {
    const m = mount({ columns: custom });
    click(q(header(m, 'a'), '.mine-sort') as HTMLElement);
    expect(state(m).sortModel).toEqual([{ colKey: 'a', direction: 'asc' }]);
    expect(qa(header(m, 'a'), '.cg-sort-indicator')).toHaveLength(1);
    expect(header(m, 'a').getAttribute('aria-sort')).toBe('ascending');
    click(q(header(m, 'a'), '.cg-header-menu-btn') as HTMLElement);
    expect(q(document.body, '.cg-popover')).not.toBeNull();
  });

  it('a column without it is unchanged', () => {
    const m = mount();
    expect(qa(header(m, 'a'), '.cg-header-menu-btn')).toHaveLength(1);
  });
});

describe('api.resetColumns', () => {
  it('puts the layout back, opens collapsed groups and keeps the sort', async () => {
    const m = mount({
      columns: [
        { key: 'a', title: 'A', width: 100 },
        { key: 'n', title: 'N', width: 100, groupHeader: 'Sales' },
        { key: 'detail', title: 'Detail', width: 100, groupHeader: 'Sales', columnGroupShow: 'open' },
        { key: 'sum', title: 'Sum', width: 100, groupHeader: 'Sales', columnGroupShow: 'closed' },
      ],
    });
    await act(async () => {});
    act(() => m.api.engine.setColumnWidth('a', 250));
    act(() => m.api.engine.moveColumn('a', 'n'));
    click(qa(m.container, '.cg-header-band').find((b) => b.textContent === 'Sales') as HTMLElement);
    act(() => m.api.engine.setSortModel([{ colKey: 'a', direction: 'asc' }]));
    act(() => m.api.resetColumns());
    expect(state(m).columnWidths.a).toBe(100);
    expect(state(m).columnOrder[0]).toBe('a');
    expect(state(m).visibleColumns.map((c) => c.key)).toEqual(['a', 'n', 'detail']);
    expect(state(m).sortModel).toHaveLength(1);
    expect(qa(m.container, '.cg-header-band').find((b) => b.textContent === 'Sales')?.getAttribute('aria-expanded')).toBe('true');
  });
});
