'use client';

import React, { useEffect, useSyncExternalStore } from 'react';
import type { LazyStatus } from '@cobalt-grid/core';
import { themeClassFor } from './autoTheme.js';
import { CobaltGrid } from './CobaltGrid.js';
import { propertyGridPart } from './lazyParts.js';
import type { PropertyGridProps } from './PropertyGridView.js';

export type { PropertyChange, PropertyGridProps, PropertyOption, PropertySchema, PropertySpec, PropertyType } from './PropertyGridView.js';

const serverStatus = (): LazyStatus => 'idle';

/**
 * One object as rows of names and values, with an editor for each value by its type, and the properties
 * grouped under headings that open and close. It is built on the grid. Its code loads when it first shows.
 */
export function PropertyGrid(props: PropertyGridProps) {
  const status = useSyncExternalStore(propertyGridPart.subscribe, propertyGridPart.status, serverStatus);
  useEffect(() => {
    propertyGridPart.request();
  }, []);
  const View = propertyGridPart.get()?.PropertyGridView;
  if (!View) {
    return (
      <section
        className={`cg-vars cg-property-grid ${themeClassFor(props.theme ?? 'obsidian')}${props.className ? ` ${props.className}` : ''}`}
        style={{ height: props.height, ...props.style }}
        dir={props.dir}
        aria-busy={status === 'loading' || status === 'idle'}
      />
    );
  }
  return <View grid={CobaltGrid} {...props} />;
}
