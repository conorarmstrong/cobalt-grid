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

describe('title bar', () => {
  it('draws the title, content and buttons, and runs a button with the api', async () => {
    await act(async () => preload('extras' as never));
    const onClick = vi.fn();
    const m = mount({
      titleBar: {
        title: 'Sales',
        subtitle: 'Q1',
        children: (api) => <span className="mine">{api.engine.getState().visibleRows.length} rows</span>,
        actions: [
          { key: 'go', label: 'Go', onClick },
          { key: 'off', label: 'Off', onClick, disabled: true },
          { key: 'ic', label: 'Icon', icon: 'download', iconOnly: true, onClick },
        ],
      },
    });
    await act(async () => {});
    const bar = q(m.container, '.cg-titlebar') as HTMLElement;
    expect(q(bar, '.cg-titlebar-title')?.textContent).toBe('Sales');
    expect(q(bar, '.cg-titlebar-subtitle')?.textContent).toBe('Q1');
    expect(q(bar, '.mine')?.textContent).toBe('3 rows');
    const buttons = qa<HTMLButtonElement>(bar, 'button');
    expect(buttons.map((b) => b.disabled)).toEqual([false, true, false]);
    expect(buttons[2].getAttribute('aria-label')).toBe('Icon');
    click(buttons[0]);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0].engine).toBe(m.api.engine);
    // above the toolbar
    expect(bar.compareDocumentPosition(q(m.container, '.cg-toolbar') as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws none by default', () => {
    const m = mount({});
    expect(q(m.container, '.cg-titlebar')).toBeNull();
  });
});

describe('scroll options', () => {
  it('alwaysShowScrollbars marks the viewport', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ alwaysShowScrollbars: true });
    await act(async () => {});
    expect(q(m.container, '.cg-viewport')?.getAttribute('data-cg-scrollbars')).toBe('always');
    m.rerender({ alwaysShowScrollbars: false });
    expect(q(m.container, '.cg-viewport')?.hasAttribute('data-cg-scrollbars')).toBe(false);
  });

  it('scrollAxisLock keeps a gesture on its first axis', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ scrollAxisLock: true });
    await act(async () => {});
    const vp = q(m.container, '.cg-viewport') as HTMLElement;
    const wheel = (dx: number, dy: number) => {
      const e = new WheelEvent('wheel', { deltaX: dx, deltaY: dy, bubbles: true, cancelable: true });
      act(() => void vp.dispatchEvent(e));
      return e;
    };
    vp.scrollTop = 0;
    vp.scrollLeft = 0;
    // mostly vertical with a little sideways drift: the drift is dropped
    const first = wheel(3, 20);
    expect(first.defaultPrevented).toBe(true);
    expect(vp.scrollTop).toBe(20);
    expect(vp.scrollLeft).toBe(0);
    // still the same gesture, even when sideways is now bigger
    wheel(30, 5);
    expect(vp.scrollTop).toBe(25);
    expect(vp.scrollLeft).toBe(0);
    // a pure vertical wheel is left to the browser
    expect(wheel(0, 10).defaultPrevented).toBe(false);
  });
});

