import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Translate } from './locale.js';
import type { RemoteCursor } from './remoteCursors.js';

// What `remoteCursorsPart` in `lazyParts.ts` loads, the first time a grid is given cursors.

const ANNOUNCE_DELAY_MS = 1000;

const joinNames = (names: string[]) => names.join(', ');

/**
 * A polite live region that says when a user joins or leaves. Moving from cell to
 * cell is not announced, and neither is the list that is already there on first render.
 * Changes are batched for a second, so a burst gives one message.
 */
export function RemoteCursorAnnouncer({
  cursors,
  t,
  fromEmpty = false,
}: {
  cursors: readonly RemoteCursor[] | undefined;
  t: Translate;
  /** The grid had no cursors when it drew first, so those here are joins and not a list that was there already */
  fromEmpty?: boolean;
}) {
  const [message, setMessage] = useState('');
  const known = useRef<Set<string> | null>(null);
  const tRef = useRef(t);
  tRef.current = t;
  const namesKey = useMemo(() => Array.from(new Set((cursors ?? []).map((c) => c.userName))).sort().join('\u0000'), [cursors]);

  useEffect(() => {
    const now = new Set(namesKey === '' ? [] : namesKey.split('\u0000'));
    if (known.current === null && !fromEmpty) {
      known.current = now;
      return undefined;
    }
    const timer = setTimeout(() => {
      const before = known.current ?? new Set<string>();
      known.current = now;
      const joined = [...now].filter((n) => !before.has(n));
      const left = [...before].filter((n) => !now.has(n));
      const parts: string[] = [];
      if (joined.length > 0) parts.push(tRef.current('remoteCursorsJoined', { names: joinNames(joined) }));
      if (left.length > 0) parts.push(tRef.current('remoteCursorsLeft', { names: joinNames(left) }));
      if (parts.length > 0) setMessage(parts.join('. '));
    }, ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [namesKey, fromEmpty]);

  return (
    <div className="cg-sr-only" aria-live="polite" data-remote-cursor-announcer="">
      {message}
    </div>
  );
}
