import React, { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { Workbook, type ColumnDef } from '@cobalt-grid/core';
import { CobaltWorkbook, type CobaltWorkbookApi, type CobaltWorkbookProps } from '../components/CobaltWorkbook.js';
import { de } from '../locales/de.js';
import { preloadLocale } from '../components/grid/localePreload.js';

type Rec = Record<string, unknown>;

beforeAll(async () => {
  // The pack's lazy half is a separate chunk, so it is loaded first to read these strings at once
  await preloadLocale('de');
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLElement }> = [];

afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const cols = (): ColumnDef<Rec>[] => [
  { key: 'A', title: 'A', editable: true, width: 100 },
  { key: 'B', title: 'B', dataType: 'number', editable: true, width: 100 },
];

function makeWorkbook(names = ['Alpha', 'Beta', 'Gamma']): Workbook {
  return new Workbook({
    sheets: names.map((name) => ({
      name,
      columns: cols(),
      rows: [
        { A: `${name} one`, B: 3 },
        { A: `${name} two`, B: 1 },
        { A: `${name} three`, B: 2 },
      ],
    })),
  });
}

function mount(props: Partial<CobaltWorkbookProps> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live.push({ root, container });
  const render = (p: Partial<CobaltWorkbookProps>) => act(() => root.render(<CobaltWorkbook {...p} />));
  render(props);
  return { container, rerender: render };
}

const tabs = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('[role="tab"]'));
const names = (c: HTMLElement) => tabs(c).map((t) => t.textContent);
const selectedName = (c: HTMLElement) => tabs(c).find((t) => t.getAttribute('aria-selected') === 'true')?.textContent;

function click(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

function key(el: Element, k: string, init: KeyboardEventInit = {}) {
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}

function dblclick(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  });
}

function contextMenu(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
  });
}

