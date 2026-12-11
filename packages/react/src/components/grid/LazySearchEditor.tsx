import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { searchPart } from '../lazyParts.js';
import type { CellEditorParams } from './GridRow.js';
import type { Translate } from './locale.js';

const idle = () => 'idle' as const;

/**
 * The drop-down editor you can type in. Its code loads the first time one opens, so a grid that
 * never uses it never downloads it. A plain box holds the place until then.
 */
export function LazySearchEditor({ params, t }: { params: CellEditorParams<unknown>; t: Translate }) {
  useSyncExternalStore(searchPart.subscribe, searchPart.status, idle);
  const part = searchPart.get();
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    searchPart.request();
  }, []);
  useEffect(() => {
    if (!part && params.autoFocus !== false) ref.current?.focus({ preventScroll: true });
  }, [part, params.autoFocus]);
  if (part) return <part.SearchSelectEditor params={params} t={t} />;
  return (
    <input
      ref={ref}
      className="cg-cell-editor"
      readOnly
      aria-busy="true"
      aria-label={params.column.title}
      placeholder={t('searchLoading')}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          params.cancel();
        }
      }}
    />
  );
}
