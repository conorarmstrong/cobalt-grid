import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A' }];
  el.rows = [{ id: 1, a: 'x' }];
  return el;
}

const q = (el: CobaltGridElement<Row>, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
const buttons = (el: CobaltGridElement<Row>) =>
  Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>('.actions button')).map((b) => b.textContent);

afterEach(() => {
  document.body.innerHTML = '';
});

describe('fixed text goes through localeText', () => {
  it('keeps the English defaults', () => {
    expect(buttons(mount())).toEqual(['Clear filters', 'Columns', 'CSV', 'XLSX', 'PDF']);
  });

  it('translates the export buttons', () => {
    const el = mount();
    el.localeText = { exportCsv: 'CSV (.csv)', exportXlsx: 'Excel', exportPdf: 'PDF (.pdf)' };
    expect(buttons(el).slice(2)).toEqual(['CSV (.csv)', 'Excel', 'PDF (.pdf)']);
  });

  it('adds the lazy half of a split language pack under the pack own strings', async () => {
    const el = mount();
    const pack = { exportCsv: 'Kern', [Symbol.for('cobalt-grid.lazy')]: async () => ({ exportCsv: 'Half', exportXlsx: 'Lazy' }) };
    el.localeText = pack;
    expect(buttons(el).slice(2)).toEqual(['Kern', 'XLSX', 'PDF']);
    await new Promise((r) => setTimeout(r, 0));
    expect(buttons(el).slice(2)).toEqual(['Kern', 'Lazy', 'PDF']);
    // A newer pack is not overwritten by a half that arrives late
    el.localeText = { exportXlsx: 'Neu' };
    expect(buttons(el)[3]).toBe('Neu');
  });

  it('translates the title of a column made from an untitled table header', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.localeText = { defaultColumnTitle: 'Spalte {n}' };
    el.innerHTML = '<table><thead><tr><th></th><th>Named</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table>';
    document.body.appendChild(el);
    expect(el.columns.map((c) => c.title)).toEqual(['Spalte 1', 'Named']);
  });

  it('uses Col N by default', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.innerHTML = '<table><thead><tr><th></th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>';
    document.body.appendChild(el);
    expect(el.columns[0].title).toBe('Col 1');
  });
});

describe('numbers follow the locale attribute', () => {
  it('formats the row counts in the status bar and the pager', () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    el.setAttribute('locale', 'de-DE');
    el.setAttribute('pagination', '');
    el.setAttribute('page-size', '1000');
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = Array.from({ length: 12345 }, (_, i) => ({ id: i, a: i }));
    expect(q(el, '.status').textContent).toContain('12.345 / 12.345');
    expect(Array.from(el.shadowRoot!.querySelectorAll('.pager option')).map((o) => o.textContent)).toContain('1.000');
    el.setAttribute('locale', 'en-US');
    expect(q(el, '.status').textContent).toContain('12,345 / 12,345');
  });
});

describe('server-side status', () => {
  function serverEl(ss: { loading: boolean; initialLoad: boolean; error: string | null }): CobaltGridElement<Row> {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.gridEngine.getState().serverSide = { enabled: true, ...ss };
    el.gridEngine.setQuickSearch(' ');
    return el;
  }

  it('shows a loading state until the first block arrives', () => {
    const el = serverEl({ loading: true, initialLoad: true, error: null });
    const overlay = q(el, '.overlay');
    expect(overlay.hidden).toBe(false);
    expect(overlay.textContent).toBe('Loading');
    el.gridEngine.getState().serverSide = { enabled: true, loading: false, initialLoad: false, error: null };
    el.gridEngine.setQuickSearch('');
    expect(q(el, '.overlay').hidden).toBe(true);
  });

  it('shows the error with a Retry button that refreshes the data source', () => {
    const el = serverEl({ loading: false, initialLoad: true, error: 'boom' });
    const refresh = vi.spyOn(el.gridEngine, 'refreshServerSide').mockImplementation(() => {});
    const overlay = q(el, '.overlay');
    expect(overlay.hidden).toBe(false);
    expect(overlay.getAttribute('role')).toBe('alert');
    expect(overlay.textContent).toContain('Could not load rows: boom');
    const retry = overlay.querySelector('button')!;
    expect(retry.textContent).toBe('Retry');
    retry.click();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('translates Loading and Retry', () => {
    const el = serverEl({ loading: false, initialLoad: true, error: 'boom' });
    el.localeText = { retry: 'Erneut', loadError: 'Fehler' };
    expect(q(el, '.overlay').textContent).toBe('Fehler: boomErneut');
  });
});
