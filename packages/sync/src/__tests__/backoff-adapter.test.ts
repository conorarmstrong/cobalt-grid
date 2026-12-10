import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { Backoff } from '../backoff.js';
import { EngineAdapter } from '../engine-adapter.js';

describe('Backoff', () => {
  it('waits 1 second, then doubles up to 30 seconds', () => {
    const b = new Backoff({ random: () => 0.5 });
    const waits = Array.from({ length: 8 }, () => b.failure());
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it('varies each wait by at most 20 percent either way', () => {
    expect(new Backoff({ random: () => 0 }).failure()).toBeCloseTo(800);
    expect(new Backoff({ random: () => 0.999999 }).failure()).toBeCloseTo(1200, 0);
    const high = new Backoff({ random: () => 0.999999 });
    for (let i = 0; i < 10; i++) high.failure();
    expect(high.failure()).toBeLessThanOrEqual(36000);
  });

  it('starts again at 1 second after a success', () => {
    const b = new Backoff({ random: () => 0.5 });
    b.failure();
    b.failure();
    b.success();
    expect(b.failure()).toBe(1000);
  });

  it('never waits less than Retry-After, for that wait only', () => {
    const b = new Backoff({ random: () => 0.5 });
    expect(b.failure(10)).toBe(10_000);
    expect(b.failure()).toBe(2000);
  });
});

function makeEngine(ids: string[]) {
  const engine = new GridEngine({
    columns: [{ key: 'name', title: 'Name' }],
    rows: ids.map((id) => ({ id, data: { id, name: id.toUpperCase() }, kind: 'data' as const })),
  });
  const adapter = new EngineAdapter(engine);
  return { engine, adapter, keys: () => adapter.keys() };
}

describe('EngineAdapter', () => {
  it('inserts after a key, first, or last', () => {
    const { adapter, keys } = makeEngine(['a', 'b', 'c']);
    adapter.insert('x', { name: 'x' }, 'a');
    expect(keys()).toEqual(['a', 'x', 'b', 'c']);
    adapter.insert('y', { name: 'y' }, null);
    expect(keys()).toEqual(['y', 'a', 'x', 'b', 'c']);
    adapter.insert('z', { name: 'z' }, undefined);
    expect(keys()).toEqual(['y', 'a', 'x', 'b', 'c', 'z']);
    adapter.insert('w', { name: 'w' }, 'unknown');
    expect(keys().at(-1)).toBe('w');
  });

  it('patches only the fields it is given', () => {
    const { engine, adapter } = makeEngine(['a']);
    adapter.patch('a', { extra: 1 });
    expect(engine.getRowById('a')!.data).toEqual({ id: 'a', name: 'A', extra: 1 });
  });

  it('gives a row a new id at the same place and updates the id field', () => {
    const { engine, adapter, keys } = makeEngine(['a', 'b', 'c']);
    expect(adapter.replaceKey('b', 'real', 'id')).toBe(true);
    expect(keys()).toEqual(['a', 'real', 'c']);
    expect(engine.getRowById('real')!.data).toEqual({ id: 'real', name: 'B' });
    expect(adapter.replaceKey('missing', 'x', 'id')).toBe(false);
  });

  it('moves a row to sit straight after another, in every direction', () => {
    const cases: Array<[string, string | null, string[]]> = [
      ['a', 'c', ['b', 'c', 'a', 'd']],
      ['a', 'd', ['b', 'c', 'd', 'a']],
      ['d', 'a', ['a', 'd', 'b', 'c']],
      ['d', 'b', ['a', 'b', 'd', 'c']],
      ['c', 'b', ['a', 'b', 'c', 'd']],
      ['c', null, ['c', 'a', 'b', 'd']],
      ['a', null, ['a', 'b', 'c', 'd']],
      ['a', 'a', ['a', 'b', 'c', 'd']],
    ];
    for (const [key, after, want] of cases) {
      const { adapter, keys } = makeEngine(['a', 'b', 'c', 'd']);
      adapter.move(key, after);
      expect(keys(), `${key} after ${after}`).toEqual(want);
    }
  });

  it('reorders to a key list and keeps unnamed rows at the end', () => {
    const { adapter, keys } = makeEngine(['a', 'b', 'c', 'd']);
    adapter.reorder(['d', 'b', 'gone', 'a']);
    expect(keys()).toEqual(['d', 'b', 'a', 'c']);
  });

  it('removes a row and asks a server-side engine to refresh', () => {
    const { adapter, keys, engine } = makeEngine(['a', 'b']);
    adapter.remove('a');
    expect(keys()).toEqual(['b']);
    let n = 0;
    (engine as unknown as { refreshServerSide: () => void }).refreshServerSide = () => n++;
    adapter.invalidate();
    expect(n).toBe(1);
  });
});
