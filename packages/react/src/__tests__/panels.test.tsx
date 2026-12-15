import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const rows = [
  { id: 1, a: 'x', b: 2, c: 'p' },
  { id: 2, a: 'y', b: 3, c: 'q' },
];
const columns = [
  { key: 'a', title: 'Alpha' },
  { key: 'b', title: 'Beta', dataType: 'number' as const },
  { key: 'c', title: 'Gamma' },
];

function mount(props: Partial<CobaltGridProps> = {}) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  act(() => root!.render(<CobaltGrid rows={rows} columns={columns} {...props} />));
}
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const click = (el: Element | null) => act(() => void (el as HTMLElement).click());

describe('icons', () => {
  it('draws the built-in icon by default and an override when given', () => {
    mount();
    expect(q('.cg-toolbar .cg-icon-custom')).toBeNull();
    expect(q('.cg-toolbar svg.cg-icon')).not.toBeNull();
    mount({ icons: { search: <b data-testid="mine">S</b>, undo: ({ size }) => <i className="mine-fn">{size}</i> } });
    expect(q('.cg-search .cg-icon-custom b')).not.toBeNull();
    expect(q('.cg-icon-custom .mine-fn')?.textContent).toBe('14');
    expect(q('.cg-search svg')).toBeNull();
  });
});

describe('toolbar and status bar items', () => {
  it('keeps the default layout in two groups', () => {
    mount();
    expect(host.querySelectorAll('.cg-toolbar-group')).toHaveLength(2);
    expect(q('.cg-toolbar')?.textContent).toContain('Export');
  });

  it('shows only the items asked for, in order, with custom items', () => {
    mount({
      toolbarItems: ['export', { key: 'mine', render: () => <button className="mine">Mine</button> }, 'search'],
      statusBarItems: ['zoom', { key: 's', render: ({ api }) => <span className="mine-s">{typeof api.undo}</span> }, 'rows'],
      enableZoom: true,
    });
    expect(host.querySelectorAll('.cg-toolbar-group')).toHaveLength(1);
    const kids = Array.from(q('.cg-toolbar-group')!.children).map((c) => c.className);
    expect(kids[1]).toBe('mine');
    expect(q('.cg-toolbar')?.textContent).not.toContain('Columns');
    const bar = Array.from(q('.cg-status-bar')!.children).map((c) => c.className);
    expect(bar).toEqual(['cg-status-group cg-zoom', 'mine-s', 'cg-status-group']);
    expect(q('.mine-s')?.textContent).toBe('function');
  });

  it('puts the extras where the list puts them', () => {
    mount({ toolbarItems: ['fill', 'extras'], toolbarExtras: <span className="x">X</span> });
    const groups = host.querySelectorAll('.cg-toolbar-group');
    expect(groups[0].children).toHaveLength(0);
    expect(groups[1].querySelector('.x')).not.toBeNull();
  });
});

