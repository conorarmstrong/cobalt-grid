import { preload as preloadCore } from '@cobalt-grid/core';
import { cellFormatsPart, createLazyPart } from '@cobalt-grid/core/internal';
import { withLocaleText } from './grid/localeParts.js';
import { PARTS } from './partRegistry.js';

// The parts of the React grid that load when first used

export const menusPart = createLazyPart('menus', withLocaleText(() => import('./grid/Menus.js')));
export const chartPart = createLazyPart('chart', withLocaleText(() => import('./grid/chartPart.js')));
export const searchPart = createLazyPart('search', withLocaleText(() => import('./grid/SearchSelectEditor.js')));
export const findPart = createLazyPart('find', withLocaleText(() => import('./grid/FindBar.js')));
export const touchPart = createLazyPart('touch', withLocaleText(() => import('./grid/touchInput.js')));
/** The voice button, the plain-language filter box and dictation into a cell editor. Loads when a grid sets `enableVoiceInput` or `naturalLanguageFilter`. */
export const aiPart = createLazyPart('ai', withLocaleText(() => import('./grid/aiPart.js')));
export const editorsPart = createLazyPart('editors', withLocaleText(() => import('./grid/ExtraEditors.js')));

export type GridPart = 'formulas' | 'export' | 'menus' | 'chart' | 'search' | 'find' | 'touch' | 'editors' | 'filters' | 'filterBuilder' | 'filterTools' | 'pivotPanel' | 'formulaAssist' | 'sheetDialogs' | 'sidebar' | 'panels' | 'expression' | 'content' | 'footer' | 'infer' | 'pipeline' | 'columns' | 'rowDrag' | 'viewModes' | 'propertyGrid';
export const filtersPart = createLazyPart('filters', withLocaleText(() => import('./grid/FiltersPanel.js')));
export const filterBuilderPart = createLazyPart('filterBuilder', withLocaleText(() => import('./grid/FilterBuilder.js')));
export const filterToolsPart = createLazyPart('filterTools', withLocaleText(() => import('./grid/filterTools.js')));

export const pivotPanelPart = createLazyPart('pivotPanel', withLocaleText(() => import('./PivotPanelView.js')));

export const sheetDialogsPart = createLazyPart('sheetDialogs', withLocaleText(() => import('./grid/SheetDialogs.js')));
export const formulaAssistPart = createLazyPart('formulaAssist', withLocaleText(() => import('./grid/FormulaAssist.js')));

export const panelsPart = createLazyPart('panels', withLocaleText(() => import('./grid/panelsRuntime.js')));
export const sideBarPart = createLazyPart('sidebar', withLocaleText(() => import('./grid/SideBar.js')));

export const contentPart = createLazyPart('content', withLocaleText(() => import('./grid/CellContent.js')));
export const footerPart = createLazyPart('footer', withLocaleText(() => import('./grid/ColumnFooterRow.js')));
export const inferPart = createLazyPart('infer', withLocaleText(() => import('./grid/inferTypes.js')));
export const expressionPart = createLazyPart('expression', withLocaleText(() => import('./grid/calculatedColumns.js')));

export const columnsPart = createLazyPart('columns', withLocaleText(() => import('./grid/columnsPart.js')));

/** The smart fill. Loads on idle, and when a fill handle or a fill key is used first. Not a `GridPart` name. */
export const fillPart = createLazyPart('fill', () => import('./grid/fillPart.js'));

/** The keyboard and pointer handling of the grid body. Loads when a grid mounts, and a key or press before then is replayed once it has. Not a `GridPart` name. */
export const inputPart = createLazyPart('input', () => import('./grid/inputHandlers.js'));

/** Range highlights, the copy outline, the paste preview, the bulk bar and the paste modes. Loads when a grid first uses one. Not a `GridPart` name. */
export const selectionToolsPart = createLazyPart('selectionTools', withLocaleText(() => import('./grid/selectionTools.js')));

/** Outline and name labels of other users. Loads when a grid is first given cursors. Not a `GridPart` name. */
export const remoteCursorsPart = createLazyPart('remoteCursors', () => import('./grid/remoteCursorMarks.js'));

/** The writing of export files. Loads on the first export, and with the `export` name. Not a `GridPart` name. */
export const exportRunPart = createLazyPart('exportRun', withLocaleText(() => import('./grid/exportRun.js')));

