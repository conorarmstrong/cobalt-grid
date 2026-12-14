import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { applyChangeGate, DEFAULT_EDIT_RULES, type EditRules, type InvalidEdits, type KeyContext, type KeyDesc } from '@cobalt-grid/core/internal';
import { toKeyDesc } from '@cobalt-grid/core/internal/lazy';
import { createGridView } from '../view.js';
import type { EditorRef, EditorSpec } from '../contracts/editor.js';
import type { GridView } from '../contracts/view.js';
import { createEditorHost, type EditorHost } from '../editors/host.js';
import { coerceEditValue, editText, toBoolean } from '../editors/coerce.js';
import { defaultViewOptions, fakeEngine, testEnv } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90, editable: true },
  { key: 'on', title: 'On', dataType: 'boolean', width: 60, editable: true },
  { key: 'day', title: 'Day', dataType: 'date', width: 100, editable: true },
  { key: 'team', title: 'Team', dataType: 'select', width: 100, editable: true, options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
  { key: 'ro', title: 'Fixed', width: 80 },
];
const rows = (n: number): Rec[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i * 10, on: false, day: '2026-01-02', team: 'a', ro: 'x' }));

const live: Array<() => void> = [];
afterEach(() => {
  for (const f of live.splice(0)) f();
  document.body.innerHTML = '';
});

interface Setup {
  options?: Parameters<typeof defaultViewOptions<Rec>>[0];
  cols?: ColumnDef<Rec>[];
  rules?: Partial<EditRules>;
  mode?: InvalidEdits;
  editors?: ReadonlyArray<EditorSpec<Rec> | EditorRef<Rec>>;
  canEdit?: (row: GridRow<Rec>, col: ColumnDef<Rec>) => boolean;
  initialOf?: (row: GridRow<Rec>, col: ColumnDef<Rec>) => unknown;
}

function mount(o: Setup = {}) {
  const engine = fakeEngine(rows(20), o.cols ?? COLS);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const wrote: Array<{ label: string; mutations: unknown[] }> = [];
  const editors: EditorHost<Rec> = createEditorHost<Rec>({
    editors: o.editors,
    canEdit: o.canEdit,
    initialOf: o.initialOf,
    session: () => ({
      bind: (v) => v,
      gate: (edits, source) =>
        applyChangeGate<Rec, (typeof edits)[number]>(edits, source, {
          readOnly: false,
          mode: o.mode,
          unreadable: () => 'unreadable',
          shown: (_r, _c, stored) => stored,
        }),
      mode: () => o.mode,
      formulas: true,
      wrote: ({ label, mutations }) => wrote.push({ label, mutations }),
      rules: { ...DEFAULT_EDIT_RULES, ...o.rules },
    }),
  });
  const view: GridView<Rec> = createGridView<Rec>(host, {
    engine,
    options: defaultViewOptions<Rec>({ initialSize: { width: 700, height: 300 }, ...o.options }),
    listen: false,
    callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
    features: [editors.feature as never],
    editors: [],
    gestures: [],
    keyHandlers: [],
    adoptCss: () => undefined,
    env: testEnv(),
  });
  live.push(() => view.destroy());
  return { engine, host, view, editors, wrote };
}

