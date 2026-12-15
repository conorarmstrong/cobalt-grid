import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { extrasPart } from '../parts';

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>>;
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;

function mount(text?: Record<string, string>): El {
  const el = document.createElement('cobalt-grid') as El;
  el.setAttribute('formula-bar', '');
  el.setAttribute('quick-search', '');
  document.body.appendChild(el);
  if (text) el.localeText = text;
  el.columns = [{ key: 'a', title: 'A', width: 100 }];
  el.rows = [{ id: 1, a: 1 }];
  return el;
}
afterEach(() => document.body.replaceChildren());

it('names the toolbar and the formula input in English by default', async () => {
  await extrasPart.load();
  const el = mount();
  await vi.waitFor(() => expect(q(el, '.fbar input')).not.toBeNull());
  expect(q(el, '[role="toolbar"]')?.getAttribute('aria-label')).toBe('Grid toolbar');
  expect(q(el, '.fbar input')?.getAttribute('aria-label')).toBe('Formula');
});

it('takes the toolbar label and the formula input label from localeText', async () => {
  await extrasPart.load();
  const el = mount({ toolbarLabel: 'Werkzeugleiste', formulaLabel: 'Formel' });
  await vi.waitFor(() => expect(q(el, '.fbar input')).not.toBeNull());
  expect(q(el, '[role="toolbar"]')?.getAttribute('aria-label')).toBe('Werkzeugleiste');
  expect(q(el, '.fbar input')?.getAttribute('aria-label')).toBe('Formel');
});
