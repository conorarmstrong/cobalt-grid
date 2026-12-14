import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  // Relative base so the build works from any path, including GitHub Pages
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@cobalt-grid/core/legacy-excel': path.resolve(__dirname, '../../packages/core/src/legacy-excel.ts'),
      '@cobalt-grid/core/internal/charts': path.resolve(__dirname, '../../packages/core/src/internal/charts.ts'),
      '@cobalt-grid/core/internal/pivot-panel': path.resolve(__dirname, '../../packages/core/src/internal/pivot-panel.ts'),
      '@cobalt-grid/core/internal/side-bar': path.resolve(__dirname, '../../packages/core/src/internal/side-bar.ts'),
      '@cobalt-grid/core/internal/import-file': path.resolve(__dirname, '../../packages/core/src/internal/import-file.ts'),
      '@cobalt-grid/core/internal/lazy': path.resolve(__dirname, '../../packages/core/src/internal/lazy.ts'),
      '@cobalt-grid/core/internal/filter-compound': path.resolve(__dirname, '../../packages/core/src/internal/filter-compound.ts'),
      '@cobalt-grid/core/internal/filter-expression': path.resolve(__dirname, '../../packages/core/src/internal/filter-expression.ts'),
      '@cobalt-grid/core/internal/formula-edit': path.resolve(__dirname, '../../packages/core/src/internal/formula-edit.ts'),
      '@cobalt-grid/core/internal/column-rules': path.resolve(__dirname, '../../packages/core/src/internal/column-rules.ts'),
      '@cobalt-grid/core/internal': path.resolve(__dirname, '../../packages/core/src/internal.ts'),
      '@cobalt-grid/core/link': path.resolve(__dirname, '../../packages/core/src/grid-link.ts'),
      '@cobalt-grid/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      '@cobalt-grid/dom/header-features': path.resolve(__dirname, '../../packages/dom/src/header-features.ts'),
      '@cobalt-grid/dom/header-model': path.resolve(__dirname, '../../packages/dom/src/model/header-model.ts'),
      '@cobalt-grid/dom/header-features-model': path.resolve(__dirname, '../../packages/dom/src/header-features-model.ts'),
      '@cobalt-grid/dom/header-static': path.resolve(__dirname, '../../packages/dom/src/header-static.ts'),
      '@cobalt-grid/dom/body-css': path.resolve(__dirname, '../../packages/dom/src/body-css.ts'),
      '@cobalt-grid/dom/feature-css': path.resolve(__dirname, '../../packages/dom/src/feature-css.ts'),
      '@cobalt-grid/dom/late': path.resolve(__dirname, '../../packages/dom/src/late.ts'),
      '@cobalt-grid/dom/late-all': path.resolve(__dirname, '../../packages/dom/src/late-all.ts'),
      '@cobalt-grid/dom/view-modes': path.resolve(__dirname, '../../packages/dom/src/view-modes.ts'),
      '@cobalt-grid/dom/view': path.resolve(__dirname, '../../packages/dom/src/view.ts'),
      '@cobalt-grid/dom/models': path.resolve(__dirname, '../../packages/dom/src/models.ts'),
      '@cobalt-grid/dom/body-models': path.resolve(__dirname, '../../packages/dom/src/body-models.ts'),
      '@cobalt-grid/dom/row-features': path.resolve(__dirname, '../../packages/dom/src/features/rows.ts'),
      '@cobalt-grid/dom/gestures': path.resolve(__dirname, '../../packages/dom/src/gestures/index.ts'),
      '@cobalt-grid/dom/row-extras': path.resolve(__dirname, '../../packages/dom/src/row-extras/index.ts'),
      '@cobalt-grid/dom/column-drag-actions': path.resolve(__dirname, '../../packages/dom/src/gestures/column-drag-actions.ts'),
      '@cobalt-grid/dom/touch': path.resolve(__dirname, '../../packages/dom/src/gestures/touch.ts'),
      '@cobalt-grid/dom/selection-marks': path.resolve(__dirname, '../../packages/dom/src/features/selection-marks.ts'),
      '@cobalt-grid/dom/selection-tools': path.resolve(__dirname, '../../packages/dom/src/selection-tools.ts'),
      '@cobalt-grid/dom/theme': path.resolve(__dirname, '../../packages/dom/src/theme/index.ts'),
      '@cobalt-grid/dom/internal': path.resolve(__dirname, '../../packages/dom/src/internal.ts'),
      '@cobalt-grid/dom/header-css': path.resolve(__dirname, '../../packages/dom/src/header-css.ts'),
      '@cobalt-grid/dom/header': path.resolve(__dirname, '../../packages/dom/src/header.ts'),
      '@cobalt-grid/dom/select-summary': path.resolve(__dirname, '../../packages/dom/src/select-summary.ts'),
      '@cobalt-grid/dom/pinned-areas': path.resolve(__dirname, '../../packages/dom/src/pinned-areas.ts'),
      '@cobalt-grid/dom/find-controller': path.resolve(__dirname, '../../packages/dom/src/find-controller.ts'),
      '@cobalt-grid/dom/layout-zones': path.resolve(__dirname, '../../packages/dom/src/layout-zones.ts'),
      '@cobalt-grid/dom/editors/boolean': path.resolve(__dirname, '../../packages/dom/src/editors/boolean.ts'),
      '@cobalt-grid/dom/editors': path.resolve(__dirname, '../../packages/dom/src/editors/index.ts'),
      '@cobalt-grid/dom/layout': path.resolve(__dirname, '../../packages/dom/src/layout.ts'),
      '@cobalt-grid/dom/classes': path.resolve(__dirname, '../../packages/dom/src/classes.ts'),
      '@cobalt-grid/dom': path.resolve(__dirname, '../../packages/dom/src/index.ts'),
      '@cobalt-grid/react/styles.css': path.resolve(
        __dirname,
        '../../packages/react/src/styles/cobalt-grid.css'
      ),
      '@cobalt-grid/react/theme': path.resolve(__dirname, '../../packages/react/src/theme.ts'),
      '@cobalt-grid/react/designer': path.resolve(__dirname, '../../packages/react/src/designer.ts'),
      '@cobalt-grid/react': path.resolve(__dirname, '../../packages/react/src/index.ts'),
      '@cobalt-grid/web-components': path.resolve(
        __dirname,
        '../../packages/web-components/src/index.ts'
      ),
    },
  },
});
