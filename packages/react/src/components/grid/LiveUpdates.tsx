import React, { useEffect, useReducer } from 'react';
import type { Translate } from './locale.js';

// The toolbar button that pauses live updates (WCAG 2.2.2). It loads when a grid sets `liveUpdatesControl`.

const POLL_MS = 500;

export interface LiveUpdatesButtonProps {
  engine: { pauseLiveUpdates(): void; resumeLiveUpdates(): number; getLiveUpdates(): { paused: boolean; held: number } };
  t: Translate;
  /** Says the text aloud through the grid's live region */
  say: (text: string) => void;
}

/** Pauses and resumes the engine's live updates, and shows how many are waiting. Pausing and resuming are announced. */
export function LiveUpdatesButton({ engine, t, say }: LiveUpdatesButtonProps) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // The engine raises no event for a held update, so the count is read twice a second
  useEffect(() => {
    const timer = setInterval(redraw, POLL_MS);
    return () => {
      clearInterval(timer);
      // With the button gone, what it held is applied so the grid is not left paused with no way to resume
      if (engine.getLiveUpdates().paused) engine.resumeLiveUpdates();
    };
  }, [engine]);
  const { paused, held: waiting } = engine.getLiveUpdates();
  const label = paused ? t('liveUpdatesResume') : t('liveUpdatesPause');
  const toggle = () => {
    if (paused) say(t('announceLiveUpdatesResumed', { count: engine.resumeLiveUpdates() }));
    else {
      engine.pauseLiveUpdates();
      say(t('announceLiveUpdatesPaused'));
    }
    redraw();
  };
  return (
    <>
      <button type="button" className={`cg-btn${paused ? ' cg-btn-primary' : ''}`} onClick={toggle}>
        {label}
      </button>
      {paused && (
        <span className="cg-count" data-cg-live-waiting="">
          {t('liveUpdatesWaiting', { count: waiting })}
        </span>
      )}
    </>
  );
}
