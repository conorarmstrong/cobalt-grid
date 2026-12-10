// @vitest-environment node
import { describe, expect, it } from 'vitest';

describe('@cobalt-grid/web-components on a server', () => {
  it('cannot be imported without a DOM, so it must load on the client only', async () => {
    expect(typeof HTMLElement).toBe('undefined');
    await expect(import('../index')).rejects.toThrow(/HTMLElement/);
  });
});
