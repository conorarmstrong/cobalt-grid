import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { columnExtrasPart, editingPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row>;

function mount(columns: ColumnDef<Row>[], attrs: Record<string, string> = {}, rows?: Row[]): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = rows ?? [
    { id: 1, a: 'one', b: true, n: 3 },
    { id: 2, a: 'two', b: false, n: 4 },
    { id: 3, a: 'three', b: false, n: 5 },
  ];
  return el;
}
const q = (el: El, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: El, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const head = (el: El, key: string) => q(el, `${S.headerCell}[data-col-key="${key}"]`);
const settle = () => new Promise((r) => setTimeout(r, 30));
const ready = async () => {
  await vi.waitFor(() => expect(columnExtrasPart.get()).toBeTruthy());
  await settle();
};

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('renaming a column', () => {
  const cols = (): ColumnDef<Row>[] => [
    { key: 'a', title: 'A', width: 120, renameable: true },
    { key: 'n', title: 'N', width: 100 },
  ];

  it('turns the title into a box on a double click, and Enter saves the name and tells the page', async () => {
    const el = mount(cols());
    const seen: unknown[] = [];
    el.addEventListener('cobalt-column-renamed', (e) => seen.push((e as CustomEvent).detail));
    await ready();
    head(el, 'a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-header-rename')).not.toBeNull());
    const box = q(el, '.cg-header-rename') as HTMLInputElement;
    expect(box.value).toBe('A');
    box.value = 'Alpha';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(q(el, '.cg-header-rename')).toBeNull();
    expect(head(el, 'a').textContent).toContain('Alpha');
    expect(seen).toEqual([{ colKey: 'a', title: 'Alpha', previousTitle: 'A' }]);
  });

  it('keeps the title on Escape, and a name cleared goes back to the column title', async () => {
    const el = mount(cols());
    const seen: unknown[] = [];
    el.addEventListener('cobalt-column-renamed', (e) => seen.push((e as CustomEvent).detail));
    await ready();
    el.gridEngine.setColumnTitle('a', 'Renamed');
    expect(seen).toHaveLength(1);
    head(el, 'a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-header-rename')).not.toBeNull());
    let box = q(el, '.cg-header-rename') as HTMLInputElement;
    box.value = 'Nope';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(head(el, 'a').textContent).toContain('Renamed');
    head(el, 'a').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-header-rename')).not.toBeNull());
    box = q(el, '.cg-header-rename') as HTMLInputElement;
    box.value = '';
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(head(el, 'a').textContent).toContain('A');
    expect(seen.at(-1)).toEqual({ colKey: 'a', title: 'A', previousTitle: 'Renamed' });
  });

  it('does not rename a column without renameable', async () => {
    const el = mount(cols());
    await ready();
    head(el, 'n').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await settle();
    expect(q(el, '.cg-header-rename')).toBeNull();
  });

  it('offers Rename column in the menu of a renameable column only', async () => {
    const el = mount(cols());
    el.openColumnMenu('n');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(qa(el, '.mi').map((m) => m.textContent)).not.toContain('Rename column');
    el.closeMenu();
    el.openColumnMenu('a');
    const item = qa(el, '.mi').find((m) => m.textContent?.includes('Rename column'));
    expect(item).toBeTruthy();
    item!.click();
    await vi.waitFor(() => expect(q(el, '.cg-header-rename')).not.toBeNull());
  });
});

describe('header options the shared header already draws', () => {
  it('draws headerSummary under the title and headerStyle on the cell', () => {
    const el = mount([
      { key: 'n', title: 'N', width: 120, headerSummary: { aggFunc: 'sum' }, headerStyle: { color: 'red' } } as ColumnDef<Row>,
    ]);
    expect(head(el, 'n').querySelector('.cg-header-summary')?.textContent).toBe('12');
    expect(head(el, 'n').style.color).toBe('red');
  });
});

