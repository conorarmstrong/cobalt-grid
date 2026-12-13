'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import type { LazyStatus } from '@cobalt-grid/core';
import { themeClassFor } from './autoTheme.js';
import { pivotPanelPart } from './lazyParts.js';
import type { PivotTreeMapProps } from './PivotTreeMapView.js';

export type { PivotTreeMapProps } from './PivotTreeMapView.js';

const serverStatus = (): LazyStatus => 'idle';

/**
 * A tree map drawn from the pivot of an engine, sized by one of its values and nested by its row
 * groups. Its code is the `'pivotPanel'` lazy part and loads when it first shows.
 */
export function PivotTreeMap<T = Record<string, unknown>>(props: PivotTreeMapProps<T>) {
  const status = useSyncExternalStore(pivotPanelPart.subscribe, pivotPanelPart.status, serverStatus);
  useEffect(() => {
    pivotPanelPart.request();
  }, []);
  const View = pivotPanelPart.get()?.PivotTreeMapView;
  if (!View) {
    return (
      <div
        className={`cg-vars ${themeClassFor(props.theme ?? 'obsidian')}${props.className ? ` ${props.className}` : ''}`}
        style={{ width: props.width ?? 600, height: props.height ?? 320, ...props.style }}
        dir={props.dir}
        aria-busy={status === 'loading' || status === 'idle'}
      />
    );
  }
  return <View {...props} />;
}
