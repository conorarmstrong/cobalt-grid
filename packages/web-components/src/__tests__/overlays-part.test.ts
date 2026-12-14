/* eslint-disable @typescript-eslint/no-explicit-any -- the element is read through properties the test sets */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;

function mount(): El {
  const el = document.createElement('cobalt-grid') as El;
  document.body.appendChild(el);
  el.columns = [
    { key: 'a', title: 'A', width: 100 },
    { key: 'b', title: 'B', width: 100 },
  ];
  el.rows = [
    { id: 1, a: 'x', b: 'y' },
    { id: 2, a: 'z', b: 'w' },
  ];
  return el;
}
const nodes = (el: El) => [...el.shadowRoot!.querySelectorAll<HTMLElement>('.cg-overlay-anchor')];

afterEach(() => document.body.replaceChildren());

describe('overlays', () => {
  it('draws content for a cell, a range and a header, and gives a function the size', async () => {
    const el = mount();
    const content = vi.fn(() => 'sized');
    el.overlays = [
      { id: 'c', anchor: { type: 'cell', rowId: 2, colKey: 'b' }, content: 'Check', className: 'mine', style: { color: 'red' } },
      { id: 'r', anchor: { type: 'range', from: { rowId: 1, colKey: 'a' }, to: { rowId: 2, colKey: 'b' } }, content },
      { id: 'h', anchor: { type: 'header', colKey: 'a' }, content: document.createElement('b'), placement: 'above' },
    ];
    await vi.waitFor(() => expect(nodes(el).length).toBe(3));
    const byId = (id: string) => nodes(el).find((n) => n.dataset.overlayId === id)!;
    expect(byId('c').textContent).toBe('Check');
    expect(byId('c').classList.contains('mine')).toBe(true);
    expect(byId('c').style.color).toBe('red');
    expect(content).toHaveBeenCalledWith({ width: expect.any(Number), height: expect.any(Number) });
    expect(byId('h').querySelector('b')).toBeTruthy();
    expect(byId('h').style.zIndex).toBe('21');
    expect(byId('c').style.zIndex).toBe('19');
    expect(byId('h').style.transform).toContain('-100%');
  });

  it('leaves out an overlay whose row is filtered out or whose column is unknown, and follows the list', async () => {
    const el = mount();
    el.overlays = [
      { id: 'c', anchor: { type: 'cell', rowId: 2, colKey: 'b' }, content: 'one' },
      { id: 'gone', anchor: { type: 'cell', rowId: 2, colKey: 'nope' }, content: 'two' },
    ];
    await vi.waitFor(() => expect(nodes(el).length).toBe(1));
    el.gridEngine.setColumnFilter({ colKey: 'a', type: 'text', operator: 'equals', value: 'x' } as never);
    await vi.waitFor(() => expect(nodes(el).length).toBe(0));
    el.overlays = [];
    el.gridEngine.setFilters([]);
    await new Promise((r) => setTimeout(r, 50));
    expect(nodes(el).length).toBe(0);
  });

  it('keeps keys inside the overlay', async () => {
    const el = mount();
    const input = document.createElement('input');
    el.overlays = [{ id: 'c', anchor: { type: 'cell', rowId: 1, colKey: 'a' }, content: input }];
    await vi.waitFor(() => expect(nodes(el).length).toBe(1));
    const seen = vi.fn();
    el.shadowRoot!.querySelector('.grid')!.addEventListener('keydown', seen);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, composed: true }));
    expect(seen).not.toHaveBeenCalled();
  });
});
