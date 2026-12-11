import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type R = { id: number; v: number };
const make = (o: object = {}) =>
  new GridEngine<R>({ columns: [{ key: 'v', title: 'V' }], rows: [{ id: 1, v: 1 }, { id: 2, v: 2 }], ...o });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('applies a burst in order with one notification', async () => {
  const e = make({ asyncTransactionWaitMillis: 20 });
  let n = 0;
  e.subscribe(() => n++);
  const a = e.queueTransaction({ add: [{ id: 3, v: 3 }] });
  const b = e.queueTransaction({ update: [{ id: 3, v: 30 }] });
  const c = e.queueTransaction({ remove: [1] });
  expect(e.getState().rawRows.length).toBe(2);
  vi.advanceTimersByTime(20);
  expect(n).toBe(1);
  expect((await a).added.length).toBe(1);
  expect((await b).updated[0].data.v).toBe(30);
  expect((await c).removed.length).toBe(1);
  expect(e.getState().rawRows.map((r) => r.id)).toEqual([2, 3]);
});

it('flushes on request and before a direct transaction', async () => {
  const e = make();
  const p = e.queueTransaction({ add: [{ id: 3, v: 3 }] });
  e.flushTransactions();
  expect((await p).added.length).toBe(1);
  const q = e.queueTransaction({ add: [{ id: 4, v: 4 }] });
  e.applyTransaction({ remove: [4] });
  expect((await q).added.length).toBe(1);
  expect(e.getState().rawRows.map((r) => r.id)).toEqual([1, 2, 3]);
});

it('rejects only the bad transaction', async () => {
  const e = make({ strictRowKeys: true });
  const bad = e.queueTransaction({ add: [{ id: 1, v: 9 }] });
  const good = e.queueTransaction({ add: [{ id: 5, v: 5 }] });
  const caught = bad.catch((x) => x);
  vi.advanceTimersByTime(50);
  expect(await caught).toBeInstanceOf(Error);
  expect((await good).added.length).toBe(1);
});

it('rejects what is waiting when destroyed', async () => {
  const e = make();
  const p = e.queueTransaction({ add: [{ id: 3, v: 3 }] });
  const caught = p.catch((x) => x);
  e.destroy();
  expect(await caught).toBeInstanceOf(Error);
});