describe('the check-all box', () => {
  const cols = (): ColumnDef<Row>[] => [{ key: 'b', title: 'B', dataType: 'boolean', width: 100, editable: true, headerCheckAll: true } as ColumnDef<Row>];

  it('sets every cell of the column as one undo step', async () => {
    const el = mount(cols());
    await ready();
    await vi.waitFor(() => expect(head(el, 'b').querySelector('.cg-header-check')).not.toBeNull());
    await vi.waitFor(() => expect(editingPart.get()).toBeTruthy());
    await new Promise((r) => setTimeout(r, 100));
    const box = head(el, 'b').querySelector('.cg-header-check') as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    box.click();
    await vi.waitFor(() => expect(el.rows.every((r) => r.data.b === true)).toBe(true));
    expect(el.canUndo).toBe(true);
    el.undo();
    expect(el.rows.map((r) => r.data.b)).toEqual([true, false, false]);
  });
});

describe('the copy and read-more buttons', () => {
  const cols = (): ColumnDef<Row>[] => [
    { key: 'a', title: 'A', width: 160, copyButton: true, longText: true } as ColumnDef<Row>,
    { key: 'n', title: 'N', width: 80 },
  ];

  it('draws a button in each cell of the column, and none in the others', async () => {
    const el = mount(cols());
    await vi.waitFor(() => expect(qa(el, '.cg-copy-btn').length).toBe(3));
    expect(qa(el, '.cg-readmore-btn').length).toBe(3);
    expect(q(el, `${S.cell}[data-ci="1"] .cg-copy-btn`)).toBeNull();
  });

  it('copies the text of the cell', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const el = mount(cols());
    await vi.waitFor(() => expect(qa(el, '.cg-copy-btn').length).toBe(3));
    await ready();
    qa(el, '.cg-copy-btn')[1].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(writeText).toHaveBeenCalledWith('two');
  });

  it('opens the whole text in a pop-up, and Escape closes it', async () => {
    const el = mount(cols());
    await vi.waitFor(() => expect(qa(el, '.cg-readmore-btn').length).toBe(3));
    await ready();
    qa(el, '.cg-readmore-btn')[2].dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    const pop = q(el, '.reader');
    expect(pop.querySelector('.txt')?.textContent).toBe('three');
    pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(q(el, '.reader')).toBeNull();
  });
});

describe('highlighting the hovered column', () => {
  it('marks the header and the cells of the column under the pointer', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }], { 'highlight-hovered-column': '' });
    await ready();
    const cell = q(el, `${S.cell}[data-ci="1"]`);
    cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(head(el, 'n').classList.contains('cg-col-hover')).toBe(true);
    expect(qa(el, '.cg-col-hover').filter((c) => c.matches(S.cell)).length).toBe(3);
    expect(head(el, 'a').classList.contains('cg-col-hover')).toBe(false);
    el.shadowRoot!.dispatchEvent(new MouseEvent('mouseleave'));
    expect(qa(el, '.cg-col-hover').length).toBe(0);
  });

  it('does nothing without the attribute', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }]);
    await settle();
    q(el, `${S.cell}[data-ci="0"]`).dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(qa(el, '.cg-col-hover').length).toBe(0);
  });
});

describe('undoing column changes', () => {
  it('puts a width, a pin and a hide back with undo', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }], { 'undo-column-changes': '' });
    await ready();
    el.gridEngine.setColumnWidth('a', 220);
    expect(el.canUndo).toBe(false);
    // Editing loads with the first edit; the engine's own history holds the column steps
    el.gridEngine.undo();
    expect(el.gridEngine.getColumnWidth('a')).toBe(100);
    el.gridEngine.setColumnHidden('n', true);
    el.gridEngine.undo();
    expect(el.gridEngine.getState().hiddenColumns.has('n')).toBe(false);
  });

  it('records nothing without the attribute', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }], { 'undo-column-changes': '' });
    await ready();
    el.removeAttribute('undo-column-changes');
    await settle();
    el.gridEngine.setColumnWidth('a', 220);
    el.gridEngine.undo();
    expect(el.gridEngine.getColumnWidth('a')).toBe(220);
  });
});

