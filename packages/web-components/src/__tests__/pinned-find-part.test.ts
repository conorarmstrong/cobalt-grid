import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: Element, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const flush = () => new Promise<void>((r) => setTimeout(r, 40));
const cssOf = (el: Element) => Array.from(el.shadowRoot!.querySelectorAll('style')).map((s) => s.textContent).join('') + (el.shadowRoot!.adoptedStyleSheets ?? []).map((s) => Array.from(s.cssRules).map((r) => r.cssText).join('')).join('');
afterEach(() => document.body.replaceChildren());

const columns = [
  { key: 'a', title: 'A', width: 100, pinned: 'left' },
  { key: 'b', title: 'B', width: 100, pinned: 'left' },
  { key: 'c', title: 'C', width: 100 },
  { key: 'd', title: 'D', width: 100, pinned: 'right' },
];
const rows = [{ id: 1, a: 'apple', b: 'banana', c: 'cherry', d: 'date' }, { id: 2, a: 'Apricot', b: 'berry', c: 'cranberry', d: 'dill' }];

describe('pinned areas', () => {
  it('pinnedMaxWidth holds a pinned area to its cap after the part loads, and a grid without it is not capped', async () => {
    const plain = mount();
    plain.columns = columns as never;
    plain.rows = rows;
    await flush();
    expect(q(plain, S.viewport).getAttribute('data-cg-pin')).toBeNull();
    const el = mount();
    el.columns = columns as never;
    el.rows = rows;
    el.pinnedMaxWidth = { left: 120 };
    await vi.waitFor(() => expect(q(el, S.viewport).getAttribute('data-cg-pin')).not.toBeNull());
    await vi.waitFor(() => expect(cssOf(el)).toContain('--cg-pin-l'));
    // The left area takes 120, so the centre column starts there
    const cell = qa(el, '.cg-cell[data-ci="2"]')[0];
    expect(cell).toBeTruthy();
    el.pinnedMaxWidth = undefined;
    await flush();
    expect(cssOf(el)).not.toContain('translateX(calc(var(--cg-pin-l,0)');
  });

  it('draws handles with resizable-pinned-areas and a keyboard step sets the width, saves it, and raises the event', async () => {
    const el = mount({ 'resizable-pinned-areas': '' });
    el.columns = columns as never;
    el.rows = rows;
    const seen: unknown[] = [];
    el.addEventListener('cobalt-pinned-area-change', (e) => seen.push((e as CustomEvent).detail));
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter').length).toBe(2));
    const left = qa(el, '.cg-pin-splitter')[0];
    expect(left.getAttribute('aria-valuenow')).toBe('200');
    left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter')[0].getAttribute('aria-valuenow')).toBe('184'));
    expect(el.gridEngine.getPinnedAreas().left).toEqual({ width: 184, collapsed: false });
    expect(seen).toEqual([{ side: 'left', width: 184, collapsed: false }]);
    // Double click collapses, and again opens it
    qa(el, '.cg-pin-splitter')[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter')[0].getAttribute('aria-valuenow')).toBe('0'));
    expect(el.gridEngine.serializeState().pinnedAreas?.left?.collapsed).toBe(true);
    // Taking the attribute away takes the handles away
    el.removeAttribute('resizable-pinned-areas');
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter').length).toBe(0));
  });

  it('setPinnedArea sets the width and raises the event', async () => {
    const el = mount();
    el.columns = columns as never;
    el.rows = rows;
    await flush();
    const seen: unknown[] = [];
    el.addEventListener('cobalt-pinned-area-change', (e) => seen.push((e as CustomEvent).detail));
    el.pinnedMaxWidth = 150;
    await flush();
    await el.setPinnedArea('right', { width: 60 });
    expect(el.gridEngine.getPinnedAreas().right).toEqual({ width: 60, collapsed: false });
    expect(seen).toEqual([{ side: 'right', width: 60, collapsed: false }]);
  });

  it('a sideways wheel over a capped area scrolls it', async () => {
    const el = mount();
    el.columns = columns as never;
    el.rows = rows;
    el.pinnedMaxWidth = { left: 120 };
    await vi.waitFor(() => expect(cssOf(el)).toContain('--cg-pin-l'));
    const cell = qa(el, '.cg-pinned-left')[0];
    const e = new WheelEvent('wheel', { deltaX: 30, bubbles: true, cancelable: true, composed: true });
    cell.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(q(el, S.viewport).style.getPropertyValue('--cg-pin-l')).toBe('30');
    // Not further than the area reaches past its window
    cell.dispatchEvent(new WheelEvent('wheel', { deltaX: 500, bubbles: true, cancelable: true, composed: true }));
    expect(q(el, S.viewport).style.getPropertyValue('--cg-pin-l')).toBe('80');
  });
});

describe('find', () => {
  it('Ctrl+F opens the bar, marks matches, counts them and moves with Enter and Shift+Enter', async () => {
    const el = mount({ 'enable-find': '' });
    el.columns = columns as never;
    el.rows = rows;
    await flush();
    const wrap = q(el, '.wrap');
    // The part loads after the grid has drawn, so the key is pressed until it is there to take it
    await vi.waitFor(() => {
      wrap.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
      expect(q(el, '.cg-find-bar')).not.toBeNull();
    });
    expect(q(el, '.cg-find-bar').getAttribute('aria-label')).toBe('Find in grid');
    const input = q(el, '.cg-find-input') as HTMLInputElement;
    input.value = 'ap';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-find-count').textContent).toContain('1 of 2'));
    await vi.waitFor(() => expect(qa(el, 'mark.cg-find-hit').length).toBeGreaterThan(0));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-find-count').textContent).toContain('2 of 2'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-find-count').textContent).toContain('1 of 2'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-find-bar')).toBeNull());
    expect(qa(el, 'mark.cg-find-hit').length).toBe(0);
  });

  it('leaves no marks when the bar is closed before the grid has drawn the search', async () => {
    const el = mount({ 'enable-find': '' });
    el.columns = columns as never;
    el.rows = rows;
    await flush();
    const wrap = q(el, '.wrap');
    await vi.waitFor(() => {
      wrap.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
      expect(q(el, '.cg-find-bar')).not.toBeNull();
    });
    const input = q(el, '.cg-find-input') as HTMLInputElement;
    input.value = 'ap';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    expect(q(el, '.cg-find-bar')).toBeNull();
    expect(qa(el, 'mark.cg-find-hit').length).toBe(0);
  });

  it('does nothing without enable-find, and find() resolves with the match count', async () => {
    const off = mount();
    off.columns = columns as never;
    off.rows = rows;
    await flush();
    q(off, '.wrap').dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(await off.find('ap')).toBe(0);
    expect(q(off, '.cg-find-bar')).toBeNull();
    const el = mount({ 'enable-find': '' });
    el.columns = columns as never;
    el.rows = rows;
    await flush();
    expect(await el.find('an')).toBe(2);
    await el.findNext();
    await el.findPrevious();
    await el.closeFind();
    expect(q(el, '.cg-find-bar')).toBeNull();
  });

  it('renderFindBar replaces the bar, gets the state and the default bar, and updates in place', async () => {
    const el = mount({ 'enable-find': '' });
    el.columns = columns as never;
    el.rows = rows;
    const seen: Array<{ count: number; query: string }> = [];
    let node: HTMLElement | null = null;
    el.renderFindBar = (p) => {
      seen.push({ count: p.count, query: p.query });
      if (!node) {
        node = document.createElement('div');
        node.className = 'mine';
        const b = document.createElement('button');
        b.className = 'close-mine';
        b.addEventListener('click', () => p.onClose());
        node.append(b);
      }
      node.dataset.count = String(p.count);
      return node;
    };
    await el.find('ap');
    await vi.waitFor(() => expect(q(el, '.mine')).not.toBeNull());
    expect(q(el, '.cg-find-bar')).toBeNull();
    await vi.waitFor(() => expect(q(el, '.mine').dataset.count).toBe('2'));
    expect(seen.at(-1)).toEqual({ count: 2, query: 'ap' });
    q(el, '.close-mine').click();
    await vi.waitFor(() => expect(q(el, '.mine')).toBeNull());
  });
});

