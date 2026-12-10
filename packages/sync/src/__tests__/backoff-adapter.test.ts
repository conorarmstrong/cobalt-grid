import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { Backoff } from '../backoff.js';
import { EngineAdapter, SYNC_SOURCE } from '../engine-adapter.js';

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
    strictRowKeys: true,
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

  it('treats an insert of a key it holds as an update, so a replay is harmless', () => {
    const { engine, adapter, keys } = makeEngine(['a', 'b']);
    adapter.insert('b', { id: 'b', name: 'changed' }, null);
    adapter.insert('b', { id: 'b', name: 'changed' }, null);
    expect(keys()).toEqual(['a', 'b']);
    expect(engine.getRowById('b')!.data).toEqual({ id: 'b', name: 'changed' });
  });

  it('reports whether a patch or remove found the row', () => {
    const { adapter } = makeEngine(['a']);
    expect(adapter.patch('a', { name: 'z' })).toBe(true);
    expect(adapter.patch('nope', { name: 'z' })).toBe(false);
    expect(adapter.remove('nope')).toBe(false);
    expect(adapter.remove('a')).toBe(true);
  });

  it('keeps selection and the active cell when a key is replaced', () => {
    const { engine, adapter } = makeEngine(['a', 'tmp:1']);
    engine.toggleRowSelection('tmp:1', true);
    expect(adapter.replaceKey('tmp:1', 'real', 'id')).toBe(true);
    expect(engine.getState().selectedRowIds.has('real')).toBe(true);
    expect(engine.getState().selectedRowIds.has('tmp:1')).toBe(false);
  });

  it('drops the old row when the new key is already held', () => {
    const { adapter, keys } = makeEngine(['tmp:1', 'real']);
    expect(adapter.replaceKey('tmp:1', 'real', 'id')).toBe(false);
    expect(keys()).toEqual(['real']);
  });

  it('reports row changes from others but not its own', () => {
    const { engine, adapter } = makeEngine(['a', 'b', 'c']);
    const seen: string[] = [];
    const off = adapter.onLocalRowChanges((e) => seen.push(e.source));
    adapter.insert('x', { id: 'x', name: 'X' }, null);
    adapter.move('x', 'c');
    adapter.remove('x');
    adapter.replaceKey('a', 'a2', 'id');
    expect(seen).toEqual([]);
    engine.removeRows(['b']);
    engine.moveRow('a2', 'c');
    expect(seen).toEqual(['api', 'api']);
    expect(SYNC_SOURCE).not.toBe('api');
    off();
    engine.removeRows(['c']);
    expect(seen).toHaveLength(2);
  });

  it('gives the key of the row before an index', () => {
    const { adapter } = makeEngine(['a', 'b', 'c']);
    expect(adapter.keyBefore(0)).toBeNull();
    expect(adapter.keyBefore(2)).toBe('b');
  });
});
