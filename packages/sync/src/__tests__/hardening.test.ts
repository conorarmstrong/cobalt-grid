import { describe, expect, it } from 'vitest';
import { TransportError } from '../errors.js';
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