function type(input: HTMLInputElement, value: string) {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

const menuItem = (c: HTMLElement, label: string) =>
  Array.from(c.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find((b) => b.textContent === label)!;

function drag(type: string, el: Element, clientX = 0) {
  act(() => {
    el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
  });
}

describe('structure and ARIA', () => {
  it('renders a tablist, tabs and one visible tabpanel tied together', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    const list = container.querySelector('[role="tablist"]')!;
    expect(list.getAttribute('aria-label')).toBe('Sheets');
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(selectedName(container)).toBe('Alpha');
    const [first, second] = tabs(container);
    expect(first.tabIndex).toBe(0);
    expect(second.tabIndex).toBe(-1);
    const panels = container.querySelectorAll('[role="tabpanel"]');
    expect(panels).toHaveLength(1);
    expect(panels[0].getAttribute('aria-labelledby')).toBe(first.id);
    expect(first.getAttribute('aria-controls')).toBe(panels[0].id);
    expect(second.getAttribute('aria-controls')).toBeNull();
    expect(panels[0].textContent).toContain('Alpha one');
  });

  it('makes its own workbook from defaultSheets', () => {
    const { container } = mount({ defaultSheets: [{ name: 'Mine' }, { name: 'Yours' }] });
    expect(names(container)).toEqual(['Mine', 'Yours']);
  });

  it('applies the theme class to the root so the strip picks up the variables', () => {
    const { container } = mount({ workbook: makeWorkbook(), theme: 'paper' });
    expect(container.querySelector('.cg-wb')!.classList.contains('cg-theme-paper')).toBe(true);
  });
});

describe('switching', () => {
  it('switches on click and shows that sheet', () => {
    const onActive = vi.fn();
    const { container } = mount({ workbook: makeWorkbook(), onActiveSheetChange: onActive });
    const beta = tabs(container)[1];
    click(beta);
    expect(selectedName(container)).toBe('Beta');
    expect(onActive).toHaveBeenCalledWith(beta.id.split('-tab-')[1]);
    const visible = Array.from(container.querySelectorAll('[role="tabpanel"]')).filter(
      (p) => p.getAttribute('aria-hidden') !== 'true'
    );
    expect(visible).toHaveLength(1);
    expect(visible[0].textContent).toContain('Beta one');
  });

  it('keeps the grid of a visited sheet mounted, with its selection and filters', () => {
    const wb = makeWorkbook();
    const { container } = mount({ workbook: wb });
    const alpha = wb.sheets[0];
    act(() => {
      alpha.engine.setActiveCell({ rowIndex: 0, colIndex: 1 });
      alpha.engine.setFilters([{ colKey: 'B', operator: 'gt', value: 1 }] as never);
      alpha.engine.toggleSort('B');
    });
    const panelBefore = container.querySelector('[role="tabpanel"]')!;
    const viewport = panelBefore.querySelector<HTMLElement>('.cg-viewport')!;
    viewport.scrollTop = 40;

    click(tabs(container)[1]);
    click(tabs(container)[0]);

    const panelAfter = container.querySelector('[role="tabpanel"]:not([aria-hidden="true"])')!;
    expect(panelAfter).toBe(panelBefore);
    expect(panelAfter.querySelector<HTMLElement>('.cg-viewport')).toBe(viewport);
    expect(viewport.scrollTop).toBe(40);
    const state = alpha.engine.getState();
    // The first row (B is 3) sorts below the only other row left (B is 2), and the cell follows it
    expect(state.activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    expect(state.filters).toHaveLength(1);
    expect(state.sortModel[0].colKey).toBe('B');
  });

  it('does not mount a sheet until it is visited', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    expect(container.querySelectorAll('[role="tabpanel"]')).toHaveLength(1);
    click(tabs(container)[2]);
    expect(container.querySelectorAll('[role="tabpanel"]')).toHaveLength(2);
  });

  it('supports a controlled active sheet', () => {
    const wb = makeWorkbook();
    const onActive = vi.fn();
    const { container, rerender } = mount({ workbook: wb, activeSheetId: wb.sheets[0].id, onActiveSheetChange: onActive });
    click(tabs(container)[2]);
    expect(onActive).toHaveBeenCalledWith(wb.sheets[2].id);
    expect(selectedName(container)).toBe('Alpha');
    rerender({ workbook: wb, activeSheetId: wb.sheets[2].id, onActiveSheetChange: onActive });
    expect(selectedName(container)).toBe('Gamma');
    expect(wb.activeSheetId).toBe(wb.sheets[2].id);
  });

  it('starts on activeSheetId', () => {
    const { container } = mount({ defaultSheets: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }], activeSheetId: 'y' });
    expect(selectedName(container)).toBe('Y');
  });
});

describe('activeSheetId without a callback', () => {
  const defaultSheets = [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }, { id: 'z', name: 'Z' }];

  it('is applied again when it changes, and the user is free between', () => {
    const { container, rerender } = mount({ defaultSheets, activeSheetId: 'y' });
    expect(selectedName(container)).toBe('Y');
    click(tabs(container)[0]);
    expect(selectedName(container)).toBe('X');
    rerender({ defaultSheets, activeSheetId: 'y' });
    expect(selectedName(container)).toBe('X');
    rerender({ defaultSheets, activeSheetId: 'z' });
    expect(selectedName(container)).toBe('Z');
  });
});

describe('activeSheetId for a sheet that arrives later', () => {
  it('is applied once the sheet exists, and not forced again after the user moves', () => {
    const wb = new Workbook({ sheets: [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }] });
    const { container } = mount({ workbook: wb, activeSheetId: 'late' });
    expect(selectedName(container)).toBe('X');
    act(() => {
      wb.addSheet({ id: 'late', name: 'Late' });
      wb.setActiveSheet('x');
    });
    expect(selectedName(container)).toBe('Late');
    click(tabs(container)[1]);
    expect(selectedName(container)).toBe('Y');
    act(() => {
      wb.renameSheet('x', 'X2');
    });
    expect(selectedName(container)).toBe('Y');
  });
});

