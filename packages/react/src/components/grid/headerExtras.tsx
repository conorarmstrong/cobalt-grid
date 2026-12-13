import React, { useEffect, useRef, useState } from 'react';
import { computeColumnFooters, type ColumnDef, type GridRow } from '@cobalt-grid/core';
import type { Translate } from './locale.js';

// The parts of the header that load the first time a grid uses one: renaming a column and the
// values shown under header titles.

let lastSummary: { key: unknown[]; texts: Map<string, string> } | undefined;

/**
 * The text of each column's `headerSummary`, by column key. Columns without one are left out. The
 * last answer is kept, so a header that draws again for a scroll does not add the rows up again.
 */
export function headerSummaryTexts<T>(columns: ColumnDef<T>[], rows: GridRow<T>[], aggregate: boolean, version: number): Map<string, string> {
  const key = [columns, rows, aggregate, version];
  if (lastSummary && lastSummary.key.every((k, i) => k === key[i])) return lastSummary.texts;
  const texts = summaryTexts(columns, rows, aggregate);
  lastSummary = { key, texts };
  return texts;
}

function summaryTexts<T>(columns: ColumnDef<T>[], rows: GridRow<T>[], aggregate: boolean): Map<string, string> {
  const withSummary = columns.filter((c) => c.headerSummary).map((c) => ({ ...c, footer: c.headerSummary }));
  const out = new Map<string, string>();
  computeColumnFooters(withSummary, rows, { aggregate }).forEach((cell, i) => {
    if (cell?.text) out.set(withSummary[i].key, cell.text);
  });
  return out;
}

/** The box that takes the place of a header title while the user renames the column. */
export function RenameBox({ title, t, onDone }: { title: string; t: Translate; onDone: (title: string | null | undefined) => void }) {
  const [text, setText] = useState(title);
  const ref = useRef<HTMLInputElement | null>(null);
  const finished = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const done = (value: string | null | undefined) => {
    if (finished.current) return;
    finished.current = true;
    onDone(value);
  };
  return (
    <input
      ref={ref}
      className="cg-header-rename"
      value={text}
      aria-label={t('renameColumn')}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => done(text.trim() === title ? undefined : text)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // Keys in the box are the box's, not the grid's
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          done(text.trim() === title ? undefined : text);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          done(undefined);
        }
      }}
    />
  );
}