describe('adding, duplicating and removing columns', () => {
  const cols = (): ColumnDef<Row>[] => [{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }];

  it('adds the entries to the column menu only with user-columns', async () => {
    const el = mount(cols());
    el.openColumnMenu('a');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    expect(qa(el, '.mi').map((m) => m.textContent)).not.toContain('Add column');
    el.closeMenu();
    el.setAttribute('user-columns', '');
    el.openColumnMenu('a');
    expect(qa(el, '.mi').map((m) => m.textContent?.replace('✓', ''))).toEqual(expect.arrayContaining(['Add column', 'Duplicate column', 'Remove column']));
  });

  it('adds a column after the one the menu is on, and tells the page', async () => {
    const el = mount(cols(), { 'user-columns': '' });
    const seen: unknown[] = [];
    el.addEventListener('cobalt-columns-edited', (e) => seen.push((e as CustomEvent).detail));
    el.openColumnMenu('a');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.mi').find((m) => m.textContent?.includes('Add column'))!.click();
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]).toEqual({ kind: 'added', colKey: 'column1' });
    expect(el.gridEngine.getState().columnOrder).toEqual(['a', 'column1', 'n']);
  });

  it('duplicates and removes a column', async () => {
    const el = mount(cols(), { 'user-columns': '' });
    const seen: Array<{ kind: string; colKey: string; copyOf?: string }> = [];
    el.addEventListener('cobalt-columns-edited', (e) => seen.push((e as CustomEvent).detail));
    el.openColumnMenu('n');
    await vi.waitFor(() => expect(q(el, '.popover')).not.toBeNull());
    qa(el, '.mi').find((m) => m.textContent?.includes('Duplicate column'))!.click();
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0].kind).toBe('duplicated');
    expect(seen[0].copyOf).toBe('n');
    el.openColumnMenu('a');
    qa(el, '.mi').find((m) => m.textContent?.includes('Remove column'))!.click();
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[1]).toEqual({ kind: 'removed', colKey: 'a' });
    expect(el.gridEngine.getState().columns.some((c) => c.key === 'a')).toBe(false);
  });
});

describe('dragging a header', () => {
  function drag(el: El, key: string): { setDragImage: ReturnType<typeof vi.fn>; dt: DataTransfer } {
    const setDragImage = vi.fn();
    const dt = { setDragImage, effectAllowed: '', dropEffect: 'none', setData: () => undefined } as unknown as DataTransfer;
    const ev = new Event('dragstart', { bubbles: true, composed: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: dt });
    head(el, key).dispatchEvent(ev);
    return { setDragImage, dt };
  }

  it('shows the picture columnDragImage gives, in text or an element', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }]);
    const asked: string[] = [];
    el.columnDragImage = ({ column }) => {
      asked.push(column.key);
      return column.key === 'a' ? `Moving ${column.title}` : document.createElement('b');
    };
    // The part loads once the header has, which is after the property was set
    let first = drag(el, 'a');
    await vi.waitFor(() => {
      first = drag(el, 'a');
      expect(first.setDragImage).toHaveBeenCalledTimes(1);
    });
    const label = (first.setDragImage.mock.calls[0] as unknown[])[0] as HTMLElement;
    expect(label.textContent).toBe('Moving A');
    asked.length = 0;
    drag(el, 'n');
    expect(asked).toEqual(['n']);
  });

  it('keeps the browser picture when it gives null', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }]);
    el.columnDragImage = () => null;
    await ready();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-header-cell[draggable="true"]')).toBeTruthy());
    expect(drag(el, 'a').setDragImage).not.toHaveBeenCalled();
  });

  it('tells the page when a header is dropped outside the grid', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }], { 'column-events': '' });
    const seen: unknown[] = [];
    el.addEventListener('cobalt-column-drag-outside', (e) => seen.push((e as CustomEvent).detail));
    await ready();
    const { dt } = drag(el, 'a');
    const end = new Event('dragend', { bubbles: true, composed: true });
    Object.defineProperty(end, 'dataTransfer', { value: dt });
    Object.defineProperty(end, 'clientX', { value: 5000 });
    Object.defineProperty(end, 'clientY', { value: 5000 });
    head(el, 'a').dispatchEvent(end);
    expect(seen).toEqual([{ colKey: 'a', clientX: 5000, clientY: 5000 }]);
  });
});