describe('keyboard', () => {
  it('moves between tabs with the arrow keys, wrapping, and with Home and End', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    const t = () => tabs(container);
    t()[0].focus();
    key(t()[0], 'ArrowRight');
    expect(selectedName(container)).toBe('Beta');
    expect(document.activeElement).toBe(t()[1]);
    key(t()[1], 'ArrowLeft');
    key(t()[0], 'ArrowLeft');
    expect(selectedName(container)).toBe('Gamma');
    key(t()[2], 'Home');
    expect(selectedName(container)).toBe('Alpha');
    key(t()[0], 'End');
    expect(selectedName(container)).toBe('Gamma');
    expect(document.activeElement).toBe(t()[2]);
  });

  it('switches sheets with Ctrl+PageDown and Ctrl+PageUp from a tab', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    const ev = key(tabs(container)[0], 'PageDown', { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(true);
    expect(selectedName(container)).toBe('Beta');
    key(tabs(container)[1], 'PageDown', { ctrlKey: true });
    expect(selectedName(container)).toBe('Gamma');
    key(tabs(container)[2], 'PageDown', { ctrlKey: true });
    expect(selectedName(container)).toBe('Gamma');
    key(tabs(container)[2], 'PageUp', { ctrlKey: true });
    expect(selectedName(container)).toBe('Beta');
  });

  it('switches sheets with Ctrl+PageDown from inside the grid, ahead of the grid', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    const viewport = container.querySelector('.cg-viewport')!;
    const ev = key(viewport, 'PageDown', { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(true);
    expect(selectedName(container)).toBe('Beta');
  });

  it('leaves a plain PageDown to the grid', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    key(container.querySelector('.cg-viewport')!, 'PageDown');
    expect(selectedName(container)).toBe('Alpha');
  });

  it('renames with F2', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    key(tabs(container)[1], 'F2');
    expect(container.querySelector('input.cg-wb-rename')).not.toBeNull();
    expect(container.querySelector<HTMLInputElement>('input.cg-wb-rename')!.value).toBe('Beta');
  });

  it('opens the sheet menu from the keyboard', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    key(tabs(container)[0], 'ContextMenu');
    expect(container.querySelector('[role="menu"]')).not.toBeNull();
    key(container.querySelector('[role="menu"]')!, 'Escape');
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });
});

describe('add', () => {
  it('adds a sheet with the plus button and switches to it', () => {
    const wb = makeWorkbook();
    const onChange = vi.fn();
    const { container } = mount({ workbook: wb, onWorkbookChange: onChange });
    click(container.querySelector('.cg-wb-add')!);
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma', 'Sheet4']);
    expect(selectedName(container)).toBe('Sheet4');
    expect(onChange.mock.calls[0][0]).toMatchObject({ type: 'add' });
  });

  it('tells a controlling parent about the new sheet', () => {
    const wb = makeWorkbook();
    const onActive = vi.fn();
    const { container } = mount({ workbook: wb, activeSheetId: wb.sheets[0].id, onActiveSheetChange: onActive });
    click(container.querySelector('.cg-wb-add')!);
    expect(onActive).toHaveBeenCalledWith(wb.sheets[3].id);
  });
});

