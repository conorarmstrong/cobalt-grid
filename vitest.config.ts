import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  // Compiles the .svelte files of @cobalt-grid/svelte. Nothing else uses it.
  plugins: [svelte({ hot: false })],
  resolve: {
    // Svelte and Solid resolve their browser builds under jsdom
    conditions: ['browser'],
    alias: {
      '@cobalt-grid/react/styles.css': path.resolve(__dirname, 'packages/react/src/styles/cobalt-grid.css'),
      '@cobalt-grid/core/legacy-excel': path.resolve(__dirname, 'packages/core/src/legacy-excel.ts'),
      '@cobalt-grid/core/internal/import-file': path.resolve(__dirname, 'packages/core/src/internal/import-file.ts'),
      '@cobalt-grid/core/internal/lazy': path.resolve(__dirname, 'packages/core/src/internal/lazy.ts'),
      '@cobalt-grid/core/internal/filter-compound': path.resolve(__dirname, 'packages/core/src/internal/filter-compound.ts'),
      '@cobalt-grid/core/internal/filter-expression': path.resolve(__dirname, 'packages/core/src/internal/filter-expression.ts'),
      '@cobalt-grid/core/internal/formula-edit': path.resolve(__dirname, 'packages/core/src/internal/formula-edit.ts'),
      '@cobalt-grid/core/internal': path.resolve(__dirname, 'packages/core/src/internal.ts'),
      '@cobalt-grid/core/link': path.resolve(__dirname, 'packages/core/src/grid-link.ts'),
      '@cobalt-grid/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@cobalt-grid/dom/header-features': path.resolve(__dirname, 'packages/dom/src/header-features.ts'),
      '@cobalt-grid/dom/header-model': path.resolve(__dirname, 'packages/dom/src/model/header-model.ts'),
      '@cobalt-grid/dom/header-features-model': path.resolve(__dirname, 'packages/dom/src/header-features-model.ts'),
      '@cobalt-grid/dom/header-static': path.resolve(__dirname, 'packages/dom/src/header-static.ts'),
      '@cobalt-grid/dom/late': path.resolve(__dirname, 'packages/dom/src/late.ts'),
      '@cobalt-grid/dom/late-all': path.resolve(__dirname, 'packages/dom/src/late-all.ts'),
      '@cobalt-grid/dom/view': path.resolve(__dirname, 'packages/dom/src/view.ts'),
      '@cobalt-grid/dom/models': path.resolve(__dirname, 'packages/dom/src/models.ts'),
      '@cobalt-grid/dom/body-models': path.resolve(__dirname, 'packages/dom/src/body-models.ts'),
      '@cobalt-grid/dom/row-features': path.resolve(__dirname, 'packages/dom/src/features/rows.ts'),
      '@cobalt-grid/dom/gestures': path.resolve(__dirname, 'packages/dom/src/gestures/index.ts'),
      '@cobalt-grid/dom/touch': path.resolve(__dirname, 'packages/dom/src/gestures/touch.ts'),
      '@cobalt-grid/dom/selection-marks': path.resolve(__dirname, 'packages/dom/src/features/selection-marks.ts'),
      '@cobalt-grid/dom/internal': path.resolve(__dirname, 'packages/dom/src/internal.ts'),
      '@cobalt-grid/dom/body-css': path.resolve(__dirname, 'packages/dom/src/body-css.ts'),
      '@cobalt-grid/dom/feature-css': path.resolve(__dirname, 'packages/dom/src/feature-css.ts'),
      '@cobalt-grid/dom/header-css': path.resolve(__dirname, 'packages/dom/src/header-css.ts'),
      '@cobalt-grid/dom/header': path.resolve(__dirname, 'packages/dom/src/header.ts'),
      '@cobalt-grid/dom/select-summary': path.resolve(__dirname, 'packages/dom/src/select-summary.ts'),
      '@cobalt-grid/dom/layout-zones': path.resolve(__dirname, 'packages/dom/src/layout-zones.ts'),
      '@cobalt-grid/dom/editors': path.resolve(__dirname, 'packages/dom/src/editors/index.ts'),
      '@cobalt-grid/dom/layout': path.resolve(__dirname, 'packages/dom/src/layout.ts'),
      '@cobalt-grid/dom/classes': path.resolve(__dirname, 'packages/dom/src/classes.ts'),
      '@cobalt-grid/dom': path.resolve(__dirname, 'packages/dom/src/index.ts'),
      '@cobalt-grid/react/parts': path.resolve(__dirname, 'packages/react/src/parts.ts'),
      '@cobalt-grid/react/devtools': path.resolve(__dirname, 'packages/react/src/devtools.ts'),
      '@cobalt-grid/react/theme': path.resolve(__dirname, 'packages/react/src/theme.ts'),
      '@cobalt-grid/react/designer': path.resolve(__dirname, 'packages/react/src/designer.ts'),
      '@cobalt-grid/react': path.resolve(__dirname, 'packages/react/src/index.ts'),
      '@cobalt-grid/web-components': path.resolve(__dirname, 'packages/web-components/src/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['packages/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**', 'e2e/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['packages/core/src/**/*.ts'],
      exclude: ['packages/core/src/**/*.test.ts', 'packages/core/src/**/__tests__/**'],
      // Floor set a few points under the measured 97 / 90 / 99 / 97.
      thresholds: {
        statements: 94,
        branches: 86,
        functions: 95,
        lines: 94,
      },
    },
  },
});
