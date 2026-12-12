import { createLazyPart } from '@cobalt-grid/core/internal';
import type { HeldEditsState } from '../../hooks/editFlow.js';
import type { Translate } from './locale.js';
import { withLocaleText } from './localeParts.js';

/** The bar that offers to save or revert held edits. It loads when the first edit is held. */
export const heldBarPart = createLazyPart('held-bar', withLocaleText(() => import('./HeldBar.js')));

export interface HeldBarProps {
  held: HeldEditsState;
  t: Translate;
  onSave: () => void;
  onRevert: () => void;
}
