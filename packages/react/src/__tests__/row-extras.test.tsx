import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { indexLetter, indexTarget } from '../components/grid/rowExtras.js';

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
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  {
    key: 'qty',
    title: 'Qty',
    dataType: 'number' as const,
    width: 80,
    editable: true,
    validators: [(v: unknown) => (typeof v === 'number' && v < 0 ? 'Qty cannot be negative' : true)],
  },
];
const NAMES = ['Ada', 'Bea', 'Cal', 'Cy', 'Dee', 'Eve', 'Flo', 'Gus'];
const rowsOf = (n = NAMES.length): Rec[] => Array.from({ length: n }, (_, i) => ({ id: `r${i + 1}`, name: NAMES[i] ?? `Z${i}`, qty: i }));

function mount(props: Partial<Props> = {}, rows: Rec[] = rowsOf()) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  const render = (p: Partial<Props>) =>
    act(() =>
      root.render(
        <CobaltGrid<Rec> rows={rows} columns={COLUMNS} getRowId={(d) => d.id as string} rowHeight={30} {...p} onGridReady={(a) => (api = a)} />
      )
    );
  render(props);
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec>, rerender: render };
}

const ids = (m: { api: () => CobaltGridApi<Rec> }) => m.api().engine.getState().rawRows.map((r) => r.id).join(',');
const q = (root: ParentNode, sel: string) => root.querySelector<HTMLElement>(sel);
const qa = (root: ParentNode, sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
const texts = (c: HTMLElement, sel: string) => qa(c, sel).map((r) => r.textContent);

function typeInto(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const press = (el: Element, key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });

describe('frozen rows', () => {
  it('draws the first rows in their own block, and the rest in the body', () => {
    const m = mount({ frozenRows: 2 });
    expect(texts(m.container, '.cg-frozen-rows .cg-row').map((t) => t?.slice(0, 3))).toEqual(['Ada', 'Bea']);
    expect(qa(m.container, '.cg-body-rows .cg-row')).toHaveLength(6);
    expect(qa(m.container, '.cg-frozen-rows .cg-row')).toHaveLength(2);
  });

  it('keeps the rows in the data, so they select and take the active cell', () => {
    const m = mount({ frozenRows: 1 });
    expect(m.api().engine.getState().visibleRows).toHaveLength(8);
    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    expect(q(m.container, '.cg-frozen-rows [data-ri="0"] [data-ci="0"]')).not.toBeNull();
    expect(m.container.querySelector('.cg-viewport')!.getAttribute('aria-activedescendant')).toBeTruthy();
  });

  it('scrolls a row to the first line below the frozen rows', () => {
    const m = mount({ frozenRows: 2 }, rowsOf(60));
    act(() => m.api().scrollToRow(10, 'start'));
    // Row 10 sits at 300px, and the two frozen rows cover 60px
    expect(m.container.querySelector<HTMLElement>('.cg-viewport')!.scrollTop).toBe(240);
  });

  it('is off by default', () => {
    const m = mount();
    expect(q(m.container, '.cg-frozen-rows')).toBeNull();
  });
});

describe('row captions', () => {
  it('draws a caption under a row and makes the row taller', () => {
    const m = mount({ rowCaption: (r) => (r.data.qty === 1 ? `note ${String(r.data.name)}` : null) });
    const caption = q(m.container, '.cg-row-caption');
    expect(caption!.textContent).toBe('note Bea');
    expect(qa(m.container, '.cg-row-caption')).toHaveLength(1);
    const row = caption!.closest('.cg-row') as HTMLElement;
    expect(row.className).toContain('cg-row-caption-below');
    expect(row.style.height).toBe('50px');
    expect((qa(m.container, '.cg-body-rows .cg-row')[0] as HTMLElement).style.height).toBe('30px');
  });

  it('puts the caption above, with its own height', () => {
    const m = mount({ rowCaption: () => 'x', rowCaptionPosition: 'above', rowCaptionHeight: 12 });
    const row = q(m.container, '.cg-row-caption')!.closest('.cg-row') as HTMLElement;
    expect(row.className).toContain('cg-row-caption-above');
    expect(row.style.height).toBe('42px');
    expect(row.style.getPropertyValue('--cg-caption-h')).toBe('12px');
  });
});

describe('load more', () => {
  it('asks for rows when the end is in view, once for each row count', () => {
    const onLoadMore = vi.fn();
    const m = mount({ onLoadMore });
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    m.rerender({ onLoadMore });
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  it('asks again after the rows grow, and not when hasMoreRows is false', () => {
    const onLoadMore = vi.fn();
    const m = mount({ onLoadMore });
    act(() => {
      m.api().engine.addRow({ id: 'x1', name: 'New', qty: 1 });
    });
    expect(onLoadMore).toHaveBeenCalledTimes(2);
    const done = vi.fn();
    mount({ onLoadMore: done, hasMoreRows: false });
    expect(done).not.toHaveBeenCalled();
  });

  it('does not ask while the end is far away', () => {
    const onLoadMore = vi.fn();
    mount({ onLoadMore, loadMoreThreshold: 2 }, rowsOf(200));
    expect(onLoadMore).not.toHaveBeenCalled();
  });

  it('shows a button instead of loading on scroll, and a busy state while it runs', async () => {
    let finish: () => void = () => undefined;
    const onLoadMore = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const m = mount({ onLoadMore, loadMoreButton: true });
    expect(onLoadMore).not.toHaveBeenCalled();
    const button = q(m.container, '.cg-load-more button') as HTMLButtonElement;
    expect(button.textContent).toBe('Load more');
    act(() => button.click());
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Loading more');
    await act(async () => finish());
    expect(button.disabled).toBe(false);
  });

  it('removes the button when there are no more rows', () => {
    const m = mount({ onLoadMore: vi.fn(), loadMoreButton: true, hasMoreRows: false });
    expect(q(m.container, '.cg-load-more')).toBeNull();
  });

  it('is ignored for server-side rows', async () => {
    const onLoadMore = vi.fn();
    const m = mount({ onLoadMore, loadMoreButton: true, serverSide: { getRows: async () => ({ rows: [], total: 0 }) } as never });
    await act(async () => undefined);
    expect(onLoadMore).not.toHaveBeenCalled();
    expect(q(m.container, '.cg-load-more')).toBeNull();
  });
});

describe('draft row', () => {
  const inputs = (c: HTMLElement) => qa(c, '.cg-row-draft input') as HTMLInputElement[];

  it('adds a record at the bottom with Enter, reads it by column type, and undo takes it away', () => {
    const m = mount({ draftRow: 'bottom' });
    const [name, qty] = inputs(m.container);
    expect(q(m.container, '.cg-pinned-rows-bottom .cg-row-draft')).not.toBeNull();
    typeInto(name, 'Hal');
    typeInto(qty, '42');
    press(name, 'Enter');
    const rows = m.api().engine.getState().rawRows;
    expect(rows).toHaveLength(9);
    expect(rows[8].data).toEqual({ name: 'Hal', qty: 42 });
    expect(inputs(m.container)[0].value).toBe('');
    act(() => m.api().undo());
    expect(m.api().engine.getState().rawRows).toHaveLength(8);
  });

  it('puts a top draft row first, with the add button', () => {
    const m = mount({ draftRow: 'top' });
    typeInto(inputs(m.container)[0], 'First');
    act(() => q(m.container, '.cg-draft-add')!.click());
    expect(m.api().engine.getState().rawRows[0].data.name).toBe('First');
    expect(q(m.container, '.cg-header .cg-row-draft')).not.toBeNull();
  });

  it('checks the column validators and keeps the draft', () => {
    const m = mount({ draftRow: 'bottom' });
    const [name, qty] = inputs(m.container);
    typeInto(name, 'Hal');
    typeInto(qty, '-3');
    press(name, 'Enter');
    expect(m.api().engine.getState().rawRows).toHaveLength(8);
    expect(q(m.container, '.cg-draft-error')!.textContent).toBe('Qty cannot be negative');
    expect(inputs(m.container)[1].getAttribute('aria-invalid')).toBe('true');
    expect(inputs(m.container)[1].value).toBe('-3');
  });

  it('refuses text that is not a number', () => {
    const m = mount({ draftRow: 'bottom' });
    typeInto(inputs(m.container)[1], 'abc');
    press(inputs(m.container)[1], 'Enter');
    expect(m.api().engine.getState().rawRows).toHaveLength(8);
    expect(q(m.container, '.cg-draft-error')!.textContent).toContain('Qty');
  });

  it('adds nothing from an empty draft, and Escape clears it', () => {
    const m = mount({ draftRow: 'bottom' });
    press(inputs(m.container)[0], 'Enter');
    expect(m.api().engine.getState().rawRows).toHaveLength(8);
    typeInto(inputs(m.container)[0], 'abc');
    press(inputs(m.container)[0], 'Escape');
    expect(inputs(m.container)[0].value).toBe('');
  });

  describe('commit on leave', () => {
    const leave = (el: Element, to: Element | null = null) =>
      act(() => {
        el.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: to }));
      });

    it('adds the row when focus leaves it, as one undo step', () => {
      const m = mount({ draftRow: { position: 'bottom', commit: 'onLeave' } });
      const [name, qty] = inputs(m.container);
      expect(q(m.container, '.cg-pinned-rows-bottom .cg-row-draft')).not.toBeNull();
      typeInto(name, 'Hal');
      // Moving to another box of the row is not leaving
      leave(name, qty);
      expect(m.api().engine.getState().rawRows).toHaveLength(8);
      typeInto(qty, '42');
      leave(qty);
      const rows = m.api().engine.getState().rawRows;
      expect(rows).toHaveLength(9);
      expect(rows[8].data).toEqual({ name: 'Hal', qty: 42 });
      expect(inputs(m.container)[0].value).toBe('');
      act(() => m.api().undo());
      expect(m.api().engine.getState().rawRows).toHaveLength(8);
    });

    it('adds nothing from an empty draft, and checks validators without taking the focus back', () => {
      const m = mount({ draftRow: { position: 'bottom', commit: 'onLeave' } });
      const [name, qty] = inputs(m.container);
      leave(name);
      expect(m.api().engine.getState().rawRows).toHaveLength(8);
      typeInto(qty, 'abc');
      leave(qty);
      expect(m.api().engine.getState().rawRows).toHaveLength(8);
      expect(q(m.container, '.cg-draft-error')!.textContent).toContain('Qty');
      expect(inputs(m.container)[1].value).toBe('abc');
    });

    it('does nothing on leave by default, and the object form accepts the top', () => {
      const m = mount({ draftRow: 'bottom' });
      typeInto(inputs(m.container)[0], 'Hal');
      leave(inputs(m.container)[0]);
      expect(m.api().engine.getState().rawRows).toHaveLength(8);
      const top = mount({ draftRow: { position: 'top' } });
      expect(q(top.container, '.cg-header .cg-row-draft')).not.toBeNull();
    });
  });

  it('starts from the defaults, and onDraftRowCommit can change or refuse the record', () => {
    const onDraftRowCommit = vi.fn((r: Rec) => (r.name === 'No' ? false : ({ ...r, name: `${String(r.name)}!` } as Rec)));
    const m = mount({ draftRow: 'bottom', draftRowDefaults: { qty: 7 }, onDraftRowCommit });
    typeInto(inputs(m.container)[0], 'Yes');
    press(inputs(m.container)[0], 'Enter');
    expect(m.api().engine.getState().rawRows[8].data).toEqual({ name: 'Yes!', qty: 7 });
    typeInto(inputs(m.container)[0], 'No');
    press(inputs(m.container)[0], 'Enter');
    expect(m.api().engine.getState().rawRows).toHaveLength(9);
  });

  it('is hidden in a read-only grid, and has no cell for a column that cannot be edited', () => {
    const ro = mount({ draftRow: 'bottom', readOnly: true });
    expect(q(ro.container, '.cg-row-draft')).toBeNull();
    const m = mount({ draftRow: 'bottom', columns: [{ key: 'name', title: 'Name', width: 120, editable: true }, { key: 'qty', title: 'Qty', width: 80 }] });
    expect(inputs(m.container)).toHaveLength(1);
  });
});

