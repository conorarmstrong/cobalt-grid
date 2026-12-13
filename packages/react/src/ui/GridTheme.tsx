import React from 'react';
import { themeClassFor, type CobaltGridThemeSetting } from '../components/autoTheme.js';

export interface GridThemeProps {
  /** A theme name, an auto pair, or `'auto'`. Default `'obsidian'`. */
  theme?: CobaltGridThemeSetting;
  dir?: 'ltr' | 'rtl';
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
}

/**
 * Carries a grid theme's colours, fonts and sizes to what is inside, so `Menu`, `Tree` and your own markup that uses
 * the grid's `--cg-` variables look like the grid. It also gives a submenu a themed place to open.
 */
export function GridTheme({ theme = 'obsidian', dir, className, style, children }: GridThemeProps) {
  return (
    <div className={`cg-vars cg-portal ${themeClassFor(theme)}${className ? ` ${className}` : ''}`} dir={dir} style={style}>
      {children}
    </div>
  );
}
