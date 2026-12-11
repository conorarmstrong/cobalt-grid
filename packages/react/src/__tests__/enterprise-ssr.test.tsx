// @vitest-environment node
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

describe('server render of a grouped grid with its code not loaded', () => {
  it('does not throw and shows the loading state', async () => {
    vi.resetModules();
    const { CobaltGrid } = await import('../index');
    const html = renderToString(
      <CobaltGrid
        rows={[{ id: 1, team: 'red' }]}
        columns={[{ key: 'team', title: 'Team' }]}
        grouping={{ columns: ['team'], defaultExpanded: true }}
      />
    );
    expect(html).toContain('cg-overlay-loading');
    expect(html).not.toContain('cg-overlay-empty');
  });
});
