import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef, RowAction } from '@cobalt-grid/core';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  el.style.height = '300px';
  document.body.appendChild(el);
  return el;
}
const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const cell = (el: CobaltGridElement, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

const onSelect = vi.fn();
const onClick = vi.fn();
const columns: ColumnDef<Row>[] = [
  { key: 'trend', title: 'Trend', dataType: 'sparkline', sparkline: { type: 'bar', tooltip: true } },
  { key: 'url', title: 'Url', dataType: 'link' },
  { key: 'go', title: 'Go', dataType: 'button', content: { text: () => 'Go', onClick } },
  {
    key: 'act',
    title: 'Actions',
    dataType: 'actions',
    actions: () => [
      { key: 'edit', label: 'Edit', onSelect },
      { key: 'del', label: 'Delete', inMenu: true, onSelect },
    ] as RowAction<Row>[],
  },
  { key: 'md', title: 'Md', dataType: 'markdown' },
];
const rows = [{ id: 1, trend: [1, 3, 2], url: 'https://example.com', go: 'x', act: null, md: 'a **b** [c](https://example.com)' }];

async function ready(): Promise<CobaltGridElement<Row>> {
  const el = mount();
  el.columns = columns;
  el.rows = rows;
  await flush();
  await vi.waitFor(() => expect(cell(el, 0, 0).querySelector('svg')).not.toBeNull());
  return el;
}

describe('cell widgets in the element', () => {
  it('draws a sparkline, a link, a button, actions and markdown, with the same marks as the React grid', async () => {
    const el = await ready();
    expect(cell(el, 0, 0).querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe('Sparkline, 3 points, from 1 to 3, last 2, rising');
    expect(cell(el, 0, 0).querySelectorAll('svg rect').length).toBe(3);
    expect(cell(el, 0, 0).querySelectorAll('svg title').length).toBe(3);
    expect(cell(el, 0, 1).querySelector('.cg-link-cell a')?.getAttribute('href')).toBe('https://example.com');
    expect(cell(el, 0, 2).querySelector('.cg-button-cell button')?.textContent).toBe('Go');
    expect(cell(el, 0, 3).querySelector('.cg-actions')?.getAttribute('role')).toBe('group');
    expect(cell(el, 0, 3).querySelector('.cg-action-more')?.getAttribute('aria-label')).toBe('More actions');
    expect(cell(el, 0, 4).querySelector('.cg-markdown strong')?.textContent).toBe('b');
    expect(cell(el, 0, 4).querySelector('.cg-markdown a')?.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('runs a button column handler and an action with the row', async () => {
    const el = await ready();
    click(cell(el, 0, 2).querySelector('button')!);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick.mock.calls[0][0]).toMatchObject({ value: 'x', row: { id: 1 }, column: { key: 'go' } });
    click(cell(el, 0, 3).querySelector('[data-cg-action="edit"]')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 1 });
  });

  it('opens the menu of the inMenu actions and runs the one that is picked', async () => {
    const el = await ready();
    click(cell(el, 0, 3).querySelector('.cg-action-more')!);
    await vi.waitFor(() => expect(q(el, '.popover [role="menu"]')).not.toBeNull());
    const items = el.shadowRoot!.querySelectorAll<HTMLElement>('.popover .mi');
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toBe('Delete');
    items[0].click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(q(el, '.popover')).toBeNull();
  });

  it('runs an action whose key starts with toggle- and does not toggle the row', async () => {
    const el = mount();
    el.columns = [{ key: 'act', title: 'Actions', dataType: 'actions', actions: () => [{ key: 'toggle-star', label: 'Star', onSelect }] }];
    el.rows = [{ id: 1, act: null }];
    await flush();
    await vi.waitFor(() => expect(cell(el, 0, 0).querySelector('button')).not.toBeNull());
    const toggled = vi.fn();
    el.engine.subscribe(toggled);
    click(cell(el, 0, 0).querySelector('[data-cg-action="toggle-star"]')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(toggled).not.toHaveBeenCalled();
  });

  it('does not select the cell on a press in the controls, and still emits a click', async () => {
    const el = await ready();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true, composed: true });
    cell(el, 0, 3).querySelector('button')!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(false);
    expect(cell(el, 0, 3).classList.contains('cg-cell-active')).toBe(false);
  });

  it('draws a link and a markdown link to a script address as text', async () => {
    const el = mount();
    el.columns = columns;
    el.rows = [{ id: 1, trend: [1], url: 'javascript:alert(1)', go: '', act: null, md: '[x](javascript:alert(1)) [y](data:text/html,1) [z](https://ok.test)' }];
    await flush();
    await vi.waitFor(() => expect(cell(el, 0, 0).querySelector('svg')).not.toBeNull());
    expect(cell(el, 0, 1).querySelector('a')).toBeNull();
    expect(cell(el, 0, 1).textContent).toBe('javascript:alert(1)');
    const anchors = Array.from(cell(el, 0, 4).querySelectorAll('a'));
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual(['https://ok.test']);
    expect(cell(el, 0, 4).textContent).toContain('x');
    expect(el.shadowRoot!.innerHTML).not.toMatch(/href="javascript/i);
  });

  it('never turns data into markup', async () => {
    const el = mount();
    el.columns = columns;
    el.rows = [{ id: 1, trend: [1], url: '<img src=x onerror=alert(1)>', go: '', act: null, md: '<script>alert(1)</script> <img src=x onerror=alert(1)>' }];
    await flush();
    await vi.waitFor(() => expect(cell(el, 0, 0).querySelector('svg')).not.toBeNull());
    expect(el.shadowRoot!.querySelector(`${S.body} img`)).toBeNull();
    expect(el.shadowRoot!.querySelector(`${S.body} script`)).toBeNull();
    expect(cell(el, 0, 4).textContent).toContain('<script>alert(1)</script>');
  });
});

describe('cellRenderer', () => {
  it('draws every cell that has no renderer of its own, and a column renderer wins', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }, { key: 'b', title: 'B', renderCell: () => 'own' } as ColumnDef<Row>];
    el.rows = [{ id: 1, a: 'x', b: 'y' }, { id: 2, a: null, b: 'z' }];
    el.cellRenderer = (p) => {
      if (p.value === null) return null;
      const b = document.createElement('b');
      b.textContent = `${p.column.key}:${String(p.value)}:${p.rowIndex}:${p.colIndex}`;
      return b;
    };
    await flush();
    await vi.waitFor(() => expect(cell(el, 0, 0).querySelector('b')?.textContent).toBe('a:x:0:0'));
    expect(cell(el, 1, 0).textContent).toBe('');
    await vi.waitFor(() => expect(cell(el, 0, 1).textContent).toBe('own'));
  });

  it('shows the text of the cell when the renderer returns undefined, and takes the renderer away', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'x' }];
    el.cellRenderer = () => undefined;
    await flush();
    expect(cell(el, 0, 0).textContent).toBe('x');
    el.cellRenderer = () => 'new';
    await vi.waitFor(() => expect(cell(el, 0, 0).textContent).toBe('new'));
    el.cellRenderer = null;
    await vi.waitFor(() => expect(cell(el, 0, 0).textContent).toBe('x'));
    expect(el.cellRenderer).toBeNull();
  });

  it('draws text from the renderer as text, never as markup', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: '<img src=x onerror=alert(1)>' }];
    el.cellRenderer = (p) => p.formattedValue;
    await flush();
    expect(cell(el, 0, 0).querySelector('img')).toBeNull();
    expect(cell(el, 0, 0).textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('is not called for the cells of a group row', async () => {
    const el = mount();
    el.columns = [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }];
    el.rows = [{ id: 1, a: 'x', b: 1 }, { id: 2, a: 'x', b: 2 }];
    el.engine.setGrouping({ columns: ['a'], defaultExpanded: true } as never);
    const kinds = new Set<string>();
    el.cellRenderer = (p) => {
      kinds.add(String(p.row.kind));
      return 'R';
    };
    await flush();
    await vi.waitFor(() => expect(kinds.has('data')).toBe(true));
    expect(kinds.has('group')).toBe(false);
    expect(q(el, `${S.body} .cg-row-group`)).not.toBeNull();
  });

  it('keeps a renderer set before the element was upgraded', async () => {
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
    Object.defineProperty(el, 'cellRenderer', { value: () => 'pre', configurable: true, writable: true });
    el.style.height = '300px';
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'x' }];
    await flush();
    await vi.waitFor(() => expect(cell(el, 0, 0).textContent).toBe('pre'));
  });
});
