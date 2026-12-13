'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import type { LazyStatus } from '@cobalt-grid/core';
import { themeClassFor } from './autoTheme.js';
import { pivotPanelPart } from './lazyParts.js';
import type { PivotRecordsDialogProps } from './PivotRecordsDialogView.js';

export type { PivotRecordsDialogProps } from './PivotRecordsDialogView.js';

const serverStatus = (): LazyStatus => 'idle';

/**
 * The records behind a pivot cell in an editable table. Show it from `onPivotDrillDown`. Its code
 * is the `'pivotPanel'` lazy part and loads when it first shows.
 */
export function PivotRecordsDialog<T = Record<string, unknown>>(props: PivotRecordsDialogProps<T>) {
  const status = useSyncExternalStore(pivotPanelPart.subscribe, pivotPanelPart.status, serverStatus);
  useEffect(() => {
    pivotPanelPart.request();
  }, []);
  const View = pivotPanelPart.get()?.PivotRecordsDialogView;
  if (!View) {
    return (
      <section
        className={`cg-vars cg-pivot-drill ${themeClassFor(props.theme ?? 'obsidian')}${props.className ? ` ${props.className}` : ''}`}
        style={props.style}
        dir={props.dir}
        aria-busy={status === 'loading' || status === 'idle'}
      />
    );
  }
  return <View {...props} />;
}
