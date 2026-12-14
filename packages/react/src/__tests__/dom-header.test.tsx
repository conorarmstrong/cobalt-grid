import React, { act, StrictMode, createContext, useContext } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = [
  { id: 1, name: 'Alice', qty: 10 },
  { id: 2, name: 'Bob', qty: 30 },
  { id: 3, name: 'Carol', qty: 20 },
];
const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 140 },
  { key: 'qty', title: 'Qty', width: 100, dataType: 'number' },
];

function mount(props: Partial<CobaltGridProps<Rec>> = {}, strict = false, wrap: (n: React.ReactElement) => React.ReactElement = (n) => n) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  const grid = (
    <CobaltGrid<Rec>
      rows={ROWS}
      columns={COLUMNS}
      getRowId={(d) => d.id as number}
      height={300}
      onGridReady={(a) => (api = a)}
      {...props}
    />
  );
  act(() => root.render(wrap(strict ? <StrictMode>{grid}</StrictMode> : grid)));
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const hdr = (c: HTMLElement, key: string) => c.querySelector<HTMLElement>(`[data-col-key="${key}"]`)!;
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));

describe('the header drawn by the shared renderer', () => {
  it('draws the header in a host that takes no box and sorts on a click', () => {
    const m = mount();
    const host = m.container.querySelector('[data-cg-header-host]') as HTMLElement;
    expect(host.style.display).toBe('contents');
    expect(host.querySelector('.cg-header-row')).not.toBeNull();
    click(hdr(m.container, 'qty'));
    expect(m.api().engine.getState().sortModel).toEqual([{ colKey: 'qty', direction: 'asc' }]);
    expect(hdr(m.container, 'qty').getAttribute('aria-sort')).toBe('ascending');
  });

  it('survives StrictMode: one header, one sort per click, and nothing left after unmount', () => {
    const m = mount({}, true);
    expect(m.container.querySelectorAll('[data-col-key="qty"]')).toHaveLength(1);
    click(hdr(m.container, 'qty'));
    expect(m.api().engine.getState().sortModel).toEqual([{ colKey: 'qty', direction: 'asc' }]);
    const host = m.container.querySelector('[data-cg-header-host]') as HTMLElement;
    const { root } = live[live.length - 1];
    act(() => root.unmount());
    expect(host.childNodes).toHaveLength(0);
    live.pop();
  });

  it('draws a header component, a header renderer, an icon and tool buttons through one portal target per row', () => {
    const tool = vi.fn();
    const m = mount({
      columns: [
        { key: 'name', title: 'Name', width: 140, headerComponent: (p) => <b className="mine">{p.title}!{p.menuButton}</b> },
        { key: 'qty', title: 'Qty', width: 100, headerRenderer: (c) => <i className="rend">{c.title}?</i>, headerIcon: <u className="ico" />, headerButtons: [{ key: 't', label: 'Help', icon: <s className="tool" />, onClick: tool }] },
      ] as CobaltGridColumn<Rec>[],
    });
    expect(hdr(m.container, 'name').querySelector('.mine')!.textContent).toContain('Name!');
    expect(hdr(m.container, 'name').querySelector('.cg-header-menu-btn')).not.toBeNull();
    expect(hdr(m.container, 'qty').querySelector('.rend')!.textContent).toBe('Qty?');
    expect(hdr(m.container, 'qty').querySelector('.cg-header-icon .ico')).not.toBeNull();
    // Both cells are drawn by the framework, in the targets of the one header row
    expect(m.container.querySelectorAll('.cg-slot-row')).toHaveLength(1);
    click(hdr(m.container, 'qty').querySelector('.tool')!);
    expect(tool).toHaveBeenCalledTimes(1);
    expect(m.api().engine.getState().sortModel).toEqual([]);
    click(hdr(m.container, 'qty').querySelector('.rend')!);
    expect(m.api().engine.getState().sortModel).toEqual([{ colKey: 'qty', direction: 'asc' }]);
  });

  it('keeps the context of the app in a header component and lets it stop a click', () => {
    const Theme = createContext('plain');
    const Probe = ({ name }: { name: string }) => <em className="probe">{useContext(Theme) + name}</em>;
    const m = mount({
      columns: [
        { key: 'name', title: 'Name', width: 140, headerComponent: (p) => <span><Probe name={p.title} /><button type="button" className="own" onClick={(e) => e.stopPropagation()}>x</button></span> },
        COLUMNS[1],
      ] as CobaltGridColumn<Rec>[],
    }, false, (n) => <Theme.Provider value="dark">{n}</Theme.Provider>);
    expect(hdr(m.container, 'name').querySelector('.probe')!.textContent).toBe('darkName');
    click(hdr(m.container, 'name').querySelector('.own')!);
    expect(m.api().engine.getState().sortModel).toEqual([]);
    click(hdr(m.container, 'name').querySelector('.probe')!);
    expect(m.api().engine.getState().sortModel).toEqual([{ colKey: 'name', direction: 'asc' }]);
  });

  it('draws floating filters natively, and hands a custom one to the framework', () => {
    const Mine = ({ setFilter }: { setFilter: (f: unknown) => void }) => <button type="button" className="ff" onClick={() => setFilter({ operator: 'gt', value: 15 })}>go</button>;
    const m = mount({
      showFloatingFilters: true,
      columns: [COLUMNS[0], { ...COLUMNS[1], floatingFilterComponent: Mine as never }] as CobaltGridColumn<Rec>[],
    });
    const input = m.container.querySelector<HTMLInputElement>('[data-filter-col="name"] input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'al');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(m.api().engine.getState().filters).toEqual([{ colKey: 'name', operator: 'contains', value: 'al' }]);
    click(m.container.querySelector('[data-filter-col="qty"] .ff')!);
    expect(m.api().engine.getState().filters.map((f) => f.colKey)).toEqual(['name', 'qty']);
  });

  it('gives group headers the content and events of groupHeaders', () => {
    const onClick = vi.fn();
    const m = mount({
      columns: [
        { ...COLUMNS[0], groupHeader: 'People' },
        { ...COLUMNS[1], groupHeader: 'People' },
      ] as CobaltGridColumn<Rec>[],
      groupHeaders: { render: (p) => <span className="gh">{p.name}</span>, onClick },
    });
    const band = m.container.querySelector<HTMLElement>('.cg-header-band')!;
    expect(band.querySelector('.gh')!.textContent).toBe('People');
    click(band);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(m.api().engine.getState().hiddenColumns).toContain('qty');
  });

  it('collapses a plain group header from a click', () => {
    const m = mount({ columns: [{ ...COLUMNS[0], groupHeader: 'P' }, { ...COLUMNS[1], groupHeader: 'P' }] as CobaltGridColumn<Rec>[] });
    const band = m.container.querySelector<HTMLElement>('.cg-header-band')!;
    expect(band.getAttribute('aria-expanded')).toBe('true');
    click(band);
    expect(m.container.querySelector('.cg-header-band')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows the grid icons it was given in header cells', () => {
    const m = mount({ icons: { sortAsc: <span className="mark" /> } });
    click(hdr(m.container, 'qty'));
    expect(hdr(m.container, 'qty').querySelector('.cg-sort-indicator .mark')).not.toBeNull();
  });
});

describe('server render and hydration of the header', () => {
  const props = { rows: ROWS, columns: COLUMNS, getRowId: (d: Rec) => d.id as number, height: 300, showFloatingFilters: true };
  const norm = (html: string) =>
    html
      .replace(/ style="[^"]*"/g, '')
      .replace(/ id="[^"]*"/g, '')
      .replace(/ value=""/g, '')
      .replace(/<!-- -->/g, '');
  const headerOf = (html: string) => /<div class="cg-header"[\s\S]*?<div class="cg-body"/.exec(html)![0];

  it('writes floating filters that match the filter state, so the live header takes over without a shift', () => {
    const cols: CobaltGridColumn<Rec>[] = [
      ...COLUMNS,
      { key: 'tag', title: 'Tag', width: 100, dataType: 'select', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] },
    ];
    const html = renderToString(<CobaltGrid<Rec> {...props} columns={cols} filters={[{ colKey: 'name', operator: 'contains', value: 'al' }, { colKey: 'qty', operator: 'gt', value: 5 }, { colKey: 'tag', operator: 'in', value: ['b'] }]} />);
    const box = document.createElement('div');
    box.innerHTML = headerOf(html);
    const cell = (k: string) => box.querySelector(`[data-filter-col="${k}"]`)!;
    expect(cell('name').querySelector('input')!.getAttribute('value')).toBe('al');
    expect(cell('qty').querySelector('input')!.getAttribute('value')).toBe('>5');
    const select = cell('tag').querySelector('select')!;
    expect(select).not.toBeNull();
    expect(cell('tag').querySelector('input')).toBeNull();
    expect(select.textContent).toBe('Beta');
  });

  it('writes the text of between, startsWith and endsWith filters', () => {
    const html = renderToString(<CobaltGrid<Rec> {...props} filters={[{ colKey: 'qty', operator: 'between', value: 5, valueTo: 9 }, { colKey: 'name', operator: 'startsWith', value: 'al' }]} />);
    const box = document.createElement('div');
    box.innerHTML = headerOf(html);
    expect(box.querySelector('[data-filter-col="qty"] input')!.getAttribute('value')).toBe('5..9');
    expect(box.querySelector('[data-filter-col="name"] input')!.getAttribute('value')).toBe('^al');
  });

  it('writes a read-only box for a column with several filters', () => {
    const html = renderToString(<CobaltGrid<Rec> {...props} filters={[{ colKey: 'qty', operator: 'gt', value: 5 }, { colKey: 'qty', operator: 'lt', value: 50 }]} />);
    const box = document.createElement('div');
    box.innerHTML = headerOf(html);
    const input = box.querySelector('[data-filter-col="qty"] input')!;
    expect(input.hasAttribute('readonly')).toBe(true);
    expect(input.getAttribute('value')).toBe('>5 and <50');
    expect(input.getAttribute('title')).toBeTruthy();
  });

  it('writes the header as static markup, and the live view draws the same markup after hydration', async () => {
    const html = renderToString(<CobaltGrid<Rec> {...props} />);
    expect(html).toContain('data-cg-header-host');
    expect(html).toContain('data-col-key="qty"');
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let root!: Root;
    act(() => {
      root = hydrateRoot(container, <CobaltGrid<Rec> {...props} />);
    });
    live.push({ root, container });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
    const after = norm(headerOf(container.innerHTML));
    expect(after.replace(/<div class="cg-body"$/, '')).toContain('class="cg-header-row cg-floating-filter-row"');
    // The swap kept the cells, in the same order and with the same classes
    const staticCells = [...norm(headerOf(html)).matchAll(/class="(cg-[^"]*)"/g)].map((m) => m[1]);
    const liveCells = [...after.matchAll(/class="(cg-[^"]*)"/g)].map((m) => m[1]);
    expect(liveCells).toEqual(staticCells);
    click(hdr(container, 'qty'));
    expect(hdr(container, 'qty').getAttribute('aria-sort')).toBe('ascending');
  });
});
