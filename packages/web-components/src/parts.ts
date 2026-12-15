import { createLazyPart } from '@cobalt-grid/core/internal';

/** What the element says aloud about edits, the size of a selection and refused changes, and the name of the grid from `aria-labelledby`. Loads the first time one happens. */
export const announcePart = lazyPart(() => import('./announce.js'));

/** Undo, paste, fill, row selection and the other parts of editing. Loads when a grid can be edited. */
export const editingPart = createLazyPart('editing', () => import('./editing.js'));

/** The shared editors, which place an editor in the cell, in a pop-up or in a dialog. Loads at idle once the grid has its editing code. */
export const editorHostPart = lazyPart(() => import('./editor-host.js'));

/** Dragging a range, the fill handle and the edge of a row. Loads the first time a pointer is over the grid. */
export const gesturesPart = lazyPart(() => import('./gestures.js'));

/** Setting a rating or a progress bar where it is drawn. Loads when a column has `editInPlace`. */
export const inPlacePart = lazyPart(() => import('./in-place.js'));

/** The menus and the formula bar, which download the first time one is wanted. */
export const extrasPart = createLazyPart('menus', () => import('./extras.js'));

/** The header: column names, sort marks, group headers, floating filters and column drag and drop. Loads as the grid is drawn. */
export const headerPart = createLazyPart('header', () => import('./header-part.js'));

/** The column menu, the columns panel and the filter panel. Loads when the grid is first used, or at the first menu. */
export const menuPart = lazyPart(() => import('./menu-part.js'));

/** The row features of the shared view: group, totals, tree, detail and loading rows. Loads the first time a grid has one. */
export const rowFeaturesPart = lazyPart(() => import('./row-features.js'));

/** The row options: frozen and sticky rows, captions, row and cell drag, load more, the draft row and the index bar. Loads the first time a grid sets one. */
export const rowExtrasPart = lazyPart(() => import('./row-extras.js'));

/** The cell features of the shared view: the rich cell types, cell decoration, spans, wrapped text and flash. Loads the first time a grid uses one. */
export const cellFeaturesPart = lazyPart(() => import('./cell-features.js'));

/** Renaming, check all, copy and read buttons, column undo, the resize guide, row height and the column events. Loads the first time a grid uses one. */
export const columnExtrasPart = lazyPart(() => import('./column-extras.js'));

/** The pagination bar. Loads the first time a grid turns pagination on. */
export const pagerPart = lazyPart(() => import('./pager-part.js'));

/** Range selection, keyboard navigation and copy for the body. Loads as the grid is drawn. */
export const selectionPart = lazyPart(() => import('./selection.js'));

/** Sizing columns to their content. Loads the first time it is asked for. */
export const toolsPart = lazyPart(() => import('./tools.js'));

/** The themes other than obsidian, alpine and auto. Loads the first time a grid uses one. */
export const themesPart = createLazyPart('themes', () => import('./themes.js'));

/** JSON Lines, Arrow, Parquet, Excel XML, background export, print, the export hooks and file import. Loads the first time one is used. */
export const exportMorePart = lazyPart(() => import('./export-more.js'));

/** A module the element loads the first time something needs it, so the first load stays small. */
export interface Part<M> {
  /** The module once it has loaded, else null */
  get(): M | null;
  /** Starts loading, once. Resolves null when the module could not be loaded. */
  load(): Promise<M | null>;
}

export function lazyPart<M>(loader: () => Promise<M>): Part<M> {
  let mod: M | null = null;
  let failed = false;
  let pending: Promise<M | null> | null = null;
  return {
    get: () => mod,
    load() {
      if (mod || failed) return Promise.resolve(mod);
      return (pending ??= loader().then(
        (m) => (mod = m),
        () => {
          // The features it draws are left out, and the grid keeps working
          failed = true;
          return null;
        }
      ));
    },
  };
}