type M = ReturnType<typeof mount>;
const editorEl = (m: M) => m.host.querySelector<HTMLInputElement | HTMLSelectElement>('.cg-cell-editing .cg-cell-editor, .cg-cell-editing .cg-cell-editor-check, .cg-editor-pop .cg-cell-editor');
const key = (el: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init });
  el.dispatchEvent(e);
  return e;
};
const typeInto = (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  el.value = v;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const value = (m: M, ri: number, colKey: string) => m.engine.getState().visibleRows[ri].data[colKey];

describe('inline editors', () => {
  it('opens a text editor in the cell, filled with the value and focused', () => {
    const m = mount();
    expect(m.editors.begin(1, 0, { kind: 'api' })).toBe(true);
    const el = editorEl(m)!;
    expect(el.value).toBe('n1');
    expect(el.closest('.cg-cell-editing')?.getAttribute('data-ci')).toBe('0');
    expect(document.activeElement).toBe(el);
  });

  it('refuses a cell that cannot be edited', () => {
    const m = mount();
    expect(m.editors.begin(0, 5, { kind: 'api' })).toBe(false);
    expect(m.engine.getState().editingCell).toBeNull();
    expect(editorEl(m)).toBeNull();
  });

  it('a number is stored as a number, and Enter moves down', () => {
    const m = mount();
    m.editors.begin(1, 1, { kind: 'api' });
    const el = editorEl(m)!;
    expect(el.classList.contains('cg-cell-editor-num')).toBe(true);
    typeInto(el, '1,234.5');
    key(el, 'Enter');
    expect(value(m, 1, 'qty')).toBe(1234.5);
    expect(m.engine.getState().editingCell).toBeNull();
    expect(editorEl(m)).toBeNull();
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 1 });
    expect(m.wrote).toHaveLength(1);
  });

  it('Shift+Enter moves up, Tab right and Shift+Tab left', () => {
    const m = mount();
    m.editors.begin(2, 1, { kind: 'api' });
    key(editorEl(m)!, 'Enter', { shiftKey: true });
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    m.editors.begin(1, 1, { kind: 'api' });
    key(editorEl(m)!, 'Tab');
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 2 });
    m.editors.begin(1, 1, { kind: 'api' });
    key(editorEl(m)!, 'Tab', { shiftKey: true });
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 0 });
  });

  it('the edit rules say where Enter and Tab go', () => {
    const m = mount({ rules: { editEnterMoves: 'right', editTabMoves: 'stay' } });
    m.editors.begin(1, 0, { kind: 'api' });
    key(editorEl(m)!, 'Enter');
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
    m.editors.begin(1, 1, { kind: 'api' });
    key(editorEl(m)!, 'Tab');
    expect(m.engine.getState().activeCell).toMatchObject({ rowIndex: 1, colIndex: 1 });
  });

  it('Escape drops the value and gives the focus back to the grid', () => {
    const m = mount();
    m.editors.begin(1, 0, { kind: 'api' });
    typeInto(editorEl(m)!, 'changed');
    key(editorEl(m)!, 'Escape');
    expect(value(m, 1, 'name')).toBe('n1');
    expect(m.engine.getState().editingCell).toBeNull();
    expect(editorEl(m)).toBeNull();
    expect(document.activeElement).toBe(m.host);
  });

  it('leaving the editor commits, and cancels when editBlur says so', () => {
    const m = mount();
    m.editors.begin(1, 0, { kind: 'api' });
    typeInto(editorEl(m)!, 'kept');
    editorEl(m)!.dispatchEvent(new FocusEvent('blur'));
    expect(value(m, 1, 'name')).toBe('kept');
    const n = mount({ rules: { editBlur: 'cancel' } });
    n.editors.begin(1, 0, { kind: 'api' });
    typeInto(editorEl(n)!, 'dropped');
    editorEl(n)!.dispatchEvent(new FocusEvent('blur'));
    expect(value(n, 1, 'name')).toBe('n1');
    expect(n.engine.getState().editingCell).toBeNull();
  });

  it('an editor that was not touched changes nothing', () => {
    const m = mount();
    m.editors.begin(1, 1, { kind: 'api' });
    key(editorEl(m)!, 'Enter');
    expect(value(m, 1, 'qty')).toBe(10);
    expect(m.wrote).toHaveLength(0);
  });

  it('a key that starts the edit is the text, and Backspace-style empty text clears', () => {
    const m = mount();
    m.editors.begin(1, 0, { kind: 'key', text: 'z' });
    expect(editorEl(m)!.value).toBe('z');
    key(editorEl(m)!, 'Escape');
    m.editors.begin(1, 0, { kind: 'key', text: '' });
    expect(editorEl(m)!.value).toBe('');
  });

  it('the text of the key that started the edit is stored when it is left as it is', () => {
    const m = mount();
    m.editors.begin(1, 1, { kind: 'key', text: '7' });
    key(editorEl(m)!, 'Enter');
    expect(value(m, 1, 'qty')).toBe(7);
  });

  it('Enter that picks an input method candidate does not commit', () => {
    const m = mount();
    m.editors.begin(1, 0, { kind: 'key', text: '' });
    const el = editorEl(m)!;
    typeInto(el, 'nihon');
    key(el, 'Enter', { isComposing: true });
    key(el, 'Process');
    expect(m.engine.getState().editingCell).not.toBeNull();
    key(el, 'Enter');
    expect(value(m, 1, 'name')).toBe('nihon');
  });

  it('a select commits when a choice is made', () => {
    const m = mount();
    m.editors.begin(1, 4, { kind: 'api' });
    const el = editorEl(m) as HTMLSelectElement;
    expect(el.tagName).toBe('SELECT');
    expect(Array.from(el.options).map((o) => o.value)).toEqual(['a', 'b']);
    el.value = 'b';
    el.dispatchEvent(new Event('change', { bubbles: true }));
    expect(value(m, 1, 'team')).toBe('b');
    expect(m.engine.getState().editingCell).toBeNull();
    // A pick does not move the active cell
    expect(m.engine.getState().activeCell).toBeNull();
  });

  it('a box commits its state when it changes', () => {
    const m = mount();
    m.editors.begin(1, 2, { kind: 'api' });
    const el = editorEl(m) as HTMLInputElement;
    expect(el.type).toBe('checkbox');
    el.checked = true;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    expect(value(m, 1, 'on')).toBe(true);
  });

  it('a date opens as a date control, and as text when a key starts the edit', () => {
    const m = mount();
    m.editors.begin(1, 3, { kind: 'f2' });
    expect((editorEl(m) as HTMLInputElement).type).toBe('date');
    key(editorEl(m)!, 'Escape');
    m.editors.begin(1, 3, { kind: 'key', text: '2' });
    expect((editorEl(m) as HTMLInputElement).type).toBe('text');
  });

  it('a blocked entry keeps the editor open with the message, and a fixed one closes it', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name', width: 120, editable: true, validators: [(v) => (v === '' ? 'Name is needed' : true)] }, ...COLS.slice(1)];
    const m = mount({ cols, mode: 'block' });
    m.editors.begin(1, 0, { kind: 'api' });
    const el = editorEl(m)!;
    typeInto(el, '');
    key(el, 'Enter');
    expect(m.engine.getState().editingCell).not.toBeNull();
    expect(editorEl(m)!.classList.contains('cg-cell-editor-invalid')).toBe(true);
    expect(editorEl(m)!.title).toBe('Name is needed');
    expect(value(m, 1, 'name')).toBe('n1');
    typeInto(editorEl(m)!, 'ok');
    key(editorEl(m)!, 'Enter');
    expect(m.engine.getState().editingCell).toBeNull();
    expect(value(m, 1, 'name')).toBe('ok');
  });

  it('closes the editor when the engine stops editing, and when the view is destroyed', () => {
    const m = mount();
    m.editors.begin(1, 0, { kind: 'api' });
    expect(editorEl(m)).not.toBeNull();
    m.engine.setEditingCell(null);
    expect(editorEl(m)).toBeNull();
    m.editors.begin(1, 0, { kind: 'api' });
    const el = editorEl(m)!;
    m.view.destroy();
    expect(el.isConnected).toBe(false);
  });

  it('moves to the next edit without leaving an editor behind', () => {
    const m = mount();
    m.editors.begin(1, 0, { kind: 'api' });
    m.editors.begin(2, 0, { kind: 'api' });
    expect(m.host.querySelectorAll('.cg-cell-editor')).toHaveLength(1);
    expect(editorEl(m)!.value).toBe('n2');
  });

  it('a lazy editor loads when its column first matches, then draws', async () => {
    let loads = 0;
    const spec: EditorSpec<Rec> = {
      id: 'upper',
      cssParts: [],
      match: (col) => col.key === 'name',
      create: (ctx) => {
        const el = document.createElement('input');
        el.className = 'cg-cell-editor upper';
        el.value = String(ctx.initial).toUpperCase();
        return { el, focus: () => el.focus(), value: () => el.value, destroy: () => el.remove() };
      },
    };
    const ref: EditorRef<Rec> = {
      id: 'upper',
      part: 'editing',
      match: (col) => col.key === 'name',
      load: async () => {
        loads++;
        return spec;
      },
    };
    const m = mount({ editors: [ref] });
    m.editors.begin(1, 0, { kind: 'api' });
    expect(editorEl(m)).toBeNull();
    await vi.waitFor(() => expect(m.host.querySelector('.upper')).not.toBeNull());
    expect((m.host.querySelector('.upper') as HTMLInputElement).value).toBe('N1');
    expect(loads).toBe(1);
  });

  it('a lazy editor that fails to load ends the edit, and the failure is reported', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const ref: EditorRef<Rec> = { id: 'broken', part: 'editing', match: (col) => col.key === 'name', load: () => Promise.reject(new Error('offline')) };
    const m = mount({ editors: [ref] });
    m.editors.begin(1, 0, { kind: 'api' });
    expect(m.engine.getState().editingCell).not.toBeNull();
    await vi.waitFor(() => expect(m.engine.getState().editingCell).toBeNull());
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('the adapter says what can be edited and what an editor opens with', () => {
  it('canEdit replaces the column test', () => {
    const m = mount({ canEdit: (_row, col) => col.key === 'ro' });
    expect(m.editors.begin(0, 0, { kind: 'api' })).toBe(false);
    expect(m.editors.begin(0, 5, { kind: 'api' })).toBe(true);
  });

  it('initialOf gives the text the editor opens with', () => {
    const m = mount({ initialOf: (_row, col) => (col.key === 'name' ? '=A1' : undefined) });
    m.editors.begin(0, 0, { kind: 'f2' });
    expect(editorEl(m)!.value).toBe('=A1');
    m.engine.setEditingCell(null);
    m.editors.begin(0, 1, { kind: 'f2' });
    expect(editorEl(m)!.value).toBe('0');
  });
});

describe('editor placement', () => {
  const placed = (p: 'popup' | 'dialog'): ColumnDef<Rec>[] => [{ ...COLS[0], editorPlacement: p } as ColumnDef<Rec>, ...COLS.slice(1)];

  it('a pop-up sits in the pop-up layer under the cell, and the cell keeps its value', () => {
    const m = mount({ cols: placed('popup') });
    m.editors.begin(1, 0, { kind: 'api' });
    const pop = document.querySelector<HTMLElement>('.cg-popup-layer .cg-editor-pop')!;
    expect(pop).not.toBeNull();
    expect(pop.querySelector('input')?.value).toBe('n1');
    expect(m.host.querySelector('.cg-cell-editing .cg-cell-editor')).toBeNull();
    expect(m.host.querySelector('.cg-cell-editing')?.getAttribute('data-ci')).toBe('0');
    expect(pop.style.position).toBe('fixed');
    // it is placed as it opens, not on the next frame
    expect(pop.style.top).not.toBe('');
    expect(pop.style.left).not.toBe('');
    typeInto(pop.querySelector('input')!, 'popped');
    key(pop.querySelector('input')!, 'Enter');
    expect(value(m, 1, 'name')).toBe('popped');
    expect(document.querySelector('.cg-popup-layer .cg-editor-pop')).toBeNull();
  });

  it('a dialog is modal and titled, and a click on the backdrop leaves it as editBlur says', () => {
    const m = mount({ cols: placed('dialog') });
    m.editors.begin(1, 0, { kind: 'api' });
    const dlg = document.querySelector<HTMLElement>('.cg-editor-backdrop .cg-editor-dialog')!;
    expect(dlg.getAttribute('role')).toBe('dialog');
    expect(dlg.getAttribute('aria-modal')).toBe('true');
    expect(dlg.getAttribute('aria-label')).toBe('Name');
    typeInto(dlg.querySelector('input')!, 'saved');
    document.querySelector('.cg-editor-backdrop')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(value(m, 1, 'name')).toBe('saved');
    expect(document.querySelector('.cg-editor-backdrop')).toBeNull();
    const n = mount({ cols: placed('dialog'), rules: { editBlur: 'cancel' } });
    n.editors.begin(1, 0, { kind: 'api' });
    typeInto(document.querySelector('.cg-editor-backdrop input')!, 'lost');
    document.querySelector('.cg-editor-backdrop')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(value(n, 1, 'name')).toBe('n1');
  });

  it('a pop-up flips above its cell when there is no room below', () => {
    const m = mount({ cols: placed('popup') });
    vi.spyOn(m.view, 'cellRect').mockReturnValue({ left: 10, right: 130, top: 700, bottom: 736, width: 120, height: 36, x: 10, y: 700, toJSON: () => ({}) } as DOMRect);
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 50 });
    try {
      m.editors.begin(1, 0, { kind: 'api' });
      m.engine.setActiveCell({ rowIndex: 1, colIndex: 0 });
      const pop = document.querySelector<HTMLElement>('.cg-editor-pop')!;
      expect(pop.style.top).toBe('650px');
      expect(pop.style.left).toBe('10px');
    } finally {
      delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
    }
  });
});

