import { beforeEach, describe, expect, it, vi } from 'vitest';

type Rec = Record<string, unknown>;

// Each test gets its own copy of the modules, so the transaction queue has not loaded yet
beforeEach(() => vi.resetModules());

async function fresh(asyncTransactionWaitMillis = 5) {
  const { GridEngine } = await import('../grid-engine.js');
  const { queuePart } = await import('../internal/lazy-parts.js');
  const e = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }], rows: [], getRowId: (r) => r.a as string, asyncTransactionWaitMillis });
  return { e, queuePart };
}

describe('the transaction queue part', () => {
  it('is not loaded until a transaction is queued', async () => {
    const { queuePart } = await fresh();
    await new Promise((r) => setTimeout(r, 0));
    expect(queuePart.status()).toBe('idle');
  });

  it('loads with the first transaction, and applies a burst in order and in one pass', async () => {
    const { e, queuePart } = await fresh();
    let passes = 0;
    e.subscribe(() => passes++);
    const results = await Promise.all([e.queueTransaction({ add: [{ a: 'x' }] }), e.queueTransaction({ add: [{ a: 'y' }] }), e.queueTransaction({ remove: ['x'] })]);
    expect(queuePart.status()).toBe('ready');
    expect(results.map((r) => r.added.length)).toEqual([1, 1, 0]);
    expect(e.getState().rawRows.map((r) => r.id)).toEqual(['y']);
    expect(passes).toBe(1);
  });

  it('applies at once when flushed while the code loads', async () => {
    const { e } = await fresh(60000);
    const first = e.queueTransaction({ add: [{ a: 'x' }] });
    const second = e.queueTransaction({ add: [{ a: 'y' }] });
    e.flushTransactions();
    await Promise.all([first, second]);
    expect(e.getState().rawRows.map((r) => r.id)).toEqual(['x', 'y']);
  });

  it('rejects a transaction queued before the grid was destroyed and the code arrived', async () => {
    const { e } = await fresh();
    const pending = e.queueTransaction({ add: [{ a: 'x' }] });
    e.destroy();
    await expect(pending).rejects.toThrow(/destroyed/);
  });
});
