import { afterEach, expect, it, vi } from 'vitest';
import { defineCobaltGridElement, type CobaltGridElement } from '../index';
import { de } from '../../../react/src/locales/de';

defineCobaltGridElement();
afterEach(() => (document.body.innerHTML = ''));

const WAIT = { timeout: 8000 };
const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const cell = (el: CobaltGridElement, ri = 0) => q(el, `.cg-row[data-ri="${ri}"] [data-ci="0"]`)!;
const row = (el: CobaltGridElement, ri: number) => q(el, `.cg-row[data-ri="${ri}"]`)!;
const said = (el: CobaltGridElement) => [...el.shadowRoot!.querySelectorAll('[aria-live="polite"]')].map((n) => n.textContent);

async function mount() {
  document.body.innerHTML = '<cobalt-grid></cobalt-grid>';
  const el = document.querySelector('cobalt-grid') as CobaltGridElement;
  el.columns = [{ key: 'name', title: 'Name', width: 120, editable: true }];
  el.rows = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }];
  await vi.waitFor(() => expect(cell(el)).not.toBeNull(), WAIT);
  return el;
}

it('marks a pending cell and clears it on confirm', async () => {
  const el = await mount();
  el.engine!.markPending({ rowId: 1, colKey: 'name' });
  await vi.waitFor(() => expect(cell(el).classList.contains('cg-cell-pending')).toBe(true), WAIT);
  expect(cell(el).getAttribute('aria-busy')).toBe('true');
  expect(cell(el).textContent).toContain('Saving');
  expect(cell(el, 1).classList.contains('cg-cell-pending')).toBe(false);
  el.engine!.confirmChange({ rowId: 1, colKey: 'name' });
  await vi.waitFor(() => expect(q(el, '.cg-cell-pending')).toBeNull(), WAIT);
  expect(q(el, '.cg-cell[aria-busy="true"]')).toBeNull();
});

it('marks a pending row and a rejected row', async () => {
  const el = await mount();
  el.engine!.markPending({ rowId: 2 });
  await vi.waitFor(() => expect(row(el, 1).classList.contains('cg-row-pending')).toBe(true), WAIT);
  expect(row(el, 1).getAttribute('aria-busy')).toBe('true');
  expect(row(el, 0).classList.contains('cg-row-pending')).toBe(false);
  el.engine!.rejectChange({ rowId: 2 }, { code: 'duplicate_key', message: 'Key taken' });
  await vi.waitFor(() => expect(row(el, 1).classList.contains('cg-row-rejected')).toBe(true), WAIT);
  expect(row(el, 1).title).toBe('Key taken');
  await vi.waitFor(() => expect(said(el)).toContain('Change rejected: Key taken'), WAIT);
});

it('shows a rejected cell with its reason, in the locale', async () => {
  const el = await mount();
  el.localeText = de;
  el.engine!.rejectChange({ rowId: 1, colKey: 'name' }, { code: 'undo_dropped', message: 'raw' });
  await vi.waitFor(() => expect(cell(el).classList.contains('cg-cell-rejected')).toBe(true), WAIT);
  expect(cell(el).title).toBe(de.undoDropped);
  await vi.waitFor(() => expect(cell(el).querySelector('.cg-reject-marker')?.getAttribute('aria-label')).toBe(de.changeRejected!.replace('{message}', de.undoDropped!)), WAIT);
});

it('marks a cell changed elsewhere while its editor is open, and says it', async () => {
  const el = await mount();
  el.engine!.setEditingCell({ rowIndex: 0, colIndex: 0, rowId: 1, colKey: 'name' });
  el.engine!.applyExternalUpdate(1, { name: 'Zed' }, { version: 2 });
  await vi.waitFor(() => expect(cell(el).classList.contains('cg-cell-elsewhere')).toBe(true), WAIT);
  expect(cell(el).querySelector('.cg-elsewhere-marker')).not.toBeNull();
  await vi.waitFor(() => expect(said(el)).toContain('Name was changed by someone else while you were editing'), WAIT);
});
