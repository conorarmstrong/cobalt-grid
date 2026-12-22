import { afterEach, expect, it, vi } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { defineCobaltGridElement, type CobaltGridElement } from '../index';

defineCobaltGridElement();
afterEach(() => (document.body.innerHTML = ''));

const WAIT = { timeout: 8000 };
const COLS = [
  { key: 'a', title: 'A', width: 100 },
  { key: 'n', title: 'N', width: 100, groupHeader: 'Sales' },
  { key: 'detail', title: 'Detail', width: 100, groupHeader: 'Sales', columnGroupShow: 'open' as const },
  { key: 'sum', title: 'Sum', width: 100, groupHeader: 'Sales', columnGroupShow: 'closed' as const },
];
const shown = (el: CobaltGridElement) => el.engine!.getState().visibleColumns.map((c) => c.key);
const band = (el: CobaltGridElement) => [...el.shadowRoot!.querySelectorAll<HTMLElement>('.cg-header-band')].find((b) => b.textContent === 'Sales')!;

async function mount(columns: typeof COLS, first: string[]) {
  document.body.innerHTML = '<cobalt-grid></cobalt-grid>';
  const el = document.querySelector('cobalt-grid') as CobaltGridElement;
  el.columns = columns;
  el.rows = [{ id: 1 }];
  await vi.waitFor(() => expect(shown(el)).toEqual(first), WAIT);
  await vi.waitFor(() => expect(band(el)?.getAttribute('aria-expanded')).toBe('true'), WAIT);
  return el;
}

it('starts open, swaps the columns on collapse, and swaps them back', async () => {
  const el = await mount(COLS, ['a', 'n', 'detail']);
  band(el).click();
  await vi.waitFor(() => expect(shown(el)).toEqual(['a', 'n', 'sum']), WAIT);
  await vi.waitFor(() => expect(band(el).getAttribute('aria-expanded')).toBe('false'), WAIT);
  band(el).click();
  await vi.waitFor(() => expect(shown(el)).toEqual(['a', 'n', 'detail']), WAIT);
});

it('without the setting a collapsed group keeps its first column', async () => {
  const el = await mount(COLS.map(({ columnGroupShow: _s, ...c }) => c) as typeof COLS, ['a', 'n', 'detail', 'sum']);
  band(el).click();
  await vi.waitFor(() => expect(shown(el)).toEqual(['a', 'n']), WAIT);
});

it('starts the columns again when the engine is replaced', async () => {
  const el = await mount(COLS, ['a', 'n', 'detail']);
  el.engine = new GridEngine({ columns: COLS, rows: [{ id: 1 }] }) as never;
  await vi.waitFor(() => expect(shown(el)).toEqual(['a', 'n', 'detail']), WAIT);
});
