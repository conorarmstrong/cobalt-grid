import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { editorsPart } from '../lazyParts.js';
import type { CellEditorParams } from './GridRow.js';
import type { Translate } from './locale.js';

const idle = () => 'idle' as const;

/**
 * The ready-made editors a column's `editor` picks. Their code loads the first time one opens, so a
 * grid that never uses one never downloads it. A plain box holds the place until then.
 */
export function LazyExtraEditor({ params, t }: { params: CellEditorParams<unknown>; t: Translate }) {
  const failed = useSyncExternalStore(editorsPart.subscribe, editorsPart.status, idle) === 'failed';
  const part = editorsPart.get();
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    editorsPart.request();
  }, []);
  useEffect(() => {
    if (!part && params.autoFocus !== false) ref.current?.focus({ preventScroll: true });
  }, [part, params.autoFocus]);
  if (part) return <part.ExtraEditor params={params} t={t} />;
  return (
    <input
      ref={ref}
      className="cg-cell-editor"
      readOnly
      aria-busy={!failed}
      aria-label={params.column.title}
      placeholder={t(failed ? 'searchError' : 'searchLoading')}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (failed && e.key === 'Enter') {
          e.preventDefault();
          editorsPart.load().catch(() => undefined);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          params.cancel();
        }
      }}
    />
  );
}
