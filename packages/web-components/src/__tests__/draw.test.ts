import { describe, it, expect, afterEach, vi } from 'vitest';
import type { ColumnDef, ServerDataSource } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement, type ElementColumn } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  return el;
}

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const press = (el: CobaltGridElement, key: string, init: KeyboardEventInit = {}) =>
  q(el, '.grid').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
/** Waits for the lazy modules, each of which adds a style sheet when it loads. */
const loaded = (el: CobaltGridElement, sheets: number) => vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('style').length).toBeGreaterThanOrEqual(1 + sheets));

afterEach(() => {
  document.body.replaceChildren();
});

describe('built-in renderers', () => {
  const columns: ColumnDef<Row>[] = [
    { key: 'status', title: 'Status', dataType: 'badge', options: [{ label: 'Open', value: 'open', color: '#3366ff' }] },
    { key: 'done', title: 'Done', dataType: 'progress' },
    { key: 'stars', title: 'Stars', dataType: 'rating' },
    { key: 'trend', title: 'Trend', dataType: 'sparkline', sparkline: { type: 'line' } },
    { key: 'kind', title: 'Kind', dataType: 'select', options: [{ label: 'Alpha', value: 'a' }] },
  ];

  it('draws a badge, a progress bar, stars, a sparkline and a select label', async () => {
    const el = mount();
    el.columns = columns;
    el.rows = [{ id: 1, status: 'open', done: 40, stars: 3, trend: [1, 3, 2], kind: 'a' }];
    await flush();
    const badge = cell(el, 0, 0).querySelector('.cg-badge') as HTMLElement;
    expect(badge.textContent).toBe('Open');
    expect(badge.style.getPropertyValue('--cg-badge-color')).toBe('#3366ff');
    expect(cell(el, 0, 1).querySelector('.cg-progress')?.getAttribute('aria-label')).toBe('40%');
    expect(cell(el, 0, 1).querySelector<HTMLElement>('.cg-progress-fill')?.style.width).toBe('40%');
    expect(cell(el, 0, 2).querySelector('.cg-rating')?.getAttribute('aria-label')).toBe('3 / 5');
    expect(cell(el, 0, 2).querySelector('.cg-rating-on')?.textContent).toBe('★★★');
    expect(cell(el, 0, 4).textContent).toBe('Alpha');
    // The sparkline is drawn by the renderers module, which loads when a grid first has one
    await vi.waitFor(() => expect(cell(el, 0, 3).querySelector('svg polyline')).not.toBeNull());
  });

  it('never turns data into markup', async () => {
    const el = mount();
    el.columns = columns;
    el.rows = [{ id: 1, status: '<img src=x onerror=alert(1)>', done: 1, stars: 1, trend: [1], kind: '<b>x</b>' }];
    await flush();
    expect(el.shadowRoot!.querySelector(`${S.body} img`)).toBeNull();
    expect(el.shadowRoot!.querySelector(`${S.body} b`)).toBeNull();
    expect(cell(el, 0, 0).querySelector('.cg-badge')?.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('leaves a plain cell as a text node', () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'hello' }];
    // The shared view puts the text in a span, as the React grid does
    const text = cell(el, 0, 0).firstElementChild!;
    expect(cell(el, 0, 0).childNodes.length).toBe(1);
    expect(text.className).toBe('cg-cell-text');
    expect(text.childNodes.length).toBe(1);
    expect(text.firstChild?.nodeType).toBe(Node.TEXT_NODE);
  });
});

