import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { createTransposedView } from '@cobalt-grid/core/link';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import { PropertyGrid, type PropertyChange, type PropertyGridProps } from '../components/PropertyGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const OBJECT = { title: 'Report', pages: 12, public: false, kind: 'draft', color: '#ff0000', due: '2024-05-06', size: { width: 4, height: 3 } };
const SCHEMA = {
  title: { category: 'General', description: 'The title' },
  pages: { category: 'General', min: 1, max: 99, validate: (v: unknown) => (typeof v === 'number' && v > 50 ? 'Too long' : undefined) },
  public: { category: 'Access' },
  kind: { category: 'Access', options: ['draft', { value: 'final', label: 'Final copy' }] },
  color: { type: 'color' as const, category: 'Look' },
  due: { type: 'date' as const, category: 'Look' },
  'size.width': { label: 'Width', category: 'Look' },
  id: { readOnly: true },
};

async function mount(props: Partial<PropertyGridProps> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const changes: Array<[Rec, PropertyChange]> = [];
  function Host() {
    const [object, setObject] = useState<Rec>({ ...OBJECT, id: 7 });
    return (
      <PropertyGrid
        object={object}
        schema={SCHEMA}
        onChange={(next, c) => {
          changes.push([next, c]);
          setObject(next);
        }}
        {...props}
      />
    );
  }
  await act(async () => root.render(<Host />));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  live.push({ root, container });
  return { container, changes };
}

const names = (c: HTMLElement) => [...c.querySelectorAll('.cg-body [data-ri]')].map((r) => (r.querySelector('.cg-props-category') ?? r.querySelector('[data-ci="0"]'))?.textContent?.replace(/^[\u25BE\u25B8]/, ''));
const valueCell = (c: HTMLElement, rowName: string) => {
  const row = [...c.querySelectorAll<HTMLElement>('.cg-body [data-ri]')].find((r) => r.querySelector('[data-ci="0"]')?.textContent === rowName)!;
  return row.querySelector<HTMLElement>('[data-ci="1"]')!;
};
const click = (el: Element) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
const setValue = async (el: HTMLInputElement | HTMLSelectElement, v: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
};
const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));