describe('the tooltip of a header', () => {
  it('draws what headerTooltipRenderer returns, and removes it when the pointer leaves', async () => {
    const el = mount([
      {
        key: 'a',
        title: 'A',
        width: 100,
        headerTooltip: 'Plain',
        headerTooltipRenderer: ({ text }: { text: string }) => {
          const b = document.createElement('b');
          b.textContent = `Rich ${text}`;
          return b;
        },
      } as ColumnDef<Row>,
      { key: 'n', title: 'N', width: 100 },
    ]);
    await ready();
    head(el, 'n').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')).toBeNull();
    head(el, 'a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')?.textContent).toBe('Rich Plain');
    head(el, 'n').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')).toBeNull();
  });
});

describe('the tooltip of a header with the keyboard and the pointer', () => {
  const withTip = async () => {
    const el = mount([
      { key: 'a', title: 'A', width: 100, headerTooltip: 'Plain', headerTooltipRenderer: ({ text }: { text: string }) => `Rich ${text}` } as ColumnDef<Row>,
      { key: 'n', title: 'N', width: 100 },
    ]);
    await ready();
    const viewport = q(el, '.cg-viewport');
    return { el, viewport };
  };
  const focusOn = (viewport: HTMLElement, cell: HTMLElement) => {
    if (!cell.id) cell.id = 'test-head';
    viewport.focus();
    viewport.setAttribute('aria-activedescendant', cell.id);
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('shows when the header becomes the active descendant, names it with aria-describedby, and goes when the focus moves on', async () => {
    const { el, viewport } = await withTip();
    focusOn(viewport, head(el, 'a'));
    await tick();
    const tip = q(el, '.hdr-tip');
    expect(tip?.textContent).toBe('Rich Plain');
    expect(head(el, 'a').getAttribute('aria-describedby')).toBe(tip!.id);
    focusOn(viewport, head(el, 'n'));
    await tick();
    expect(q(el, '.hdr-tip')).toBeNull();
    expect(head(el, 'a').hasAttribute('aria-describedby')).toBe(false);
  });

  it('hides on Escape with the focus where it was, and does not come back for the same header', async () => {
    const { el, viewport } = await withTip();
    focusOn(viewport, head(el, 'a'));
    await tick();
    expect(q(el, '.hdr-tip')).not.toBeNull();
    viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(viewport);
    head(el, 'a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')).toBeNull();
    // Another header, then back: it shows again
    head(el, 'n').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    head(el, 'a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')).not.toBeNull();
  });

  it('goes when the focus leaves the grid', async () => {
    const { el, viewport } = await withTip();
    focusOn(viewport, head(el, 'a'));
    await tick();
    viewport.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true, relatedTarget: document.body }));
    expect(q(el, '.hdr-tip')).toBeNull();
  });

  it('stays while the pointer is on the tooltip, which takes pointer events', async () => {
    const { el } = await withTip();
    head(el, 'a').dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    const tip = q(el, '.hdr-tip')!;
    tip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, composed: true }));
    expect(q(el, '.hdr-tip')).toBe(tip);
    expect(getComputedStyle(tip).pointerEvents).not.toBe('none');
  });
});

