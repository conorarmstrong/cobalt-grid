'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import type { LazyStatus } from '@cobalt-grid/core';
import { themeClassFor } from './autoTheme.js';
import { pivotPanelPart } from './lazyParts.js';
import type { PivotPanelProps } from './PivotPanelView.js';

export type { PivotPanelProps } from './PivotPanelView.js';

const serverStatus = (): LazyStatus => 'idle';

/**
 * A panel to drag fields into the rows, columns and values of a pivot. It is driven by the engine
 * of a grid, so it can sit in any side bar or page. Its code loads when it first shows.
 */
export function PivotPanel<T = Record<string, unknown>>(props: PivotPanelProps<T>) {
  const status = useSyncExternalStore(pivotPanelPart.subscribe, pivotPanelPart.status, serverStatus);
  useEffect(() => {
    pivotPanelPart.request();
  }, []);
  const View = pivotPanelPart.get()?.PivotPanelView;
  if (!View) {
    return (
      <section
        className={`cg-vars cg-pivot-panel ${themeClassFor(props.theme ?? 'obsidian')}${props.className ? ` ${props.className}` : ''}`}
        style={props.style}
        dir={props.dir}
        aria-busy={status === 'loading' || status === 'idle'}
      />
    );
  }
  return <View {...props} />;
}
