import React, { useCallback, useEffect, useState } from 'react';

/** How long a notice stays before it goes away by itself. */
export const NOTICE_MS = 8000;

/** One short message at a time. A new one replaces the old. It clears itself after `NOTICE_MS`. */
export function useNotice(): { text: string | null; show: (text: string) => void; dismiss: () => void } {
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const show = useCallback((text: string) => setNotice({ text }), []);
  const dismiss = useCallback(() => setNotice(null), []);
  return { text: notice?.text ?? null, show, dismiss };
}

/**
 * The notice itself. It sits in a corner and does not take focus. The text is announced by the grid's
 * own live region, so this element is not a second one.
 */
export function Notice({ text, dismissLabel, onDismiss }: { text: string; dismissLabel: string; onDismiss: () => void }) {
  return (
    <div className="cg-notice">
      <span className="cg-notice-text">{text}</span>
      <button type="button" className="cg-notice-close" aria-label={dismissLabel} onClick={onDismiss}>
        {'×'}
      </button>
    </div>
  );
}
