import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const pkg = (p: string) => path.resolve(__dirname, '../../packages', p);

// The same aliases as apps/demos, so the spike measures the grid from source.
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      '@cobalt-grid/core/internal/charts': pkg('core/src/internal/charts.ts'),
      '@cobalt-grid/core/internal/pivot-panel': pkg('core/src/internal/pivot-panel.ts'),
      '@cobalt-grid/core/internal/import-file': pkg('core/src/internal/import-file.ts'),
      '@cobalt-grid/core/internal/lazy': pkg('core/src/internal/lazy.ts'),
      '@cobalt-grid/core/internal/filter-compound': pkg('core/src/internal/filter-compound.ts'),
      '@cobalt-grid/core/internal/filter-expression': pkg('core/src/internal/filter-expression.ts'),
      '@cobalt-grid/core/internal/formula-edit': pkg('core/src/internal/formula-edit.ts'),
      '@cobalt-grid/core/internal': pkg('core/src/internal.ts'),
      '@cobalt-grid/core/legacy-excel': pkg('core/src/legacy-excel.ts'),
      '@cobalt-grid/core/link': pkg('core/src/grid-link.ts'),
      '@cobalt-grid/core': pkg('core/src/index.ts'),
      '@cobalt-grid/dom/header-features': pkg('dom/src/header-features.ts'),
      '@cobalt-grid/dom/header-model': pkg('dom/src/model/header-model.ts'),
      '@cobalt-grid/dom/header-features-model': pkg('dom/src/header-features-model.ts'),
      '@cobalt-grid/dom/header-static': pkg('dom/src/header-static.ts'),
      '@cobalt-grid/dom/late-all': pkg('dom/src/late-all.ts'),
      '@cobalt-grid/dom/late': pkg('dom/src/late.ts'),
      '@cobalt-grid/dom/pinned-areas': pkg('dom/src/pinned-areas.ts'),
      '@cobalt-grid/dom/find-controller': pkg('dom/src/find-controller.ts'),
      '@cobalt-grid/dom/layout-zones': pkg('dom/src/layout-zones.ts'),
      '@cobalt-grid/dom/body-css': pkg('dom/src/body-css.ts'),
      '@cobalt-grid/dom/feature-css': pkg('dom/src/feature-css.ts'),
      '@cobalt-grid/dom/editors/boolean': pkg('dom/src/editors/boolean.ts'),
      '@cobalt-grid/dom/editors': pkg('dom/src/editors/index.ts'),
      '@cobalt-grid/dom/view': pkg('dom/src/view.ts'),
      '@cobalt-grid/dom/models': pkg('dom/src/models.ts'),
      '@cobalt-grid/dom/body-models': pkg('dom/src/body-models.ts'),
      '@cobalt-grid/dom/row-features': pkg('dom/src/features/rows.ts'),
      '@cobalt-grid/dom/gestures': pkg('dom/src/gestures/index.ts'),
      '@cobalt-grid/dom/row-extras': pkg('dom/src/row-extras/index.ts'),
      '@cobalt-grid/dom/column-drag-actions': pkg('dom/src/gestures/column-drag-actions.ts'),
      '@cobalt-grid/dom/selection-marks': pkg('dom/src/features/selection-marks.ts'),
      '@cobalt-grid/dom/selection-tools': pkg('dom/src/selection-tools.ts'),
      '@cobalt-grid/dom/theme': pkg('dom/src/theme/index.ts'),
      '@cobalt-grid/dom/internal': pkg('dom/src/internal.ts'),
      '@cobalt-grid/dom/header-css': pkg('dom/src/header-css.ts'),
      '@cobalt-grid/dom/header': pkg('dom/src/header.ts'),
      '@cobalt-grid/dom/select-summary': pkg('dom/src/select-summary.ts'),
      '@cobalt-grid/dom/layout': pkg('dom/src/layout.ts'),
      '@cobalt-grid/dom/classes': pkg('dom/src/classes.ts'),
      '@cobalt-grid/dom': pkg('dom/src/index.ts'),
      '@cobalt-grid/react/styles.css': pkg('react/src/styles/cobalt-grid.css'),
      '@cobalt-grid/react/theme': pkg('react/src/theme.ts'),
      '@cobalt-grid/react': pkg('react/src/index.ts'),
    },
  },
});
