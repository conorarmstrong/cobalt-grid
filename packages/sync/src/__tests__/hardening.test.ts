import { describe, expect, it } from 'vitest';
import { makeHarness } from './harness.js';

describe('rows added while stopped', () => {
  it('reports each as rejected and does not send it', async () => {
    const h = makeHarness();
    await h.start();
    h.client.stop();
    h.engine.applyTransaction({ add: [{ id: 'late1', data: { name: 'Late', qty: 1 } }] });
    h.engine.applyTransaction({ add: [{ id: 'late2', data: { name: 'Later', qty: 2 } }] });
    h.events.length = 0;
    await h.start();
    const rejected = h.events.filter((e) => e.type === 'rejected');
    expect(rejected.map((e) => (e as { operation: { key: string } }).operation.key)).toEqual(['late1', 'late2']);
    expect(h.transport.mutations).toHaveLength(0);
  });

  it('reports nothing on a plain restart', async () => {
    const h = makeHarness();
    await h.start();
    h.client.stop();
    h.events.length = 0;
    await h.start();
    expect(h.events.filter((e) => e.type === 'rejected')).toHaveLength(0);
  });
});

describe('retired keys', () => {
  it('keeps the newest keys only, and still refuses a recent one', async () => {
    const h = makeHarness();
    await h.start();
    h.client.removeRow('r001');
    const retired = (h.client as unknown as { retired: Set<string> }).retired;
    const retire = (h.client as unknown as { retire(k: string): void }).retire.bind(h.client);
    for (let i = 0; i < 10_500; i++) retire(`gone${i}`);
    expect(retired.size).toBeLessThanOrEqual(10_000);
    expect(retired.has('r001')).toBe(false);
    expect(retired.has('gone10499')).toBe(true);
    expect(() => h.client.addRow({ name: 'x' }, { key: 'gone10499' })).toThrow();
  });
});

describe('trusting the server', () => {
  it('copies a __proto__ field as data and keeps the row prototype', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    const ev = JSON.parse(
      `{"type":"change","table":"items","seq":${h.server.seq + 1},"clientId":"other","mutationId":null,"entries":[{"kind":"update","key":"r001","version":99,"fields":{"__proto__":{"evil":1},"name":"x"}}]}`
    );
    h.transport.pushEvent(ev);
    const row = (h.client as unknown as { rows: Map<string, { values: object }> }).rows.get('r001')!;
    expect(Object.getPrototypeOf(row.values)).toBe(Object.prototype);
    expect((row.values as Record<string, unknown>).evil).toBeUndefined();
    expect(h.cell('r001', 'name')).toBe('x');
  });

  it('resyncs when too many future events are held', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.events.length = 0;
    for (let i = 0; i < 1500; i++) {
      h.transport.pushEvent({ type: 'change', table: 'items', seq: 100 + i, clientId: 'other', mutationId: null, entries: [] } as never);
    }
    const held = (h.client as unknown as { held: Map<number, unknown> }).held;
    expect(held.size).toBeLessThanOrEqual(1000);
    expect(h.events.some((e) => e.type === 'resync')).toBe(true);
  });

  for (const total of [-1, 1.5, Number.NaN, 1e9, '5' as unknown as number]) {
    it(`treats totalRows ${String(total)} as a bad response`, async () => {
      const h = makeHarness();
      const real = h.transport.getBlock.bind(h.transport);
      h.transport.getBlock = async (req) => ({ ...(await real(req)), totalRows: total });
      const started = h.client.start();
      started.catch(() => undefined);
      await h.run(3000);
      h.client.stop();
      expect(h.transport.blockRequests.length).toBeLessThan(20);
      expect(h.rowsView()).toEqual([]);
    });
  }
});