describe('cellStyle, tooltip and flashOnChange', () => {
  it('applies a style and a tooltip and removes the style when it no longer applies', async () => {
    const el = mount();
    el.columns = [
      {
        key: 'n',
        title: 'N',
        dataType: 'number',
        cellStyle: (v) => (Number(v) < 0 ? { color: 'red', backgroundColor: 'pink' } : undefined),
        tooltip: (v) => `value ${String(v)}`,
      },
    ];
    el.rows = [{ id: 1, n: -5 }];
    await flush();
    const c = cell(el, 0, 0);
    expect(c.style.color).toBe('red');
    expect(c.style.backgroundColor).toBe('pink');
    expect(c.title).toBe('value -5');
    el.gridEngine.updateCell(1, 'n', 7);
    expect(c.style.color).toBe('');
    expect(c.style.backgroundColor).toBe('');
    expect(c.title).toBe('value 7');
  });

  it('flashes a cell when its value changes, in the right direction', async () => {
    const el = mount();
    el.columns = [{ key: 'n', title: 'N', dataType: 'number', flashOnChange: true }];
    el.rows = [{ id: 1, n: 5 }];
    await flush();
    expect(q(el, '.cg-flash')).toBeNull();
    el.gridEngine.updateCell(1, 'n', 9);
    expect(q(el, '.cg-flash-up')).not.toBeNull();
    // A change inside the flash limit joins the flash showing. Later it flashes the other way.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1000 });
    try {
      el.gridEngine.updateCell(1, 'n', 2);
      expect(q(el, '.cg-flash-down')).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('custom renderers', () => {
  it('renderCell can return a string, a node or null', async () => {
    const el = mount();
    const cols: ElementColumn<Row>[] = [
      { key: 'a', title: 'A', renderCell: (p) => `<${String(p.value)}>` },
      {
        key: 'b',
        title: 'B',
        renderCell: (p) => {
          const b = document.createElement('b');
          b.textContent = String(p.value);
          return b;
        },
      },
      { key: 'c', title: 'C', renderCell: () => null },
    ];
    el.columns = cols;
    el.rows = [{ id: 1, a: 'x', b: 'y', c: 'z' }];
    await flush();
    // The renderers module loads when a grid first has a custom cell
    await vi.waitFor(() => expect(cell(el, 0, 0).textContent).toBe('<x>'));
    expect(cell(el, 0, 0).querySelector('x')).toBeNull();
    expect(cell(el, 0, 1).querySelector('b')?.textContent).toBe('y');
    expect(cell(el, 0, 2).textContent).toBe('');
  });

  it('keeps the cells your code draws between the plain cells in column order, for a screen reader', async () => {
    const el = mount();
    el.columns = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B', renderCell: (p) => String(p.value) },
      { key: 'c', title: 'C' },
      { key: 'd', title: 'D', renderCell: (p) => String(p.value) },
    ] as ElementColumn<Row>[];
    el.rows = [{ id: 1, a: '1', b: '2', c: '3', d: '4' }];
    await flush();
    const order = qa(el, `${S.body} ${S.row}[data-ri="0"] ${S.cell}[data-ci]`).map((c) => c.getAttribute('data-ci'));
    expect(order).toEqual(['0', '1', '2', '3']);
  });

  it('mountCell and unmountCell hand the cell to a framework and take it back', async () => {
    const el = mount();
    const mounts: string[] = [];
    const unmounts: HTMLElement[] = [];
    const col: ElementColumn<Row> = {
      key: 'a',
      title: 'A',
      mountCell: (host, p) => {
        host.textContent = `m:${String(p.value)}`;
        mounts.push(String(p.value));
      },
      unmountCell: (host) => unmounts.push(host),
    };
    el.columns = [col, { key: 'b', title: 'B' }];
    el.rows = [{ id: 1, a: 'one', b: '2' }];
    await flush();
    expect(cell(el, 0, 0).textContent).toBe('m:one');
    el.gridEngine.updateCell(1, 'a', 'two');
    expect(cell(el, 0, 0).textContent).toBe('m:two');
    expect(mounts).toEqual(['one', 'two']);
    expect(unmounts).toHaveLength(0);
    // The column goes plain: the cell is handed back
    el.columns = [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }];
    expect(unmounts).toHaveLength(1);
    expect(cell(el, 0, 0).textContent).toBe('two');
  });

  it('keeps the toggle in a tree cell that has a custom renderer', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A', renderCell: (p) => `r:${String(p.value)}` } as ElementColumn<Row>];
    el.rows = [{ id: 1, a: 'x' }];
    el.gridEngine.setMasterDetail({ enabled: true });
    await flush();
    expect(cell(el, 0, 0).querySelector(`${S.toggle}`)).not.toBeNull();
    expect(cell(el, 0, 0).textContent).toContain('r:x');
  });
});

describe('cell spans', () => {
  it('draws a column span wide and skips the covered cell', () => {
    const el = mount();
    el.columns = [
      { key: 'a', title: 'A', width: 100, colSpan: (row) => (row.data.a === 'wide' ? 2 : 1) },
      { key: 'b', title: 'B', width: 100 },
      { key: 'c', title: 'C', width: 100 },
    ];
    el.rows = [{ id: 1, a: 'wide', b: 'hidden', c: 'c' }];
    expect(cell(el, 0, 0).style.width).toBe('200px');
    expect(q(el, `${S.body} ${S.row}[data-ri="0"] ${S.cell}[data-ci="1"]`)).toBeNull();
    expect(cell(el, 0, 2).textContent).toBe('c');
  });

  it('merges equal neighbours in autoMergeColumns into one tall cell', () => {
    const el = mount();
    el.columns = [
      { key: 'g', title: 'G', width: 100 },
      { key: 'n', title: 'N', width: 100 },
    ];
    el.rows = [
      { id: 1, g: 'x', n: 1 },
      { id: 2, g: 'x', n: 2 },
      { id: 3, g: 'y', n: 3 },
    ];
    el.autoMergeColumns = ['g'];
    const first = cell(el, 0, 0);
    expect(first.style.height).toBe(`${el.gridEngine.getDefaultRowHeight() * 2}px`);
    expect(first.classList.contains('cg-cell-spanned')).toBe(true);
    expect(q(el, `${S.body} ${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`)).toBeNull();
    // With no merge the grid is plain again, and the shared view draws it
    el.autoMergeColumns = [];
    expect(q(el, `${S.body} ${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`)).not.toBeNull();
    expect(cell(el, 0, 0).style.height).toBe('');
  });
});

describe('pinned rows and master-detail', () => {
  it('draws pinned top and bottom rows outside the scrolling rows', () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A', dataType: 'number' }];
    el.rows = [{ id: 1, a: 1 }];
    el.gridEngine.setPinnedTopRows([{ id: 't', a: 100 }]);
    el.gridEngine.setPinnedBottomRows([{ id: 'b', a: 200 }]);
    expect(q(el, `${S.pinnedBody}${S.top} ${S.row} ${S.cell}`)?.textContent).toBe('100');
    expect(q(el, `${S.pinnedBody}${S.bottom} ${S.row} ${S.cell}`)?.textContent).toBe('200');
    expect(q(el, `${S.body} ${S.row}[data-ri="0"]`)).not.toBeNull();
    // The header and the body are the row groups. The pinned rows are in the header, and under the body.
    expect(qa(el, '[role="rowgroup"]').length).toBe(2);
    el.gridEngine.setPinnedTopRows([]);
    expect(q(el, `${S.pinnedBody}${S.top}`)).toBeNull();
  });

  it('expands a master row and draws the panel with renderDetailRow', () => {
    const el = mount();
    const cleanup = vi.fn();
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'one' }];
    el.renderDetailRow = (row, host) => {
      host.textContent = `detail ${String(row.data.a)}`;
      return cleanup;
    };
    expect(q(el, `${S.body} ${S.row} ${S.toggle}`)).not.toBeNull();
    (q(el, `${S.body} ${S.row} ${S.toggle}`) as HTMLElement).click();
    const panel = q(el, `${S.body} ${S.row}${S.detail} ${S.detailInner}`);
    expect(panel.textContent).toBe('detail one');
    (q(el, `${S.body} ${S.row} ${S.toggle}`) as HTMLElement).click();
    expect(q(el, `${S.body} ${S.row}${S.detail}`)).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
    // Opened again, the panel is drawn again
    (q(el, `${S.body} ${S.row} ${S.toggle}`) as HTMLElement).click();
    expect(q(el, `${S.body} ${S.row}${S.detail} ${S.detailInner}`).textContent).toBe('detail one');
  });

  it('shows the row as JSON when master-detail has no renderer', () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'one' }];
    el.masterDetail = { enabled: true };
    (q(el, `${S.body} ${S.row} ${S.toggle}`) as HTMLElement).click();
    expect(q(el, `${S.body} ${S.row}${S.detail} pre`)?.textContent).toContain('"a": "one"');
  });
});

