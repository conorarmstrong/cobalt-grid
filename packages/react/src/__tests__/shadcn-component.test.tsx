import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { DataGrid } from '../../../../examples/shadcn/cobalt-grid.js';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('shadcn DataGrid component', () => {
  it('draws the grid with the alpine theme and the extra class', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => root.render(<DataGrid rows={[{ id: 1, name: 'Ana' }]} columns={[{ key: 'name', title: 'Name' }]} className="rounded-md" />));
    const grid = container.querySelector('.cg-root')!;
    expect(grid.classList.contains('cg-theme-alpine')).toBe(true);
    expect(grid.classList.contains('rounded-md')).toBe(true);
    expect(container.textContent).toContain('Ana');
    await act(async () => root.unmount());
    container.remove();
  });
});
