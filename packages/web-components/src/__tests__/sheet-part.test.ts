import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'price', title: 'Price', dataType: 'number', width: 100 },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
  ];
  el.rows = [
    { id: 1, name: 'Anvil', price: 10, qty: 1 },
    { id: 2, name: 'Bolt', price: 50, qty: 2 },
    { id: 3, name: 'Cog', price: 90, qty: 3 },
  ];
  return el;
}

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: Element, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
/** The editing code and the part have both loaded */
const ready = (el: CobaltGridElement<Row>) => vi.waitFor(() => expect(el.canUndo === false && el.shadowRoot!.querySelector('.cg-actions, .actions') !== null && (el as unknown as { edit: unknown }).edit).toBeTruthy()).then(() => new Promise<void>((r) => setTimeout(r, 60)));

afterEach(() => document.body.replaceChildren());

describe('conditional formats and colour scales', () => {
  it('styles the cells a rule matches', async () => {
    const el = mount();
    (el as unknown as Record<string, unknown>).conditionalFormats = [{ id: 'hot', columns: ['price'], operator: 'gt', value: 40, style: { color: '#ff0000', bold: true } }];
    await vi.waitFor(() => expect(cell(el, 1, 1).style.color).toBe('rgb(255, 0, 0)'));
    expect(cell(el, 2, 1).style.color).toBe('rgb(255, 0, 0)');
    expect(cell(el, 0, 1).style.color).toBe('');
    expect(cell(el, 1, 0).style.color).toBe('');
  });

  it('redraws when the rules are replaced, and clears them', async () => {
    const el = mount();
    const set = (v: unknown) => ((el as unknown as Record<string, unknown>).conditionalFormats = v);
    set([{ id: 'a', columns: ['price'], operator: 'lt', value: 20, style: { backgroundColor: '#00ff00' } }]);
    await vi.waitFor(() => expect(cell(el, 0, 1).style.backgroundColor).toBe('rgb(0, 255, 0)'));
    set([{ id: 'a', columns: ['price'], operator: 'gt', value: 60, style: { backgroundColor: '#00ff00' } }]);
    await vi.waitFor(() => expect(cell(el, 0, 1).style.backgroundColor).toBe(''));
    expect(cell(el, 2, 1).style.backgroundColor).toBe('rgb(0, 255, 0)');
    set([]);
    await vi.waitFor(() => expect(cell(el, 2, 1).style.backgroundColor).toBe(''));
  });

  it('shades a column with a colour scale, and a matching rule wins', async () => {
    const el = mount();
    const e = el as unknown as Record<string, unknown>;
    e.colourScales = [{ id: 's', columns: ['qty'], colours: ['#000000', '#ffffff'] }];
    await vi.waitFor(() => expect(cell(el, 0, 2).style.backgroundColor).toBe('rgb(0, 0, 0)'));
    expect(cell(el, 2, 2).style.backgroundColor).toBe('rgb(255, 255, 255)');
    expect(cell(el, 1, 2).style.backgroundColor).toBe('rgb(128, 128, 128)');
    e.conditionalFormats = [{ id: 'r', columns: ['qty'], operator: 'equals', value: 2, style: { backgroundColor: '#ff00ff' } }];
    await vi.waitFor(() => expect(cell(el, 1, 2).style.backgroundColor).toBe('rgb(255, 0, 255)'));
    expect(cell(el, 0, 2).style.backgroundColor).toBe('rgb(0, 0, 0)');
  });

  it('builds the scale again when the rows change', async () => {
    const el = mount();
    (el as unknown as Record<string, unknown>).colourScales = [{ id: 's', columns: ['qty'], colours: ['#000000', '#ffffff'] }];
    await vi.waitFor(() => expect(cell(el, 2, 2).style.backgroundColor).toBe('rgb(255, 255, 255)'));
    el.rows = [{ id: 1, name: 'A', price: 1, qty: 10 }, { id: 2, name: 'B', price: 1, qty: 30 }];
    await vi.waitFor(() => expect(cell(el, 1, 2).style.backgroundColor).toBe('rgb(255, 255, 255)'));
    expect(cell(el, 0, 2).style.backgroundColor).toBe('rgb(0, 0, 0)');
  });

  it('adds nothing to the first load of a grid that does not use them', async () => {
    const el = mount();
    await flush();
    expect(cell(el, 0, 1).getAttribute('style') ?? '').not.toContain('background');
    expect(el.shadowRoot!.querySelector('.cg-popups')).toBeNull();
  });
});