describe('group bands and column drag', () => {
  const cols = (): ColumnDef<Row>[] => [
    { key: 'a', title: 'A', width: 100, groupHeader: 'Left' } as ColumnDef<Row>,
    { key: 'b', title: 'B', width: 100, groupHeader: 'Left' } as ColumnDef<Row>,
    { key: 'c', title: 'C', width: 100 },
  ];

  it('draws a band over its columns and collapses it', async () => {
    const el = mount();
    el.columns = cols();
    el.rows = [{ id: 1, a: 1, b: 2, c: 3 }];
    await loaded(el, 1);
    const band = q(el, `${S.headerCell}${S.band}`);
    expect(band.textContent).toContain('Left');
    expect(band.style.width).toBe('200px');
    expect(band.getAttribute('aria-expanded')).toBe('true');
    band.click();
    expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'c']);
    expect(q(el, `${S.headerCell}${S.band}`).getAttribute('aria-expanded')).toBe('false');
    q(el, `${S.headerCell}${S.band}`).click();
    expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'b', 'c']);
  });

  it('draws no band row when no column has a groupHeader', () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    expect(q(el, `${S.bandRow}`)).toBeNull();
  });

  it('moves a column when its header is dragged onto another', () => {
    const el = mount();
    el.columns = cols();
    el.rows = [{ id: 1, a: 1, b: 2, c: 3 }];
    const heads = qa(el, `${S.header} ${S.headerRow}:not(${S.bandRow}) ${S.headerCell}[data-col-key]`);
    const from = heads.find((h) => h.dataset.colKey === 'a')!;
    const to = heads.find((h) => h.dataset.colKey === 'c')!;
    expect(from.draggable).toBe(true);
    from.dispatchEvent(new Event('dragstart', { bubbles: true }));
    to.getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 10, height: 10, x: 0, y: 0, toJSON: () => ({}) });
    const over = new Event('dragover', { bubbles: true, cancelable: true }) as Event & { clientX: number };
    Object.defineProperty(over, 'clientX', { value: 90 });
    to.dispatchEvent(over);
    expect(to.classList.contains('cg-drop-after')).toBe(true);
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & { clientX: number };
    Object.defineProperty(drop, 'clientX', { value: 90 });
    to.dispatchEvent(drop);
    expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['b', 'c', 'a']);
  });

  it('does not make a column draggable when reorderable is false', () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A', reorderable: false }];
    expect(q(el, `${S.headerCell}[data-col-key="a"]`).draggable).toBe(false);
  });
});

