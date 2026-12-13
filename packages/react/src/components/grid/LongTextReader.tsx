import React from 'react';
import type { Translate } from './locale.js';

/** The body of the pop-up that shows the whole text of a `longText` cell. It sits inside a `Popover`. */
export function LongTextReader({ text, editable, onEdit, onClose, t }: { text: string; editable: boolean; onEdit: () => void; onClose: () => void; t: Translate }) {
  return (
    <>
      <div className="cg-reader-text" tabIndex={0}>
        {text}
      </div>
      <div className="cg-reader-actions">
        {editable && (
          <button type="button" className="cg-btn" onClick={onEdit}>
            {t('readerEdit')}
          </button>
        )}
        <button type="button" className="cg-btn" onClick={onClose}>
          {t('readerClose')}
        </button>
      </div>
    </>
  );
}
