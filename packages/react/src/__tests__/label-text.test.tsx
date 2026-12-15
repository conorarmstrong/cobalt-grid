import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

function mount(localeText?: Record<string, string>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() => root.render(<CobaltGrid rows={[{ id: 1, a: 1 }]} columns={[{ key: 'a', title: 'A' }]} showFormulaBar localeText={localeText} />));
  return el;
}

it('names the toolbar and the formula input in English by default', () => {
  const el = mount();
  expect(el.querySelector('[role="toolbar"]')?.getAttribute('aria-label')).toBe('Grid toolbar');
  expect(el.querySelector('.cg-formula-input')?.getAttribute('aria-label')).toBe('Formula');
});

it('takes the toolbar label and the formula input label from localeText', () => {
  const el = mount({ toolbarLabel: 'Werkzeugleiste', formulaLabel: 'Formel' });
  expect(el.querySelector('[role="toolbar"]')?.getAttribute('aria-label')).toBe('Werkzeugleiste');
  expect(el.querySelector('.cg-formula-input')?.getAttribute('aria-label')).toBe('Formel');
});