describe('index bar', () => {
  it('files values under letters', () => {
    expect(['ada', ' Bea', '9', '', null, 'é'].map(indexLetter)).toEqual(['A', 'B', '#', '#', '#', '#']);
    const first = new Map([['A', 0], ['C', 4], ['M', 9]]);
    expect(indexTarget(first, 'C')).toBe(4);
    expect(indexTarget(first, 'D')).toBe(9);
    expect(indexTarget(first, 'N')).toBeNull();
    expect(indexTarget(first, 'B')).toBe(4);
  });

  it('scrolls to the first row that starts with a letter, from the sorted column', () => {
    const m = mount({ indexBar: true }, rowsOf(8));
    const letter = (l: string) => q(m.container, `.cg-index-bar [data-letter="${l}"]`) as HTMLButtonElement;
    expect(letter('C').disabled).toBe(false);
    expect(letter('X').disabled).toBe(true);
    expect(qa(m.container, '.cg-index-bar button')).toHaveLength(27);
    const vp = q(m.container, '.cg-viewport') as HTMLElement;
    press(letter('C'), 'Enter');
    // Cal is the third row, so it sits at 60px
    expect(vp.scrollTop).toBe(60);
    press(letter('E'), 'Enter');
    expect(vp.scrollTop).toBe(150);
  });

  it('reads the column in the prop, and jumps to the next letter that has rows', () => {
    const rows = rowsOf(60).map((r, i) => ({ ...r, name: i < 30 ? 'Alpha' : 'Mike' }));
    const m = mount({ indexBar: 'name' }, rows);
    const vp = q(m.container, '.cg-viewport') as HTMLElement;
    const letter = (l: string) => q(m.container, `.cg-index-bar [data-letter="${l}"]`) as HTMLButtonElement;
    expect(letter('G').disabled).toBe(false);
    press(letter('G'), 'Enter');
    expect(vp.scrollTop).toBe(30 * 30);
  });
});

