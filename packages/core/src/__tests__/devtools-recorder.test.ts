import { describe, expect, it } from 'vitest';
import { GridEngine } from '../index';
import { startRecorder } from '../internal/devtools-recorder';

const make = () => new GridEngine<Record<string, unknown>>({ columns: [{ key: 'a', title: 'A' }], rows: [{ id: 1, a: 1 }] });
const count = (r: ReturnType<typeof startRecorder>) => r.getSnapshot().stats.recomputes.all;

describe('devtools recorder restore', () => {
  it('stopping the inner recorder leaves the outer one counting', () => {
    const engine = make();
    const inner = startRecorder(engine);
    const outer = startRecorder(engine);
    inner.stop();
    engine.recompute(true);
    expect(count(outer)).toBeGreaterThan(0);
    const seen = count(inner);
    engine.recompute(true);
    expect(count(inner)).toBe(seen);
    outer.stop();
    expect(Object.prototype.hasOwnProperty.call(engine, 'recompute')).toBe(false);
  });

  it('gives back a recompute the engine had of its own', () => {
    const engine = make();
    const own = engine.recompute.bind(engine) as typeof engine.recompute;
    (engine as { recompute: unknown }).recompute = own;
    const r = startRecorder(engine);
    r.stop();
    expect(engine.recompute).toBe(own);
  });
});
