/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;
type Rec = Record<string, unknown>;

const OBJECT = { title: 'Report', pages: 12, public: false, kind: 'draft', color: '#ff0000', due: '2024-05-06', size: { width: 4, height: 3 }, id: 7 };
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

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
afterEach(() => document.body.replaceChildren());

async function mount(extra: Rec = {}, attrs: Record<string, string> = {}): Promise<{ el: El; changes: Rec[] }> {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  const changes: Rec[] = [];
  el.addEventListener('cobalt-property-change', (e) => changes.push((e as CustomEvent).detail));
  el.propertyGrid = { object: OBJECT, schema: SCHEMA, ...extra };
  await vi.waitFor(() => expect(q(el, '.cg-props')).not.toBeNull());
  return { el, changes };
}
const names = (el: El) => all(el, '.cg-props-row').map((r) => (r.querySelector('.cg-props-category') ?? r.querySelector('.cg-props-name'))?.textContent?.replace(/^[▾▸]/, ''));
const cell = (el: El, rowName: string) => all(el, '.cg-props-row').find((r) => r.querySelector('.cg-props-name')?.textContent === rowName)!.querySelector<HTMLElement>('.cg-props-value')!;
const edit = (el: El) => q(el, '.cg-props-edit') as HTMLInputElement & HTMLSelectElement;
const key = (node: Element, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const type = (node: HTMLInputElement | HTMLSelectElement, v: string) => {
  node.value = v;
  node.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('propertyGrid', () => {
  it('shows names and values under category headings, uncategorised first, in place of the rows and the tool bars', async () => {
    const { el } = await mount();
    expect(names(el)).toEqual(['Id', 'General', 'Title', 'Pages', 'Access', 'Public', 'Kind', 'Look', 'Color', 'Due', 'Width']);
    expect(cell(el, 'Pages').textContent).toBe('12');
    expect(cell(el, 'Kind').textContent).toBe('draft');
    expect(cell(el, 'Public').querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe('false');
    expect(cell(el, 'Color').textContent).toBe('#ff0000');
    expect(cell(el, 'Width').textContent).toBe('4');
    expect(q(el, '[title="The title"]')?.textContent).toBe('Title');
    expect(q(el, '.wrap')!.classList.contains('cg-prop-mode')).toBe(true);
    expect(all(el, '.cg-props-head [role="columnheader"]').map((h) => h.textContent)).toEqual(['Property', 'Value']);
  });

  it('closes and opens a category, and follows a new list', async () => {
    const { el } = await mount({ collapsedCategories: ['Look'] });
    expect(names(el)).not.toContain('Color');
    const head = all(el, '.cg-props-category').find((b) => b.textContent?.includes('Look'))!;
    expect(head.getAttribute('aria-expanded')).toBe('false');
    head.click();
    expect(names(el)).toContain('Color');
    el.propertyGrid = { object: OBJECT, schema: SCHEMA, collapsedCategories: ['General'] };
    await new Promise((r) => setTimeout(r, 10));
    expect(names(el)).toContain('Color');
    expect(names(el)).not.toContain('Title');
  });

  it('names the heads in the language of localeText, and hides them with hide-header', async () => {
    const { el } = await mount({}, {});
    el.localeText = { propertyName: 'Eigenschaft', propertyValue: 'Wert' };
    el.propertyGrid = { object: OBJECT, schema: SCHEMA };
    await new Promise((r) => setTimeout(r, 10));
    expect(all(el, '.cg-props-hc').map((h) => h.textContent)).toEqual(['Eigenschaft', 'Wert']);
    el.propertyGrid = { object: OBJECT, schema: SCHEMA, nameTitle: 'Key', valueTitle: 'Setting' };
    await new Promise((r) => setTimeout(r, 10));
    expect(all(el, '.cg-props-hc').map((h) => h.textContent)).toEqual(['Key', 'Setting']);
    el.setAttribute('hide-header', '');
    await new Promise((r) => setTimeout(r, 30));
    expect(q(el, '.cg-props-head')).toBeNull();
  });

  it('edits text and number values with a click, and says what changed', async () => {
    const { el, changes } = await mount();
    cell(el, 'Title').click();
    const input = edit(el);
    expect(input.value).toBe('Report');
    type(input, 'Annual report');
    key(input, 'Enter');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ key: 'title', value: 'Annual report', previous: 'Report' });
    expect((changes[0].object as Rec).title).toBe('Annual report');
    expect(OBJECT.title).toBe('Report');
    expect(cell(el, 'Title').textContent).toBe('Annual report');
    // Enter moves down to the next property
    expect(el.shadowRoot!.activeElement).toBe(cell(el, 'Pages'));

    cell(el, 'Pages').click();
    const num = edit(el);
    expect(num.type).toBe('number');
    expect(num.min).toBe('1');
    type(num, '30');
    key(num, 'Enter');
    expect(changes[1]).toMatchObject({ key: 'pages', value: 30, previous: 12 });
  });

  it('saves when focus leaves the editor, and Escape goes back', async () => {
    const { el, changes } = await mount();
    cell(el, 'Title').click();
    type(edit(el), 'Blurred');
    edit(el).dispatchEvent(new FocusEvent('blur'));
    expect(changes[0]).toMatchObject({ key: 'title', value: 'Blurred' });
    cell(el, 'Title').click();
    type(edit(el), 'Never');
    key(edit(el), 'Escape');
    expect(q(el, '.cg-props-edit')).toBeNull();
    expect(cell(el, 'Title').textContent).toBe('Blurred');
    expect(changes).toHaveLength(1);
  });

  it('refuses a value the schema rejects, and keeps the editor open', async () => {
    const { el, changes } = await mount();
    cell(el, 'Pages').click();
    const num = edit(el);
    type(num, '99');
    key(num, 'Enter');
    expect(changes).toHaveLength(0);
    expect(edit(el).getAttribute('aria-invalid')).toBe('true');
    expect(edit(el).getAttribute('title')).toBe('Too long');
    key(edit(el), 'Escape');
    expect(q(el, '.cg-props-edit')).toBeNull();
    expect(cell(el, 'Pages').textContent).toBe('12');
  });

  it('toggles a flag with one click, and picks from a list', async () => {
    const { el, changes } = await mount();
    cell(el, 'Public').click();
    expect(changes[0]).toMatchObject({ key: 'public', value: true, previous: false });
    expect(cell(el, 'Public').querySelector('[role="checkbox"]')?.getAttribute('aria-checked')).toBe('true');

    cell(el, 'Kind').click();
    const select = q(el, 'select.cg-props-edit') as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['draft', 'Final copy']);
    type(select, 'final');
    key(select, 'Enter');
    expect(changes[1]).toMatchObject({ key: 'kind', value: 'final', previous: 'draft' });
    expect(cell(el, 'Kind').textContent).toBe('Final copy');
  });

  it('writes into a nested object without changing the old one', async () => {
    const { el, changes } = await mount();
    cell(el, 'Width').click();
    type(edit(el), '9');
    key(edit(el), 'Enter');
    expect((changes[0].object as Rec).size).toEqual({ width: 9, height: 3 });
    expect(OBJECT.size).toEqual({ width: 4, height: 3 });
  });

  it('leaves read only properties, a read only option and the read-only attribute alone', async () => {
    const { el } = await mount();
    cell(el, 'Id').click();
    expect(q(el, '.cg-props-edit')).toBeNull();
    const ro = await mount({ readOnly: true });
    cell(ro.el, 'Title').click();
    expect(q(ro.el, '.cg-props-edit')).toBeNull();
    const attr = await mount({}, { 'read-only': '' });
    cell(attr.el, 'Title').click();
    expect(q(attr.el, '.cg-props-edit')).toBeNull();
  });

  it('takes the properties of the object when there is no schema, typed by value', async () => {
    const { el } = await mount({ schema: undefined });
    expect(names(el)).toContain('Pages');
    expect(cell(el, 'Public').querySelector('[role="checkbox"]')).not.toBeNull();
    expect(cell(el, 'Pages').textContent).toBe('12');
  });

  it('moves between properties with the arrow keys and edits with Enter and F2', async () => {
    const { el, changes } = await mount();
    const first = all(el, '[data-line]').find((n) => n.tabIndex === 0)!;
    first.focus();
    key(first, 'ArrowDown');
    const second = el.shadowRoot!.activeElement as HTMLElement;
    expect(second).not.toBe(first);
    key(second, 'End');
    expect((el.shadowRoot!.activeElement as HTMLElement).closest('.cg-props-row')!.querySelector('.cg-props-name')!.textContent).toBe('Width');
    key(el.shadowRoot!.activeElement!, 'Enter');
    expect(edit(el)).not.toBeNull();
    key(edit(el), 'Escape');
    cell(el, 'Public').focus();
    key(cell(el, 'Public'), ' ');
    expect(changes[0]).toMatchObject({ key: 'public', value: true });
  });

  it('gives the grid back its rows when the property goes, and takes the place again when it is set', async () => {
    const { el } = await mount();
    el.columns = [{ key: 'a', title: 'A', width: 100 }];
    el.rows = [{ id: 1, a: 'x' }];
    el.propertyGrid = undefined;
    await new Promise((r) => setTimeout(r, 10));
    expect(q(el, '.cg-props')).toBeNull();
    expect(q(el, '.wrap')!.classList.contains('cg-prop-mode')).toBe(false);
    expect(q(el, '.cg-body [data-ri]')).not.toBeNull();
    el.propertyGrid = { object: { a: 1 } };
    await new Promise((r) => setTimeout(r, 10));
    expect(names(el)).toEqual(['A']);
  });

  it('leaves focus where the user sent it when the editor saves on blur', async () => {
    const { el, changes } = await mount();
    const outside = document.createElement('button');
    document.body.append(outside);
    cell(el, 'Title').click();
    type(edit(el), 'Moved on');
    edit(el).focus();
    const focused: HTMLElement[] = [];
    const real = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, ...a) {
      focused.push(this);
      return real.apply(this, a);
    });
    outside.focus();
    expect(changes[0]).toMatchObject({ key: 'title', value: 'Moved on' });
    expect(focused.filter((n) => n.classList.contains('cg-props-value'))).toEqual([]);
    expect(document.activeElement).toBe(outside);
  });

  it('marks a checkbox read only only when it cannot be toggled', async () => {
    const { el } = await mount();
    const box = (row: string) => cell(el, row).querySelector('[role=checkbox]') as HTMLElement;
    expect(box('Public').hasAttribute('aria-readonly')).toBe(false);
    el.setAttribute('read-only', '');
    await vi.waitFor(() => expect(box('Public').getAttribute('aria-readonly')).toBe('true'));
  });

  it('works with the side bar on: the side row is hidden in property mode and the grid is back when it ends', async () => {
    const el = document.createElement('cobalt-grid') as El;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ a: 1 }];
    el.sideBar = true;
    await vi.waitFor(() => expect(q(el, '.cg-side-row')).not.toBeNull());
    el.propertyGrid = { object: OBJECT, schema: SCHEMA };
    await vi.waitFor(() => expect(q(el, '.cg-props')).not.toBeNull());
    const wrap = q(el, '.wrap')!;
    expect(wrap.classList.contains('cg-prop-mode')).toBe(true);
    // The row carries an inline display, so the hide rule must win over it
    expect(all(el, 'style').map((n) => n.textContent).join('')).toContain('.wrap.cg-prop-mode>.cg-side-row{display:none!important}');
    expect(q(el, '.cg-props')!.nextElementSibling).toBe(q(el, '.cg-side-row'));
    el.propertyGrid = undefined;
    await vi.waitFor(() => expect(q(el, '.cg-props')).toBeNull());
    expect(q(el, '.wrap')!.classList.contains('cg-prop-mode')).toBe(false);
    expect(q(el, '.cg-side-row')!.querySelector('.gridbox')).not.toBeNull();
  });

});
