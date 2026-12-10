import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('react-spreadsheet starter', () => {
  it('offers no control that filters rows, because formula references follow the visible grid', async () => {
    const { App } = await import('../../../../examples/starters/react-spreadsheet/src/App.js');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<App />));
    expect(container.querySelector('input[type="search"]')).toBeNull();
    await act(async () => root.unmount());
    container.remove();
  });
});
