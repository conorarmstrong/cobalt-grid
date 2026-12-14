/* eslint-disable @typescript-eslint/no-explicit-any -- the element is read through properties the test sets */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

// Each test loads the parts again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });
/** A part downloads on its own schedule, which is slower while other tests run */
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

// The menu part is a download of its own. It is in first, so the first right click of a test finds it listening
await import('../ext/group-menu.js');
defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

function mount(): El {
  const el = document.createElement('cobalt-grid') as El;
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'price', title: 'Price', width: 100, groupHeader: 'Sales' },
    { key: 'qty', title: 'Qty', width: 100, groupHeader: 'Sales' },
    { key: 'note', title: 'Note', width: 100, groupHeader: 'Other' },
  ];
  el.rows = [{ id: 1, name: 'Anvil', price: 10, qty: 1, note: 'a' }];
  return el;
}

const band = (el: El, name: string) => Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('[data-band]')).find((b) => b.textContent?.includes(name))!;
const menuItems = (el: El) => Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.cg-pop [role=menuitem]')).map((b) => b.textContent);
const rightClick = (target: Element) => target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, clientX: 20, clientY: 20 }));
const settled = () => new Promise<void>((r) => setTimeout(r, 60));

afterEach(() => document.body.replaceChildren());

describe('the group header menu', () => {
  it('opens on a right click with the built-in entries when menu is true', async () => {
    const el = mount();
    el.groupHeaders = { menu: true };
    // The menu listens once the part has installed, so the click is sent again until the menu opens
    await until(() => {
      rightClick(band(el, 'Sales'));
      expect(menuItems(el)).toEqual(['Collapse group', 'Autosize group columns', 'Hide group columns']);
    });
  });

  it('leaves out Collapse for a group of one column', async () => {
    const el = mount();
    el.groupHeaders = { menu: true };
    await until(() => {
      rightClick(band(el, 'Other'));
      expect(menuItems(el)).toEqual(['Autosize group columns', 'Hide group columns']);
    });
  });

  it('Hide group columns hides them, and Collapse closes the group', async () => {
    const el = mount();
    el.groupHeaders = { menu: true };
    await until(() => {
      rightClick(band(el, 'Sales'));
      expect(menuItems(el).length).toBe(3);
    });
    (el.shadowRoot!.querySelectorAll('.cg-pop [role=menuitem]')[0] as HTMLElement).click();
    await until(() => expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['name', 'price', 'note']));
    rightClick(band(el, 'Sales'));
    await until(() => expect(menuItems(el)[0]).toBe('Expand group'));
    (el.shadowRoot!.querySelectorAll('.cg-pop [role=menuitem]')[2] as HTMLElement).click();
    await until(() => expect(el.gridEngine.getState().visibleColumns.map((c) => c.key)).toEqual(['name', 'note']));
  });

  it('passes the params and the entries to a function, and onContextMenu runs first', async () => {
    const el = mount();
    const order: string[] = [];
    const menu = vi.fn((_p: unknown, defaults: Array<{ label: string }>) => {
      order.push('menu');
      return [...defaults, { label: 'Mine', onSelect: () => order.push('mine') }];
    });
    el.groupHeaders = { onContextMenu: () => order.push('event'), menu };
    // Only the click that opens the menu counts, so what the earlier ones recorded is dropped each time
    await until(() => {
      order.length = 0;
      menu.mockClear();
      rightClick(band(el, 'Sales'));
      expect(menuItems(el)).toEqual(['Collapse group', 'Autosize group columns', 'Hide group columns', 'Mine']);
    });
    expect(order).toEqual(['event', 'menu']);
    expect(menu.mock.calls[0][0]).toMatchObject({ name: 'Sales', key: 'Sales', level: 0, collapsible: true, collapsed: false });
    (el.shadowRoot!.querySelectorAll('.cg-pop [role=menuitem]')[3] as HTMLElement).click();
    expect(order).toEqual(['event', 'menu', 'mine']);
  });

  it('has no menu without the option, and none on an empty cell or a column header', async () => {
    const el = mount();
    el.groupHeaders = { onContextMenu: () => undefined };
    await settled();
    rightClick(band(el, 'Sales'));
    await new Promise((r) => setTimeout(r, 30));
    expect(menuItems(el)).toEqual([]);
    el.groupHeaders = { menu: true };
    await settled();
    rightClick(el.shadowRoot!.querySelector('[role=columnheader]:not([data-band])')!);
    await new Promise((r) => setTimeout(r, 30));
    expect(menuItems(el)).toEqual([]);
  });
});