describe('the ends of the grid', () => {
  it('shows an add column button at the end of the header', () => {
    const onAddColumn = vi.fn();
    const m = mount({ onAddColumn });
    const button = q(m.container, '.cg-header .cg-add-column') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toBe('Add column');
    act(() => button.click());
    expect(onAddColumn).toHaveBeenCalledTimes(1);
    expect((q(m.container, '.cg-header') as HTMLElement).style.width).toBe('240px');
  });

  it('puts a panel past the last column and widens the content', () => {
    const m = mount({ endPanel: <b>Panel</b>, endPanelWidth: 100 });
    const panel = q(m.container, '.cg-body .cg-end-panel') as HTMLElement;
    expect(panel.textContent).toBe('Panel');
    expect(panel.style.width).toBe('100px');
    expect(panel.style.insetInlineStart).toBe('200px');
    expect((q(m.container, '.cg-body') as HTMLElement).style.width).toBe('300px');
  });

  it('adds space past the last column and the last row', () => {
    const m = mount({ overscrollX: 50, overscrollY: 80 });
    expect((q(m.container, '.cg-body') as HTMLElement).style.width).toBe('250px');
    expect((q(m.container, '.cg-overscroll-y') as HTMLElement).style.height).toBe('80px');
  });

  it('adds nothing by default', () => {
    const m = mount();
    expect(q(m.container, '.cg-overscroll-y')).toBeNull();
    expect(q(m.container, '.cg-end-panel')).toBeNull();
    expect((q(m.container, '.cg-body') as HTMLElement).style.width).toBe('200px');
  });
});