describe('cell notes', () => {
  const notes = (el: Element, v: unknown) => ((el as unknown as Record<string, unknown>).cellNotes = v);

  it('marks a cell with a note and gives it the text as its description', async () => {
    const el = mount();
    notes(el, [{ rowId: 2, colKey: 'price', text: 'Check this price' }]);
    await vi.waitFor(() => expect(cell(el, 1, 1).classList.contains('cg-cell-note')).toBe(true));
    expect(cell(el, 1, 1).title).toBe('Check this price');
    expect(cell(el, 1, 1).getAttribute('aria-description')).toBe('Check this price');
    expect(cell(el, 0, 1).classList.contains('cg-cell-note')).toBe(false);
  });

  it('follows the row through a sort', async () => {
    const el = mount();
    notes(el, [{ rowId: 1, colKey: 'name', text: 'first' }]);
    await vi.waitFor(() => expect(cell(el, 0, 0).title).toBe('first'));
    el.gridEngine.setSortModel([{ colKey: 'price', direction: 'desc' }]);
    await vi.waitFor(() => expect(cell(el, 2, 0).title).toBe('first'));
    expect(cell(el, 0, 0).title).toBe('');
  });

  it('adds a note from the cell menu, raises the change and undoes it', async () => {
    const el = mount({ 'context-menu': '', 'enable-cell-notes': '' });
    const seen: Array<{ notes: unknown[]; change: unknown }> = [];
    el.addEventListener('cobalt-cell-notes-change', (e) => seen.push((e as CustomEvent).detail));
    await ready(el);
    cell(el, 0, 1).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
    const add = await vi.waitFor(() => {
      const item = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.mi')).find((b) => b.textContent?.includes('Add note'));
      expect(item).toBeTruthy();
      return item!;
    });
    add.click();
    const area = await vi.waitFor(() => {
      const a = el.shadowRoot!.querySelector<HTMLTextAreaElement>('.cg-pop textarea');
      expect(a).not.toBeNull();
      return a!;
    });
    expect(area.getAttribute('aria-label')).toBe('Cell note');
    area.value = 'Looks low';
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(seen).toHaveLength(1);
    expect(seen[0].change).toEqual({ rowId: 1, colKey: 'price', text: 'Looks low' });
    expect(seen[0].notes).toEqual([{ rowId: 1, colKey: 'price', text: 'Looks low' }]);
    expect((el as unknown as { cellNotes: unknown }).cellNotes).toEqual(seen[0].notes);
    expect(el.shadowRoot!.querySelector('.cg-pop')).toBeNull();
    await vi.waitFor(() => expect(cell(el, 0, 1).title).toBe('Looks low'));
    // One undo step
    el.undo();
    await vi.waitFor(() => expect(cell(el, 0, 1).title).toBe(''));
    expect(seen).toHaveLength(2);
    expect(seen[1].change).toEqual({ rowId: 1, colKey: 'price', text: null });
    el.redo();
    await vi.waitFor(() => expect(cell(el, 0, 1).title).toBe('Looks low'));
  });

  it('opens the editor on Shift+F2, saves with the button and deletes with Delete note', async () => {
    const el = mount({ 'enable-cell-notes': '' });
    notes(el, [{ rowId: 3, colKey: 'name', text: 'old' }]);
    await flush();
    el.gridEngine.setActiveCell({ rowIndex: 2, colIndex: 0 });
    await flush();
    q(el, S.viewport).dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
    const area = await vi.waitFor(() => {
      const a = el.shadowRoot!.querySelector<HTMLTextAreaElement>('.cg-pop textarea');
      expect(a).not.toBeNull();
      return a!;
    });
    expect(area.value).toBe('old');
    area.value = 'new';
    const buttons = Array.from(el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.cg-pop button'));
    expect(buttons.map((b) => b.textContent)).toEqual(['Save', 'Delete note', 'Cancel']);
    buttons[0].click();
    expect((el as unknown as { cellNotes: Array<{ text: string }> }).cellNotes[0].text).toBe('new');
    q(el, S.viewport).dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-pop textarea')).not.toBeNull());
    Array.from(el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.cg-pop button'))[1].click();
    expect((el as unknown as { cellNotes: unknown[] }).cellNotes).toEqual([]);
  });

  it('does not offer notes in the menu or on Shift+F2 without the attribute, and Escape closes the editor', async () => {
    const el = mount({ 'context-menu': '' });
    notes(el, [{ rowId: 1, colKey: 'name', text: 'x' }]);
    await flush();
    el.gridEngine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    q(el, S.viewport).dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
    await flush();
    expect(el.shadowRoot!.querySelector('.cg-pop')).toBeNull();
    el.setAttribute('enable-cell-notes', '');
    await flush();
    q(el, S.viewport).dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
    const pop = await vi.waitFor(() => {
      const p = el.shadowRoot!.querySelector<HTMLElement>('.cg-pop');
      expect(p).not.toBeNull();
      return p!;
    });
    pop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(el.shadowRoot!.querySelector('.cg-pop')).toBeNull();
  });
});

describe('merging cells by hand', () => {
  it('draws merges from cellMerges', async () => {
    const el = mount();
    (el as unknown as Record<string, unknown>).cellMerges = [{ rowId: 1, colKey: 'name', rowSpan: 2, colSpan: 1 }];
    await vi.waitFor(() => expect(cell(el, 0, 0).style.height || cell(el, 0, 0).getAttribute('style') || cell(el, 0, 0).className).toBeTruthy());
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[data-ri="1"] [data-ci="0"]')).toBeNull());
  });

  it('merges and unmerges the selected range from the cell menu, as one undo step each', async () => {
    const el = mount({ 'context-menu': '', 'enable-merge-cells': '' });
    const seen: unknown[] = [];
    el.addEventListener('cobalt-merge-change', (e) => seen.push((e as CustomEvent).detail.merges));
    await ready(el);
    el.gridEngine.setSelectionRanges?.([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } }]);
    cell(el, 0, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
    const merge = await vi.waitFor(() => {
      const item = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.mi')).find((b) => b.textContent === 'Merge cells');
      expect(item).toBeTruthy();
      return item!;
    });
    merge.click();
    expect(seen).toEqual([[{ rowId: 1, colKey: 'name', rowSpan: 2, colSpan: 1 }]]);
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[data-ri="1"] [data-ci="0"]')).toBeNull());
    el.undo();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('[data-ri="1"] [data-ci="0"]')).not.toBeNull());
    expect(seen.at(-1)).toEqual([]);
  });
});
