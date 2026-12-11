import React from 'react';
import type { RowId } from '@cobalt-grid/core';

/** What the rows need to draw a find: the pattern, and the one match that is current. */
export interface FindHighlight {
  /** Global and case-blind */
  re: RegExp;
  current: { rowId: RowId; colKey: string } | null;
}

/**
 * Text with each hit wrapped in a mark, or the text itself when nothing in it matches. Only text
 * the grid draws itself goes through here. A custom renderer draws what it likes.
 */
export function highlightText(text: string, find: FindHighlight | null | undefined, isCurrent: boolean): React.ReactNode {
  if (!find || text === '') return text;
  const re = find.re;
  re.lastIndex = 0;
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === '') {
      re.lastIndex++;
      continue;
    }
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <mark key={m.index} className={`cg-find-hit${isCurrent ? ' cg-find-current' : ''}`}>
        {m[0]}
      </mark>
    );
    last = m.index + m[0].length;
  }
  if (parts.length === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}
