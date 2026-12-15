import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { announcePart, editingPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await editingPart.load();

type Row = Record<string, unknown>;

const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
  { key: 'pin', title: 'Pin', dataType: 'masked', editable: true },
];

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  el.setAttribute('editable', '');
  document.body.appendChild(el);
  el.columns = columns;
  el.rows = [
    { id: 'a', name: 'Ann', qty: 1, pin: '1234' },
    { id: 'b', name: 'Bob', qty: 2, pin: '5678' },
  ];
  return el;
}

const live = (el: CobaltGridElement<Row>) => (el.shadowRoot!.querySelector('[aria-live="polite"]')!.textContent ?? '').replace('​', '');
const cell = (el: CobaltGridElement<Row>, ri: number, ci: number) => el.shadowRoot!.querySelector<HTMLElement>(`${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`)!;
function edit(el: CobaltGridElement<Row>, ri: number, ci: number, text: string): void {
  cell(el, ri, ci).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
  const input = cell(el, ri, ci).querySelector('input')!;
  input.value = text;
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}
const select = (el: CobaltGridElement<Row>, r1: number, c1: number) =>
  el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: r1, colIndex: c1 } }]);

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('announcements in the element', () => {
  it('say a cell edit with its column and new value', async () => {
    const el = mount();
    edit(el, 0, 0, 'Zed');
    await announcePart.load();
    await vi.waitFor(() => expect(live(el)).toBe('Name set to Zed'));
  });

  it('say an empty value as empty, and never say a masked one', async () => {
    const el = mount();
    edit(el, 0, 0, '');
    await vi.waitFor(() => expect(live(el)).toBe('Name set to empty'));
    edit(el, 0, 2, 'secret');
    await vi.waitFor(() => expect(live(el)).toBe('Pin set to '));
    expect(live(el)).not.toContain('secret');
  });

  it('say undo and redo', async () => {
    const el = mount();
    edit(el, 0, 0, 'Zed');
    await vi.waitFor(() => expect(live(el)).toBe('Name set to Zed'));
    el.undo();
    await vi.waitFor(() => expect(live(el)).toBe('Undone'));
    el.redo();
    await vi.waitFor(() => expect(live(el)).toBe('Redone'));
  });

  it('say a paste with its count', async () => {
    const el = mount();
    el.gridEngine.setActiveCell?.({ rowIndex: 0, colIndex: 0 } as never);
    el.edit?.pasteAt(0, 0, 'x\ty\nz\tw');
    await vi.waitFor(() => expect(live(el)).toBe('Pasted 4 cells'));
  });

  it('say the same text again by changing the mark', async () => {
    const el = mount();
    const node = el.shadowRoot!.querySelector('[aria-live="polite"]')!;
    edit(el, 0, 0, 'Zed');
    await vi.waitFor(() => expect(node.textContent).toBe('Name set to Zed'));
    const first = node.textContent;
    edit(el, 0, 0, 'Zed2');
    edit(el, 0, 0, 'Zed2');
    await vi.waitFor(() => expect(node.textContent).not.toBe(first));
  });

  it('say the size of a selection of several cells after a pause, and nothing for one cell', async () => {
    const el = mount();
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }]);
    await new Promise((r) => setTimeout(r, 300));
    expect(live(el)).toBe('');
    select(el, 1, 1);
    expect(live(el)).toBe('');
    await vi.waitFor(() => expect(live(el)).toBe('4 cells selected, 2 by 2'), { timeout: 1000 });
  });

  it('say only the last size of a drag', async () => {
    const el = mount();
    select(el, 0, 1);
    select(el, 1, 2);
    await vi.waitFor(() => expect(live(el)).toBe('6 cells selected, 2 by 3'), { timeout: 1000 });
  });

  it('say a refused change', async () => {
    const el = mount();
    el.gridEngine.rejectChange({ rowId: 'a', colKey: 'name' }, { message: 'Server said no' });
    await vi.waitFor(() => expect(live(el)).toBe('Change rejected: Server said no'));
  });

  it('use the text of localeText', async () => {
    const el = mount();
    el.localeText = { announceEdited: '{col} ist jetzt {value}' };
    edit(el, 0, 0, 'Zed');
    await vi.waitFor(() => expect(live(el)).toBe('Name ist jetzt Zed'));
  });
});