/** The reading of import files. Loads on the first import. Not a `GridPart` name. */
export const importRunPart = createLazyPart('importRun', withLocaleText(() => import('./grid/importRun.js')));

export const rowDragPart = createLazyPart('rowDrag', withLocaleText(() => import('./grid/rowDragLogic.js')));

export const propertyGridPart = createLazyPart('propertyGrid', withLocaleText(() => import('./PropertyGridView.js')));
export const viewModesPart = createLazyPart('viewModes', withLocaleText(() => import('./grid/viewModesPart.js')));

/** The Pause and Resume button for live updates. Loads when a grid sets `liveUpdatesControl`. Not a `GridPart` name. */
export const livePart = createLazyPart('live', withLocaleText(() => import('./grid/LiveUpdates.js')));

/** The formatting toolbar. Loads when a grid sets `enableCellFormatting`. Not a `GridPart` name. */
export const formatBarPart = createLazyPart('formatBar', withLocaleText(() => Promise.all([import('./grid/FormatBar.js'), cellFormatsPart.load()]).then(([m]) => m)));

/** The title bar, pop-ups, the menu on empty space and the one-direction wheel. Loads when a grid asks for one. Not a `GridPart` name. */
export const extrasPart = createLazyPart('extras', withLocaleText(() => import('./grid/extras.js')));

const loaders: Record<GridPart | 'fill' | 'input' | 'remoteCursors' | 'extras' | 'ai' | 'selectionTools' | 'importRun', () => Promise<unknown>> = {
  ai: () => aiPart.preload(),
  selectionTools: () => selectionToolsPart.preload(),
  importRun: () => importRunPart.preload(),
  extras: () => extrasPart.preload(),
  fill: () => fillPart.preload(),
  input: () => inputPart.preload(),
  remoteCursors: () => remoteCursorsPart.preload(),
  formulas: () => preloadCore('formulas'),
  export: () => Promise.all([preloadCore('export'), exportRunPart.preload()]),
  menus: () => menusPart.preload(),
  chart: () => chartPart.preload(),
  search: () => searchPart.preload(),
  find: () => findPart.preload(),
  touch: () => touchPart.preload(),
  editors: () => editorsPart.preload(),
  filters: () => filtersPart.preload(),
  filterBuilder: () => filterBuilderPart.preload(),
  filterTools: () => filterToolsPart.preload(),
  pivotPanel: () => pivotPanelPart.preload(),
  formulaAssist: () => formulaAssistPart.preload(),
  sheetDialogs: () => sheetDialogsPart.preload(),
  sidebar: () => sideBarPart.preload(),
  panels: () => panelsPart.preload(),
  expression: () => expressionPart.preload(),
  content: () => contentPart.preload(),
  footer: () => footerPart.preload(),
  infer: () => Promise.all([inferPart.preload(), preloadCore('infer')]),
  pipeline: () => preloadCore('pipeline'),
  columns: () => columnsPart.preload(),
  rowDrag: () => rowDragPart.preload(),
  viewModes: () => viewModesPart.preload(),
  propertyGrid: () => propertyGridPart.preload(),
};

/**
 * Loads parts of the grid before they are needed, so the user never waits for them. With no names
 * it loads them all, including the parts that have no name to give: the smart fill, the title bar and pop-ups, the voice
 * and plain-language filter code, the selection tools and the import reader. The promise rejects when a part cannot be loaded.
 */
export async function preload(...parts: GridPart[]): Promise<void> {
  const names = parts.length > 0 ? parts : (Object.keys(loaders) as (keyof typeof loaders)[]);
  // The live views of the body and the header, and the parts of the registry, have no name to give and load with the rest
  await Promise.all([...names.map((name) => loaders[name]()), ...(parts.length === 0 ? [domLivePart.preload(), domHeaderLivePart.preload(), ...Object.values(PARTS).map((p) => p.preload())] : [])]);
}

/**
 * The live view of the body: the view that draws the rows in the viewport, and what draws the app's cells in them. It loads after the
 * first render, which is drawn as static markup, the same markup a server writes. Not a `GridPart`: `preload()` with no names loads it.
 */
export const domLivePart = createLazyPart('domLive', () => import('./grid/DomLive.js'));

/** The live view of the header, as `domLivePart` is the body's. */
export const domHeaderLivePart = createLazyPart('domHeaderLive', () => import('./grid/DomHeaderLive.js'));
