import React, { useEffect, useRef } from 'react';
import type { GridEngine } from '@cobalt-grid/core';
import { cellFormatsPart } from '@cobalt-grid/core/internal';
import { createFormatBar } from '@cobalt-grid/dom/format-bar';
import type { Translate } from './locale.js';

// The formatting toolbar. It loads when a grid sets `enableCellFormatting`. The bar itself is the shared one, which the element uses too.

export interface FormatBarProps {
  engine: GridEngine<unknown>;
  t: Translate;
  /** Says the text aloud through the grid's live region */
  say: (text: string) => void;
}

export function FormatBarView({ engine, t, say }: FormatBarProps) {
  const host = useRef<HTMLDivElement | null>(null);
  // `localeText` written inline gives a new `t` on every render. The bar is made again only when its words change.
  const latest = useRef(t);
  latest.current = t;
  const words = t('fmtBar') + t('fmtBold') + t('fmtFill');
  useEffect(() => {
    // The lazy component waits for the part, so it is in
    const bar = createFormatBar({ engine, lib: cellFormatsPart.get()!, t: (key, vars) => (latest.current as (key: string, vars?: Record<string, string | number>) => string)(key, vars), announce: say });
    host.current!.append(bar.el);
    return bar.dispose;
  }, [engine, words, say]);
  return <div ref={host} className="cg-fmt-host" onKeyDown={(e) => e.stopPropagation()} />;
}
