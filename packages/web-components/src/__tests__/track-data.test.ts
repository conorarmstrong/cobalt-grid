/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;

const tick = () => new Promise<void>((r) => setTimeout(r, 20));
function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [{ key: 'name', title: 'Name', width: 100 }, { key: 'qty', title: 'Qty', width: 100, dataType: 'number' }];
  el.rows = [{ id: 1, name: 'b', qty: 1 }, { id: 2, name: 'a', qty: 2 }, { id: 3, name: 'c', qty: 3 }];
  return el;
}
const order = (el: El) => el.gridEngine.getState().visibleRows.map((r) => r.id);
afterEach(() => document.body.replaceChildren());

describe('track-data-mutations', () => {
  it('refreshes a row after a write to its data when the attribute is set before the rows', async () => {
    const el = mount({ 'track-data-mutations': '' });
    el.gridEngine.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(order(el)).toEqual([2, 1, 3]);
    el.gridEngine.getRowById(1).data.name = 'z';
    await tick();
    expect(order(el)).toEqual([2, 3, 1]);
  });

  it('applies to the rows already there when the attribute is added, and stops when it is removed', async () => {
    const el = mount();
    el.gridEngine.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    el.setAttribute('track-data-mutations', '');
    el.gridEngine.getRowById(1).data.name = 'z';
    await tick();
    expect(order(el)).toEqual([2, 3, 1]);
    el.removeAttribute('track-data-mutations');
    el.gridEngine.getRowById(2).data.name = 'zz';
    await tick();
    expect(order(el)).toEqual([2, 3, 1]);
  });
});