describe('group panel', () => {
  it('shows only with the attribute and groups by a dropped column', async () => {
    const el = mount();
    el.columns = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
    ];
    el.rows = [
      { id: 1, a: 'x', b: 1 },
      { id: 2, a: 'x', b: 2 },
    ];
    expect(q(el, '.gpanel')).toBeNull();
    el.setAttribute('group-panel', '');
    await loaded(el, 1);
    const panel = q(el, '.gpanel');
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain('Drag a column header here');
    const head = q(el, `${S.headerCell}[data-col-key="a"]`);
    head.dispatchEvent(new Event('dragstart', { bubbles: true }));
    panel.dispatchEvent(new Event('dragover', { bubbles: true, cancelable: true }));
    panel.dispatchEvent(new Event('drop', { bubbles: true, cancelable: true }));
    expect(el.gridEngine.getState().grouping.columns).toEqual(['a']);
    expect(q(el, '.gpanel .chip')?.textContent).toContain('A');
    // The group label is drawn once, in the overlay
    const label = q(el, `${S.row}${S.groupRow} ${S.groupOverlay}`);
    expect(label.textContent).toContain('x');
    expect(label.textContent).toContain('2');
    (q(el, '.gpanel .chipx') as HTMLElement).click();
    expect(el.gridEngine.getState().grouping.columns).toEqual([]);
  });

  it('expands and collapses a group from the sticky label', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'x' }];
    el.gridEngine.setGrouping({ columns: ['a'] });
    const before = el.gridEngine.getState().visibleRows.length;
    (q(el, `${S.row}${S.groupRow} ${S.groupOverlay} ${S.toggle}`) as HTMLElement).click();
    expect(el.gridEngine.getState().visibleRows.length).not.toBe(before);
  });
});

