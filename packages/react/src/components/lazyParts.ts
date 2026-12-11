import { createLazyPart, preload as preloadCore } from '@cobalt-grid/core';

// The parts of the React grid that load when first used

export const menusPart = createLazyPart('menus', () => import('./grid/Menus.js'));
export const chartPart = createLazyPart('chart', () => import('./IntegratedChart.js'));
export const searchPart = createLazyPart('search', () => import('./grid/SearchSelectEditor.js'));
export const findPart = createLazyPart('find', () => import('./grid/FindBar.js'));
export const touchPart = createLazyPart('touch', () => import('./grid/touchInput.js'));
export const editorsPart = createLazyPart('editors', () => import('./grid/ExtraEditors.js'));

export type GridPart = 'formulas' | 'export' | 'menus' | 'chart' | 'search' | 'find' | 'touch' | 'editors' | 'filters' | 'filterBuilder' | 'pivotPanel' | 'formulaAssist' | 'sheetDialogs' | 'sidebar' | 'panels' | 'expression' | 'content' | 'footer' | 'infer' | 'columns' | 'rowDrag';
export const filtersPart = createLazyPart('filters', () => import('./grid/FiltersPanel.js'));
export const filterBuilderPart = createLazyPart('filterBuilder', () => import('./grid/FilterBuilder.js'));

export const pivotPanelPart = createLazyPart('pivotPanel', () => import('./PivotPanelView.js'));

export const sheetDialogsPart = createLazyPart('sheetDialogs', () => import('./grid/SheetDialogs.js'));
export const formulaAssistPart = createLazyPart('formulaAssist', () => import('./grid/FormulaAssist.js'));

export const panelsPart = createLazyPart('panels', () => import('./grid/panelsRuntime.js'));
export const sideBarPart = createLazyPart('sidebar', () => import('./grid/SideBar.js'));

export const contentPart = createLazyPart('content', () => import('./grid/CellContent.js'));
export const footerPart = createLazyPart('footer', () => import('./grid/ColumnFooterRow.js'));
export const inferPart = createLazyPart('infer', () => import('./grid/inferTypes.js'));
export const expressionPart = createLazyPart('expression', () => import('./grid/calculatedColumns.js'));

export const columnsPart = createLazyPart('columns', () => import('./grid/columnsPart.js'));

export const rowDragPart = createLazyPart('rowDrag', () => import('./grid/rowDragLogic.js'));


const loaders: Record<GridPart, () => Promise<unknown>> = {
  formulas: () => preloadCore('formulas'),
  export: () => preloadCore('export'),
  menus: () => menusPart.preload(),
  chart: () => chartPart.preload(),
  search: () => searchPart.preload(),
  find: () => findPart.preload(),
  touch: () => touchPart.preload(),
  editors: () => editorsPart.preload(),
  filters: () => filtersPart.preload(),
  filterBuilder: () => filterBuilderPart.preload(),
  pivotPanel: () => pivotPanelPart.preload(),
  formulaAssist: () => formulaAssistPart.preload(),
  sheetDialogs: () => sheetDialogsPart.preload(),
  sidebar: () => sideBarPart.preload(),
  panels: () => panelsPart.preload(),
  expression: () => expressionPart.preload(),
  content: () => contentPart.preload(),
  footer: () => footerPart.preload(),
  infer: () => inferPart.preload(),
  columns: () => columnsPart.preload(),
  rowDrag: () => rowDragPart.preload(),
};

/**
 * Loads parts of the grid before they are needed, so the user never waits for them. With no names
 * it loads them all. The promise rejects when a part cannot be loaded.
 */
export async function preload(...parts: GridPart[]): Promise<void> {
  const names = parts.length > 0 ? parts : (Object.keys(loaders) as GridPart[]);
  await Promise.all(names.map((name) => loaders[name]()));
}
