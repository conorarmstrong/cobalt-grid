# Benchmarks

Cobalt Grid has two benchmarks.

| Benchmark | Command | Measures |
| --- | --- | --- |
| Engine | `npm run bench` | Sorting, filtering, grouping, pivots, export and transactions in Node. No rendering. |
| Rendering | `npm run bench:render` | Frame times, first render and input latency in Chromium. See `bench/README.md`. |

## Regression guard

CI runs `npm run bench:compare`. It runs the engine benchmark three times and compares the result with `scripts/bench-baseline.json`. It exits with a non-zero code when a case is slower than its threshold.

```bash
npm run bench:compare                      # compare a fresh run with the baseline
npm run bench:compare -- --update          # write a new baseline from a fresh run
npm run bench:compare -- --attempts 5 --threshold 1.5
node scripts/benchmark.mjs --json > run.json
npm run bench:compare -- --current run.json
```

### How it copes with noisy runners

Shared CI machines vary in speed from run to run and from day to day. The guard does not compare milliseconds.

1. Every run includes a calibration case. It sorts 200,000 plain objects and does not touch the engine.
2. Each case is divided by the calibration time from the same run. This ratio mostly cancels the speed of the machine.
3. The guard compares the current ratio with the ratio stored in the baseline. A case fails when it is more than 2 times the baseline ratio.
4. Each case uses its best time from every run, and the whole benchmark runs three times. One slow moment cannot fail the build.
5. Cases that took under 2 ms in the baseline get a limit of 4 times, because timer and garbage collection jitter dominate them.

### Remaking the baseline

Do this when you change Node major version, add or rename a case, or see false alarms.

1. On GitHub, open Actions, pick Bench baseline, and choose Run workflow. It runs on a CI runner, which is what the guard compares against.
2. Wait for the job. Its last step compares a fresh run with the new file. Ratios far from 1 mean a noisy runner, so run it again.
3. Download the `bench-baseline` artifact and copy it to `scripts/bench-baseline.json`.
4. Run `npm run bench:compare` and `npx vitest run scripts/bench-compare.test.ts`, then commit the file.

To make one locally, check `uptime` first and wait for a low load average. Then run `npm run bench:baseline`. It writes the best of 5 full runs. A local file is only a stopgap for a CI runner.

### Limits

- A threshold of 2 catches large regressions only. A 30 percent slowdown passes.
- The calibration case measures plain JavaScript. A change that only hurts memory use or one code path in the engine is still caught, but a change in the JavaScript runtime that speeds up or slows down only one kind of work can move ratios.
- A failure on a noisy runner can be a false alarm. Re-run the job before investigating.
- The baseline is only as good as the machine that made it. Regenerate it with `--update` on a quiet machine, and again when you change Node major version or add a case. A case missing from the baseline is reported and not failed. A case in the baseline that is missing from the run fails, so renaming a case needs a new baseline. A case that now runs in under 1 ms is never failed, because timer noise dominates it.
- The one million row cases run only a few times, so they are the noisiest.
