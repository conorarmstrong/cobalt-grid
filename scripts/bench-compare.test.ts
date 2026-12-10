import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const script = path.resolve(__dirname, 'bench-compare.mjs');
const benchmark = path.resolve(__dirname, 'benchmark.mjs');
const CAL = 'Calibration: sort 200,000 objects';

const run = (cases: Record<string, number>) => ({
  schema: 1,
  calibration: CAL,
  node: 'v0',
  cpu: 'test',
  generated: 'now',
  note: '',
  cases: Object.entries(cases).map(([label, min]) => ({ label, min })),
});

function compare(baseline: object, current: object, extra: string[] = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'bench-compare-'));
  const b = path.join(dir, 'base.json');
  const c = path.join(dir, 'cur.json');
  writeFileSync(b, JSON.stringify(baseline));
  writeFileSync(c, JSON.stringify(current));
  return spawnSync(process.execPath, [script, '--baseline', b, '--current', c, ...extra], { encoding: 'utf8' });
}

describe('bench-compare', () => {
  const base = run({ [CAL]: 20, Sort: 10, Filter: 30 });

  it('passes when ratios match, even on a machine twice as slow', () => {
    const r = compare(base, run({ [CAL]: 40, Sort: 20, Filter: 60 }));
    expect(r.status).toBe(0);
  });

  it('fails when a case is slower than the threshold relative to calibration', () => {
    const r = compare(base, run({ [CAL]: 20, Sort: 50, Filter: 30 }));
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('SLOWER');
  });

  it('fails when a baseline case is missing from the run, so a rename cannot disable the guard', () => {
    const r = compare(base, run({ [CAL]: 20, Sort: 10 }));
    expect(r.status).toBe(1);
  });

  it('does not fail a case that runs in microseconds, which is timer noise', () => {
    const tiny = run({ [CAL]: 20, Resize: 0.003 });
    const r = compare(tiny, run({ [CAL]: 20, Resize: 0.5 }));
    expect(r.status).toBe(0);
  });

  it('rejects a threshold that is not a number instead of passing everything', () => {
    const r = compare(base, run({ [CAL]: 20, Sort: 500, Filter: 30 }), ['--threshold', 'abc']);
    expect(r.status).toBe(2);
  });
});

describe('benchmark.mjs table output', () => {
  it('keeps the calibration case out of the Markdown table', { timeout: 300_000 }, () => {
    const r = spawnSync(process.execPath, [benchmark, '--md'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('Calibration');
  });
});
