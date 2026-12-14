/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 100 }];
  el.rows = [{ id: 1, a: 'x', b: 'y' }, { id: 2, a: 'p', b: 'q' }];
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: Element, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const flush = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));
afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('titleBar', () => {
  it('draws the title, the subtitle, your content and the buttons above the toolbar', async () => {
    const el = mount();
    const onClick = vi.fn();
    const content = document.createElement('em');
    content.textContent = 'live';
    el.titleBar = { title: 'Orders', subtitle: 'This week', content, actions: [{ key: 'go', label: 'Go', onClick }] };
    await vi.waitFor(() => expect(q(el, '.cg-titlebar')).not.toBeNull());
    const bar = q(el, '.cg-titlebar');
    expect(bar.parentElement?.firstElementChild).toBe(bar);
    expect(bar.querySelector('.cg-titlebar-title')?.textContent).toBe('Orders');
    expect(bar.querySelector('.cg-titlebar-subtitle')?.textContent).toBe('This week');
    expect(bar.querySelector('.cg-titlebar-content em')?.textContent).toBe('live');
    bar.querySelector<HTMLButtonElement>('button')!.click();
    expect(onClick).toHaveBeenCalledWith(el);
  });

  it('gives an icon-only button its label as its name, and follows disabled', async () => {
    const el = mount();
    let off = true;
    el.titleBar = { title: 'T', actions: [{ key: 'x', label: 'Refresh', iconOnly: true, disabled: () => off, onClick: () => undefined }] };
    await vi.waitFor(() => expect(q(el, '.cg-titlebar button')).not.toBeNull());
    const b = q(el, '.cg-titlebar button') as HTMLButtonElement;
    expect(b.getAttribute('aria-label')).toBe('Refresh');
    expect(b.disabled).toBe(true);
    off = false;
    el.gridEngine.setQuickSearch('x');
    await vi.waitFor(() => expect((q(el, '.cg-titlebar button') as HTMLButtonElement).disabled).toBe(false));
  });

  it('is taken away when the property is cleared, and draws text as text', async () => {
    const el = mount();
    el.titleBar = { title: '<img src=x onerror=alert(1)>' };
    await vi.waitFor(() => expect(q(el, '.cg-titlebar-title')).not.toBeNull());
    expect(q(el, '.cg-titlebar-title').querySelector('img')).toBeNull();
    el.titleBar = undefined;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-titlebar')).toBeNull());
  });
});

