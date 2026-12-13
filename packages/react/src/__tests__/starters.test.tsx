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

describe('react-parts starter', () => {
  it('draws a window of the rows, and a click on a row selects it', async () => {
    const { App } = await import('../../../../examples/starters/react-parts/src/App.js');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<App />));
    const drawn = container.querySelectorAll('[role="row"][data-row]');
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBeLessThan(60);
    expect(container.textContent).toContain('5000 rows, 0 selected');
    await act(async () => (drawn[0] as HTMLElement).click());
    expect(container.textContent).toContain('5000 rows, 1 selected');
    await act(async () => root.unmount());
    container.remove();
  });
});
