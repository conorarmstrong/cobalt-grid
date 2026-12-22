import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { setCellFormats } from '@cobalt-grid/core';
import { cellFormatsPart } from '@cobalt-grid/core/internal';
import { defineCobaltGridElement, type CobaltGridElement } from '../index';
import { de } from '../../../react/src/locales/de';
import { deLazy } from '../../../react/src/locales/lazy/de';

defineCobaltGridElement();
beforeAll(async () => void (await cellFormatsPart.load()));
afterEach(() => (document.body.innerHTML = ''));

const WAIT = { timeout: 8000 };
const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const cell = (el: CobaltGridElement, ri: number, ci = 0) => q(el, `.cg-row[data-ri="${ri}"] [data-ci="${ci}"]`)!;
const select = (el: CobaltGridElement, r: number, c = 0) => {
  el.gridEngine.setActiveCell({ rowIndex: r, colIndex: c });
  el.gridEngine.setSelectionRanges([{ start: { rowIndex: r, colIndex: c }, end: { rowIndex: r, colIndex: c } }]);
};
const clip = (el: CobaltGridElement, type: 'copy' | 'paste', data: Record<string, string> = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { setData: (k: string, v: string) => (data[k] = v), getData: (k: string) => data[k] ?? '' } });
  q(el, '.grid')!.dispatchEvent(e);
  return data;
};

async function mount(attrs = 'enable-cell-formatting editable') {
  document.body.innerHTML = `<cobalt-grid ${attrs}></cobalt-grid>`;
  const el = document.querySelector('cobalt-grid') as CobaltGridElement;
  el.columns = [{ key: 'n', title: 'N', dataType: 'number', width: 120, editable: true }];
  el.rows = [{ id: 1, n: 1 }, { id: 2, n: 2 }];
  await vi.waitFor(() => expect(cell(el, 0)).not.toBeNull(), WAIT);
  // Undo and paste go through the editing code, which loads after the grid is drawn
  await vi.waitFor(() => expect((el as unknown as { edit: unknown }).edit).toBeTruthy(), WAIT);
  return el;
}

it('draws the formats of rows without the toolbar', async () => {
  const el = await mount('');
  el.rows = [{ id: 1, data: { n: 0.5 }, formats: { n: { fill: '#000080', numberFormat: '0%', align: 'left', wrap: true } } }] as never;
  await vi.waitFor(() => expect(cell(el, 0).style.backgroundColor).toBe('rgb(0, 0, 128)'), WAIT);
  await vi.waitFor(() => expect(cell(el, 0).textContent).toBe('50%'), WAIT);
  expect(cell(el, 0).style.color).toBe('rgb(255, 255, 255)');
  expect(cell(el, 0).style.justifyContent).toBe('left');
  expect(cell(el, 0).classList.contains('cg-cell-wrap')).toBe(true);
  expect(q(el, '.cg-fmt-bar')).toBeNull();
});

it('formats from the toolbar, in the language of the grid, and takes itself away', async () => {
  const el = await mount();
  await vi.waitFor(() => expect(q(el, '.cg-fmt-bar')).not.toBeNull(), WAIT);
  select(el, 0);
  q(el, '[aria-label="Bold"]')!.click();
  await vi.waitFor(() => expect(cell(el, 0).style.fontWeight).toBe('700'), WAIT);
  expect(q(el, '[aria-label="Bold"]')!.getAttribute('aria-pressed')).toBe('true');
  el.undo();
  await vi.waitFor(() => expect(cell(el, 0).style.fontWeight).toBe(''), WAIT);
  el.localeText = { ...de, ...deLazy } as never;
  await vi.waitFor(() => expect(q(el, '.cg-fmt-bar')?.getAttribute('aria-label')).toBe(deLazy.fmtBar), WAIT);
  el.removeAttribute('enable-cell-formatting');
  await vi.waitFor(() => expect(q(el, '.cg-fmt-bar')).toBeNull(), WAIT);
});

it('takes formats along with a copy, as one undo step', async () => {
  const el = await mount();
  setCellFormats(el.gridEngine, [{ rowId: 1, colKey: 'n', format: { fill: '#ff0000' } }]);
  select(el, 0);
  const data = clip(el, 'copy');
  expect(data['text/html']).toContain('background-color:#ff0000');
  select(el, 1);
  clip(el, 'paste', data);
  const row = () => el.gridEngine.getRowById(2)!;
  await vi.waitFor(() => expect(row().formats).toEqual({ n: { fill: '#ff0000' } }), WAIT);
  expect(row().data.n).toBe(1);
  el.undo();
  expect(row().data.n).toBe(2);
  expect(row().formats).toEqual({});
});

it('formats cells that the editable attribute opens, and leaves the keys of an editor alone', async () => {
  const el = await mount();
  el.columns = [{ key: 'n', title: 'N', dataType: 'number', width: 120 }];
  await vi.waitFor(() => expect(q(el, '.cg-fmt-bar')).not.toBeNull(), WAIT);
  select(el, 0);
  q(el, '[aria-label="Bold"]')!.click();
  expect(el.gridEngine.getRowById(1)!.formats).toEqual({ n: { bold: true } });
  const search = q(el, 'input[type="search"], input')!;
  const e = new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true, composed: true, cancelable: true });
  search.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(false);
  expect(el.gridEngine.getRowById(1)!.formats).toEqual({ n: { bold: true } });
});

it('keeps formats through a copy as JSON', async () => {
  const el = await mount();
  el.clipboardJson = true;
  setCellFormats(el.gridEngine, [{ rowId: 1, colKey: 'n', format: { bold: true } }]);
  select(el, 0);
  let data: Record<string, string> = {};
  await vi.waitFor(() => {
    data = clip(el, 'copy');
    expect(data['text/plain']).toContain('{');
  }, WAIT);
  select(el, 1);
  clip(el, 'paste', data);
  expect(el.gridEngine.getRowById(2)!.formats).toEqual({ n: { bold: true } });
});