describe('row actions', () => {
  const key = (m: { container: HTMLElement }, k: string) => press(q(m.container, '.cg-viewport')!, k, { altKey: true, shiftKey: true });
  const openMenu = (m: { container: HTMLElement }, ri: number) => {
    const cell = q(m.container, `[data-ri="${ri}"] [data-ci="0"]`) as HTMLElement;
    act(() => {
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 }));
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    });
  };
  const item = (label: string) => qa(document.body, '.cg-popover [role="menuitem"]').find((b) => b.textContent?.startsWith(label)) as HTMLButtonElement | undefined;

  it('steps the active row with Alt+Shift+Down and Up without enableRowDrag, and undo puts it back', () => {
    const m = mount({ enableRowActions: true });
    act(() => m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    key(m, 'ArrowDown');
    expect(ids(m)).toBe('r1,r3,r2,r4,r5,r6,r7,r8');
    key(m, 'ArrowUp');
    key(m, 'ArrowUp');
    expect(ids(m)).toBe('r2,r1,r3,r4,r5,r6,r7,r8');
    act(() => m.api().undo());
    expect(ids(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
  });

  it('does not take the key without enableRowActions or enableRowDrag', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    key(m, 'ArrowDown');
    expect(ids(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
  });

  it('adds the row entries to the cell menu only when asked', () => {
    const off = mount();
    openMenu(off, 2);
    expect(item('Cut rows')).toBeUndefined();
    const m = mount({ enableRowActions: true });
    openMenu(m, 2);
    for (const label of ['Cut rows', 'Paste rows above', 'Paste rows below', 'Move row up', 'Move row down']) expect(item(label)).toBeDefined();
  });

  it('moves a row from the menu, as one undo step, and disables the ends', () => {
    const m = mount({ enableRowActions: true });
    openMenu(m, 0);
    expect(item('Move row up')!.disabled).toBe(true);
    expect(item('Move row down')!.disabled).toBe(false);
    act(() => item('Move row down')!.click());
    expect(ids(m)).toBe('r2,r1,r3,r4,r5,r6,r7,r8');
    act(() => m.api().undo());
    expect(ids(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
  });

  it('disables moving when a sort hides the stored order', () => {
    const m = mount({ enableRowActions: true });
    act(() => m.api().engine.setSortModel([{ colKey: 'qty', direction: 'desc' }] as never));
    openMenu(m, 2);
    expect(item('Move row up')!.disabled).toBe(true);
    expect(item('Move row down')!.disabled).toBe(true);
  });

  it('cuts the row to the clipboard, and undo brings it back', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText, readText: vi.fn() } });
    const m = mount({ enableRowActions: true });
    openMenu(m, 2);
    await act(async () => item('Cut rows')!.click());
    expect(writeText).toHaveBeenCalledWith('Cal\t2');
    expect(ids(m)).toBe('r1,r2,r4,r5,r6,r7,r8');
    act(() => m.api().undo());
    expect(ids(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
    vi.unstubAllGlobals();
  });

  it('cuts every selected row when the menu opens on one of them', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText, readText: vi.fn() } });
    const m = mount({ enableRowActions: true });
    act(() => m.api().engine.setSelectedRowIds(['r1', 'r2']));
    openMenu(m, 1);
    await act(async () => item('Cut rows')!.click());
    expect(writeText).toHaveBeenCalledWith('Ada\t0\nBea\t1');
    expect(ids(m)).toBe('r3,r4,r5,r6,r7,r8');
    vi.unstubAllGlobals();
  });

  it('pastes rows below or above the row, read by column type, as one undo step', async () => {
    const readText = vi.fn(async () => 'Max\t5\nNia\t6\n');
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(), readText } });
    const m = mount({ enableRowActions: true });
    openMenu(m, 1);
    await act(async () => item('Paste rows below')!.click());
    const rows = m.api().engine.getState().rawRows;
    expect(rows.map((r) => r.data.name)).toEqual(['Ada', 'Bea', 'Max', 'Nia', 'Cal', 'Cy', 'Dee', 'Eve', 'Flo', 'Gus']);
    expect(rows[2].data.qty).toBe(5);
    act(() => m.api().undo());
    expect(m.api().engine.getState().rawRows).toHaveLength(8);
    openMenu(m, 0);
    await act(async () => item('Paste rows above')!.click());
    expect(m.api().engine.getState().rawRows.map((r) => r.data.name).slice(0, 3)).toEqual(['Max', 'Nia', 'Ada']);
    vi.unstubAllGlobals();
  });

  it('is left out of the menu of a read-only grid', () => {
    const m = mount({ enableRowActions: true, readOnly: true });
    openMenu(m, 1);
    expect(item('Cut rows')).toBeUndefined();
  });
});
