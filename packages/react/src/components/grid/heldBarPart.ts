import { createLazyPart } from '@cobalt-grid/core';
import type { HeldEditsState } from '../../hooks/editFlow.js';
import type { Translate } from './locale.js';

/** The bar that offers to save or revert held edits. It loads when the first edit is held. */
export const heldBarPart = createLazyPart('held-bar', () => import('./HeldBar.js'));

export interface HeldBarProps {
  held: HeldEditsState;
  t: Translate;
  onSave: () => void;
  onRevert: () => void;
}
