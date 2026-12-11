import { describe, it, expect, afterEach, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

const mount = (html: string, attrs: Record<string, string> = {}) => {
  const el = document.createElement('cobalt-grid') as CobaltGridElement;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.innerHTML = html;
  document.body.appendChild(el);
  return el;
};

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('audit: web-components', () => {
  it('unrelated attribute changes keep runtime search state', () => {
    const el = mount('', { 'quick-search': 'x' });
    expect(el.gridEngine.getState().quickSearch).toBe('x');
    el.gridEngine.setQuickSearch('y');
    el.setAttribute('theme', 'alpine');
    el.setAttribute('height', '300');
    document.body.appendChild(el);
    expect(el.gridEngine.getState().quickSearch).toBe('y');
  });

  it('unrelated attribute changes keep runtime pagination state', () => {
    const el = mount('');
    el.gridEngine.setPagination({ enabled: true, pageSize: 10 });
    el.setAttribute('theme', 'alpine');
    const p = el.gridEngine.getState().pagination;
    expect(p.enabled).toBe(true);
    expect(p.pageSize).toBe(10);
  });

  it('changing a synced attribute is still applied', () => {
    const el = mount('', { 'quick-search': 'x' });
    el.setAttribute('quick-search', 'z');
    expect(el.gridEngine.getState().quickSearch).toBe('z');
    el.setAttribute('pagination', '');
    el.setAttribute('page-size', '5');
    const p = el.gridEngine.getState().pagination;
    expect(p.enabled).toBe(true);
    expect(p.pageSize).toBe(5);
  });

  it('empty number and currency cells stay empty', () => {
    const el = mount(`<table><thead><tr><th data-key="n" data-type="number">N</th><th data-key="c" data-type="currency">C</th></tr></thead>
      <tbody><tr><td></td><td>$5</td></tr><tr><td>3</td></tr></tbody></table>`);
    const rows = el.rows.map((r) => r.data as Record<string, unknown>);
    expect(rows[0].n).toBe('');
    expect(rows[0].c).toBe(5);
    expect(rows[1].n).toBe(3);
    expect(rows[1].c).toBe('');
  });

  it('header row without thead is not imported as data', () => {
    const el = mount(`<table><tr><th>Name</th><th>Qty</th></tr><tr><td>A</td><td>1</td></tr></table>`);
    expect(el.columns).toHaveLength(2);
    expect(el.rows).toHaveLength(1);
    expect((el.rows[0].data as Record<string, unknown>).name).toBe('A');
  });

  const editCell = (el: CobaltGridElement, value: string) => {
    const td = el.shadowRoot!.querySelector('[role="gridcell"]') as HTMLElement;
    td.dispatchEvent(new Event('dblclick', { bubbles: true }));
    const inp = el.shadowRoot!.querySelector('input.cell-input') as HTMLInputElement;
    inp.value = value;
    inp.dispatchEvent(new Event('blur'));
  };
  const one = (type: string, v: string) =>
    mount(
      `<table><thead><tr><th data-key="v" data-type="${type}">V</th></tr></thead><tbody><tr data-id="r"><td>${v}</td></tr></tbody></table>`,
      { editable: '' }
    );

  it('editing a boolean column stores a boolean', () => {
    const el = one('boolean', 'x');
    el.rows = [{ id: 'r', data: { v: true } } as never];
    editCell(el, 'false');
    expect((el.rows[0].data as Record<string, unknown>).v).toBe(false);
  });

  it('editing percent, progress and rating columns stores numbers', () => {
    for (const t of ['percent', 'progress', 'rating']) {
      document.body.innerHTML = '';
      const el = one(t, '1');
      editCell(el, '4');
      // A number typed into a percent column is a percentage, so 4 is stored as 0.04
      expect((el.rows[0].data as Record<string, unknown>).v, t).toBe(t === 'percent' ? 0.04 : 4);
    }
  });

  it('blur without a change fires no edit event', () => {
    const el = one('text', 'same');
    const spy = vi.fn();
    el.addEventListener('cobalt-cell-edit', spy);
    editCell(el, 'same');
    expect(spy).not.toHaveBeenCalled();
  });

  it('src change rebuilds auto-derived columns', async () => {
    const payloads: Record<string, unknown> = {
      '/a.json': [{ name: 'A', age: 1 }],
      '/b.json': [{ city: 'X', pop: 2 }],
    };
    vi.stubGlobal('fetch', async (u: string) => ({ json: async () => payloads[u] }));
    const el = mount('');
    await el.loadFromUrl('/a.json');
    await el.loadFromUrl('/b.json');
    expect(el.columns.map((c) => c.key)).toEqual(['city', 'pop']);
  });
});
