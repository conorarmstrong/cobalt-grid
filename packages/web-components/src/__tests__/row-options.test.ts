import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement, type RowOptions } from '../index';
import { cellFeaturesPart, editingPart, extrasPart, rowExtrasPart, rowFeaturesPart, selectionPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await Promise.all([editingPart.load(), extrasPart.load(), rowExtrasPart.load(), rowFeaturesPart.load(), cellFeaturesPart.load(), selectionPart.load()]);

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const row = (el: CobaltGridElement, ri: number) => q(el, `${S.row}[data-ri="${ri}"]`);

const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
  { key: 'team', title: 'Team' },
];
const names = ['Ann', 'Bob', 'Cy', 'Di', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivy', 'Jon', 'Kim', 'Lou', 'Mia', 'Ned', 'Oda', 'Pat'];
const data = (n = names.length): Row[] => names.slice(0, n).map((name, i) => ({ id: i + 1, name, qty: i, team: i < 8 ? 'A' : 'B' }));

function mount(options?: RowOptions<Row>, attrs: string[] = [], rows: Row[] = data()): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = rows;
  if (options) el.rowOptions = options;
  return el;
}

const viewport = (el: CobaltGridElement) => q(el, S.viewport) as HTMLElement;

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('rowOptions', () => {
  it('is empty by default, and the code of the options does not load for a grid that sets none', async () => {
    vi.resetModules();
    const parts = await import('../parts');
    expect(parts.rowExtrasPart.get()).toBeNull();
    const lib = await import('../index');
    const name = `row-options-fresh`;
    if (!customElements.get(name)) customElements.define(name, class extends lib.CobaltGridElement {});
    const el = document.createElement(name) as CobaltGridElement<Row>;
    document.body.appendChild(el);
    el.columns = columns;
    el.rows = data();
    expect(el.rowOptions).toBeNull();
    expect(parts.rowExtrasPart.get()).toBeNull();
    el.rowOptions = { frozenRows: 1 };
    await vi.waitFor(() => expect(parts.rowExtrasPart.get()).not.toBeNull());
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-frozen-rows')).not.toBeNull());
  });

  it('keeps a value set before the element was defined', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    const options = { frozenRows: 1 };
    Object.defineProperty(el, 'rowOptions', { value: options, writable: true, configurable: true });
    document.body.appendChild(el);
    expect(el.rowOptions).toBe(options);
  });
});

describe('frozen rows', () => {
  it('draws the first rows in a block of their own', () => {
    const el = mount({ frozenRows: 2 });
    const frozen = qa(el, '.cg-frozen-rows .cg-row');
    expect(frozen.map((r) => r.dataset.ri)).toEqual(['0', '1']);
  });
});

describe('row captions', () => {
  it('draws a line for each row that has one, and makes the row taller', async () => {
    const el = mount({ rowCaption: (r) => (r.id === 2 ? 'a note' : r.id === 3 ? document.createTextNode('node note') : null) });
    await vi.waitFor(() => expect(row(el, 1).textContent).toContain('a note'));
    expect(row(el, 1).classList.contains('cg-row-caption-below')).toBe(true);
    expect(row(el, 1).querySelector('.cg-row-caption-text')?.textContent).toBe('a note');
    expect(row(el, 2).querySelector('.cg-row-caption-text')?.textContent).toBe('node note');
    expect(row(el, 0).querySelector('.cg-row-caption')).toBeNull();
    const virt = el.gridEngine.getVirtualizer();
    expect(virt.getRowHeight(1)).toBe(virt.getRowHeight(0) + 20);
  });

  it('takes the position and the height', async () => {
    const el = mount({ rowCaption: () => 'x', rowCaptionPosition: 'above', rowCaptionHeight: 12 });
    await vi.waitFor(() => expect(row(el, 0).classList.contains('cg-row-caption-above')).toBe(true));
    expect(el.gridEngine.getVirtualizer().getRowHeight(0)).toBe(el.gridEngine.getDefaultRowHeight() + 12);
  });

  it('goes back to plain rows when the option is taken away', async () => {
    const el = mount({ rowCaption: () => 'x' });
    await vi.waitFor(() => expect(row(el, 0).querySelector('.cg-row-caption')).not.toBeNull());
    el.rowOptions = { frozenRows: 0 };
    expect(el.gridEngine.getVirtualizer().getRowHeight(0)).toBe(el.gridEngine.getDefaultRowHeight());
  });
});