describe('keys that start an edit', () => {
  const kc = (m: M, k: string, extra: Partial<KeyDesc> = {}) => {
    const desc = { ...toKeyDesc({ key: k, code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, repeat: false }, false, false, 'body'), ...extra };
    const ctx: KeyContext<Rec> = { engine: m.engine, view: m.view, editing: m.engine.getState().editingCell !== null, headerFocused: false };
    return m.editors.keys.key(desc, new KeyboardEvent('keydown', { key: k }), ctx);
  };

  it('typing opens the editor with the key as its text', () => {
    const m = mount();
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    expect(kc(m, 'q')).toBe('handled');
    expect(editorEl(m)!.value).toBe('q');
  });

  it('F2 and Enter open it with the value', () => {
    const m = mount();
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    expect(kc(m, 'F2')).toBe('handled');
    expect(editorEl(m)!.value).toBe('n1');
    key(editorEl(m)!, 'Escape');
    expect(kc(m, 'Enter')).toBe('handled');
    expect(editorEl(m)!.value).toBe('n1');
  });

  it('passes shortcuts, other keys, cells that cannot be edited and keys while editing', () => {
    const m = mount();
    expect(kc(m, 'a')).toBe('pass');
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 5 });
    expect(kc(m, 'a')).toBe('pass');
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    expect(kc(m, 'a', { ctrl: true })).toBe('pass');
    expect(kc(m, 'ArrowDown')).toBe('pass');
    expect(kc(m, 'a', { target: 'editor' })).toBe('pass');
    expect(kc(m, 'x')).toBe('handled');
    expect(kc(m, 'y')).toBe('pass');
  });

  it('a key an input method has opens the editor empty', () => {
    const m = mount();
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    expect(kc(m, 'Process', { ime: true })).toBe('handled');
    expect(editorEl(m)!.value).toBe('');
  });
});

