import React, { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, expect, it, vi } from 'vitest';
import { useDirection } from '../hooks/useDirection.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Probe() {
  return <div dir={useDirection('auto')} />;
}

afterEach(() => {
  document.documentElement.removeAttribute('dir');
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

it('dir="auto" hydrates without a mismatch in a right-to-left document', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const onRecoverableError = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  document.documentElement.setAttribute('dir', 'rtl');
  container.innerHTML = renderToString(<Probe />);
  expect(container.innerHTML).toContain('dir="ltr"');
  act(() => {
    hydrateRoot(container, <Probe />, { onRecoverableError });
  });
  expect(container.firstElementChild?.getAttribute('dir')).toBe('rtl');
  expect(errors).not.toHaveBeenCalled();
  expect(onRecoverableError).not.toHaveBeenCalled();
});
