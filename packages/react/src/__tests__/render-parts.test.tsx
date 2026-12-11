import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  document.body.innerHTML = '';
});

function mount(props: Partial<CobaltGridProps>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(<CobaltGrid rows={[{ id: 1, a: 1 }]} columns={[{ key: 'a', title: 'A' }]} {...props} />));
  return el;
}

it('draws the built-in parts when no render prop is given', () => {
  const el = mount({ showFormulaBar: true });
  expect(el.querySelector('.cg-toolbar')).not.toBeNull();
  expect(el.querySelector('.cg-formula-bar')).not.toBeNull();
  expect(el.querySelector('.cg-status-bar')).not.toBeNull();
});

it('replaces the toolbar, formula bar and status bar, and hands over the default', () => {
  const el = mount({
    showFormulaBar: true,
    renderToolbar: ({ api }) => <div id="mine">{api.engine.getState().visibleRows.length} rows</div>,
    renderFormulaBar: () => null,
    renderStatusBar: ({ defaultNode }) => <section id="wrap">{defaultNode}</section>,
  });
  expect(el.querySelector('.cg-toolbar')).toBeNull();
  expect(el.querySelector('#mine')?.textContent).toBe('1 rows');
  expect(el.querySelector('.cg-formula-bar')).toBeNull();
  expect(el.querySelector('#wrap .cg-status-bar')).not.toBeNull();
});
