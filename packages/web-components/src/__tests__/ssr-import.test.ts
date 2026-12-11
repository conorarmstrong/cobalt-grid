// @vitest-environment node
import { describe, expect, it } from 'vitest';

describe('@cobalt-grid/web-components on a server', () => {
  it('can be imported without a DOM and registers nothing', async () => {
    expect(typeof HTMLElement).toBe('undefined');
    expect(typeof customElements).toBe('undefined');
    const mod = await import('../index');
    expect(typeof mod.CobaltGridElement).toBe('function');
    expect(typeof mod.defineCobaltGridElement).toBe('function');
    expect(() => mod.defineCobaltGridElement()).not.toThrow();
  });
});
