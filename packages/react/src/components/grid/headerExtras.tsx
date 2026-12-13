import React, { useEffect, useRef, useState } from 'react';
import { computeColumnFooters, type ColumnDef, type GridRow, type GridState } from '@cobalt-grid/core';
import type { HeaderContext } from './Header.js';

// The parts of the header that load the first time a grid uses one: renaming a column and the
// values shown under header titles.

let lastSummary: { key: unknown[]; texts: Map<string, string> } | undefined;

/**
 * The value a column's `headerSummary` shows under its title. The answer for every column is kept, so a
 * header that draws again for a scroll does not add the rows up again.
 */
export function HeaderSummary<T>({ col, state, columns }: { col: ColumnDef<T>; state: GridState<T>; columns: ColumnDef<T>[] }) {
  const key = [columns, state.processedRows, state.serverSide.enabled, state.dataVersion];
  if (!lastSummary || !lastSummary.key.every((k, i) => k === key[i])) {
    lastSummary = { key, texts: summaryTexts(columns, state.processedRows, !state.serverSide.enabled) };
  }
  const text = lastSummary.texts.get(col.key);
  return text ? <span className="cg-header-summary">{text}</span> : null;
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
export function RenameBox<T>({ col, ctx }: { col: ColumnDef<T>; ctx: HeaderContext<T> }) {
  const { t } = ctx;
  const title = col.title;
  const [text, setText] = useState(title);
  const ref = useRef<HTMLInputElement | null>(null);
  const finished = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const done = (value: string | undefined) => {
    if (finished.current) return;
    finished.current = true;
    // The box is about to go, so focus moves to the grid first
    if (value !== undefined) ctx.engine.setColumnTitle(col.key, value);
    ctx.startRename?.(null);
    ref.current?.closest<HTMLElement>('[role="grid"]')?.focus();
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
