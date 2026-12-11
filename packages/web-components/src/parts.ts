import { createLazyPart } from '@cobalt-grid/core';

/** Undo, paste, fill, row selection and the other parts of editing. Loads when a grid can be edited. */
export const editingPart = createLazyPart('editing', () => import('./editing.js'));

/** The menus and the formula bar, which download the first time one is wanted. */
export const extrasPart = createLazyPart('menus', () => import('./extras.js'));
