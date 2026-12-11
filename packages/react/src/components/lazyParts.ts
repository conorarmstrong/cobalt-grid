import { createLazyPart, preload as preloadCore } from '@cobalt-grid/core';

// The parts of the React grid that load when first used

export const menusPart = createLazyPart('menus', () => import('./grid/Menus.js'));
export const chartPart = createLazyPart('chart', () => import('./IntegratedChart.js'));
export const searchPart = createLazyPart('search', () => import('./grid/SearchSelectEditor.js'));
export const findPart = createLazyPart('find', () => import('./grid/FindBar.js'));
export const touchPart = createLazyPart('touch', () => import('./grid/touchInput.js'));
export const contentPart = createLazyPart('content', () => import('./grid/CellContent.js'));
export const footerPart = createLazyPart('footer', () => import('./grid/ColumnFooterRow.js'));
export const inferPart = createLazyPart('infer', () => import('./grid/inferTypes.js'));
export const expressionPart = createLazyPart('expression', () => import('./grid/calculatedColumns.js'));

export type GridPart = 'formulas' | 'export' | 'menus' | 'chart' | 'search' | 'find' | 'touch' | 'expression' | 'content' | 'footer' | 'infer';

const loaders: Record<GridPart, () => Promise<unknown>> = {
  formulas: () => preloadCore('formulas'),
  export: () => preloadCore('export'),
  menus: () => menusPart.preload(),
  chart: () => chartPart.preload(),
  search: () => searchPart.preload(),
  find: () => findPart.preload(),
  touch: () => touchPart.preload(),
  expression: () => expressionPart.preload(),
  content: () => contentPart.preload(),
  footer: () => footerPart.preload(),
  infer: () => inferPart.preload(),
};

/**
 * Loads parts of the grid before they are needed, so the user never waits for them. With no names
 * it loads them all. The promise rejects when a part cannot be loaded.
 */
export async function preload(...parts: GridPart[]): Promise<void> {
  const names = parts.length > 0 ? parts : (Object.keys(loaders) as GridPart[]);
  await Promise.all(names.map((name) => loaders[name]()));
}
