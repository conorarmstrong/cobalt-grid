import { defineConfig } from 'vitest/config';
import root from '../../vitest.config';

// Runs only the edit commit benchmark, in jsdom, with the parts the grids need loaded first.
export default defineConfig({
  ...root,
  test: {
    ...root.test,
    include: ['bench/edit-commit/*.bench.tsx'],
    setupFiles: ['./bench/edit-commit/setup.ts'],
    testTimeout: 300_000,
  },
});