describe('rename', () => {
  const edit = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input.cg-wb-rename')!;

  it('renames on double click and Enter', () => {
    const wb = makeWorkbook();
    const { container } = mount({ workbook: wb });
    dblclick(tabs(container)[1]);
    expect(edit(container).value).toBe('Beta');
    type(edit(container), 'Budget');
    key(edit(container), 'Enter');
    expect(names(container)).toEqual(['Alpha', 'Budget', 'Gamma']);
    expect(container.querySelector('input.cg-wb-rename')).toBeNull();
    expect(selectedName(container)).toBe('Budget');
    expect(document.activeElement).toBe(tabs(container)[1]);
  });

  it('cancels on Escape', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    dblclick(tabs(container)[0]);
    type(edit(container), 'Nope');
    key(edit(container), 'Escape');
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('commits a valid name on blur', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    dblclick(tabs(container)[0]);
    type(edit(container), 'Blurred');
    act(() => {
      edit(container).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(names(container)[0]).toBe('Blurred');
  });

  it('reverts on blur when the name is refused', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    dblclick(tabs(container)[0]);
    type(edit(container), 'beta');
    act(() => {
      edit(container).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(names(container)[0]).toBe('Alpha');
  });

  it.each([
    ['beta', 'That name is already in use'],
    ['', 'Enter a name'],
    ['a'.repeat(32), 'Use 31 characters or fewer'],
    ['a:b', 'A name cannot contain \\ / ? * [ ] :'],
    ["'a", 'A name cannot start or end with an apostrophe'],
  ])('keeps the editor open and explains a refused name %j', (value, message) => {
    const { container } = mount({ workbook: makeWorkbook() });
    dblclick(tabs(container)[0]);
    type(edit(container), value);
    key(edit(container), 'Enter');
    expect(edit(container)).not.toBeNull();
    expect(edit(container).getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(message);
    type(edit(container), 'Fine');
    expect(container.querySelector('[role="alert"]')).toBeNull();
    key(edit(container), 'Enter');
    expect(names(container)[0]).toBe('Fine');
  });

  it('rewrites formulas that point at the renamed sheet', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Data', columns: cols(), rows: [{ A: 'x', B: 1 }] },
        { name: 'View', columns: cols(), rows: [{ A: '=Data!B1', B: 0 }] },
      ],
    });
    const { container } = mount({ workbook: wb });
    dblclick(tabs(container)[0]);
    type(edit(container), 'My Data');
    key(edit(container), 'Enter');
    expect(wb.rowsAsText(wb.sheets[1])[0].data.A).toBe("='My Data'!B1");
  });

  it('keystrokes in the editor do not switch sheets', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    dblclick(tabs(container)[0]);
    key(edit(container), 'ArrowRight');
    key(edit(container), 'PageDown', { ctrlKey: true });
    expect(tabs(container)[0].getAttribute('aria-selected')).toBe('true');
    expect(edit(container)).not.toBeNull();
  });
});

