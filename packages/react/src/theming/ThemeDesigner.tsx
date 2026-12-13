import React, { Suspense, lazy } from 'react';
import type { CobaltGridColumn } from '../components/CobaltGrid.js';
import type { CobaltTheme, CreateThemeOptions } from './createTheme.js';

// The designer is a separate file that loads the first time one is drawn
const View = lazy(() => import('./ThemeDesignerView.js'));

export interface ThemeDesignerProps {
  /** The theme to start from. Read once, when the designer is drawn. Default is obsidian. */
  initial?: CreateThemeOptions;
  /** Rows of the preview grid. Default is a sample table. */
  rows?: Record<string, unknown>[];
  /** Columns of the preview grid. Default is a sample set. Use with your own `rows`. */
  columns?: CobaltGridColumn<never>[];
  /** Height of the preview grid in pixels. Default 380. */
  height?: number;
  /** Called with the theme and the changed grid props whenever either changes. Also once when first drawn. */
  onChange?: (theme: CobaltTheme, gridProps: Record<string, boolean>) => void;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * A visual designer for themes and grids: a live preview grid, an editor for every theme token with colour pickers
 * and number inputs, contrast checks, toggles for common grid options, and export as CSS, `createTheme` code,
 * DTCG tokens or Tokens Studio tokens. It also imports token files. Import it from `@cobalt-grid/react/designer`,
 * which the main entry does not load. The designer's own code loads when the first one is drawn.
 */
export function ThemeDesigner(props: ThemeDesignerProps): React.ReactElement {
  return (
    <Suspense fallback={<div role="status" style={{ padding: 12 }}>Loading the designer</div>}>
      <View {...props} />
    </Suspense>
  );
}