describe('tooltips', () => {
  const hover = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
  const cutOff = (el: HTMLElement) => {
    Object.defineProperty(el, 'scrollWidth', { value: 200, configurable: true });
    Object.defineProperty(el, 'clientWidth', { value: 50, configurable: true });
  };

  it('leaves the browser tooltip alone unless enabled', () => {
    mount();
    const cell = q('.cg-header-cell')!;
    hover(cell);
    expect(cell.getAttribute('title')).toBe('Alpha');
    expect(document.querySelector('.cg-tooltip')).toBeNull();
  });

  it('shows a tooltip for cut-off text after the delay and hands the title back', () => {
    vi.useFakeTimers();
    mount({ tooltips: { showDelay: 100 } });
    const cell = host.querySelector<HTMLElement>('.cg-cell[data-ci="0"]')!;
    cutOff(cell);
    hover(cell);
    expect(document.querySelector('.cg-tooltip')).toBeNull();
    act(() => void vi.advanceTimersByTime(120));
    expect(document.querySelector('.cg-tooltip')?.textContent).toBe('x');
    expect(cell.getAttribute('aria-describedby')).toBe(document.querySelector('.cg-tooltip')!.id);
    act(() => void cell.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
    // A short pause, so the pointer can cross the gap to the tooltip
    expect(document.querySelector('.cg-tooltip')).not.toBeNull();
    act(() => void vi.advanceTimersByTime(150));
    expect(document.querySelector('.cg-tooltip')).toBeNull();
  });

  it('stays while the pointer moves onto the tooltip, and goes when it leaves it', () => {
    vi.useFakeTimers();
    mount({ tooltips: { showDelay: 0 } });
    const head = q('.cg-header-cell')!;
    hover(head);
    act(() => void vi.advanceTimersByTime(10));
    const tip = document.querySelector('.cg-tooltip')!;
    act(() => void head.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })));
    act(() => void tip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    act(() => void tip.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    act(() => void tip.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false })));
    act(() => void vi.advanceTimersByTime(500));
    expect(document.querySelector('.cg-tooltip')).not.toBeNull();
    act(() => void tip.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body })));
    act(() => void tip.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false })));
    expect(document.querySelector('.cg-tooltip')).toBeNull();
  });

  describe('with the keyboard', () => {
    const focusOn = (cell: Element) => {
      const grid = q('.cg-viewport')!;
      if (!cell.id) cell.id = 'test-active';
      act(() => {
        grid.focus();
        grid.setAttribute('aria-activedescendant', cell.id);
      });
      return grid;
    };

    it('shows the tooltip of the active header and goes when the active cell moves away', async () => {
      vi.useFakeTimers();
      mount({ tooltips: { showDelay: 50 } });
      const head = q('.cg-header-cell')!;
      const grid = focusOn(head);
      await act(async () => void (await vi.advanceTimersByTimeAsync(80)));
      expect(document.querySelector('.cg-tooltip')?.textContent).toBe('Alpha');
      expect(head.getAttribute('aria-describedby')).toBe(document.querySelector('.cg-tooltip')!.id);
      act(() => void grid.removeAttribute('aria-activedescendant'));
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(document.querySelector('.cg-tooltip')).toBeNull();
    });

    it('hides on Escape without moving the focus, and does not come back for the same cell', async () => {
      vi.useFakeTimers();
      mount({ tooltips: { showDelay: 0 } });
      const head = q('.cg-header-cell')!;
      const grid = focusOn(head);
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(document.querySelector('.cg-tooltip')).not.toBeNull();
      act(() => void grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      expect(document.querySelector('.cg-tooltip')).toBeNull();
      expect(document.activeElement).toBe(grid);
      act(() => void head.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(document.querySelector('.cg-tooltip')).toBeNull();
    });

    it('goes when the focus leaves the grid', async () => {
      vi.useFakeTimers();
      mount({ tooltips: { showDelay: 0 } });
      const grid = focusOn(q('.cg-header-cell')!);
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(document.querySelector('.cg-tooltip')).not.toBeNull();
      act(() => void grid.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body })));
      expect(document.querySelector('.cg-tooltip')).toBeNull();
    });

    it('shows the tooltip of an active cell whose text is cut off', async () => {
      vi.useFakeTimers();
      mount({ tooltips: { showDelay: 0 } });
      const cell = host.querySelector<HTMLElement>('.cg-cell[data-ci="0"]')!;
      cutOff(cell);
      focusOn(cell);
      await act(async () => void (await vi.advanceTimersByTimeAsync(10)));
      expect(document.querySelector('.cg-tooltip')?.textContent).toBe('x');
    });
  });

  it('shows a header description only when asked, and hides on Escape', () => {
    vi.useFakeTimers();
    mount({ tooltips: { showDelay: 0, onlyWhenTruncated: true } });
    const head = q('.cg-header-cell')!;
    hover(head);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.querySelector('.cg-tooltip')).toBeNull();
    expect(head.hasAttribute('title')).toBe(false);
    act(() => void head.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
    expect(head.getAttribute('title')).toBe('Alpha');

    mount({ tooltips: { showDelay: 0 } });
    hover(head);
    act(() => void vi.advanceTimersByTime(10));
    expect(document.querySelector('.cg-tooltip')?.textContent).toBe('Alpha');
    act(() => void q('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('.cg-tooltip')).toBeNull();
  });
});