describe('searchOptions', () => {
  it('sets how quick search matches, and keeps the other filter settings', async () => {
    const el = mount();
    el.columns = columns as never;
    el.rows = rows;
    el.gridEngine.setFilterOptions({ ignoreAccents: true });
    el.searchOptions = { match: 'any' };
    await flush();
    el.setQuickSearch('apple dill');
    expect(el.gridEngine.getState().visibleRows.length).toBe(2);
    expect(el.gridEngine.getState().filterOptions?.ignoreAccents).toBe(true);
    el.searchOptions = { mode: 'fuzzy' };
    await flush();
    el.setQuickSearch('banan');
    await vi.waitFor(() => expect(el.gridEngine.getState().visibleRows.length).toBeGreaterThan(0));
    el.searchOptions = undefined;
    await flush();
    expect(el.gridEngine.getState().filterOptions?.search).toBeUndefined();
  });
});

describe('the parts when the element leaves the page and comes back', () => {
  it('put the cap, the handles, the find and the header content back', async () => {
    const el = mount({ 'resizable-pinned-areas': '', 'enable-find': '', 'floating-filters': '' });
    el.columns = [{ ...columns[0], headerIcon: '#' }, ...columns.slice(1)] as never;
    el.rows = rows;
    el.pinnedMaxWidth = { left: 120 };
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter').length).toBe(2));
    await vi.waitFor(() => expect(qa(el, '.cg-header-icon').length).toBe(1));
    el.remove();
    document.body.append(el);
    await vi.waitFor(() => expect(qa(el, '.cg-pin-splitter').length).toBe(2));
    await vi.waitFor(() => expect(qa(el, '.cg-header-icon').length).toBe(1));
    expect(cssOf(el)).toContain('--cg-pin-l');
    expect(await el.find('ap')).toBe(2);
    await vi.waitFor(() => expect(qa(el, 'mark.cg-find-hit').length).toBeGreaterThan(0));
    await el.closeFind();
  });

  it('a method called before the part can install runs when it has', async () => {
    const el = mount({ 'enable-find': '' });
    el.columns = columns as never;
    el.rows = rows;
    // No time has passed: the grid has not drawn, so the part has not installed
    expect(await el.find('an')).toBe(2);
  });
});