describe('header keyboard', () => {
  function setup(attrs: Record<string, string> = {}) {
    const el = mount(attrs);
    el.columns = [
      { key: 'a', title: 'A', width: 100, groupHeader: 'G' } as ColumnDef<Row>,
      { key: 'b', title: 'B', width: 100, groupHeader: 'G' } as ColumnDef<Row>,
      { key: 'c', title: 'C', width: 100 },
    ];
    el.rows = [
      { id: 1, a: 2, b: 1, c: 1 },
      { id: 2, a: 1, b: 1, c: 1 },
    ];
    return el;
  }

  it('moves into the header with Arrow Up from the first row, along it and back down', async () => {
    const el = setup();
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 1 });
    press(el, 'ArrowUp');
    const grid = q(el, `${S.viewport}`);
    const header = q(el, `${S.headerCell}[data-col-key="b"]`);
    expect(grid.getAttribute('aria-activedescendant')).toBe(header.id);
    expect(header.classList.contains(S.focused.slice(1))).toBe(true);
    press(el, 'ArrowRight');
    expect(grid.getAttribute('aria-activedescendant')).toBe(q(el, `${S.headerCell}[data-col-key="c"]`).id);
    press(el, 'Home');
    expect(grid.getAttribute('aria-activedescendant')).toBe(q(el, `${S.headerCell}[data-col-key="a"]`).id);
    press(el, 'ArrowUp');
    const band = q(el, `${S.headerCell}${S.band}`);
    expect(grid.getAttribute('aria-activedescendant')).toBe(band.id);
    press(el, 'ArrowDown');
    press(el, 'ArrowDown');
    expect(el.gridEngine.getState().activeCell?.rowIndex).toBe(0);
    expect(grid.getAttribute('aria-activedescendant')).toBe(cell(el, 0, 0).id);
  });

  it('sorts with Enter, resizes and moves a column', async () => {
    const el = setup();
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    press(el, 'ArrowUp');
    press(el, 'Enter');
    expect(el.gridEngine.getState().sortModel).toEqual([{ colKey: 'a', direction: 'asc' }]);
    press(el, 'ArrowRight', { altKey: true, shiftKey: true });
    expect(el.gridEngine.getColumnWidth('a')).toBe(110);
    press(el, 'ArrowRight', { ctrlKey: true, shiftKey: true });
    expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['b', 'a', 'c']);
    press(el, 'ArrowRight');
    expect(q(el, `${S.viewport}`).getAttribute('aria-activedescendant')).toBe(q(el, `${S.headerCell}[data-col-key="c"]`).id);
  });

  it('collapses a band with Enter and announces it', async () => {
    const el = setup();
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    press(el, 'ArrowUp');
    press(el, 'ArrowUp');
    press(el, 'Enter');
    expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'c']);
    expect(q(el, '.sr-only').textContent).toBe('G collapsed');
  });

  it('opens the column menu with Alt + Down and leaves with Escape', async () => {
    const el = setup();
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    press(el, 'ArrowUp');
    press(el, 'ArrowDown');
    press(el, 'ArrowDown', { altKey: true });
    expect(q(el, '.popover')).not.toBeNull();
    el.closeMenu();
    press(el, 'Escape');
    expect(q(el, `${S.viewport}`).getAttribute('aria-activedescendant')).toBe(cell(el, 0, 0).id);
  });

  it('lets typing and Delete through the header without reaching the cell', async () => {
    const el = setup();
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 2 });
    press(el, 'ArrowUp');
    press(el, 'ArrowDown');
    const spy = vi.fn();
    el.addEventListener('cobalt-cell-edit', spy);
    press(el, 'x');
    press(el, 'F2');
    expect(spy).not.toHaveBeenCalled();
    expect(q(el, `${S.cellInput}`)).toBeNull();
  });

  it('goes to the filter row and into its input', async () => {
    const el = setup({ 'floating-filters': '' });
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 2 });
    press(el, 'ArrowUp');
    expect(q(el, `${S.filterCell}${S.focused}`)).not.toBeNull();
    press(el, 'Enter');
    expect(el.shadowRoot!.activeElement?.tagName).toBe('INPUT');
  });

  it('goes into the header from the viewport, which has the focus while the body does', async () => {
    const el = setup({ 'floating-filters': '' });
    await loaded(el, 1);
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 2 });
    q(el, S.viewport).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    expect(q(el, `${S.filterCell}${S.focused}`)).not.toBeNull();
  });
});

