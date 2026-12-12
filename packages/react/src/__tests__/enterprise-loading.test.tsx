import { afterEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Each test starts with nothing loaded. `vitest.setup.ts` loads everything for the other files.
async function fresh() {
  vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const core = { ...(await import('@cobalt-grid/core')), ...(await import('@cobalt-grid/core/internal')) };
  const lib = await import('../index');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanup.push(() => React.act(() => root.unmount()));
  return { React, core, lib, host, root };
}
const cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const columns = [
  { key: 'team', title: 'Team' },
  { key: 'n', title: 'N', dataType: 'number' as const },
];
const rows = [
  { id: 1, team: 'red', n: 1 },
  { id: 2, team: 'blue', n: 2 },
];

describe('grouping while its code loads', () => {
  it('shows the loading overlay and no rows, fires ready and first data once rows are drawn, then groups', async () => {
    const { React, core, lib, host, root } = await fresh();
    vi.spyOn(core.enterprisePart, 'request').mockImplementation(() => undefined);
    const ready = vi.fn();
    const first = vi.fn();
    await React.act(async () =>
      root.render(
        <lib.CobaltGrid rows={rows} columns={columns} grouping={{ columns: ['team'], defaultExpanded: true }} onGridReady={ready} onFirstDataRendered={first} />
      )
    );
    expect(host.querySelector('.cg-overlay-loading')).not.toBeNull();
    expect(host.querySelector('.cg-overlay-empty')).toBeNull();
    expect(host.textContent).not.toContain('No rows');
    expect(host.querySelectorAll('.cg-body [role="row"]').length).toBe(0);
    expect(ready).not.toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
    await React.act(async () => {
      await core.enterprisePart.load();
    });
    expect(host.querySelector('.cg-overlay-loading')).toBeNull();
    expect(host.textContent).toContain('red');
    expect(ready).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
  });

  it('starts loading the code when the grid is made', async () => {
    const { React, core, lib, root } = await fresh();
    await React.act(async () =>
      root.render(<lib.CobaltGrid rows={rows} columns={columns} grouping={{ columns: ['team'], defaultExpanded: true }} />)
    );
    await vi.waitFor(() => expect(core.enterprisePart.status()).not.toBe('idle'));
  });
});
