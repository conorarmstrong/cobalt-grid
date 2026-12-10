import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CellMutation, GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

// ---------- harness ----------

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

interface Mounted {
  container: HTMLDivElement;
  api: CobaltGridApi<Rec>;
  rerender: (next: Partial<Props>) => void;
  unmount: () => void;
}

const live: Array<{ root: Root; container: HTMLDivElement; done?: boolean }> = [];

afterEach(() => {
  for (const { root, container, done } of live.splice(0)) {
    if (!done) act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'pct', title: 'Pct', dataType: 'percent', width: 100, editable: true },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, editable: true },
  { key: 'ro', title: 'Locked', width: 100 },
];

const makeRows = (n = 5): Rec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    name: ['Alice', 'Bob', 'Carol', 'Dave', 'Eve'][i % 5] + (i >= 5 ? String(i) : ''),
    qty: [10, 30, 20, 50, 40][i % 5] + Math.floor(i / 5) * 100,
    pct: [0.1, 0.2, 0.3, 0.4, 0.5][i % 5],
    done: i % 2 === 1,
    ro: `r${i + 1}`,
  }));

function mount(props: Partial<Props> = {}): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current: Partial<Props> = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...current}
        onGridReady={(a) => {
          api = a;
          current.onGridReady?.(a);
        }}
      />
    );
  act(render);
  const entry: { root: Root; container: HTMLDivElement; done?: boolean } = { root, container };
  live.push(entry);
  return {
    container,
    get api() {
      return api as CobaltGridApi<Rec>;
    },
    rerender: (next) => {
      current = { ...current, ...next };
      act(render);
    },
    unmount: () => {
      entry.done = true;
      act(() => root.unmount());
    },
  };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E[] => Array.from(root.querySelectorAll<E>(sel));

const viewport = (m: Mounted): HTMLElement => q(m.container, '.cg-viewport') as HTMLElement;
const cell = (m: Mounted, ri: number, ci: number): HTMLElement => {
  const el = q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`);
  if (!el) throw new Error(`no cell ${ri},${ci}`);
  return el;
};
const header = (m: Mounted, key: string): HTMLElement => q(m.container, `.cg-header-cell[data-col-key="${key}"]`) as HTMLElement;
const state = (m: Mounted) => m.api.engine.getState();
const active = (m: Mounted) => {
  const a = state(m).activeCell;
  return a ? [a.rowIndex, a.colIndex] : null;
};
const data = (m: Mounted, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;

interface Mods {
  shift?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
}

function press(el: Element, key: string, mods: Mods = {}): KeyboardEvent {
  const ev = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    shiftKey: mods.shift,
    ctrlKey: mods.ctrl,
    metaKey: mods.meta,
    altKey: mods.alt,
  });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}

function mouse(el: Element, type: string, mods: Mods = {}, button = 0): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button,
        shiftKey: mods.shift,
        ctrlKey: mods.ctrl,
        metaKey: mods.meta,
      })
    );
  });
}

function clickCell(m: Mounted, ri: number, ci: number, mods: Mods = {}): void {
  const el = cell(m, ri, ci);
  mouse(el, 'mousedown', mods);
  act(() => {
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
}

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string): void {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}

const editor = (m: Mounted): HTMLInputElement | null => q<HTMLInputElement>(m.container, '.cg-cell-editor');

const formulaInput = (m: Mounted) => q<HTMLInputElement>(m.container, '.cg-formula-input') as HTMLInputElement;

describe('audit react grid', () => {
  it('formula bar does not write to a non-editable column', () => {
    const m = mount({ showFormulaBar: true });
    clickCell(m, 0, 4);
    setValue(formulaInput(m), '999');
    press(formulaInput(m), 'Enter');
    expect(data(m, 1).ro).toBe('r1');
  });

  it('formula bar respects a function editable that returns false', () => {
    const cols = [{ key: 'name', title: 'Name', width: 120, editable: () => false }] as CobaltGridColumn<Rec>[];
    const m = mount({ showFormulaBar: true, columns: cols });
    clickCell(m, 0, 0);
    setValue(formulaInput(m), 'Zed');
    press(formulaInput(m), 'Enter');
    expect(data(m, 1).name).toBe('Alice');
  });

  it('context-menu Cut keeps cells when the clipboard write fails', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    try {
      const m = mount();
      clickCell(m, 1, 0);
      mouse(cell(m, 1, 0), 'contextmenu', {}, 2);
      const cut = qa(document.body, '.cg-popover [role="menuitem"]').find((b) => (b.textContent ?? '').startsWith('Cut')) as HTMLElement;
      act(() => cut.click());
      await act(async () => {});
      expect(data(m, 2).name).toBe('Bob');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else delete (navigator as unknown as Record<string, unknown>).clipboard;
    }
  });

  it('single-value paste fill keeps a value containing a tab intact', () => {
    const m = mount();
    act(() => m.api.engine.updateCells([{ rowId: 1, colKey: 'name', value: 'a\tb' }]));
    clickCell(m, 0, 0);
    const vp = viewport(m);
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    const store: Record<string, string> = {};
    copy.clipboardData = { setData: (k: string, v: string) => (store[k] = v), getData: (k: string) => store[k] ?? '' };
    act(() => {
      vp.dispatchEvent(copy);
    });
    expect(store['text/plain']).toBe('"a\tb"');
    clickCell(m, 1, 0);
    clickCell(m, 2, 0, { shift: true });
    const paste = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { getData: () => store['text/plain'] };
    act(() => {
      vp.dispatchEvent(paste);
    });
    expect(data(m, 2).name).toBe('a\tb');
    expect(data(m, 3).name).toBe('a\tb');
  });
});