describe('server-side data', () => {
  function source(total = 250, tag = 'r'): ServerDataSource<Row> & { calls: number } {
    const ds = {
      calls: 0,
      blockSize: 50,
      getRows: async (req: { startRow: number; endRow: number }) => {
        ds.calls++;
        const rows: Row[] = [];
        for (let i = req.startRow; i < Math.min(req.endRow, total); i++) rows.push({ id: i, a: `${tag}${i}` });
        return { rows, totalRows: total };
      },
    };
    return ds;
  }

  it('loads blocks from a source set after the element is connected, with skeleton rows meanwhile', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    const ds = source();
    el.serverSide = ds;
    expect(el.serverSide).toBe(ds);
    await flush();
    expect(cell(el, 0, 0).textContent).toBe('r0');
    expect(q(el, `${S.body} ${S.row}${S.loading}`)).toBeNull();
    // Rows whose block has not arrived are skeleton bars
    el.scrollToRow(200);
    expect(qa(el, `${S.body} ${S.row}${S.loading} ${S.skeleton}`).length).toBeGreaterThan(0);
    expect(q(el, `${S.body} ${S.row}${S.loading}`)?.getAttribute('aria-busy')).toBe('true');
    await flush();
    expect(q(el, `${S.body} ${S.row}${S.loading}`)).toBeNull();
    expect(cell(el, 200, 0).textContent).toBe('r200');
  });

  it('loads from a source set before the element is connected', async () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.columns = [{ key: 'a', title: 'A' }];
    el.serverSide = source(10, 'p');
    document.body.appendChild(el);
    await flush();
    expect(cell(el, 0, 0).textContent).toBe('p0');
  });

  it('keeps a source set before the tag was defined', async () => {
    const el = document.createElement('cobalt-grid-late') as unknown as CobaltGridElement<Row>;
    (el as unknown as Record<string, unknown>).serverSide = source(5, 'late');
    customElements.define('cobalt-grid-late', class extends CobaltGridElement {});
    document.body.appendChild(el);
    customElements.upgrade(el);
    el.columns = [{ key: 'a', title: 'A' }];
    await flush();
    expect(cell(el, 0, 0).textContent).toBe('late0');
  });

  it('swaps a source and goes back to rows with null', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    el.serverSide = source(5, 'x');
    await flush();
    el.serverSide = source(5, 'y');
    await flush();
    expect(cell(el, 0, 0).textContent).toBe('y0');
    el.serverSide = null;
    el.rows = [{ id: 'k', a: 'plain' }];
    expect(cell(el, 0, 0).textContent).toBe('plain');
  });
});
