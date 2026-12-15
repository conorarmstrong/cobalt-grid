// What the element says aloud about edits, selections and refused changes. It loads the first time one of them happens.
import './locale-late.js';
import type { Translate } from './locale.js';

export { changeAnnouncement, selectionAnnouncement } from '@cobalt-grid/dom/announce';

/** What to say for a change the data source refused. A refusal that says an undo was dropped reads the grid's own text. */
export function rejectionAnnouncement(rejection: { code?: string; message: string }, t: Translate): string {
  return t('announceChangeRejected', { message: rejection.code === 'undo_dropped' ? t('undoDropped') : rejection.message });
}
