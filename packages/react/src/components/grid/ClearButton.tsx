import React from 'react';
import { Icon } from './icons.js';
import type { Translate } from './locale.js';

/** A small button that empties a text box. It shows only while the box has text, and it keeps focus in the box. */
export const ClearButton: React.FC<{ show: boolean; onClear: () => void; t: Translate }> = ({ show, onClear, t }) =>
  show ? (
    <button
      type="button"
      className="cg-clear-btn"
      aria-label={t('clearInput')}
      title={t('clearInput')}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClear}
    >
      <Icon name="close" size={10} />
    </button>
  ) : null;
