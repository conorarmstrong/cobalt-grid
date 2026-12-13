import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { preload } from '../components/lazyParts.js';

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
const header = (m: Mounted, key: string) => q(m.container, `.cg-header-cell[data-col-key="${key}"]`) as HTMLElement;
const state = (m: Mounted) => m.api.engine.getState();
const click = (el: Element, init: MouseEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
  });
const dblclick = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
  });
const mouse = (target: EventTarget, type: string, clientX: number) =>
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX }));
  });
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
  });


const GCOLS: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', width: 100, groupHeader: 'Left' },
  { key: 'n', title: 'N', width: 100, groupHeader: 'Left' },
  { key: 'id', title: 'Id', width: 100 },
];
const band = (m: Mounted) => q(m.container, '.cg-header-band:not(.cg-header-band-empty)') as HTMLElement;
const contextmenu = (el: Element) =>
  act(() => {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
  });
const menuItems = () => qa(document.body, '[role="menuitem"]');
const labels = () => menuItems().map((i) => i.textContent);

describe('group header menu', () => {
  it('opens the built-in entries and acts on them', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: GCOLS, groupHeaders: { menu: true } });
    contextmenu(band(m));
    await act(async () => {});
    expect(labels()).toEqual(['Collapse group', 'Autosize group columns', 'Hide group columns']);
    click(menuItems()[2]);
    expect([...state(m).hiddenColumns].sort()).toEqual(['a', 'n']);
  });

  it('collapses from the menu and offers the group name when rename is on', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: GCOLS, groupHeaders: { menu: true, rename: true } });
    contextmenu(band(m));
    await act(async () => {});
    expect(labels()).toContain('Group name');
    click(menuItems()[0]);
    expect(state(m).hiddenColumns.size).toBe(1);
    contextmenu(band(m));
    await act(async () => {});
    expect(labels()[0]).toBe('Expand group');
  });

  it('hands the entries to a function', async () => {
    await act(async () => preload('menus'));
    const seen: string[] = [];
    const m = mount({
      columns: GCOLS,
      groupHeaders: {
        menu: (params, defaults) => {
          seen.push(params.name, ...defaults.map((d) => String((d as { key?: string }).key)));
          return [{ label: 'Mine', onSelect: () => seen.push('picked') }];
        },
      },
    });
    contextmenu(band(m));
    await act(async () => {});
    expect(seen).toEqual(['Left', 'toggleGroup', 'autosizeGroup', 'hideGroup']);
    expect(labels()).toEqual(['Mine']);
    click(menuItems()[0]);
    expect(seen[seen.length - 1]).toBe('picked');
  });

  it('opens no menu without the option', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: GCOLS, groupHeaders: {} });
    contextmenu(band(m));
    await act(async () => {});
    expect(menuItems()).toHaveLength(0);
  });
});

describe('group row menu', () => {
  it('has expand and collapse entries', async () => {
    await act(async () => preload('menus'));
    const m = mount({ columns: COLS, rows: [...ROWS, { id: 4, a: 'x', n: 5 }], enableContextMenu: true });
    act(() => m.api.engine.setGrouping({ columns: ['a'], defaultExpanded: true }));
    await act(async () => {});
    const groupRow = state(m).visibleRows.findIndex((r) => r.kind === 'group');
    expect(groupRow).toBeGreaterThanOrEqual(0);
    const cell = q(m.container, `.cg-body [data-ri="${groupRow}"] [data-ci]`) as HTMLElement;
    contextmenu(cell);
    await act(async () => {});
    expect(labels().slice(0, 3)).toEqual(['Collapse group', 'Expand all groups', 'Collapse all groups']);
    const before = state(m).visibleRows.length;
    click(menuItems()[2]);
    expect(state(m).visibleRows.length).toBeLessThan(before);
  });
});
