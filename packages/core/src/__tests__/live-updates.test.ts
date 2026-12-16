import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type Rec = Record<string, unknown>;
const make = () =>
  new GridEngine<Rec>({
    columns: [{ key: 'a', title: 'A' }, { key: 'n', title: 'N', dataType: 'number' }],
    rows: [{ a: 'x', n: 1 }, { a: 'y', n: 2 }],
    getRowId: (r) => r.a as string,
    asyncTransactionWaitMillis: 5,
  });
const nOf = (e: GridEngine<Rec>, id: string) => (e.getRowById(id)!.data as Rec).n;

describe('pausing live updates', () => {
  it('keeps arrival order between a held queued transaction and a held external update', async () => {
    const e = make();
    e.queueTransaction({ update: [{ a: 'y', n: 3 }] });
    await new Promise((r) => setTimeout(r, 30));
    e.pauseLiveUpdates();
    void e.queueTransaction({ update: [{ a: 'x', n: 10 }] });
    e.applyExternalUpdate('x', { n: 11 });
    e.resumeLiveUpdates();
    await new Promise((r) => setTimeout(r, 30));
    expect(nOf(e, 'x')).toBe(11);
  });

  it('applies every held update when one throws, then throws the first error', () => {
    const e = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }], rows: [{ a: 'x' }], getRowId: (r) => r.a as string, strictRowKeys: true } as never);
    e.pauseLiveUpdates();
    e.applyTransaction({ add: [{ a: 'x' }], live: true });
    e.applyTransaction({ add: [{ a: 'z' }], live: true });
    expect(() => e.resumeLiveUpdates()).toThrow();
    expect(e.getRowById('z')).toBeDefined();
    expect(e.getLiveUpdates()).toEqual({ paused: false, held: 0 });
  });

  it('holds queued transactions, counts them, and applies them in order on resume', async () => {
    const e = make();
    e.pauseLiveUpdates();
    expect(e.getLiveUpdates().paused).toBe(true);
    const first = e.queueTransaction({ update: [{ a: 'x', n: 10 }] });
    const second = e.queueTransaction({ update: [{ a: 'x', n: 20 }] });
    await new Promise((r) => setTimeout(r, 30));
    expect(nOf(e, 'x')).toBe(1);
    expect(e.getLiveUpdates().held).toBe(2);
    expect(e.resumeLiveUpdates()).toBe(2);
    const [r1, r2] = await Promise.all([first, second]);
    expect(r1.updated).toHaveLength(1);
    expect(r2.updated).toHaveLength(1);
    expect(nOf(e, 'x')).toBe(20);
    expect(e.getLiveUpdates()).toEqual({ paused: false, held: 0 });
  });

  it('rejects a held transaction that fails, without stopping the others', async () => {
    const e = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }], rows: [{ a: 'x' }], getRowId: (r) => r.a as string, strictRowKeys: true } as never);
    e.pauseLiveUpdates();
    const bad = e.queueTransaction({ add: [{ a: 'x' }] });
    const good = e.queueTransaction({ add: [{ a: 'z' }] });
    e.resumeLiveUpdates();
    await expect(bad).rejects.toThrow();
    await expect(good).resolves.toBeDefined();
    expect(e.getRowById('z')).toBeDefined();
  });

  it('holds applyTransaction only when it is marked live, and applyExternalUpdate always', () => {
    const e = make();
    e.pauseLiveUpdates();
    e.applyTransaction({ update: [{ a: 'x', n: 5 }] });
    expect(nOf(e, 'x')).toBe(5);
    const res = e.applyTransaction({ update: [{ a: 'y', n: 7 }], live: true });
    expect(res.updated).toEqual([]);
    expect(e.applyExternalUpdate('x', { n: 6 })).toBe(true);
    expect(e.applyExternalUpdate('nope', { n: 6 })).toBe(false);
    expect(nOf(e, 'y')).toBe(2);
    expect(nOf(e, 'x')).toBe(5);
    expect(e.getLiveUpdates().held).toBe(2);
    e.resumeLiveUpdates();
    expect(nOf(e, 'y')).toBe(7);
    expect(nOf(e, 'x')).toBe(6);
  });

  it('lets the user edit while paused, and a later held update wins on resume', () => {
    const e = make();
    e.pauseLiveUpdates();
    e.updateCell('x', 'n', 99);
    e.applyTransaction({ update: [{ a: 'x', n: 3 }], live: true });
    expect(nOf(e, 'x')).toBe(99);
    e.resumeLiveUpdates();
    expect(nOf(e, 'x')).toBe(3);
  });

  it('applies the held updates as one notification', () => {
    const e = make();
    e.pauseLiveUpdates();
    for (let i = 0; i < 5; i++) e.applyTransaction({ update: [{ a: 'x', n: i }], live: true });
    const seen = vi.fn();
    e.subscribe(seen);
    e.resumeLiveUpdates();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(nOf(e, 'x')).toBe(4);
  });

  it('does nothing when paused twice or resumed while not paused', () => {
    const e = make();
    expect(e.resumeLiveUpdates()).toBe(0);
    e.pauseLiveUpdates();
    e.applyExternalUpdate('x', { n: 4 });
    e.pauseLiveUpdates();
    expect(e.getLiveUpdates()).toEqual({ paused: true, held: 1 });
    expect(e.resumeLiveUpdates()).toBe(1);
    expect(e.resumeLiveUpdates()).toBe(0);
  });
});
