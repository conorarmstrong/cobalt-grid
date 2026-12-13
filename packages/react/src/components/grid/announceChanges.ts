import { useCallback, useEffect, useRef } from 'react';
import type { CellMutation, CellRange, ColumnDef } from '@cobalt-grid/core';
import type { LocaleKey } from './locale.js';

type Translate = (key: LocaleKey, vars?: Record<string, string | number>) => string;

const SELECTION_DELAY = 250;
const MAX_VALUE_CHARS = 60;

interface Options<T> {
  /** Says the text aloud. The same text twice in a row still needs a change of text, which `announce` adds. */
  say: (text: string) => void;
  t: Translate;
  columns: () => ColumnDef<T>[];
  ranges: CellRange[];
}

function describe(value: unknown, t: Translate): string {
  if (value === null || value === undefined || value === '') return t('announceEmptyValue');
  const text = value instanceof Date ? value.toISOString() : typeof value === 'object' ? JSON.stringify(value) : String(value);
  return text.length > MAX_VALUE_CHARS ? `${text.slice(0, MAX_VALUE_CHARS)}...` : text;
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
      const tt = tRef.current;
      if (source === 'undo') speak(tt('announceUndone'));
      else if (source === 'redo') speak(tt('announceRedone'));
      else if (source === 'paste') speak(tt('announcePasted', { n: changes.length }));
      else if (source === 'fill') speak(tt('announceFilled', { n: changes.length }));
      else if (changes.length === 1) {
        const c = changes[0];
        const col = columnsRef.current().find((x) => x.key === c.colKey);
        // A masked value is never said aloud
        speak(tt('announceEdited', { col: col?.title ?? c.colKey, value: col?.dataType === 'masked' ? '' : describe(c.after, tt) }));
      } else speak(tt('announceCellsChanged', { n: changes.length }));
    },
    [speak]
  );

  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const last = ranges[ranges.length - 1];
    if (!last) return;
    const rows = Math.abs(last.end.rowIndex - last.start.rowIndex) + 1;
    const cols = Math.abs(last.end.colIndex - last.start.colIndex) + 1;
    const n = rows * cols;
    if (ranges.length > 1 || n <= 1) return;
    const handle = setTimeout(() => speak(tRef.current('announceSelection', { n, rows, cols })), SELECTION_DELAY);
    return () => clearTimeout(handle);
  }, [ranges, speak]);

  return onChanged;
}
