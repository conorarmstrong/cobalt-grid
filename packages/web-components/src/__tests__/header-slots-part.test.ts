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
afterEach(() => document.body.replaceChildren());

const rows = [{ id: 1, a: 'x', b: 'y' }, { id: 2, a: 'p', b: 'q' }];

describe('headerIcon and headerButtons', () => {
  it('draw an icon before the title and buttons after it, and a button click does not sort', async () => {
    const click = vi.fn();
    const el = mount();
    el.columns = [
      { key: 'a', title: 'A', width: 120, headerIcon: '#', headerButtons: [{ key: 'go', label: 'Go', icon: '>', onClick: click }] } as never,
      { key: 'b', title: 'B', width: 120 },
    ];
    el.rows = rows;
    await vi.waitFor(() => expect(qa(el, '.cg-header-cell [class~="cg-header-icon"]').length).toBe(1));
    const cell = q(el, '.cg-header-cell[data-col-key="a"]');
    const kids = Array.from(cell.children).map((c) => c.className.split(' ')[0]);
    expect(kids.indexOf('cg-header-icon')).toBeLessThan(kids.indexOf('cg-header-label'));
    expect(kids.indexOf('cg-header-label')).toBeLessThan(kids.indexOf('cg-header-btn'));
    expect(cell.querySelector('.cg-header-icon')!.textContent).toBe('#');
    const btn = cell.querySelector<HTMLButtonElement>('.cg-header-tool')!;
    expect(btn.getAttribute('aria-label')).toBe('Go: A');
    btn.click();
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.calls[0][0].column.key).toBe('a');
    expect(el.gridEngine.getState().sortModel).toEqual([]);
    // The other column has none
    expect(q(el, '.cg-header-cell[data-col-key="b"] .cg-header-icon')).toBeNull();
  });

  it('leave out a button the column hides, and keep the nodes between draws', async () => {
    const el = mount();
    let hide = false;
    el.columns = [{ key: 'a', title: 'A', width: 120, headerButtons: [{ key: 'go', label: 'Go', icon: 'g', hidden: () => hide, onClick: () => undefined }] } as never];
    el.rows = rows;
    await vi.waitFor(() => expect(qa(el, '.cg-header-tool').length).toBe(1));
    const first = q(el, '.cg-header-tool');
    el.gridEngine.toggleSort('a', false);
    await flush();
    expect(q(el, '.cg-header-tool')).toBe(first);
    hide = true;
    el.gridEngine.toggleSort('a', false);
    await vi.waitFor(() => expect(qa(el, '.cg-header-tool').length).toBe(0));
  });
});

describe('headerRenderer', () => {
  it('draws the title with a DOM function and again when the sort changes', async () => {
    const el = mount();
    const calls: string[] = [];
    el.columns = [{
      key: 'a', title: 'A', width: 120, sortable: true,
      headerRenderer: (col: { title: string }, box: HTMLElement) => {
        calls.push(col.title);
        const b = document.createElement('b');
        b.textContent = `<${col.title}>`;
        return b;
      },
    } as never];
    el.rows = rows;
    await vi.waitFor(() => expect(q(el, '.cg-header-cell[data-col-key="a"] .cg-header-label b')?.textContent).toBe('<A>'));
    const n = calls.length;
    el.gridEngine.toggleSort('a', false);
    await flush();
    expect(calls.length).toBe(n + 1);
    // A scroll that draws the header again does not run it again
    q(el, S.viewport).dispatchEvent(new Event('scroll'));
    await flush();
    expect(calls.length).toBe(n + 1);
  });
});

describe('floating filters from the app', () => {
  it('floatingFilterComponent draws the box of its column and sets the filter', async () => {
    const el = mount({ 'floating-filters': '' });
    el.columns = [
      {
        key: 'a', title: 'A', width: 120,
        floatingFilterComponent: (p: { setFilter: (f: unknown) => void }, box: HTMLElement) => {
          const b = document.createElement('button');
          b.className = 'mine';
          b.textContent = 'only x';
          b.addEventListener('click', () => p.setFilter({ operator: 'equals', value: 'x' }));
          box.replaceChildren(b);
        },
      } as never,
      { key: 'b', title: 'B', width: 120 },
    ];
    el.rows = rows;
    await vi.waitFor(() => expect(q(el, '.cg-floating-filter-cell button.mine')).not.toBeNull());
    // The other column has the grid's own box, which reads input
    expect(q(el, '.cg-floating-filter-cell[data-filter-col="b"] .cg-floating-filter-input')).not.toBeNull();
    q(el, 'button.mine').click();
    expect(el.gridEngine.getState().filters).toEqual([expect.objectContaining({ colKey: 'a', operator: 'equals', value: 'x' })]);
  });

  it('renderFloatingFilter wraps the default box, and typing in the default box still filters', async () => {
    const el = mount({ 'floating-filters': '' });
    el.columns = [{ key: 'a', title: 'A', width: 120 }, { key: 'b', title: 'B', width: 120 }];
    el.rows = rows;
    el.renderFloatingFilter = (p, box) => {
      const w = document.createElement('div');
      w.className = 'wrapped';
      w.dataset.col = p.column.key;
      if (p.defaultNode) w.append(p.defaultNode);
      const side = document.createElement('input');
      side.className = 'side';
      w.append(side);
      return w;
    };
    await vi.waitFor(() => expect(qa(el, '.wrapped').length).toBe(2));
    const side = q(el, '[data-filter-col="a"] .side') as HTMLInputElement;
    side.value = 'zzz';
    side.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await flush();
    // The app's own field is its own
    expect(el.gridEngine.getState().filters).toEqual([]);
    const box = q(el, '[data-filter-col="a"] .cg-floating-filter-input') as HTMLInputElement;
    box.value = 'x';
    box.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await vi.waitFor(() => expect(el.gridEngine.getState().filters.length).toBe(1));
    // The box kept its place while the header drew again
    expect(q(el, '[data-filter-col="a"] .cg-floating-filter-input')).toBe(box);
  });
});