describe('context menu', () => {
  it('lists the actions and disables the ones that cannot apply', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    contextMenu(tabs(container)[0]);
    const menu = container.querySelector('[role="menu"]')!;
    expect(menu.getAttribute('aria-label')).toBe('Sheet actions');
    expect(Array.from(menu.querySelectorAll('[role="menuitem"]')).map((b) => b.textContent)).toEqual([
      'Rename',
      'Duplicate',
      'Delete',
      'Move left',
      'Move right',
    ]);
    expect(menuItem(container, 'Move left').disabled).toBe(true);
    expect(menuItem(container, 'Move right').disabled).toBe(false);
    click(menuItem(container, 'Move right'));
    contextMenu(tabs(container)[2]);
    expect(menuItem(container, 'Move right').disabled).toBe(true);
  });

  it('renames from the menu', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    contextMenu(tabs(container)[1]);
    click(menuItem(container, 'Rename'));
    expect(container.querySelector('input.cg-wb-rename')).not.toBeNull();
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it('duplicates from the menu', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    contextMenu(tabs(container)[0]);
    click(menuItem(container, 'Duplicate'));
    expect(names(container)).toEqual(['Alpha', 'Alpha (2)', 'Beta', 'Gamma']);
    expect(selectedName(container)).toBe('Alpha (2)');
  });

  it('moves left and right', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    contextMenu(tabs(container)[1]);
    click(menuItem(container, 'Move left'));
    expect(names(container)).toEqual(['Beta', 'Alpha', 'Gamma']);
    contextMenu(tabs(container)[0]);
    click(menuItem(container, 'Move right'));
    contextMenu(tabs(container)[1]);
    click(menuItem(container, 'Move right'));
    expect(names(container)).toEqual(['Alpha', 'Gamma', 'Beta']);
  });

  it('deletes after confirmation and keeps the sheet when declined', () => {
    const confirm = vi.spyOn(window, 'confirm');
    const { container } = mount({ workbook: makeWorkbook() });
    confirm.mockReturnValueOnce(false);
    contextMenu(tabs(container)[1]);
    click(menuItem(container, 'Delete'));
    expect(confirm).toHaveBeenCalledWith('Delete the sheet "Beta"? This cannot be undone.');
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma']);
    confirm.mockReturnValueOnce(true);
    contextMenu(tabs(container)[1]);
    click(menuItem(container, 'Delete'));
    expect(names(container)).toEqual(['Alpha', 'Gamma']);
  });

  it('uses confirmDelete when given', () => {
    const confirmDelete = vi.fn(() => true);
    const { container } = mount({ workbook: makeWorkbook(), confirmDelete });
    contextMenu(tabs(container)[2]);
    click(menuItem(container, 'Delete'));
    expect(confirmDelete).toHaveBeenCalledWith('Gamma');
    expect(names(container)).toEqual(['Alpha', 'Beta']);
    expect(selectedName(container)).toBe('Beta');
  });

  it('will not delete the last sheet', () => {
    const { container } = mount({ workbook: makeWorkbook(['Only']), confirmDelete: () => true });
    contextMenu(tabs(container)[0]);
    expect(menuItem(container, 'Delete').disabled).toBe(true);
  });

  it('turns references to a deleted sheet into #REF!', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Data', columns: cols(), rows: [{ A: 'x', B: 1 }] },
        { name: 'View', columns: cols(), rows: [{ A: '=Data!B1', B: 0 }] },
      ],
    });
    const { container } = mount({ workbook: wb, confirmDelete: () => true });
    contextMenu(tabs(container)[0]);
    click(menuItem(container, 'Delete'));
    expect(wb.sheets[0].engine.getState().rawRows[0].data.A).toBe('=#REF!');
  });

  it('closes on an outside press and on Escape, and moves with the arrow keys', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    contextMenu(tabs(container)[0]);
    const menu = container.querySelector('[role="menu"]')!;
    const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'));
    expect(document.activeElement).toBe(items[0]);
    key(menu, 'ArrowDown');
    expect(document.activeElement).toBe(items[1]);
    key(menu, 'ArrowUp');
    key(menu, 'ArrowUp');
    expect(document.activeElement).toBe(items[items.length - 1]);
    act(() => {
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });
});

describe('drag to reorder', () => {
  it('moves a tab forward and backward', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    drag('dragstart', tabs(container)[0]);
    drag('dragover', tabs(container)[2], 0);
    expect(tabs(container)[2].className).toContain('cg-wb-drop-after');
    drag('drop', tabs(container)[2], 0);
    expect(names(container)).toEqual(['Beta', 'Gamma', 'Alpha']);
    drag('dragstart', tabs(container)[2]);
    drag('dragover', tabs(container)[0], 0);
    drag('drop', tabs(container)[0], 0);
    expect(names(container)).toEqual(['Beta', 'Alpha', 'Gamma']);
  });

  it('puts a tab before another when dropped on its left half', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    const target = tabs(container)[0];
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 100 } as DOMRect);
    drag('dragstart', tabs(container)[2]);
    drag('dragover', target, 110);
    expect(target.className).toContain('cg-wb-drop-before');
    drag('drop', target, 110);
    expect(names(container)).toEqual(['Gamma', 'Alpha', 'Beta']);
  });

  it('clears the marker when the drag ends and ignores foreign drags', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    drag('dragover', tabs(container)[1], 0);
    expect(container.querySelector('.cg-wb-drop-before, .cg-wb-drop-after')).toBeNull();
    drag('dragstart', tabs(container)[0]);
    drag('dragover', tabs(container)[1], 0);
    drag('dragend', tabs(container)[0]);
    expect(container.querySelector('.cg-wb-drop-before, .cg-wb-drop-after')).toBeNull();
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });
});

