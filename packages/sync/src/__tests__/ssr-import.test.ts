// @vitest-environment node
import { describe, expect, it } from 'vitest';

describe('@cobalt-grid/sync on a server', () => {
  it('imports with no DOM globals', async () => {
    expect(typeof window).toBe('undefined');
    const sync = await import('../index');
    expect(typeof sync.SyncClient).toBe('function');
    expect(typeof sync.HttpTransport).toBe('function');
  });

  it('does not touch EventSource or WebSocket until a transport connects', async () => {
    const { SseTransport, WebSocketTransport } = await import('../index');
    expect(() => new SseTransport({ baseUrl: 'http://localhost/grid', table: 'orders' })).not.toThrow();
    expect(() => new WebSocketTransport({ baseUrl: 'http://localhost/grid', table: 'orders' })).not.toThrow();
  });
});