describe('reading typed text', () => {
  it('reads numbers, percentages, booleans and options', () => {
    const num = { key: 'n', title: 'N', dataType: 'number' } as ColumnDef<Rec>;
    expect(coerceEditValue(num, '1,200.5')).toBe(1200.5);
    expect(coerceEditValue(num, '  ')).toBeNull();
    expect(coerceEditValue(num, 'abc')).toBe('abc');
    const pct = { key: 'p', title: 'P', dataType: 'percent' } as ColumnDef<Rec>;
    expect(coerceEditValue(pct, '12.5%')).toBe(0.125);
    expect(coerceEditValue(pct, '0.125')).toBe(0.125);
    expect(editText(0.125, pct)).toBe('12.5%');
    const bool = { key: 'b', title: 'B', dataType: 'boolean' } as ColumnDef<Rec>;
    expect(coerceEditValue(bool, 'false')).toBe(false);
    expect(toBoolean('false')).toBe(false);
    expect(toBoolean('yes')).toBe(true);
    const sel = { key: 's', title: 'S', dataType: 'select', options: [{ value: 1, label: 'One' }] } as ColumnDef<Rec>;
    expect(coerceEditValue(sel, '1')).toBe(1);
  });
});

describe('row edit mode cells', () => {
  const cellsOf = (m: M, ri: number) => Array.from(m.host.querySelectorAll<HTMLElement>(`[data-ri="${ri}"] .cg-cell`));

  it('every cell the adapter names in the editing row is an editing cell, and no other row is', () => {
    const m = mount({ options: { rowEdit: (_row, col) => col.key === 'name' || col.key === 'qty' } });
    m.engine.setEditingCell({ rowIndex: 1, colIndex: 0 });
    const editing = cellsOf(m, 1).filter((c) => c.classList.contains('cg-cell-editing'));
    expect(editing.map((c) => c.getAttribute('data-ci'))).toEqual(['0', '1']);
    expect(cellsOf(m, 2).some((c) => c.classList.contains('cg-cell-editing'))).toBe(false);
    m.engine.setEditingCell(null);
    expect(m.host.querySelector('.cg-cell-editing')).toBeNull();
  });

  it('asks only while a cell is edited', () => {
    const rowEdit = vi.fn(() => true);
    const m = mount({ options: { rowEdit } });
    expect(rowEdit).not.toHaveBeenCalled();
    m.engine.setEditingCell({ rowIndex: 1, colIndex: 0 });
    expect(rowEdit).toHaveBeenCalled();
  });
});
