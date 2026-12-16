import { act, StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridLite } from '@cobalt-grid/react/lite';
import { columns, grid, ready, rows } from './lite-support';

const tree = (
  <StrictMode>
    <CobaltGridLite columns={[{ ...columns[0]!, cellRenderer: ({ value }) => <i className="hy">{String(value)}</i> }, columns[1]!]} rows={rows} theme="alpine" height={240} editable className="mine" enableRowSelection />
  </StrictMode>
);

afterEach(() => vi.restoreAllMocks());

describe('CobaltGridLite hydration', () => {
  it('hydrates the server markup with no warning, then draws the grid', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = document.createElement('div');
    document.body.append(target);
    target.innerHTML = renderToString(tree);
    expect(target.querySelector('cobalt-grid')?.getAttribute('theme')).toBe('alpine');
    const before = target.querySelector('cobalt-grid');
    let root!: ReturnType<typeof hydrateRoot>;
    await act(async () => {
      root = hydrateRoot(target, tree);
    });
    await ready();
    // The markup is made here, where a window exists, so React 18 says its layout effect does nothing on the server. A real server has no window, and lite-ssr runs there.
    const warned = errors.mock.calls.filter(([text]) => !String(text).includes('useLayoutEffect does nothing on the server'));
    expect(warned).toEqual([]);
    // The same element is kept, and it has its rows and its React cells
    expect(grid(target)).toBe(before);
    expect(grid(target).rows).toHaveLength(2);
    expect(grid(target).shadowRoot?.querySelectorAll('i.hy')).toHaveLength(2);
    act(() => root.unmount());
    target.remove();
  });
});