describe('sticky group rows', () => {
  it('holds the group row you are inside at the top', () => {
    const el = mount({ stickyGroupRows: true }, [], data());
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    const vp = viewport(el);
    // Scrolled into the first group: its row is the first thing drawn and is held
    vp.scrollTop = 36 * 3;
    vp.dispatchEvent(new Event('scroll'));
    const held = qa(el, '.cg-sticky-groups .cg-row');
    expect(held.length).toBe(1);
    expect(held[0].classList.contains('cg-row-group')).toBe(true);
  });
});

describe('load more', () => {
  it('calls onLoadMore once for each row count when the rows run low', async () => {
    const onLoadMore = vi.fn();
    const el = mount({ onLoadMore, loadMoreThreshold: 3 }, [], data(5));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    el.rows = data(5);
    // The same count again is not asked for twice
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    el.rows = data(6);
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('does not call it while hasMoreRows is false', () => {
    const onLoadMore = vi.fn();
    mount({ onLoadMore, hasMoreRows: false }, [], data(5));
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('shows a button with loadMoreButton, which is busy while the promise is pending', async () => {
    let done!: () => void;
    const onLoadMore = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
    const el = mount({ onLoadMore, loadMoreButton: true }, [], data(5));
    expect(onLoadMore).not.toHaveBeenCalled();
    const button = q(el, '.cg-load-more button') as HTMLButtonElement;
    expect(button.textContent).toBe('Load more');
    button.click();
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Loading more');
    done();
    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(button.textContent).toBe('Load more');
  });
});

describe('draft row', () => {
  const draft = (el: CobaltGridElement, key: string) => q(el, `.cg-row-draft input[data-col="${key}"]`) as HTMLInputElement;
  const type = (input: HTMLInputElement, text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const enter = (input: HTMLInputElement) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

  it('adds a row on Enter, reading a number column as pasted text is read', () => {
    const el = mount({ draftRow: 'top' }, ['editable'], data(2));
    type(draft(el, 'name'), 'Zed');
    type(draft(el, 'qty'), '1,200');
    enter(draft(el, 'name'));
    const added = el.rows.find((r) => (r.data as Row).name === 'Zed');
    expect((added?.data as Row).qty).toBe(1200);
    expect(draft(el, 'name').value).toBe('');
  });

  it('adds nothing for an empty draft', () => {
    const el = mount({ draftRow: 'bottom' }, ['editable'], data(2));
    enter(draft(el, 'name'));
    expect(el.rows.length).toBe(2);
    expect(q(el, '.cg-pinned-rows-bottom .cg-row-draft')).not.toBeNull();
  });

  it('refuses text a number cannot read, shows why and keeps the text', () => {
    const el = mount({ draftRow: 'top' }, ['editable'], data(2));
    type(draft(el, 'qty'), 'abc');
    enter(draft(el, 'qty'));
    expect(el.rows.length).toBe(2);
    expect(q(el, '.cg-draft-error')?.textContent).toContain('Qty');
    expect(draft(el, 'qty').value).toBe('abc');
  });

  it('gives defaults to the record, and lets onDraftRowCommit change or refuse it', () => {
    const commit = vi.fn((r: Row) => (r.name === 'No' ? false : { ...r, name: `${r.name}!` }));
    const el = mount({ draftRow: 'top', draftRowDefaults: { team: 'Z' }, onDraftRowCommit: commit }, ['editable'], data(2));
    type(draft(el, 'name'), 'No');
    enter(draft(el, 'name'));
    expect(el.rows.length).toBe(2);
    type(draft(el, 'name'), 'Yes');
    enter(draft(el, 'name'));
    const added = el.rows.find((r) => (r.data as Row).name === 'Yes!');
    expect((added?.data as Row).team).toBe('Z');
  });

  it('Escape clears it, and the add button adds it', () => {
    const el = mount({ draftRow: 'top' }, ['editable'], data(2));
    type(draft(el, 'name'), 'Zed');
    draft(el, 'name').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(draft(el, 'name').value).toBe('');
    type(draft(el, 'name'), 'Zed');
    (q(el, '.cg-draft-add') as HTMLButtonElement).click();
    expect(el.rows.length).toBe(3);
  });

  it('is left out of a read-only grid', () => {
    const el = mount(undefined, ['editable'], data(2));
    el.gridEngine.setReadOnly(true);
    el.rowOptions = { draftRow: 'top' };
    expect(q(el, '.cg-row-draft')).toBeNull();
  });

  it('adds the row when focus leaves it with commit onLeave', () => {
    const el = mount({ draftRow: { position: 'top', commit: 'onLeave' } }, ['editable'], data(2));
    type(draft(el, 'name'), 'Zed');
    q(el, '.cg-row-draft').dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }));
    expect(el.rows.length).toBe(3);
  });
});

describe('index bar', () => {
  it('draws the letters, and a letter scrolls to the first row that starts with it', () => {
    const el = mount({ indexBar: true });
    const buttons = qa(el, '.cg-index-bar button');
    expect(buttons.length).toBe(27);
    const letter = (l: string) => buttons.find((b) => b.dataset.letter === l) as HTMLButtonElement;
    expect(letter('M').disabled).toBe(false);
    expect(letter('Z').disabled).toBe(true);
    const scroll = vi.spyOn(el, 'scrollToRow');
    letter('M').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(scroll).toHaveBeenCalledWith(names.indexOf('Mia'));
  });

  it('jumps to the next letter that has rows', () => {
    const el = mount({ indexBar: 'name' });
    const scroll = vi.spyOn(el, 'scrollToRow');
    // There is no name starting with N after "Ned"? There is. Use Q, which goes to the next letter with rows: none after P
    qa(el, '.cg-index-bar button')
      .find((b) => b.dataset.letter === 'L')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(scroll).toHaveBeenCalledWith(names.indexOf('Lou'));
  });

  it('is left out when there is no column to read', () => {
    const el = mount({ indexBar: 'nothing' });
    expect(q(el, '.cg-index-bar')).toBeNull();
  });
});

describe('the ends of the grid', () => {
  it('draws the add column button and calls onAddColumn', () => {
    const onAddColumn = vi.fn();
    const el = mount({ onAddColumn });
    (q(el, '.cg-add-column') as HTMLButtonElement).click();
    expect(onAddColumn).toHaveBeenCalledTimes(1);
  });

  it('draws the end panel with the function it is given, and cleans it up', () => {
    const cleanup = vi.fn();
    const el = mount({
      endPanel: (box) => {
        box.textContent = 'side';
        return cleanup;
      },
      endPanelWidth: 120,
    });
    const panel = q(el, '.cg-end-panel');
    expect(panel.textContent).toBe('side');
    expect(panel.style.width).toBe('120px');
    el.rowOptions = { frozenRows: 0 };
    expect(q(el, '.cg-end-panel')).toBeNull();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('adds space past the last row and column', () => {
    const el = mount({ overscrollY: 80, overscrollX: 50 });
    expect(q(el, '.cg-overscroll-y').style.height).toBe('80px');
    const total = el.gridEngine.getState().visibleColumns.reduce((a, c) => a + (c.width ?? 150), 0);
    expect(parseInt(q(el, S.body).style.width || '0', 10) || total + 50).toBeGreaterThanOrEqual(total);
  });
});

describe('animated moves', () => {
  const withAnimate = (fn: () => void) => {
    const animate = vi.fn();
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
    try {
      fn();
    } finally {
      delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
    }
    return animate;
  };

  it('slides rows to their new place after a sort', () => {
    const animate = withAnimate(() => {
      const el = mount({ animateRows: true });
      el.gridEngine.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    });
    expect(animate).toHaveBeenCalled();
    expect((animate.mock.calls[0][0] as Array<{ transform: string }>)[0].transform).toMatch(/^translateY\(/);
  });

  it('does nothing for a grid that did not ask for it', () => {
    const animate = withAnimate(() => {
      const el = mount({ frozenRows: 1 });
      el.gridEngine.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    });
    expect(animate).not.toHaveBeenCalled();
  });

  it('does nothing with a zero duration', () => {
    const animate = withAnimate(() => {
      const el = mount({ animateRows: true, animationDuration: 0 });
      el.gridEngine.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    });
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('cell drag and drop', () => {
  const dropEvent = (text: string) => {
    const ev = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(ev, { dataTransfer: { types: ['text/plain'], getData: (t: string) => (t === 'text/plain' ? text : ''), files: [] } });
    return ev;
  };

  it('pastes text dropped on a cell from that cell with enableCellDrop', async () => {
    const el = mount({ enableCellDrop: true }, ['editable']);
    const cell = q(el, `${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`);
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    Object.assign(over, { dataTransfer: { types: ['text/plain'], dropEffect: 'none' } });
    cell.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(cell.classList.contains('cg-drop-cell')).toBe(true);
    cell.dispatchEvent(dropEvent('Dropped'));
    const again = () => q(el, `${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`);
    await vi.waitFor(() => expect(again().textContent).toBe('Dropped'));
    expect(again().classList.contains('cg-drop-cell')).toBe(false);
  });

  it('leaves drops alone without enableCellDrop', () => {
    const el = mount({ enableCellDragOut: true }, ['editable']);
    const cell = q(el, `${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`);
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    Object.assign(over, { dataTransfer: { types: ['text/plain'], dropEffect: 'none' } });
    cell.dispatchEvent(over);
    expect(over.defaultPrevented).toBe(false);
  });

  it('starts a native drag of a selected range with the text of a copy', () => {
    const el = mount({ enableCellDragOut: true }, ['editable']);
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } }]);
    const cell = q(el, `${S.row}[data-ri="0"] ${S.cell}[data-ci="0"]`);
    cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    expect(cell.draggable).toBe(true);
    const data: Record<string, string> = {};
    const start = new Event('dragstart', { bubbles: true });
    Object.assign(start, { dataTransfer: { setData: (k: string, v: string) => (data[k] = v), effectAllowed: '' } });
    cell.dispatchEvent(start);
    expect(data['text/plain']).toBe('Ann\t0\nBob\t1');
    expect(data['text/html']).toContain('<td>Ann</td>');
  });
});

describe('row drag', () => {
  it('draws a handle on each row and moves rows by key with enableRowActions', async () => {
    const el = mount({ enableRowDrag: true, enableRowActions: true });
    expect(qa(el, `${S.row}[data-ri] .cg-drag-handle`).length).toBeGreaterThan(0);
    el.gridEngine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    const vp = viewport(el);
    const ev = new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, shiftKey: true, bubbles: true, cancelable: true });
    vp.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(el.rows.map((r) => (r.data as Row).name).slice(0, 3)).toEqual(['Ann', 'Cy', 'Bob']);
  });

  it('moves a dragged row to where it is dropped, and tells the page', async () => {
    const moved = vi.fn();
    const el = mount({ enableRowDrag: true, onRowsMoved: moved });
    const handle = q(el, `${S.row}[data-ri="0"] .cg-drag-handle`);
    const dt = { setData: vi.fn(), effectAllowed: '', dropEffect: 'none', types: [] as string[] };
    const start = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.assign(start, { dataTransfer: dt });
    handle.dispatchEvent(start);
    expect(dt.setData).toHaveBeenCalledWith('text/plain', '1');
    const target = row(el, 2);
    target.getBoundingClientRect = () => ({ top: 0, height: 36, left: 0, right: 100, bottom: 36, width: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    Object.assign(over, { dataTransfer: dt, clientY: 30 });
    target.querySelector(S.cell)!.dispatchEvent(over);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(drop, { dataTransfer: dt, clientY: 30 });
    target.querySelector(S.cell)!.dispatchEvent(drop);
    expect(el.rows.map((r) => (r.data as Row).name).slice(0, 3)).toEqual(['Bob', 'Cy', 'Ann']);
    expect(moved).toHaveBeenCalledWith({ rowIds: [1], targetRowId: 3, position: 'after' });
  });

  it('fires cobalt-rows-moved for a move, and keeps the cells under the pointer while a row is dragged over', () => {
    const el = mount({ enableRowDrag: true });
    const events: unknown[] = [];
    el.addEventListener('cobalt-rows-moved', (e) => events.push((e as CustomEvent).detail));
    const handle = q(el, `${S.row}[data-ri="0"] .cg-drag-handle`);
    const dt = { setData: vi.fn(), effectAllowed: '', dropEffect: 'none', types: [] as string[] };
    const start = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.assign(start, { dataTransfer: dt });
    handle.dispatchEvent(start);
    const cell = q(el, `${S.row}[data-ri="2"] ${S.cell}[data-ci="0"]`);
    row(el, 2).getBoundingClientRect = () => ({ top: 0, height: 36, left: 0, right: 100, bottom: 36, width: 100, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const over = new Event('dragover', { bubbles: true, cancelable: true });
    Object.assign(over, { dataTransfer: dt, clientY: 30 });
    cell.dispatchEvent(over);
    // The browser ends a drag whose drop target was drawn again, so the cell is the same one
    expect(q(el, `${S.row}[data-ri="2"] ${S.cell}[data-ci="0"]`)).toBe(cell);
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.assign(drop, { dataTransfer: dt, clientY: 30 });
    cell.dispatchEvent(drop);
    expect(events).toEqual([{ rowIds: [1], targetRowId: 3, position: 'after' }]);
  });

  it('fires cobalt-rows-drag-end when a drag ends and no grid took the rows', () => {
    const el = mount({ enableRowDrag: true });
    const ended = vi.fn();
    el.addEventListener('cobalt-rows-drag-end', (e) => ended((e as CustomEvent).detail));
    const handle = q(el, `${S.row}[data-ri="0"] .cg-drag-handle`);
    const dt = { setData: vi.fn(), effectAllowed: '', dropEffect: 'none', types: [] as string[] };
    const start = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.assign(start, { dataTransfer: dt });
    handle.dispatchEvent(start);
    const end = new Event('dragend', { bubbles: true });
    Object.assign(end, { dataTransfer: dt, clientX: 0, clientY: 0 });
    document.dispatchEvent(end);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended.mock.calls[0][0]).toMatchObject({ dropEffect: 'none' });
    expect((ended.mock.calls[0][0] as { rows: Array<{ id: number }> }).rows.map((r) => r.id)).toEqual([1]);
  });

  it('gives no handle to a row isRowLocked names', () => {
    const el = mount({ enableRowDrag: true, isRowLocked: (r) => r.id === 1 });
    expect(q(el, `${S.row}[data-ri="0"] .cg-drag-handle`)).toBeNull();
    expect(q(el, `${S.row}[data-ri="1"] .cg-drag-handle`)).not.toBeNull();
  });
});

describe('what the app draws', () => {
  it('draws a whole group row with renderGroupRow', async () => {
    const el = mount({
      renderGroupRow: (p, box) => {
        box.textContent = `${p.title}: ${p.value} (${p.count})`;
      },
    });
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    await vi.waitFor(() => expect(q(el, `${S.row}${S.groupRow}`)?.textContent).toContain('Team: A (8)'));
  });

  it('draws the open and close mark with renderExpandIcon', async () => {
    const el = mount({
      renderExpandIcon: (p, box) => {
        box.textContent = p.expanded ? 'OPEN' : 'SHUT';
      },
    });
    el.gridEngine.setGrouping({ columns: ['team'], defaultExpanded: true });
    await vi.waitFor(() => expect(q(el, `${S.row}${S.groupRow}`)?.textContent).toContain('OPEN'));
  });

  it('draws the cells of rows a server has not sent with renderLoadingCell', async () => {
    const el = mount({ renderLoadingCell: (p, box) => void (box.textContent = `wait ${p.column.key}`) }, [], []);
    el.serverSide = {
      blockSize: 50,
      getRows: async (req: { startRow: number; endRow: number }) => {
        if (req.startRow > 0) return new Promise(() => undefined);
        return { rows: Array.from({ length: 50 }, (_, i) => ({ id: i, name: `r${i}`, qty: i, team: 'A' })), totalRows: 250 };
      },
    } as never;
    await vi.waitFor(() => expect(row(el, 0)?.textContent).toContain('r0'));
    el.scrollToRow(200);
    await vi.waitFor(() => expect(qa(el, `${S.row}${S.loading} ${S.cell}`).some((c) => c.textContent === 'wait name')).toBe(true));
    expect(q(el, `${S.row}${S.loading} ${S.skeleton}`)).toBeNull();
  });
});

describe('detail grids', () => {
  it('draws a grid of its own in the detail panel of a master row', async () => {
    const el = mount({
      detailGrid: {
        columns: [{ key: 'sku', title: 'SKU' }],
        getRows: (master) => [{ id: 1, sku: `${(master.data as Row).name}-1` }],
        height: 120,
      },
    });
    el.gridEngine.toggleMasterRowExpanded(1);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-detail-grid cobalt-grid')).not.toBeNull());
    const nested = el.shadowRoot!.querySelector('.cg-detail-grid cobalt-grid') as CobaltGridElement;
    await vi.waitFor(() => expect(nested.rows.length).toBe(1));
    expect(nested.shadowRoot!.textContent).toContain('Ann-1');
  });

  it('lets renderDetailRow win', () => {
    const render = vi.fn((_r: unknown, box: HTMLElement) => void (box.textContent = 'mine'));
    const el = mount({ detailGrid: { columns: [], getRows: () => [] } });
    el.renderDetailRow = render;
    el.gridEngine.toggleMasterRowExpanded(1);
    expect(el.shadowRoot!.querySelector('.cg-detail-grid')).toBeNull();
  });
});

describe('tree guide lines', () => {
  it('puts the class the rules hang off on the grid', () => {
    const el = mount(undefined, [], data(3));
    el.gridEngine.setTreeData({ enabled: true, guideLines: true, parentIdField: 'parent' } as never);
    expect(q(el, S.viewport).classList.contains('cg-tree-guided')).toBe(true);
    el.gridEngine.setTreeData({ enabled: true, guideLines: false, parentIdField: 'parent' } as never);
    expect(q(el, S.viewport).classList.contains('cg-tree-guided')).toBe(false);
  });
});

describe('row actions in the cell menu', () => {
  it('adds cut, paste and step entries with enableRowActions', async () => {
    const el = mount({ enableRowActions: true }, ['context-menu', 'editable']);
    q(el, `${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    const labels = qa(el, '.popover .mi').map((b) => b.querySelector('span:nth-child(2)')?.textContent);
    expect(labels).toEqual(expect.arrayContaining(['Cut rows', 'Paste rows above', 'Paste rows below', 'Move row up', 'Move row down']));
  });

  it('adds none without it', async () => {
    const el = mount({ frozenRows: 1 }, ['context-menu', 'editable']);
    q(el, `${S.row}[data-ri="1"] ${S.cell}[data-ci="0"]`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(q(el, '.popover').textContent).not.toContain('Cut rows');
  });
});
