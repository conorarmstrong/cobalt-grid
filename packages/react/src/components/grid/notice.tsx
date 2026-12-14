import React, { useCallback, useEffect, useState } from 'react';

/** How long a notice stays before it goes away by itself. */
export const NOTICE_MS = 8000;

/** A button on a notice. A notice that has one stays until it is used or dismissed. */
export interface NoticeAction {
  label: string;
  run: () => void;
}

/** One short message at a time. A new one replaces the old. It clears itself after `NOTICE_MS`. */
export function useNotice(): { text: string | null; action?: NoticeAction; show: (text: string, action?: NoticeAction) => void; dismiss: () => void } {
  const [notice, setNotice] = useState<{ text: string; action?: NoticeAction } | null>(null);
  useEffect(() => {
    if (!notice || notice.action) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const show = useCallback((text: string, action?: NoticeAction) => setNotice({ text, action }), []);
  const dismiss = useCallback(() => setNotice(null), []);
  return { text: notice?.text ?? null, action: notice?.action, show, dismiss };
}

/**
 * The notice itself. It sits in a corner and does not take focus. The text is announced by the grid's
 * own live region, so this element is not a second one.
 */
export function Notice({ text, action, dismissLabel, onDismiss }: { text: string; action?: NoticeAction; dismissLabel: string; onDismiss: () => void }) {
  return (
    <div className="cg-notice">
      <span className="cg-notice-text">{text}</span>
      {action && (
        <button
          type="button"
          className="cg-btn"
          onClick={() => {
            onDismiss();
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
      <button type="button" className="cg-notice-close" aria-label={dismissLabel} onClick={onDismiss}>
        {'×'}
      </button>
    </div>
  );
}

/**
 * The bar for a part of the grid that could not be loaded. It sits above the rows, so they stay in view and usable.
 * It is an alert when it appears, so it is read out once, and a status after that.
 */
export function PartNotice({ text, retryLabel, onRetry }: { text: string; retryLabel: string; onRetry: () => void }) {
  const [told, setTold] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTold(true), 1000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="cg-part-notice" role={told ? 'status' : 'alert'}>
      <span className="cg-notice-text">{text}</span>
      <button type="button" className="cg-btn" onClick={onRetry}>
        {retryLabel}
      </button>
    </div>
  );
}
