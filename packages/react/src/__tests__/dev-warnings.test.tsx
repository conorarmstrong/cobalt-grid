import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetModules();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  warn.mockRestore();
  document.body.innerHTML = '';
});

async function run(env: string) {
  vi.stubEnv('NODE_ENV', env);
  const { CobaltGrid } = await import('../index.js');
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  for (let i = 0; i < 12; i++) {
    act(() => root.render(<CobaltGrid rows={[{ id: 1, a: 1 }]} columns={[{ key: 'a', title: 'A' }]} />));
  }
  act(() => root.unmount());
}

it('warns about columns rebuilt on every render in development', async () => {
  await run('development');
  expect(warn.mock.calls.some((c: unknown[]) => String(c[0]).includes('`columns` prop'))).toBe(true);
});

it('stays silent in production', async () => {
  await run('production');
  expect(warn).not.toHaveBeenCalled();
});