describe('PropertyGrid', () => {
  it('shows names and values under category headings, uncategorised first', async () => {
    const { container } = await mount();
    expect(names(container)).toEqual(['Id', 'General', 'Title', 'Pages', 'Access', 'Public', 'Kind', 'Look', 'Color', 'Due', 'Width']);
    expect(valueCell(container, 'Pages').textContent).toBe('12');
    expect(valueCell(container, 'Kind').textContent).toBe('draft');
    expect(valueCell(container, 'Public').querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe('false');
    expect(valueCell(container, 'Color').textContent).toBe('#ff0000');
    expect(valueCell(container, 'Width').textContent).toBe('4');
    expect(container.querySelector('[title="The title"]')?.textContent).toBe('Title');
  });

  it('closes and opens a category', async () => {
    const { container } = await mount({ collapsedCategories: ['Look'] });
    expect(names(container)).not.toContain('Color');
    const head = [...container.querySelectorAll('.cg-props-category')].find((b) => b.textContent?.includes('Look'))!;
    expect(head.getAttribute('aria-expanded')).toBe('false');
    await click(head);
    expect(names(container)).toContain('Color');
  });

  it('follows a new collapsedCategories value on a later render', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    const draw = async (collapsed: string[]) => {
      await act(async () => root.render(<PropertyGrid object={{ ...OBJECT, id: 7 }} schema={SCHEMA} collapsedCategories={collapsed} />));
      await act(async () => new Promise((r) => setTimeout(r, 0)));
    };
    await draw(['Look']);
    expect(names(container)).not.toContain('Color');
    await draw(['General']);
    expect(names(container)).toContain('Color');
    expect(names(container)).not.toContain('Title');
  });

  it('names the column heads in the language of localeText, and the checkbox by its property', async () => {
    const { container } = await mount({ localeText: { propertyName: 'Eigenschaft', propertyValue: 'Wert' } as never });
    const heads = [...container.querySelectorAll('.cg-header-cell')].map((h) => h.textContent);
    expect(heads.join('|')).toContain('Eigenschaft');
    expect(heads.join('|')).toContain('Wert');
    expect(valueCell(container, 'Public').querySelector('[role="checkbox"]')?.getAttribute('aria-label')).toBe('Public');
  });

  it('edits text and number values with a click, and says what changed', async () => {
    const { container, changes } = await mount();
    await click(valueCell(container, 'Title'));
    const input = container.querySelector<HTMLInputElement>('.cg-props-edit')!;
    expect(input.value).toBe('Report');
    await setValue(input, 'Annual report');
    await key(input, 'Enter');
    expect(changes).toHaveLength(1);
    expect(changes[0][1]).toEqual({ key: 'title', value: 'Annual report', previous: 'Report' });
    expect(changes[0][0].title).toBe('Annual report');
    expect(OBJECT.title).toBe('Report');
    expect(valueCell(container, 'Title').textContent).toBe('Annual report');

    await click(valueCell(container, 'Pages'));
    const num = container.querySelector<HTMLInputElement>('.cg-props-edit')!;
    expect(num.type).toBe('number');
    await setValue(num, '30');
    await key(num, 'Enter');
    expect(changes[1][1]).toMatchObject({ key: 'pages', value: 30, previous: 12 });
  });

  it('refuses a value the schema rejects, and keeps the editor open', async () => {
    const { container, changes } = await mount();
    await click(valueCell(container, 'Pages'));
    const num = container.querySelector<HTMLInputElement>('.cg-props-edit')!;
    await setValue(num, '99');
    await key(num, 'Enter');
    expect(changes).toHaveLength(0);
    expect(container.querySelector('.cg-props-edit')?.getAttribute('aria-invalid')).toBe('true');
    expect(container.querySelector('.cg-props-edit')?.getAttribute('title')).toBe('Too long');
    await key(container.querySelector('.cg-props-edit')!, 'Escape');
    expect(container.querySelector('.cg-props-edit')).toBeNull();
    expect(valueCell(container, 'Pages').textContent).toBe('12');
  });

  it('toggles a flag with one click, and picks from a list', async () => {
    const { container, changes } = await mount();
    await click(valueCell(container, 'Public'));
    expect(changes[0][1]).toEqual({ key: 'public', value: true, previous: false });
    expect(valueCell(container, 'Public').querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');

    await click(valueCell(container, 'Kind'));
    const select = container.querySelector<HTMLSelectElement>('select.cg-props-edit')!;
    expect([...select.options].map((o) => o.textContent)).toEqual(['draft', 'Final copy']);
    await setValue(select, 'final');
    await key(select, 'Enter');
    expect(changes[1][1]).toMatchObject({ key: 'kind', value: 'final', previous: 'draft' });
    expect(valueCell(container, 'Kind').textContent).toBe('Final copy');
  });

  it('writes into a nested object without changing the old one', async () => {
    const { container, changes } = await mount();
    await click(valueCell(container, 'Width'));
    const num = container.querySelector<HTMLInputElement>('.cg-props-edit')!;
    await setValue(num, '9');
    await key(num, 'Enter');
    expect(changes[0][0].size).toEqual({ width: 9, height: 3 });
    expect(OBJECT.size).toEqual({ width: 4, height: 3 });
  });

  it('leaves read only properties and a read only grid alone', async () => {
    const { container } = await mount();
    await click(valueCell(container, 'Id'));
    expect(container.querySelector('.cg-props-edit')).toBeNull();
    const ro = await mount({ readOnly: true });
    await click(valueCell(ro.container, 'Title'));
    expect(ro.container.querySelectorAll('.cg-props-edit')).toHaveLength(0);
  });

  it('takes the properties of the object when there is no schema, typed by value', async () => {
    const { container } = await mount({ schema: undefined });
    expect(names(container)).toContain('Pages');
    expect(valueCell(container, 'Public').querySelector('[role="checkbox"]')).not.toBeNull();
    expect(valueCell(container, 'Pages').textContent).toBe('12');
  });
});

describe('a live sideways grid', () => {
  it('draws a source grid with records as columns, and edits flow both ways', async () => {
    const source = new GridEngine<Rec>({
      columns: [
        { key: 'name', title: 'Name', editable: true },
        { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
      ],
      rows: [
        { id: 1, name: 'Ann', qty: 3 },
        { id: 2, name: 'Bo', qty: 5 },
      ],
      getRowId: (d) => d.id as number,
    });
    const view = createTransposedView(source, { labelColumn: 'name' });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    await act(async () => root.render(<CobaltGrid<Rec> engine={view.engine} onGridReady={(a) => (api = a)} />));
    live.push({ root, container });
    const heads = () => [...container.querySelectorAll('.cg-header-cell')].map((h) => h.textContent);
    expect(heads().join(' ')).toContain('Ann');
    expect(heads().join(' ')).toContain('Bo');
    const cell = (ri: number, ci: number) => container.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`)!;
    expect(cell(1, 2).textContent).toBe('5');

    // source to view
    await act(async () => void source.updateCell(2, 'qty', 8));
    expect(cell(1, 2).textContent).toBe('8');

    // view to source
    await act(async () => void (api as unknown as CobaltGridApi<Rec>).startEditing(1, 1));
    const input = container.querySelector<HTMLInputElement>('.cg-cell-editor')!;
    await setValue(input, '41');
    await key(input, 'Enter');
    expect(source.getState().rawRows[0].data.qty).toBe(41);
    expect(cell(1, 1).textContent).toBe('41');
    view.destroy();
  });

  it('undoes and redoes an edit of the view as a step of the source, from the keyboard and the api', async () => {
    const source = new GridEngine<Rec>({
      columns: [
        { key: 'name', title: 'Name', editable: true },
        { key: 'qty', title: 'Qty', dataType: 'number', editable: true },
      ],
      rows: [
        { id: 1, name: 'Ann', qty: 3 },
        { id: 2, name: 'Bo', qty: 5 },
      ],
      getRowId: (d) => d.id as number,
    });
    const view = createTransposedView(source, { labelColumn: 'name' });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    await act(async () => root.render(<CobaltGrid<Rec> engine={view.engine} onGridReady={(a) => (api = a)} />));
    live.push({ root, container });
    const cell = (ri: number, ci: number) => container.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`)!;
    const edit = async (text: string) => {
      await act(async () => void (api as unknown as CobaltGridApi<Rec>).startEditing(1, 1));
      const input = container.querySelector<HTMLInputElement>('.cg-cell-editor')!;
      await setValue(input, text);
      await key(input, 'Enter');
    };
    const press = (el: Element, init: KeyboardEventInit) => act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
    await edit('41');
    expect(source.getState().rawRows[0].data.qty).toBe(41);
    expect((api as unknown as CobaltGridApi<Rec>).canUndo).toBe(true);

    await press(cell(1, 1), { key: 'z', ctrlKey: true });
    expect(source.getState().rawRows[0].data.qty).toBe(3);
    expect(cell(1, 1).textContent).toBe('3');
    expect((api as unknown as CobaltGridApi<Rec>).canRedo).toBe(true);

    await press(cell(1, 1), { key: 'y', ctrlKey: true });
    expect(source.getState().rawRows[0].data.qty).toBe(41);
    expect(cell(1, 1).textContent).toBe('41');

    await act(async () => void (api as unknown as CobaltGridApi<Rec>).undo());
    expect(source.getState().rawRows[0].data.qty).toBe(3);
    expect(view.engine.getHistory().canUndo()).toBe(false);
    view.destroy();
  });
});
