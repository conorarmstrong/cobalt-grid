import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [{ key: 'name', title: 'Name' }];
  el.rows = [{ id: 1, name: 'Ann' }];
  return el;
}

const grid = (el: CobaltGridElement<Row>) => el.shadowRoot!.querySelector<HTMLElement>('[role="grid"], [role="treegrid"]')!;
const tick = () => new Promise((r) => setTimeout(r, 20));
const named = (el: CobaltGridElement<Row>, name: string) => vi.waitFor(() => expect(grid(el).getAttribute('aria-label')).toBe(name));

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the name of the grid', () => {
  it('has none without an attribute', () => {
    expect(grid(mount()).hasAttribute('aria-label')).toBe(false);
  });

  it('comes from aria-label on the element and follows it', () => {
    const el = mount({ 'aria-label': 'Orders' });
    expect(grid(el).getAttribute('aria-label')).toBe('Orders');
    el.setAttribute('aria-label', 'Invoices');
    expect(grid(el).getAttribute('aria-label')).toBe('Invoices');
    el.removeAttribute('aria-label');
    expect(grid(el).hasAttribute('aria-label')).toBe(false);
  });

  it('comes from the text of the elements aria-labelledby names, joined, and wins over aria-label', async () => {
    document.body.insertAdjacentHTML('beforeend', '<h2 id="a">Open  orders</h2><span id="b" aria-label="for May"></span>');
    const el = mount({ 'aria-labelledby': 'a b', 'aria-label': 'ignored' });
    await named(el, 'Open orders for May');
  });

  it('follows a change to the text of the named element', async () => {
    document.body.insertAdjacentHTML('beforeend', '<h2 id="a">Orders</h2>');
    const el = mount({ 'aria-labelledby': 'a' });
    await named(el, 'Orders');
    document.getElementById('a')!.textContent = 'Invoices';
    await named(el, 'Invoices');
  });

  it('follows a change of the aria-labelledby attribute', async () => {
    document.body.insertAdjacentHTML('beforeend', '<h2 id="a">Orders</h2><h2 id="b">Invoices</h2>');
    const el = mount({ 'aria-labelledby': 'a' });
    await named(el, 'Orders');
    el.setAttribute('aria-labelledby', 'b');
    await named(el, 'Invoices');
    document.getElementById('b')!.textContent = 'Credit notes';
    await named(el, 'Credit notes');
  });

  it('is found when the named element comes after the grid', async () => {
    const el = mount({ 'aria-labelledby': 'late', 'aria-label': 'Fallback' });
    expect(grid(el).getAttribute('aria-label')).toBe('Fallback');
    await tick();
    document.body.insertAdjacentHTML('beforeend', '<h2 id="late">Shipments</h2>');
    await named(el, 'Shipments');
  });

  it('goes back to aria-label when aria-labelledby is removed', async () => {
    document.body.insertAdjacentHTML('beforeend', '<h2 id="a">Orders</h2>');
    const el = mount({ 'aria-labelledby': 'a', 'aria-label': 'Fallback' });
    await named(el, 'Orders');
    el.removeAttribute('aria-labelledby');
    await named(el, 'Fallback');
  });

  it('stops watching when the element leaves the page', async () => {
    document.body.insertAdjacentHTML('beforeend', '<h2 id="a">Orders</h2>');
    const el = mount({ 'aria-labelledby': 'a' });
    await named(el, 'Orders');
    el.remove();
    document.getElementById('a')!.textContent = 'Changed';
    await tick();
    expect(grid(el).getAttribute('aria-label')).toBe('Orders');
  });
});
