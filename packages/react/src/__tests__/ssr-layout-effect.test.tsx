// @vitest-environment node
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

// React 18 warns when useLayoutEffect runs in a server render. React 19 dropped the
// warning, so count the calls instead: none may happen on the server.
const layoutCalls = vi.hoisted(() => ({ count: 0 }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const useLayoutEffect: typeof actual.useLayoutEffect = (...args) => {
    layoutCalls.count++;
    return actual.useLayoutEffect(...args);
  };
  return { ...actual, default: { ...actual, useLayoutEffect }, useLayoutEffect };
});

describe('server render and layout effects', () => {
  it('does not call useLayoutEffect', async () => {
    const { renderToString } = await import('react-dom/server');
    const { CobaltGrid } = await import('../index');
    expect(typeof window).toBe('undefined');
    renderToString(<CobaltGrid rows={[{ id: 'a', x: 1 }]} columns={[{ key: 'x', title: 'X' }]} />);
    expect(layoutCalls.count).toBe(0);
  });
});