describe('read-only', () => {
  it('hides the plus button and the import button, and refuses every edit', () => {
    const wb = makeWorkbook();
    const { container } = mount({ workbook: wb, readOnly: true });
    expect(container.querySelector('.cg-wb-add')).toBeNull();
    expect(container.querySelector('[data-testid="cg-wb-file"]')).toBeNull();
    expect(tabs(container).every((t) => t.getAttribute('draggable') === 'false')).toBe(true);
    dblclick(tabs(container)[0]);
    key(tabs(container)[0], 'F2');
    expect(container.querySelector('input.cg-wb-rename')).toBeNull();
    contextMenu(tabs(container)[1]);
    const items = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    expect(items.every((b) => b.disabled)).toBe(true);
    drag('dragstart', tabs(container)[0]);
    drag('drop', tabs(container)[2], 0);
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('still switches sheets and exports', () => {
    const { container } = mount({ workbook: makeWorkbook(), readOnly: true });
    click(tabs(container)[1]);
    expect(selectedName(container)).toBe('Beta');
    expect(Array.from(container.querySelectorAll('.cg-wb-file-btn')).map((b) => b.textContent)).toEqual(['Export workbook']);
  });

  it('makes the cells read-only and restores them when switched off', () => {
    const wb = makeWorkbook();
    const { rerender } = mount({ workbook: wb, readOnly: true });
    expect(wb.sheets[0].engine.getState().columns.every((c) => c.editable === false)).toBe(true);
    rerender({ workbook: wb, readOnly: false });
    expect(wb.sheets[0].engine.getState().columns.every((c) => c.editable === true)).toBe(true);
  });
});

describe('xlsx', () => {
  it('exports the whole workbook through the api', () => {
    const apiRef = { current: null } as React.MutableRefObject<CobaltWorkbookApi | null>;
    mount({ workbook: makeWorkbook(), apiRef });
    const bytes = apiRef.current!.exportXlsx();
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('<sheet name="Alpha"');
    expect(text).toContain('<sheet name="Gamma"');
  });

  it('downloads a file from the export button', () => {
    const create = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const { container } = mount({ workbook: makeWorkbook(), fileName: 'plan' });
    const btn = Array.from(container.querySelectorAll('.cg-wb-file-btn')).find((b) => b.textContent === 'Export workbook')!;
    click(btn);
    expect(create).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalled();
  });

  it('imports a file into its own workbook and keeps sheet order', async () => {
    const source = new Workbook({
      sheets: [
        { name: 'Zed', columns: cols(), rows: [{ A: 'z', B: 1 }] },
        { name: 'Ann', columns: cols(), rows: [{ A: 'a', B: 2 }] },
      ],
    });
    const apiRef = { current: null } as React.MutableRefObject<CobaltWorkbookApi | null>;
    const onImport = vi.fn();
    const { container } = mount({ defaultSheets: [{ name: 'Old' }], apiRef, onImport });
    const bytes = (await import('@cobalt-grid/core')).workbookToXlsxBytes(source);
    await act(async () => {
      await apiRef.current!.importXlsx(bytes);
    });
    expect(names(container)).toEqual(['Zed', 'Ann']);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(selectedName(container)).toBe('Zed');
  });

  it('with a workbook of your own, an import only reports', async () => {
    const own = makeWorkbook();
    const apiRef = { current: null } as React.MutableRefObject<CobaltWorkbookApi | null>;
    const onImport = vi.fn();
    const { container } = mount({ workbook: own, apiRef, onImport });
    const bytes = apiRef.current!.exportXlsx();
    await act(async () => {
      await apiRef.current!.importXlsx(bytes);
    });
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(names(container)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(onImport.mock.calls[0][0]).not.toBe(own);
  });

  it('reads a chosen file and shows an error for a bad one', async () => {
    const onError = vi.fn();
    const apiRef = { current: null } as React.MutableRefObject<CobaltWorkbookApi | null>;
    const { container } = mount({ workbook: makeWorkbook(), apiRef, onImportError: onError });
    const input = container.querySelector<HTMLInputElement>('[data-testid="cg-wb-file"]')!;
    const bad = new File([new Uint8Array([1, 2, 3])], 'bad.xlsx');
    Object.defineProperty(input, 'files', { value: [bad], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(onError).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.cg-wb-import-error')!.textContent).toBe('Could not read that workbook');
  });
});

describe('locale', () => {
  it('uses the German pack for every string', () => {
    const { container } = mount({ workbook: makeWorkbook(), localeText: de });
    expect(container.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe('Tabellenblätter');
    expect(container.querySelector('.cg-wb-add')!.getAttribute('aria-label')).toBe('Blatt hinzufügen');
    contextMenu(tabs(container)[0]);
    expect(menuItem(container, 'Umbenennen')).toBeDefined();
    expect(menuItem(container, 'Duplizieren')).toBeDefined();
    expect(menuItem(container, 'Löschen')).toBeDefined();
  });
});

describe('cross-sheet formulas in the grid', () => {
  it('shows a value from another sheet and refreshes it when that sheet changes', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Data', columns: cols(), rows: [{ A: 'x', B: 7 }] },
        { name: 'View', columns: cols(), rows: [{ A: '=Data!B1*2', B: 0 }] },
      ],
    });
    const { container } = mount({ workbook: wb });
    click(tabs(container)[1]);
    expect(container.querySelector('[role="tabpanel"]:not([aria-hidden="true"])')!.textContent).toContain('14');
    const data = wb.sheets[0];
    act(() => {
      data.engine.updateCell(data.engine.getState().rawRows[0].id, 'B', 10);
    });
    expect(container.querySelector('[role="tabpanel"]:not([aria-hidden="true"])')!.textContent).toContain('20');
  });
});

describe('typing and remounting', () => {
  it('keeps every character typed into the rename box', () => {
    const { container } = mount({ workbook: makeWorkbook() });
    act(() => {
      tabs(container)[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    const select = vi.spyOn(HTMLInputElement.prototype, 'select');
    const input = container.querySelector<HTMLInputElement>('.cg-wb-rename')!;
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      set.call(input, 'S');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(input.value).toBe('S');
    expect(select).not.toHaveBeenCalled();
  });

  it('still refreshes other sheets after a StrictMode remount', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    const apiRef = { current: null } as React.MutableRefObject<CobaltWorkbookApi | null>;
    const sheets = [
      { name: 'Data', columns: cols(), rows: [{ A: 'x', B: 7 }] },
      { name: 'View', columns: cols(), rows: [{ A: '=Data!B1*2', B: 0 }] },
    ];
    act(() =>
      root.render(
        <StrictMode>
          <CobaltWorkbook defaultSheets={sheets} apiRef={apiRef} />
        </StrictMode>
      )
    );
    click(tabs(container)[1]);
    const panel = () => container.querySelector('[role="tabpanel"]:not([aria-hidden="true"])')!.textContent;
    expect(panel()).toContain('14');
    const engine = apiRef.current!.workbook.sheets[0].engine;
    act(() => engine.updateCell(engine.getState().rawRows[0].id, 'B', 10));
    expect(panel()).toContain('20');
  });
});

describe('whole column references in the grid', () => {
  it('sums a column on the same sheet and on another', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Data', columns: cols(), rows: [{ A: '=SUM(B:B)', B: 7 }, { A: '', B: 8 }] },
        { name: 'View', columns: cols(), rows: [{ A: '=SUM(Data!B:B)*2', B: 0 }] },
      ],
    });
    const { container } = mount({ workbook: wb });
    const panel = () => container.querySelector('[role="tabpanel"]:not([aria-hidden="true"])')!.textContent;
    expect(panel()).toContain('15');
    click(tabs(container)[1]);
    expect(panel()).toContain('30');
  });
});

