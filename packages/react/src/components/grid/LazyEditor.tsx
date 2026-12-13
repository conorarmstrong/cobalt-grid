import { type LazyPart } from '@cobalt-grid/core/internal';
import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import type { CellEditorParams } from './GridRow.js';
import type { Translate } from './locale.js';

const idle = () => 'idle' as const;

type EditorProps = { params: CellEditorParams<unknown>; t: Translate; children?: React.ReactNode };

/**
 * An editor whose code loads the first time one opens, so a grid that never uses it never downloads it.
 * A plain box holds the place until then. `pick` takes the editor out of the loaded part.
 */
export function LazyEditor<M>({ part: lazy, pick, params, t, children }: EditorProps & { part: LazyPart<M>; pick: (m: M) => React.ComponentType<EditorProps> }) {
  const failed = useSyncExternalStore(lazy.subscribe, lazy.status, idle) === 'failed';
  const part = lazy.get();
  const ref = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    lazy.request();
  }, [lazy]);
  useEffect(() => {
    if (!part && params.autoFocus !== false) ref.current?.focus({ preventScroll: true });
  }, [part, params.autoFocus]);
  if (part) {
    const Editor = pick(part);
    return (
      <Editor params={params} t={t}>
        {children}
      </Editor>
    );
  }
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
          lazy.load().catch(() => undefined);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          params.cancel();
        }
      }}
    />
  );
}