describe('saved layout', () => {
  const store = () => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  };

  it('saves changes after a delay and applies them on the next load', () => {
    vi.useFakeTimers();
    const storage = store();
    let api: CobaltGridApi | null = null;
    mount({ persistState: { key: 'k', storage, delay: 50 }, apiRef: { current: null }, onGridReady: (a) => (api = a) });
    act(() => api!.engine.setColumnHidden('b', true));
    expect(storage.data.has('k')).toBe(false);
    act(() => void vi.advanceTimersByTime(60));
    expect(JSON.parse(storage.data.get('k')!).hiddenColumns).toEqual(['b']);
    act(() => root!.unmount());
    root = null;
    document.body.innerHTML = '';
    mount({ persistState: { key: 'k', storage } });
    expect(Array.from(host.querySelectorAll('.cg-header-cell')).map((h) => h.getAttribute('data-col-key'))).toEqual(['a', 'c']);
  });

  it('ignores unreadable storage and can forget the layout', () => {
    const storage = store();
    storage.data.set('k', '{not json');
    let api: CobaltGridApi | null = null;
    mount({ persistState: { key: 'k', storage }, onGridReady: (a) => (api = a) });
    expect(host.querySelectorAll('.cg-header-cell')).toHaveLength(3);
    act(() => api!.clearSavedState());
    expect(storage.data.has('k')).toBe(false);
  });

  it('survives storage that throws', () => {
    const storage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(() => mount({ persistState: { key: 'k', storage } })).not.toThrow();
  });
});

describe('full screen', () => {
  it('has no button unless enabled', () => {
    mount();
    expect(q('[aria-label="Full screen"]')).toBeNull();
  });

  it('fills the window where the browser has no full screen mode, and Escape leaves it', () => {
    const onFullScreenChange = vi.fn();
    mount({ enableFullScreen: true, onFullScreenChange });
    click(q('[aria-label="Full screen"]'));
    expect(q('.cg-root')!.classList.contains('cg-fullscreen')).toBe(true);
    expect(onFullScreenChange).toHaveBeenLastCalledWith(true);
    expect(q('[aria-label="Exit full screen"]')?.getAttribute('aria-pressed')).toBe('true');
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(q('.cg-root')!.classList.contains('cg-fullscreen')).toBe(false);
    expect(onFullScreenChange).toHaveBeenLastCalledWith(false);
  });

  it('is driven by the api', () => {
    let api: CobaltGridApi | null = null;
    mount({ enableFullScreen: true, onGridReady: (a) => (api = a) });
    act(() => api!.setFullScreen(true));
    expect(api!.isFullScreen()).toBe(true);
    act(() => api!.setFullScreen(false));
    expect(api!.isFullScreen()).toBe(false);
  });
});