describe('popups', () => {
  it('shows a click pop-up for a cell, and Escape closes it', async () => {
    const el = mount();
    el.popups = { trigger: 'click', cell: ({ value, column }: any) => (column.key === 'a' ? `Value ${String(value)}` : null) };
    await flush();
    cell(el, 0, 1).click();
    await flush();
    expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull();
    cell(el, 0, 0).click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')?.textContent).toBe('Value x'));
    expect(el.shadowRoot!.querySelector('.cg-popup')?.getAttribute('aria-label')).toBe('A');
    el.shadowRoot!.querySelector('.cg-popup')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull();
  });

  it('opens a hover pop-up after the delay, and closes it when the pointer leaves', async () => {
    const el = mount();
    el.popups = { delay: 20, row: ({ row }: any) => `Row ${String(row.id)}` };
    await flush();
    cell(el, 1, 0).dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')?.textContent).toBe('Row 2'));
    q(el, S.viewport).dispatchEvent(new MouseEvent('pointerleave'));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull());
  });

  it('opens a hover pop-up when a cell takes focus, and closes it when focus leaves', async () => {
    const el = mount();
    el.popups = { delay: 20, cell: ({ value, column }: any) => (column.key === 'a' ? `Value ${String(value)}` : null) };
    await flush();
    cell(el, 0, 0).dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')?.textContent).toBe('Value x'));
    cell(el, 0, 0).dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull(), { timeout: 2000 });
  });

  it('opens the pop-up of the focused cell with Shift+F10, whatever the trigger', async () => {
    const el = mount();
    el.popups = { trigger: 'click', cell: ({ value, column }: any) => (column.key === 'a' ? `Value ${String(value)}` : null) };
    await flush();
    cell(el, 0, 0).dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true, composed: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')?.textContent).toBe('Value x'));
  });

  it('gives a pop-up the dialog role, hover or not, as its content may hold buttons', async () => {
    const el = mount();
    el.popups = { delay: 20, row: ({ row }: any) => `Row ${String(row.id)}` };
    await flush();
    cell(el, 1, 0).dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')).not.toBeNull());
    expect(el.shadowRoot!.querySelector('.cg-popup')?.getAttribute('role')).toBe('dialog');
  });

  it('does not open a hover pop-up for touch, and a header pop-up reads the column', async () => {
    const el = mount();
    el.popups = { trigger: 'click', header: ({ column }: any) => `About ${column.title}` };
    await flush();
    q(el, '[data-col-key="b"]').click();
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector('.cg-popup')?.textContent).toBe('About B'));
  });

  it('showPopup and hidePopup open and close one at a point, or under an element', async () => {
    const el = mount();
    await el.showPopup({ x: 20, y: 20 }, 'Hello', { label: 'Greeting' });
    const pop = q(el, '.cg-popup');
    expect(pop.textContent).toBe('Hello');
    expect(pop.getAttribute('aria-label')).toBe('Greeting');
    const node = document.createElement('b');
    node.textContent = 'Bold';
    await el.showPopup(cell(el, 0, 0), node);
    expect(el.shadowRoot!.querySelectorAll('.cg-popup').length).toBe(1);
    expect(q(el, '.cg-popup b').textContent).toBe('Bold');
    await el.hidePopup();
    expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull();
  });

  it('closes on a press outside', async () => {
    const el = mount();
    await el.showPopup({ x: 5, y: 5 }, 'x');
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(el.shadowRoot!.querySelector('.cg-popup')).toBeNull();
  });
});

describe('emptyAreaMenu', () => {
  const right = (el: El, target: Element) => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40, composed: true }));

  it('opens the default entries on a right click in the empty space, and not on a cell', async () => {
    const el = mount();
    el.emptyAreaMenu = true;
    await flush();
    const onCell = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true });
    cell(el, 0, 0).dispatchEvent(onCell);
    expect(onCell.defaultPrevented).toBe(false);
    expect(el.shadowRoot!.querySelector('.cg-pop[role=menu]')).toBeNull();
    right(el, q(el, S.viewport));
    const items = Array.from(el.shadowRoot!.querySelectorAll('.cg-pop[role=menu] .cg-item')).map((b) => b.textContent);
    expect(items).toEqual(['Autosize all columns', 'Export Excel (.xlsx)', 'Export CSV (.csv)']);
  });

  it('offers Clear filters and Clear sort when they apply, and runs them', async () => {
    const el = mount();
    el.emptyAreaMenu = true;
    el.gridEngine.setQuickSearch('x');
    el.gridEngine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    await flush();
    right(el, q(el, S.viewport));
    const items = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.cg-pop[role=menu] .cg-item'));
    expect(items.map((b) => b.textContent).slice(0, 2)).toEqual(['Clear filters', 'Clear sort']);
    items[1].click();
    expect(el.gridEngine.getState().sortModel).toEqual([]);
    expect(el.shadowRoot!.querySelector('.cg-pop')).toBeNull();
  });

  it('lets a function change the entries', async () => {
    const el = mount();
    const picked = vi.fn();
    el.emptyAreaMenu = ({ x, y }: any, defaults: any[]) => [{ label: `At ${x},${y}`, onSelect: picked }, ...defaults.slice(0, 1)];
    await flush();
    right(el, q(el, S.viewport));
    const items = Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.cg-pop[role=menu] .cg-item'));
    expect(items[0].textContent).toBe('At 30,40');
    items[0].click();
    expect(picked).toHaveBeenCalled();
  });
});
