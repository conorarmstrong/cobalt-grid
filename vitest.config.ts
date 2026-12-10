import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@cobalt-grid/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@cobalt-grid/react': path.resolve(__dirname, 'packages/react/src/index.ts'),
      '@cobalt-grid/web-components': path.resolve(__dirname, 'packages/web-components/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['packages/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
    },
  },
});
