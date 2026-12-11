import React from 'react';
import type { HeldBarProps } from './heldBarPart.js';

/** Tells how many edits are unsaved, with buttons to save or revert them. */
export function HeldBar({ held, t, onSave, onRevert }: HeldBarProps) {
  return (
    <div className="cg-held-bar" role="group" aria-label={t('heldCount', { count: held.count })} aria-busy={held.saving || undefined}>
      <span className="cg-held-text">{held.saving ? t('heldSaving') : t('heldCount', { count: held.count })}</span>
      <button type="button" className="cg-btn" disabled={held.saving} onClick={onSave}>
        {t('heldSave')}
      </button>
      <button type="button" className="cg-btn" disabled={held.saving} onClick={onRevert}>
        {t('heldRevert')}
      </button>
      {held.failed && (
        <span role="alert" className="cg-held-failed">
          {t('heldFailed')}
        </span>
      )}
    </div>
  );
}