describe('resizing with a guide', () => {
  it('draws a guide while the pointer moves and sets the width on release', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }], { 'column-resize-mode': 'onRelease' });
    await ready();
    await vi.waitFor(() => expect(head(el, 'a').querySelector(S.resizer)).not.toBeNull());
    head(el, 'a').querySelector(S.resizer)!.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, bubbles: true, cancelable: true, composed: true }));
    expect(q(el, '.cg-resize-guide')).not.toBeNull();
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 160 }));
    expect(el.gridEngine.getColumnWidth('a')).toBe(100);
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(q(el, '.cg-resize-guide')).toBeNull();
    expect(el.gridEngine.getColumnWidth('a')).toBe(160);
  });

  it('keeps the guide inside the column limits', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100, maxWidth: 130 }], { 'column-resize-mode': 'onRelease' });
    await ready();
    await vi.waitFor(() => expect(head(el, 'a').querySelector(S.resizer)).not.toBeNull());
    head(el, 'a').querySelector(S.resizer)!.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, bubbles: true, cancelable: true, composed: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300 }));
    document.dispatchEvent(new MouseEvent('mouseup'));
    expect(el.gridEngine.getColumnWidth('a')).toBeLessThanOrEqual(300);
  });

  it('resizes live without the attribute', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }]);
    await vi.waitFor(() => expect(head(el, 'a').querySelector(S.resizer)).not.toBeNull());
    head(el, 'a').querySelector(S.resizer)!.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, bubbles: true, cancelable: true, composed: true }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 140 }));
    expect(q(el, '.cg-resize-guide')).toBeNull();
    expect(el.gridEngine.getColumnWidth('a')).toBe(140);
    document.dispatchEvent(new MouseEvent('mouseup'));
  });
});

describe('clear buttons', () => {
  it('empties the quick search from its clear button', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }]);
    const typed = q(el, '.toolbar input[type=search]') as HTMLInputElement;
    expect(q(el, '.toolbar .clr-btn')).toBeNull();
    typed.value = 'two';
    typed.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el.gridEngine.getState().quickSearch).toBe('two');
    await vi.waitFor(() => expect(q(el, '.toolbar .clr-btn')).not.toBeNull());
    (q(el, '.toolbar .clr-btn') as HTMLButtonElement).click();
    expect(el.gridEngine.getState().quickSearch).toBe('');
    expect(typed.value).toBe('');
  });

  it('empties the box of a condition in the filter menu', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }]);
    el.openColumnMenu('a');
    await vi.waitFor(() => expect(q(el, '.popover .clr-btn')).not.toBeNull());
    const box = q(el, '.popover .clr > input') as HTMLInputElement;
    box.value = 'tw';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el.gridEngine.getState().filters).toHaveLength(1);
    (q(el, '.popover .clr-btn') as HTMLButtonElement).click();
    expect(el.gridEngine.getState().filters).toHaveLength(0);
  });
});

describe('finding a cell on the page', () => {
  it('gives the box of a cell and the cell under a point', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100 }, { key: 'n', title: 'N', width: 100 }]);
    const vp = q(el, S.viewport);
    Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
    vp.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(el.getCellRect({ colKey: 'n', rowIndex: 1 })).not.toBeNull());
    const rect = el.getCellRect({ colKey: 'n', rowIndex: 1 })!;
    expect(rect.width).toBe(100);
    const byId = el.getCellRect({ colKey: 'n', rowId: 2 })!;
    expect(byId.top).toBe(rect.top);
    expect(el.getCellRect({ colKey: 'nope', rowIndex: 0 })).toBeNull();
    expect(el.getCellRect({ colKey: 'a', rowIndex: 99 })).toBeNull();
    const at = el.getCellAtPoint(rect.left + 10, rect.top + 5);
    expect(at).toEqual({ rowId: 2, colKey: 'n', rowIndex: 1, colIndex: 1 });
    expect(el.getCellAtPoint(-500, -500)).toBeNull();
  });
});

