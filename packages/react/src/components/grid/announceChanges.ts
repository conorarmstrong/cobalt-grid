import { useCallback, useEffect, useRef } from 'react';
import type { CellChangeSource, CellMutation, CellRange, ColumnDef } from '@cobalt-grid/core';
import { SELECTION_DELAY, changeAnnouncement, selectionAnnouncement } from '@cobalt-grid/dom/announce';
import type { LocaleKey } from './locale.js';

type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

interface Options<T> {
  /** Says the text aloud. The same text twice in a row still needs a change of text, which `announce` adds. */
  say: (text: string) => void;
  t: Translate;
  columns: () => ColumnDef<T>[];
  ranges: CellRange[];
}

/**
 * Says edits and the size of a selection aloud, through the grid's live region. A single change names the
 * column and the new value, several say how many, and undo and redo say that they happened. A selection
 * is announced after a short pause, so dragging does not read out every size on the way. Returns the
 * function to call from `onCellValueChanged`.
 */
export function useAnnounceChanges<T>({ say, t, columns, ranges }: Options<T>) {
  const mark = useRef(0);
  const speak = useCallback(
    (text: string) => {
      mark.current++;
      say(text + (mark.current % 2 ? '' : '​'));
    },
    [say]
  );
  const tRef = useRef(t);
  tRef.current = t;
  const columnsRef = useRef(columns);
  columnsRef.current = columns;

  const onChanged = useCallback(
    (changes: CellMutation[], source: string) => {
      if (changes.length === 0) return;
      const text = changeAnnouncement(changes, source as CellChangeSource, columnsRef.current(), tRef.current);
      if (text) speak(text);
    },
    [speak]
  );

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const text = selectionAnnouncement(ranges, tRef.current);
    if (!text) return;
    const handle = setTimeout(() => speak(text), SELECTION_DELAY);
    return () => clearTimeout(handle);
  }, [ranges, speak]);

  return onChanged;
}