describe('side bar', () => {
  it('is absent by default', () => {
    mount();
    expect(q('.cg-sidebar')).toBeNull();
  });

  it('opens the columns panel from its tab and closes with Escape, returning focus', async () => {
    mount({ sideBar: true });
    const tab = q('.cg-sidebar-tab')!;
    expect(tab.getAttribute('aria-expanded')).toBe('false');
    click(tab);
    expect(tab.getAttribute('aria-expanded')).toBe('true');
    const panel = q('.cg-sidebar-panel')!;
    expect(panel.getAttribute('aria-labelledby')).toBe(q('.cg-sidebar-head strong')!.id);
    expect(panel.textContent).toContain('Alpha');
    act(() => void panel.querySelector('input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(q('.cg-sidebar-panel')).toBeNull();
    expect(document.activeElement).toBe(tab);
  });

  it('takes panels of its own, a controlled key and a position', () => {
    const onOpenChange = vi.fn();
    mount({
      sideBar: {
        position: 'start',
        open: 'mine',
        onOpenChange,
        panels: ['columns', { key: 'mine', title: 'Mine', icon: <span className="own-icon" />, render: ({ api }) => <p className="own">{typeof api.focus}</p> }],
      },
    });
    expect(q('.cg-sidebar-start')).not.toBeNull();
    expect(q('.own')?.textContent).toBe('function');
    expect(q('.own-icon')).not.toBeNull();
    click(q('[data-panel="columns"]'));
    expect(onOpenChange).toHaveBeenCalledWith('columns');
    // Controlled: it stays where the app left it
    expect(q('.own')).not.toBeNull();
  });

  it('a panel key alone is applied again when it changes, and the user is free between', () => {
    mount({ sideBar: { open: 'columns' } });
    expect(q('.cg-sidebar-panel')).not.toBeNull();
    click(q('.cg-sidebar-tab'));
    expect(q('.cg-sidebar-panel')).toBeNull();
    mount({ sideBar: { open: 'columns' } });
    expect(q('.cg-sidebar-panel')).toBeNull();
    mount({ sideBar: { open: 'filters' } });
    expect(q('.cg-sidebar-panel')).not.toBeNull();
  });

  it('opens and closes through the api', () => {
    let api: CobaltGridApi | null = null;
    mount({ sideBar: { open: null }, onGridReady: (a) => (api = a) });
    act(() => api!.openSideBar());
    expect(api!.getSideBarPanel()).toBe('columns');
    expect(q('.cg-sidebar-panel')).not.toBeNull();
    act(() => api!.closeSideBar());
    expect(api!.getSideBarPanel()).toBeNull();
  });

  it('ignores a panel name the grid does not provide', () => {
    mount({ sideBar: { panels: ['columns', 'nope'] } });
    expect(host.querySelectorAll('.cg-sidebar-tab')).toHaveLength(1);
  });
});

describe('columns panel', () => {
  let api: CobaltGridApi | null = null;
  const open = () => {
    mount({ sideBar: { open: 'columns' }, onGridReady: (a) => (api = a) });
    return q('.cg-sidebar-panel')!;
  };

  it('hides, shows and reorders columns', () => {
    const panel = open();
    const boxes = panel.querySelectorAll<HTMLInputElement>('.cg-tool-row input[type=checkbox]');
    act(() => void boxes[1].click());
    expect(api!.engine.getState().hiddenColumns.has('b')).toBe(true);
    click(panel.querySelector('[aria-label="Move down: Alpha"]'));
    expect(api!.engine.getState().columnOrder).toEqual(['b', 'a', 'c']);
    click(panel.querySelector('[aria-label="Move up: Gamma"]'));
    expect(api!.engine.getState().columnOrder).toEqual(['b', 'c', 'a']);
  });

  it('moves a searched column one place in the whole order', () => {
    const panel = open();
    const input = panel.querySelector<HTMLInputElement>('input[type=search]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Gamma');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    click(panel.querySelector('[aria-label="Move up: Gamma"]'));
    expect(api!.engine.getState().columnOrder).toEqual(['a', 'c', 'b']);
  });

  it('reorders by drag', () => {
    const panel = open();
    const rowsEl = panel.querySelectorAll<HTMLElement>('.cg-tool-row');
    const data = new Map<string, string>();
    const dataTransfer = {
      types: ['application/x-cg-column'],
      effectAllowed: '',
      setData: (k: string, v: string) => void data.set(k, v),
      getData: (k: string) => data.get(k) ?? '',
    };
    const fire = (el: Element, type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { dataTransfer, clientY: 0 });
      act(() => void el.dispatchEvent(e));
    };
    fire(rowsEl[0], 'dragstart');
    fire(rowsEl[2], 'dragover');
    fire(rowsEl[2], 'drop');
    // With no layout in jsdom the pointer counts as past the middle, so it drops after the target
    expect(api!.engine.getState().columnOrder).toEqual(['b', 'c', 'a']);
  });

  it('groups rows, and in pivot mode picks values and labels', () => {
    const panel = open();
    click(panel.querySelector('[aria-label="Group by: Alpha"]'));
    expect(api!.engine.getState().grouping.columns).toEqual(['a']);
    expect(q('.cg-area [aria-label="Remove grouping: Alpha"], .cg-area .cg-chip-remove')).not.toBeNull();
    expect(panel.querySelector('[aria-label="Use as a value: Beta"]')).toBeNull();

    act(() => void panel.querySelector<HTMLInputElement>('label.cg-check-row input')!.click());
    expect(api!.engine.getState().pivot.enabled).toBe(true);
    click(q('.cg-sidebar-panel [aria-label="Use as a value: Beta"]'));
    expect(api!.engine.getState().pivot.valueColumns).toEqual([{ colKey: 'b', aggFunc: 'sum' }]);
    click(q('.cg-sidebar-panel [aria-label="Use as a column label: Gamma"]'));
    expect(api!.engine.getState().pivot.pivotColumns).toEqual(['c']);
    const select = q('.cg-sidebar-panel select') as HTMLSelectElement;
    expect(select.getAttribute('aria-label')).toBe('Aggregation: Beta');
    click(q('.cg-sidebar-panel [aria-label="Remove: Gamma"]'));
    expect(api!.engine.getState().pivot.pivotColumns).toEqual([]);
  });
});