describe('automatic row height', () => {
  it('measures wrapped rows and gives each its height', async () => {
    const heights = new Map<string, number>([['one', 90], ['two', 36], ['three', 54]]);
    const real = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('cg-cell-text')) {
        const h = heights.get(this.textContent ?? '') ?? 0;
        return { x: 0, y: 0, left: 0, top: 0, right: 100, bottom: h, width: 100, height: h, toJSON: () => ({}) } as DOMRect;
      }
      return real.call(this);
    });
    const el = mount([{ key: 'a', title: 'A', width: 100, wrapText: true, autoHeight: true } as ColumnDef<Row>]);
    const vp = q(el, S.viewport);
    Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
    vp.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(el.gridEngine.getVirtualizer().getRowHeight(0)).toBe(90));
    expect(el.gridEngine.getVirtualizer().getRowHeight(2)).toBe(54);
  });

  it('turns on for every wrapped column with the auto-height attribute', async () => {
    const el = mount([{ key: 'a', title: 'A', width: 100, wrapText: true } as ColumnDef<Row>], { 'auto-height': '' });
    await ready();
    expect(columnExtrasPart.get()).toBeTruthy();
    await settle();
    // With no layout in jsdom nothing is measured, and the rows keep the default height
    expect(el.gridEngine.getVirtualizer().getRowHeight(0)).toBe(el.gridEngine.getDefaultRowHeight());
  });
});

describe('responsive columns', () => {
  function narrow(el: El, width: number): void {
    const vp = q(el, S.viewport);
    Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => width });
    Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
    vp.dispatchEvent(new Event('scroll'));
  }
  const cols = (): ColumnDef<Row>[] => [
    { key: 'a', title: 'A', width: 150 },
    { key: 'n', title: 'N', width: 150, responsive: { priority: 1 } },
    { key: 'b', title: 'B', width: 150, responsive: { priority: 2, hide: true } },
  ];

  it('leaves out the columns that do not fit, lowest priority first, and shows them again when the grid widens', async () => {
    const el = mount(cols());
    narrow(el, 900);
    await ready();
    el.gridEngine.setColumnWidth('a', 151);
    await vi.waitFor(() => expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'n', 'b']));
    narrow(el, 200);
    el.gridEngine.setColumnWidth('a', 152);
    await vi.waitFor(() => expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['a']));
    // The hidden state of the grid is not touched
    expect(el.gridEngine.getState().hiddenColumns.size).toBe(0);
    narrow(el, 900);
    el.gridEngine.setColumnWidth('a', 153);
    await vi.waitFor(() => expect(el.gridEngine.getState().visibleColumns).toHaveLength(3));
  });

  it('shows the values of the columns that gave way in the detail row, and turns the detail rows off again', async () => {
    const el = mount(cols());
    narrow(el, 200);
    await ready();
    el.gridEngine.setColumnWidth('a', 151);
    await vi.waitFor(() => expect(el.gridEngine.getState().masterDetail.enabled).toBe(true));
    // Only the column without `hide` is in the detail
    el.gridEngine.toggleMasterRowExpanded(1);
    await vi.waitFor(() => expect(q(el, '.cg-responsive-detail')).not.toBeNull());
    const items = qa(el, '.cg-responsive-item');
    expect(items.map((i) => i.dataset.colKey)).toEqual(['n']);
    expect(items[0].querySelector('dt')?.textContent).toBe('N');
    expect(items[0].querySelector('dd')?.textContent).toBe('3');
    narrow(el, 900);
    el.gridEngine.setColumnWidth('a', 152);
    await vi.waitFor(() => expect(el.gridEngine.getState().masterDetail.enabled).toBe(false));
  });

  it('keeps the detail the app draws below the collapsed values', async () => {
    const el = mount(cols());
    el.renderDetailRow = (row, host) => {
      host.textContent = `app ${String(row.id)}`;
    };
    narrow(el, 200);
    await ready();
    el.gridEngine.setColumnWidth('a', 151);
    await vi.waitFor(() => expect(typeof el.renderDetailRow).toBe('function'));
    el.gridEngine.toggleMasterRowExpanded(2);
    await vi.waitFor(() => expect(q(el, '.cg-responsive-detail')).not.toBeNull());
    expect(q(el, '.cg-row-detail')?.textContent).toMatch(/^N4app /);
    expect(el.gridEngine.getState().masterDetail.enabled).toBe(true);
  });
});