describe('frozen rows', () => {
  const frozenTexts = (c: HTMLElement) => Array.from(c.querySelectorAll('.cg-frozen-rows .cg-row')).map((r) => r.textContent);
  const bodyTexts = (c: HTMLElement) => Array.from(c.querySelectorAll('.cg-body-rows .cg-row')).map((r) => r.textContent);

  it('keeps the first rows of a sheet in view, in the body', () => {
    const wb = new Workbook({
      sheets: [
        { name: 'Alpha', columns: cols(), rows: [{ A: 'one', B: 1 }, { A: 'two', B: 2 }, { A: 'three', B: 3 }], frozenRows: 2 },
        { name: 'Beta', columns: cols(), rows: [{ A: 'x', B: 1 }] },
      ],
    });
    const { container } = mount({ workbook: wb });
    expect(frozenTexts(container)).toEqual(['one1', 'two2']);
    expect(bodyTexts(container)).toEqual(['three3']);
    // Nothing is pinned: the rows are ordinary rows, so they edit, select and undo as rows do
    expect(wb.sheets[0].engine.getState().pinnedTopRows).toEqual([]);
    expect(wb.sheets[0].engine.getState().visibleRows.map((r) => r.data.A)).toEqual(['one', 'two', 'three']);
  });

  it('lets a frozen row be edited', () => {
    const wb = new Workbook({ sheets: [{ name: 'Alpha', columns: cols(), rows: [{ A: 'one', B: 1 }, { A: 'two', B: 2 }], frozenRows: 1 }] });
    const { container } = mount({ workbook: wb });
    const cell = container.querySelector('.cg-frozen-rows .cg-cell') as HTMLElement;
    dblclick(cell);
    const input = container.querySelector('.cg-frozen-rows input') as HTMLInputElement;
    expect(input).not.toBeNull();
    type(input, 'changed');
    key(input, 'Enter');
    expect(wb.sheets[0].engine.getState().rawRows[0].data.A).toBe('changed');
    expect(frozenTexts(container)[0]).toContain('changed');
  });

  it('follows setFrozen', () => {
    const wb = makeWorkbook(['Alpha']);
    const { container } = mount({ workbook: wb });
    expect(frozenTexts(container)).toEqual([]);
    act(() => wb.setFrozen(wb.sheets[0].id, { rows: 1 }));
    expect(frozenTexts(container)).toEqual(['Alpha one3']);
    act(() => wb.setFrozen(wb.sheets[0].id, { rows: 0 }));
    expect(frozenTexts(container)).toEqual([]);
  });

  it('keeps A1 references and formulas in place', () => {
    const wb = new Workbook({
      sheets: [{ name: 'S', columns: cols(), rows: [{ A: 'a', B: 5 }, { A: 'b', B: '=B1*2' }], frozenRows: 1 }],
    });
    const { container } = mount({ workbook: wb });
    expect(frozenTexts(container)).toEqual(['a5']);
    expect(bodyTexts(container)).toEqual(['b10']);
  });
});

describe('frozen columns', () => {
  const pinnedTitles = (c: HTMLElement) =>
    Array.from(c.querySelectorAll('.cg-header-cell.cg-pinned-left')).map((h) => h.textContent?.trim());

  it('pins the leading columns of a sheet left, and follows setFrozen', () => {
    const wb = new Workbook({ sheets: [{ name: 'S', columns: cols(), rows: [{ A: 'a', B: 1 }], frozenColumns: 1 }] });
    const { container } = mount({ workbook: wb });
    expect(pinnedTitles(container)).toEqual(['A']);
    act(() => wb.setFrozen(wb.sheets[0].id, { columns: 2 }));
    expect(pinnedTitles(container)).toEqual(['A', 'B']);
    act(() => wb.setFrozen(wb.sheets[0].id, { columns: 0 }));
    expect(pinnedTitles(container)).toEqual([]);
  });
});