describe('empty area menu', () => {
  it('opens on a right click on the empty space and not on a cell', async () => {
    await act(async () => preload('menus'));
    await act(async () => preload('extras' as never));
    const m = mount({ emptyAreaMenu: true });
    await act(async () => {});
    const vp = q(m.container, '.cg-viewport') as HTMLElement;
    contextmenu(q(m.container, '.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement);
    await act(async () => {});
    // a cell keeps its own menu
    expect(labels()[0]).toMatch(/^Copy/);
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(menuItems()).toHaveLength(0);
    contextmenu(vp);
    await act(async () => {});
    expect(labels()[0]).toBe('Autosize all columns');
    expect(labels()).toHaveLength(3);
  });

  it('adds Clear filters when a filter is set, and hands the entries to a function', async () => {
    await act(async () => preload('menus'));
    await act(async () => preload('extras' as never));
    const seen: string[] = [];
    const m = mount({
      emptyAreaMenu: (params, defaults) => {
        seen.push(...defaults.map((d) => String((d as { key?: string }).key)));
        return [...defaults.slice(0, 1), { label: 'Mine', onSelect: () => seen.push(`mine@${params.x}`) }];
      },
    });
    act(() => m.api.engine.setQuickSearch('x'));
    await act(async () => {});
    contextmenu(q(m.container, '.cg-viewport') as HTMLElement);
    await act(async () => {});
    expect(seen[0]).toBe('clearFilters');
    expect(labels()[0]).toBe('Clear filters');
    click(menuItems()[1]);
    expect(seen[seen.length - 1]).toBe('mine@40');
  });
});

describe('pop-ups', () => {
  const over = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
  const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
  const popup = () => document.querySelector('.cg-popup') as HTMLElement | null;

  it('opens a cell pop-up after the pointer rests, and closes when it leaves', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ popups: { delay: 10, cell: (p) => (p.column.key === 'a' ? <b className="tip">{String(p.value)}!</b> : null) } });
    await act(async () => {});
    over(q(m.container, '.cg-body [data-ri="1"] [data-ci="1"]') as HTMLElement);
    await wait(30);
    expect(popup()).toBeNull();
    over(q(m.container, '.cg-body [data-ri="1"] [data-ci="0"]') as HTMLElement);
    expect(popup()).toBeNull();
    await wait(30);
    expect(popup()?.textContent).toBe('y!');
    act(() => void q(m.container, '.cg-viewport')!.dispatchEvent(new MouseEvent('mouseleave')));
    await wait(250);
    expect(popup()).toBeNull();
  });

  it('a row function covers cells the cell function skips, and a header gets its own', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({
      popups: { delay: 10, row: (p) => <i>row {p.rowIndex}</i>, header: (p) => <i>head {p.column.key}</i> },
    });
    await act(async () => {});
    over(q(m.container, '.cg-body [data-ri="2"] [data-ci="1"]') as HTMLElement);
    await wait(30);
    expect(popup()?.textContent).toBe('row 2');
    over(header(m, 'n'));
    await wait(30);
    expect(popup()?.textContent).toBe('head n');
  });

  it('click trigger opens on a click and Escape closes it', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ popups: { trigger: 'click', cell: () => <span>hi</span> } });
    await act(async () => {});
    over(q(m.container, '.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement);
    await wait(30);
    expect(popup()).toBeNull();
    click(q(m.container, '.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement);
    expect(popup()?.textContent).toBe('hi');
    key(document.body, 'Escape');
    expect(popup()).toBeNull();
  });

  it('a hover pop-up stays while the pointer is on it and goes when the pointer leaves it', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ popups: { delay: 10, cell: (p) => (p.column.key === 'a' ? <button className="tip">{String(p.value)}</button> : null) } });
    await act(async () => {});
    over(q(m.container, '.cg-body [data-ri="1"] [data-ci="0"]') as HTMLElement);
    await wait(30);
    expect(popup()).not.toBeNull();
    act(() => void q(m.container, '.cg-viewport')!.dispatchEvent(new MouseEvent('mouseleave')));
    act(() => void popup()!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    await wait(250);
    expect(popup()).not.toBeNull();
    act(() => void popup()!.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
    await wait(250);
    expect(popup()).toBeNull();
  });

  it('a hover pop-up does not take focus', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ popups: { delay: 10, cell: (p) => (p.column.key === 'a' ? <button className="tip">{String(p.value)}</button> : null) } });
    await act(async () => {});
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    over(q(m.container, '.cg-body [data-ri="1"] [data-ci="0"]') as HTMLElement);
    await wait(30);
    expect(popup()).not.toBeNull();
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it('closing a hover pop-up leaves a popup that api.showPopup asked for', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({ popups: { delay: 10, cell: (p) => (p.column.key === 'a' ? <b className="tip">{String(p.value)}</b> : null) } });
    await act(async () => {});
    act(() => m.api.showPopup({ x: 20, y: 30 }, <span className="asked">asked</span>));
    await act(async () => {});
    over(q(m.container, '.cg-body [data-ri="1"] [data-ci="0"]') as HTMLElement);
    await wait(30);
    expect(document.querySelectorAll('.cg-popup')).toHaveLength(2);
    act(() => void q(m.container, '.cg-viewport')!.dispatchEvent(new Event('scroll')));
    expect(document.querySelectorAll('.cg-popup')).toHaveLength(1);
    expect(popup()?.textContent).toBe('asked');
  });

  it('api.showPopup opens under an element or at a point, and hidePopup closes it', async () => {
    await act(async () => preload('extras' as never));
    const m = mount({});
    act(() => m.api.showPopup(header(m, 'a'), <span>by element</span>, { label: 'Note' }));
    await act(async () => {});
    expect(popup()?.textContent).toBe('by element');
    expect(popup()?.getAttribute('aria-label')).toBe('Note');
    act(() => m.api.showPopup({ x: 20, y: 30 }, <span>at point</span>));
    await act(async () => {});
    expect(popup()?.textContent).toBe('at point');
    act(() => m.api.hidePopup());
    expect(popup()).toBeNull();
  });
});
