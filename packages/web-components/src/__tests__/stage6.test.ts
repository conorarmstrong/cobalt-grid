import { describe, it, expect, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

describe('Stage 6 — @cobalt-grid/web-components (<cobalt-grid> Custom Element)', () => {
  it('registers <cobalt-grid> and hydrates declarative HTML <table> for HTMX progressive enhancement', async () => {
    defineCobaltGridElement();
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    el.setAttribute('theme', 'alpine');
    el.setAttribute('editable', '');
    el.innerHTML = `
      <table>
        <thead>
          <tr>
            <th data-key="product">Product</th>
            <th data-key="price" data-type="currency">Price</th>
          </tr>
        </thead>
        <tbody>
          <tr data-id="p1"><td>Alpha</td><td>$120</td></tr>
          <tr data-id="p2"><td>Beta</td><td>$250</td></tr>
        </tbody>
      </table>
    `;
    document.body.appendChild(el);

    expect(el.columns).toHaveLength(2);
    expect(el.rows).toHaveLength(2);
    expect(el.shadowRoot?.textContent).toContain('Alpha');
    expect(el.shadowRoot?.textContent).toContain('$250.00');

    const sortSpy = vi.fn();
    el.addEventListener('cobalt-sort-change', sortSpy);
    const th = el.shadowRoot?.querySelector('[role="columnheader"]');
    th?.click();
    expect(sortSpy).toHaveBeenCalledTimes(1);

    expect(el.exportCSV()).toContain('Product,Price');
    expect((await el.exportXLSX()).length).toBeGreaterThan(400);
    expect((await el.exportPDF()).length).toBeGreaterThan(200);

    // Verify search input DOM node is preserved across re-renders (no focus loss!)
    const searchBefore = el.shadowRoot?.querySelector('input[type="search"]') as HTMLInputElement;
    el.setQuickSearch('Beta');
    const searchAfter = el.shadowRoot?.querySelector('input[type="search"]') as HTMLInputElement;
    expect(searchAfter).toBe(searchBefore);
    expect(el.shadowRoot?.textContent).toContain('Beta');
    expect(el.shadowRoot?.textContent).not.toContain('Alpha');

    document.body.removeChild(el);
  });

  it('evaluates Excel formulas inside <cobalt-grid> for Vanilla/Angular/Vue/Svelte apps', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    document.body.appendChild(el);
    el.columns = [
      { key: 'a', title: 'A', dataType: 'number' },
      { key: 'b', title: 'B', dataType: 'number' },
      { key: 'sum', title: 'Sum', dataType: 'number' },
    ];
    el.rows = [{ id: '1', a: 15, b: 27, sum: '=A1+B1' }];

    expect(el.shadowRoot?.textContent).toContain('42');
    document.body.removeChild(el);
  });

  it('fires cobalt-rows-changed for row adds, removes and key swaps, and stops when detached', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 'r1', a: 1 }];
    const spy = vi.fn();
    el.addEventListener('cobalt-rows-changed', (e) => spy((e as CustomEvent).detail));

    el.gridEngine.addRow({ id: 'r2', a: 2 }, undefined, 'server');
    el.gridEngine.replaceRowId('r2', 'r3');
    el.gridEngine.removeRows(['r1']);
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy.mock.calls[0][0].source).toBe('server');
    expect(spy.mock.calls[0][0].added[0].row.id).toBe('r2');
    expect(spy.mock.calls[1][0].replaced).toEqual([{ oldId: 'r2', newId: 'r3' }]);
    expect(spy.mock.calls[2][0].removed[0].row.id).toBe('r1');

    document.body.removeChild(el);
    el.gridEngine.addRow({ id: 'r4', a: 4 });
    expect(spy).toHaveBeenCalledTimes(3);
  });
});
